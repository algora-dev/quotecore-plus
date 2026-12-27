/** QC019: a review is a current native finding with a useful next action.
 * This module never repairs geometry, creates measurements, approves scope or
 * writes a quote. The existing engines remain the authority for those actions.
 * Server only; browser consumers import its JSON contracts with `import type`.
 */
import type {State} from './core';
import type {CanonicalRoof} from '../roofing/canonical-review';
import {availableRoofSources,canonicalRoof} from '../roofing/canonical-review';
import {proposalRequirementsRoof} from '../roofing/proposal-requirements';
import {agentScopeCandidateRoof,prepareAgentScopeDecisions} from './agent-scope';
import {requirementReview,ROOF_REQUIREMENTS,requirementEdgeKinds,type RequirementId} from '../roofing/requirements';
import {addedIntakeRequirements,requestedRequirements} from '../roofing/intake-scope';
import {coveringEstimateMismatch} from '../roofing/sheet-eligibility';
import {coveringProfileEvidence} from '../roofing/component-vocabulary';
import {currentAgent,candidateGroups,selectedAgentIds} from './estimating-agent';
import {canRetryNativePdf} from './agent-intake';
import {effectiveAgentCalibration} from './agent-calibration';
import {currentRoofFootprint,imageRoofReview,nativeRoofReview} from './image-scale-evidence';
import {currentPageScan} from './page-image-binding';
import {suggestedRoofPitches} from './drawing-pitch-evidence';
import {currentRoofPitchReadings} from './saved-roof-review';
import {applicableBusinessChecklist,type BusinessMemoryView} from './business-memory';
import {digest} from '../policy/approval';
import {ensure,record,text,id,hash,integer,list,unique,choice} from '../contracts/validation';

export type ReviewSourceSummary={id:string;name:string;kind:string;status:string;role?:string;isPrimary?:boolean;sourceHash?:string;issues?:string[];page?:number;viewId?:string;calibrationVersion?:number};
export type ReviewActionKind='inspect_source'|'choose_source'|'choose_page'|'choose_group'|'choose_layer'|'calibrate'|'inspect_plan'|'inspect_3d'|'edit_geometry'|'choose_component'|'reprice'|'edit_scope'|'review_memory'|'review_estimate'|'acknowledge_check'|'not_applicable'|'ignore_check'|'restore_check'|'ignore_scope'|'restore_scope';
export type ReviewAction={id:string;kind:ReviewActionKind;label:string;requirement?:RequirementId;sourceId?:string};
export type ReviewTaskResolution={version:1;jobId:string;taskId:string;taskFingerprint:string;sourceFingerprint:string;decision:'checked'|'not-applicable'|'ignored';note:string;actor:string;at:string;commercialAuthorized:false};
export type ReviewTask={
 id:string;fingerprint:string;kind:'source'|'calibration'|'geometry'|'scope'|'component'|'business'|'memory'|'estimate';
 status:'held'|'needs-review'|'resolved';priority:'blocker'|'review';title:string;found:string;reason:string;how:string[];
 sourceId:string|null;sourceHash:string|null;requirement?:RequirementId;explicitScope?:true;
 evidence:{kind:'native'|'business-rule';reference:string;label:string}[];actions:ReviewAction[];
 resolution?:ReviewTaskResolution;resolutionSummary?:string;
 guidance?:{origin:'model';explanation:string;suggestedActionId:string};
};
export type ReviewTaskPacket={version:1;jobId:string;revision:number;actorId:string;sourceFingerprint:string;fingerprint:string;tasks:ReviewTask[];counts:{held:number;needsReview:number;resolved:number};commercialAuthorized:false;assistant?:import('./job-assistant').JobAssistantContext};
export type ReviewTaskActionRequest={packetFingerprint:string;taskId:string;actionId:string;note?:string};
export type ReviewPresentation={packetFingerprint:string;items:{taskId:string;explanation:string;actionId:string}[]};
export type ReviewTasksInput={state:State;jobId:string;revision:number;actorId:string;memory?:BusinessMemoryView;roof?:CanonicalRoof|null;sources?:readonly ReviewSourceSummary[];resolutions?:readonly ReviewTaskResolution[]};
// Keep one client-safe definition for the workbench and every server action.
export {isHardTransferBlocker} from './job-readiness';
const names=new Map<string,string>(ROOF_REQUIREMENTS.map(([key,label])=>[key,label]));
const requirement=(v:string|undefined):RequirementId|undefined=>v&&names.has(v)?v as RequirementId:undefined;
const label=(key:string)=>names.get(key)??key;
const clean=(v:unknown)=>JSON.parse(JSON.stringify(v));
const fingerprint=(v:unknown)=>digest(clean(v));
const action=(kind:ReviewActionKind,label:string,req?:RequirementId,sourceId?:string):ReviewAction=>({id:kind,kind,label,...(req?{requirement:req}:{}),...(sourceId?{sourceId}:{})});

/** Geometry/scope identity excludes request revisions, reasoning transcripts and
 * previous acknowledgments. Saving a check must not invalidate itself. Changes
 * to its source, selected drawing, scale, geometry or scope do invalidate it. */
