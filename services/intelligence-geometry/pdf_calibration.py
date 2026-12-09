"""Conservative same-page scale evidence from literal labels and ticked lines.
A printed scale is a hypothesis, not permission to calibrate a different view.
Only exact source strokes are returned; no AI or cross-page scale assumption.
"""
import re
from math import hypot, isfinite
from shapely.geometry import Point
from shapely.strtree import STRtree

SCALE=re.compile(r'^\s*scale\s*1\s*:\s*(\d{1,5})\s*$',re.I)
LABEL=re.compile(r'^\s*(\d{1,3}(?:,\d{3})+|\d{2,5})\s*(?:mm)?\s*$',re.I)

class ScaleTextLocations:
    """Optional display evidence, never an input to calibration acceptance.

    Retain font-metric bounds only for visible Tj runs with known glyph
    widths and text state. Complex text and form XObjects are omitted rather
    than assigned approximate locations. Adjacent literal fragments can make
    one scale label (the supplied plan draws 'Scale 1:', '1', '00' separately).
    pypdf is already pinned by the worker; its native font map supplies widths.
    """
    def __init__(self, width, height):
        self.width=width;self.height=height;self.fragments=[];self.shows=[]
        self.state={'Tc':0.,'Tw':0.,'Tz':100.,'Ts':0.,'Tr':0};self.stack=[];self.form_depth=0

    def before(self, op, args, cm, tm):
        if op==b'Do':self.form_depth+=1;return
        if self.form_depth:return
        if op==b'q':self.stack.append(dict(self.state))
        elif op==b'Q':
            if self.stack:self.state=self.stack.pop()
        elif op in (b'Tc',b'Tw',b'Tz',b'Ts',b'Tr'):
            try:self.state[op.decode()]=float(args[0])
            except (ValueError,TypeError,IndexError):self.state['Tr']=3
        elif op==b'Tf':
            try:self.state['fontName']=str(args[0]);self.state['fontSize']=float(args[1])
            except (ValueError,TypeError,IndexError):self.state['Tr']=3
        elif op==b'BT':self.shows=[]
        elif op==b'Tj':self.shows.append((list(cm),list(tm),dict(self.state),args[0]))
        elif op in (b'TJ',b"'",b'"'):self.shows.append(None)

    def after(self, op, _args, _cm, _tm):
        if op==b'Do':self.form_depth=max(0,self.form_depth-1);self.shows=[]

    def visit(self, text, cm, tm, font, size):
        shows=self.shows;self.shows=[]
        if self.form_depth or not 1<=len(shows)<=8 or any(s is None for s in shows) or len(self.fragments)>=1024:return
        raw=text.strip('\r\n');t=raw.strip()
        if not t or len(raw)>60 or not (re.match(r'^scale\b',t,re.I) or re.fullmatch(r'[\d\s:]+',t)):return
        scm,stm,_,_=shows[0]
        if any(abs(x-y)>1e-7 for x,y in zip([*cm,*tm],[*scm,*stm])) or any(s[2]['Tr'] not in (0,1,2) for s in shows):return
        if any(s[2].get('fontSize')!=size or s[2].get('fontName')!=shows[0][2].get('fontName') for s in shows):return
        if font is None or font.get('/Subtype') not in ('/Type0','/Type1','/TrueType') or str(font.get('/Encoding','')).endswith('-V'):return
        try:
            # No average or guessed font width: every glyph needs its native
            # width, or the PDF's explicit CID default width.
            from pypdf._cmap import build_char_map_from_dict, build_font_width_map, get_actual_str_key
            metric_font=font['/DescendantFonts'][0].get_object() if '/DescendantFonts' in font else font
            descriptor=metric_font['/FontDescriptor'].get_object()
            descent=float(descriptor['/Descent']);ascent=float(descriptor['/Ascent'])
            _,_,encoding,cmap=build_char_map_from_dict(200,font)
            widths=build_font_width_map(font,0);pieces=[]
            if not 0<size<=200 or not -2000<=descent<ascent<=3000:return
            for scm,stm,state,operand in shows:
                if isinstance(operand,str):part=operand
                else:
                    encoded=operand.decode(encoding) if isinstance(encoding,str) else ''.join(encoding[x] for x in operand)
                    part=''.join(cmap.get(x,x) for x in encoded)
                advances=[]
                for char in part:
                    key=get_actual_str_key(char,encoding,cmap)
                    if key in widths:advances.append(float(widths[key]))
                    elif '/DescendantFonts' in font and '/DW' in metric_font:advances.append(float(metric_font['/DW']))
                    else:return
                if not part or not 0<state['Tz']<=1000:return
                advance=(sum(advances)*size/1000+len(part)*state['Tc']+part.count(' ')*state['Tw'])*state['Tz']/100
                if not isfinite(advance) or advance<=0:return
                a,b,c,d,e,f=scm
                def transform(x,y):
                    tx=stm[0]*x+stm[2]*y+stm[4];ty=stm[1]*x+stm[3]*y+stm[5]
                    return (a*tx+c*ty+e,b*tx+d*ty+f)
                origin=transform(0,state['Ts']);end=transform(advance,state['Ts'])
                corners=[transform(x,y+state['Ts']) for x in (0,advance) for y in (descent*size/1000,ascent*size/1000)]
                bounds=[min(x for x,_ in corners),min(y for _,y in corners),max(x for x,_ in corners),max(y for _,y in corners)]
                if not all(isfinite(v) for v in bounds) or bounds[0]<0 or bounds[1]<0 or bounds[2]>self.width or bounds[3]>self.height:return
                # Scale marks are restricted to ordinary horizontal source
                # text; rotated labels remain text without a highlight box.
                if end[0]<=origin[0] or abs(end[1]-origin[1])>1e-5:return
                if pieces and (abs(origin[1]-pieces[-1]['origin'][1])>.2 or not -.2<=origin[0]-pieces[-1]['end'][0]<=max(1,(bounds[3]-bounds[1])*.6)):return
                pieces.append({'text':part,'origin':origin,'end':end,'bounds':bounds})
            if ''.join(p['text'] for p in pieces)!=raw:return
            bounds=[min(p['bounds'][0] for p in pieces),min(p['bounds'][1] for p in pieces),max(p['bounds'][2] for p in pieces),max(p['bounds'][3] for p in pieces)]
            self.fragments.append({'text':raw,'origin':pieces[0]['origin'],'end':pieces[-1]['end'],'bounds':bounds})
        except (ValueError,TypeError,KeyError,IndexError,AttributeError):
            return

    def marks(self, scales):
        result=[];seen=set()
        for i,fragment in enumerate(self.fragments):
            if not re.match(r'^\s*scale\b',fragment['text'],re.I):continue
            group=[fragment];text=fragment['text'];last=fragment
            for following in self.fragments[i+1:i+4]:
                if not re.fullmatch(r'[\d\s:]+',following['text']):break
                h=last['bounds'][3]-last['bounds'][1]
                if abs(following['origin'][1]-last['origin'][1])>.2 or not -.2<=following['origin'][0]-last['end'][0]<=max(1,h*.6):break
                group.append(following);text+=following['text'];last=following
            match=SCALE.fullmatch(text)
            if not match or int(match[1]) not in scales:continue
            bounds=[min(x['bounds'][0] for x in group),min(x['bounds'][1] for x in group),max(x['bounds'][2] for x in group),max(x['bounds'][3] for x in group)]
            key=tuple(round(v,5) for v in bounds)
            if key in seen:continue
            seen.add(key);result.append({'id':f'scale-text-{len(result)+1}','text':text.strip(),'denominator':int(match[1]),'bounds':bounds,'basis':'pdf-text-font-metrics'})
            if len(result)==12:break
        return result

