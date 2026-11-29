"""Independent deterministic 3D oracle. Fixture roles/coordinates known at generation;
not extraction accuracy. GEOS verifies projected polygons and independent 3D
triangle cross products and endpoint identities establish areas and lengths."""
import json, random, math, sys
from shapely.geometry import Polygon
from shapely.ops import unary_union
rng=random.Random(6534)
def norm(a): return math.sqrt(sum(x*x for x in a))
def sub(a,b): return tuple(x-y for x,y in zip(a,b))
def cross(a,b): return (a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0])
def area3(r): return sum(norm(cross(sub(r[i],r[0]),sub(r[i+1],r[0])))/2 for i in range(1,len(r)-1))
def cite(raw,source='plan'): return dict(sourceId=source,locator='oracle:'+raw,raw=raw)
def case(i):
    half=rng.randint(4,12); w=2*half+rng.randint(3,24); h=2*half; rise=rng.randint(1,6); z0=rng.randint(-2,10); mode=['gable','hip','valley','flat'][i%4]
    if mode=='flat': rise=0
    # Vertex elevations are independently assigned; gradients are not used for oracle output.
    a=(0,0,z0); b=(w,0,z0); c=(w,h,z0); d=(0,h,z0)
    l=(half if mode=='hip' else 0,half,z0+(-rise if mode=='valley' else rise)); rr=(w-half if mode=='hip' else w,half,l[2]);
    rings=[[a,b,rr,l],[l,rr,c,d]]; downs=[(l,(l[0],0,z0)),(l,(l[0],h,z0))]
    if mode=='hip': rings += [[a,l,d],[b,c,rr]]; downs += [(l,(0,half,z0)),(rr,(w,half,z0))]
    if mode=='valley': downs=[(a,l),(d,l)]
    opening=[(1,1,z0+(-rise if mode=='valley' else rise)/half),(2,1,z0+(-rise if mode=='valley' else rise)/half),(2,2,z0+2*(-rise if mode=='valley' else rise)/half),(1,2,z0+2*(-rise if mode=='valley' else rise)/half)] if mode!='hip' else []
    # Distinct source pixel stations, deliberately uneven.
    pts=[a,b,c,d]+[p for r in rings for p in r]+[p for pair in downs for p in pair]+opening
    stations={}; ids={}; dims=[]
    for axis,k in [('x',0),('y',1)]:
        vals=sorted({p[k] for p in pts}); ids[axis]={v:f'{axis}{j}' for j,v in enumerate(vals)}; px=5; stations[axis]=[]
        for j,v in enumerate(vals):
            px+=rng.randint(25,90);stations[axis].append(dict(id=ids[axis][v],pixel=px));
            if j: 
                text=f'{v-vals[j-1]} m';dims.append(dict(id=f'{axis}d{j}',axis=axis,**{'from':ids[axis][vals[j-1]],'to':ids[axis][v]},text=text,cite=cite(text)))
        text=f'{vals[-1]-vals[0]} m';dims.append(dict(id=axis+'overall',axis=axis,**{'from':ids[axis][vals[0]],'to':ids[axis][vals[-1]]},text=text,cite=cite(text,'section')))
    def p(q):return dict(x=ids['x'][q[0]],y=ids['y'][q[1]])
    def ring(id,r):return dict(id=id,points=list(map(p,r)),cite=cite(id))
    sources=[dict(id='plan',documentHash='a'*64,revision='r1',pageIndex=0,viewId='roof',kind='plan'),dict(id='section',documentHash='b'*64,revision='r1',pageIndex=1,viewId='section',kind='section')]
    binding=dict(revision='r1',sources=sources,planId='plan',rasterSha256='c'*64,sourceWidth=1000,sourceHeight=1000)
    faces=[]
    for j,r in enumerate(rings):
        start,end=downs[j]; pitch=math.degrees(math.atan(rise/half));faces.append(dict(**ring(f'f{j}',r),pitchDeg=pitch,pitchEvidence=cite(str(pitch),'section'),directionEvidence=cite('downhill'),downhill={'from':p(start),'to':p(end)}))
    inp=dict(**binding,scaleSpreadLimitPct=2,stations=stations,dimensions=dims,footprints=[ring('footprint',[a,b,c,d])],faces=faces,heights=[dict(id='RL',faceId='f0',at=p(a),metres=z0,cite=cite(str(z0),'section'))],openings=[dict(**ring('opening',opening),faceId='f0')] if opening else [],scope=dict(facesComplete=True,openingsComplete=True,cite=cite('fixture scope')))
    plan=unary_union([Polygon([(p[0],p[1]) for p in r]) for r in rings]).area
    gross=sum(area3(r) for r in rings); deduct=area3(opening) if opening else 0
    ledger={}
    for j,r in enumerate(rings):
        for k,a1 in enumerate(r):
            b1=r[(k+1)%len(r)]; key=tuple(sorted([a1,b1]));ledger.setdefault(key,[]).append(j)
    edges=[]
    for (a1,b1),fs in ledger.items():
        kind='perimeter' if len(fs)==1 else 'coplanar' if mode=='flat' else 'valley' if mode=='valley' else 'ridge' if a1[2]==b1[2] else 'hip';edges.append(dict(a=a1,b=b1,length=norm(sub(a1,b1)),kind=kind,faces=len(fs)))
    return dict(id=i,mode=mode,binding=binding,input=inp,expected=dict(plan=plan,gross=gross,opening=deduct,net=gross-deduct,edges=edges,openingCount=int(bool(opening))))
json.dump([case(i) for i in range(400)],sys.stdout,separators=(',',':'))
