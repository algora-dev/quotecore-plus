/** Explicit owner review binds an existing native candidate to the native cost
 * and import workflow. A receipt does not establish independent accuracy,
 * resolve held quantities, or authorize a commercial write. Server only.
 */
import type {State} from '../owner-pilot/core';
import {scans} from '../owner-pilot/core';
import {imageBinding,scopedJunctionDecisions} from '../owner-pilot/image-junction-decisions';
import type {CanonicalRoof,RoofSource} from './canonical-review';
import {currentAgent,candidateGroups} from '../owner-pilot/estimating-agent';
import {activeJobSource,currentSourceHash,currentSourceKind} from '../owner-pilot/job-sources';
import {calibrationReadyForHandoff,pdfSourceFrame} from '../owner-pilot/agent-calibration';
import {currentRoofFootprint,roofTransferIssue} from '../owner-pilot/image-scale-evidence';
import {agentCandidateRoof} from './agent-candidate';
import {digest} from '../policy/approval';
import {ensure,record,hash,id,integer,text,choice} from '../contracts/validation';

type ReviewAuthority={kind:'owner-reviewed-native-candidate';sourceHash:string;geometryFingerprint:string;actor:string;at:string;candidateAcknowledged:true;absoluteAccuracyVerified:false;quantityApproved:false;commercialAuthorized:false};
/** Version 1 is retained solely to restore R6.7 native-PDF receipts exactly. */
export type AgentRoofReviewV1=ReviewAuthority & {version:1;page:number};
export type AgentRoofReviewV2=ReviewAuthority & {version:2;source:RoofSource;sourceFileId:string|null;page:number|null};
export type AgentRoofReview=AgentRoofReviewV1|AgentRoofReviewV2;
const clean=(value:unknown)=>JSON.parse(JSON.stringify(value));
export const agentReviewSource=(receipt:AgentRoofReview):RoofSource=>receipt.version===1?'pdf':receipt.source;

/** Keep the original namespace and object shape: old cost receipts and their
 * source fingerprints must still replay through the exact R6.7 PDF binding. */
function legacyPdfFingerprint(s:State):string{
 const p=s.pdfEvidence,a=currentAgent(s);
 ensure(currentSourceKind(s)==='pdf'&&a?.extraction!=='image','legacy review requires its native PDF source');
 ensure(p&&s.source&&a&&a.sourceHash===s.source.hash&&p.document.sourceHash===s.source.hash&&p.document.page===(s.pdfNativePage??s.plan?.page)&&a.page===p.document.page,'current agent measurement source');
 ensure(s.dossier&&s.dossier.sourceHash===s.source.hash,'current drawing evidence');
 return digest(clean({namespace:'qc.agent-reviewed-roof.v1',sourceHash:s.source.hash,page:p.document.page,frame:pdfSourceFrame(p.document),document:p.document,dossier:s.dossier,calibration:p.agentCalibration??null,group:a.group,correction:p.proposalCorrection??null,scope:s.scope,policy:s.policy,waste:s.waste}));
}

/** Used for preparation as well as final review. Provisional scale is allowed
 * here so the native engine can complete conditional work. Final eligibility
 * is checked separately and cannot be granted by this digest. */
