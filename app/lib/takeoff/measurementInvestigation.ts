/** Read-only evidence ledger and targeted investigation plan. No AI output can
 * authorize a source disposition, modify geometry, or approve a measurement. */
import type {AssociationBinding,AssociationInput,AssociationResult} from './dimensionSourceAssociation';
import {associatePhysicalDimensions} from './dimensionSourceAssociation';
export type Quantity={key:string;value:number|null;unit:string;state:'candidate'|'unestablished'|'held';reason:string};
export function investigateMeasurement(binding:AssociationBinding,input:AssociationInput){
 const result=associatePhysicalDimensions(binding,input);
 return describeMeasurementInvestigation(result);
}
export function describeMeasurementInvestigation(result:AssociationResult){
 const totals=result.state==='reconstructed'?result.geometry?.totals:null;
 const quantity=(key:string,value:number|null|undefined,unit:string):Quantity=>({key,value:value??null,unit,state:value!=null?'candidate':result.state==='held'?'held':'unestablished',reason:value!=null?'conditional native reconstruction; independent scope acceptance pending':result.state==='held'?'association unresolved':'physical evidence or scope incomplete'});
 const quantities=[quantity('projected_footprint',totals?.planM2,'m²'),quantity('gross_surface',totals?.grossM2,'m²'),quantity('opening_area',totals?.openingM2,'m²'),quantity('net_surface',totals?.netM2,'m²'),quantity('opening_count',totals?.openingCount,'count'),quantity('opening_perimeter',totals?.openingPerimeterM,'m')];
 for(const kind of ['perimeter','ridge','hip','valley','coplanar','unclassified'] as const)quantities.push(quantity(kind,totals?.edgeM?.[kind],'m'));
 const actions=result.findings.map(f=>({ ...f,task:f.code.includes('scope')||f.code.includes('registered_drawing')?'inventory':f.code.includes('conflict')||f.code.includes('registration')?'investigate':'interpret',question:f.code.includes('conflict')?'Compare original constraints and independent views without discarding conflicting evidence.':f.code.includes('numeric_label')?'Inspect original label and surrounding marks; classify or recover a dimension.':'Re-read source evidence and verify the affected scope or association.'}));
 const dispositions=(result.dispositions??[]).map(d=>({...d,disposition:'reviewed_non_dimension' as const}));
 return {result,quantities,actions,dispositions,writeAuthorized:false as const,quantityApproved:false as const};
}
