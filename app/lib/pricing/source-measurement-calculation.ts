/** Adapter for server-reconstructed source entries. All arithmetic is delegated
 * to the existing pricing, spacing and decimal-storage calculators. */
import {applyPitchAndWaste} from './engine';
import {calculateQuantityBySpacing} from './quantityCalculations';
import {storedMeasurement,sumStoredMeasurements,storageNumber} from '../smart-assistant/v2/storage-number';
import {finite,fieldNumber,ProposalError} from '../smart-assistant/v2/action-domain';
import {record,list,text,choice,hash,ensure,unique} from '../intelligence/contracts/validation';

export type SourceMeasurementOriginal={id:string;label:string;kind:string;sourceRefs:string[];faces:string[];projected:number|null;physical:number;unit:'m'|'m2'|'each';basis:string};
export type SourceMeasurementInput={version:1;sourceHash:string;sourceFingerprint:string;requirement:string;groupId:string;label:string;allowanceBasis:'per-feature'|'per-group';originals:SourceMeasurementOriginal[];waste?:{type:'none'|'percent'|'fixed';value:number}};

export function parseSourceMeasurementInput(raw:unknown):SourceMeasurementInput{
 const r=record(raw,'native source measurements',['version','sourceHash','sourceFingerprint','requirement','groupId','label','allowanceBasis','originals','waste']);ensure(r.version===1,'native source measurement version');
 const originals=list(r.originals,'original measurements',v=>{const x=record(v,'original measurement',['id','label','kind','sourceRefs','faces','projected','physical','unit','basis']);return {id:text(x.id,'measurement id',200),label:text(x.label,'measurement label',300),kind:text(x.kind,'measurement kind',100),sourceRefs:list(x.sourceRefs,'source refs',v=>text(v,'source ref',2000),100),faces:list(x.faces,'adjacent faces',v=>text(v,'face',200),100),projected:x.projected===null?null:finite(x.projected,'projected quantity',0,1e8),physical:finite(x.physical,'physical quantity',0.000001,1e8),unit:choice(x.unit,'measurement unit',['m','m2','each'] as const),basis:text(x.basis,'measurement basis',100)};},600);ensure(originals.length>0,'original measurements required');unique(originals,x=>x.id,'original measurement identities');
 const w=r.waste===undefined?null:record(r.waste,'entry allowance',['type','value']);
 const type=w?choice(w.type,'allowance type',['none','percent','fixed'] as const):null;
 return {version:1,sourceHash:hash(r.sourceHash,'measurement source'),sourceFingerprint:hash(r.sourceFingerprint,'measurement revision'),requirement:text(r.requirement,'measurement requirement',100),groupId:text(r.groupId,'measurement group',100),label:text(r.label,'measurement group label',120),allowanceBasis:choice(r.allowanceBasis,'allowance basis',['per-feature','per-group'] as const),originals,...(w&&type?{waste:{type,value:finite(w.value,'entry allowance',0,type==='percent'?100:100000)}}:{})};
}

