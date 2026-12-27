import {z} from 'zod';
import type {State} from './core';
import type {CandidateRoof} from '../roofing/proposal-requirements';
import type {ReviewTaskPacket} from './review-tasks';
import {isHardTransferBlocker} from './job-readiness';
import {roofTransferIssue} from './image-scale-evidence';
import {currentPageScan} from './page-image-binding';
import {currentSourceHash,activeJobSource} from './job-sources';
import {currentAgent,selectedAgentIds} from './estimating-agent';
import {calibrationReadyForHandoff} from './agent-calibration';
import {agentCandidateRoof} from '../roofing/agent-candidate';
import {agentGeometryFingerprint} from '../roofing/agent-review';
import {requirementReview,ROOF_REQUIREMENTS} from '../roofing/requirements';
import {requestedRequirements} from '../roofing/intake-scope';
import {digest} from '../policy/approval';
import {ensure} from '../contracts/validation';
import {storageNumber,sumStoredMeasurements} from '../../smart-assistant/v2/storage-number';
import {measurementObservations,supplementalMeasurementKeys,type HeldMeasurementItem,type MeasurementReviewStatus} from './measurement-observations';
import {carriedDrainageReview} from './drainage-review-revision';
import {buildReconciledUnpricedPlans,resolveSelectedPlanSelection} from './native-workspace-helpers';
import {outletBalance,type OutletPage} from '../../takeoff/outletBalance';

export type MeasurementJob={id:string;revision:number;state:State};
const hash=z.string().regex(/^[a-f0-9]{64}$/);
const positive=z.number().finite().positive().max(1e8);
const evidenceSchema=z.object({
 jobId:z.string().uuid(),sourceId:z.string(),sourceHash:hash,sourceFingerprint:hash,sourceName:z.string(),
 locator:z.string(),page:z.number().int().positive().nullable(),frame:z.string(),calibrationVersion:z.number().int().positive(),
 calibrationStatus:z.enum(['verified','owner-confirmed']),calibrationFingerprint:hash,
 requirement:z.string().refine(value=>ROOF_REQUIREMENTS.some(([id])=>id===value)||supplementalMeasurementKeys.some(key=>key===value)),
 reviewStatus:z.enum(['confirmed','projected-only','pending','held']).optional(),
 label:z.string(),unit:z.enum(['m','m2','each']),basis:z.string(),measured:positive,
 scope:z.enum(['applicable','unknown','excluded']),
 groups:z.array(z.object({id:z.string(),label:z.string(),value:positive,featureIds:z.array(z.string()).nonempty()})).nonempty(),
});
const inputsSchema=z.object({
 origin:z.literal('intelligence-draft-v1'),evidence:evidenceSchema,jobRevision:z.number().int().positive(),
 version:z.number().int().positive(),edited:z.boolean(),
 attachment:z.object({componentId:z.string().uuid(),libraryId:z.string().uuid(),version:z.number().int().positive(),confirmed:z.boolean()}).optional(),
});
export type MeasurementEvidence=z.infer<typeof evidenceSchema>;
export type MeasurementInputs=z.infer<typeof inputsSchema>;
export type MeasurementRow={
 id:string;company_id:string;quote_id:string;component_library_id:null;quote_roof_area_id:null;page_id:null;
 unassigned:true;measurement_type:'point'|'line';measurement_unit:'meters';measurement_value:number;
 is_visible:false;canvas_points:null;source_geometry_id:string;entry_inputs:MeasurementInputs;
};

export type NativeMeasurementSummary={
 unassignedCount:number;manualMeasurementCount:number;changedMeasurementCount:number;
 missingMeasurementCount:number;heldMeasurementCount:number;measuredTransferComplete:boolean;
};
export type MeasurementScope={companyId:string;quoteId:string;jobId:string};
export type MeasurementPlan={rows:MeasurementRow[];held:number;heldItems?:HeldMeasurementItem[];blocked?:true};

