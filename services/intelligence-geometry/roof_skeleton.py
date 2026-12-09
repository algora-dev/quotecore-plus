"""Review-only roof candidates from bounded PDF stroke evidence.
No commercial quantities, inferred concealed roofs, or approval. Existing exact
polygonization is unchanged; this is a candidate filter before it.
"""
from math import hypot
from shapely.geometry import LineString, Polygon, Point
from shapely.ops import unary_union, nearest_points
from linework import polygonize_segments

MAX_RAW=30000

def _length(a,b):return hypot(b[0]-a[0],b[1]-a[1])

def reduce_strokes(rows,limit):
    """Prioritize long, continuous, non-repetitive stroke cohorts before the cap.
    Never use colour as a proof of roof semantics. Return exact original lines.
    """
    if len(rows)<=limit:return rows,False
    # Cohorts retain CAD pen distinctions. Repetitive short / light / coloured
    # strokes are downranked, not interpreted as a roof boundary.
    counts={}
    for g,r,s,c in rows:
        key=(s,c);counts[key]=counts.get(key,0)+1
    def score(row):
        g,r,s,c=row
        contrast=1 if c is None else max(.1,1-max(c))
        neutral=1 if c is None or max(c)-min(c)<.05 else .5
        return g.length*contrast*neutral*(.4 if s=='dashed' else 1)/(counts[(s,c)]**.35)
    chosen=sorted(rows,key=lambda r:(-score(r),r[1]))[:limit]
    return chosen,True

