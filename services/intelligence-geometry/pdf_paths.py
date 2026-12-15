"""Top-level original PDF paint path candidates, not rendered visibility or roof semantics.
Coordinates are PDF points, bottom-left, no implied physical scale. Curves,
compound paths, clipping, Form XObjects and transparency are not interpreted.
"""
import hashlib, math, sys, json
from pathlib import Path
from shapely.geometry import Polygon, LineString
from shapely.errors import GEOSException
from linework import polygonize_segments, MAX_SEGMENTS
from roof_skeleton import MAX_RAW, reduce_strokes, proposal, fall_evidence
from pdf_calibration import calibration
from pdf_reader import strict_reader
from pdf_footprint import footprint_proposal, display_frame

MAX_OPS=100000; MAX_POINTS=12000; MAX_CANDIDATES=100

def extract_pdf(path,page_number,topology=False):
    path=Path(path)
    if not 0<path.stat().st_size<=20*1024*1024:raise ValueError('PDF exceeds native path pilot size limit')
    data=path.read_bytes()
    reader=strict_reader(data)
    if reader.is_encrypted or not 1<=page_number<=len(reader.pages):raise ValueError('PDF page unavailable or encrypted')
    page=reader.pages[page_number-1]
    unsupported='Rotated, cropped or nonstandard-unit PDF requires a qualified coordinate adapter'
    if page.rotation not in (0,90,180,270) or (page.rotation and not topology) or float(page.user_unit)!=1 or list(page.mediabox)!=list(page.cropbox) or float(page.cropbox.left)!=0 or float(page.cropbox.bottom)!=0:raise ValueError(unsupported)
    w,h=float(page.cropbox.right),float(page.cropbox.top)
    if not 0<w<=20000 or not 0<h<=20000:raise ValueError('Unsupported PDF page size')
    content=page.get_contents();ops=content.operations if content is not None else []
    if len(ops)>MAX_OPS:raise ValueError('PDF operator budget exceeded')
    image_ops=0;unknown_objects=0;vector_ops=0
    matrix=(1,0,0,1,0,0);fill=(0.,0.,0.);stroke=(0.,0.,0.);stack=[];sub=[];cur=None;bad=False;clip=False;graphics=False;optional=False;marked=[];candidates=[];counts={};points=0;segments=[];refs=[];styles=[];dashed=False;line_held=False;raw=[]
    # Exact quarter-turn matrices preserve original operator references. A
    # rotated sheet is returned only if the review-only adapter below qualifies.
    w,h,matrix=display_frame(w,h,page.rotation)
    line_width=1.;stroke_precision={};layers={}
    def xy(x,y):
        a,b,c,d,e,f=matrix;x,y=float(x),float(y);p=(a*x+c*y+e,b*x+d*y+f)
        if not all(math.isfinite(v) and abs(v)<=1e7 for v in p):raise ValueError('Invalid PDF coordinate')
        return p
    def count(k):counts[k]=counts.get(k,0)+1
    def move(p):
        nonlocal cur
        cur=[p];sub.append(cur)
    def close():
        if cur and cur[-1]!=cur[0]:cur.append(cur[0])
    for i,(args,op) in enumerate(ops):
        if op==b'q':
            if len(stack)>=64:raise ValueError('PDF graphics state limit')
            stack.append((matrix,fill,stroke,clip,graphics,dashed,line_width))
        elif op==b'Q':
            if not stack:raise ValueError('Unbalanced PDF graphics state')
            matrix,fill,stroke,clip,graphics,dashed,line_width=stack.pop()
        elif op==b'w':
            value=float(args[0]);line_width=value if math.isfinite(value) and value>=0 else None
        elif op==b'd':dashed=bool(args and args[0])
        elif op==b'cm':
            a,b,c,d,e,f=map(float,args);A,B,C,D,E,F=matrix;matrix=(A*a+C*b,B*a+D*b,A*c+C*d,B*c+D*d,A*e+C*f+E,B*e+D*f+F)
        elif op in (b'rg',b'RG'):
            val=tuple(map(float,args));val=val if len(val)==3 and all(0<=v<=1 for v in val) else None
            if op==b'rg':fill=val
            else:stroke=val
        elif op in (b'g',b'G'):
            v=float(args[0]);val=(v,v,v) if 0<=v<=1 else None
            if op==b'g':fill=val
            else:stroke=val
        elif op in (b'k',b'cs',b'sc',b'scn'):fill=None
        elif op in (b'K',b'CS',b'SC',b'SCN'):stroke=None
        elif op==b'gs':
            # Some documents set a benign ExtGState globally. Retain geometry as a
            # paint-path candidate but record unresolved appearance, never visibility.
            graphics=True;count('externalGraphicsState')
            # Appearance remains unresolved as before. Declared line width is
            # independent source evidence. Unknown states and device hairlines
            # cannot authorize a source-precision correction.
            try:
                state=page['/Resources']['/ExtGState'][args[0]].get_object()
                if '/LW' in state:
                    value=float(state['/LW']);line_width=value if math.isfinite(value) and value>=0 else None
            except (KeyError,TypeError,AttributeError,ValueError):line_width=None
        elif op in (b'BMC',b'BDC'):
            marked.append(optional)
            if args and str(args[0])=='/OC':
                optional=args[1] if not optional and len(args)==2 and isinstance(args[1],str) and 0<len(args[1])<=128 else True
        elif op==b'EMC':
            if not marked:raise ValueError('Unbalanced marked content')
            optional=marked.pop()
        elif op==b'Do':
            count('formOrImageOmitted')
            try:
                obj=page['/Resources']['/XObject'][args[0]].get_object()
                if obj.get('/Subtype')=='/Image':image_ops+=1
                else:unknown_objects+=1
            except (KeyError,TypeError,AttributeError):unknown_objects+=1
        elif op==b'm':move(xy(*args))
        elif op==b'l':
            if cur is None:bad=True
            else:cur.append(xy(*args))
        elif op==b'h':close()
        elif op==b're':
            x,y,a,b=map(float,args);move(xy(x,y));cur.extend([xy(x+a,y),xy(x+a,y+b),xy(x,y+b)]);close()
        elif op in (b'c',b'v',b'y'):bad=True
        elif op in (b'W',b'W*'):clip=True;count('clipping')
        elif op in (b'f',b'F',b'f*',b'S',b's',b'B',b'B*',b'b',b'b*',b'n'):
            if sub and op!=b'n':vector_ops+=1
            is_fill=op in (b'f',b'F',b'f*',b'B',b'B*',b'b',b'b*');is_stroke=op in (b'S',b's')
            if op in (b's',b'b',b'b*'):close()
            # In roof-review mode, retain straight stroked lines, including compound paths.
            # No proximity snapping, hidden repair or colour-based roof semantics.
            if topology and (is_stroke or op in (b'B',b'B*',b'b',b'b*')):
                if bad:
                    line_held=True
                else:
                    if clip or optional or graphics or stroke is None:line_held=True
                    for j,part in enumerate(sub):
                        for k,(a,b) in enumerate(zip(part,part[1:])):
                            if a==b:continue
                            if not all(0<=x<=w and 0<=y<=h for x,y in (a,b)) or len(raw)>=MAX_RAW:
                                line_held=True;continue
                            ref=f'{i}:{j}:{k}'
                            if isinstance(optional,str):layers[ref]=optional
                            raw.append((LineString([a,b]),ref,'dashed' if dashed else 'solid',stroke))
                            A,B,C,D,_,_=matrix;det=A*D-B*C;dx,dy=b[0]-a[0],b[1]-a[1]
                            if line_width is not None and 0<line_width<=1e9 and all(math.isfinite(v) and abs(v)<=1e9 for v in matrix) and math.isfinite(det) and abs(det)>1e-15:
                                ux,uy=(D*dx-C*dy)/det,(-B*dx+A*dy)/det
                                width_points=line_width*abs(det)*math.hypot(ux,uy)/math.hypot(dx,dy)
                                if math.isfinite(width_points) and 0<width_points<=20000:
                                    stroke_precision[ref]={'basis':'pdf-stroke-width','declaredWidth':line_width,'transform':list(matrix),'widthPoints':width_points}
            col=fill if is_fill else stroke
            if (is_fill or is_stroke) and len(sub)==1 and not bad and col is not None and cur and len(cur)>=3 and (is_fill or cur[0]==cur[-1]):
                ring=cur[:-1] if cur[0]==cur[-1] else cur[:]
                if 3<=len(ring)<=300 and all(0<=x<=w and 0<=y<=h for x,y in ring):
                    poly=Polygon(ring)
                    if poly.is_valid and poly.area>1e-6:
                        candidates.append({'id':f'path-{i}','operator':i,'paint':'fill' if is_fill else 'stroke','rgb':[round(v,7) for v in col],'ring':ring,'areaPoints2':poly.area,'appearanceUnresolved':bool(clip or graphics or optional)})
                        points+=len(ring)
                        if len(candidates)>5000 or points>MAX_POINTS*8:raise ValueError('PDF candidate budget exceeded')
            elif is_fill or is_stroke:count('unsupportedOrOpenPaint')
            sub=[];cur=None;bad=False
        elif op in (b'BI',b'INLINE IMAGE'):count('formOrImageOmitted');image_ops+=1
    if stack or marked:raise ValueError('Unbalanced PDF source state')
    candidates.sort(key=lambda p:(-p['areaPoints2'],p['operator']))
    selected=[];n=0
    for p in candidates:
        if len(selected)>=MAX_CANDIDATES or n+len(p['ring'])>MAX_POINTS:break
        selected.append(p);n+=len(p['ring'])
    result={'schemaVersion':1,'sourceHash':hashlib.sha256(data).hexdigest(),'page':page_number,'width':w,'height':h,'coordinateFrame':{'units':'pdf-points','origin':'bottom-left','rotation':0,'userUnit':1,'crop':'media-box'},'paths':selected,'candidateCount':len(candidates),'omitted':counts,'engine':'pypdf top-level straight paint paths','truncated':len(selected)!=len(candidates)}

    # Top-level drawing-content evidence only; nested Form XObjects remain unknown.
    result['contentKind']='mixed' if vector_ops and image_ops else 'unknown' if unknown_objects else 'vector' if vector_ops else 'image' if image_ops else 'unknown'
    if topology:
        cells=[];issues=[];details={}
        footprint=None
        if layers and len(raw)<=MAX_SEGMENTS:
            try:footprint=footprint_proposal(reader,page_number,raw,layers,stroke_precision,w,h)
            except (ValueError,ArithmeticError,GEOSException):pass
        if page.rotation and not footprint:raise ValueError(unsupported)
        if footprint:
            # Keep this conditional scale out of automatic calibration. Neither
            # the repeated dashes nor the hatching constitute exact roof faces.
            result['footprintProposal']=footprint
            line_held=True
            issues.append('Review only. Repeated collinear dashes support the shared side. Coincident panel seams are checked within half the source pen width. Verify the boundary, scope, scale restrictions and pitch before use.')
            cal=None
            observations={'scales':[footprint['scaleBar']['denominator']],'notToScale':bool(footprint['scaleRestriction']),'incomplete':True,'dimensions':[]}
        else:
            try:cal=calibration(page,raw,w,h)
            except (ValueError,ArithmeticError,GEOSException):cal=None
            try:observations=calibration(page,raw,w,h,observations=True)
            except (ValueError,ArithmeticError,GEOSException):observations=None
        roof=None
        if len(raw)>MAX_SEGMENTS:
            try:roof=proposal(raw,candidates,w,h,cal)
            except (ValueError, ArithmeticError, GEOSException):pass
        # A proposal is supplementary and cannot invalidate the exact path route.
        retained,reduced=reduce_strokes(raw,MAX_SEGMENTS)
        if reduced:
            line_held=True;issues.append('Stroke budget exceeded; prioritized source linework retained for review, not certified roof geometry')
        segments=[r[0] for r in retained];refs=[r[1] for r in retained];styles=[r[2] for r in retained]
        if cal or observations:
            source_ids={r for evidence in (cal,observations) if evidence for d in evidence['dimensions'] for r in [d['ref'],*d['tickRefs']]}
            required=[r for r in raw if r[1] in source_ids]
            retained=(required+[r for r in retained if r[1] not in source_ids])[:MAX_SEGMENTS]
            if cal:result['calibrationProposal']=cal
            if observations:result['calibrationObservations']=observations
        if roof:
            try:roof['fallEvidence']=fall_evidence(page,raw,candidates,roof['faces'])
            except (ValueError,ArithmeticError,GEOSException):roof['fallEvidence']=[]
            # Retain original arrowhead paint paths as evidence, within existing limits.
            required_paths=set(roof['outlineRefs'])|{e['headRef'] for e in roof['fallEvidence']}
            if required_paths:
                ordered=[p for p in candidates if p['id'] in required_paths]+[p for p in candidates if p['id'] not in required_paths]
                selected=[];n=0
                for p in ordered:
                    if len(selected)>=MAX_CANDIDATES or n+len(p['ring'])>MAX_POINTS:break
                    selected.append(p);n+=len(p['ring'])
                result['paths']=selected;result['truncated']=len(selected)!=len(candidates)
            # Keep all proposal source refs in the existing exact source inventory.
            source_ids={r for l in roof['lines'] for r in l['refs']} | {e['shaftRef'] for e in roof['fallEvidence']} | {r for evidence in (cal,observations) if evidence for d in evidence['dimensions'] for r in [d['ref'],*d['tickRefs']]}
            required=[r for r in raw if r[1] in source_ids]
            if len(required)<=MAX_SEGMENTS and required_paths.issubset({p['id'] for p in selected}):
                retained=(required+[r for r in retained if r[1] not in source_ids])[:MAX_SEGMENTS]
                segments=[r[0] for r in retained];refs=[r[1] for r in retained];styles=[r[2] for r in retained]
                result['roofProposal']=roof
        segments=[r[0] for r in retained];refs=[r[1] for r in retained];styles=[r[2] for r in retained]
        if segments:
            try:
                _,faces,exact_issues=polygonize_segments(segments,refs,[0,0,0],[],details);issues.extend(exact_issues)
                for f in faces:
                    if f['holes']:
                        line_held=True;continue
                    ring=[v[:2] for v in f['outer']]
                    if len(ring)>300:line_held=True;continue
                    cells.append({'id':f['id'],'ring':ring,'sourceSegments':f['sourceRefs'],'areaPoints2':Polygon(ring).area,'sourceGroup':'all'})
            except ValueError:
                line_held=True;issues.append('Planar cell limit exceeded; no linework candidates returned')
        # Alternative exact linework sets are useful when hidden/overlapping roofs use a
        # different stroke style. Style is never proof of roofing semantics or visibility.
        if 'solid' in styles and 'dashed' in styles:
            alternatives=[]
            for style in ('solid','dashed'):
                indices=[i for i,s in enumerate(styles) if s==style]
                if len(indices)<3:continue
                try:
                    alt_details={};_,faces,_=polygonize_segments([segments[i] for i in indices],[refs[i] for i in indices],[0,0,0],[],alt_details)
                    if alt_details.get('invalid') or alt_details.get('nested'):continue
                    for f in faces:
                        if f['holes']:continue
                        ring=[v[:2] for v in f['outer']]
                        if len(ring)>300:continue
                        alternatives.append({'ring':ring,'sourceSegments':f['sourceRefs'],'areaPoints2':Polygon(ring).area,'sourceGroup':style})
                except ValueError:
                    line_held=True;issues.append('Style-specific linework exceeded bounds')
            if len(cells)+len(alternatives)>80 or sum(len(c['ring']) for c in cells+alternatives)>1200:
                line_held=True;issues.append('Style-specific candidates exceed bounds; alternative sets omitted')
            else:
                for c in alternatives:
                    cells.append({'id':f'cell-{len(cells)+1}',**c})
                if alternatives:issues.append('Solid and dashed stroke alternatives retained; verify their roof/annotation semantics and level scope')
        result['topology']={'schemaVersion':1,'cells':cells,'issues':issues,'held':line_held or bool(counts.get('formOrImageOmitted')) or bool(details.get('invalid') or details.get('nested')),'unclosed':bool(details.get('unclosed')),'segmentCount':len(segments),'lines':[{'ref':r,'a':list(g.coords[0]),'b':list(g.coords[1]),'style':s,**({'precision':stroke_precision[r]} if r in stroke_precision else {})} for r,g,s in zip(refs,segments,styles)]}
    return result

if __name__=='__main__':
    try:print(json.dumps(extract_pdf(sys.argv[1],int(sys.argv[2].split(':')[0]),sys.argv[2].endswith(':roof')),allow_nan=False,separators=(',',':')))
    except Exception as e:print(json.dumps({'error':str(e)[:350]}));sys.exit(1)