function currentCandidate(s:State){
 const a=currentAgent(s),sourceHash=currentSourceHash(s),kind=currentSourceKind(s),file=activeJobSource(s);
 ensure(a&&sourceHash&&a.sourceHash===sourceHash,'current agent measurement source');
 if(file)ensure(file.status==='ready'&&!file.excluded&&file.kind===kind,'current retained measurement source');
 let source:RoofSource,page:number|null,inputs:unknown;
 if(kind==='dxf'||kind==='ifc'){
  const m=s.structured;ensure(m?.document&&m.source.hash===sourceHash&&m.document.sourceHash===sourceHash&&m.document.format===m.source.format&&a.page===null,'current CAD candidate source and native units');
  ensure(kind!=='ifc'||process.env.QC_INTELLIGENCE_IFC_QUALIFIED==='true','IFC kernel is not qualified in this environment');
  source='model';page=null;inputs={source:m.source,document:m.document,layer:m.selectedLayer??null,reconstruction:m.reconstruction??null};
 }else if(kind==='image'||a.extraction==='image'){
  ensure(s.source&&s.plan&&s.source.hash===sourceHash&&a.page===s.plan.page,'current retained image page');
  const scan=scans(s).find(x=>x.sourceHash===sourceHash&&x.imageHash===s.plan!.hash);ensure(scan,'current image candidate');
  source='scan';page=s.plan.page;
  // Whole plan includes its native-PDF render frame when one is present.
  // A changed crop/rotation/page-to-image map therefore invalidates review.
  const footprint=currentRoofFootprint(s,page);
  const decisions=scopedJunctionDecisions(imageBinding(s.source,s.plan,scan),s.imageJunctionDecisions);
  inputs={source:s.source,plan:s.plan,scan,calibration:s.calibration,scanCalibration:s.scanCalibration??null,dossier:s.dossier??null,...(footprint?{footprint}:{}),...(s.imagePitchCorrection?{imagePitchCorrection:s.imagePitchCorrection}:{}),...(decisions.length?{imageJunctionDecisions:decisions}:{})};
 }else{
  const p=s.pdfEvidence;ensure(kind==='pdf'&&p&&s.source&&p.document.sourceHash===sourceHash&&p.document.page===(s.pdfNativePage??s.plan?.page)&&a.page===p.document.page,'current agent measurement source');
  ensure(s.dossier&&s.dossier.sourceHash===sourceHash,'current drawing evidence');
  const ids=p.document.roofProposal?undefined:a.group===null?undefined:candidateGroups(p.document)[a.group]?.ids;
  ensure(!!p.document.roofProposal||!!ids?.length,'selected candidate geometry');
  source='pdf';page=p.document.page;
  inputs={source:s.source,frame:pdfSourceFrame(p.document),document:p.document,dossier:s.dossier,calibration:p.agentCalibration??null,group:a.group,correction:p.proposalCorrection??null};
 }
 const roof=agentCandidateRoof(s);ensure(roof&&roof.source===source&&roof.sourceHash===sourceHash,'current native candidate projection');
 const sourceFileId=file?.id??null;
 const geometryFingerprint=digest(clean({namespace:'qc.agent-reviewed-roof.v2',source,kind,sourceFileId,sourceHash,page,inputs,projection:roof,scope:s.scope,policy:s.policy,waste:s.waste}));
 return {a,roof,source,sourceHash,page,sourceFileId,geometryFingerprint};
}
export function agentGeometryFingerprint(s:State):string{return currentCandidate(s).geometryFingerprint;}

function eligibleCandidate(s:State){
 const snapshot=currentCandidate(s),{a,roof,source}=snapshot;
 ensure(!a.running,'idle current agent candidate');
 if(s.jobSources)ensure(s.jobSources.activeId!==null&&s.jobSources.activeId===s.jobSources.primaryId,'review the selected primary measurement source');
 if(source==='pdf'){
  const p=s.pdfEvidence!,ids=p.document.roofProposal?undefined:a.group===null?undefined:candidateGroups(p.document)[a.group]?.ids;
  const issue=roofTransferIssue(s,source,ids);
  if(issue)throw Error(issue);
  ensure(calibrationReadyForHandoff(p.document,p.agentCalibration,ids)&&['corroborated','derived','owner-scale','owner-points'].includes(p.agentCalibration!.method),'confirmed current calibration required before review');
 }else if(source==='scan'){
  const issue=roofTransferIssue(s,source);
  if(issue)throw Error(issue);
  const bound=s.scanCalibration;
  ensure(bound&&s.plan&&s.calibration&&bound.sourceHash===snapshot.sourceHash&&bound.imageHash===s.plan.hash&&bound.page===s.plan.page&&Number.isSafeInteger(bound.version)&&bound.version>=1&&['verified','owner-confirmed'].includes(bound.status),'confirmed current image calibration required before review');
 }
 ensure(roof.calibrationStatus!=='provisional'&&roof.calibrationStatus!=='missing','confirmed current calibration required before review');
 ensure(roof.faces.length>0&&roof.quantities.some(q=>q.value!==null&&Number.isFinite(q.value)&&q.value>0),'native measurable candidate quantity');
 ensure(roof.absoluteAccuracyVerified===false&&roof.quantityApproved===false&&roof.commercialAuthorized===false,'conditional candidate authority');
 return snapshot;
}