def calibration(page,rows,width,height,*,observations=False):
    if not rows:return None
    labels=[];scales=set();not_to_scale=False;locations=ScaleTextLocations(width,height)
    def visit(text,cm,tm,font,size):
        if observations:locations.visit(text,cm,tm,font,size)
        t=text.strip();s=SCALE.fullmatch(t)
        if s:scales.add(int(s[1]));return
        m=LABEL.fullmatch(t)
        if not m or len(labels)>=200:return
        value=int(m[1].replace(',',''))
        if not 200<=value<=100000:return
        a,b,c,d,e,f=cm; x,y=tm[4:6]
        origin=(a*x+c*y+e,b*x+d*y+f)
        u=(a*tm[0]+c*tm[1],b*tm[0]+d*tm[1]);n=hypot(*u)
        if n and 0<=origin[0]<=width and 0<=origin[1]<=height:labels.append((t,value,origin,(u[0]/n,u[1]/n)))
    text=page.extract_text(visitor_text=visit,**({'visitor_operand_before':locations.before,'visitor_operand_after':locations.after} if observations else {})) or ""
    scales.update(int(m[1]) for line in text.splitlines() if (m:=SCALE.fullmatch(line)))
    # Full selected-page text is inspected, rather than the bounded dossier excerpts.
    all_scales={int(x) for x in re.findall(r'(?<![\d:])1\s*:\s*(\d{1,5})(?!\d)',text)}|scales
    not_to_scale=bool(re.search(r'\bnot\s+to\s+scale\b|\bN\s*\.\s*T\s*\.\s*S\b|\bNTS\b',text,re.I))
    if observations:
        if len(all_scales)>12:return {'scales':sorted(all_scales)[:12],'notToScale':not_to_scale,'incomplete':True,'dimensions':[]}
        factor=None
    else:
        if len(scales)!=1 or not 1<=next(iter(scales))<=100000:return None
        scale=next(iter(scales));factor=scale*.0254/72
    # A matching printed number alone is insufficient. Require a nearby
    # aligned line with a physical length match and transverse marks at both ends.
    lines=[r for r in rows if r[2]=='solid'];tree=STRtree([r[0] for r in lines]);out=[];used=set()
    ambiguous=0
    for label,value,p,u in labels:
        if factor is not None and value/1000/factor<8:continue
        matches={}
        for idx in tree.query(Point(p).buffer(16)):
            g,ref,_,_=lines[int(idx)];a,b=g.coords[0],g.coords[-1]
            if g.length<8 or factor is not None and abs(g.length*factor-value/1000)>max(.001,value/1000*.005):continue
            v=((b[0]-a[0])/g.length,(b[1]-a[1])/g.length)
            if abs(v[0]*u[1]-v[1]*u[0])>.04:continue
            t=g.project(Point(p));dist=g.distance(Point(p))
            if dist>8 or t<g.length*.03 or t>g.length*.97:continue
            ticks=[]
            for pt in (a,b):
                mark=[]
                for j in tree.query(Point(pt).buffer(.15)):
                    h,r,_,_=lines[int(j)];z=h.length
                    if not 1<=z<=12 or h.distance(Point(pt))>.15:continue
                    c,d=h.coords[0],h.coords[-1];cross=abs((d[0]-c[0])*v[1]-(d[1]-c[1])*v[0])/z
                    if cross>.4 and .15*z<=h.project(Point(pt))<=.85*z:mark.append(r)
                if not mark:break
                ticks.append(mark[0])
            if len(ticks)!=2:continue
            key=tuple(sorted(tuple(round(x,3) for x in pt) for pt in (a,b)))
            matches.setdefault(key,{'label':label,'metres':value/1000,'a':list(a),'b':list(b),'ref':ref,'tickRefs':ticks})
        # Ambiguous matches are not chosen by ranking.
        if len(matches)==1:
            key,match=next(iter(matches.items()))
            if key not in used:out.append(match);used.add(key)
        elif len(matches)>1:ambiguous+=1
        if len(out)>=12:break
    if observations:
        result={'scales':sorted(all_scales),'notToScale':not_to_scale,'incomplete':len(labels)>=200 or len(out)>=12 or ambiguous>0,'dimensions':out}
        marks=locations.marks(all_scales)
        if marks:result['scaleMarks']=marks
        return result
    return {'denominator':scale,'dimensions':out,'reviewRequired':True}