export function reviewSourceFingerprint(state:State,sources:readonly ReviewSourceSummary[]=[]){
 const a=currentAgent(state),p=state.pdfEvidence,m=state.structured;
 const sourceIdentities=sources.map(s=>({id:s.id,kind:s.kind,sourceHash:s.sourceHash??null,role:s.role??null,isPrimary:!!s.isPrimary,page:s.page??null,viewId:s.viewId??null,calibrationVersion:s.calibrationVersion??null})).sort((a,b)=>a.id.localeCompare(b.id));
 return fingerprint({namespace:'qc.review-source.v1',sources:sourceIdentities,source:state.source,plan:state.plan,pdfNativePage:state.pdfNativePage??null,pdfEvidence:p?{document:p.document,agentCalibration:p.agentCalibration??null,selection:p.selection??null,reconstruction:p.reconstruction??null,proposalCorrection:p.proposalCorrection??null,planReview:p.planReview??null,dossier3d:p.dossier3d??null}:null,dossier:state.dossier??null,structured:m?{source:m.source,document:m.document??null,selectedLayer:m.selectedLayer??null,reconstruction:m.reconstruction??null}:null,calibration:state.calibration,scanCalibration:state.scanCalibration??null,...(state.imagePitchCorrection?{imagePitchCorrection:state.imagePitchCorrection}:{}),scans:state.attempts.filter(x=>x.state==='completed'&&x.scan).map(x=>x.scan),group:a?.group??null,scope:state.scope,policy:state.policy,waste:state.waste});
}

function defaultSources(s:State):ReviewSourceSummary[]{
 const out:ReviewSourceSummary[]=[];
 if(s.source)out.push({id:s.source.hash,name:s.source.name,kind:s.source.kind??'pdf',status:s.pdfEvidence||s.attempts.some(a=>a.scan)?'prepared':'uploaded',sourceHash:s.source.hash,isPrimary:!s.structured,page:s.pdfNativePage??s.plan?.page});
 if(s.structured)out.push({id:s.structured.source.hash,name:s.structured.source.name,kind:s.structured.source.format,status:s.structured.document?'prepared':'uploaded',sourceHash:s.structured.source.hash,isPrimary:!s.source});
 return out;
}
function nativeRoof(s:State,primary:ReviewSourceSummary|undefined):CanonicalRoof|null{
 const expected=primary?.sourceHash;
 if(currentAgent(s)){const candidate=agentScopeCandidateRoof(s);return candidate&&(!expected||candidate.sourceHash===expected)?candidate:null;}
 const candidates=availableRoofSources(s);
 if(!expected||s.source?.hash===expected){const p=proposalRequirementsRoof(s);if(p)return p;}
 for(const source of candidates){const r=canonicalRoof(s,source);if(!expected||r.sourceHash===expected)return r;}
 return null;
}