/** Keep one authoritative count. Older imports may have only a receipt and
 * markers until Sync restores the private source row. Never migrate the row
 * automatically or subtract markers from a different drawing. */
export function draftOutletBalances(stored:MeasurementRow[],plan:MeasurementPlan,pages:readonly OutletPage[]){
 return pages.map(({sourceHash,page,balance})=>{
  const matches=({entry_inputs:{evidence:e}}:MeasurementRow)=>
   e.requirement==='downpipe:outlets'&&e.sourceHash===sourceHash&&e.page===page;
  const saved=stored.find(matches),next=plan.rows.find(matches),row=saved??next;
  if(!row||!saved&&stored.some(item=>item.id===row.id))return {balance};
  const compare=(total:number)=>outletBalance({total,pendingRuns:balance.pendingRuns??0},balance);
  // Until the estimator accepts a changed source, show both comparisons and
  // keep edits and attachment receipts bound to the existing measurement.
  const incoming=saved&&next&&next.measurement_value!==saved.entry_inputs.evidence.measured
    ?compare(next.measurement_value):undefined;
  return {measurementId:saved?.id,needsSync:!saved,balance:compare(row.measurement_value),incoming};
 });
}

export function outletAssignmentConflict(pages:readonly OutletPage[]){
 return pages.some(({balance})=>balance.assigned>0||balance.priced>0);
}

/** Linked workspace inspection has no review packet. Recheck the active
 * source itself, including when a caller already has a candidate snapshot. */
function transferHeld(s:State,roof:CandidateRoof){
 const agent=currentAgent(s);
 if(!agent)return true;
 if((s.source?.kind==='image'||agent.extraction==='image')&&roof.source!=='scan')return true;
 if(roof.source==='scan'){
  const c=s.scanCalibration;
  if(!c||!s.calibration||!s.plan||!currentPageScan(s)||!['verified','owner-confirmed'].includes(c.status)||
     !Number.isSafeInteger(c.version)||c.version<1||c.sourceHash!==roof.sourceHash||c.imageHash!==s.plan.hash||c.page!==s.plan.page)return true;
 }
 const ids=roof.source==='pdf'&&!s.pdfEvidence?.document.roofProposal?selectedAgentIds(s,agent):undefined;
 return !!roofTransferIssue(s,roof.source,ids);
}

export function eligibleMeasurementRoof(job:MeasurementJob,packet?:ReviewTaskPacket){
 const s=job.state,agent=currentAgent(s),file=activeJobSource(s);
 const receipt=carriedDrainageReview(s,job.revision);
 if(!agent||agent.running||agent.revision!==job.revision&&(!receipt||receipt.jobRevision!==agent.revision))return null;
 if(s.jobSources&&(!file||file.status!=='ready'||file.excluded||file.id!==s.jobSources.primaryId))return null;
 if(packet&&(packet.jobId!==job.id||packet.revision!==job.revision))return null;
 const candidate=agentCandidateRoof(s);
 if(!candidate||candidate.sourceHash!==currentSourceHash(s))return null;
 if(packet?.tasks.some(task=>isHardTransferBlocker(task)&&!(candidate.source==='scan'&&task.id==='geometry:pitch'&&candidate.faces.some(face=>face.pitch===null))))return null;
 let roof:CandidateRoof;
 try{roof={...candidate,inputFingerprint:agentGeometryFingerprint(s)};}catch{return null;}
 if(roof.calibrationStatus!=='verified'&&roof.calibrationStatus!=='owner-confirmed')return null;
 if(roof.source==='pdf'){
  const p=s.pdfEvidence;
  if(!p||!p.agentCalibration||!calibrationReadyForHandoff(p.document,p.agentCalibration,p.document.roofProposal?undefined:selectedAgentIds(s,agent)))return null;
 }
 if(transferHeld(s,roof))return null;
 return roof;
}

