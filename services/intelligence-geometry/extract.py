"""Bounded structured geometry extraction. Never executes drawing instructions or external references.
Output rings in local world XY/Z metres; no commercial quantities or completeness claims.
"""
import hashlib, json, math, sys
from collections import Counter, defaultdict
from pathlib import Path
from shapely.geometry import Polygon
from shapely.ops import unary_union
from shapely.geometry.polygon import orient
from linework import planar_dxf,SUPPORTED
from ifc_evidence import occurrence_evidence

MAX_BYTES=50*1024*1024
MAX_TRIANGLES=30000
MAX_RINGS=80
MAX_VERTICES=1200
TOL=1e-6

def finite(p):
    p=tuple(map(float,p))
    if len(p)!=3 or not all(math.isfinite(x) and abs(x)<=1e8 for x in p): raise ValueError('Invalid model coordinates')
    return p

def plane(ring):
    a=ring[0]
    for i in range(1,len(ring)-1):
        u=[ring[i][j]-a[j] for j in range(3)];v=[ring[i+1][j]-a[j] for j in range(3)]
        n=(u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]);l=math.hypot(*n)
        if l>1e-12:
            if abs(n[2]/l)<.05: return None
            gx,gy=-n[0]/n[2],-n[1]/n[2]; c=a[2]-gx*a[0]-gy*a[1]
            if any(abs(p[2]-(gx*p[0]+gy*p[1]+c))>TOL for p in ring): raise ValueError('Nonplanar surface; review source')
            return gx,gy,c
    raise ValueError('Degenerate surface')

def build_surfaces(raw,issues):
    """Merge coplanar tessellation in a single source group, not distinct IFC layers."""
    if not raw: return [0.,0.,0.],[]
    if len(raw)>MAX_TRIANGLES: raise ValueError('Too many source faces for pilot')
    origin=list(finite(raw[0]['ring'][0]));groups=defaultdict(list)
    for item in raw:
        ring=[tuple(x-y for x,y in zip(finite(p),origin)) for p in item['ring']]
        if len(ring)>4 or len(ring)<3: raise ValueError('Unsupported source polygon')
        if ring[-1]==ring[0]: ring.pop()
        try: pl=plane(ring)
        except ValueError as e:
            issues.append(str(e));continue
        if pl is None: issues.append('Vertical or near-vertical surface excluded');continue
        poly=Polygon([(p[0],p[1]) for p in ring])
        if not poly.is_valid or poly.area<=1e-10: issues.append('Invalid projected polygon excluded');continue
        # Plane buckets deliberately tight; confirm equality over actual vertices below.
        key=(item['group'],round(pl[0],9),round(pl[1],9),round(pl[2],6))
        groups[key].append((poly,pl,item['ref'],ring))
    faces=[]
    for key,entries in sorted(groups.items()):
        gx,gy,c=entries[0][1]
        if any(abs(p[2]-(gx*p[0]+gy*p[1]+c))>TOL for _,_,_,r in entries for p in r): raise ValueError('Plane grouping exceeds source precision')
        u=unary_union([e[0] for e in entries])
        if sum(e[0].area for e in entries)-u.area>max(1e-8,u.area*1e-8): issues.append('Overlapping or duplicate coplanar source polygons; union is candidate only')
        polys=list(u.geoms) if u.geom_type=='MultiPolygon' else [u]
        for poly in sorted(polys,key=lambda p:(p.bounds,p.area)):
            if poly.geom_type!='Polygon' or not poly.is_valid: raise ValueError('Unsupported merged surface')
            poly=orient(poly,sign=1.0)
            def ring3(r): return [[x,y,gx*x+gy*y+c] for x,y in list(r.coords)[:-1]]
            refs=sorted({ref for p,_,ref,_ in entries if p.intersection(poly).area>1e-10})
            if len(refs)>300: raise ValueError('Too many source references per face')
            faces.append({'id':f'face-{len(faces)+1}','sourceRefs':refs,'outer':ring3(poly.exterior),'holes':[ring3(r) for r in poly.interiors]})
    if len(faces)>MAX_RINGS or sum(len(f['outer'])+sum(map(len,f['holes'])) for f in faces)>MAX_VERTICES: raise ValueError('Model exceeds pilot face or vertex limit')
    return origin,faces

def read_dxf(path,layer):
    import ezdxf
    doc=ezdxf.readfile(path); units=int(doc.units)
    scale={1:.0254,2:.3048,4:.001,5:.01,6:1,7:1000,10:.9144,14:.1}.get(units)
    if scale is None: raise ValueError('DXF has absent or unsupported INSUNITS; export with explicit units')
    msp=doc.modelspace();counts=Counter(); raw=[];issues=[];layers=Counter()
    for entity in msp:
        kind=entity.dxftype();counts[kind]+=1
        if kind=='3DFACE' or kind in SUPPORTED: layers[entity.dxf.layer]+=1
        if len(counts)>100 or sum(counts.values())>100000: raise ValueError('Drawing exceeds pilot inventory limit')
    if not layer: return [],['Select the exact roof surface or linework layer. No automatic classification from CAD layer names.'],dict(counts),dict(layers),f'INSUNITS={units}; metres per unit {scale}',f'ezdxf {ezdxf.__version__}'
    if layer not in layers: raise ValueError('Selected layer has no supported roof geometry')
    selected=[e for e in msp if e.dxf.layer==layer]
    if not any(e.dxftype()=='3DFACE' for e in selected):
        origin,faces,issues=planar_dxf(selected,scale)
        if counts.get('INSERT'):issues.append('Blocks/INSERTs are not expanded in this pilot; check omitted geometry')
        return {'origin':origin,'faces':faces},issues,dict(counts),dict(layers),f'INSUNITS={units}; metres per unit {scale}',f'ezdxf {ezdxf.__version__}'
    for entity in selected:
        if entity.dxftype()!='3DFACE': issues.append('Non-3DFACE entities on selected layer excluded');continue
        ring=[tuple(float(x)*scale for x in p) for p in entity.wcs_vertices(close=False)]
        if len(ring)==4 and ring[-1]==ring[-2]: ring.pop()
        raw.append({'group':layer,'ref':f'DXF:{entity.dxf.handle}:{layer}','ring':ring})
    if counts.get('INSERT'): issues.append('Blocks/INSERTs are not expanded in this pilot; check omitted geometry')
    return raw,issues,dict(counts),dict(layers),f'INSUNITS={units}; metres per unit {scale}',f'ezdxf {ezdxf.__version__}'