export function buildReviewTasks(input:ReviewTasksInput):ReviewTaskPacket{
 const {state:s,memory}=input,jobId=id(input.jobId,'review job'),actorId=id(input.actorId,'review actor'),revision=integer(input.revision,'review revision');
 const sources=input.sources?[...input.sources]:defaultSources(s);unique(sources,x=>x.id,'review source identities');
 const selected=sources.filter(x=>x.isPrimary),primary=selected.length===1?selected[0]:sources.length===1?sources[0]:undefined;
 const sourceFingerprint=reviewSourceFingerprint(s,sources),tasks:ReviewTask[]=[];
 const add=(key:string,raw:Omit<ReviewTask,'id'|'fingerprint'|'sourceId'|'sourceHash'|'evidence'|'actions'> & {source?:ReviewSourceSummary;evidence?:ReviewTask['evidence'];actions:ReviewAction[]},binding:unknown=null)=>{
  const {source=primary,...rest}=raw;
  const task:ReviewTask={id:key,fingerprint:'',sourceId:source?.id??null,sourceHash:source?.sourceHash??null,evidence:[],...rest};
  if(task.status==='needs-review'&&task.priority==='review'&&task.kind!=='estimate'&&!task.explicitScope)task.actions.push(action('ignore_check','Ignore'));
  unique(task.actions,a=>a.id,'unique review remedy');
  task.fingerprint=fingerprint({namespace:'qc.review-task.v1',jobId,sourceFingerprint,task,binding});
  const resolution=(input.resolutions??s.reviewTaskResolutions??[]).findLast(r=>r.jobId===jobId&&r.taskId===key&&r.taskFingerprint===task.fingerprint&&r.sourceFingerprint===sourceFingerprint&&r.actor===actorId);
  if(resolution&&task.status==='needs-review'&&task.priority==='review'&&(resolution.decision==='ignored'||task.kind==='business')){
   const parsed=parseReviewTaskResolution(resolution);task.status='resolved';task.resolution=parsed;
   task.resolutionSummary=parsed.decision==='ignored'?'Ignored for this job. No quantities or quote items changed.':parsed.decision==='not-applicable'?'Marked not applicable to this job.':'Checked for this job.';
   task.actions=task.actions.filter(a=>!['acknowledge_check','not_applicable','ignore_check'].includes(a.kind));
   task.actions.push(action('restore_check','Restore to review'));
  }
  tasks.push(task);
 };
 const nativeEvidence=(reference:string,description:string):ReviewTask['evidence']=>[{kind:'native',reference,label:description}];
 // An earlier processor failure can remain in retained source history after a
 // supported fallback has prepared measurements. Resolve today's exact source
 // projection before deciding whether that history still blocks this job.
 let roof=input.roof??null,roofError:string|null=null;
 if(input.roof===undefined&&primary){try{roof=nativeRoof(s,primary);}catch(e){roofError=e instanceof Error?e.message:'Native geometry could not be restored.';}}
 if(roof&&primary?.sourceHash&&roof.sourceHash!==primary.sourceHash){roofError='Saved geometry belongs to another source; inspect the selected drawing.';roof=null;}
 const hasMeasurementBasis=!!roof?.faces.length&&roof.quantities.some(q=>q.value!==null&&Number.isFinite(q.value)&&q.value>0);
 if(!sources.length)add('source:missing',{kind:'source',status:'held',priority:'blocker',title:'Add the job drawings',found:'No source file is attached to this job.',reason:'The measuring engines need the actual drawing or model.',how:['Upload the drawing set, CAD model or plan image for this job.','Choose the source that will supply the measurements.'],actions:[action('choose_source','Add or choose drawings')]});
 else if(!primary)add('source:choose',{kind:'source',status:'held',priority:'blocker',title:'Choose the measurement drawing',found:`${sources.length} files are available without one measurement source.`,reason:'Plan, elevation and detail views can describe the same roof. Combining their quantities would double count the job.',how:['Inspect the file roles and select one measurement source.','Keep the other drawings as supporting evidence.'],actions:[action('choose_source','Choose measurement source')]});
 for(const source of sources){
  if(!(source.issues?.length||['failed','error','held','unavailable'].includes(source.status)))continue;
  const isPrimary=source.id===primary?.id,recovered=isPrimary&&hasMeasurementBasis,blocked=isPrimary&&!hasMeasurementBasis;
  add(`source:${source.id}`,{kind:'source',status:blocked?'held':'needs-review',priority:blocked?'blocker':'review',title:recovered?`Review ${source.name} processing note`:`Inspect ${source.name}`,found:source.issues?.join(' ')||`Source status: ${source.status}.`,reason:recovered?'Current measurements are available from this source. Review the earlier processing issue alongside the retained result; remaining calibration and quantity problems are listed separately.':isPrimary?'This source has not supplied a usable measurement basis.':'A supporting file may contain information missing from the active drawing.',how:recovered?['Compare the retained measurement result with the original file.','Use the calibration or geometry actions for any unresolved measurement problem.']:['Open this file and review the reported issue.','Retry its supported inspection or choose another source if the file cannot be read.'],source,evidence:nativeEvidence(source.id,source.name),actions:[action('inspect_source','Inspect file',undefined,source.id),recovered?action('inspect_plan','Inspect current measurements',undefined,source.id):action('choose_source','Choose another source',undefined,source.id)]},source);
 }
 const a=currentAgent(s),imageRoute=primary?.kind==='image'||a?.extraction==='image'||roof?.source==='scan'||
  !a&&primary?.sourceHash===s.source?.hash&&!s.pdfEvidence?.selection&&!!currentPageScan(s);
 const pdf=!imageRoute&&s.pdfEvidence?.document.sourceHash===primary?.sourceHash?s.pdfEvidence:undefined,model=s.structured?.source.hash===primary?.sourceHash?s.structured:undefined;
 const imageReview=imageRoute&&primary?.sourceHash===s.source?.hash?imageRoofReview(s):null;
 const drawingReview=imageReview??(pdf?nativeRoofReview(s,a?(pdf.document.roofProposal?undefined:selectedAgentIds(s,a)):pdf.selection?.ids):null);
 const footprint=primary?.sourceHash===s.source?.hash?currentRoofFootprint(s,imageRoute?s.plan?.page:s.pdfNativePage??s.plan?.page):null;
 const scanFaces=imageRoute?currentPageScan(s):undefined;
 const outlineOnly=!!footprint&&!roof&&!scanFaces;
 const prepared=a&&a.sourceHash===primary?.sourceHash&&['audit','review'].includes(a.stage)?a.prepared:undefined;
 const requested=requestedRequirements(s.scope),addedScope=addedIntakeRequirements(s.scope),rows=roof?requirementReview(roof,s.roofScopeHistory):[];
 // A saved candidate price is useful only while its physical basis still
 // matches this native projection. Calibration/geometry changes cannot make an
 // old product line satisfy a new measured requirement merely by matching its ID.
 const savedEstimate=prepared?.estimate;
 const profileMismatch=coveringEstimateMismatch(s,coveringProfileEvidence(s),prepared?.sheetProduct,savedEstimate?.lines.find(line=>line.requirement==='covering'));
 const estimate=savedEstimate&&!profileMismatch&&savedEstimate.lines.every(line=>{const q=rows.find(r=>r.id===line.requirement)?.quantity;return q&&fingerprint(q)===fingerprint(line.physical);})?savedEstimate:null;
 if(savedEstimate&&!estimate)add('estimate:stale',{kind:'component',status:'held',priority:'blocker',title:'Refresh the saved estimate',found:profileMismatch?'The saved covering does not match the current drawing.':'The saved priced quantities no longer match the current native measurements.',reason:profileMismatch?'Select a matching product or confirm a substitution for this job.':'Scale, geometry or scope changes require the native quantity and pricing methods to run again.',how:['Review the current measurements.','Recalculate through the native pricing engine before reviewing products or totals.'],actions:[action('reprice','Recalculate estimate'),action('inspect_plan','Inspect measurements')]},{savedEstimate,rows,profileMismatch});
 const observed=new Set(rows.filter(r=>r.quantity||r.observedQuantity).map(r=>r.id));
 if(pdf){
  const cal=pdf.agentCalibration,ids=a?selectedAgentIds(s,a):undefined,scale=effectiveAgentCalibration(pdf.document,cal,ids);
  if(!outlineOnly&&!drawingReview?.scaleIssue&&((cal&&(scale===null||cal.method==='provisional'||cal.status==='provisional'))||!cal&&!pdf.selection)){
   const provisional=cal?.method==='provisional'&&scale!==null;
   add('calibration:current',{kind:'calibration',status:'held',priority:'blocker',title:provisional?'Confirm the working scale':'Set the scale for this drawing',found:provisional?`The roof has been prepared at provisional 1:${cal!.denominator}.`:cal?'The saved calibration no longer matches this drawing region.':'A verified scale has not been established for the selected drawing.',reason:provisional?'Measurements are provisional until a real dimension confirms the scale. The retained geometry will resize when you confirm it.':'Scale controls every physical length and area; a printed scale alone may not survive a resized PDF.',how:['Find a labelled dimension on this same roof view.','Select its two endpoints and enter the real length, or confirm the supported printed scale.','Review the recalculated measurements; lengths change by the scale factor and areas by its square.'],evidence:nativeEvidence(`page:${pdf.document.page}`,cal?.reason??'Current native calibration state'),actions:[action('calibrate','Confirm or edit scale'),action('inspect_plan','View plan')]},cal??null);
  }
  if(!pdf.document.roofProposal&&a?.group===null&&candidateGroups(pdf.document).length>1)add('geometry:group',{kind:'geometry',status:'held',priority:'blocker',title:'Choose the roof area to measure',found:`The native engine found ${candidateGroups(pdf.document).length} separate drawing groups.`,reason:'Different groups may be details, alternatives or additional roofs. Their quantities must not be combined without identifying them.',how:['View the highlighted roof groups.','Choose the group that represents the requested roof.','Review other groups separately if they contain additional scope.'],actions:[action('choose_group','Choose roof group'),action('inspect_plan','View plan')]});
 }
 if(model?.document&&model.document.basis==='planar-linework'&&!model.selectedLayer&&Object.keys(model.document.layers).length>1)add('geometry:layer',{kind:'geometry',status:'needs-review',priority:'review',title:'Check the CAD measurement layer',found:`The CAD file contains ${Object.keys(model.document.layers).length} layers.`,reason:'Annotations, alternate roof outlines and detail layers may overlap the intended roof.',how:['Inspect the available layers.','Choose the layer containing the roof geometry before including its quantities.'],actions:[action('choose_layer','Choose CAD layer'),action('inspect_plan','Inspect geometry')]});
 // Confirming an image scale cannot create geometry after a failed PDF scan.
 const retryPdf=primary?.sourceHash===s.source?.hash&&!roof&&canRetryNativePdf(s);
 if(imageRoute&&!retryPdf&&!drawingReview?.scaleIssue){
  const bound=s.scanCalibration,current=bound&&bound.sourceHash===primary?.sourceHash&&bound.imageHash===s.plan?.hash&&bound.page===s.plan?.page,provisional=current&&bound.status==='provisional';
  const detected=imageReview?.canConfirmDetectedScale;
  if(!s.calibration||provisional||!!a&&!current)add('calibration:image',{kind:'calibration',status:'held',priority:'blocker',title:detected?'Review the detected roof scale':provisional?'Confirm the image working scale':'Calibrate the plan image',found:detected?'Intelligence located a scale span for the roof view.':provisional?'The image geometry is retained with a provisional pixel-to-metre conversion.':'The retained image has no current confirmed real-world dimension.',reason:'Physical measurements need a confirmed roof scale before native draft handoff.',how:detected?['Check the highlighted scale span on the original drawing.','Choose Use highlighted roof scale if it matches.']:['Choose a labelled dimension in this same retained image.','Select the endpoints and enter the real length.'],actions:[action('calibrate',detected?'Review and use detected scale':provisional?'Confirm image scale':'Set image scale'),action('inspect_plan','View image')]},bound??null);
 }
 if(drawingReview?.coverageIssue)add('geometry:coverage',{kind:'geometry',status:'held',priority:'blocker',title:'Check the proposed roof coverage',found:drawingReview.coverageIssue,reason:'Partial measurements cannot establish the whole-roof total.',how:['Compare the highlighted faces with the complete proposed roof, including areas that stay in place.','Use Digital Takeoff in Job Space to complete missing areas before pricing the job.'],actions:[action('inspect_plan','Review partial roof and drawing tools')]},drawingReview.coverageIssue);
 if(drawingReview?.scaleIssue)add('calibration:restriction',{kind:'calibration',status:'held',priority:'blocker',title:imageReview?.printedScaleInUse?'Verify the working scale before final approval':'Check the drawing’s scale restriction',found:drawingReview.scaleIssue,reason:imageReview?.scaleBar?'The printed scale can support provisional measurements. Final approval needs an independently verified dimension.':'Final approval needs an independently verified dimension.',how:['Check the original drawing notes and obtain an independent dimension.','Keep the displayed areas for comparison and use the verified dimensions in Job Space.'],actions:[...(imageRoute?currentPageScan(s):pdf&&(pdf.document.roofProposal?.faces.length||(a?selectedAgentIds(s,a):pdf.selection?.ids)?.length))?[action('calibrate',imageReview?.scaleBar?'Review scale options':'Enter an independent dimension')]:[],action('inspect_plan','Review scale evidence'),action('inspect_source','Open original drawing')]},drawingReview.scaleIssue);
 if(outlineOnly)add('geometry:unavailable',{kind:'geometry',status:'held',priority:'blocker',title:'Find the individual roof faces',found:'The PDF provides the outer roof outline. The individual roof faces still need to be found.',reason:'Face boundaries are needed to check pitches and calculate sloped areas.',how:['Open the roof outline and use the roof-face scan if available, or trace the faces in Digital Takeoff.','Then confirm a known dimension and check the pitches on the measured faces.'],actions:[action('inspect_plan','Open roof-face options'),action('inspect_source','Open original drawing')]});
 else if(retryPdf)add('geometry:unavailable',{kind:'geometry',status:'held',priority:'blocker',title:'Recover roof measurements',found:'The saved PDF has no usable roof geometry yet.',reason:'A drawing scale can only be applied after the roof has been identified.',how:['Retry saved PDF measurements using the native tools.','Check the selected roof view and confirm its scale against a known dimension.'],actions:[action('inspect_source','Inspect source'),...((s.dossier?.pageCount??a?.triage?.pageCount??0)>1?[action('choose_page','Choose roof-plan page')]:[])]});
 else if(primary&&!roof&&!scanFaces&&!tasks.some(t=>t.id==='geometry:group'))add('geometry:unavailable',{kind:'geometry',status:'held',priority:'blocker',title:'Inspect the measurement result',found:roofError??'A measurable roof has not been prepared from the selected source.',reason:'The source may need a different page, drawing group or extraction path.',how:['Open the retained source and inspect the current extraction result.','Choose the correct plan view or edit the supported geometry.','Keep any unavailable quantities visible for review.'],actions:[action('inspect_source','Inspect source'),...(primary.kind==='pdf'?[action('choose_page','Choose roof-plan page')]:[]),action('edit_geometry','Review or edit geometry')]});
 const surfaceItems=new Set(['covering','underlay','labour']);
 const imagePitchProgress=imageReview?.pitchProgress;
 const missingPitch=(!!imagePitchProgress?.pending.length||!!roof?.faces.some(f=>f.pitch===null))&&
  [...requested].some(id=>surfaceItems.has(id));
 if(drawingReview?.pitchIssue)add('geometry:pitch',{kind:'geometry',status:'held',priority:'blocker',title:'Resolve the conflicting roof pitches',found:drawingReview.pitchIssue+(imagePitchProgress?' '+(imagePitchProgress.total-imagePitchProgress.pending.length)+' of '+imagePitchProgress.total+' face pitches saved.':''),reason:'Different pitches produce different sloping areas. The proposed footprint only describes a plan area.',how:['Check the roof plan and the supporting elevation or section.','Confirm the pitch of each retained and new face before pricing in Job Space.'],actions:[...(imageRoute?currentPageScan(s):pdf?.document.roofProposal)?[action('edit_geometry','Confirm roof pitches')]:[],action('inspect_plan','Review the pitch evidence'),action('inspect_source','Open original drawing')]},drawingReview.pitchEvidence);
 else if(missingPitch&&(roof||imagePitchProgress)){
  const scan=imageRoute?currentPageScan(s):undefined;
  const readings=scan?currentRoofPitchReadings(s):[];
  const suggestions=scan?suggestedRoofPitches(readings,scan.geometry.faces.length):[];
  const missing=imagePitchProgress
   ? imagePitchProgress.pending.map(label=>({label,suggestion:/[ab]$/.test(label)?undefined:suggestions[Number.parseInt(label.slice(1),10)-1]}))
   : roof!.faces.flatMap((face,index)=>face.pitch===null?[{label:'F'+(index+1),suggestion:suggestions[index]}]:[]);
  const unassignedViews=[...new Set(readings.filter(reading=>!reading.faceMatches?.length).map(reading=>reading.view))].slice(0,3);
  const pending=missing.map(({label,suggestion})=>suggestion?.degrees===undefined?label:label+' ≈'+suggestion.degrees+'°');
  const unlinked=unassignedViews.length?' Unassigned pitch evidence: '+unassignedViews.join(', ')+'.':'';
  add('geometry:pitch',{kind:'geometry',status:'held',priority:'blocker',title:missing.length===1?'Check pitch for '+missing[0].label:'Review roof pitches',
   found:pending.join(', ')+' need pitch confirmation.'+unlinked,reason:'Covering, underlay and other slope-dependent quantities need confirmed pitches. You can check pitches before confirming scale.',
   how:['Open the affected faces and compare the elevation or section evidence.','Confirm supported pitches together.'],
   evidence:roof?nativeEvidence(roof.inputFingerprint,roof.locator):[],actions:[action('edit_geometry','Review roof pitches'),action('inspect_plan','Inspect plan')],},[missing,readings]);
 }
 const heldByRequirement=new Map<string,string[]>();
 for(const held of prepared?.held??[]){
  if(held.requirement==='business-guidance'){
   if(!memory?.conflicts.length)add(`memory:native:${fingerprint(held.reason).slice(0,20)}`,{kind:'memory',status:'needs-review',priority:'review',title:'Review the saved business guidance',found:held.reason,reason:'Native preparation retained an unresolved business instruction.',how:['Open the current approved guidance.','Resolve the affected preference before relying on the related product choice.'],actions:[action('review_memory','Review saved guidance')]},held);
   continue;
  }
  heldByRequirement.set(held.requirement,[...(heldByRequirement.get(held.requirement)??[]),held.reason]);
 }
 for(const row of rows){
  if(!requested.has(row.id))continue;
  if(row.applicability==='excluded'){
   heldByRequirement.delete(row.id);
   add(`scope:excluded:${row.id}`,{kind:'scope',status:'resolved',priority:'review',title:row.label,found:`${row.label} is left out of this quote.`,reason:row.decision!.reason,how:['Restore this item if it belongs in the quote. Its measurements and pricing will be checked again.'],requirement:row.id,resolutionSummary:'Excluded from this quote by the owner; no quantity or price is assumed.',evidence:nativeEvidence(roof!.inputFingerprint,roof!.locator),actions:[action('restore_scope','Restore to review',row.id),action('edit_scope','Review job scope',row.id)]},row.decision);
   continue;
  }
  const known=row.quantity?.value!==null&&row.quantity?.value!==undefined&&row.quantity.value>0;
  if(!known){
   // One missing-pitch action resolves the shared surface-basis problem. Do
   // not turn it into separate, repetitive covering/underlay/labour cards.
   if(missingPitch&&surfaceItems.has(row.id)){heldByRequirement.delete(row.id);continue;}
   const observed=row.observedQuantity,insulation=row.id==='insulation';
   const edgeKinds=requirementEdgeKinds(row.id);
   const absentOnCompleteRoof=!!edgeKinds&&!!roof&&roof.faces.length>0
    &&!edgeKinds.some(kind=>roof.edgeGroupHeld?.includes(kind))&&!roof.edges.some(e=>edgeKinds.includes(e.kind));
   if(absentOnCompleteRoof){
    add(`quantity:${row.id}`,{kind:'geometry',status:'needs-review',priority:'review',title:`No ${row.label.toLowerCase()} found on this roof`,found:`None found on the extracted roof geometry (0 m).`,reason:'The complete roof outline did not contain any edges of this type. Ignore if not applicable to this roof, or add manually in Job Space if needed.',how:[`Confirm whether ${row.label.toLowerCase()} exists on another drawing or roof section.`,'Leave out if not present on this roof; no zero-rate line is added.'],requirement:row.id,...(row.applicability==='applicable'||addedScope.has(row.id)?{explicitScope:true as const}:{}),evidence:nativeEvidence(roof!.inputFingerprint,roof!.locator),actions:[action('inspect_plan','Inspect on plan',row.id),action('ignore_scope','Ignore for this quote',row.id)]},row);
    heldByRequirement.delete(row.id);
    continue;
   }
   add(`quantity:${row.id}`,{kind:'geometry',status:'held',priority:'blocker',title:insulation?'Check insulation coverage and layers':`Check ${row.label.toLowerCase()} measurements`,found:observed?.basis==='projected-length'&&observed.value!==null
    ?`${observed.value.toFixed(2)} m projected on plan is available. A verified physical length is unavailable, so no priced quantity is assumed.`
    :observed?.value!==null&&observed?.value!==undefined?`${observed.value.toFixed(2)} ${observed.unit==='m2'?'m²':observed.unit} is recorded as ${observed.basis.replace(/-/g,' ')}. The complete physical quantity is held.`:row.reason,reason:insulation?'A roof area and product match cannot establish ceiling or roof-plane insulation coverage.':'A missing or partial measurement is not a zero quantity and cannot supply the full priced item.',how:insulation?['Inspect the source for insulated zones, excluded areas, product systems and layer counts.','Keep insulation unpriced in Intelligence until a separate coverage basis is supported; use the existing native takeoff for an independently measured insulation item.','If this item is not needed in this quote, choose Ignore for this quote. You can restore it later.']:[`Locate ${row.label.toLowerCase()} on the plan and inspect its source evidence.`,'Edit supported geometry or provide the missing measurement in the native review.','If this item is not needed in this quote, choose Ignore for this quote. You can restore it later.'],requirement:row.id,...(row.applicability==='applicable'||addedScope.has(row.id)?{explicitScope:true as const}:{}),evidence:nativeEvidence(roof!.inputFingerprint,roof!.locator),actions:[action('inspect_plan','Inspect on plan',row.id),...(!insulation?[action('edit_geometry','Edit measurements',row.id)]:[]),action('edit_scope','Review inclusion or exclusion',row.id),action('ignore_scope','Ignore for this quote',row.id)]},row);
   heldByRequirement.delete(row.id);
  }
 }
 for(const [key,messages] of heldByRequirement){
  const req=requirement(key),memoryHold=messages.some(m=>/saved.*preference|business.*preference|company.*mapping/i.test(m));
  add(`component:${key}`,{kind:'component',status:'held',priority:'blocker',title:req?`Finish ${label(req).toLowerCase()} pricing`:'Check the native calculation',found:[...new Set(messages)].join(' '),reason:'The native library must supply a compatible current product, its pricing method and rates.',how:[...(memoryHold?['Review the saved business preference; remove or replace an outdated product choice.']:[]),'Choose a compatible current company product or correct its native settings.','Recalculate the estimate and review the result.'],...(req?{requirement:req}:{}),actions:[...(memoryHold?[action('review_memory','Review saved preference',req)]:[]),action('choose_component','Choose or edit product',req),action('reprice','Recalculate estimate',req)]},{messages,options:prepared?.componentOptions.filter(o=>o.requirement===key)??[],memoryRevision:memory?.revision??null});
 }
 for(const conflict of memory?.conflicts??[])add(`memory:${fingerprint(conflict.subject).slice(0,20)}`,{kind:'memory',status:'needs-review',priority:'review',title:'Resolve conflicting business guidance',found:conflict.reason,reason:`More than one approved value applies to “${conflict.subject}” in the same account scope.`,how:['Open saved business preferences.','Remove the outdated instruction, keeping the intended current version.','Refresh the estimate if the choice affects products or pricing.'],evidence:conflict.records.map(r=>({kind:'business-rule',reference:`${r.id}:${r.version}`,label:`${conflict.scope} guidance`})),actions:[action('review_memory','Review saved guidance')]},conflict);
 if(memory){
  const checks=applicableBusinessChecklist(memory,{profileFamily:coveringProfileEvidence(s),requestedRequirements:requested,observedRequirements:observed});
  for(const check of checks){
   const p=check.preference,req=p.requirement??undefined,line=req?estimate?.lines.find(l=>l.requirement===req):undefined,scopeRow=req?rows.find(r=>r.id===req):undefined;
   const covered=!!line&&check.applicability==='matches'&&['usual-item','missed-scope'].includes(p.category),conditional=check.applicability==='check-profile';
   add(`business:${check.ruleId}`,{kind:'business',status:covered?'resolved':'needs-review',priority:'review',title:p.title,found:covered?`${label(req!)} is already present in the current candidate estimate as ${line!.name}.`:conditional?`Your business check applies to ${p.profileFamily} roofs. This drawing's profile has not been established.`:req&&scopeRow?.applicability==='excluded'?`${label(req)} is excluded in this job's current scope. Check the saved practice against that exclusion.`:req?`${label(req)} is ${requested.has(req)?'requested for this job':'not in the requested scope'}${line?', with a candidate product prepared':', without a priced candidate item'}.`:'This approved business practice applies to the current job review.',reason:p.guidance,how:[...(conditional?['Check whether this roof uses the specified profile before applying the instruction.']:[]),...(req?['Inspect the source and the scope for this item.','Use scope or product review to add, edit or exclude the actual work with a reason.']:['Compare this instruction with the current drawing and job conditions.']),'Mark this check complete only after carrying out the instruction, or record why it does not apply to this job.'],...(req?{requirement:req}:{}),evidence:[{kind:'business-rule',reference:`${check.ruleId}:${check.ruleVersion}`,label:`Approved ${check.scope} ${p.category.replace(/-/g,' ')}`}],...(covered?{resolutionSummary:'Present in the candidate estimate; final estimate review is still required.'}:{}),actions:[...(req?[action('edit_scope','Review job scope',req),action('choose_component','Review product',req)]:[action('inspect_plan','Inspect plan')]),action('review_memory','View saved instruction'),...(!covered?[action('acknowledge_check','I checked this'),action('not_applicable','Does not apply to this job')]:[])]},{check,scopeRow,line:line??null});
  }
 }
 for(const issue of a?.issues??[]){
  if(issue.code==='memory-conflict'&&memory?.conflicts.length)continue;
  const key=`issue:${issue.code}:${issue.requirement??fingerprint(issue.message).slice(0,12)}`,req=requirement(issue.requirement),isMemory=issue.code.startsWith('memory-'),region=issue.code==='selected-region';
  add(key,{kind:isMemory?'memory':region?'scope':'geometry',status:'needs-review',priority:'review',title:isMemory?'Review the remaining business guidance':region?'Check the other roof groups':'Review the native finding',found:issue.message,reason:isMemory?'The reasoning response did not resolve this approved guidance.':region?'Only the selected roof group contributes measured quantities.':'The engine retained a finding that needs source review.',how:isMemory?['Open the current approved business guidance.','Resolve the relevant instruction or conflicting preference.']:region?['Inspect the remaining groups.','Keep details and alternative views separate from additional roof scope.']:['Inspect the finding on the current source.','Use the matching native editor to correct the evidence or leave a clear review note.'],...(req?{requirement:req}:{}),actions:[action(isMemory?'review_memory':region?'choose_group':'inspect_plan',isMemory?'Review business guidance':region?'Inspect roof groups':'Inspect on plan',req),...(!isMemory?[action('edit_scope','Review job scope',req)]:[])]},issue);
 }
 if(estimate?.lines.length&&!missingPitch&&!drawingReview?.coverageIssue&&!drawingReview?.pitchIssue&&!drawingReview?.scaleIssue)add('estimate:review',{kind:'estimate',status:'needs-review',priority:'review',title:'Review the prepared estimate',found:`${estimate.lines.length} priced candidate ${estimate.lines.length===1?'item is':'items are'} prepared by the native engine.`,reason:'Check quantities, products, rates and remaining held scope before moving into the native draft.',how:['Review the plan and measured quantities together.','Check each product, its rates, quantity rules and inclusions.','Resolve held items or explicitly record exclusions, then use the native review and draft workflow.'],evidence:nativeEvidence(fingerprint(estimate),'Current native candidate estimate'),actions:[action('review_estimate','Review estimate'),action('reprice','Refresh native prices')]},{estimate:fingerprint(estimate),businessMemoryRevision:prepared?.businessMemoryRevision??null});
 unique(tasks,t=>t.id,'review task identities');tasks.sort((a,b)=>(a.status==='resolved'?2:a.priority==='blocker'?0:1)-(b.status==='resolved'?2:b.priority==='blocker'?0:1)||a.id.localeCompare(b.id));
 const counts={held:tasks.filter(t=>t.status==='held').length,needsReview:tasks.filter(t=>t.status==='needs-review').length,resolved:tasks.filter(t=>t.status==='resolved').length};
 const packet={version:1 as const,jobId,revision,actorId,sourceFingerprint,tasks,counts,commercialAuthorized:false as const};
 return {...packet,fingerprint:fingerprint({namespace:'qc.review-packet.v1',...packet})};
}

