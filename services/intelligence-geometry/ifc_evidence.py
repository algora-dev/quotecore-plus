"""IFC occurrence evidence (not geometry or normalized commercial quantity).
IfcOpenShell calls require actual kernel qualification. Declared quantities are
kept in original units and never passed to quantity calculation automatically.
"""
import math

def clean(x):return ''.join(c for c in str(x or '') if ord(c)>=32)[:250]
def occurrence_evidence(model,e,element,unit):
    mats=sorted({clean(getattr(m,'Name',None)) for m in element.get_materials(e,should_inherit=False)}-{''})[:30]
    out=[]
    qtos=element.get_psets(e,qtos_only=True,should_inherit=False,verbose=True)
    for group,props in sorted(qtos.items()):
        for name,v in sorted(props.items()):
            if not isinstance(v,dict):continue
            val=v.get('value');pid=v.get('id')
            if type(val) not in (int,float) or not math.isfinite(val) or not isinstance(pid,int):continue
            prop=model.by_id(pid);u=unit.get_property_unit(prop,model)
            label='Unresolved unit'
            if u is not None:
                label=' '.join(filter(None,[clean(getattr(u,'UnitType',None)),clean(getattr(u,'Prefix',None)),clean(getattr(u,'Name',None)),clean(u.is_a())]))[:250] or label
            out.append({'set':clean(group),'name':clean(name),'rawValue':val,'unit':label,'propertyId':pid})
            if len(out)>100:raise ValueError('IFC declared quantity inventory exceeds pilot limit')
    return {'ref':f'IFC:{e.GlobalId}:{e.is_a()}','name':clean(getattr(e,'Name',None)),'predefinedType':clean(getattr(e,'PredefinedType',None)),'materials':mats,'quantities':out}
