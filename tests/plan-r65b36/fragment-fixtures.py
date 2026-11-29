"""Generate actual PDFs, independent physical truth and source station registration.
No project/customer data; section orientation deliberately differs from plan.
"""
import fitz, json, math, random, sys
from pathlib import Path
out=Path(sys.argv[1]);out.mkdir(parents=True,exist_ok=True)
rng=random.Random(635360);doc=fitz.open();cases=[]
for i in range(32):
    kind='valid' if i%2==0 else 'conflict'
    w1,w2,h1,h2=[rng.randint(20,60)/10 for _ in range(4)]; W=w1+w2;H=h1+h2
    # Independent graphic spans deliberately unrelated to physical proportions.
    X=[140,340,760];Y=[270,440,680]; raw=[f'{round(w1*1000)}',f'{round(w2*1000)}',f'{h1:.1f} m',f'{h2:.1f} m']
    views=[]
    for which in ['plan','section']:
        page=doc.new_page(width=1000,height=850); dims=[];zones=[]
        def dim(a,b,text,zone,axis,stations,missing=False,duplicate=False,missing_label=False):
            a,b=fitz.Point(a),fitz.Point(b);vertical=abs(a.x-b.x)<1e-9;page.draw_line(a,b)
            for j,p in enumerate([a,b]):
                if missing and j==0:continue
                d=fitz.Point(4,0) if vertical else fitz.Point(0,4)
                style=(i%4 if kind=='valid' else 0)
                if style==1 or style==3 and j==0:
                    inward=fitz.Point(0,6 if j==0 else -6) if vertical else fitz.Point(6 if j==0 else -6,0)
                    page.draw_line(p,p+inward+d);page.draw_line(p,p+inward-d)
                elif style==2 or style==3 and j==1:
                    page.draw_line(p-d*.75,p+d*6)
                else:page.draw_line(p-d,p+d)
                if duplicate and j==0:page.draw_line(p-d*1.5,p+d*1.5)
            tw=fitz.get_text_length(text,fontsize=8)
            if not missing_label:
                if vertical:page.insert_text((a.x-3,(a.y+b.y)/2+tw/2),text,fontsize=8,rotate=90)
                else:
                    if which=='plan' and zone=='width' and stations==['a','b']:
                        # Two separately positioned text operators. Deliberately
                        # leave a small break so actual PDF.js emits two items.
                        fs=4; left=text[:2];right=text[2:];x=(a.x+b.x)/2-5
                        page.insert_text((x,a.y-3),left,fontsize=fs)
                        page.insert_text((x+fitz.get_text_length(left,fontsize=fs)+2.2,a.y-3),right,fontsize=fs)
                    else:page.insert_text(((a.x+b.x)/2-tw/2,a.y-3),text,fontsize=8)
            dims.append(dict(raw=text,a=list(a),b=list(b),zone=zone,axis=axis,stations=stations,parts=[text[:2],text[2:]] if which=='plan' and zone=='width' and stations==['a','b'] else None))
        if which=='plan':
            dim((X[0],110),(X[1],110),raw[0],'width','x',['a','b'],missing_label=kind=='missing_label')
            dim((X[1],160),(X[2],160),raw[1],'width','x',['b','c'],missing=kind=='missing_mark',duplicate=kind=='ambiguous_mark')
            dim((850,Y[0]),(850,Y[1]),raw[2],'height','y',['a','b'])
            dim((900,Y[1]),(900,Y[2]),raw[3],'height','y',['b','c'])
            page.draw_rect(fitz.Rect(X[0],Y[0],X[2],Y[2]));page.draw_line((X[0],Y[1]),(X[2],Y[1]));page.insert_text((130,790),'All dimensions in mm',fontsize=8)
            zones=[dict(id='width',box=[110,80,790,190],axis='x',stations=list(zip(['a','b','c'],[(x,110) for x in X]))),dict(id='height',box=[820,240,930,710],axis='y',stations=list(zip(['a','b','c'],[(850,y) for y in Y])))]
            rotation=0
        else:
            text=f'{W+(0.2 if kind=="conflict" else 0):.1f} m'
            dim((180,140),(820,140),text,'width','x',['c','a']);page.draw_line((180,300),(820,300))
            zones=[dict(id='width',box=[140,110,860,175],axis='x',stations=[('c',(180,140)),('a',(820,140))])]
            rotation=[0,90,180,270][(i//8+i%4)%4]
        if i%3==0:page.set_cropbox(fitz.Rect(40,35,960,815))
        page.set_rotation(rotation)
        # Independent mapping through PyMuPDF crop and rotation matrices.
        crop=page.cropbox_position;scale=min(3000/page.rect.width,4)
        def point(q):
            p=(fitz.Point(q)-crop)*page.rotation_matrix;return [p.x*scale,p.y*scale]
        def box(b):
            x,y,u,v=b;ps=[point(p) for p in [(x,y),(u,y),(u,v),(x,v)]];xx=[p[0] for p in ps];yy=[p[1] for p in ps];return dict(x=min(xx),y=min(yy),width=max(xx)-min(xx),height=max(yy)-min(yy))
        for z in zones:
            local='y' if rotation%180 and z['axis']=='x' else z['axis'];idx=0 if local=='x' else 1
            z['registration']=[dict(localAxis=local,physicalAxis=z['axis'],stations=[dict(id=k,pixel=point(p)[idx]) for k,p in z.pop('stations')])];z['box']=box(z['box']);z.pop('axis')
        for d in dims:d['a']=point(d['a']);d['b']=point(d['b'])
        v=dict(sourceId=which,index=page.number,rotation=rotation,scale=scale,width=math.ceil(page.rect.width*scale),height=math.ceil(page.rect.height*scale),zones=zones,dims=dims)
        if which=='plan':v['stations']={'x':[dict(id=k,pixel=point((x,Y[0]))[0]) for k,x in zip('abc',X)],'y':[dict(id=k,pixel=point((X[0],y))[1]) for k,y in zip('abc',Y)]}
        views.append(v)
    # Different pitches achieve a common ridge level with different runs.
    rise=1.5;k1=math.hypot(h1,rise);k2=math.hypot(h2,rise)
    cases.append(dict(id=i,kind=kind,views=views,expected=dict(plan=W*H,gross=W*(k1+k2),ridge=W,perimeter=2*W+2*(k1+k2),pitch1=math.degrees(math.atan(rise/h1)),pitch2=math.degrees(math.atan(rise/h2)))))
doc.save(out/'plans.pdf');doc.close();(out/'expected.json').write_text(json.dumps(cases))