export function validateReviewTaskAction(packet:ReviewTaskPacket,raw:unknown){
 const r=record(raw,'review task action',['packetFingerprint','taskId','actionId','note']);
 ensure(r.packetFingerprint===packet.fingerprint,'review changed; reload the current action');
 const task=packet.tasks.find(t=>t.id===id(r.taskId,'review task')),selected=task?.actions.find(a=>a.id===id(r.actionId,'review remedy'));
 ensure(task&&selected,'current review task and remedy');
 const note=r.note===undefined?'':text(r.note,'review note',1000).trim();
 return {task,action:selected,note};
}
export function parseReviewTaskResolution(raw:unknown):ReviewTaskResolution{
 const r=record(raw,'review check resolution',['version','jobId','taskId','taskFingerprint','sourceFingerprint','decision','note','actor','at','commercialAuthorized']);
 ensure(r.version===1&&r.commercialAuthorized===false,'business check authority');
 const at=text(r.at,'check time',40);ensure(Number.isFinite(Date.parse(at)),'check time');
 return {version:1,jobId:id(r.jobId,'check job'),taskId:id(r.taskId,'check task'),taskFingerprint:hash(r.taskFingerprint,'check task fingerprint'),sourceFingerprint:hash(r.sourceFingerprint,'check source fingerprint'),decision:choice(r.decision,'check outcome',['checked','not-applicable','ignored']),note:text(r.note,'check note',1000).trim(),actor:id(r.actor,'check actor'),at,commercialAuthorized:false};
}
/** A reminder can be hidden for the current job without pretending its work
 * was done. Source or task changes restore it automatically. Technical holds
 * cannot be dismissed; omissions use the separate native scope decision below. */
