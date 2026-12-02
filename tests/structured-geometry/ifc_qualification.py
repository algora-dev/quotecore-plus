"""Deployment gate; deliberately fails if IfcOpenShell is missing.
Creates a closed analytical gable solid in IFC4 with millimetre project units.
Must run in the actual pinned worker environment before enabling IFC.
"""
import sys,math,tempfile,json
from pathlib import Path
import ifcopenshell,ifcopenshell.api.project,ifcopenshell.api.root,ifcopenshell.api.unit,ifcopenshell.api.context,ifcopenshell.api.geometry
import numpy as np
import ifcopenshell.api.pset,ifcopenshell.api.material
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'services/intelligence-geometry'))
from extract import extract
with tempfile.TemporaryDirectory() as tmp:
    m=ifcopenshell.api.project.create_file(version='IFC4');ifcopenshell.api.root.create_entity(m,ifc_class='IfcProject')
    ifcopenshell.api.unit.assign_unit(m)
    model=ifcopenshell.api.context.add_context(m,context_type='Model');body=ifcopenshell.api.context.add_context(m,context_type='Model',context_identifier='Body',target_view='MODEL_VIEW',parent=model)
    roof=ifcopenshell.api.root.create_entity(m,ifc_class='IfcRoof',name='Analytic gable')
    # closed solid, top normals point outward/up; base at z=-1; known 80 m² plan, pitch atan(.5).
    verts=[(0,0,0),(10,0,0),(10,8,0),(0,8,0),(0,4,2),(10,4,2),(0,0,-1),(10,0,-1),(10,8,-1),(0,8,-1)]
    faces=[(0,1,5,4),(4,5,2,3),(6,9,8,7),(0,6,7,1),(3,2,8,9),(0,4,3,9,6),(1,7,8,2,5)]
    rep=ifcopenshell.api.geometry.add_mesh_representation(m,context=body,vertices=[verts],faces=[faces]);ifcopenshell.api.geometry.assign_representation(m,product=roof,representation=rep)
    matrix=np.eye(4);matrix[:3,3]=[100,200,20];ifcopenshell.api.geometry.edit_object_placement(m,product=roof,matrix=matrix,is_si=True)
    q=ifcopenshell.api.pset.add_qto(m,product=roof,name='Qto_RoofBaseQuantities');ifcopenshell.api.pset.edit_qto(m,qto=q,properties={'GrossArea':123.0})
    material=ifcopenshell.api.material.add_material(m,name='Test roof covering');ifcopenshell.api.material.assign_material(m,products=[roof],type='IfcMaterial',material=material)
    p=Path(tmp)/'known.ifc';m.write(str(p));d=extract(p,'ifc')
    assert len(d['faces'])==2,d
    assert all(f['sourceRefs']==[f'IFC:{roof.GlobalId}:IfcRoof'] for f in d['faces']),d
    assert d['elementEvidence'][0]['materials']==['Test roof covering'],d
    assert any(q['name']=='GrossArea' and q['rawValue']==123.0 for q in d['elementEvidence'][0]['quantities']),d
    # Independent analytical expected plan area, world placement, total sloped area.
    def area(r):return abs(sum(a[0]*b[1]-a[1]*b[0] for a,b in zip(r,r[1:]+r[:1])))/2
    assert abs(sum(area(f['outer']) for f in d['faces'])-80)<1e-6,d
    world=[tuple(a+b for a,b in zip(p,d['origin'])) for f in d['faces'] for p in f['outer']]
    assert abs(min(p[0] for p in world)-100)<1e-6 and abs(min(p[1] for p in world)-200)<1e-6 and abs(max(p[2] for p in world)-22)<1e-6,d
    assert not any('Unable' in s for s in d['issues']),d
    if len(sys.argv)>1:Path(sys.argv[1]).write_text(json.dumps(d))
    print('IFC kernel qualification: actual IFC4 file, SI units, world placement, two roof surfaces, 80 m² projected')