function measurementId(scope:MeasurementScope,requirement:string){
 const key=digest({schema:'qc.unassigned.v1',...scope,requirement});
 return key.slice(0,8)+'-'+key.slice(8,12)+'-8'+key.slice(13,16)+'-a'+key.slice(17,20)+'-'+key.slice(20,32);
}

export function buildMeasurementPlan(
 scope:MeasurementScope,job:MeasurementJob,roof:CandidateRoof|null,priced:ReadonlySet<string>=new Set(),
):MeasurementPlan{
 const s=job.state,requested=requestedRequirements(s.scope);
 if(!roof||!['verified','owner-confirmed'].includes(roof.calibrationStatus)||roof.sourceHash!==currentSourceHash(s)
  ||s.jobSources&&(!s.jobSources.activeId||s.jobSources.activeId!==s.jobSources.primaryId)
  ||scope.jobId!==job.id||!hash.safeParse(roof.inputFingerprint).success||transferHeld(s,roof))return {rows:[],held:requested.size,blocked:true};
 const projectedOnly=roof.source==='scan'&&roof.faces.some(face=>face.pitch===null);
 const measurementRoof=projectedOnly?{...roof,edges:roof.edges.map(edge=>({...edge,physical:null})),edgeGroupQuantities:undefined}:roof;
 const reviews=requirementReview(measurementRoof,s.roofScopeHistory);
 const eligible=reviews.filter(r=>!priced.has(r.id)&&r.applicability!=='excluded'&&(requested.has(r.id)||r.applicability==='applicable'));
 const measured=eligible.filter(r=>!projectedOnly&&r.decision?.applicability!=='unknown'&&r.quantity?.value!=null&&r.quantity.value>0&&r.quantity.features.length);
 const skip=new Set(reviews.filter(r=>!measured.includes(r)).map(r=>r.id));
 const selection=resolveSelectedPlanSelection(s),file=activeJobSource(s);
 const calibrationFingerprint=digest({selection:selection??null,calibration:roof.source==='scan'
  ?{scale:s.calibration,binding:s.scanCalibration}:roof.source==='pdf'?s.pdfEvidence?.agentCalibration??null:roof.frame});
 const rows:MeasurementRow[]=[];
 for(const plan of buildReconciledUnpricedPlans(roof,s,skip)){
  const req=measured.find(r=>r.id===plan.requirement);
  if(!req?.quantity?.value||storageNumber(req.quantity.value)!==plan.finalQuantity)continue;
  const groups=plan.entries.map(entry=>{
   const source=(entry.entryInputs as {source_measurement:{groupId:string;originals:{id:string}[]} }).source_measurement;
   return {id:source.groupId,label:entry.label,value:entry.valueAfterWaste,featureIds:source.originals.map(o=>o.id)};
  });
  const evidence=evidenceSchema.parse({
   jobId:job.id,sourceId:file?.id??'legacy',sourceHash:roof.sourceHash,sourceFingerprint:roof.inputFingerprint,
   sourceName:file?.name??s.source?.name??s.structured?.source.name??s.title,
   locator:roof.locator,page:selection?.page??null,frame:roof.frame,calibrationVersion:roof.calibrationVersion,
   calibrationStatus:roof.calibrationStatus,calibrationFingerprint,requirement:req.id,label:plan.label,unit:plan.unit,
   basis:plan.basis,measured:plan.finalQuantity,scope:req.applicability,groups,
  });
  // A scalar source observation has no canvas polygon. A null-component
  // 'area' means a drawn roof area to save_takeoff_atomic and is replaced
  // on canvas saves. Store non-linear scalars as geometry-free points. The
  // evidence unit distinguishes square metres from a count. The native
  // measurement_unit column records the calibration system (feet/meters).
  rows.push({
   id:measurementId(scope,req.id),company_id:scope.companyId,quote_id:scope.quoteId,component_library_id:null,
   quote_roof_area_id:null,page_id:null,unassigned:true,measurement_type:plan.unit==='m'?'line':'point',
   measurement_unit:'meters',measurement_value:plan.finalQuantity,canvas_points:null,is_visible:false,
   source_geometry_id:digest(evidence),entry_inputs:{origin:'intelligence-draft-v1',evidence,jobRevision:job.revision,version:1,edited:false},
  });
 }
 const observations=measurementObservations(s,measurementRoof,reviews,projectedOnly);
 for(const item of observations.rows){
  if(priced.has(item.key)||rows.some(row=>row.entry_inputs.evidence.requirement===item.key))continue;
  const evidence=evidenceSchema.parse({
   jobId:job.id,sourceId:file?.id??'legacy',sourceHash:roof.sourceHash,sourceFingerprint:roof.inputFingerprint,
   sourceName:file?.name??s.source?.name??s.structured?.source.name??s.title,
   locator:roof.locator,page:selection?.page??null,frame:roof.frame,calibrationVersion:roof.calibrationVersion,
   calibrationStatus:roof.calibrationStatus,calibrationFingerprint,requirement:item.key,label:item.label,
   unit:item.unit,basis:item.basis,measured:item.value,scope:item.scope,groups:item.groups,reviewStatus:item.reviewStatus,
  });
  rows.push({
   id:measurementId(scope,item.key),company_id:scope.companyId,quote_id:scope.quoteId,
   component_library_id:null,quote_roof_area_id:null,page_id:null,unassigned:true,measurement_type:item.unit==='m'?'line':'point',
   measurement_unit:'meters',measurement_value:item.value,canvas_points:null,is_visible:false,
   source_geometry_id:digest(evidence),entry_inputs:{origin:'intelligence-draft-v1',evidence,jobRevision:job.revision,version:1,edited:false},
  });
 }
 const held=eligible.filter(review=>!rows.some(row=>row.entry_inputs.evidence.requirement===review.id)).length;
 return {rows,held:held+observations.held.length,...(projectedOnly?{blocked:true as const}:{}),...(observations.held.length?{heldItems:observations.held}:{})};
}