export function recordReviewTaskResolution(packet:ReviewTaskPacket,raw:unknown,actor:string,at:string,prior:readonly ReviewTaskResolution[]=[]){
 ensure(packet.actorId===actor,'current review actor');const {task,action:chosen,note}=validateReviewTaskAction(packet,raw);
 const retained=prior.map(parseReviewTaskResolution).filter(r=>r.jobId===packet.jobId&&r.actor===actor&&r.taskId!==task.id);
 if(chosen.kind==='restore_check'){
  ensure(task.status==='resolved'&&!!task.resolution,'current recorded review check');
  return retained;
 }
 const ignored=chosen.kind==='ignore_check';
 ensure(task.status==='needs-review'&&task.priority==='review'&&(ignored&&task.kind!=='estimate'||task.kind==='business'&&(chosen.kind==='acknowledge_check'||chosen.kind==='not_applicable')),'business check or advisory resolution only');
 ensure(chosen.kind!=='not_applicable'||!!note,'explain why the business check does not apply');
 const receipt=parseReviewTaskResolution({version:1,jobId:packet.jobId,taskId:task.id,taskFingerprint:task.fingerprint,sourceFingerprint:packet.sourceFingerprint,decision:ignored?'ignored':chosen.kind==='not_applicable'?'not-applicable':'checked',note:note||(ignored?'Owner ignored this advisory for the current job.':'Owner checked this business instruction for the current job.'),actor,at,commercialAuthorized:false});
 return [...retained,receipt];
}