export function calculateSourceMeasurement(input:{quantity:unknown;unit:unknown;measurement:unknown},library:Record<string,unknown>,sortOrder:number){
 const measurement=parseSourceMeasurementInput(input.measurement);
 const unit=choice(input.unit,'source quantity unit',['m','m2','each'] as const);
 ensure(measurement.originals.every(x=>x.unit===unit),'native source measurement dimensions');
 const exact=measurement.originals.reduce((n,x)=>n+x.physical,0);
 ensure(Math.abs(finite(input.quantity,'group quantity',0.000001,1e8)-exact)<=Math.max(1e-6,exact*1e-10),'group differs from retained original measurements');
 const originals=measurement.originals.map(x=>({...x,storedPhysical:storedMeasurement(x.physical)}));
 const raw=storedMeasurement(exact);
 const defaultType=String(library.default_waste_type??'none');
 if(!['none','percent','fixed','fixed_per_segment'].includes(defaultType))throw new ProposalError('This component uses an unsupported allowance policy.');
 const wasteType=measurement.waste?.type??defaultType;
 const percent=measurement.waste?.type==='percent'?measurement.waste.value:fieldNumber(library.default_waste_percent,'waste percentage',0);
 const fixed=measurement.waste?.type==='fixed'?measurement.waste.value:fieldNumber(library.default_waste_fixed,'fixed allowance',0);
 if(wasteType==='percent')finite(percent,'source percentage allowance',0,100);
 if(wasteType==='fixed'||wasteType==='fixed_per_segment')finite(fixed,'source fixed allowance',0,1e8);
 const calculate=(n:number)=>applyPitchAndWaste(n,false,'none',0,wasteType as 'none'|'percent'|'fixed'|'fixed_per_segment',percent,fixed).afterWaste;
 let afterWaste:number;
 let combinedFrom:Array<{raw:number;after:number;sort:number}>|undefined;
 if(library.measurement_type==='quantity_by_spacing'){
  if(unit!=='m'||measurement.waste)throw new ProposalError('Spacing products use their saved spacing allowance. Review that setting rather than adding a geometric waste override.');
  const spacing=fieldNumber(library.quantity_spacing_m,'spacing'),allowance=fieldNumber(library.quantity_spacing_allowance_percent,'spacing allowance',0),roundUp=fieldNumber(library.quantity_spacing_round_up,'spacing rounding',1);
  if(spacing<=0||![1,5,10].includes(roundUp)||allowance<0||allowance>100)throw new ProposalError('Review spacing, allowance and rounding for this component.');
  const count=(length:number)=>calculateQuantityBySpacing({linealMetres:length,spacingMetres:spacing,allowancePercent:allowance,roundUp:roundUp as 1|5|10});
  const pieces=measurement.allowanceBasis==='per-feature'?originals.map(x=>x.physical):[exact];
  afterWaste=sumStoredMeasurements(pieces.map(count));
  combinedFrom=pieces.map((n,i)=>({raw:n,after:count(n),sort:i}));
 }else if(measurement.allowanceBasis==='per-feature'){
  combinedFrom=originals.map((x,i)=>({raw:x.physical,after:calculate(x.physical),sort:i}));
  afterWaste=combinedFrom.reduce((n,x)=>n+x.after,0);
 }else afterWaste=calculate(exact);
 return {rawValue:raw,metricValue:raw,afterPitch:raw,afterWaste:storageNumber(afterWaste),exactAfterWaste:afterWaste,pitchDegrees:0,sortOrder,ownPitch:false,isCombined:originals.length>1,combinedFrom,
  entryInputs:{pitch_applied:true,source_measurement:measurement,stored_originals:originals.map(x=>({id:x.id,physical:x.storedPhysical})),applied_allowance:{type:wasteType,percent:wasteType==='percent'?percent:0,fixed:['fixed','fixed_per_segment'].includes(wasteType)?fixed:0,basis:measurement.allowanceBasis}},
  sourceMeasurement:measurement};
}


export type SourceCalculatedEntry=ReturnType<typeof calculateSourceMeasurement>;
export type MeasuredAllowance={waste_type:string;waste_percent:number;waste_fixed:number};

/** Stock replaces the component allowance with zero. Keep its original
 * defaults on the receipt so later rate edits and stock changes retain them. */
export function measuredAllowance(type:unknown,percent:unknown,fixed:unknown):MeasuredAllowance{
 const waste_type=choice(type,'measured allowance',['none','percent','fixed','fixed_per_segment'] as const);
 return {waste_type,waste_percent:finite(percent,'measured allowance percentage',0,100),
  waste_fixed:finite(fixed,'measured fixed allowance',0,1e8)};
}

/** Installation on a measured Intelligence covering is independent of
 * purchase waste. Other native and manual lines keep their ordinary basis. */
export function coveringLabourQuantity(entries:SourceCalculatedEntry[],origin:unknown,widthMm:number|null){
 if(!origin||typeof origin!=='object'||!('kind' in origin)||origin.kind!=='intelligence'||
   !entries.length||!entries.every(e=>e.sourceMeasurement.requirement==='covering'&&
    e.sourceMeasurement.originals.every(f=>f.unit==='m2')))return undefined;
 const area=entries.flatMap(e=>e.sourceMeasurement.originals).reduce((total,f)=>total+f.physical,0);
 return widthMm===null?area:area/(widthMm/1000);
}
/** Preserve the rounded aggregate while keeping every independently measured
 * entry. The at-most one storage quantum per entry is recorded explicitly;
 * source geometry is never moved to force agreement with a manual takeoff. */
export function reconcileSourceStorage(entries:SourceCalculatedEntry[]):SourceCalculatedEntry[]{
 if(!entries.length)return entries;
 const target=storageNumber(entries.reduce((n,e)=>n+e.exactAfterWaste,0));
 const sum=sumStoredMeasurements(entries.map(e=>e.afterWaste)),delta=storageNumber(target-sum);
 if(!delta)return entries;
 const index=entries.reduce((best,e,i)=>e.afterWaste>entries[best].afterWaste?i:best,0);
 ensure(Math.abs(delta)<=entries.length*0.0001+1e-9&&entries[index].afterWaste+delta>=0,'Native entry storage reconciliation');
 return entries.map((e,i)=>i===index?{...e,afterWaste:storageNumber(e.afterWaste+delta),entryInputs:{...e.entryInputs,storage_rounding_adjustment:delta}}:e);
}