def read_ifc(path,layer):
    try:
        import ifcopenshell,ifcopenshell.geom,ifcopenshell.util.element,ifcopenshell.util.unit
    except ImportError: raise ValueError('IfcOpenShell unavailable on geometry worker')
    model=ifcopenshell.open(str(path));unit=ifcopenshell.util.unit.calculate_unit_scale(model)
    if not math.isfinite(unit) or unit<=0 or not model.by_type('IfcUnitAssignment'): raise ValueError('IFC length units not established')
    counts=Counter(e.is_a() for e in model.by_type('IfcProduct'));raw=[];issues=[]
    roofs=model.by_type('IfcRoof');selected={}
    for roof in roofs:
        children=ifcopenshell.util.element.get_decomposition(roof)
        represented=[e for e in children if e.is_a('IfcSlab') and getattr(e,'Representation',None)]
        if represented:
            for e in represented: selected[e.id()]=e
            if getattr(roof,'Representation',None): issues.append('Roof assembly representation omitted in favour of its slab parts')
        elif getattr(roof,'Representation',None): selected[roof.id()]=roof
        else: issues.append('Roof assembly has no supported geometry')
    for e in model.by_type('IfcSlab'):
        if getattr(e,'PredefinedType',None)=='ROOF' and getattr(e,'Representation',None): selected[e.id()]=e
    if len(selected)>200: raise ValueError('Too many roof elements for pilot')
    if counts.get('IfcCovering'): issues.append('Coverings excluded to avoid double-counting slab layers; confirm actual roof cover extent')
    settings=ifcopenshell.geom.settings();settings.set('use-world-coords',True);settings.set('convert-back-units',False)
    metadata=[]
    for _,e in sorted(selected.items()):
        try:metadata.append(occurrence_evidence(model,e,ifcopenshell.util.element,ifcopenshell.util.unit))
        except Exception:issues.append(f'Declared IFC properties/materials unavailable for {e.GlobalId}; verify source')
        try:
            shape=ifcopenshell.geom.create_shape(settings,e);g=shape.geometry
            vertices=[finite(g.verts[i:i+3]) for i in range(0,len(g.verts),3)]
            if len(g.faces)%3: raise ValueError('Invalid triangulation')
            for i in range(0,len(g.faces),3):
                ring=[vertices[j] for j in g.faces[i:i+3]]
                a,b,c=ring;u=[b[j]-a[j] for j in range(3)];v=[c[j]-a[j] for j in range(3)]
                n=(u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]);l=math.hypot(*n)
                if l<=1e-12 or n[2]/l<=.05: continue
                raw.append({'group':e.GlobalId,'ref':f'IFC:{e.GlobalId}:{e.is_a()}','ring':ring})
                if len(raw)>MAX_TRIANGLES: raise ValueError('Roof triangulation exceeds pilot limit')
        except ValueError: raise
        except Exception: issues.append(f'Unable to extract roof element {e.GlobalId}')
    issues.append('Upward-facing tessellated roof/slab surfaces only; confirm cover layer, parapets, curved roofs and openings against design scope')
    return raw,issues,dict(counts),{},f'{model.schema}; length scale {unit}; kernel SI metres',f'IfcOpenShell {ifcopenshell.version}',metadata

def extract(path,fmt,layer=None):
    path=Path(path);size=path.stat().st_size
    if not 0<size<=MAX_BYTES: raise ValueError('Model exceeds 20 MiB pilot limit or is empty')
    data=path.read_bytes();h=hashlib.sha256(data).hexdigest()
    metadata=None
    if fmt=='ifc':
        if not data[:100].lstrip().startswith(b'ISO-10303-21;'): raise ValueError('Only plain IFC STEP files supported')
        raw,issues,inventory,layers,units,engine,metadata=read_ifc(path,layer)
    elif fmt=='dxf': raw,issues,inventory,layers,units,engine=read_dxf(path,layer)
    else: raise ValueError('Unsupported file format')
    planar=isinstance(raw,dict)
    origin,faces=(raw['origin'],raw['faces']) if planar else build_surfaces(raw,issues)
    if not faces: issues.append('No supported roof surfaces extracted; no quantity established')
    return {'schemaVersion':1,**({'basis':'planar-linework'} if planar else {}),**({'elementEvidence':metadata} if metadata is not None else {}),'format':fmt,'sourceHash':h,'engine':engine,'units':units,'origin':origin,'faces':faces,'inventory':inventory,'layers':layers,'issues':sorted(set(issues))[:100]}

if __name__=='__main__':
    try: print(json.dumps(extract(sys.argv[1],sys.argv[2],sys.argv[3] if len(sys.argv)>3 else None),allow_nan=False,separators=(',',':')))
    except Exception as e: print(json.dumps({'error':str(e)[:350]}));sys.exit(1)