def proposal(rows,paths,width,height,cal=None):
    """A coherent group of large adjacent filled regions can locate a plan.
    Filled regions are not roof faces (e.g. drainage catchments). Require stroke
    support and retain this as review-only, independent of commercial geometry.
    """
    # Select candidates by spatial coherence, not a fixed colour or sheet position.
    page_area=width*height
    regions=[(p,Polygon(p['ring'])) for p in paths if p['paint']=='fill' and p['areaPoints2']>page_area*.008 and p['areaPoints2']<page_area*.55]
    if len(regions)>40:return None
    groups=[]; seen=set()
    for i in range(len(regions)):
        if i in seen:continue
        todo=[i]; group=[];seen.add(i)
        while todo:
            j=todo.pop();group.append(j);a=regions[j][1]
            for k,(_,b) in enumerate(regions):
                if k in seen:continue
                if a.intersection(b).area>min(a.area,b.area)*.02:continue
                if a.boundary.intersection(b.boundary.buffer(.05)).length>min(a.length,b.length)*.025:
                    seen.add(k);todo.append(k)
        if len(group)<2:continue
        u=unary_union([regions[j][1] for j in group])
        # PDF coordinate rounding can leave tiny seams; do not silently fill them.
        if u.geom_type!='Polygon' or u.interiors:continue
        groups.append((u,group))
    if not groups:return None
    groups.sort(key=lambda x:-x[0].area)
    if len(groups)>1 and groups[1][0].area>groups[0][0].area*.7:return None
    outline,group=groups[0]; ring=list(outline.exterior.coords)[:-1]
    if len(ring)>100:return None
    minlen=max(width,height)*.008
    # Require continuous strokes following much of the proposed perimeter.
    near=outline.boundary.buffer(6)
    support=[g for g,r,s,c in rows if s=='solid' and g.length>=minlen and g.intersection(near).length>g.length*.75]
    if not support or unary_union(support).buffer(4).intersection(outline.boundary).length<outline.length*.65:return None
    # Darker and less repetitive pen cohorts are a preference, not classification.
    # Limit to long source lines inside the outline; discard perimeter duplicates.
    inside=outline.buffer(.1); candidates=[]
    for g,r,s,c in rows:
        if s!='solid' or g.length<minlen or c is None or max(c)>.65 or max(c)-min(c)>.08:continue
        if g.intersection(inside).length<g.length*.95 or g.intersection(near).length>g.length*.65:continue
        a,b=tuple(g.coords[0]),tuple(g.coords[-1]); candidates.append((a,b,r))
    if len(candidates)>500:return None
    lines=consolidate(candidates, min(9,max(width,height)*.0075))
    # Establish a bounded source-point inference band at extraction time.
    # The initial reference scale limits this inference; later uniform calibration
    # projects BOTH movements and bands without rebuilding source connectivity.
    # These bands are drawing-repair evidence, never construction tolerances.
    metres_per_point=calibrated_factor(cal)
    tol=min(20.,.15/metres_per_point) if metres_per_point else 5.
    axis_tol=max(tol,min(5.,.20/metres_per_point)) if metres_per_point else tol
    # First preserve the strongest established network. Repeated strokes can
    # still be incomplete; do not throw away a long run with one anchored end.
    def near_end(p,line):
        pt=Point(p)
        return outline.boundary.distance(pt)<=tol or any(other is not line and LineString([other['a'],other['b']]).distance(pt)<=tol for other in lines)
    for l in lines:
        anchors=[near_end(l[k],l) for k in ('a','b')]
        l['preferred']=len(l['refs'])>=2 and (all(anchors) or (any(anchors) and _length(l['a'],l['b'])>=minlen*3))
        l['connected']=False
    outline_refs=[regions[j][0]['id'] for j in group]
    ring=list(outline.simplify(1e-6,preserve_topology=True).exterior.coords)[:-1]
    if len(ring)>100 or any(len(l['refs'])>300 for l in lines):return None
    chosen=[(i,l) for i,l in enumerate(lines) if l['preferred']]
    if len(chosen)>100:return None
    faces,graph,joins=complete_graph(ring,[l for _,l in chosen],tol,axis_tol)
    # Preserve lower confidence strokes. A single stroke may bridge a missing
    # connection, but do not promote arbitrary arrows or flashing edges just
    # because they happen to partition an otherwise coherent roof.
    for _ in range(4):
        loose=[(g[k],g) for g in graph for k in ('a','b') if not g[k+'Connected']]
        if not loose:break
        trial=[]
        for idx,l in enumerate(lines):
            if l['preferred']:continue
            g=LineString([l['a'],l['b']]);
            if g.length<minlen*2:continue
            # A candidate needs a loose endpoint at one end, and an existing
            # graph or perimeter anchor at the other. No arbitrary gap lines.
            for a,b in ((l['a'],l['b']),(l['b'],l['a'])):
                if not any(_length(a,p)<=tol for p,_ in loose):continue
                if outline.boundary.distance(Point(b))>tol and not any(LineString([v['a'],v['b']]).distance(Point(b))<=tol for v in graph):continue
                # Parallel near-overlaps are decorative duplicates, not bridges.
                if any(g.intersection(LineString([v['a'],v['b']]).buffer(tol)).length>g.length*.75 for v in graph):continue
                trial.append(idx);break
        if len(trial)!=1 or len(chosen)>=100:break
        idx=trial[0];candidate=chosen+[(idx,lines[idx])]
        f,g,j=complete_graph(ring,[l for _,l in candidate],tol,axis_tol)
        if len(f)<=len(faces) or sum(not v[k+'Connected'] for v in g for k in ('a','b'))>=len(loose):break
        lines[idx]['preferred']=True;chosen=candidate;faces,graph,joins=f,g,j
    for (idx,l),g in zip(chosen,graph):
        l['connected']=g['aConnected'] and g['bConnected']
        g['run']=idx
    for j in joins:j['run']=chosen[j['run']][0]
    if len(faces)>80 or sum(map(len,faces))>1200:return None
    return {'outline':ring,'outlineRefs':outline_refs,'lines':lines,'faces':faces,
            'boundaryProvenance':{'basis':'adjacent-fill-union','purpose':'unconfirmed','sourceRefs':outline_refs},
            'connectivity':{'basis':'source-relative','referenceMetresPerPoint':metres_per_point,
                            'tolerancePoints':tol,'toleranceMetres':tol*metres_per_point if metres_per_point else None,
                            'axisTolerancePoints':axis_tol,'runs':graph,'joins':joins},'reviewRequired':True}

