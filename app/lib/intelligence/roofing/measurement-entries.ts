/** Source measurements remain immutable. Groups are reversible commercial views
 * over stable source features; neither a grouping nor an allowance approves scope. */
import type {CanonicalRoof,RoofQuantity} from './canonical-review';
import {requirementReview,ROOF_REQUIREMENTS,type RequirementId} from './requirements';
import {canonicalFingerprint} from '../../takeoff/offcuts/core/math';
import {record,text,list,choice,finite,integer,hash,unique,ensure} from '../contracts/validation';

export type MeasurementWaste={type:'none'|'percent'|'fixed';value:number};
export type MeasurementGroup={id:string;requirement:RequirementId;label:string;featureIds:string[];allowanceBasis:'per-feature'|'per-group';waste?:MeasurementWaste};
export type MeasurementGroupState={version:1;sourceHash:string;source:CanonicalRoof['source'];topologyFingerprint:string;revision:number;groups:MeasurementGroup[]};
export type SourceMeasurement={id:string;label:string;kind:string;sourceRefs:string[];faces:string[];projected:number|null;physical:number;unit:RoofQuantity['unit'];basis:RoofQuantity['basis']};
export type ResolvedMeasurementGroup=MeasurementGroup&{automatic:boolean;features:SourceMeasurement[];projected:number|null;physical:number;unit:RoofQuantity['unit'];basis:RoofQuantity['basis']};
const ids=ROOF_REQUIREMENTS.map(r=>r[0]);
// This browser-safe token is a topology change detector, not an approval or
// security digest. Authenticated job CAS and SHA-256 cost receipts remain the
// authority; every feature membership/value is re-read from native geometry.
const digest=canonicalFingerprint;
const featureId=(v:unknown)=>text(v,'source measurement identity',200).trim();
function waste(raw:unknown):MeasurementWaste{const r=record(raw,'measurement allowance',['type','value']);const type=choice(r.type,'allowance type',['none','percent','fixed'] as const);return {type,value:finite(r.value,'allowance',0,type==='percent'?100:100000)};}
function group(raw:unknown,optionalId=false):MeasurementGroup{
 const r=record(raw,'measurement group',['id','requirement','label','featureIds','allowanceBasis','waste']);
 const featureIds=list(r.featureIds,'source measurements',featureId,600);ensure(featureIds.length>0,'Select at least one source measurement.');unique(featureIds,x=>x,'source measurements');
 const requirement=choice(r.requirement,'requirement',ids);
 const id=r.id===undefined&&optionalId?'group-'+digest({requirement,featureIds:[...featureIds].sort()}).slice(0,24):text(r.id,'group identity',100).trim();
 ensure(/^[a-zA-Z0-9_:.-]+$/.test(id),'group identity');
 return {id,requirement,label:text(r.label,'group label',120).trim(),featureIds,allowanceBasis:choice(r.allowanceBasis,'allowance basis',['per-feature','per-group'] as const),...(r.waste===undefined?{}:{waste:waste(r.waste)})};
}
export function parseMeasurementGroupState(raw:unknown):MeasurementGroupState{
 const r=record(raw,'measurement groups',['version','sourceHash','source','topologyFingerprint','revision','groups']);ensure(r.version===1,'measurement group version');
 const groups=list(r.groups,'measurement groups',x=>group(x),600);unique(groups,x=>x.id,'group identities');
 unique(groups.flatMap(g=>g.featureIds.map(f=>g.requirement+':'+f)),x=>x,'measurement assignment');
 const topologyFingerprint=text(r.topologyFingerprint,'measurement topology',64);ensure(/^[a-f0-9]{8}$/.test(topologyFingerprint),'measurement topology');
 return {version:1,sourceHash:hash(r.sourceHash,'measurement source'),source:choice(r.source,'measurement source kind',['pdf','model','scan','ledger'] as const),topologyFingerprint,revision:integer(r.revision,'group revision',1),groups};
}

/** Values are recomputed from the canonical native roof on every read. Scale
 * and pitch can change without erasing a grouping; feature kind/adjacency and
 * source identities bind the grouping. Cost fingerprints separately bind values. */
