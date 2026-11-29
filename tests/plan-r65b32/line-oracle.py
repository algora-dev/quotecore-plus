"""Independent GEOS length oracle, no candidate implementation imported.
Integer axis and Pythagorean diagonal vectors avoid precision ambiguity in
GEOS intersections. Source intervals do not overlap; scans may overlap,
reverse, cross, or miss. Labels are known fixture truth, not semantic AI."""
import json,random
from shapely.geometry import LineString, GeometryCollection
from shapely.ops import unary_union
rng=random.Random(65032)
fixtures=[]
for i in range(1000):
    ux,uy=rng.choice([(1,0),(0,1),(3,4),(4,-3),(4,3)])
    ox,oy=350,350
    def pt(t,off=0):return [ox+ux*t-uy*off,oy+uy*t+ux*off]
    refs=[(rng.randint(-35,-25),rng.randint(-15,-5)),(rng.randint(0,10),rng.randint(20,35))]
    ref=[(pt(a),pt(b)) for a,b in refs]
    scans=[]
    for _ in range(rng.randint(0,8)):
        a,b=sorted(rng.sample(range(-40,41),2));off=rng.choice([0,0,0,1,-2]);line=(pt(a,off),pt(b,off));scans.append(line if rng.randrange(2) else line[::-1])
    if i%5==0:scans.append((pt(0,-4),pt(0,4)))
    rr=[LineString(s) for s in ref];ss=[LineString(s) for s in scans]
    r=unary_union(rr);s=unary_union(ss) if ss else GeometryCollection()
    summed=sum(g.length for g in ss)
    expected=[r.length,summed,r.intersection(s).length,r.difference(s).length,s.difference(r).length,summed-s.length]
    fixtures.append({'ref':ref,'scan':scans,'expected':expected})
print(json.dumps(fixtures,separators=(',',':')))
