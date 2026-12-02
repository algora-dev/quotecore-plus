"""Planar CAD polygonization, with no snapping, no assumed pitch, no hidden repair.
Every resulting boundary has explicit originating line references. Nested cycles
are candidate cells, not automatically classified openings or roof surfaces.
"""
from shapely.geometry import LineString
from shapely.ops import unary_union, polygonize_full
from shapely.geometry.polygon import orient
from shapely.strtree import STRtree
from math import hypot,isfinite

SUPPORTED={'LINE','LWPOLYLINE','POLYLINE'}
MAX_SEGMENTS=3000

def planar_dxf(entities,scale):
    segments=[]; refs=[]; issues=[]; origin=None
    def add(a,b,ref):
        nonlocal origin
        a=tuple(float(x)*scale for x in a); b=tuple(float(x)*scale for x in b)
        if not all(isfinite(x) and abs(x)<=1e8 for x in (*a,*b)):raise ValueError('Invalid CAD coordinates')
        if origin is None:origin=a
        if abs(a[2]-origin[2])>1e-6 or abs(b[2]-origin[2])>1e-6:raise ValueError('2D linework is not coplanar in XY; select explicit 3D faces instead')
        a=(a[0]-origin[0],a[1]-origin[1]);b=(b[0]-origin[0],b[1]-origin[1])
        if hypot(a[0]-b[0],a[1]-b[1])<=1e-8:issues.append('Degenerate source segment omitted');return
        if len(segments)>=MAX_SEGMENTS:raise ValueError('Planar linework exceeds segment limit')
        segments.append(LineString([a,b]));refs.append(ref)
    for e in entities:
        t=e.dxftype();ref=f'DXF:{e.dxf.handle}:{e.dxf.layer}'
        if t=='LINE':add(e.dxf.start,e.dxf.end,ref);continue
        if t=='LWPOLYLINE':
            if any(abs(v[4])>1e-12 for v in e.get_points('xyseb')):issues.append('Curved polyline omitted');continue
            pts=list(e.vertices_in_wcs());closed=e.closed
        elif t=='POLYLINE' and e.is_2d_polyline:
            if any(abs(v.dxf.bulge)>1e-12 for v in e.vertices):issues.append('Curved polyline omitted');continue
            pts=list(e.points_in_wcs());closed=e.is_closed
        else:issues.append(f'Unsupported {t} on selected planar layer omitted');continue
        if closed and pts:pts.append(pts[0])
        for a,b in zip(pts,pts[1:]):add(a,b,ref)
    if not segments:return [0,0,0],[],issues+['No supported planar linework']
    return polygonize_segments(segments,refs,list(origin),issues)

def polygonize_segments(segments,refs,origin,issues,details=None):
    """Shared exact noding and source-bound polygonization for CAD and PDF."""
    noded=unary_union(segments)
    cells,cuts,dangles,invalid=polygonize_full(noded)
    if details is not None:
        details.update(unclosed=not cuts.is_empty or not dangles.is_empty,invalid=not invalid.is_empty,nested=False)
    if not cuts.is_empty or not dangles.is_empty or not invalid.is_empty:issues.append('Unclosed, dangling or invalid linework remains; no automatic gap repair')
    if sum(s.length for s in segments)-noded.length>max(1e-7,noded.length*1e-8):issues.append('Duplicate or overlapping source lines detected')
    tree=STRtree(segments);faces=[]
    for poly in sorted(cells.geoms,key=lambda p:(p.bounds,p.area)):
        if not poly.is_valid or poly.area<=1e-10:continue
        poly=orient(poly,sign=1.0); boundary=poly.boundary
        source=sorted({refs[int(i)] for i in tree.query(boundary) if segments[int(i)].intersection(boundary).length>1e-8})
        if not source or len(source)>300:raise ValueError('Planar cell source reference limit')
        if poly.interiors:
            issues.append('Nested planar cycles require explicit roof/opening classification')
            if details is not None:details['nested']=True
        ring=lambda r:[[x,y,0] for x,y in list(r.coords)[:-1]]
        faces.append({'id':f'cell-{len(faces)+1}','sourceRefs':source,'outer':ring(poly.exterior),'holes':[ring(r) for r in poly.interiors]})
    if len(faces)>80 or sum(len(f['outer'])+sum(map(len,f['holes'])) for f in faces)>1200:raise ValueError('Planar face/vertex limit')
    return list(origin),faces,issues+['Planar linework candidates only; pitch, elevations, openings and roof scope are not established']