/** Quick omission handling is an explicit per-job scope decision, using the
 * same current source/geometry/CAS validation as the detailed scope editor.
 * It does not invent a missing measurement or approve the resulting quote. */
export function prepareReviewScopeAction(state:State,revision:number,packet:ReviewTaskPacket,raw:unknown,actor:string,at:string){
 ensure(packet.actorId===actor&&packet.revision===revision,'current scope review actor and revision');
 const {task,action:chosen}=validateReviewTaskAction(packet,raw);
 const ignore=chosen.kind==='ignore_scope',restore=chosen.kind==='restore_scope';
 ensure(task.requirement&&((ignore&&task.id===`quantity:${task.requirement}`&&((task.status==='held'&&task.priority==='blocker')||(task.status==='needs-review'&&task.priority==='review')))||(restore&&task.id===`scope:excluded:${task.requirement}`&&task.status==='resolved')),'current omission or excluded scope item');
 const roof=agentScopeCandidateRoof(state);ensure(roof&&task.sourceHash===roof.sourceHash,'current omission source');
 const row=requirementReview(roof,state.roofScopeHistory).find(r=>r.id===task.requirement);
 ensure(row&&(ignore&&row.applicability!=='excluded'&&(row.quantity?.value===null||row.quantity?.value===undefined||row.quantity.value<=0)||restore&&row.applicability==='excluded'),'current omitted quantity or scope exclusion');
 return prepareAgentScopeDecisions(state,revision,{sourceHash:roof.sourceHash,fingerprint:roof.inputFingerprint,requirements:[task.requirement],applicability:ignore?'excluded':'unknown',reason:ignore?'Owner chose Ignore for this quote. This item is excluded and unpriced; it can be restored for review.':'Owner restored this item for review. Its source measurements and current pricing must be checked again.',approved:true},actor,at);
}