export function checkedMeasurement(scope:MeasurementScope,raw:MeasurementRow):MeasurementRow{
 const inputs=inputsSchema.parse(raw.entry_inputs),e=inputs.evidence;
 const value=Number(raw.measurement_value);
 ensure(raw.id===measurementId(scope,e.requirement)&&raw.company_id===scope.companyId&&raw.quote_id===scope.quoteId
  &&raw.unassigned===true&&raw.is_visible===false&&raw.component_library_id===null&&raw.page_id===null&&raw.quote_roof_area_id===null
  &&raw.canvas_points===null&&raw.measurement_type===(e.unit==='m'?'line':'point')&&raw.measurement_unit==='meters'
  &&e.jobId===scope.jobId&&raw.source_geometry_id===digest(e)&&sumStoredMeasurements(e.groups.map(g=>g.value))===e.measured
  &&(!inputs.attachment||inputs.attachment.componentId===raw.id&&inputs.attachment.version+1===inputs.version)
  &&validMeasurementValue(value,e.unit)&&(inputs.edited||value===e.measured),'Stored measurement changed. Inspect it in Job Space.');
 return {...raw,measurement_value:value,entry_inputs:inputs};
}

export function validMeasurementValue(value:number,unit:string){
 return Number.isFinite(value)&&value>0&&value<=1e8&&storageNumber(value)===value&&(unit!=='each'||Number.isSafeInteger(value));
}

export type MeasurementStore={
 read:()=>Promise<MeasurementRow[]>;
 insert:(rows:MeasurementRow[])=>Promise<void>;
 update:(before:MeasurementRow,after:MeasurementRow)=>Promise<void>;
};

