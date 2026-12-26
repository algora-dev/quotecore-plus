/** One job, several retained source workspaces. Each native engine still owns
 * one explicit measurement source. Alternate drawings are never summed merely
 * because they were uploaded together. No storage or provider operations here. */
import type {State} from './core';

export const JOB_SOURCE_LIMIT=12;
export const JOB_SOURCE_BYTES=200*1024*1024;
export const JOB_EVIDENCE_BYTES=8_000_000;
export type JobSourceKind='pdf'|'image'|'dxf'|'ifc'|'reference';
const workspaceKeys=['downpipeDrafts','agentMaterialPreferenceDismissal','agentMaterialPreferenceOrigin','measurementGroups','agentMaterialSettings','agentMaterialPlan','source','plan','pageImages','attempts','calibration','scanCalibration','imagePitchCorrection','imageJunctionDecisions','savedRoofReview','scanRouting','pdfNativePage','pdfEvidenceHistory','roofCostReview','roofCostReviewHistory','roofScopeHistory','dossier','pdfEvidence','structured','reviewNote','reviewedAt','estimatingAgent','agentRoofReview','reviewTaskResolutions'] as const;
export type SourceWorkspace=Pick<State,typeof workspaceKeys[number]>;
export type JobSource={
 id:string;name:string;kind:JobSourceKind;bytes:number;hash:string;
 status:'uploading'|'ready';legacy?:boolean;excluded?:boolean;processed?:boolean;error?:string;
 normalization?:{originalName:string;originalHash:string;format:string};
 workspace:SourceWorkspace;context?:{scope:string;waste:number;policy:State['policy']};
};
export type NewJobSource=Pick<JobSource,'id'|'name'|'kind'|'bytes'|'hash'|'normalization'>;
export type JobSources={
 version:1;files:JobSource[];activeId:string|null;primaryId:string|null;
 primarySelection?:'owner'|'recommended';
 processing?:{status:'running'|'paused'|'review';mode:'native'|'agent';consent:boolean;startedAt:string;message:string;phase?:'inventory'|'prepare';inspectedIds?:string[]};
 primaryReason?:string;
};
export type ScanCalibration={sourceHash:string;imageHash:string;page:number;status:'provisional'|'verified'|'owner-confirmed';version:number;reason:string;printedOverride?:{scanId:string;span:string};independent?:{scanId:string;evidence:string;span:string}};
export function sourceWorkspace(s:State):SourceWorkspace{
 return Object.fromEntries(workspaceKeys.filter(k=>s[k]!==undefined).map(k=>[k,s[k]])) as SourceWorkspace;
}
export function emptySourceWorkspace():SourceWorkspace{return {source:null,plan:null,attempts:[],calibration:null,reviewNote:'',reviewedAt:null};}
export function clearSourceWorkspace(s:State):State{
 const next={...s} as State;for(const key of workspaceKeys)delete (next as unknown as Record<string,unknown>)[key];
 return {...next,...emptySourceWorkspace()};
}
const sourceContext=(s:State)=>({scope:s.scope,waste:s.waste,policy:{...s.policy}});
export const sourceContextChanged=(file:JobSource,s:State)=>!file.context||file.context.scope!==s.scope||file.context.waste!==s.waste||file.context.policy.limitPercent!==s.policy.limitPercent||file.context.policy.reason!==s.policy.reason;
export function activeJobSource(s:State){return s.jobSources?.files.find(f=>f.id===s.jobSources!.activeId);}
export function currentSourceHash(s:State){return s.source?.hash??s.structured?.source.hash??null;}
export function currentSourceKind(s:State):JobSourceKind|null{
 const active=activeJobSource(s);if(active)return active.kind;
 return s.source?(s.source.kind==='image'?'image':'pdf'):s.structured?.source.format??null;
}
export function sourceStorageSegment(s:State){const f=activeJobSource(s);if(!f)return '';if(f.legacy){if(f.id!=='legacy'&&f.id!=='legacy-model')throw Error('Invalid legacy source identity');return '';}return `files/${assertFileId(f.id)}/`;}
export function assertFileId(value:unknown):string{
 if(typeof value!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value))throw Error('Invalid source file identity');
 return value;
}
export function ensureJobSources(s:State):State{
 if(s.jobSources)return captureActiveSource(s);
 const files:JobSource[]=[];
 if(s.source){const workspace=sourceWorkspace(s);delete workspace.structured;files.push({id:'legacy',name:s.source.name,kind:s.source.kind==='image'?'image':'pdf',bytes:s.source.bytes,hash:s.source.hash,status:'ready',legacy:true,workspace,context:sourceContext(s)});}
 if(s.structured){const model=s.structured.source;files.push({id:s.source?'legacy-model':'legacy',name:model.name,kind:model.format,bytes:model.bytes,hash:model.hash,status:'ready',legacy:true,workspace:s.source?{...emptySourceWorkspace(),structured:s.structured}:sourceWorkspace(s),context:sourceContext(s)});}
 if(files.length===2){
  const belongs=(f:JobSource,r:NonNullable<State['roofCostReview']>)=>r.sourceHash===f.hash&&(r.source==='model'?(f.kind==='dxf'||f.kind==='ifc'):(f.kind==='pdf'||f.kind==='image'));
  const orphanCosts=(s.roofCostReviewHistory??[]).filter(r=>!files.some(f=>belongs(f,r)));
  if(s.roofCostReview&&!files.some(f=>belongs(f,s.roofCostReview!)))orphanCosts.push(s.roofCostReview);
  const assignedScope=new Set<NonNullable<State['roofScopeHistory']>[number]>();
  for(const f of files){
   const workspace=f.workspace;
   delete workspace.roofCostReview;delete workspace.roofCostReviewHistory;delete workspace.roofScopeHistory;delete workspace.agentRoofReview;delete workspace.estimatingAgent;delete workspace.reviewTaskResolutions;delete workspace.measurementGroups;delete workspace.agentMaterialSettings;delete workspace.agentMaterialPlan;delete workspace.agentMaterialPreferenceOrigin;delete workspace.agentMaterialPreferenceDismissal;
   const costs=(s.roofCostReviewHistory??[]).filter(r=>belongs(f,r));
   if(s.roofCostReview&&belongs(f,s.roofCostReview))workspace.roofCostReview=s.roofCostReview;
   if(costs.length)workspace.roofCostReviewHistory=costs;
   if(s.estimatingAgent?.sourceHash===f.hash)workspace.estimatingAgent=s.estimatingAgent;
   if(s.measurementGroups?.sourceHash===f.hash)workspace.measurementGroups=s.measurementGroups;
   if(s.agentMaterialSettings?.sourceHash===f.hash){workspace.agentMaterialSettings=s.agentMaterialSettings;if(s.agentMaterialPreferenceOrigin)workspace.agentMaterialPreferenceOrigin=s.agentMaterialPreferenceOrigin;}
   if(s.agentMaterialPreferenceDismissal?.sourceHash===f.hash)workspace.agentMaterialPreferenceDismissal=s.agentMaterialPreferenceDismissal;
   if(s.agentMaterialPlan?.sourceHash===f.hash)workspace.agentMaterialPlan=s.agentMaterialPlan;
   if(s.agentRoofReview?.sourceHash===f.hash&&f.kind==='pdf')workspace.agentRoofReview=s.agentRoofReview;
   const fingerprints=new Set([...costs.map(r=>r.sourceFingerprint),...(workspace.roofCostReview?[workspace.roofCostReview.sourceFingerprint]:[]),...(workspace.agentRoofReview?[workspace.agentRoofReview.geometryFingerprint]:[])]);
   const scoped=(s.roofScopeHistory??[]).filter(r=>fingerprints.has(r.fingerprint));scoped.forEach(r=>assignedScope.add(r));if(scoped.length)workspace.roofScopeHistory=scoped;
  }
  // Historical entries without a source discriminator stay once, on the
  // original PDF workspace. Their existing fingerprints still control reuse.
  const unassigned=(s.roofScopeHistory??[]).filter(r=>!assignedScope.has(r));
  if(unassigned.length)files[0].workspace.roofScopeHistory=[...(files[0].workspace.roofScopeHistory??[]),...unassigned];
  if(orphanCosts.length)files[0].workspace.roofCostReviewHistory=[...(files[0].workspace.roofCostReviewHistory??[]),...orphanCosts];
  if(s.estimatingAgent&&!files.some(f=>f.workspace.estimatingAgent))files[0].workspace.estimatingAgent=s.estimatingAgent;
  if(s.reviewTaskResolutions)files[0].workspace.reviewTaskResolutions=s.reviewTaskResolutions;
 }
 const primary=files.find(f=>f.workspace.roofCostReview===s.roofCostReview&&!!s.roofCostReview)??files.find(f=>!!f.workspace.agentRoofReview)??files[0];
 return {...clearSourceWorkspace(s),...(primary?.workspace??{}),jobSources:{version:1,files,activeId:primary?.id??null,primaryId:primary?.id??null,...(primary?.workspace.agentRoofReview||primary?.workspace.roofCostReview?{primarySelection:'owner' as const}:{})}};
}
export function captureActiveSource(s:State):State{
 const set=s.jobSources;if(!set)return s;
 if(set.version!==1||set.files.length>JOB_SOURCE_LIMIT||new Set(set.files.map(f=>f.id)).size!==set.files.length||set.activeId!==null&&!set.files.some(f=>f.id===set.activeId)||set.primaryId!==null&&!set.files.some(f=>f.id===set.primaryId))throw Error('Saved job source inventory is invalid');
 for(const file of set.files){if(file.legacy){if(file.id!=='legacy'&&file.id!=='legacy-model')throw Error('Invalid legacy source identity');}else assertFileId(file.id);}
 // Capturing saved work must not make it appear prepared under newer settings.
 // Only an explicit preparation step may advance its context marker.
 const files=set.files.map(f=>f.id===set.activeId&&f.status==='ready'?{...f,workspace:sourceWorkspace(s)}:f);
 const result={...s,jobSources:{...set,files}};
 if(JSON.stringify(result).length>JOB_EVIDENCE_BYTES)throw Error('This job has reached its retained-evidence limit. Completed work is saved; review it before adding more drawings.');
 return result;
}
export function markSourceContext(s:State):State{
 const current=captureActiveSource(s),set=current.jobSources;if(!set)return current;
 return {...current,jobSources:{...set,files:set.files.map(f=>f.id===set.activeId&&f.status==='ready'?{...f,context:sourceContext(s)}:f)}};
}
export function sourceHasRunningOperation(s:State){
 const running=(w:SourceWorkspace)=>!!w.estimatingAgent?.running||w.attempts.some(a=>a.state==='running');
 return running(sourceWorkspace(s))||!!s.jobSources?.files.some(f=>f.id!==s.jobSources?.activeId&&running(f.workspace));
}
export function selectJobSource(s:State,id:string,revision:number):State{
 if(sourceHasRunningOperation(s))throw Error('An operation is still running. Recover its saved result before changing the measurement source.');
 const current=ensureJobSources(s),set=current.jobSources!,file=set.files.find(f=>f.id===id);
 if(!file||file.status!=='ready'||file.excluded)throw Error('This retained source is not available for processing.');
 const result=clearSourceWorkspace(current);Object.assign(result,file.workspace);
 const changed=sourceContextChanged(file,s);
 if(result.estimatingAgent){
  const agent=result.estimatingAgent;
  result.estimatingAgent={...agent,revision,...(changed?{stage:['cost','audit','review'].includes(agent.stage)?'cost' as const:agent.stage,prepared:undefined,componentOptions:undefined,conversation:undefined,reviewPreparedAt:undefined,message:'Job instructions changed; refreshing this source using current business requirements.'}:{})};
 }
 if(changed){result.agentRoofReview=undefined;result.reviewedAt=null;if(result.roofCostReview)result.roofCostReview={...result.roofCostReview,revokedAt:result.roofCostReview.revokedAt??new Date().toISOString()};}
 result.jobSources={...set,activeId:id};
 return result;
}
export function addPendingJobSource(s:State,input:NewJobSource):State{
 const current=ensureJobSources(s),set=current.jobSources!;
 assertFileId(input.id);
 if(Object.keys(input).some(k=>!['id','name','kind','bytes','hash','normalization'].includes(k))||!['pdf','image','dxf','ifc','reference'].includes(input.kind)||!Number.isSafeInteger(input.bytes)||input.bytes<1||!/^[a-f0-9]{64}$/.test(input.hash)||typeof input.name!=='string'||!input.name.trim()||input.name.length>250||/[\u0000-\u001f]/.test(input.name))throw Error('Invalid retained source metadata');
 if(set.processing?.status==='running'||sourceHasRunningOperation(current))throw Error('Pause preparation before adding another file.');
 if(set.files.some(f=>f.id===input.id))throw Error('Source identity already exists. Check its saved upload.');
 if(set.files.some(f=>f.hash===input.hash&&f.kind===input.kind))throw Error('This exact source is already retained in the job.');
 if(set.files.length>=JOB_SOURCE_LIMIT||set.files.reduce((n,f)=>n+f.bytes,0)+input.bytes>JOB_SOURCE_BYTES)throw Error('Job source limit reached. Retain this job and use another job for additional files.');
 return {...current,jobSources:{...set,files:[...set.files,{...input,status:'uploading',workspace:emptySourceWorkspace()}],...(set.processing?{processing:{...set.processing,status:'paused',message:'New source added. Prepare the remaining files when ready.'}}:{})}};
}
export function registerJobSource(s:State,id:string,workspace:SourceWorkspace,revision:number):State{
 const current=ensureJobSources(s),set=current.jobSources!,file=set.files.find(f=>f.id===id);
 if(!file)throw Error('Register the retained upload from this job.');
 if(file.status==='ready')return current;
 if(file.kind==='pdf'||file.kind==='image'){
  if(workspace.source?.hash!==file.hash||workspace.source.bytes!==file.bytes||(workspace.source.kind==='image')!==(file.kind==='image')||workspace.structured)throw Error('Registered source workspace does not match the retained upload');
  if(file.kind==='image'&&(workspace.plan?.hash!==file.hash||workspace.plan.bytes!==file.bytes))throw Error('Registered image workspace does not match its retained pixels');
 }else if(file.kind==='dxf'||file.kind==='ifc'){
  if(workspace.structured?.source.hash!==file.hash||workspace.structured.source.bytes!==file.bytes||workspace.structured.source.format!==file.kind||workspace.source||workspace.plan)throw Error('Registered CAD workspace does not match the retained upload');
 }else if(workspace.source||workspace.structured||workspace.plan)throw Error('Reference attachment cannot declare a measurement source');
 const updated={...current,jobSources:{...set,files:set.files.map(f=>f.id===id?{...f,status:'ready' as const,workspace,context:sourceContext(s)}:f)}};
 return set.activeId===null?selectJobSource(updated,id,revision):updated;
}
export function jobReasoningCalls(s:State):number{
 const current=captureActiveSource(s),files=current.jobSources?.files;
 const groups:Set<string>[]=[];let unidentified=0;
 const event=(ids:(string|undefined)[])=>{const keys=new Set(ids.filter((id):id is string=>typeof id==='string'&&id.length>0));if(!keys.size){unidentified++;return;}const matches=groups.filter(g=>[...keys].some(k=>g.has(k)));if(!matches.length){groups.push(keys);return;}const target=matches[0];keys.forEach(k=>target.add(k));for(const group of matches.slice(1)){group.forEach(k=>target.add(k));groups.splice(groups.indexOf(group),1);}};
 for(const w of files?files.map(f=>f.workspace):[sourceWorkspace(s)]){
  for(const r of w.estimatingAgent?.receipts??[])event([r.id]);
  if(w.estimatingAgent?.running)event([w.estimatingAgent.running.id]);
  for(const attempt of w.attempts)event([attempt.id,attempt.scan?.requestId,attempt.receipt?.requestId]);
 }
 return groups.length+unidentified;
}
export function jobReferenceEvidence(s:State){
 const current=captureActiveSource(s);
 return (current.jobSources?.files??[]).filter(f=>f.status==='ready'&&!f.excluded&&f.id!==current.jobSources?.activeId).map(f=>({id:f.id,kind:f.kind,sourceHash:currentSourceHash(f.workspace as State)??f.hash,
  role:'supporting evidence; not included in current measured totals',
  pages:(f.workspace.dossier?.pages??[]).filter(p=>p.roles.length>0).slice(0,4).map(p=>({page:p.page,roles:p.roles,hits:p.hits.slice(0,4).map(h=>({kind:h.kind,excerpt:h.excerpt.slice(0,240)}))})),
  nativeFaces:f.workspace.pdfEvidence?.document.roofProposal?.faces.length??f.workspace.structured?.document?.faces.length??0,
  notes:f.workspace.attempts.flatMap(a=>a.scan?.geometry.notes??[]).slice(0,4),issue:f.error??null})).slice(0,JOB_SOURCE_LIMIT);
}
export function jobSourceSummaries(s:State){
 // Legacy jobs retain their original root source without an inventory. Project
 // its existing identities for read-only review; do not persist/promote the job
 // or change the original state's native geometry fingerprint.
 const current=s.jobSources?captureActiveSource(s):ensureJobSources(s),set=current.jobSources;
 return (set?.files??[]).map(f=>{const w=f.workspace,a=w.estimatingAgent;
  return {id:f.id,name:f.name,kind:f.kind,sourceHash:currentSourceHash(w as State)??f.hash,bytes:f.bytes,
   status:f.excluded?'excluded':f.status==='uploading'?'uploading':f.error?'needs-review':a?.running?'processing':a?.stage==='review'?'prepared':f.processed?'inspected':w.dossier||w.structured?.document?'inspected':'ready',
   role:f.id===set?.primaryId?'measurement source':'supporting source',isPrimary:f.id===set?.primaryId,isActive:f.id===set?.activeId,
   page:w.pdfEvidence?.document.page??w.plan?.page,calibrationVersion:w.pdfEvidence?.agentCalibration?.version??w.scanCalibration?.version,
   // Routing/coverage and business advisories are rendered as their own agent
   // findings. They are not a failure of the retained source itself.
   issues:f.error?[f.error]:[],
   faces:w.pdfEvidence?.document.roofProposal?.faces.length??w.structured?.document?.faces.length??w.attempts.find(x=>x.state==='completed')?.scan?.geometry.faces.length??0,
   priced:a?.prepared?.estimate?.lines.length??0,processed:!!f.processed};});
}
/** Recommendation only: never combines quantities or establishes common levels. */
export function recommendedJobSource(s:State){
 const current=captureActiveSource(s),set=current.jobSources;
 const options=(set?.files??[]).filter(f=>f.status==='ready'&&!f.excluded&&f.kind!=='reference').map(f=>{
  const w=f.workspace,a=w.estimatingAgent,priced=a?.prepared?.estimate?.lines.length??0;
  const faces=w.structured?.document?.faces.length??w.pdfEvidence?.document.roofProposal?.faces.length??w.attempts.find(a=>a.state==='completed')?.scan?.geometry.faces.length??0;
  const native=w.structured?.document&&w.structured.document.basis!=='planar-linework'?4:w.pdfEvidence?.document.roofProposal||w.pdfEvidence?.document.topology?.cells.length?3:w.structured?.document?2:faces?1:0;
  return {id:f.id,score:priced*100+(faces?20:0)+native*4-(f.error?10:0),reason:priced?'This source currently has the most supported, priced requirements. Other files remain available for comparison.':faces?'This source has supported roof geometry. Check additional roof scope against the other retained files.':'This source is retained, but geometry or source selection still needs review.'};
 }).sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id));
 return options[0]??null;
}