export function measurementReview(roof:CanonicalRoof,current?:MeasurementGroupState|null){
 const requirements=requirementReview(roof).flatMap(r=>{
  const q=r.quantity;if(!q||q.value===null||q.value<=0||!q.features.length)return [];
  const features:SourceMeasurement[]=[];
  for(const id of q.features){
   if(q.unit==='m'){
    const e=roof.edges.find(e=>e.id===id);if(!e||e.physical===null||!Number.isFinite(e.physical)||e.physical<=0)return [];
    features.push({id,label:`${r.label} · ${id}`,kind:e.kind,sourceRefs:[`${roof.locator}: ${id}`],faces:[...e.faces],projected:e.projected,physical:e.physical,unit:q.unit,basis:q.basis});
   }else if(q.unit==='m2'){
    const f=roof.faces.find(f=>f.id===id),value=q.basis==='modelled-net-surface'?f?.net:f?.gross;
    if(!f||value==null||!Number.isFinite(value)||value<=0)return [];
    features.push({id,label:`${r.label} · ${id}`,kind:'face',sourceRefs:[...f.sourceRefs],faces:[id],projected:f.projected,physical:value,unit:q.unit,basis:q.basis});
   }else{
    // A source-owned count supports individual entries only when the native
    // quantity identifies exactly that many distinct counted features.
    if(!Number.isSafeInteger(q.value)||q.features.length!==q.value)return [];
    features.push({id,label:`${r.label} · ${id}`,kind:'count',sourceRefs:[`${roof.locator}: ${id}`],faces:[],projected:null,physical:1,unit:q.unit,basis:q.basis});
   }
  }
  unique(features,f=>f.id,'native measurement features');
  const total=features.reduce((n,f)=>n+f.physical,0);if(Math.abs(total-q.value)>Math.max(1e-6,Math.abs(q.value)*1e-9))return [];
  return [{id:r.id,label:r.label,quantity:q,features}];
 });
 const topologyFingerprint=digest({version:1,source:roof.source,sourceHash:roof.sourceHash,locator:roof.locator,requirements:requirements.map(r=>({id:r.id,basis:r.quantity.basis,features:r.features.map(f=>({id:f.id,kind:f.kind,faces:f.faces,sourceRefs:f.sourceRefs}))}))});
 let saved:MeasurementGroupState|undefined,staleReason:string|null=null;
 try{if(current)saved=parseMeasurementGroupState(current);}catch{staleReason='Saved measurement groups are invalid. Review or reset the grouping; original measurements are retained.';}
 if(saved&&(saved.source!==roof.source||saved.sourceHash!==roof.sourceHash||saved.topologyFingerprint!==topologyFingerprint))staleReason='Source measurements or classifications changed. Review or reset the saved groups before costing these items.';
 const staleRequirements=staleReason?[...new Set(saved?.groups.map(g=>g.requirement)??ids)]:[];
 const output=requirements.map(r=>{
  const custom=!staleReason?saved?.groups.filter(g=>g.requirement===r.id)??[]:[];
  const assigned=new Set(custom.flatMap(g=>g.featureIds));
  for(const id of assigned)ensure(r.features.some(f=>f.id===id),'A grouped source measurement is no longer available.');
  const groups=[...custom.map(g=>({...g,automatic:false})),...r.features.filter(f=>!assigned.has(f.id)).map(f=>({id:'auto-'+digest({requirement:r.id,id:f.id}).slice(0,24),requirement:r.id,label:f.label,featureIds:[f.id],allowanceBasis:'per-feature' as const,automatic:true}))].map(g=>{
   const features=g.featureIds.map(id=>r.features.find(f=>f.id===id)!);
   return {...g,features,projected:features.every(f=>f.projected!==null)?features.reduce((n,f)=>n+f.projected!,0):null,physical:features.reduce((n,f)=>n+f.physical,0),unit:r.quantity.unit,basis:r.quantity.basis} as ResolvedMeasurementGroup;
  });
  return {...r,groups,held:staleRequirements.includes(r.id)};
 });
 return {version:1 as const,sourceHash:roof.sourceHash,source:roof.source,sourceFingerprint:roof.inputFingerprint,topologyFingerprint,revision:saved?.revision??0,requirements:output,staleReason,staleRequirements};
}

/** A partial edit preserves all untouched source measurements automatically. */
export function updateMeasurementGroups(roof:CanonicalRoof,current:MeasurementGroupState|undefined,raw:unknown):MeasurementGroupState{
 const r=record(raw,'measurement grouping change',['sourceHash','topologyFingerprint','revision','operation','group','groupId']);
 const review=measurementReview(roof,current);ensure(r.sourceHash===roof.sourceHash&&r.topologyFingerprint===review.topologyFingerprint&&r.revision===review.revision,'Measurement grouping changed; refresh this review.');
 const operation=choice(r.operation,'grouping operation',['upsert','remove','reset'] as const);
 ensure(!review.staleReason||operation==='reset','Reset or review stale source groups before editing.');
 let groups=current&&!review.staleReason?parseMeasurementGroupState(current).groups:[];
 if(operation==='reset'){ensure(r.group===undefined&&r.groupId===undefined,'reset grouping fields');groups=[];}
 if(operation==='remove'){ensure(r.group===undefined,'remove grouping fields');const id=text(r.groupId,'group identity',100);ensure(groups.some(g=>g.id===id),'Choose a current saved group.');groups=groups.filter(g=>g.id!==id);}
 if(operation==='upsert'){
  ensure(r.groupId===undefined,'grouping fields');const next=group(r.group,true),requirement=review.requirements.find(x=>x.id===next.requirement);ensure(requirement&&next.featureIds.every(id=>requirement.features.some(f=>f.id===id)),'Group only current source measurements of this requirement.');
  ensure(next.requirement!=='labour'||!next.waste||next.waste.type==='none'||next.waste.value===0,'Standalone labour uses measured installed area. Change productivity through the labour rate, without adding measurement waste.');
  ensure(!groups.some(g=>g.id===next.id&&g.requirement!==next.requirement),'Group identity belongs to another requirement.');
  const moved=new Set(next.featureIds);
  groups=groups.filter(g=>g.id!==next.id).map(g=>g.requirement===next.requirement?{...g,featureIds:g.featureIds.filter(id=>!moved.has(id))}:g).filter(g=>g.featureIds.length>0);
  groups.push(next);
 }
 return parseMeasurementGroupState({version:1,sourceHash:roof.sourceHash,source:roof.source,topologyFingerprint:review.topologyFingerprint,revision:review.revision+1,groups});
}
