"""Independent GEOS/Shapely polygon-set oracle. Synthetic fixtures only.
No runtime dependency or application extraction claims."""
import json, random, math
from shapely.geometry import Polygon
from shapely.ops import unary_union
rng = random.Random(6503)
def rect(x,y,w,h): return [(x,y),(x+w,y),(x+w,y+h),(x,y+h)]
def rot_rect(x,y,w,h,angle):
    c,s=math.cos(angle),math.sin(angle)
    return [(x+u*c-v*s,y+u*s+v*c) for u,v in rect(0,0,w,h)]
def outline(poly): return [{'x':x,'y':y} for x,y in poly]
fixtures=[]
for i in range(1000):
    x,y=rng.uniform(150,250),rng.uniform(150,250)
    w,h=rng.uniform(50,150),rng.uniform(50,150)
    mode=i%5
    ref=[rect(x,y,w,h)]
    if mode==0: # translated rectangle
        scan=[rect(x+rng.uniform(-30,30),y+rng.uniform(-30,30),w,h)]
    elif mode==1: # omitted concave extension
        ref=[[(x,y),(x+w,y),(x+w,y+h/2),(x+w/2,y+h/2),(x+w/2,y+h),(x,y+h)]]
        scan=[rect(x,y,w,h/2)]
    elif mode==2: # overlap multiplicity
        scan=[rect(x,y,w,h),rect(x+w/3,y+h/3,w,h)]
    elif mode==3: # proper crossing diagonal / rotated shapes
        ref=[rot_rect(x,y,w,h,rng.uniform(-.6,.6))]
        scan=[rot_rect(x+rng.uniform(-15,15),y+rng.uniform(-15,15),w,h,rng.uniform(-.6,.6))]
    else: # separate sections + valid opening
        ref=[rect(x,y,w,h),rect(x+w+10,y,w/2,h/2)]
        scan=[rect(x,y,w,h)]
    if i%2: scan=[list(reversed(p)) for p in scan]
    roofs=[Polygon(p) for p in ref]; actual=[Polygon(p) for p in scan]
    opening=[rect(x+w/4,y+h/4,w/8,h/8)] if mode==4 else []
    r=unary_union(roofs); a=unary_union(actual)
    expect={'referenceGrossPx2':r.area,'scanGrossPx2':a.area,'scanSummedPx2':sum(p.area for p in actual),'matchedPx2':r.intersection(a).area,'missingPx2':r.difference(a).area,'extraOutsideEvidencePx2':a.difference(r).area,'overlapExcessPx2':sum(p.area for p in actual)-a.area,'openingPx2':sum(Polygon(p).area for p in opening)}
    fixtures.append({'id':i,'reference':[outline(p) for p in ref],'opening':[outline(p) for p in opening],'scan':[outline(p) for p in scan],'expected':expect})
print(json.dumps(fixtures,separators=(',',':')))