export type SourceMaterialPurchase={receiptFingerprint:string;sourceHash:string;purchasedLinealM:number;suppliedCoverAreaM2:number;suppliedProfileAreaM2:number;netRoofAreaM2:number;newSheets:number;effectiveCoverMm:number;purchaseRows:Array<{groupId:string;rootDemandId:string;faceId:string;lengthM:number;effectiveCoverM:number;profileWidthM:number;sectionId?:string|null;supplyBlockId?:string|null;role?:'bank'|'filler'}>;warnings:string[]};
/** The caller first verifies the native cut-plan receipt against the current
 * source, settings and component. This adapter checks dimensional consistency
 * again and attaches each physical stock row to its measured roof face. */
export function applySourceMaterialPurchase(entries:SourceCalculatedEntry[],purchase:SourceMaterialPurchase,allowance?:MeasuredAllowance):SourceCalculatedEntry[]{
 hash(purchase.receiptFingerprint,'native purchase receipt');hash(purchase.sourceHash,'native purchase source');
 ensure(entries.length>0&&entries.every(e=>e.sourceMeasurement.sourceHash===purchase.sourceHash&&e.sourceMeasurement.requirement==='covering'&&e.sourceMeasurement.originals.every(x=>x.unit==='m2')),'Native purchase measurement scope');
 const features=entries.flatMap(e=>e.sourceMeasurement.originals);unique(features,f=>f.id,'native purchase measured faces');
 const rows=list(purchase.purchaseRows,'native purchase rows',v=>{const r=record(v,'native purchased sheet',['groupId','rootDemandId','faceId','lengthM','effectiveCoverM','profileWidthM','sectionId','supplyBlockId','role']);return {...(r.sectionId===undefined?{}:{sectionId:r.sectionId===null?null:text(r.sectionId,'sheet section',200)}),...(r.supplyBlockId===undefined?{}:{supplyBlockId:r.supplyBlockId===null?null:text(r.supplyBlockId,'sheet supply block',200)}),...(r.role===undefined?{}:{role:choice(r.role,'sheet role',['bank','filler'] as const)}),groupId:text(r.groupId,'sheet group',200),rootDemandId:text(r.rootDemandId,'purchased sheet',200),faceId:text(r.faceId,'sheet face',200),lengthM:finite(r.lengthM,'sheet length',0.000001,1e5),effectiveCoverM:finite(r.effectiveCoverM,'sheet effective cover',0.000001,20),profileWidthM:finite(r.profileWidthM,'sheet profile width',0.000001,20)};},3200);
 ensure(rows.length>0&&Number.isSafeInteger(purchase.newSheets)&&purchase.newSheets===rows.length,'Native purchased sheet count');unique(rows,r=>r.groupId+':'+r.rootDemandId,'native purchased sheet identities');
 const agrees=(a:number,b:number)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=Math.max(1e-6,Math.abs(b)*1e-8);
 ensure(rows.every(r=>features.some(f=>f.id===r.faceId)&&r.profileWidthM>=r.effectiveCoverM&&agrees(r.effectiveCoverM,purchase.effectiveCoverMm/1000)),'Native purchase cover and face identities');
 ensure(agrees(purchase.netRoofAreaM2,features.reduce((n,f)=>n+f.physical,0))&&agrees(purchase.purchasedLinealM,rows.reduce((n,r)=>n+r.lengthM,0))&&agrees(purchase.suppliedCoverAreaM2,rows.reduce((n,r)=>n+r.lengthM*r.effectiveCoverM,0))&&agrees(purchase.suppliedProfileAreaM2,rows.reduce((n,r)=>n+r.lengthM*r.profileWidthM,0))&&purchase.suppliedCoverAreaM2+1e-6>=purchase.netRoofAreaM2,'Native purchase totals must reconcile');
 return entries.map(e=>{const ids=new Set(e.sourceMeasurement.originals.map(f=>f.id)),stock=rows.filter(r=>ids.has(r.faceId));const area=stock.reduce((n,r)=>n+r.lengthM*r.effectiveCoverM,0);return {...e,afterWaste:storageNumber(area),exactAfterWaste:area,entryInputs:{...e.entryInputs,applied_allowance:{type:'none',percent:0,fixed:0,basis:e.sourceMeasurement.allowanceBasis},native_material_purchase:{receiptFingerprint:purchase.receiptFingerprint,sourceHash:purchase.sourceHash,purchaseRows:stock,netRoofAreaM2:e.sourceMeasurement.originals.reduce((n,f)=>n+f.physical,0),suppliedCoverAreaM2:area,effectiveCoverMm:purchase.effectiveCoverMm,...(allowance?{measuredAllowance:allowance}:{})}}};});
}
