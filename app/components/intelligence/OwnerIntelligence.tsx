'use client';
import dynamic from 'next/dynamic';
import {beginReviewTiming} from './review-timing';
const EstimatingAgent=dynamic(()=>import('./EstimatingAgent').then(m=>m.EstimatingAgent));
import {JobWorkbench} from './JobWorkbench';
import {nativeDraftCommand} from '@/app/lib/intelligence/owner-pilot/native-draft-command';
import {renderJobPdfPage,buildJobPdfContactSheet} from './job-pdf-render';
import {activeJobSource,JOB_SOURCE_LIMIT,type JobSourceKind} from '@/app/lib/intelligence/owner-pilot/job-sources';
import type {ReviewTaskPacket,ReviewTaskActionRequest} from '@/app/lib/intelligence/owner-pilot/review-tasks';
import {AgentNativeDraft} from './AgentNativeDraft';
import {IntelligenceDashboard} from './IntelligenceDashboard';
import {IntelligenceLoadingOverlay} from './IntelligenceLoadingOverlay';
import {BusinessPreferences,type BusinessPreferencesView} from './BusinessPreferences';
import {DrainageRulePanel,type DrainagePreferencesView} from './DrainageRuleEditor';
import {currentAgent} from '@/app/lib/intelligence/owner-pilot/estimating-agent';
import {PAGE_IMAGE_LIMIT,currentPageAttempt} from '@/app/lib/intelligence/owner-pilot/page-image-binding';
import {pendingPitchPages,pitchSupportPages,retainedPitchPlans} from '@/app/lib/intelligence/owner-pilot/pitch-support-pages';
import {revisionFor,retryableRevision} from './owner-job-revision';
import {clientSupportError} from './client-support';
import type {OwnerJobSummary} from '@/app/lib/intelligence/owner-pilot/client-result';
import type {NativeWorkspaceResult,LinkedWorkspaceSummary,DrawingRetentionStatus} from '@/app/lib/intelligence/owner-pilot/native-workspace';
import {useEffect,useRef,useState} from 'react';
import {QcButton} from '../ui/v2/QcButton';
import {FileUploader} from '../FileUploader';
import {defaultRoofScope,roofScopeGroups,scopeText,intakeName,type RoofScopeGroup} from '@/app/lib/intelligence/roofing/intake-scope';
import {RoofPreparation} from './RoofPreparation';
import {QcHostedDialogScope} from '../ui/v2/QcHostedDialog';
import {usePdfPagePicker} from '../PdfPagePicker';
import {createClient} from '@/app/lib/supabase/client';
import type {State,Point,Scan,report} from '@/app/lib/intelligence/owner-pilot/core';
import {scans as currentScans} from '@/app/lib/intelligence/owner-pilot/core';
import type {trialOffcuts} from '@/app/lib/intelligence/owner-pilot/offcuts';
import type {MemoryRecord} from '@/app/lib/intelligence/contracts/memory';
import './owner-intelligence.css';
const StructuredGeometry=dynamic(()=>import('./StructuredGeometry').then(m=>m.StructuredGeometry));
import {DocumentEvidence,RevisionComparison} from './RoofEvidence';
import type {trialPdfOffcuts} from '@/app/lib/intelligence/structured-geometry/offcuts';
import type {compareRevisions} from '@/app/lib/intelligence/structured-geometry/roof-recognition';
import type {BipResult} from './BusinessIntelligenceProfile';
const BusinessIntelligenceProfile=dynamic(()=>import('./BusinessIntelligenceProfile').then(m=>m.BusinessIntelligenceProfile));
import {CompanyRoofDefaults} from './CompanyRoofDefaults';
import type {defaultsStatus,previewDefaults} from '@/app/lib/intelligence/owner-pilot/company-defaults';
const PlanMeasurementReview=dynamic(()=>import('./PlanMeasurementReview').then(m=>m.PlanMeasurementReview));
import {ImageScanMeasurementReview} from './ImageScanMeasurementReview';
import {scanIntakeImage} from './scan-intake-image';
const DrawingSetPage=dynamic(()=>import('./DossierRoof3D').then(m=>m.DrawingSetPage));
const DossierRoof3D=dynamic(()=>import('./DossierRoof3D').then(m=>m.DossierRoof3D));
import {DataExport} from './DataExport';
const RoofRequirementsReview=dynamic(()=>import('./RoofRequirementsReview').then(m=>m.RoofRequirementsReview));
import type {methodStatus,proposeMethod} from '@/app/lib/intelligence/roofing/company-methods';
import type {HandoffOptions,HandoffResult} from './RoofCostReview';
import type {CostPreview,costOptions,prepareCandidateCosts,prepareProposalCosts} from '@/app/lib/intelligence/roofing/native-cost-review';
import type {CanonicalRoof} from '@/app/lib/intelligence/roofing/canonical-review';
import type {RequirementRow} from '@/app/lib/intelligence/roofing/requirements';
const PdfGeometryEvidence=dynamic(()=>import('./PdfGeometryEvidence').then(m=>m.PdfGeometryEvidence));
const RoofSkeletonReview=dynamic(()=>import('./RoofSkeletonReview').then(m=>m.RoofSkeletonReview));
import {renderNativePlanPreview} from './native-plan-preview';
type Row={id:string;revision:number;state:State;updated_at:string;summary?:OwnerJobSummary};type Report=ReturnType<typeof report>;type Rule={record:MemoryRecord;revokedAt:string|null};
type Result=BipResult&{takeoffImport?:'imported'|'already-imported'|'existing-takeoff'|'review-required'|'no-marks';deletedJobId?:string;quoteId?:string;alreadyVerified?:boolean;drawingRetention?:DrawingRetentionStatus;linkedWorkspace?:LinkedWorkspaceSummary|null;linkedWorkspaces?:Record<string,LinkedWorkspaceSummary>;nativeWorkspace?:NativeWorkspaceResult;jobReview?:ReviewTaskPacket;reviewReprice?:boolean;candidate?:CanonicalRoof|null;reviewAction?:{kind:string;sourceId?:string};renderRequest?:{sourceHash:string;page:number|null;needsPage:boolean};upload?:{bucket:string;path:string;token:string;receipt?:string};registered?:boolean;fileId?:string;agentReviewPreview?:CostPreview;businessPreferences?:BusinessPreferencesView;drainagePreferences?:DrainagePreferencesView;agentLive?:boolean;agentModel?:string;agentEnabled?:boolean;workerStatus?:string;handoffOptions?:HandoffOptions;handoff?:HandoffResult;handoffEnabled?:boolean;costReviewEnabled?:boolean;methodStatus?:ReturnType<typeof methodStatus>;methodProposal?:ReturnType<typeof proposeMethod>;options?:ReturnType<typeof costOptions>;preview?:CostPreview;prepared?:ReturnType<typeof prepareCandidateCosts>;proposalPrepared?:ReturnType<typeof prepareProposalCosts>;vocabularyAvailable?:boolean;proposalCostEnabled?:boolean;defaults?:ReturnType<typeof defaultsStatus>;defaultsProposal?:ReturnType<typeof previewDefaults>;roof?:CanonicalRoof;requirements?:RequirementRow[];requirementsVersion?:number;reviewRevision?:number;pdfOffcuts?:ReturnType<typeof trialPdfOffcuts>;revisionComparison?:ReturnType<typeof compareRevisions>;geometryEnabled?:boolean;scanRoutingEnabled?:boolean;ifcEnabled?:boolean;job?:Row;jobs?:Row[];rules?:Rule[];live?:boolean;model?:string|null;report?:Report;url?:string;bucket?:string;path?:string;token?:string;error?:string;offcuts?:ReturnType<typeof trialOffcuts>;budget?:{used:number;cap:number|null};matches?:{label:string;items:{name:string;library:string;type:string}[]}[]};
async function request(body:Record<string,unknown>):Promise<Result>{const response=await fetch('/api/intelligence-owner',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store'});const r=await response.json().catch(()=>null) as Result|null;const ref=response.headers.get('X-QC-Support-Ref');if(!response.ok||!r||r.error)throw Error((r?.error??'Request unavailable. Refresh and check saved progress.')+(ref?` (Support: ${ref})`:''));return r;}
const hash=async(f:File)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await f.arrayBuffer())),n=>n.toString(16).padStart(2,'0')).join('');
const completed=(s:State)=>currentScans(s);
const fmt=(n:number|null|undefined)=>n==null?'Not established':n.toLocaleString(undefined,{maximumFractionDigits:2});
const input='qc-owner-input';
// Reopen the compatible single-source agent checkpoint in the same review UI.
// Explicit legacy measurement reviews retain their existing workflow, matching
// the server's agent-command guard. Reading a job never migrates its state.
const legacyAgentWorkbench=(s:State)=>!!currentAgent(s)&&(!!s.source!==!!s.structured)&&!s.pdfEvidence?.selection&&!s.pdfEvidence?.planReview&&!s.pdfEvidence?.reconstruction&&(!s.roofCostReview||!!s.agentRoofReview);
export function OwnerIntelligence({workspaceSlug,startNew,startTeach=false,startJobId,exportEnabled=false,roof3dEnabled=false}:{workspaceSlug:string;startNew:boolean;startTeach?:boolean;startJobId?:string;exportEnabled?:boolean;roof3dEnabled?:boolean}){
 const [tab,setTab]=useState<'jobs'|'teach'|'improve'|'settings'>(startTeach?'teach':'jobs'),[jobs,setJobs]=useState<Row[]>([]),[row,setRowState]=useState<Row|null>(null),[newJob,setNewJob]=useState(startNew),[title,setTitle]=useState(''),[scope,setScope]=useState(''),[busy,setBusy]=useState(''),[error,setError]=useState(''),[live,setLive]=useState(false),[model,setModel]=useState<string|null>(null),[rules,setRules]=useState<Rule[]>([]),[subject,setSubject]=useState(''),[teaching,setTeaching]=useState(''),[ruleScope,setRuleScope]=useState<'company'|'user'>('company'),[consent,setConsent]=useState(false),[preview,setPreview]=useState(''),[result,setResult]=useState<Report>(null),[selection,setSelection]=useState(0),[calPoints,setCalPoints]=useState<Point[]>([]),[metres,setMetres]=useState(''),[tolerance,setTolerance]=useState('1'),[reason,setReason]=useState(''),[waste,setWaste]=useState('0'),[note,setNote]=useState(''),[matches,setMatches]=useState<Result['matches']>(),[budget,setBudget]=useState<Result['budget']>(),[offcuts,setOffcuts]=useState<Result['offcuts']>(),[directions,setDirections]=useState<Record<number,{pitch:string;angle:string}>>({}),[cover,setCover]=useState(''),[maxLength,setMaxLength]=useState(''),[increment,setIncrement]=useState('1'),[sideLap,setSideLap]=useState('0'),[endAllowance,setEndAllowance]=useState('0'),[cutGap,setCutGap]=useState('5'),[endForEnd,setEndForEnd]=useState(false),[offcutConfirm,setOffcutConfirm]=useState(false);
 const [draftFiles,setDraftFiles]=useState<File[]>([]),[intakeConsent,setIntakeConsent]=useState(true),[autoApplyVerifiedScale,setAutoApplyVerifiedScale]=useState(true),[scopeGroups,setScopeGroups]=useState<RoofScopeGroup[]>(defaultRoofScope),[advancedIntake,setAdvancedIntake]=useState(false);
 const [jobReview,setJobReview]=useState<ReviewTaskPacket|null>(null),[candidate,setCandidate]=useState<CanonicalRoof|null>(null),[focusAction,setFocusAction]=useState('');
 const [linkedWorkspace,setLinkedWorkspace]=useState<LinkedWorkspaceSummary|null>(null),[linkedWorkspaces,setLinkedWorkspaces]=useState<Record<string,LinkedWorkspaceSummary>>({});
 const [nativeDestination,setNativeDestination]=useState<{href:string;label:string;jobId:string;revision:number}>();
 useEffect(()=>{setNativeDestination(undefined);},[row?.id]);
 const [modelInspection,setModelInspection]=useState<{job:string;revision:number;features:string[]}|null>(null);
 const latestRow=useRef<Row|null>(null);const setRow=(r:Row|null)=>{if(r&&latestRow.current?.id===r.id&&latestRow.current.revision>r.revision)return;latestRow.current=r;setRowState(r);};
 const [agentLive,setAgentLive]=useState(false),[agentReviewPreview,setAgentReviewPreview]=useState<CostPreview>(),[showAgentHandoff,setShowAgentHandoff]=useState(false),[nativeHandoffEnabled,setNativeHandoffEnabled]=useState(false);
 useEffect(()=>{setAgentReviewPreview(preview=>preview&&row&&preview.jobId===row.id&&preview.jobRevision===row.revision?preview:undefined);setShowAgentHandoff(false);},[row?.id,row?.revision]);
 useEffect(()=>{
  try{
   const settings=JSON.parse(localStorage.getItem('qc.intelligence.intake.'+workspaceSlug)??'null');
   setIntakeConsent(settings?.allowAi!==false);
   setAutoApplyVerifiedScale(settings?.autoApplyVerifiedScale!==false);
  }catch{setIntakeConsent(true);setAutoApplyVerifiedScale(true);}
 },[workspaceSlug]);
 const [agentEnabled,setAgentEnabled]=useState(false),[agentAdvanced,setAgentAdvanced]=useState(false),[workerStatus,setWorkerStatus]=useState<string>();const agentRef=useRef(false);
 const [geometryEnabled,setGeometryEnabled]=useState(false),[ifcEnabled,setIfcEnabled]=useState(false),[scanRoutingEnabled,setScanRoutingEnabled]=useState(false);
 const stopPreparation=useRef(false),saveAfterStep=useRef(false),advancingRef=useRef(false);const [advancing,setAdvancing]=useState(false);
 const lock=useRef(false),pageRef=useRef(0),createId=useRef(''),routingRef=useRef(false),timing=useRef<ReturnType<typeof beginReviewTiming>|null>(null),listRevision=useRef(0);const picker=usePdfPagePicker({suggestRoofPages:true,onSelectedPage:p=>{pageRef.current=p;}});
 const [pending,setPending]=useState<{kind:'pdf'|'png'|'image';name:string;size:number;hash:string;page:number;fileId?:string;sourceHash?:string;renderFrame?:NonNullable<State['plan']>['renderFrame']}|null>(null);
 const storageKey=(id:string)=>`qc-owner-upload:${id}`;
 function storePending(id:string,p:typeof pending){setPending(p);try{if(p)sessionStorage.setItem(storageKey(id),JSON.stringify(p));else sessionStorage.removeItem(storageKey(id));}catch{}}
 function run(label:string,fn:()=>Promise<void>){if(lock.current)return;lock.current=true;setBusy(label);setError('');void fn().catch(e=>setError(e instanceof Error?e.message:'Operation unavailable.')).finally(()=>{lock.current=false;setBusy('');});}
 async function list(background=false){const requestId=++listRevision.current;const r=await request({action:'list'});if(requestId!==listRevision.current)return;setJobs(r.jobs??[]);setLinkedWorkspaces(r.linkedWorkspaces??{});if(background)return;agentRef.current=!!r.agentEnabled;setAgentEnabled(agentRef.current);setLive(!!r.live);setAgentLive(!!r.agentLive);setNativeHandoffEnabled(!!r.handoffEnabled);setModel(r.model??null);setBudget(r.budget);routingRef.current=!!r.scanRoutingEnabled;setScanRoutingEnabled(routingRef.current);}
 async function load(id:string,init=false){if(init){setFocusAction('');timing.current=beginReviewTiming('open');}const r=await request({action:'get',id});if(!r.job)throw Error('Job unavailable');setRow(r.job);setLinkedWorkspace(r.linkedWorkspace??null);setJobReview(r.jobReview??null);setCandidate(r.candidate??null);agentRef.current=!!r.agentEnabled;setAgentEnabled(agentRef.current);setGeometryEnabled(!!r.geometryEnabled);routingRef.current=!!r.scanRoutingEnabled;setScanRoutingEnabled(routingRef.current);setIfcEnabled(!!r.ifcEnabled);setResult(r.report??null);setOffcuts(undefined);setLive(!!r.live);setAgentLive(!!r.agentLive);setNativeHandoffEnabled(!!r.handoffEnabled);setModel(r.model??null);setBudget(r.budget);if(init){setAgentAdvanced(false);setWorkerStatus(undefined);setTolerance(String(r.job.state.policy.limitPercent));setReason(r.job.state.policy.reason??'');setWaste(String(r.job.state.waste));setNote(r.job.state.reviewNote);setCalPoints(r.job.state.calibration?.points??[]);setMetres(r.job.state.calibration?String(r.job.state.calibration.metres):'');setSelection(0);setMatches(undefined);setOffcuts(undefined);setDirections({});setOffcutConfirm(false);setConsent(false);setPreview('');setNewJob(false);try{const p=JSON.parse(sessionStorage.getItem(storageKey(id))??'null');if(p&&['pdf','png','image'].includes(p.kind)&&!(p.kind==='png'?r.job.state.plan:r.job.state.source))setPending(p);else storePending(id,null);}catch{storePending(id,null);}}if(r.job.state.plan&&!r.job.state.jobSources&&(!r.agentEnabled||!legacyAgentWorkbench(r.job.state))){const p=await request({action:'open',id,kind:'png'});setPreview(p.url??'');}return r.job;}
 useEffect(()=>{run('Loading Intelligence…',async()=>{
  if(!startTeach&&!startNew&&startJobId){
   const opened=load(startJobId,true);
   // A delayed or failed dashboard read must never hold a directly requested job.
   void list(true).catch(()=>{/* The dashboard refreshes when the user returns. */});
   await opened;
   return;
  }
  await list();
  if(startTeach)setRules((await request({action:'rules'})).rules??[]);
 });},[]);
 useEffect(()=>{
  if(!busy&&row&&jobReview?.revision===row.revision&&jobReview.jobId===row.id){
   if(candidate||currentAgent(row.state)?.stage==='review')timing.current?.('first-result',row.state);
   if(jobReview.tasks.some(t=>t.status==='held'&&t.priority==='blocker'))timing.current?.('first-input',row.state);
  }
 },[row,jobReview,busy,candidate]);
 // A user opens the final pricing preview explicitly. Viewing or changing
 // review depth must never lock the saved draft behind an extra calculation.
 const retainsMeasurements=(action:string)=>['agent-reprice','agent-select-component','agent-material-settings','agent-material-clear'].includes(action);
 async function mutate(r:Row,action:string,more:Record<string,unknown>={}){
  let latest=revisionFor(r,latestRow.current,action);let out:Result;
  try{out=await request({...more,action,id:latest.id,revision:latest.revision});}catch(error){
   if(!(error instanceof Error)||!error.message.startsWith('Job changed.')){try{const saved=await request({action:'get',id:r.id});if(saved.job)setRow(saved.job);}catch{/* Preserve the original failure; never repeat the operation. */}throw error;}
   const refreshed=await request({action:'get',id:r.id});if(!refreshed.job)throw error;setRow(refreshed.job);
   if(!retryableRevision(action))throw Error('Job changed. Latest saved state loaded; review it before retrying.');
   latest=revisionFor(latest,refreshed.job,action);
   if(action==='pdf-paths'&&latest.state.pdfEvidence)throw Error('Current extraction is already saved; review it.');
   out=await request({...more,action,id:latest.id,revision:latest.revision});
  }
  if(!out.job||out.job.id!==latest.id||out.job.revision<latest.revision)throw Error('Job update not confirmed');setRow(out.job);setJobReview(null);if(!retainsMeasurements(action))setCandidate(null);return out.job;
 }
 async function upload(r:Row,kind:'pdf'|'png'|'image',f:File,page=0,allowRouting=scanRoutingEnabled){const max=kind==='pdf'?50*1048576:12*1048576;if(!f.size||f.size>max)throw Error('File too large or empty');if(kind==='pdf'&&!/\.pdf$/i.test(f.name))throw Error('Choose a PDF');const p={kind,name:f.name,size:f.size,hash:await hash(f),page};storePending(r.id,p);const u=await request({action:kind==='image'?'image-mint':'mint',id:r.id,revision:r.revision,kind,size:f.size});if(!u.bucket||!u.path||!u.token)throw Error('Upload unavailable');const {error}=await createClient().storage.from(u.bucket).uploadToSignedUrl(u.path,u.token,f,{contentType:kind==='pdf'?'application/pdf':'image/png'});if(error){throw await clientSupportError('client-upload','Upload not confirmed. Try registering the saved file, or select the same file again.');}await register(r,p,allowRouting);}
 async function register(r:Row,p:NonNullable<typeof pending>,allowRouting=scanRoutingEnabled){const registered=await mutate(r,p.kind==='image'?'image-register':'register',p);storePending(r.id,null);if(agentRef.current&&p.kind==='pdf'){setBusy('Inspecting original drawing — no AI request…');await inspectAgent(registered);return;}const prior=registered.state.scanRouting;const inspect=allowRouting&&!registered.state.pdfEvidence&&registered.state.source?.kind!=='image'&&(p.kind==='pdf'||p.kind==='png'&&(!prior||prior.status==='choose-page'||prior.page!==null&&prior.page!==p.page));if(inspect){setBusy('Inspecting original PDF vectors — no AI request…');try{await mutate(registered,'scan-route',p.kind==='png'?{page:p.page}:{});}finally{await load(r.id);}}else await load(r.id);}
 async function checkWorker(){const r=await request({action:'agent-status'});setWorkerStatus(r.workerStatus??'unavailable');setAgentLive(!!r.agentLive);}
 async function uploadJobFiles(start:Row,files:File[]){
  let current=start;
  for(const original of files){
   setBusy(`Retaining ${original.name}…`);
   const image=/\.(png|jpe?g)$/i.test(original.name),f=image?await scanIntakeImage(original):original;
   const kind:JobSourceKind=image?'image':/\.pdf$/i.test(f.name)?'pdf':/\.dxf$/i.test(f.name)?'dxf':/\.ifc$/i.test(f.name)?'ifc':'reference';
   const fileId=crypto.randomUUID(),fileHash=await hash(f);
   const out=await request({action:'file-mint',id:current.id,revision:current.revision,fileId,kind,name:f.name,size:f.size,hash:fileHash,...(image&&/\.jpe?g$/i.test(original.name)?{normalization:{originalName:original.name,originalHash:await hash(original),format:'image/jpeg'}}:{})});
   if(!out.job||!out.fileId)throw Error('File retention could not be started');current=out.job;setRow(current);
   if(!out.registered){
    if(!out.upload)throw Error('Private file upload unavailable');
    const u=out.upload,{error}=await createClient().storage.from(u.bucket).uploadToSignedUrl(u.path,u.token,f,{contentType:kind==='pdf'?'application/pdf':kind==='image'?'image/png':'application/octet-stream'});
    if(error)throw await clientSupportError('client-upload','Upload not confirmed. The pending file is retained in the job. Retry registration or choose the same original file to resume.');
    current=await mutate(current,'file-register',{fileId:out.fileId});
   }
  }
  if(files.length)timing.current?.('upload-complete',current.state);
  return current;
 }
 async function sourceUrl(r:Row){
  const file=activeJobSource(r.state),out=await request(file?{action:'file-open',id:r.id,fileId:file.id}:r.state.structured&&!r.state.source?{action:'file-open',id:r.id,fileId:'legacy'}:{action:'open',id:r.id,kind:r.state.source?.kind==='image'?'png':'pdf'});
  if(!out.url)throw Error('Retained original unavailable');return out.url;
 }
 async function renderAgentPage(r:Row,page:number|null,pitchSupport=false){
  if(!r.state.source||r.state.source.kind==='image')throw Error('Retained PDF required for page rendering');
  const purpose=pitchSupport?{pitchSupport:true}:{};
  let current=r;
  // Registration metadata lives with the source, so another browser can resume
  // an uploaded page without rendering it again or replacing earlier images.
  const pendingImage=page===null?undefined:r.state.pageImages?.find(image=>image.page===page&&image.sourceHash===r.state.source!.hash&&image.status==='uploading');
  if(pendingImage){
   try{return await mutate(current,'agent-plan-register',{...purpose,page,hash:pendingImage.hash});}
   catch(error){
    const latest=await request({action:'get',id:r.id});
    if(!latest.job||latest.job.state.source?.hash!==r.state.source.hash||activeJobSource(latest.job.state)?.id!==activeJobSource(r.state)?.id)throw error;
    current=latest.job;setRow(current);
    if(pitchSupport?retainedPitchPlans(current.state).some(plan=>plan.page===page&&plan.hash===pendingImage.hash)
      :current.state.plan?.page===page&&current.state.plan.hash===pendingImage.hash)return current;
    if(current.revision!==r.revision)throw Error('Saved page preparation changed. Resume from the latest retained job.');
    // A pending record can precede the upload. Re-rendering is local and makes
    // no provider request; mint/register still enforce immutable hash identity.
   }
  }
  const link=await sourceUrl(current),signal=AbortSignal.timeout(90000);
  if(page===null){
   setBusy('Finding the roof-plan page in the retained PDF…');
   const preferred=(current.state.dossier?.pages??[]).filter(p=>p.roles.includes('roof-plan')&&!p.drawingIndex).map(p=>p.page);
   const sheet=await buildJobPdfContactSheet(link,current.state.source!.hash,signal,preferred);
   if(sheet.pageCount===1)return mutate(current,'agent-image-page',{page:1});
   const imageBase64=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onerror=()=>reject(Error('Page contact sheet could not be read'));reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.readAsDataURL(sheet.blob);});
   return mutate(current,'agent-triage',{contact:{sourceHash:current.state.source!.hash,pageCount:sheet.pageCount,pages:sheet.pages,imageHash:sheet.hash,width:sheet.width,height:sheet.height},imageBase64});
  }
  setBusy(pitchSupport?`Checking page ${page} for roof pitch evidence…`:`Preparing page ${page} for image interpretation…`);
  const rendered=await renderJobPdfPage(link,current.state.source!.hash,page,signal).catch(error=>{
   // An oversize or unreadable supporting page cannot block the roof plan.
   // No upload, provider request or job write has started for this image.
   if(pitchSupport)return null;
   throw error;
  });
  if(!rendered)return current;
  const file=new File([rendered.blob],`page-${page}.png`,{type:'image/png'}),fileHash=await hash(file);
  const minted=await request({action:'agent-plan-mint',id:current.id,revision:current.revision,...purpose,page,hash:fileHash,size:file.size,renderFrame:rendered.frame});
  if(!minted.job||minted.job.id!==current.id||minted.job.revision<current.revision)throw Error('Retained page metadata was not confirmed');
  current=minted.job;setRow(current);
  if(minted.registered)return current;
  const upload=minted.upload;if(!upload)throw Error('Retained page upload unavailable. Its pending record is saved in this job.');
  const {error}=await createClient().storage.from(upload.bucket).uploadToSignedUrl(upload.path,upload.token,file,{contentType:'image/png'});
  if(error)throw await clientSupportError('client-upload','Rendered page upload not confirmed. Resume this job to verify its retained page before retrying.');
  return mutate(current,'agent-plan-register',{...purpose,page,hash:fileHash});
 }
 async function preparePitchPages(r:Row,mode:'intake'|'pitch-review'|'junction-review'='intake'){
  let current=r;
  const pages=mode==='junction-review'?pitchSupportPages(r.state):pendingPitchPages(r.state);
  for(const page of pages){
   if(mode==='intake'&&stopPreparation.current)break;
   if(retainedPitchPlans(current.state).some(plan=>plan.page===page))continue;
   const retained=current.state.pageImages??[];
   if(retained.length>=PAGE_IMAGE_LIMIT&&!retained.some(item=>item.page===page&&item.status==='uploading')){
    if(mode==='junction-review')throw Error(`Supporting elevation page ${page} could not be prepared for this junction check.`);
    continue;
   }
   try{current=await renderAgentPage(current,page,true);}
   catch(error){
    if(mode!=='intake')throw error;
    // A failed attachment must not strand primary extraction. Resume only
    // after checking that any successful earlier upload kept the same plan.
    const latest=await request({action:'get',id:current.id});
    const job=latest.job,previous=currentAgent(current.state),agent=job&&currentAgent(job.state);
    if(!job||job.id!==current.id||job.revision<current.revision||
      job.state.source?.hash!==current.state.source?.hash||job.state.plan?.hash!==current.state.plan?.hash||
      activeJobSource(job.state)?.id!==activeJobSource(current.state)?.id||
      !agent||agent.running||agent.stage!==previous?.stage||job.state.scope!==current.state.scope||
      job.state.jobSources?.processing?.status!==current.state.jobSources?.processing?.status||
      currentPageAttempt(job.state))throw error;
    current=job;
    setRow(current);
   }
  }
  return current;
 }
 async function returnToSavedJobs(current:Row){
  // Registration and every mutation are already revision-checked durable
  // writes. A save-only exit verifies the retained record without touching
  // the estimate, quotation, approval receipt or private files.
  const result=await request({action:'get',id:current.id});
  const saved=result.job;
  if(!saved||saved.id!==current.id||saved.revision<current.revision||
    !(saved.state.jobSources?.files.some(file=>file.status==='ready'&&!file.excluded)??!!(saved.state.source||saved.state.structured))){
   throw Error('Your drawing upload is not confirmed. Finish registration before leaving the job.');
  }
  await list();setRow(null);setNewJob(false);setAgentReviewPreview(undefined);setLinkedWorkspace(null);
 }
 function saveForLater(){
  if(advancingRef.current){stopPreparation.current=true;saveAfterStep.current=true;setBusy('Finishing this step and saving your job…');return;}
  run('Checking saved drawings and measurements…',async()=>{
   const current=latestRow.current;
   if(!current)throw Error('Current job required.');
   await returnToSavedJobs(current);
  });
 }
 async function advancePreparedJob(start:Row,wholeJob:boolean,keepMeasurements=false){
  let current=start;stopPreparation.current=false;saveAfterStep.current=false;advancingRef.current=true;setAdvancing(true);
  try{
  for(let i=0;i<(wholeJob?160:40);i++){
   const agent=currentAgent(current.state);
   if(stopPreparation.current){
    if(current.state.jobSources?.processing?.status==='running')current=await mutate(current,'job-pause');
    break;
   }
   if(wholeJob?current.state.jobSources?.processing?.status!=='running':!agent||agent.running||['review','held','calibration'].includes(agent.stage))break;
   if(current.state.attempts.some(a=>a.state==='running')||agent?.running)break;
   if(agent?.mode==='agent'&&agent.extraction==='image'&&['image','scan'].includes(agent.stage)&&current.state.plan
     &&(!wholeJob||current.state.jobSources?.processing?.phase==='prepare')&&!currentPageAttempt(current.state)){
    current=await preparePitchPages(current);
    if(stopPreparation.current)continue;
   }
   setBusy(agent?.message??current.state.jobSources?.processing?.message??'Preparing supported job evidence…');
   const out=await request({action:wholeJob?'job-next':'agent-next',id:current.id,revision:current.revision});
   if(!out.job||out.job.id!==current.id||out.job.revision<current.revision)throw Error('Saved preparation progress was not confirmed');
   const before=current.revision;current=out.job;setRow(current);setJobReview(null);if(!keepMeasurements)setCandidate(null);
   if(stopPreparation.current){if(current.state.jobSources?.processing?.status==='running')current=await mutate(current,'job-pause');break;}
   if(out.renderRequest){current=await renderAgentPage(current,out.renderRequest.page);continue;}
   if(current.revision===before)break;
  }
  if(saveAfterStep.current)await returnToSavedJobs(current);else await load(current.id);
  }finally{advancingRef.current=false;saveAfterStep.current=false;setAdvancing(false);}
 }
 async function workbenchCommand(action:string,fields:Record<string,unknown>={}){
  if(action==='library-picker'||action==='agent-material-preview'||action==='native-quote-edit-review'){if(!latestRow.current)return null;return request({action,id:latestRow.current.id,revision:latestRow.current.revision,...fields});}
  if(lock.current||!latestRow.current)throw Error('An operation is already running');
  lock.current=true;setBusy(action==='agent-pdf-footprint'?'Checking the saved PDF footprint…':'Applying the review change…');setError('');
  try{
   if(action==='native-quote-edit-approve')return await request({action,id:latestRow.current.id,revision:latestRow.current.revision,...fields});
   if(action==='business-preference-save'){const result=await request({action,...fields});await load(latestRow.current.id);return result;}
   const prepared=['agent-image-pitch-evidence','agent-image-junction-evidence'].includes(action)&&fields.consent===true?await preparePitchPages(latestRow.current,action==='agent-image-junction-evidence'?'junction-review':'pitch-review'):latestRow.current;
   let current=await mutate(prepared,action,fields);
   if(action==='job-scope'){
     if(current.state.jobSources){const previous=current.state.jobSources.processing;current=await mutate(current,'job-start',{mode:previous?.mode??'native',consent:previous?.consent??false});await advancePreparedJob(current,true);}
     else await advancePreparedJob(current,false);
   }else if(action==='agent-pdf-footprint')await load(current.id);
   else if(action.startsWith('agent-'))await advancePreparedJob(current,false,retainsMeasurements(action));
   else await load(current.id);
   return {job:latestRow.current};
  }catch(error){setError(error instanceof Error?error.message:'Review change was not confirmed');throw error;}
  finally{lock.current=false;setBusy('');}
 }
 function handleReviewBatch(packetFingerprint:string,items:{taskId:string;actionId:string}[]){
  if(!items.length)return;
  run(`Updating ${items.length} selected items…`,async()=>{
   const r=latestRow.current;if(!r)throw Error('Current job required');
   const out=await request({action:'review-action-batch',id:r.id,revision:r.revision,packetFingerprint,items});
   if(out.job)setRow(out.job);
   if(out.reviewReprice&&out.job){setAgentReviewPreview(undefined);setJobReview(null);setCandidate(null);await advancePreparedJob(out.job,false);return;}
   if(out.jobReview){setJobReview(out.jobReview);}
  });
 }
 async function ensureRenderedPlanImageOnQuote(current:Row,quoteId:string,retention?:DrawingRetentionStatus):Promise<DrawingRetentionStatus|undefined>{
  if(!retention||retention.planImage.status!=='needs-render')return retention;
  try{return await renderPlanImageOnQuote(current,quoteId,retention);}
  catch(err){
   const error=err instanceof Error?err.message:'Plan image upload failed';
   return {...retention,status:'failed',retryable:true,planImage:{status:'failed',error},error};
  }
 }
 async function renderPlanImageOnQuote(current:Row,quoteId:string,retention:DrawingRetentionStatus){
  if(!current.state.source||current.state.source.kind==='image')return retention;
  const targetPage=retention.selectedPage||current.state.pdfEvidence?.document?.page||current.state.pdfNativePage||1;
  setBusy(`Preparing roof plan page ${targetPage} for Digital Takeoff…`);
  const link=await sourceUrl(current);
  const signal=AbortSignal.timeout(90000);
  const doc=current.state.pdfEvidence?.document;
  const blob=doc&&doc.sourceHash===current.state.source.hash&&doc.page===targetPage
   ?await renderNativePlanPreview(link,doc,signal,2400)
   :(await renderJobPdfPage(link,current.state.source.hash,targetPage,signal,2400)).blob;
  const baseName=current.state.source.name.replace(/\.pdf$/i,'');
  const fileName=`${baseName.slice(0,220)}-page-${targetPage}.png`;
  const pngFile=new File([blob],fileName,{type:'image/png'});
  const fileHash=await hash(pngFile);
  const minted=await request({action:'native-workspace-plan-mint',id:current.id,revision:current.revision,quoteId,page:targetPage,size:pngFile.size,hash:fileHash});
  if(minted.alreadyVerified)return minted.drawingRetention??retention;
  if(!minted.upload?.receipt)throw Error('Could not prepare plan image upload for Digital Takeoff. Retry drawing copy.');
  const {error:upErr}=await createClient().storage.from(minted.upload.bucket).uploadToSignedUrl(minted.upload.path,minted.upload.token,pngFile,{contentType:'image/png'});
  if(upErr)throw await clientSupportError('client-upload','Could not upload rendered roof plan page to Job Space. Retry drawing copy.');
  const committed=await request({action:'native-workspace-plan-commit',id:current.id,revision:current.revision,quoteId,receipt:minted.upload.receipt,page:targetPage,hash:fileHash,fileName});
  if(committed.linkedWorkspace)setLinkedWorkspace(committed.linkedWorkspace);
  return committed.drawingRetention??retention;
 }
 function openDigitalTakeoff(jobName?:string){
  run('Opening roof plan in Digital Takeoff…',async()=>{
   const current=latestRow.current;if(!current)throw Error('Current job required');
   const cleanName=jobName?.trim();
   // Always open with mode='takeoff' so no unpriced placeholder components are
   // inserted before the user runs Finish Transfer, and verify plan image retention.
   const out=await request({action:'native-workspace-open',id:current.id,revision:current.revision,mode:'takeoff',...(cleanName?{jobName:cleanName}:{})});
   const result=out.nativeWorkspace;
   if(!result||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(result.quoteId))throw Error('Digital Takeoff workspace could not be opened. Refresh and try again.');
   const saved=out.job??current;
   if(out.job)setRow(out.job);
   let retention=result.drawingRetention;
   if(retention?.planImage.status==='needs-render'){
    retention=await ensureRenderedPlanImageOnQuote(saved,result.quoteId,retention);
   }
   const href=`/${workspaceSlug}/quotes/${result.quoteId}`;
   setLinkedWorkspace(prev=>({
    ...(prev?.quoteId===result.quoteId?prev:{}),
    quoteId:result.quoteId,href,customerHref:`${href}/customer-edit`,takeoffHref:`${href}/takeoff`,
    contextRevision:saved.revision,
    componentCount:prev?.quoteId===result.quoteId?prev.componentCount:0,
    pricedTransferComplete:prev?.quoteId===result.quoteId?prev.pricedTransferComplete:false,
    ...(retention?{drawingRetention:retention}:{}),
   }));
   if(retention?.status==='failed'||retention?.planImage.status==='failed'){
    throw Error(retention.error??retention.planImage.error??'Could not copy the roof plan to Job Space. Use Retry drawing copy to try again.');
   }
   if(retention?.planImage.status==='needs-render'){
    throw Error('The selected roof plan page image is still required for Digital Takeoff. Use Retry drawing copy to try again.');
   }
   const fileId=retention?.planImage.fileId;
   if(!fileId||retention?.planImage.status!=='verified')throw Error('A verified plan image is required to open Digital Takeoff.');
   const staged=await request({action:'native-workspace-seed-takeoff',id:saved.id,revision:saved.revision,quoteId:result.quoteId,planFileId:fileId});
   if(!staged.takeoffImport)throw Error('Could not verify the Digital Takeoff handoff.');
   const useSavedPlan=staged.takeoffImport==='existing-takeoff'||staged.takeoffImport==='review-required';
   window.location.assign(useSavedPlan?`${href}/takeoff`:`${href}/takeoff?planFile=${encodeURIComponent(fileId)}`);
  });
 }
 function retryWorkspaceDrawings(){
  run('Retrying drawing transfer to Job Space…',async()=>{
   const current=latestRow.current;if(!current)throw Error('Current job required');
   const retried=await request({action:'native-workspace-retry-files',id:current.id,revision:current.revision});
   const quoteId=retried.quoteId??linkedWorkspace?.quoteId;
   if(retried.linkedWorkspace)setLinkedWorkspace(retried.linkedWorkspace);
   let retention=retried.drawingRetention;
   if(quoteId&&retention?.planImage.status==='needs-render'){
    retention=await ensureRenderedPlanImageOnQuote(current,quoteId,retention);
   }
   if(retention?.status==='failed'){
    throw Error(retention.error??'Drawing transfer failed again. Check storage space and retry.');
   }
   await load(current.id);
   if(retention?.status==='verified')timing.current?.('transfer-recovered',current.state);
  });
 }
 function handleReviewAction(input:ReviewTaskActionRequest){run(['ignore_scope','restore_scope','ignore_check','restore_check'].includes(input.actionId)?'Saving your choice…':'Opening the review action…',async()=>{
  const r=latestRow.current;if(!r)throw Error('Current job required');const out=await request({action:'review-action',id:r.id,revision:r.revision,...input});
  if(out.job)setRow(out.job);
  if(out.reviewReprice&&out.job){setAgentReviewPreview(undefined);setJobReview(null);setCandidate(null);await advancePreparedJob(out.job,false);return;}
  if(out.jobReview){setJobReview(out.jobReview);return;}
  const action=out.reviewAction?.kind;if(!action)throw Error('Review action is no longer current');
   if(action==='inspect_source'&&r.state.jobSources&&out.reviewAction?.sourceId&&out.reviewAction.sourceId!==r.state.jobSources.activeId){const target=await mutate(r,'file-select',{fileId:out.reviewAction.sourceId});await load(target.id);}
  setFocusAction('');requestAnimationFrame(()=>setFocusAction(action));
  if(action==='review_memory'){setTab('teach');setRules((await request({action:'rules'})).rules??[]);}
  if(action==='review_estimate')await previewJobEstimate(r);
 });}
 async function previewJobEstimate(r:Row){setAgentReviewPreview(undefined);const current=await load(r.id),out=await request({action:'roof-cost-agent-preview',id:current.id,revision:current.revision});if(!out.agentReviewPreview)throw Error('Final review is not yet available');setAgentReviewPreview(out.agentReviewPreview);}
 async function openNativeResult(out:Result,completion:NativeWorkspaceResult['completion']){
  const result=out.nativeWorkspace;
  if(!result||result.completion!==completion||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(result.quoteId))throw Error('Native workspace was not confirmed. Reopen this saved job before retrying.');
  const href=`/${workspaceSlug}/quotes/${result.quoteId}`;
  if(result.href!==href)throw Error('Native workspace route changed. Refresh the saved job.');
  const saved=out.job??latestRow.current;
  if(!saved||saved.id!==latestRow.current?.id||saved.revision<(latestRow.current?.revision??0))throw Error('Native workspace job changed. Refresh the saved job.');
  if(out.job)setRow(out.job);
  let retention=result.drawingRetention;
  if(retention&&retention.planImage.status==='needs-render'){
   retention=await ensureRenderedPlanImageOnQuote(saved,result.quoteId,retention);
  }
  setLinkedWorkspace({
   quoteId:result.quoteId,href,customerHref:`${href}/customer-edit`,takeoffHref:`${href}/takeoff`,
   contextRevision:saved.revision,
   componentCount:result.imported??0,
   unassignedCount:result.unassignedCount,manualMeasurementCount:result.manualMeasurementCount,
   missingMeasurementCount:result.missingMeasurementCount,changedMeasurementCount:result.changedMeasurementCount,
   heldMeasurementCount:result.heldMeasurementCount,
   pricedTransferComplete:completion==='draft-ready'&&(result.imported??0)>0,
   measuredTransferComplete:result.measuredTransferComplete,
   importedLineCount:result.imported??0,
   ...(retention?{drawingRetention:retention}:{}),
  });
  setNativeDestination({href,jobId:saved.id,revision:saved.revision,label:'Open linked Job Space'});
  if(result.missingMeasurementCount)throw Error('Your Job Space was created. Some measurements were not saved. Retry measurements to finish the transfer.');
  if(retention?.status==='failed'){
   throw Error(`Your Job Space was saved, but drawing retention needs attention: ${retention.error??'Drawing copy failed.'} Use Retry drawing copy below or open the linked Job Space.`);
  }
  if(completion==='draft-ready')timing.current?.('review-complete',saved.state);
  timing.current?.('draft-usable',saved.state);
  if(linkedWorkspace?.missingMeasurementCount)timing.current?.('transfer-recovered',saved.state);
  window.location.assign(href);
 }
 function openJobWorkspace(jobName?:string){run('Opening your editable Job Space…',async()=>{
  const current=latestRow.current;if(!current)throw Error('Current job required');setNativeDestination(undefined);
  const cleanName=jobName?.trim();
  try{await openNativeResult(await request({action:'native-workspace-open',id:current.id,revision:current.revision,...(cleanName?{jobName:cleanName}:{})}),'editable-workspace');}
  catch(error){setAgentReviewPreview(undefined);await load(current.id).catch(()=>{});throw error;}
 });}
 function completeQuotation(fingerprint:string,jobName?:string){run('Applying your reviewed estimate to the draft…',async()=>{
  const current=latestRow.current;if(!current)throw Error('Current job required');setNativeDestination(undefined);
  const reviewed=current.state.roofCostReview,source=agentReviewPreview?.fingerprint===fingerprint&&agentReviewPreview.jobRevision===current.revision?agentReviewPreview.source:reviewed?.fingerprint===fingerprint&&!reviewed.revokedAt&&reviewed.jobRevision+1===current.revision?reviewed.source:null;
  if(!source)throw Error('The visible estimate has changed. Refresh the summary before saving.');
  const cleanName=jobName?.trim();
  try{await openNativeResult(await request({action:'roof-cost-complete',id:current.id,revision:current.revision,source,fingerprint,approved:true,...(cleanName?{jobName:cleanName}:{})}),'draft-ready');}
  catch(error){setAgentReviewPreview(undefined);await load(current.id).catch(()=>{});throw error;}
 });}
 async function inspectAgent(r:Row){await checkWorker();let current=await mutate(r,'agent-inspect');if(current.state.dossier&&(!current.state.pdfEvidence?.document.coordinateFrame||!current.state.pdfEvidence.document.calibrationObservations)){const next=await mutate(current,'agent-inspect-page');current=next;}await load(current.id);}
 async function continueAgent(r:Row){let current=r;for(let i=0;i<32;i++){const a=currentAgent(current.state);if(!a||a.revision!==current.revision||a.running||['review','calibration','image','held'].includes(a.stage))break;setBusy(a.stage==='extract'?'Extracting native roof geometry…':a.stage==='cost'?'Preparing company component costs…':a.stage==='geometry'?'Validating native roof quantities…':'Intelligence is assessing the available evidence…');const next=await mutate(current,'agent-next');if(next.revision===current.revision)break;current=next;}await load(current.id);}
 async function startAgent(r:Row,mode:'native'|'agent',page?:number){const current=await mutate(r,'agent-start',{mode,consent:mode==='agent',...(page===undefined?{}:{page})});await continueAgent(current);}
 async function routeDrawing(r:Row,page?:number){await mutate(r,'scan-route',page===undefined?{}:{page});await load(r.id);}
 async function choose(r:Row){const link=await request({action:'open',id:r.id,kind:'pdf'});if(!link.url||!r.state.source||r.state.source.kind==='image')throw Error('Original unavailable');const res=await fetch(link.url,{cache:'no-store',signal:AbortSignal.timeout(60000)});if(!res.ok)throw await clientSupportError('client-source-open','Original unavailable');const f=new File([await res.arrayBuffer()],r.state.source.name,{type:'application/pdf'});if(await hash(f)!==r.state.source.hash)throw Error('Original document changed');pageRef.current=0;const png=await picker.convertIfNeeded(f);if(!png)return;if(!pageRef.current)throw Error('Page selection unavailable');await upload(r,'png',png,pageRef.current);}
 async function prepareKnownPage(r:Row){
  const p=r.state.pdfEvidence?.document;if(!p||p.sourceHash!==r.state.source?.hash||r.state.plan)throw Error('Choose the current original roof page');
  const link=await request({action:'open',id:r.id,kind:'pdf'});if(!link.url)throw Error('Original unavailable');
  const blob=await renderNativePlanPreview(link.url,p,AbortSignal.timeout(60000),3000);
  const bitmap=await createImageBitmap(blob);const width=bitmap.width,height=bitmap.height;bitmap.close();
  await upload(r,'png',new File([blob],`page-${p.page}.png`,{type:'image/png'}),p.page);
  // Only suggest calibration in the exact verified page frame. The owner still
  // confirms the dimension using the existing image calibration operation.
  const spans=p.calibrationProposal?.dimensions??[];
  const independent=spans.some((a,i)=>spans.slice(i+1).some(b=>{const ax=a.b[0]-a.a[0],ay=a.b[1]-a.a[1],bx=b.b[0]-b.a[0],by=b.b[1]-b.a[1];return Math.abs(ax*by-ay*bx)/(Math.hypot(ax,ay)*Math.hypot(bx,by))>.2;}));
  if(independent){const d=[...spans].sort((a,b)=>b.metres-a.metres)[0];setCalPoints([d.a,d.b].map(([x,y])=>({x:x/p.width*width,y:(1-y/p.height)*height})));setMetres(String(d.metres));}
 }
 const state=row?.state,route=state?.scanRouting?.sourceHash===state?.source?.hash?state?.scanRouting:undefined,ss=state?completed(state):[],scan:Scan|undefined=ss[selection]??ss[0],running=state?.attempts.some(a=>a.state==='running');
 const workbenchVisible=tab==='jobs'&&!!row&&!!state&&agentEnabled&&(!!state.jobSources||legacyAgentWorkbench(state))&&!agentAdvanced;
 function saveIntakeSettings(next:{allowAi:boolean;autoApplyVerifiedScale:boolean}){
  setIntakeConsent(next.allowAi);
  setAutoApplyVerifiedScale(next.autoApplyVerifiedScale);
  try{localStorage.setItem('qc.intelligence.intake.'+workspaceSlug,JSON.stringify(next));}catch{/* The current browser session still uses the selected defaults. */}
 }
 function doScan(r:Row){run('OpenAI is interpreting the plan. This may take up to 90 seconds per scan…',async()=>{let current=await mutate(r,'scan',{consent:true});setConsent(false);await load(r.id);if(completed(current.state).length===1&&r.state.attempts.length===0&&current.state.attempts.at(-1)?.state==='completed'){setBusy('First scan saved. Independently reading the plan again…');current=await mutate(current,'scan',{consent:true});await load(r.id);}if(current.state.attempts.at(-1)?.state!=='completed')setError('Scan not completed. Check the retained attempt below before trying again.');});}
 return <div className="qc-owner" data-qc-ui="v2">{busy&&<IntelligenceLoadingOverlay message={busy} saveForLater={advancing&&state?.jobSources?.files.some(file=>file.status==='ready'&&!file.excluded)?saveForLater:undefined}/>}<header className="qc-owner-head"><div><h1>Intelligence</h1><p>Drop plans, verify measurements and pricing, and open your quote in Job Space.</p></div><div className="qc-owner-actions">{tab!=='jobs'&&<QcButton variant="ghost" disabled={!!busy} onClick={()=>{setTab('jobs');setError('');}}>Back to jobs</QcButton>}<QcButton variant={tab==='teach'?'primary':'ghost'} disabled={!!busy} onClick={()=>{setTab('teach');run('Loading company knowledge…',async()=>setRules((await request({action:'rules'})).rules??[]));}}>Teach Intelligence</QcButton><QcButton variant={tab==='improve'?'primary':'ghost'} disabled={!!busy} onClick={()=>{setTab('improve');setError('');}}>Improve my business</QcButton><QcButton variant="ghost" disabled={!!busy} onClick={()=>setTab('settings')}>Intelligence settings</QcButton></div></header>
 {!workbenchVisible&&error&&<div className="qc-owner-warning" role="alert">{error}</div>}
 {tab==='settings'?<section className="qc-owner-card" aria-labelledby="intelligence-intake-settings">
  <h2 id="intelligence-intake-settings">Intelligence settings</h2>
  <p>These defaults apply to new jobs in this workspace on this browser.</p>
  <label className="qc-owner-check"><input type="checkbox" checked={intakeConsent} onChange={e=>saveIntakeSettings({allowAi:e.target.checked,autoApplyVerifiedScale})}/>Allow AI when native tools need help</label>
  <label className="qc-owner-check"><input type="checkbox" checked={autoApplyVerifiedScale} onChange={e=>saveIntakeSettings({allowAi:intakeConsent,autoApplyVerifiedScale:e.target.checked})}/>Continue automatically when the roof scale is verified</label>
 </section>:tab!=='jobs'?<><BusinessIntelligenceProfile focusOutcomes={tab==='improve'} busy={!!busy} request={async body=>{const result=await request(body);if(result.rules)setRules(result.rules);return result;}} run={run}/>{tab==='teach'&&<><DrainageRulePanel busy={!!busy} run={run} command={async(action,fields={})=>request({action,...fields})}/><BusinessPreferences busy={!!busy} run={run} command={async(action,fields={})=>request({action,...fields})}/><CompanyRoofDefaults busy={!!busy} request={async body=>{const result=await request(body);if(result.rules)setRules(result.rules);return result;}} run={run}/><section className="qc-owner-card"><h2>Teach Intelligence</h2><p>Describe your rule in your own words. Approve it before it is used on future scans. This is stored company knowledge, not model retraining.</p><label>Rule name<input className={input} value={subject} maxLength={200} onChange={e=>setSubject(e.target.value)} placeholder="e.g. Original roof area"/></label><label>What should Intelligence remember?<textarea className={input} rows={4} value={teaching} maxLength={4000} onChange={e=>setTeaching(e.target.value)} placeholder="Always keep measured roof area separate from material order quantities…"/></label><label>Applies to<select className={input} value={ruleScope} onChange={e=>setRuleScope(e.target.value as 'company'|'user')}><option value="company">Our company</option><option value="user">Only me</option></select></label><QcButton variant="primary" disabled={!!busy||!subject.trim()||!teaching.trim()} onClick={()=>run('Saving approved rule…',async()=>{const r=await request({action:'teach',subject,content:teaching,scope:ruleScope,approved:true});setRules(r.rules??[]);setSubject('');setTeaching('');})}>Approve and save rule</QcButton></section><section className="qc-owner-card"><h2>Saved knowledge</h2>{!rules.length&&<p>No saved rules yet.</p>}{rules.filter(r=>!r.record.subject.startsWith('qc.business.preference.v1.')).map(r=><article key={r.record.id} className="qc-owner-line"><div><strong>{r.record.subject==='qc.native.roof-defaults.v1'?'Native roofing default (audit record)':r.record.subject}</strong>{r.record.subject==='qc.native.roof-defaults.v1'?<details><summary>Stored settings</summary><p>{r.record.content}</p></details>:<p>{r.record.content}</p>}<small>{r.record.scope.kind} · {r.revokedAt?'Revoked':'Approved'} · version {r.record.version}</small></div>{!r.revokedAt&&<QcButton disabled={!!busy} onClick={()=>run('Revoking rule…',async()=>setRules((await request({action:'revoke',ruleId:r.record.id})).rules??[]))}>Revoke</QcButton>}</article>)}</section></>}</>:<>
 {!row?<IntelligenceDashboard
  workspaceSlug={workspaceSlug}
  jobs={jobs}
  linkedWorkspaces={linkedWorkspaces}
  busy={!!busy}
  agentEnabled={agentEnabled}
  newJobOpen={newJob}
  onToggleNewJob={setNewJob}
  draftFiles={draftFiles}
  onAddFiles={added=>{
   if(added.length+draftFiles.length>JOB_SOURCE_LIMIT){setError(`Use up to ${JOB_SOURCE_LIMIT} files for one job.`);return;}
   setDraftFiles(old=>[...old,...added]);
  }}
  onRemoveFile={index=>setDraftFiles(old=>old.filter((_,k)=>k!==index))}
  title={title}
  scope={scope}
  onTitleChange={setTitle}
  onScopeChange={setScope}
  scopeGroups={scopeGroups}
  onToggleScopeGroup={(gid,checked)=>setScopeGroups(old=>checked?[...old,gid]:old.filter(x=>x!==gid))}
  aiFallbackEnabled={agentLive&&intakeConsent}
  onOpenSettings={()=>setTab('settings')}
  onSubmitNewJob={saveOnly=>run(saveOnly?'Saving your drawings for later…':'Uploading and preparing your roof estimate…',async()=>{
   const files=draftFiles;if(!files.length&&!advancedIntake)throw Error('Choose the job drawings first.');
   const jobScope=scopeText(scopeGroups,scope);if(!createId.current)createId.current=crypto.randomUUID();
   const made=await request({action:'create',id:createId.current,title:title.trim()||(files[0]?intakeName(files[0].name):'Roof estimate'),scope:jobScope,autoApplyVerifiedScale});if(!made.job)throw Error('Job not created');
   let current=await load(made.job.id,true);createId.current='';timing.current=beginReviewTiming('upload');
   if(agentRef.current){current=await uploadJobFiles(current,files);if(saveOnly)await returnToSavedJobs(current);else if(files.length){const mode=agentLive&&intakeConsent?'agent':'native';current=await mutate(current,'job-start',{mode,consent:mode==='agent'});await advancePreparedJob(current,true);}}
   else if(files[0]){const f=files[0],pdf=/\.pdf$/i.test(f.name);await upload(current,pdf?'pdf':'image',pdf?f:await scanIntakeImage(f),pdf?0:1,routingRef.current);}
   setDraftFiles([]);setTitle('');setScope('');setScopeGroups(defaultRoofScope);setAdvancedIntake(false);
  })}
  onOpenJob={id=>run('Opening job…',()=>load(id,true).then(()=>{}))}
  onArchiveJob={(target,archived)=>run(archived?'Archiving job…':'Restoring job…',async()=>{
   await request({action:'job-archive',id:target.id,revision:target.revision,archived});
   await list();
  })}
  onDeleteJob={target=>run('Permanently deleting job…',async()=>{
   await request({action:'job-delete',id:target.id,revision:target.revision,confirmed:true});
   await list();
  })}
  onRefresh={()=>run('Refreshing jobs…',()=>list())}
 /> :state&&<>{agentEnabled&&busy&&!state.jobSources&&!state.source&&!state.structured?<section className="qc-owner-card" aria-label="Preparing retained drawings"><h2>{state.title}</h2><p role="status">Uploading drawings and starting preparation…</p></section>:agentEnabled&&(state.jobSources||legacyAgentWorkbench(state))&&!agentAdvanced?<>
 <div className="qc-owner-line" style={{alignItems:'center'}}><div><h2 style={{margin:0}}>{state.title}</h2></div><div className="qc-owner-actions">{state.source&&state.source.kind!=='image'&&<QcButton variant="ghost" disabled={!!busy} onClick={()=>run('Opening original PDF…',async()=>{const url=await sourceUrl(row);const a=document.createElement('a');a.href=url;a.target='_blank';a.rel='noopener noreferrer';a.click();})}>View PDF</QcButton>}<QcButton disabled={!!busy} onClick={()=>run('Loading saved jobs…',async()=>{setRow(null);setNewJob(false);await list();})}>← All jobs</QcButton></div></div>
 <details><summary style={{fontSize:13,color:'var(--qc-text-secondary)'}}>Job files &amp; scope details</summary><div className="qc-owner-card" style={{marginTop:8}}><p style={{fontSize:13}}>{state.scope}</p><label>Add additional files<input type="file" multiple className={input} disabled={!!busy||state.jobSources?.processing?.status==='running'} accept=".pdf,.png,.jpg,.jpeg,.dxf,.ifc,.txt,.csv,.docx,.xlsx" onChange={e=>{const files=Array.from(e.target.files??[]);e.target.value='';run('Adding job drawings…',async()=>{const current=latestRow.current;if(!current)throw Error('Current job required');await uploadJobFiles(current,files);await load(current.id);});}}/></label></div></details>
 {pending?.kind==='png'&&!state.plan&&(!pending.fileId||pending.fileId===state.jobSources?.activeId)&&(!pending.sourceHash||pending.sourceHash===state.source?.hash)&&<section className="qc-owner-card"><p>A prepared page is awaiting registration.</p><QcButton disabled={!!busy} onClick={()=>run('Checking the retained page…',async()=>{const current=await mutate(row,'register',pending);storePending(row.id,null);await advancePreparedJob(current,current.state.jobSources?.processing?.status==='running');})}>Check saved page and continue</QcButton></section>}
 <JobWorkbench key={row.id} workspaceSlug={workspaceSlug} state={state} revision={row.revision} busy={!!busy} busyMessage={busy} actionError={error} linkedWorkspace={linkedWorkspace?{...linkedWorkspace,href:`/${workspaceSlug}/quotes/${linkedWorkspace.quoteId}`,customerHref:`/${workspaceSlug}/quotes/${linkedWorkspace.quoteId}/customer-edit`,takeoffHref:`/${workspaceSlug}/quotes/${linkedWorkspace.quoteId}/takeoff`}:null} nativeDestination={nativeDestination?.jobId===row.id&&nativeDestination.revision===row.revision?nativeDestination:undefined} advancing={advancing} live={agentLive} defaultAiFallback={intakeConsent} budget={budget} workerStatus={workerStatus} review={jobReview} candidate={candidate} preview={agentReviewPreview} focusAction={focusAction}
 command={workbenchCommand} prepare={(mode,consent)=>run('Preparing the job…',async()=>{const wholeJob=!!row.state.jobSources;const current=await mutate(row,wholeJob?'job-start':'agent-start',{mode,consent});await advancePreparedJob(current,wholeJob);})}
 resume={()=>run('Resuming saved preparation…',async()=>{const current=state.jobSources?.processing?await mutate(row,'job-resume'):currentAgent(state)?.stage==='held'?await mutate(row,'agent-resume'):row;await advancePreparedJob(current,!!current.state.jobSources?.processing);})}
 pause={()=>{if(advancingRef.current){stopPreparation.current=true;setBusy('Finishing the current operation, then pausing…');}else run('Pausing saved preparation…',async()=>{await mutate(row,'job-pause');await load(row.id);});}}
 openSource={()=>sourceUrl(row)} openPlan={async()=>{const out=await request({action:'open',id:row.id,kind:'png'});if(!out.url)throw Error('Retained plan image unavailable');return out.url;}}
 onReviewAction={handleReviewAction} onReviewBatch={handleReviewBatch} openTakeoff={openDigitalTakeoff} retryDrawings={retryWorkspaceDrawings} advanced={()=>setAgentAdvanced(true)} reviewEstimate={()=>run('Preparing the final review…',()=>previewJobEstimate(row))}
 openWorkspace={openJobWorkspace} saveForLater={saveForLater} completeQuotation={completeQuotation}
 refresh={()=>run('Refreshing saved review…',async()=>{await load(row.id);})}
 confirmReview={fingerprint=>run('Saving your reviewed estimate…',async()=>{await mutate(row,'roof-cost-agent-confirm',{fingerprint,approved:true});await load(row.id);})}
 reviewed={!!state.agentRoofReview&&!!state.roofCostReview&&!state.roofCostReview.revokedAt&&state.roofCostReview.jobRevision+1===row.revision}
 handoffEnabled={nativeHandoffEnabled} handoff={()=>setShowAgentHandoff(true)}
 nativeDraft={showAgentHandoff&&state.agentRoofReview&&state.roofCostReview?<AgentNativeDraft key={`${row.id}:${row.revision}`} workspaceSlug={workspaceSlug} busy={!!busy} run={run} reviewed={!!state.roofCostReview&&!state.roofCostReview.revokedAt&&state.roofCostReview.jobRevision+1===row.revision} command={async(action,fields={})=>request(nativeDraftCommand({id:row.id,revision:row.revision,source:state.roofCostReview!.source},action,fields))}/>:undefined}/>
 </>:agentEnabled&&state.source&&state.source.kind!=='image'&&!state.pdfEvidence?.selection&&!state.pdfEvidence?.planReview&&!state.pdfEvidence?.reconstruction&&(!state.roofCostReview||!!state.agentRoofReview)&&!state.structured&&!agentAdvanced?<><div className="qc-owner-line"><div><h2>{state.title}</h2><p>{state.scope}</p></div><QcButton disabled={!!busy} onClick={()=>run('Loading saved jobs…',async()=>{setRow(null);setNewJob(false);await list();})}>All jobs</QcButton></div><EstimatingAgent key={row.id} state={state} revision={row.revision} busy={!!busy} live={agentLive} budget={budget} workerStatus={workerStatus} inspect={()=>run('Inspecting drawing…',()=>inspectAgent(row))} checkWorker={()=>run('Checking processor…',checkWorker)} start={(mode,page)=>run('Preparing estimate…',()=>startAgent(row,mode,page))} resume={()=>run('Resuming saved estimate…',async()=>{const current=currentAgent(row.state)?.stage==='held'?await mutate(row,'agent-resume'):row;await continueAgent(current);})} recover={()=>run('Recovering interrupted decision…',async()=>{await continueAgent(await mutate(row,'agent-recover'));})} calibrate={calibration=>run('Saving calibration…',async()=>{await continueAgent(await mutate(row,'agent-calibrate',{calibration}));})} reprice={()=>run('Refreshing company pricing…',async()=>{await continueAgent(await mutate(row,'agent-reprice'));})} correct={correction=>run('Saving correction…',async()=>{await continueAgent(await mutate(row,'agent-correct',{correction}));})} open={async()=>{const r=await request({action:'open',id:row.id,kind:'pdf'});if(!r.url)throw Error('Original unavailable');return r.url;}} chooseGroup={group=>run('Applying the selected roof region…',async()=>{await continueAgent(await mutate(row,'agent-select-group',{group}));})} chooseComponent={(requirement,libraryId,libraryRevision)=>run('Recalculating the chosen component…',async()=>{await continueAgent(await mutate(row,'agent-select-component',{requirement,libraryId,libraryRevision}));})} reviewEstimate={()=>run('Preparing the final review…',async()=>{const current=await load(row.id);const r=await request({action:'roof-cost-agent-preview',id:current.id,revision:current.revision});if(!r.agentReviewPreview)throw Error('Final review unavailable.');setAgentReviewPreview(r.agentReviewPreview);})} confirmReview={fingerprint=>run('Saving and verifying your review…',async()=>{await mutate(row,'roof-cost-agent-confirm',{fingerprint,approved:true});await load(row.id);})} reviewPreview={agentReviewPreview} reviewed={!!state.agentRoofReview&&!!state.roofCostReview&&!state.roofCostReview.revokedAt&&state.roofCostReview.jobRevision+1===row.revision} handoffEnabled={nativeHandoffEnabled} handoff={()=>setShowAgentHandoff(true)} advanced={()=>setAgentAdvanced(true)}/>{showAgentHandoff&&state.agentRoofReview&&<AgentNativeDraft key={`${row.id}:${row.revision}`} workspaceSlug={workspaceSlug} busy={!!busy} run={run} reviewed={!!state.roofCostReview&&!state.roofCostReview.revokedAt&&state.roofCostReview.jobRevision+1===row.revision} command={async(action,fields={})=>request(nativeDraftCommand({id:row.id,revision:row.revision,source:state.roofCostReview?.source??'pdf'},action,fields))}/>}</>:<>{agentEnabled&&agentAdvanced&&<QcButton disabled={!!busy} onClick={()=>setAgentAdvanced(false)}>Return to Intelligence estimate</QcButton>}<section className="qc-owner-card"><div className="qc-owner-line"><div><h2>{state.title}</h2><p>{state.scope}</p></div><QcButton disabled={!!busy} onClick={()=>run('Loading saved jobs…',async()=>{setRow(null);setPreview('');setNewJob(false);await list();})}>All jobs</QcButton></div><ol className="qc-owner-steps"><li data-done={!!(state.source||state.structured)}>1 · Drawings</li><li data-done={!!(state.pdfEvidence?.document.roofProposal?.faces.length||state.pdfEvidence?.selection||state.structured?.document?.faces.length||(state.calibration&&ss.some(s=>s.geometry.faces.length>0)))}>2 · Candidate measurements</li><li>3 · Review scope{state.roofScopeHistory?.length?' (decisions recorded)':''}</li><li data-done={!!state.roofCostReview&&!state.roofCostReview.revokedAt&&state.roofCostReview.jobRevision+1===row.revision}>4 · Review costs</li><li>5 · Native draft review</li></ol><p>Next: {!(state.source||state.structured)?'upload a drawing below.':!(state.pdfEvidence?.selection||state.structured?.document?.faces.length||(state.calibration&&ss.some(s=>s.geometry.faces.length>0)))?state.pdfEvidence?.document.roofProposal?'review the proposed roof and prepared requirements; quotation transfer is not yet supported for this derived source.':'review the available roof proposal or run an enabled measurement method below.':(!state.roofCostReview||state.roofCostReview.revokedAt||state.roofCostReview.jobRevision+1!==row.revision)?'review roofing requirements and calculate candidate costs below.':'open Roofing requirements to continue the saved review into a native draft.'} AI scans are optional; review original evidence before approving scope.</p><div className="qc-owner-actions"><a className="qc-button" data-qc-component="C02" data-qc-variant="primary" data-qc-size="md" href={state.pdfEvidence?.selection||state.structured?.document?.faces.length||(state.calibration&&ss.some(s=>s.geometry.faces.length>0))?'#qc-roof-review':state.pdfEvidence?.document.roofProposal?'#qc-prepared-estimate':'#qc-drawing'}>{state.pdfEvidence?.selection||state.structured?.document?.faces.length||(state.calibration&&ss.some(s=>s.geometry.faces.length>0))?'Go to roofing review':state.pdfEvidence?.document.roofProposal?'Go to prepared estimate':'Go to drawings'}</a></div><div className="qc-owner-actions"><QcButton disabled={!!busy} onClick={()=>run('Refreshing…',()=>load(row.id).then(()=>{}))}>Refresh saved progress</QcButton>{state.source&&state.source.kind!=='image'&&<QcButton disabled={!!busy} onClick={()=>run('Opening original…',async()=>{const link=await request({action:'open',id:row.id,kind:'pdf'});if(link.url){const a=document.createElement('a');a.href=link.url;a.target='_blank';a.rel='noopener noreferrer';a.click();}})}>Open original PDF</QcButton>}</div></section>
 {state.source&&(!geometryEnabled||!live||!scanRoutingEnabled)&&<section className="qc-owner-card" role="status"><h2>Measurement availability</h2>{!geometryEnabled&&<p>Native PDF geometry is unavailable in this environment. Your original is retained.</p>}{geometryEnabled&&!scanRoutingEnabled&&<p>Automatic PDF routing has not been qualified. Use the available manual review tools.</p>}{!live&&<p>AI ScanAssist is not configured or enabled. Saving a scale will not produce a scan. Manual measurement remains available in Digital Takeoff.</p>}</section>}
 {scanRoutingEnabled&&<section className="qc-owner-card"><h2>Quick job verification</h2><p>Review only the current source. Candidate geometry does not certify scope or accuracy. Product and price review uses existing native requirements and cost gates.</p><div className="qc-owner-grid"><div><strong>1. Plan and scale</strong><p>{state.pdfEvidence?.document.topology?'Native plan candidate':state.plan?'Image plan candidate':'Drawing needed'}</p><a className="underline" href={state.pdfEvidence?.document.roofProposal?'#qc-roof-skeleton':state.pdfEvidence?.document.topology?'#qc-native-plan':state.plan?'#qc-image-plan':'#qc-drawing'}>Check drawing and scale</a></div><div><strong>2. 3D model</strong><p>Inspect roof coverage, missing sections and levels.</p><a className="underline" href={state.pdfEvidence?.document.roofProposal?'#qc-roof-skeleton':state.pdfEvidence?.document.topology?'#qc-native-3d':state.plan?'#qc-image-3d':'#qc-drawing'}>Inspect reconstructed roof</a></div><div><strong>3. Components and quantities</strong><p>One current native source at a time.</p><a className="underline" href="#qc-roof-review">Check roofing requirements</a></div><div><strong>4. Products and pricing</strong><p>{state.pdfEvidence?.selection||state.structured?.source.format==='dxf'?'Review available company matches and authorized candidate costs.':state.pdfEvidence?.document.roofProposal?'Conditional proposal costs are available when enabled; native quote transfer requires a qualified measurement source.':'Image-only quantities and unresolved measurements may not qualify for native pricing.'}</p><a className="underline" href={state.pdfEvidence?.document.roofProposal&&!state.pdfEvidence.selection?'#qc-prepared-estimate':'#qc-roof-review'}>Check products and prices</a></div></div></section>}
 <section className="qc-owner-card" id="qc-drawing"><h2>1. Upload your drawings</h2>{state.source?<p><strong>{state.source.name}</strong> · {(state.source.bytes/1048576).toFixed(1)} MB · {state.source.kind==='image'?'retained calibrated PNG source':'original retained'}</p>:!busy?<FileUploader appearance="v2" accept={scanRoutingEnabled?'application/pdf,.pdf,image/png,image/jpeg,.png,.jpg,.jpeg':'application/pdf,.pdf'} maxSize={12*1048576} pdfMaxSize={50*1048576} label="Upload drawings" description="Drag a drawing here or click to browse" onUpload={async f=>{run('Uploading private drawing…',async()=>{/\.pdf$/i.test(f.name)?await upload(row,'pdf',f):await upload(row,'image',await scanIntakeImage(f),1);});}}/>:null}{pending&&<QcButton disabled={!!busy} onClick={()=>run('Checking saved file…',()=>register(row,pending))}>Retry file registration</QcButton>}
 {scanRoutingEnabled&&state.source?.kind!=='image'&&state.source&&<><h3>ScanAssist · choose the best source</h3>{route?.contentKind&&<p>{route.contentKind==='mixed'?'Selected page contains vector and image objects.':route.contentKind==='vector'?'Selected page contains native vector linework.':route.contentKind==='image'?'Selected page contains image objects without detected top-level vector linework.':'PDF drawing content could not be classified conclusively.'} This is content evidence, not a guarantee of measurable roof geometry.</p>}{route&&<p role="status">{route.status==='native-review'?`Page ${route.page}: native vector candidates found — ${route.reason==='limited-vector-candidates'?'some PDF paint operations need visual review; inspect original':'review scope and scale'}. No LLM used.`:route.status==='choose-page'?'Choose the master roof plan below; multiple or unidentified pages need a selection.':route.status==='image-review'?`Page ${route.page}: no supported connected vector roof cells found. Use Image ScanAssist or choose another page; this does not prove the file is raster-only.`:'Native inspection unavailable or unsupported. Retained original can still be opened for Image ScanAssist.'}</p>}{!state.pdfEvidence&&<QcButton disabled={!!busy} onClick={()=>run('Inspecting PDF without AI…',()=>routeDrawing(row))}>{route?'Retry native inspection':'Inspect original PDF (no AI)'}</QcButton>}</>}
 {state.source&&state.source.kind!=='image'&&!state.plan&&<details open={!scanRoutingEnabled||route?.status==='image-review'||route?.status==='native-unavailable'}><summary>Image ScanAssist / secondary image comparison</summary><p>Choose the original roof plan page to render a candidate image. AI interpretation is separately authorized below. A PDF can contain vectors, images or both.</p>{state.pdfEvidence?.document&&<QcButton disabled={!!busy||!live} onClick={()=>run('Preparing the same original roof page…',()=>prepareKnownPage(row))}>Prepare page {state.pdfEvidence.document.page} for Image ScanAssist</QcButton>}<QcButton disabled={!!busy} onClick={()=>run('Opening drawing picker…',()=>choose(row))}>Choose roof plan image</QcButton></details>}{state.plan&&<p>{state.source?.kind==='image'?'Retained plan image':`Page ${state.plan.page} · browser-rendered candidate image`}</p>}</section>
 {state.source&&state.source.kind!=='image'&&<details><summary>Drawing-set evidence and references</summary><DocumentEvidence key={row.id} dossier={state.dossier} enabled={geometryEnabled} busy={!!busy} page={state.plan?.page} extract={()=>run('Reading drawing-set evidence…',async()=>{await mutate(row,'pdf-dossier');await load(row.id);})}/></details>}
 {roof3dEnabled&&state.source&&state.dossier&&<DrawingSetPage key={`${row.id}:${row.revision}:page`} state={state} busy={!!busy} select={page=>run('Reading selected original roof plan…',async()=>{if(scanRoutingEnabled&&!state.pdfEvidence)await routeDrawing(row,page);else{await mutate(row,'pdf-3d-page',{page,confirmed:true});await load(row.id);}})} open={async()=>{const r=await request({action:'open',id:row.id,kind:'pdf'});if(!r.url)throw Error('Original unavailable');return r.url;}}/>}
 {state.pdfEvidence?.document.roofProposal&&<RoofSkeletonReview key={`${row.id}:${row.revision}:skeleton`} document={state.pdfEvidence.document} dossier={state.dossier} correction={state.pdfEvidence.proposalCorrection} busy={!!busy} save={scanRoutingEnabled&&!state.pdfEvidence.selection&&!state.pdfEvidence.planReview&&!state.pdfEvidence.reconstruction?correction=>run('Saving candidate corrections…',async()=>{await mutate(row,'pdf-proposal-correction',{correction});await load(row.id);}):undefined} open={async()=>{const r=await request({action:'open',id:row.id,kind:'pdf'});if(!r.url)throw Error('Original unavailable');return r.url;}}/>}
 {roof3dEnabled&&state.dossier&&state.pdfEvidence?.document.topology&&<details open={!state.pdfEvidence.document.roofProposal}><summary>Advanced native measurement controls</summary><PlanMeasurementReview originalOverlay={scanRoutingEnabled} key={`${row.id}:${row.revision}:plan-review`} state={state} busy={!!busy} focusFeatures={modelInspection?.job===row.id&&modelInspection.revision===row.revision?modelInspection.features:[]} open={async()=>{const r=await request({action:'open',id:row.id,kind:'pdf'});if(!r.url)throw Error('Original unavailable');return r.url;}} save={review=>run('Saving master roof measurement review…',async()=>{await mutate(row,'pdf-plan-review',{review});await load(row.id);})}/></details>}
 {state.source?.kind!=='image'&&(state.plan||state.pdfNativePage!==undefined)&&!state.pdfEvidence?.planReview&&!(scanRoutingEnabled&&state.pdfNativePage!==undefined&&state.pdfEvidence?.document.topology)&&<PdfGeometryEvidence key={`${row.id}:${row.revision}`} state={state} enabled={geometryEnabled} busy={!!busy} preview={preview} calculate={async input=>{const out=await request({action:'pdf-native-offcuts',id:row.id,revision:row.revision,input});if(!out.pdfOffcuts)throw Error('Native calculation unavailable');return out.pdfOffcuts;}} saveReview={note=>run('Saving native review notes…',async()=>{await mutate(row,'pdf-native-review',{note});await load(row.id);})} loadLibraries={async()=>{const out=await request({action:'libraries',id:row.id});return out.matches??[];}} teach={note=>{setSubject('Correction from '+state.title);setTeaching(note);setTab('teach');run('Loading knowledge…',async()=>setRules((await request({action:'rules'})).rules??[]));}} savePlanes={planes=>run('Saving PDF roof-plane evidence…',async()=>{await mutate(row,'pdf-reconstruct',{planes});await load(row.id);})} extract={()=>run('Reading original PDF vectors…',async()=>{await mutate(row,'pdf-paths',{});await load(row.id);})} save={selection=>run('Saving source boundary evidence…',async()=>{await mutate(row,'pdf-path-selection',{selection});await load(row.id);})}/>}
 {roof3dEnabled&&state.dossier&&state.pdfEvidence?.selection&&!state.pdfEvidence?.planReview&&<DossierRoof3D key={`${row.id}:${row.revision}:3d`} state={state} busy={!!busy} save={association=>run('Saving drawing-set roof evidence…',async()=>{await mutate(row,'pdf-reconstruct-dossier',{association});await load(row.id);})}/>}
 <details open={!!state.structured}><summary>Advanced CAD / IFC import</summary><StructuredGeometry key={row.id} row={row} enabled={geometryEnabled} ifcEnabled={ifcEnabled} busy={!!busy} run={run} refresh={()=>load(row.id)}/></details>
 {state.roofDefaultsOrigin&&<p className="qc-owner-card">Initialized from approved company settings: {state.roofDefaultsOrigin.settings.policy.limitPercent}% repeatability · {state.roofDefaultsOrigin.settings.illustrativeWastePercent}% illustrative waste. Current job settings: {state.policy.limitPercent}% · {state.waste}%. Existing jobs are not changed by company default updates.</p>}
 {scanRoutingEnabled&&state.plan&&<ImageScanMeasurementReview state={state}/>}
 {state.source&&<RoofPreparation key={`${row.id}:${row.revision}:preparation`} state={state} busy={!!busy} read={async()=>{const r=await request({action:'libraries',id:row.id,requirements:true});return {matches:r.matches??[],vocabularyAvailable:r.vocabularyAvailable===true,proposalCostEnabled:r.proposalCostEnabled===true};}} readProposal={async()=>{const r=await request({action:'roof-cost-prepare-proposal',id:row.id,revision:row.revision});if(!r.proposalPrepared)throw Error('Proposal pricing unavailable');return r.proposalPrepared;}}/>}
 <div id="qc-roof-review"><RoofRequirementsReview inspectFeatures={roof3dEnabled&&state.pdfEvidence?.planReview&&state.pdfEvidence.selection?features=>{setModelInspection({job:row.id,revision:row.revision,features});}:undefined} exportFor={exportEnabled?(source)=><DataExport endpoint="/api/intelligence-owner" fields={{action:'data-export',id:row.id,revision:row.revision,source}} disabled={!!busy} pricing={source!=='scan'}/>:undefined} workspaceSlug={workspaceSlug} costCommand={async(source,action,fields)=>{const x=await request({action,id:row.id,revision:row.revision,...(action==='roof-cost-revoke'?{}:{source}),...fields});if(action==='roof-cost-confirm'||action==='roof-cost-revoke'){if(!x.job||x.job.id!==row.id||x.job.revision!==row.revision+1)throw Error('Candidate review not confirmed. Refresh job.');setRow(x.job);}return {options:x.options,preview:x.preview,prepared:x.prepared,methodProposal:x.methodProposal,methodStatus:x.methodStatus,handoffOptions:x.handoffOptions,handoff:x.handoff};}} key={row.id} state={state} revision={row.revision} busy={!!busy} run={run} read={async source=>{const x=await request({action:'roof-requirements',id:row.id,revision:row.revision,source});if(!x.roof||!x.requirements||!x.requirementsVersion||x.reviewRevision===undefined)throw Error('Requirements unavailable');return {roof:x.roof,requirements:x.requirements,requirementsVersion:x.requirementsVersion,reviewRevision:x.reviewRevision,costReviewEnabled:x.costReviewEnabled,handoffEnabled:x.handoffEnabled};}} save={async(source,decision,batch)=>{const x=await request({action:batch?'roof-scope-batch':'roof-scope-decision',id:row.id,revision:row.revision,source,decision});if(!x.job||!x.roof||!x.requirements||!x.requirementsVersion||x.reviewRevision!==x.job.revision)throw Error('Scope write not confirmed; refresh job');setRow(x.job);return {roof:x.roof,requirements:x.requirements,requirementsVersion:x.requirementsVersion,reviewRevision:x.reviewRevision,costReviewEnabled:x.costReviewEnabled,handoffEnabled:x.handoffEnabled};}} libraries={async()=>{const x=await request({action:'libraries',id:row.id,requirements:true});return x.matches??[];}}/></div>
 <RevisionComparison key={`${row.id}:${row.revision}`} job={row} choices={jobs} busy={!!busy} compare={async priorId=>{const out=await request({action:'model-revision-compare',id:row.id,revision:row.revision,priorId,sameScope:true});if(!out.revisionComparison)throw Error('Comparison unavailable');return out.revisionComparison;}}/>
 {state.plan&&<section className="qc-owner-card"><h2>Image ScanAssist — optional AI interpretation</h2><p>OpenAI reads the selected page twice, independently. Native geometry measures the candidates. Only the retained plan image and approved rules are sent to OpenAI, after your explicit consent. Native PDF inspection does not require this step.</p><p>Model: {model??'Not configured'} · {state.attempts.length}/4 job attempts used · {ss.length}/2 completed · Workspace requests reserved: {budget?(budget.cap===null?`${budget.used} used (testing)`:`${budget.used}/${budget.cap}`):'unknown'}</p>{!live&&<p className="qc-owner-warning">Live OpenAI is not configured. The drawing and teaching workspace remain available.</p>}{running?<><p>A scan is running or awaiting confirmation. Refresh to check; no automatic retry.</p><QcButton disabled={!!busy} onClick={()=>run('Checking interrupted scan…',async()=>{await mutate(row,'recover');await load(row.id);})}>Recover interrupted scan after 3 minutes</QcButton></>:ss.length<2&&state.attempts.length<4&&<><label className="qc-owner-check"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/> I authorize up to {state.attempts.length===0?'two':'one'} new OpenAI request{state.attempts.length===0?'s':''} for this private plan and company rules.</label><QcButton variant="primary" disabled={!!busy||!live||!consent||!budget||(budget.cap!==null&&budget.used>=budget.cap)||state.source?.kind==='image'&&!scanRoutingEnabled} onClick={()=>doScan(row)}>{ss.length?'Run next scan':'Start Intelligence'}</QcButton></>}{state.attempts.map(a=><p key={a.id} className="text-sm">{a.state} · {a.scan?`${a.scan.usage?.input??'?'} input / ${a.scan.usage?.output??'?'} output tokens`:`${a.message??'Waiting'}${a.receipt?.usage?` (${a.receipt.usage.input} input / ${a.receipt.usage.output} output tokens)`:''}`}</p>)}</section>}
 {state.plan&&preview&&<section className="qc-owner-card" id="qc-image-plan"><h2>Image ScanAssist: check plan and scale</h2><p>Click two endpoints of a known printed dimension, or use the model's suggested endpoints after checking them on the drawing. Enter the actual span in metres. The overlay is a proposal, not accepted geometry.</p><div className="qc-owner-actions">{ss.map((_,i)=><QcButton key={i} variant={selection===i?'primary':'ghost'} disabled={!!busy} onClick={()=>setSelection(i)}>Scan {i+1}</QcButton>)}<QcButton disabled={!!busy} onClick={()=>setCalPoints([])}>Clear calibration points</QcButton>{scan?.geometry.dimension&&<QcButton disabled={!!busy} onClick={()=>{setCalPoints(scan.geometry.dimension!.points);setMetres(String(scan.geometry.dimension!.metres));}}>Use suggested dimension: {scan.geometry.dimension.label}</QcButton>}</div><svg className="qc-owner-plan" viewBox={`0 0 ${state.plan.width} ${state.plan.height}`} role="img" aria-label="Roof plan with candidate measurements; select calibration endpoints" onClick={e=>{if(busy)return;const matrix=e.currentTarget.getScreenCTM();if(!matrix)return;const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse());if(p.x<0||p.y<0||p.x>state.plan!.width||p.y>state.plan!.height)return;setCalPoints(old=>old.length===2?[{x:p.x,y:p.y}]:[...old,{x:p.x,y:p.y}]);}}><image href={preview} width={state.plan.width} height={state.plan.height}/>{scan?.geometry.faces.map((f,i)=><polygon key={i} points={f.points.map(p=>`${p.x},${p.y}`).join(' ')} fill="rgba(255,107,53,.16)" stroke="#e45a20" strokeWidth="3" vectorEffect="non-scaling-stroke"/>)}{scan?.geometry.edges.map((edge,i)=><polyline key={i} points={edge.points.map(p=>`${p.x},${p.y}`).join(' ')} fill="none" stroke={edge.kind==='uncertain'?'#be185d':'#0369a1'} strokeWidth="2" vectorEffect="non-scaling-stroke"/>)}{calPoints.map((p,i)=><circle key={i} cx={p.x} cy={p.y} r={Math.max(state.plan!.width,state.plan!.height)/140} fill="#16a34a" stroke="white" strokeWidth="2" vectorEffect="non-scaling-stroke"/>)}{calPoints.length===2&&<line x1={calPoints[0].x} y1={calPoints[0].y} x2={calPoints[1].x} y2={calPoints[1].y} stroke="#16a34a" strokeWidth="3" vectorEffect="non-scaling-stroke"/>}</svg><div className="qc-owner-actions"><label>Actual span (m)<input type="number" min="0.001" step="any" className={input} value={metres} onChange={e=>setMetres(e.target.value)}/></label><QcButton variant="primary" disabled={!!busy||calPoints.length!==2||!Number(metres)} onClick={()=>run('Saving calibration…',async()=>{await mutate(row,'calibrate',{calibration:{points:calPoints,metres:Number(metres)}});await load(row.id);})}>Confirm dimension</QcButton></div><p>{state.calibration?(ss.length?'Calibration saved. Review measured candidates below.':live?'Calibration saved. Start the authorized Image ScanAssist above to generate measurements.':'Calibration saved. No scan has run; AI scanning is unavailable in this environment.'):'No calibrated quantity yet.'}</p>{scan?.geometry.notes.map((n,i)=><p key={i} className="text-sm">• {n}</p>)}</section>}
 {result&&<section className="qc-owner-card"><h2>4. Verify and calculate</h2><p>Candidate quantities only. Comparison uses common calibration, so agreement is not absolute accuracy. Missing features, pitch, openings and scope remain unverified.</p><details><summary>Measurement and material settings</summary><div className="qc-owner-grid"><label>Rescan tolerance (%)<input type="number" step="any" min="0" max="100" className={input} value={tolerance} onChange={e=>setTolerance(e.target.value)}/></label><label>Reason (required above 1%)<input className={input} maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/></label><label>Illustrative waste (%)<input type="number" step="any" min="0" max="100" className={input} value={waste} onChange={e=>setWaste(e.target.value)}/></label></div><QcButton disabled={!!busy} onClick={()=>run('Applying settings…',async()=>{await mutate(row,'settings',{policy:{limitPercent:Number(tolerance),...(reason.trim()?{reason}: {})},waste:Number(waste)});await load(row.id);})}>Apply settings</QcButton></details><div className="qc-owner-table"><table><thead><tr><th>Measurement</th><th>Scan 1</th><th>Scan 2</th><th>Difference</th></tr></thead><tbody>{result.rows.map(r=><tr key={r.label}><td>{r.label}</td><td>{fmt(r.a)}</td><td>{fmt(r.b)}</td><td>{r.within===null?'Not assessed':`${fmt(r.difference)}% · ${r.within?'Within tolerance':'Investigate'}`}</td></tr>)}</tbody></table></div><h3>Material allowance comparison</h3><p>Original conditional gross roof surface: {fmt(result.a.surface)} m²</p><p>With {state.waste}% allowance: {fmt(result.material)} m² (not an order quantity).</p><QcButton disabled={!!busy} onClick={()=>run('Checking pricing libraries…',async()=>setMatches((await request({action:'libraries',id:row.id})).matches))}>Find candidate library items</QcButton>{matches?.map(m=><div key={m.label}><strong>{m.label}</strong>{m.items.length?m.items.map((i,k)=><p key={k}>{i.name} · {i.library} · {i.type}</p>):<p>No simple name match — review missing requirement.</p>}</div>)}{ss.length===2&&<details><summary>Compare native offcuts methods</summary><p>Enter a real product profile and check every face's pitch and water direction. This runs the existing native per-lane and bank-first engines, using scan 1 candidate geometry only. It is not a purchase schedule.</p><div className="qc-owner-grid">{[{label:'Effective cover (mm)',v:cover,set:setCover},{label:'Maximum sheet length (mm)',v:maxLength,set:setMaxLength},{label:'Length increment (mm)',v:increment,set:setIncrement},{label:'Symmetric side allowance (mm)',v:sideLap,set:setSideLap},{label:'End allowance (mm)',v:endAllowance,set:setEndAllowance},{label:'Cut gap (mm)',v:cutGap,set:setCutGap}].map(f=><label key={f.label}>{f.label}<input className={input} type="number" step="any" min="0" value={f.v} onChange={e=>{f.set(e.target.value);setOffcutConfirm(false);setOffcuts(undefined);}}/></label>)}</div>{ss[0].geometry.faces.map((f,i)=><div className="qc-owner-grid" key={i}><strong>Face {i+1} · {f.name}</strong><label>Pitch (°)<input className={input} type="number" min="0" max="75" value={directions[i]?.pitch??(f.pitch===null?'':String(f.pitch))} onChange={e=>{setDirections(old=>({...old,[i]:{pitch:e.target.value,angle:old[i]?.angle??''}}));setOffcutConfirm(false);setOffcuts(undefined);}}/></label><label>Downhill direction on plan<select className={input} value={directions[i]?.angle??''} onChange={e=>{setDirections(old=>({...old,[i]:{pitch:old[i]?.pitch??(f.pitch===null?'':String(f.pitch)),angle:e.target.value}}));setOffcutConfirm(false);setOffcuts(undefined);}}><option value="">Select direction</option>{[0,45,90,135,180,225,270,315].map((a,k)=><option value={a} key={a}>{['Right','Down-right','Down','Down-left','Left','Up-left','Up','Up-right'][k]}</option>)}</select></label></div>)}<label className="qc-owner-check"><input type="checkbox" checked={endForEnd} onChange={e=>{setEndForEnd(e.target.checked);setOffcutConfirm(false);setOffcuts(undefined);}}/> Product permits end-for-end reuse</label><label className="qc-owner-check"><input type="checkbox" checked={offcutConfirm} onChange={e=>setOffcutConfirm(e.target.checked)}/> I have reviewed the face directions, pitch and product assumptions for this conditional calculation.</label><QcButton variant="secondary" disabled={!!busy||!offcutConfirm||!cover||!maxLength||ss[0].geometry.faces.some((f,i)=>!directions[i]?.angle||(directions[i]?.pitch??(f.pitch===null?'':String(f.pitch)))==='')} onClick={()=>run('Calculating native offcuts…',async()=>{const r=await request({action:'offcuts',id:row.id,revision:row.revision,input:{coverMm:Number(cover),maxLengthMm:Number(maxLength),incrementMm:Number(increment),sideLapMm:Number(sideLap),endAllowanceMm:Number(endAllowance),cutGapMm:Number(cutGap),allowEndForEnd:endForEnd,confirmed:true,directions:ss[0].geometry.faces.map((f,i)=>({pitch:Number(directions[i]?.pitch??f.pitch),angle:Number(directions[i]?.angle)}))}});setOffcuts(r.offcuts);})}>Compare material layouts</QcButton>{offcuts?.rows.map(r=><div key={r.mode}><strong>{r.mode}</strong>{r.held?<p>{r.held.join(' · ')}</p>:<p>Gross surface {fmt(r.projectedGross)} m² · supplied cover {fmt(r.suppliedCover)} m² · {fmt(r.lineal)} lineal m · {r.sheets} sheets</p>}</div>)}</details>}<p className="qc-owner-warning">Physical sloping edge lengths, labour, exact product coverage and completeness still require qualified inputs. No pricing or ordering is enabled.</p><label>Review notes / proposed corrections<textarea className={input} rows={3} maxLength={4000} value={note} onChange={e=>setNote(e.target.value)}/></label><div className="qc-owner-actions"><QcButton variant="primary" disabled={!!busy||ss.length!==2||!note.trim()} onClick={()=>run('Recording review…',async()=>{await mutate(row,'review',{note});await load(row.id);})}>Save review notes</QcButton><QcButton disabled={!!busy||!note.trim()} onClick={()=>{setSubject('Correction from '+state.title);setTeaching(note);setTab('teach');run('Loading knowledge…',async()=>setRules((await request({action:'rules'})).rules??[]));}}>Teach from correction</QcButton></div>{state.reviewedAt&&<p role="status">Review notes saved. Quantities remain candidates.</p>}</section>}
 </>}
 </>}</>}
 <QcHostedDialogScope enabled>{picker.modal}</QcHostedDialogScope></div>;
}