/** Model presentation is advisory text over an exact complete native task set.
 * It cannot remove a hold, invent a tool, change a quantity or save an approval. */
export function applyReviewPresentation(packet:ReviewTaskPacket,raw:unknown):ReviewTaskPacket{
 const r=record(raw,'review explanation',['packetFingerprint','items']);ensure(r.packetFingerprint===packet.fingerprint,'review explanation changed');
 const items=list(r.items,'review explanations',(value)=>{const x=record(value,'review explanation item',['taskId','explanation','actionId']);return {taskId:id(x.taskId,'explanation task'),explanation:text(x.explanation,'explanation',700).trim(),actionId:id(x.actionId,'explanation remedy')};},500);
 unique(items,x=>x.taskId,'unique explained task');ensure(items.length===packet.tasks.length&&items.every(x=>packet.tasks.some(t=>t.id===x.taskId)),'complete native review task set');
 const tasks=items.map(item=>{const task=packet.tasks.find(t=>t.id===item.taskId)!;ensure(task.actions.some(a=>a.id===item.actionId),'permitted explained remedy');return {...task,guidance:{origin:'model' as const,explanation:item.explanation,suggestedActionId:item.actionId}};});
 // Stable action identity: explanations/order do not alter the native packet or
 // allow an AI narrative to supersede the exact request/CAS binding.
 return {...packet,tasks};
}