def calibrated_factor(cal):
    if not cal:return None
    dims=cal['dimensions']
    for i,a in enumerate(dims):
        ax,ay=a['b'][0]-a['a'][0],a['b'][1]-a['a'][1]
        for b in dims[i+1:]:
            bx,by=b['b'][0]-b['a'][0],b['b'][1]-b['a'][1]
            if hypot(ax,ay)*hypot(bx,by)>0 and abs(ax*by-ay*bx)/(hypot(ax,ay)*hypot(bx,by))>.2:
                return cal['denominator']*.0254/72
    return None

def preview_faces(ring,lines):
    """Compatibility wrapper for the earlier candidate-only test API."""
    if not lines:return []
    return complete_graph(ring,lines,5.)[0]

def complete_graph(ring,lines,tol,axis_tol=None):
    """Bounded candidate noding before semantic classification. Each changed
    endpoint is recorded against its original centreline. Exact native source
    topology is untouched. Ambiguous or unsupported joins remain open.
    """
    if len(lines)>100:return [],[],[]
    ring=list(map(tuple,ring));axis_tol=axis_tol if axis_tol is not None else tol
    poly=Polygon(ring);boundary=poly.boundary
    points=[tuple(l[k]) for l in lines for k in ('a','b')]
    groups=[]
    # Keep previous well-supported axis clusters. Two trimmed axes can meet
    # within tolerance of *each* endpoint even if their mutual gap is larger.
    def compatible(i,j):
        if i//2==j//2:return False
        p,q=points[i],points[j];a,b=points[i^1],points[j^1]
        la,lb=_length(p,a),_length(q,b)
        if min(la,lb)<1e-7:return False
        u=((a[0]-p[0])/la,(a[1]-p[1])/la);v=((b[0]-q[0])/lb,(b[1]-q[1])/lb)
        if abs(u[0]*v[1]-u[1]*v[0])<.035:
            # Do not weld the ends of nearby parallel roof components, even
            # when both meet the same outline edge. Opposing collinear fragments
            # can share a junction; adjacent parallel axes cannot.
            if abs((q[0]-p[0])*u[1]-(q[1]-p[1])*u[0])>1e-5 or u[0]*v[0]+u[1]*v[1]>0:return _length(p,q)<1e-7
        return _length(p,q)<=max(tol,axis_tol,min(5.,2*tol))
    for i,p in enumerate(points):
        g=next((g for g in groups if all(compatible(i,j) for j in g)),None)
        if g is None:groups.append([i])
        else:g.append(i)
    adjusted=points[:];methods={}
    def acceptable(i,p,bound=tol):
        return _length(points[i],p)<=bound+1e-8 and _length(p,adjusted[i^1])>1e-7 and poly.buffer(1e-6).covers(Point(p))
    def set_group(g,p,method,bound=tol):
        if all(acceptable(i,p,bound) for i in g):
            for i in g:adjusted[i]=p;methods[i]=method
    for g in groups:
        p=points[g[0]];nearest=min(ring,key=lambda v:_length(p,v))
        if all(_length(points[i],nearest)<=tol for i in g):set_group(g,nearest,'outline-corner')
        elif all(boundary.distance(Point(points[i]))<=tol for i in g):set_group(g,tuple(nearest_points(Point(p),boundary)[1].coords[0]),'outline-edge')
        elif len(g)>1:
            xx=xy=yy=rx=ry=0.0
            for i in g:
                a,b=points[2*(i//2):2*(i//2)+2];length=_length(a,b)
                if length<1e-7:continue
                nx,ny=-(b[1]-a[1])/length,(b[0]-a[0])/length;c=nx*a[0]+ny*a[1]
                xx+=nx*nx;xy+=nx*ny;yy+=ny*ny;rx+=nx*c;ry+=ny*c
            det=xx*yy-xy*xy
            fit=((rx*yy-ry*xy)/det,(ry*xx-rx*xy)/det) if det>1e-6 else None
            if fit is not None and all(_length(points[i],fit)<=tol for i in g):set_group(g,fit,'axis-junction')
            elif fit is not None and all(len(lines[i//2].get('refs',[]))>=2 and _length(points[i],fit)<=axis_tol for i in g):
                # Strong multi-stroke axes can meet beyond the ordinary gap
                # limit (e.g. a valley trimmed at a cap edge). Require small
                # perpendicular residual for every axis, and mark the exception.
                residuals=[LineString(points[2*(i//2):2*(i//2)+2]) for i in g]
                if all(abs((fit[0]-v.coords[0][0])*(v.coords[1][1]-v.coords[0][1])-(fit[1]-v.coords[0][1])*(v.coords[1][0]-v.coords[0][0]))/v.length<.1 for v in residuals):
                    set_group(g,fit,'supported-axis-extension',axis_tol)
            elif max(_length(points[i],points[j]) for i in g for j in g)<=tol:
                # Only co-linear fragments may use the parallel fallback.
                a,b=points[2*(g[0]//2):2*(g[0]//2)+2];axis=LineString([a,b]);ux,uy=(b[0]-a[0])/_length(a,b),(b[1]-a[1])/_length(a,b)
                if all(abs((points[i][0]-a[0])*uy-(points[i][1]-a[1])*ux)<1e-5 for i in g):
                    set_group(g,tuple(sum(points[i][k] for i in g)/len(g) for k in (0,1)),'collinear-gap')
    def valid_run(j):
        g=LineString(adjusted[2*j:2*j+2]);return g.length>1e-7 and g.difference(poly.buffer(1e-6)).length<=1e-5
    def connected(i):
        p=Point(adjusted[i]);return boundary.distance(p)<1e-7 or any(j!=i//2 and valid_run(j) and LineString(adjusted[2*j:2*j+2]).distance(p)<1e-7 for j in range(len(lines)))
    # Finish T-junctions against the interior of another run. Extend the source
    # axis first; a perpendicular projection is a bounded review fallback.
    for _ in range(2):
        for i,p in enumerate(adjusted):
            if connected(i):continue
            a=adjusted[i^1];length=_length(a,p)
            if length<1e-7:continue
            ux,uy=(p[0]-a[0])/length,(p[1]-a[1])/length
            axis=LineString([(p[0]-ux*tol,p[1]-uy*tol),(p[0]+ux*tol,p[1]+uy*tol)])
            options=[]
            for j in range(len(lines)):
                if j==i//2 or not valid_run(j):continue
                target=LineString(adjusted[2*j:2*j+2]);q=Point(p)
                if target.distance(q)>tol:continue
                c,d=target.coords;tx,ty=(d[0]-c[0])/target.length,(d[1]-c[1])/target.length
                if abs(ux*ty-uy*tx)<.035:continue # no parallel sideways welding
                hit=axis.intersection(target)
                if hit.geom_type=='Point' and not hit.is_empty:dest=tuple(hit.coords[0]);method='axis-to-run'
                else:dest=tuple(nearest_points(q,target)[1].coords[0]);method='endpoint-to-run'
                if acceptable(i,dest):options.append((dest,method))
            # Multiple physically different destinations are not safe to choose.
            if options and all(_length(options[0][0],q)<1e-6 for q,_ in options):
                adjusted[i],methods[i]=options[0]
    segments=[];refs=[]
    for i,a in enumerate(ring):
        b=ring[(i+1)%len(ring)];edge=LineString([a,b]);nodes=[a,b]
        nodes += [p for p in adjusted if edge.distance(Point(p))<1e-7]
        nodes=sorted(set(nodes),key=lambda p:edge.project(Point(p)))
        for c,d in zip(nodes,nodes[1:]):
            if _length(c,d)>1e-7:segments.append(LineString([c,d]));refs.append('outline:'+str(i))
    graph=[];joins=[]
    for i,l in enumerate(lines):
        a,b=adjusted[2*i:2*i+2];g=LineString([a,b]);valid=g.length>1e-7 and g.difference(poly.buffer(1e-6)).length<=1e-5
        graph.append({'a':a,'b':b,'aConnected':valid and connected(2*i),'bConnected':valid and connected(2*i+1)})
        for k,j in (('a',2*i),('b',2*i+1)):
            if _length(points[j],adjusted[j])>1e-7:joins.append({'run':i,'end':k,'point':adjusted[j],'method':methods[j]})
        if valid:
            nodes=sorted(set([a,b]+[p for p in adjusted if g.distance(Point(p))<1e-7]),key=lambda p:g.project(Point(p)))
            for c,d in zip(nodes,nodes[1:]):
                if _length(c,d)>1e-7:segments.append(LineString([c,d]));refs.append('run:'+str(i))
    try:
        _,faces,_=polygonize_segments(segments,refs,[0,0,0],[])
        return [[v[:2] for v in f['outer']] for f in faces if not f['holes'] and len(f['outer'])<=100],graph,joins
    except (ValueError,ArithmeticError):return [],graph,joins

def consolidate(candidates,tolerance):
    """Collapse coextensive near-parallel strokes into one review centreline.
    Complete-link grouping prevents chaining across neighbouring roof features.
    No transitive merging, no distant parallel runs, no automatic classification.
    """
    def match(a,b,c,d):
        if _length(a,c)+_length(b,d)>_length(a,d)+_length(b,c):c,d=d,c
        la,lb=_length(a,b),_length(c,d)
        if min(la,lb)<=0:return False
        parallel=abs((b[0]-a[0])*(d[1]-c[1])-(b[1]-a[1])*(d[0]-c[0]))/(la*lb)
        ux,uy=(b[0]-a[0])/la,(b[1]-a[1])/la
        along=lambda p,q:abs((p[0]-q[0])*ux+(p[1]-q[1])*uy)
        across=lambda p,q:abs((p[0]-q[0])*uy-(p[1]-q[1])*ux)
        return parallel<.035 and max(along(a,c),along(b,d))<=min(tolerance*1.2,min(la,lb)*.23) and max(across(a,c),across(b,d))<=min(tolerance*.68,min(la,lb)*.18)
    # Exact duplicate centre strokes are stronger evidence than either cap edge.
    def key(a,b):return tuple(sorted((tuple(round(x,2) for x in a),tuple(round(x,2) for x in b))))
    counts={}
    for a,b,r in candidates:counts[key(a,b)]=counts.get(key(a,b),0)+1
    groups=[]
    for a,b,r in sorted(candidates,key=lambda x:(-counts[key(x[0],x[1])],-_length(x[0],x[1]),x[2])):
        group=next((g for g in groups if match(a,b,*g[0][:2]) and (counts[key(*g[0][:2])]>1 or all(match(a,b,c,d) for c,d,_ in g))),None)
        if group is None:groups.append([(a,b,r)])
        else:group.append((a,b,r))
    result=[]
    for group in groups:
        a,b,_=group[0]; aligned=[(c,d) if _length(a,c)+_length(b,d)<=_length(a,d)+_length(b,c) else (d,c) for c,d,_ in group]
        # Median is robust to asymmetric decorative offsets. All source refs retained.
        from statistics import median
        start=list(a) if counts[key(a,b)]>1 else [median(p[0][i] for p in aligned) for i in (0,1)]
        end=list(b) if counts[key(a,b)]>1 else [median(p[1][i] for p in aligned) for i in (0,1)]
        result.append({'a':start,'b':end,'refs':[r for _,_,r in group]})
    return result

def fall_evidence(page,rows,paths,faces):
    """Match a standalone degree label to a nearby vector shaft and triangular
    arrowhead. No direction guessed from text orientation alone. This is evidence
    of a candidate fall arrow, not an approved face assignment."""
    import re
    from math import atan2,degrees
    from shapely.strtree import STRtree
    labels=[]
    def visit(text,cm,tm,font,size):
        m=re.fullmatch(r'\s*(\d{1,2}(?:\.\d+)?)\s*°\s*',text)
        if not m or len(labels)>=80:return
        pitch=float(m[1]);a,b,c,d,e,f=cm;x,y=tm[4:6]
        u=(a*tm[0]+c*tm[1],b*tm[0]+d*tm[1]);length=hypot(*u)
        if 0<pitch<=75 and length:labels.append((pitch,(a*x+c*y+e,b*x+d*y+f),(u[0]/length,u[1]/length)))
    page.extract_text(visitor_text=visit)
    # Use exact filled triangle geometry and its original stroke shaft.
    heads=[(p,Polygon(p['ring'])) for p in paths if p['paint']=='fill' and len(p['ring'])==3 and .2<p['areaPoints2']<60]
    shafts=[r for r in rows if r[2]=='solid' and 6<=r[0].length<=100]
    if not heads or not shafts:return []
    tree=STRtree([r[0] for r in shafts]);htree=STRtree([h[1] for h in heads]);polys=[Polygon(f) for f in faces];out=[]
    for pitch,origin,u in labels:
        matches={}
        for hi in htree.query(Point(origin).buffer(35)):
            head,h=heads[int(hi)];v=head['ring']
            # Find an attached shaft at the midpoint of a triangle side, with
            # the apex beyond the base in the shaft's forward direction.
            for i in range(3):
                a,b,tip=v[i],v[(i+1)%3],v[(i+2)%3];base=((a[0]+b[0])/2,(a[1]+b[1])/2)
                for si in tree.query(Point(base).buffer(.15)):
                    g,ref,_,_=shafts[int(si)];ends=list(g.coords);tail=max(ends,key=lambda p:_length(p,base));end=min(ends,key=lambda p:_length(p,base))
                    if _length(end,base)>.15:continue
                    dx,dy=(end[0]-tail[0])/g.length,(end[1]-tail[1])/g.length
                    if abs(dx*u[1]-dy*u[0])>.05 or abs((tip[0]-base[0])*dy-(tip[1]-base[1])*dx)>.2 or (tip[0]-base[0])*dx+(tip[1]-base[1])*dy<=0:continue
                    if g.distance(Point(origin))>15 or g.project(Point(origin))<g.length*.02 or g.project(Point(origin))>g.length*.98:continue
                    inside=[j for j,poly in enumerate(polys) if poly.buffer(1e-6).covers(Point(origin)) and poly.buffer(1e-6).covers(g) and poly.buffer(1e-6).covers(h)]
                    if len(inside)!=1:continue
                    key=(inside[0],head['id'],tuple(round(k,3) for k in tail),tuple(round(k,3) for k in end))
                    matches.setdefault(key,{'face':inside[0],'pitch':pitch,'downhill':(degrees(atan2(dy,dx))+360)%360,'shaftRef':ref,'headRef':head['id'],'labelPoint':list(origin)})
        if len(matches)==1:out.append(next(iter(matches.values())))
    # Conflicting directions on one proposed face indicate incorrect face boundaries.
    valid=[]
    for i in range(len(faces)):
        found=[v for v in out if v['face']==i]
        if found and all(abs(v['pitch']-found[0]['pitch'])<1e-6 and abs((v['downhill']-found[0]['downhill']+180)%360-180)<2 for v in found):valid.append(found[0])
    return valid