export async function syncMeasurementPlan(plan:MeasurementPlan,store:MeasurementStore,verifyOnly=false){
 let saved=await store.read();
 const missing=plan.rows.filter(row=>!saved.some(s=>s.id===row.id));
 if(missing.length&&!verifyOnly){
  // One insert statement and deterministic primary keys. A competing tab
  // or lost response must be reconciled by reading the winning rows.
  try{await store.insert(missing);}catch{/* Read back before reporting failure. */}
  saved=await store.read();
 }
 let unassignedCount=0,manualMeasurementCount=0,changedMeasurementCount=0,missingMeasurementCount=0;
 for(const row of plan.rows){
  const actual=saved.find(s=>s.id===row.id);
  if(!actual){missingMeasurementCount++;continue;}
  if(actual.source_geometry_id!==row.source_geometry_id){changedMeasurementCount++;continue;}
  unassignedCount++;
  if(actual.entry_inputs.edited)manualMeasurementCount++;
 }
 return {unassignedCount,manualMeasurementCount,changedMeasurementCount,missingMeasurementCount,
  heldMeasurementCount:plan.held,measuredTransferComplete:!plan.blocked&&!missingMeasurementCount&&!changedMeasurementCount} satisfies NativeMeasurementSummary;
}

export function sameMeasurementBasis(saved:MeasurementRow,incoming:MeasurementRow){
 const a=saved.entry_inputs.evidence,b=incoming.entry_inputs.evidence;
 if(a.unit!==b.unit||a.basis!==b.basis||a.measured!==b.measured)return false;
 const features=(evidence:typeof a)=>evidence.groups.flatMap(group=>group.featureIds).sort();
 const before=features(a),after=features(b);
 return before.length===after.length&&before.every((id,i)=>id===after[i]);
}

export async function changeMeasurement(store:MeasurementStore,before:MeasurementRow,change:
 {kind:'edit';value:number}|{kind:'accept';source:MeasurementRow}){
 const inputs=before.entry_inputs;
 const source=change.kind==='accept'?change.source:before;
 ensure(before.id===source.id&&before.quote_id===source.quote_id&&before.company_id===source.company_id,'Source measurement changed.');
 const keepManual=change.kind==='accept'&&before.entry_inputs.edited&&sameMeasurementBasis(before,source);
 const value=change.kind==='edit'?change.value:keepManual?before.measurement_value:source.measurement_value;
 ensure(validMeasurementValue(value,source.entry_inputs.evidence.unit),'Enter a positive quantity with up to four decimal places, or a whole count.');
 const {attachment:_,...sourceInputs}=source.entry_inputs;
 const next={...source,measurement_value:value,entry_inputs:{...sourceInputs,version:inputs.version+1,
  edited:keepManual||value!==source.entry_inputs.evidence.measured}};
 await store.update(before,next);
 const actual=(await store.read()).find(row=>row.id===next.id);
 ensure(actual&&digest(actual.entry_inputs)===digest(next.entry_inputs)&&actual.measurement_value===value,'Measurement changed in another tab. Reload Job Space.');
 return actual;
}

/** Never pre-lock a source record. A failed stage or a stale confirmation
 * must leave every saved native measurement editable on retry. */
export async function checkReviewedMeasurements(store:MeasurementStore,plan:MeasurementPlan,priced:ReadonlySet<string>){
 for(const row of await store.read()){
  const inputs=row.entry_inputs;
  if(!priced.has(inputs.evidence.requirement))continue;
  const expected=plan.rows.find(r=>r.id===row.id);
  // Estimate approval confirms scope for priced rows. Allow that promotion only
  // when the full measurement evidence is otherwise identical.
  const sameEvidence=expected&&(expected.source_geometry_id===row.source_geometry_id
   ||inputs.evidence.scope==='unknown'&&expected.entry_inputs.evidence.scope==='applicable'
    &&expected.source_geometry_id===digest({...inputs.evidence,scope:'applicable'}));
  ensure(sameEvidence&&!inputs.edited,
   'A measured amount changed in Job Space. Review the saved value and source before approving this estimate.');
 }
}