/** Call only while preparing or explicitly confirming the final owner review. */
export function prepareAgentRoofReview(s:State,actor:string,at:string):AgentRoofReviewV2{
 ensure(currentAgent(s)?.stage==='review','finish candidate preparation before final review');
 const c=eligibleCandidate(s),time=text(at,'owner review time',40);ensure(Number.isFinite(Date.parse(time)),'owner review time');
 return {version:2,kind:'owner-reviewed-native-candidate',source:c.source,sourceFileId:c.sourceFileId,sourceHash:c.sourceHash,page:c.page,geometryFingerprint:c.geometryFingerprint,actor:id(actor,'owner reviewer'),at:time,candidateAcknowledged:true,absoluteAccuracyVerified:false,quantityApproved:false,commercialAuthorized:false};
}

export function parseAgentRoofReview(raw:unknown):AgentRoofReview{
 const r=record(raw,'agent roof review',['version','kind','source','sourceFileId','sourceHash','page','geometryFingerprint','actor','at','candidateAcknowledged','absoluteAccuracyVerified','quantityApproved','commercialAuthorized']);
 ensure((r.version===1||r.version===2)&&r.kind==='owner-reviewed-native-candidate'&&r.candidateAcknowledged===true&&r.absoluteAccuracyVerified===false&&r.quantityApproved===false&&r.commercialAuthorized===false,'candidate review authority');
 const at=text(r.at,'candidate review time',40);ensure(Number.isFinite(Date.parse(at)),'candidate review time');
 const shared:ReviewAuthority={kind:'owner-reviewed-native-candidate',sourceHash:hash(r.sourceHash,'review source hash'),geometryFingerprint:hash(r.geometryFingerprint,'review geometry fingerprint'),actor:id(r.actor,'candidate reviewer'),at,candidateAcknowledged:true,absoluteAccuracyVerified:false,quantityApproved:false,commercialAuthorized:false};
 if(r.version===1){ensure(r.source===undefined&&r.sourceFileId===undefined,'legacy native PDF receipt fields');return {...shared,version:1,page:integer(r.page,'review page',1,10000)};}
 const source=choice(r.source,'review source',['pdf','model','scan']),page=source==='model'?(ensure(r.page===null,'CAD review has no PDF page'),null):integer(r.page,'review page',1,10000);
 return {...shared,version:2,source,sourceFileId:r.sourceFileId===null?null:id(r.sourceFileId,'review source file'),page};
}

/** Restore exactly the current source. A stale/tampered receipt is a failure;
 * it can never fall back to another file or another measurement method. */
export function restoredAgentRoof(s:State,expectedActor?:string):CanonicalRoof|null{
 if(s.agentRoofReview===undefined)return null;
 const receipt=parseAgentRoofReview(s.agentRoofReview);
 ensure(expectedActor===undefined||receipt.actor===expectedActor,'candidate review actor');
 const current=eligibleCandidate(s),source=agentReviewSource(receipt);
 const geometryFingerprint=receipt.version===1?legacyPdfFingerprint(s):current.geometryFingerprint;
 ensure(source===current.source&&receipt.sourceHash===current.sourceHash&&receipt.page===current.page&&receipt.geometryFingerprint===geometryFingerprint&&(receipt.version===1||receipt.sourceFileId===current.sourceFileId),'candidate review changed; review current measurements again');
 return {...current.roof,inputFingerprint:receipt.geometryFingerprint,frame:`${current.roof.frame}; owner-acknowledged conditional candidate`,findings:[...current.roof.findings,'Owner reviewed this exact candidate for conditional estimating. Independent accuracy, held quantities and commercial approval remain unresolved.'],absoluteAccuracyVerified:false,quantityApproved:false,commercialAuthorized:false};
}
