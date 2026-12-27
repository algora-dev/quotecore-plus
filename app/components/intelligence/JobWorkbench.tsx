'use client';
import {Fragment,useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {QcButton} from '../ui/v2/QcButton';
import dynamic from 'next/dynamic';
import {ReviewHeader,ReviewResults,useReviewLayout} from './ReviewResults';
import {coveringEstimateMismatch,ownerConfirmedSubstitution,sheetPlanningIssue} from '@/app/lib/intelligence/roofing/sheet-eligibility';
const loading=()=> <p role="status">Opening review tools…</p>;
const UnifiedRoofReview=dynamic(()=>import('./UnifiedRoofReview').then(m=>m.UnifiedRoofReview),{loading});
const CalibrationEvidence=dynamic(()=>import('./CalibrationEvidence').then(m=>m.CalibrationEvidence),{loading});
const ImageScaleEvidenceReview=dynamic(()=>import('./ImageScaleEvidence').then(m=>m.ImageScaleEvidenceReview),{loading});
const PdfFootprintDrawing=dynamic(()=>import('./ImageScaleEvidence').then(m=>m.PdfFootprintDrawing),{loading});
import {PdfFootprintReview,footprintOverlay,type FootprintPage} from './PdfFootprintReview';
import {JobReadiness} from './JobReadiness';
import {QuoteEditReview} from './QuoteEditReview';
import {JobScopeEditor} from './JobScopeEditor';
import {buildJobReadiness,blocksEstimateApproval} from '@/app/lib/intelligence/owner-pilot/job-readiness';
import type {LinkedWorkspaceSummary} from '@/app/lib/intelligence/owner-pilot/native-workspace';
import type {RoofReviewSelection} from '@/app/lib/intelligence/structured-geometry/roof-review-view';
import {reviewStageForAction,type ReviewStage} from '@/app/lib/intelligence/owner-pilot/review-stages';
const MeasurementGroups=dynamic(()=>import('./MeasurementGroups').then(m=>m.MeasurementGroups),{loading});
const MaterialPlanning=dynamic(()=>import('./MaterialPlanning').then(m=>m.MaterialPlanning),{loading});
import {ImagePitchEditor} from './ImagePitchEditor';
const CalibrationEditor=dynamic(()=>import('./EstimatingAgent').then(m=>m.CalibrationEditor),{loading});
const GroupChooser=dynamic(()=>import('./EstimatingAgent').then(m=>m.GroupChooser),{loading});
const ComponentChoice=dynamic(()=>import('./EstimatingAgent').then(m=>m.ComponentChoice),{loading});
const RoofSkeletonReview=dynamic(()=>import('./RoofSkeletonReview').then(m=>m.RoofSkeletonReview),{loading});
import {PlanarReconstruction} from './GeometryInspection';
import {readRetainedPlanImage,useSharedPlanPreview} from './native-plan-preview';
import {currentAgent,candidateGroups} from '@/app/lib/intelligence/owner-pilot/estimating-agent';
import {canUseSavedRoofImageFallback,heldNativeRoofPage,canRetryNativePdf} from '@/app/lib/intelligence/owner-pilot/agent-intake';
import {currentPageScan,imageScaleTargetId} from '@/app/lib/intelligence/owner-pilot/page-image-binding';
import {currentSourceHash,currentSourceKind} from '@/app/lib/intelligence/owner-pilot/job-sources';
import {calibrationReadyForHandoff} from '@/app/lib/intelligence/owner-pilot/agent-calibration';
import {imageRoofReview,imageScaleEvidenceForState,independentRoofSpan,nativeRoofReview,usesPrintedBar} from '@/app/lib/intelligence/owner-pilot/image-scale-evidence';
import {requirementReview,type RequirementId} from '@/app/lib/intelligence/roofing/requirements';
import {coveringEvidence,coveringReviewAdvice,measurementCompatible,type ProfileFamily} from '@/app/lib/intelligence/roofing/component-vocabulary';
import {requestedRequirements,suggestJobName} from '@/app/lib/intelligence/roofing/intake-scope';
import type {State,Point} from '@/app/lib/intelligence/owner-pilot/core';
import type {CanonicalRoof} from '@/app/lib/intelligence/roofing/canonical-review';
import type {CostPreview} from '@/app/lib/intelligence/roofing/native-cost-review';
import type {ReviewTaskPacket,ReviewTaskActionRequest} from '@/app/lib/intelligence/owner-pilot/review-tasks';

export type JobWorkbenchProps={
 refresh?:()=>void;
 workspaceSlug?:string;state:State;revision:number;busy:boolean;busyMessage?:string;actionError?:string;linkedWorkspace?:LinkedWorkspaceSummary|null;nativeDestination?:{href:string;label:string};advancing?:boolean;live:boolean;defaultAiFallback?:boolean;budget?:{used:number;cap:number|null};workerStatus?:string;
 review:ReviewTaskPacket|null;candidate:CanonicalRoof|null;preview?:CostPreview;reviewed?:boolean;handoffEnabled?:boolean;focusAction?:string;
 command:(action:string,fields?:Record<string,unknown>)=>Promise<unknown>;
 prepare:(mode:'native'|'agent',consent:boolean)=>void;resume:()=>void;pause?:()=>void;openSource:()=>Promise<string>;openPlan:()=>Promise<string>;
 nativeDraft?:ReactNode;initialReviewStage?:ReviewStage;saveForLater?:()=>void;openWorkspace?:(jobName?:string)=>void;openTakeoff?:(jobName?:string)=>void;retryDrawings?:()=>void;completeQuotation?:(fingerprint:string,jobName?:string)=>void;
 onReviewAction:(request:ReviewTaskActionRequest)=>void;onReviewBatch?:(packetFingerprint:string,items:{taskId:string;actionId:string}[])=>void;advanced:()=>void;reviewEstimate:()=>void;confirmReview:(fingerprint:string)=>void;handoff:()=>void;
};
const fmt=(n:number)=>n.toLocaleString(undefined,{maximumFractionDigits:3});
const money=(n:number,currency:string)=>`${currency} ${n.toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2})}`;
const quantityBasis=(basis:string)=>basis==='projected-area'?'plan area · before pitch':basis==='gross-surface'?'roof surface · includes pitch':basis==='modelled-net-surface'?'net roof surface · includes pitch':basis==='physical-length'?'physical length · includes slope':basis==='projected-length'?'plan length · before slope':'source count';
const priceQuantity=(line:CostPreview['lines'][number])=>`${fmt(line.nativeQuantity)} ${line.quantityUnit==='m2'?'m²':line.quantityUnit??line.physical.unit}${line.requiredUnits!=null?` · ${fmt(line.requiredUnits)} units`:''}`;
type Focus='calibrate'|'choose_page'|'choose_group'|'choose_layer'|'edit_geometry'|'edit_scope'|'';
type HubTab='overview'|'calibration'|'plan'|'model'|'materials';
type MaterialsSubTab='list'|'cutlist'|'offcuts';
type PickerItem={id:string;name:string;revision:string|null;collectionId:string|null;collectionName:string;inActiveCollection:boolean;measurementType:string;soldBy:string|null;coverWidthMm:number|null;materialRate:number;labourRate:number;requirement:string|null;family:string|null;conflict?:boolean};
type PickerCatalog={activeCollectionId:string|null;activeCollectionName:string;currency:string;items:PickerItem[]};
const profileDisplay=(p:ProfileFamily|'ambiguous'|null)=>p==='trapezoidal'?'Trapezoidal long run':p==='corrugated'?'Corrugated long run':p==='standing-seam'?'Standing seam':p==='membrane'?'Membrane roofing':p==='tile'?'Roof tile':p==='shingle'?'Shingle roofing':p==='ambiguous'?'Multiple profiles noted':null;

const HUB_TABS:{id:HubTab;step:string;label:string}[]=[
 {id:'overview',step:'',label:'Results'},
 {id:'calibration',step:'1',label:'Calibration'},
 {id:'plan',step:'2',label:'Measurements'},
 {id:'model',step:'3',label:'3D Roof'},
 {id:'materials',step:'4',label:'Materials'},
];

/** Results and estimating tools with shared preview ownership and fast-track
 * Job Space transfer. Every mutation goes through versioned native commands. */
export function JobWorkbench(props:JobWorkbenchProps){
 const {state:s,revision,busy,live,budget}=props,a=currentAgent(s),set=s.jobSources,hash=currentSourceHash(s),kind=currentSourceKind(s),processing=set?.processing;
 const reviewChecksSection=useRef<HTMLDivElement>(null);
 const [actionRequest,setActionRequest]=useState(0);
 const defaultStage:ReviewStage=props.initialReviewStage??'overview';
 const [mode,setMode]=useState<'native'|'agent'>(processing?.mode??(live&&props.defaultAiFallback!==false?'agent':'native')),[consent,setConsent]=useState(props.defaultAiFallback===true),[focus,setFocus]=useState<Focus>(''),[stage,setStage]=useState<ReviewStage>(defaultStage),[materialsTab,setMaterialsTab]=useState<MaterialsSubTab>('list'),[selection,setSelection]=useState<RoofReviewSelection|null>(null),[showPreparation,setShowPreparation]=useState(!props.candidate),[showDrawings,setShowDrawings]=useState(false),[focusRequest,setFocusRequest]=useState(0),[error,setError]=useState(''),[pending,setPending]=useState(false),[ack,setAck]=useState<{fingerprint:string;revision:number;candidate:string}|null>(null),[layer,setLayer]=useState(s.structured?.selectedLayer??''),[page,setPage]=useState(String(s.plan?.page??a?.triage?.selectedPage??''));
 const suggestedName=useMemo(()=>suggestJobName(s.title,s.dossier,s.source?.name),[s.title,s.dossier,s.source?.name]);
 const [jobName,setJobName]=useState(suggestedName);
 const jobNameEdited=useRef(false);
 useEffect(()=>{if(!jobNameEdited.current)setJobName(suggestedName);},[suggestedName]);
 const [scopeRequirement,setScopeRequirement]=useState<string>();
 const [pickerReq,setPickerReq]=useState<RequirementId|null>(null),[pickerQuery,setPickerQuery]=useState(''),[pickerRemember,setPickerRemember]=useState(false),[pickerCatalog,setPickerCatalog]=useState<PickerCatalog|null>(null),[pickerLoading,setPickerLoading]=useState(false);
 const stageSection=useRef<HTMLElement>(null),feedbackSection=useRef<HTMLDivElement>(null),previousStage=useRef(stage);
 const sourceSection=useRef<HTMLDivElement>(null),reviewSection=useRef<HTMLDivElement>(null),focusSection=useRef<HTMLDivElement>(null),estimateSection=useRef<HTMLDivElement>(null),finalSection=useRef<HTMLDivElement>(null);
 const disabled=busy||pending,current=!!a&&a.revision===revision,prepared=current?a.prepared:undefined;
 const candidate=props.candidate?.sourceHash===hash?props.candidate:null,p=s.pdfEvidence?.document;
 const image=kind==='image'||a?.extraction==='image',nativePdf=!image&&p?.sourceHash===hash?p:undefined;
 const sourcePage=s.plan?.page??s.pdfNativePage??a?.page;
 const footprint:FootprintPage|undefined=kind==='pdf'&&p?.sourceHash===hash&&p?.page===(image?sourcePage:s.pdfNativePage??sourcePage)&&p?.footprintProposal
  ?{...p,footprintProposal:p.footprintProposal}:undefined;
 const imageReview=useMemo(()=>image?imageRoofReview(s):null,[s,image]);
 const roofReview=imageReview??(footprint?nativeRoofReview(s,nativePdf?.roofProposal?undefined:s.pdfEvidence?.selection?.ids):null);
 const coverageIssue=roofReview?.coverageIssue;
 const imageOverlay=footprint&&imageReview?.scaleBar&&s.plan?footprintOverlay(footprint,s.plan):null;
 const restricted=!!(footprint?.footprintProposal.scaleRestriction||roofReview?.scaleRestriction);
 const nativeGeometry=!!nativePdf&&(!!nativePdf.roofProposal?.faces.length||!!s.pdfEvidence?.selection?.ids.length||a?.group!=null);
 const footprintOnly=!!footprint&&!candidate&&(image?!currentPageScan(s):!nativeGeometry);
 const drawingPdf=nativePdf??(!imageOverlay&&footprint?p:undefined);
 // Single job-scoped preview owner shared across Calibration and Measurements.
 const sharedPreview=useSharedPlanPreview(drawingPdf,props.openSource,!!drawingPdf&&!focus&&(stage==='calibration'||stage==='plan'));
 const groups=useMemo(()=>nativePdf?candidateGroups(nativePdf):[],[nativePdf]),ids=a&&a.group!==null?groups[a.group]?.ids:undefined;
 const requested=useMemo(()=>requestedRequirements(s.scope),[s.scope]);
 const requirements=useMemo(()=>candidate?requirementReview(candidate,s.roofScopeHistory).filter(r=>requested.has(r.id)||r.applicability==='applicable'||!!prepared?.requirements.some(p=>p.id===r.id)||!requested.size&&!!r.observedQuantity):[],[candidate,s.roofScopeHistory,requested,prepared]);
 const options=a?.componentOptions??prepared?.componentOptions??[],remaining=budget?.cap==null?undefined:Math.max(0,budget.cap-budget.used),agentAvailable=live&&(remaining===undefined||remaining>0);
 const preparedCovering=prepared?.estimate?.lines.find(l=>l.requirement==='covering');
 const evidence=useMemo(()=>coveringEvidence(s),[s]),planProfile=evidence.family;
 const sheetBinding=prepared?.sheetProduct;
 const substitutionConfirmed=ownerConfirmedSubstitution(s,planProfile,sheetBinding);
 const sheetIssue=sheetPlanningIssue(sheetBinding,planProfile,candidate,s);
 const sheet=prepared?.sheetComponent;
 const sheetAvailable=!sheetIssue&&!!candidate&&!!sheet&&sheetBinding?.componentId===sheet.componentId&&sheetBinding.componentRevision===sheet.componentRevision&&
  !!requirements.find(r=>r.id==='covering'&&r.applicability!=='excluded'&&r.quantity?.value)&&(!set||set.primaryId===set.activeId)&&['review','audit'].includes(a?.stage??'');
 const materialComponent=sheetAvailable?sheet:undefined;
 const materialView=sheetAvailable?materialsTab:'list';
 const selectedMode=mode==='agent'&&!agentAvailable?'native':mode,allowed=consent||processing?.mode==='agent'&&processing.consent===true;
 const primaryActive=!set||!!set.primaryId&&set.primaryId===set.activeId;
 const cal=s.pdfEvidence?.agentCalibration,scanCal=s.scanCalibration&&s.scanCalibration.sourceHash===s.source?.hash&&s.scanCalibration.imageHash===s.plan?.hash&&s.scanCalibration.page===s.plan?.page?s.scanCalibration:undefined;
 const scaleReady=!roofReview?.scaleIssue&&(image?!!s.calibration&&!!scanCal&&scanCal.status!=='provisional':nativePdf?calibrationReadyForHandoff(nativePdf,cal,ids)||!cal&&!!s.pdfEvidence?.selection:kind==='dxf'||kind==='ifc');
 const pendingPitch=!!imageReview?.pitchProgress?.pending.length;
 const pendingSurfacePitch=pendingPitch&&(requested.has('covering')||requested.has('underlay')||requested.has('labour'));
 const quantityHold=!!coverageIssue||!!roofReview?.pitchIssue||!!roofReview?.scaleIssue||footprintOnly;
 const provisional=image?scanCal?.status==='provisional':cal?.method==='provisional'||cal?.status==='provisional';
 const packet=props.review?.revision===revision?props.review:null;
 const preview=props.preview?.jobRevision===revision&&props.preview.sourceHash===hash?props.preview:undefined;
 const controls=useReviewLayout(props.workspaceSlug,packet);
 const detailed=controls.layout.depth==='Detailed';
 const oldStock=!!preparedCovering?.materialPurchase&&(!sheetAvailable||provisional||s.agentMaterialPlan?.provisional);
 const profileMismatch=[preparedCovering,preview?.lines.find(l=>l.requirement==='covering')].some(line=>coveringEstimateMismatch(s,planProfile,sheetBinding,line));
 const legacyPricing=oldStock||profileMismatch||!!prepared?.estimate?.lines.some(line=>
   line.labourRate===0&&!a?.componentSelections?.some(c=>c.origin==='owner'&&c.requirement===line.requirement&&c.libraryId===line.componentId&&c.libraryRevision===line.componentRevision&&c.confirmedNoLabour));
 const coveringLine=legacyPricing?undefined:preparedCovering;
 const activeReviewTasks=packet?.tasks.filter(task=>task.status!=='resolved')??[];
 const hasScaleCheck=activeReviewTasks.some(task=>task.kind==='calibration');
 const hasPitchCheck=activeReviewTasks.some(task=>task.id==='geometry:pitch');
 const hasCoverageCheck=activeReviewTasks.some(task=>task.id==='geometry:coverage');
 const hardBlockers=useMemo(()=>(packet?.tasks??[]).filter(blocksEstimateApproval),[packet]);
 const blocking=hardBlockers.length>0||!!packet?.tasks.some(t=>t.status==='held'&&t.priority==='blocker'),hasPrice=!!prepared?.estimate?.lines.length||!!preview?.lines.length||!!(props.reviewed&&s.roofCostReview?.selections.length);
 // Legacy complete review gate (kept strict when legacy confirmReview mode is used)
 const canReviewStrict=!quantityHold&&!pendingSurfacePitch&&!legacyPricing&&current&&a?.stage==='review'&&primaryActive&&!!candidate&&!!packet&&scaleReady&&!provisional&&!blocking&&hasPrice;
 // The review gate controls only the explicit estimate action. Drawing and
 // unassigned measurement drafts do not inherit commercial prerequisites.
 const canCompletePriced=!quantityHold&&!pendingSurfacePitch&&!legacyPricing&&current&&a?.stage==='review'&&primaryActive&&!!candidate&&!!packet&&scaleReady&&!provisional&&!hardBlockers.length&&hasPrice;
 const readiness=buildJobReadiness({revision,packet,agentCurrent:current,agentStage:a?.stage,processing:processing?.status,hasCandidate:!!candidate,hasPrice:hasPrice&&!legacyPricing,scaleReady:!!scaleReady,provisional:!!provisional,primaryActive,reviewed:props.reviewed&&!preview});
 const checked=!!preview&&ack?.fingerprint===preview.fingerprint&&ack.revision===revision&&ack.candidate===(candidate?.inputFingerprint??'');
 const locked=disabled||!!a?.running;
 useEffect(()=>{setFocus('');setSelection(null);setMaterialsTab('list');setPickerReq(null);setStage(props.initialReviewStage??'overview');setLayer(s.structured?.selectedLayer??'');setPage(String(s.plan?.page??a?.triage?.selectedPage??''));setError('');setAck(null);},[set?.activeId,hash]);
 const scroll=(ref:{current:HTMLElement|null})=>{ref.current?.scrollIntoView?.({behavior:'smooth',block:'start'});ref.current?.focus({preventScroll:true});};
 function chooseStage(next:ReviewStage){if(next==='quote'){scroll(finalSection);return;}setStage(next);setFocus('');setFocusRequest(n=>n+1);}
 function navigate(action:string){
  const next=reviewStageForAction(action);
  if(next==='quote')scroll(finalSection);
  else if(next)setStage(next);
  // An image review opens the saved evidence first. Manual tracing is optional.
  if(action==='calibrate'&&(image&&s.source&&s.plan||footprintOnly)){setFocus('');if(stage==='calibration')scroll(stageSection);return;}
  if(action==='edit_geometry'&&footprintOnly){chooseStage('plan');return;}
  if(['calibrate','choose_page','choose_group','choose_layer','edit_geometry','edit_scope'].includes(action)){setFocus(action as Focus);setFocusRequest(n=>n+1);return;}
  setFocus('');
  if(action==='choose_source'||action==='inspect_source'){setShowDrawings(true);setFocusRequest(n=>n+1);return;}
  if(action==='inspect_plan'||action==='inspect_3d'){if(next===stage)scroll(stageSection);setFocusRequest(n=>n+1);return;}
  if(next==='materials')setMaterialsTab('list');
 }
 useEffect(()=>{if(props.focusAction)navigate(props.focusAction);},[props.focusAction]);
 useEffect(()=>{if(focus)scroll(focusSection);},[focus,focusRequest]);
 useEffect(()=>{if(previousStage.current!==stage){previousStage.current=stage;scroll(stageSection);}},[stage]);
 useEffect(()=>{if(error||props.actionError)scroll(feedbackSection);},[error,props.actionError]);
 async function command(action:string,fields:Record<string,unknown>={},close=false){if(disabled)return false;setError('');setPending(true);try{const result=await props.command(action,fields);if(close)setFocus('');return result??true;}catch(e){setError(e instanceof Error?e.message:'This action could not be saved. Current work is retained.');return false;}finally{setPending(false);}}
 function reviewAction(request:ReviewTaskActionRequest){const task=packet?.tasks.find(t=>t.id===request.taskId),action=task?.actions.find(a=>a.id===request.actionId);if(action){if(action.kind==='edit_scope')setScopeRequirement(task?.requirement);navigate(action.kind);}props.onReviewAction(request);}
 const files=set?.files??(hash?[{id:'legacy',name:s.source?.name??s.structured?.source.name??'Current source',kind:kind??'reference',status:'ready',hash,excluded:false,processed:!!candidate,error:undefined}]:[]);
 const registered=files.some(file=>file.status==='ready'&&!file.excluded);
 const retryPdf=current&&!candidate&&(!processing||processing.status==='review')&&canRetryNativePdf(s);
 const needsResume=processing?.status==='paused'||current&&!retryPdf&&a?.stage!=='review'&&a?.stage!=='audit';
 const resumeMode=processing?.mode??a?.mode;
 const pageCount=s.dossier?.sourceHash===hash?s.dossier.pageCount:a?.triage?.pageCount??null,pageNumber=Number(page),pageValid=Number.isInteger(pageNumber)&&pageNumber>=1&&!!pageCount&&pageNumber<=pageCount,retainedPages=[...new Set((s.pageImages??[]).filter(image=>image.sourceHash===hash&&image.status==='ready').map(image=>image.page))].sort((a,b)=>a-b);
 const planAreaM2=candidate?(candidate.quantities.find(q=>q.basis==='projected-area')?.value??candidate.faces.reduce((sum,f)=>sum+f.projected,0)):null;
 const surfaceAreaM2=candidate?(candidate.quantities.find(q=>q.basis==='gross-surface'||q.basis==='modelled-net-surface')?.value??(candidate.faces.every(f=>f.gross!==null)?candidate.faces.reduce((sum,f)=>sum+(f.gross??0),0):null)):null;
 const sheetPurchase=sheetAvailable?coveringLine?.materialPurchase:undefined;
 const activeLines=legacyPricing?[]:preview?.lines??prepared?.estimate?.lines??[];
 const directCost=legacyPricing?null:preview?{amount:preview.costs.direct,currency:preview.currency}:prepared?.estimate?{amount:prepared.estimate.costs.direct,currency:prepared.estimate.currency}:null;
 const pricedReqIds=useMemo(()=>new Set(activeLines.map(l=>l.requirement)),[activeLines]);
 const embeddedLabour=!legacyPricing&&(preview?.costs.labour??prepared?.estimate?.costs.labour??0)>0;
 const unpricedMeasuredRows=useMemo(()=>requirements.filter(r=>(r.id!=='labour'||!embeddedLabour)&&r.applicability!=='excluded'&&!pricedReqIds.has(r.id)&&r.quantity?.value!=null&&r.quantity.value>0),[requirements,pricedReqIds,embeddedLabour]);
 const unmeasuredTodoCount=useMemo(()=>requirements.filter(r=>r.applicability!=='excluded'&&!pricedReqIds.has(r.id)&&(r.quantity?.value==null||r.quantity.value<=0)&&requested.has(r.id)).length,[requirements,pricedReqIds,requested]);
 const pitches=candidate?[...new Set(candidate.faces.map(f=>f.pitch).filter((x):x is number=>x!==null))]:[];
 const pitchLabel=pitches.length===1?`${fmt(pitches[0])}° pitch`:pitches.length>1?`${fmt(Math.min(...pitches))}°–${fmt(Math.max(...pitches))}°`:null;
 const planProfileText=profileDisplay(planProfile);
 const coveringSelection=prepared?.selections.find(c=>c.requirement==='covering');
 const coveringIsBestMatch=!!coveringSelection?.reason?.startsWith('Best match');
 const totalEmbeddedLabour=legacyPricing?0:preview?.costs.labour??prepared?.estimate?.costs.labour??0;
 const totalMaterialCost=preview?.costs.material??prepared?.estimate?.costs.material??0;
 const activeHubTab:HubTab=stage==='quote'?'overview':stage;
 // Some saved PDFs stopped in image preparation with a bound receipt but no
 // accepted scan. The server can recover that geometry without another trace.
 const scaleTarget=imageScaleTargetId(s),retainedScan=currentPageScan(s);
 const detectedScale=image?imageScaleEvidenceForState(s):null;
 const reviewDetectedScale=current&&a.stage==='review'&&detectedScale?.origin==='view-observations'&&scanCal?.status!=='owner-confirmed'&&scanCal?.status!=='verified'&&!!detectedScale.views.some(view=>view.spans.length);
 const quickScale=current&&a.stage==='review'&&a.extraction==='image'&&!!retainedScan&&!!s.source&&!!s.plan&&
  (reviewDetectedScale&&!!imageReview?.canConfirmDetectedScale||!!imageReview?.scaleBar&&!!imageReview.scaleIssue&&!imageReview.printedScaleInUse);
 const footprintRequest=current&&kind==='pdf'&&s.source&&sourcePage&&!footprint&&!retryPdf&&!s.attempts.some(attempt=>attempt.state==='running')&&
  processing?.status!=='running'&&(a.stage==='image'||a.stage==='review')&&(!candidate||coverageIssue)&&!s.pdfEvidence?.selection&&(!s.pdfEvidence?.agentCalibration||image)
  ?{sourceHash:s.source.hash,page:sourcePage}:null;
 const scaleRequest=!footprint&&current&&kind==='pdf'&&s.source&&s.plan&&scaleTarget&&
  (a.stage==='image'||a.stage==='review')&&(!retainedScan||image)&&retainedScan?.scaleEvidence?.origin!=='view-observations'
  ?{sourceHash:s.source.hash,imageHash:s.plan.hash,page:s.plan.page,scanId:scaleTarget,consent:true}:null;
 const scaleAnalysis=scaleRequest&&<section className="qc-intel-spec-banner" aria-label="Find scale evidence on the saved PDF">
  <span>{agentAvailable?
   <>Check page {scaleRequest.page} for scale bars and dimensions with one AI request. {retainedScan?'The roof outline stays the same.':'The saved scan will be checked for a usable roof outline.'}</>:
   'AI scale analysis is unavailable. You can still check the drawing manually.'}</span>
  <QcButton variant="primary" disabled={locked||!agentAvailable} onClick={async()=>{
   if(await command('agent-image-scale-evidence',scaleRequest))chooseStage('calibration');
  }}>Find scale evidence</QcButton>
 </section>;
 const heldPage=current&&!currentPageScan(s)?heldNativeRoofPage(s):null;
 const scanRoofFaces=heldPage&&canUseSavedRoofImageFallback(s)&&<QcButton variant="primary" disabled={locked||!agentAvailable}
  onClick={async()=>{if(await command('agent-saved-roof-fallback',{consent:true},true))chooseStage('calibration');}}>Scan roof faces (1 AI request)</QcButton>;
 const savedRoofFallback=heldPage&&!candidate&&<section className="qc-intel-spec-banner" aria-label="Saved drawing roof recovery">
  <div><strong>Native tools could not measure the roof on page {heldPage}</strong>
   <p>{s.pdfEvidence?.agentCalibration?.method==='owner-points'?'Your dimension is saved. ':''}The drawing is saved. Use the image-assisted scan below or trace the roof in Digital Takeoff.</p>
   {!agentAvailable&&<p>{live?'The workspace AI request allowance is exhausted.':'The AI connection is unavailable.'}</p>}
  </div>
  {scanRoofFaces}
 </section>;
 const linked=props.linkedWorkspace;
 const drawingTools=props.openTakeoff?<QcButton disabled={locked||!registered} onClick={()=>props.openTakeoff!(jobName.trim()||suggestedName)}>Edit in Digital Takeoff</QcButton>:
  linked?.takeoffHref?<a href={linked.takeoffHref} className="qc-button" data-qc-component="C02" data-qc-variant="ghost" data-qc-size="md">Edit in Digital Takeoff</a>:null;
 const footprintRecovery=footprintOnly&&<>
  {scanRoofFaces}
  {drawingTools}
  {heldPage&&!agentAvailable&&<p>{live?'The workspace AI request allowance is exhausted.':'AI scanning is unavailable. You can trace the roof in Digital Takeoff.'}</p>}
 </>;
 const footprintAction=footprintRequest&&<section className="qc-intel-spec-banner" aria-label="Check the saved PDF footprint">
  <span>Check page {footprintRequest.page} for the proposed roof outline, addition and scale bar. This uses the saved PDF and makes no AI request.</span>
  <QcButton variant="primary" disabled={locked} onClick={async()=>{
   if(await command('agent-pdf-footprint',footprintRequest))chooseStage('calibration');
  }}>Check full roof footprint</QcButton>
 </section>;
 const readyFingerprint=preview?.fingerprint??(props.reviewed&&s.roofCostReview?s.roofCostReview.fingerprint:undefined);

 async function openPicker(req:RequirementId){
  if(pickerReq===req){setPickerReq(null);return;}
  setPickerReq(req);setPickerQuery('');setPickerRemember(false);
  if(!pickerCatalog&&!pickerLoading){
   setPickerLoading(true);
   try{
    const res=await props.command('library-picker') as {libraryPicker?:PickerCatalog}|null;
    if(res?.libraryPicker)setPickerCatalog(res.libraryPicker);
   }catch{/* fallback to existing options */}
   finally{setPickerLoading(false);}
  }
 }

 async function applyPickedComponent(req:RequirementId,item:PickerItem){
  if(!item.revision)return;
  const profileFamily=req==='covering'&&planProfile&&planProfile!=='ambiguous'?planProfile:null;
  const ok=await command('agent-select-component',{requirement:req,libraryId:item.id,libraryRevision:item.revision,rememberForBusiness:pickerRemember&&(!profileFamily||profileFamily===item.family),profileFamily,...(item.labourRate===0?{confirmNoLabour:true}:{}),...(profileFamily&&profileFamily!==item.family?{confirmProfile:profileFamily}:{})});
  if(ok){setPickerReq(null);setPickerQuery('');setPickerRemember(false);}
 }

 function approveEstimate(){
  if(!props.completeQuotation||!canCompletePriced||!props.handoffEnabled||locked)return;
  if(!readyFingerprint){props.reviewEstimate();return;}
  props.completeQuotation(readyFingerprint,jobName.trim()||suggestedName);
 }

 return <div className="qc-owner-form" aria-label="Job workbench">
  {(candidate||current&&a?.stage==='review')&&<ReviewHeader controls={controls}/>}
  {activeHubTab==='overview'&&!focus&&footprint&&<PdfFootprintReview page={footprint} awaitingFaces={footprintOnly} actions={<>
   {footprintRecovery}
   <QcButton variant={footprintOnly?'ghost':'primary'} disabled={locked} onClick={()=>chooseStage('calibration')}>Inspect footprint and scale bar</QcButton>

  </>}/>}
  {legacyPricing&&<div className="qc-owner-warning" role="alert">{profileMismatch?coveringReviewAdvice(evidence):'Check the current covering and labour rates before using this saved estimate.'} <QcButton size="sm" disabled={locked} onClick={()=>void command('agent-reprice')}>Refresh prices</QcButton></div>}
  {/* Top KPI Summary Strip */}
  {candidate&&<div className="qc-intel-kpi-strip" aria-label="Measured roof summary">
   <div className="qc-intel-kpi"><strong>{planAreaM2!==null?`${fmt(planAreaM2)} m²`:'—'}</strong><span>{coverageIssue?'Partial plan area (before pitch)':roofReview?.scaleIssue?'Area for review only':'Plan area (before pitch)'}</span></div>
   <div className="qc-intel-kpi"><strong>{roofReview?.pitchIssue?'Pitch unresolved':surfaceAreaM2!==null?`${fmt(surfaceAreaM2)} m²`:'Pending pitch'}</strong><span>{coverageIssue?'Partial surface (incl. pitch)':pendingPitch?'Provisional surface · pitch review':'Roof surface (incl. pitch)'}</span></div>
   <div className="qc-intel-kpi"><strong>{candidate.faces.length} faces · {candidate.edges.length} edges</strong><span>{pitchLabel??'Measured roof geometry'}</span></div>
   {quantityHold?<div className="qc-intel-kpi"><strong>Review required</strong><span>Whole-roof quantities held</span></div>:pendingPitch?
    <div className="qc-intel-kpi"><strong>Check pitches</strong><span>Measurements available in draft</span></div>:
    <div className="qc-intel-kpi"><strong>{directCost?money(directCost.amount,directCost.currency):sheetPurchase?`${sheetPurchase.newSheets} sheets · ${fmt(sheetPurchase.purchasedLinealM)} lm`:'Measured'}</strong><span>{directCost?`${activeLines.length} priced${totalEmbeddedLabour>0?` · incl. ${money(totalEmbeddedLabour,directCost.currency)} labour`:''}`:sheetPurchase?'Sheet purchase plan':'Ready for Job Space'}</span></div>}
  </div>}
  {candidate&&!quantityHold&&(planProfileText||coveringLine)&&<div className="qc-intel-spec-banner" aria-label="Detected roofing specification">
   <span>{planProfileText?<>{evidence.fromScan?'Scan of page '+evidence.page+' indicates':'Plan calls for'} <strong>{planProfileText}</strong>{evidence.matchExisting&&' to match existing'}</>:<>Roof covering</>} {coveringLine?<>→ <strong>{coveringLine.name}</strong> {substitutionConfirmed?<span className="qc-intel-pill" data-tone="warning">Job-only substitution</span>:coveringIsBestMatch&&<span className="qc-intel-pill" data-tone="accent" style={{marginLeft:6}}>Best match</span>}</>:<>→ <span className="qc-intel-pill" data-tone="warning">Select covering product</span></>}{evidence.matchExisting&&<small className="block">Check which areas require new covering before pricing the whole roof.</small>}</span>
   <QcButton size="sm" variant="ghost" disabled={locked} onClick={()=>{chooseStage('materials');setMaterialsTab('list');void openPicker('covering');}}>{coveringLine?'Change covering':'Match covering'}</QcButton>
  </div>}

  {activeHubTab==='overview'&&!focus&&<>{footprintAction}{scaleAnalysis}
   {quickScale&&<ImageScaleEvidenceReview detailed={detailed} state={s} busy={locked} open={props.openPlan} command={command} compact canApply
     planAreaM2={null} onManual={()=>navigate('calibrate')}/>}
   {!hasPitchCheck&&image&&retainedScan&&(!candidate||candidate.faces.some(face=>face.pitch===null))&&
    <section className="qc-intel-spec-banner" aria-label="Roof pitch review">
     <p>{retainedScan.drawingPitches?.length?'Pitch evidence is ready to check.':'Check the roof pitches to calculate sloped area.'}</p>
     <QcButton disabled={locked} onClick={()=>navigate('edit_geometry')}>Review pitches</QcButton>
    </section>}
  </>}
  {retryPdf&&<section className="qc-owner-card" aria-label="Saved PDF recovery">
   <h3>Roof measurements are missing</h3>
   <p>Your PDF is saved. Retry the native measurement tools without uploading it again or using another AI request. Check the roof view and its scale before using any measurements.</p>
   <div className="qc-owner-actions"><QcButton variant="primary" disabled={locked} onClick={()=>void command('agent-retry-native',{},true)}>Retry saved PDF measurements</QcButton></div>
  </section>}
  {coverageIssue&&!hasCoverageCheck&&<div className="qc-owner-warning" role="status"><strong>Partial roof trace</strong><p>{coverageIssue}</p>
   <div className="qc-owner-actions">
    {activeHubTab!=='plan'&&<QcButton disabled={locked} onClick={()=>chooseStage('plan')}>Show the roof outline</QcButton>}

   </div>
  </div>}
  {reviewDetectedScale&&!hasScaleCheck&&!footprint&&activeHubTab!=='calibration'&&!(quickScale&&activeHubTab==='overview')&&<div className="qc-owner-actions">
   <QcButton variant="primary" disabled={locked} onClick={()=>chooseStage('calibration')}>{imageReview?.canConfirmDetectedScale?'Review and use detected scale':'Inspect detected scale'}</QcButton>
  </div>}
  {(!footprintOnly||focus||!['overview','calibration','plan'].includes(activeHubTab))&&savedRoofFallback}
  <div ref={reviewChecksSection} tabIndex={-1}><JobReadiness takeoffAction={drawingTools} readiness={readiness} actionRequest={actionRequest} packet={packet} workspaceSlug={props.workspaceSlug} refresh={props.refresh} openMeasurements={()=>chooseStage('plan')} openPricing={()=>chooseStage('materials')} expanded={detailed} busy={locked} openCalibration={()=>chooseStage('calibration')} onReview={reviewAction} onReviewBatch={props.onReviewBatch} saveForLater={registered?props.saveForLater:undefined} openWorkspace={registered&&props.openWorkspace?()=>props.openWorkspace!(jobName.trim()||suggestedName):undefined}/></div>

  {(error||props.actionError||props.busyMessage||props.nativeDestination)&&<div ref={feedbackSection} tabIndex={-1} className="qc-owner-action-feedback">{(error||props.actionError)&&<p role="alert" className="qc-owner-warning">{error||props.actionError}</p>}{props.busyMessage&&<p role="status" aria-live="polite" className="qc-owner-progress">{props.busyMessage}</p>}{props.nativeDestination&&<p role="status">Your Job Space is ready. <a href={props.nativeDestination.href} className="underline font-semibold">{props.nativeDestination.label} →</a></p>}</div>}

  {(!candidate&&!footprint||processing?.status==='running'||processing?.status==='paused')&&<details className="qc-owner-preparation" open={showPreparation} onToggle={e=>setShowPreparation(e.currentTarget.open)}><summary>{candidate?'Preparation settings':'Prepare this job'}</summary><section className="qc-owner-card" aria-busy={disabled||undefined}>
   <div className="qc-owner-head"><div><h2>Prepare this job</h2></div><QcButton disabled={locked} onClick={props.advanced}>Advanced tools</QcButton></div>
   {!processing||processing.status!=='running'?<><div className="qc-owner-actions"><label className="qc-owner-check"><input type="radio" name="job-preparation-mode" checked={selectedMode==='native'} disabled={locked} onChange={()=>setMode('native')}/>Native tools (fast, no AI calls)</label><label className="qc-owner-check"><input type="radio" name="job-preparation-mode" checked={selectedMode==='agent'} disabled={locked||!agentAvailable} onChange={()=>setMode('agent')}/>Native tools + AI fallback</label></div>
    {!agentAvailable&&<p>{live?'The workspace AI request allowance is exhausted.':'The AI connection is unavailable.'}</p>}
    {selectedMode==='agent'&&!processing?.consent&&<label className="qc-owner-check"><input type="checkbox" checked={allowed} disabled={locked} onChange={e=>setConsent(e.target.checked)}/>Allow an AI scan if native tools can’t measure the roof.</label>}
    <div className="qc-owner-actions">{needsResume?<QcButton variant="primary" disabled={locked||selectedMode==='agent'&&!allowed} onClick={()=>resumeMode!==selectedMode?props.prepare(selectedMode,selectedMode==='agent'&&allowed):props.resume()}>Resume preparation</QcButton>:<QcButton variant="primary" disabled={locked||!files.some(f=>f.status==='ready'&&!f.excluded)||selectedMode==='agent'&&!allowed} onClick={()=>props.prepare(selectedMode,selectedMode==='agent'&&allowed)}>{candidate?'Re-prepare drawings':'Prepare job'}</QcButton>}</div>
   </>:<div className="qc-owner-actions"><p role="status">{processing.message||'Preparing drawings…'}</p>{(props.advancing??busy)?<QcButton disabled={pending||!props.pause&&busy} onClick={()=>props.pause?props.pause():void command('job-pause')}>Pause</QcButton>:<><QcButton variant="primary" disabled={locked} onClick={props.resume}>Resume preparation</QcButton><QcButton disabled={disabled} onClick={()=>void command('job-pause')}>Pause</QcButton></>}</div>}
   {(a?.running||s.attempts.some(attempt=>attempt.state==='running'))&&<QcButton disabled={disabled} onClick={()=>void command(a?.running?'agent-recover':'recover')}>Recover interrupted step</QcButton>}
  </section>
  </details>}

  {candidate&&!quantityHold&&unpricedMeasuredRows.length>0&&<section className="qc-owner-card qc-review-unpriced" aria-label="Measurements without a price">
   <h3>Measured · needs pricing ({unpricedMeasuredRows.length})</h3>
   <div className="qc-owner-actions">{unpricedMeasuredRows.map(row=><QcButton key={row.id} size="sm" disabled={locked}
    onClick={()=>{chooseStage('materials');setMaterialsTab('list');if(row.id!=='labour'&&pickerReq!==row.id)void openPicker(row.id);}}>
    {row.label} · {fmt(row.quantity!.value!)} {row.quantity!.unit==='m2'?'m²':row.quantity!.unit}
   </QcButton>)}</div>
  </section>}

  {/* Summary and the same native review tools at every level of detail. */}
  <section ref={stageSection} tabIndex={-1} className="qc-intel-hub-nav" aria-label="Job views">
   <nav aria-label="Job review views" className="qc-intel-hub-tabs">
    {HUB_TABS.map(item=><button key={item.id} type="button" className={`qc-intel-hub-tab${activeHubTab===item.id?' is-active':''}`} aria-current={activeHubTab===item.id?'page':undefined} onClick={()=>chooseStage(item.id)}>{item.step&&<span className="qc-intel-hub-step" aria-hidden>{item.step}</span>}<span>{item.label}</span></button>)}
   </nav>
   {provisional&&!restricted&&<p className="qc-owner-warning" style={{margin:'8px 0 0'}}>{!image&&cal?`Provisional working scale 1:${fmt(cal.denominator)}`:'Provisional image scale'} — confirm scale in Calibration before importing verified measurements.</p>}
  </section>

  {activeHubTab==='overview'&&!focus&&(candidate||current&&a?.stage==='review')&&<ReviewResults controls={controls} candidate={!!candidate} packet={packet} open={chooseStage} sections={{
   measurements:{summary:requirements.filter(r=>r.quantity?.value!=null&&r.applicability!=='excluded').length+' measured items · '+(candidate?.faces.length??0)+' roof faces',action:'Inspect measurements',
    body:<div className="qc-review-evidence">{requirements.map(row=>{
      const q=row.quantity??row.observedQuantity;
      return <div key={row.id}>
       <strong>{row.label}</strong>
       <span>{q?.value==null?'Not established':fmt(q.value)+' '+(q.unit==='m2'?'m²':q.unit)}{row.applicability==='excluded'?' · excluded':!row.quantity&&q?' · partial':''}</span>
       <small>{q?quantityBasis(q.basis)+' · '+q.features.length+' source features':row.reason}</small>
      </div>;
    })}</div>},
   materials:{summary:activeLines.length+' priced · '+unpricedMeasuredRows.length+' measured without a price'+(sheetAvailable?' · Sheet planning available':''),action:'Review materials',
    body:<div className="qc-review-evidence">
     {activeLines.map(line=><div key={line.requirement}><strong>{line.name}</strong><span>{priceQuantity(line)}</span>
      <small>{money(line.materialCost,directCost?.currency??'NZD')} materials · {money(line.labourCost,directCost?.currency??'NZD')} labour{line.materialPurchase?' · purchased stock':''}</small>
     </div>)}
     {prepared?.held.map((held,i)=><p key={i}>{held.reason}</p>)}
     {!sheetAvailable&&sheetIssue&&<p>{sheetIssue}</p>}
    </div>},
   drawings:{summary:files.length+' source'+(files.length===1?'':'s')+(nativePdf||s.plan?' · Page '+(nativePdf?.page??s.plan?.page):'')+' · '+(scaleReady?(scanCal?.status==='verified'?'Scale verified':'Scale confirmed'):restricted?'Scale restricted':provisional?'Provisional scale':'Scale to confirm'),action:'Check drawing and scale',
    body:<div className="qc-review-evidence">{files.map(file=><div key={file.id}><strong>{file.name}</strong><span>{file.kind.toUpperCase()}</span>
     <small>{file.excluded?'Excluded':!set||file.id===set.primaryId?'Measurement source':'Supporting source'} · {file.status}</small></div>)}
     {nativePdf&&cal&&<p>Scale 1:{fmt(cal.denominator)} · {cal.reason}</p>}
     {image&&scanCal&&<p>{imageReview?.scaleIssue??scanCal.reason}</p>}
     {candidate&&<p>{candidate.locator}</p>}
    </div>},
   quote:{summary:linked?.pricedTransferComplete?'Reviewed estimate applied to the draft.':linked?'Editable Job Space linked.':directCost?'Direct cost '+money(directCost.amount,directCost.currency)+' · Estimate awaits approval.':'Open a draft and finish pricing in Job Space.',action:'Go to quote actions',
    body:<p>{props.reviewed?'Review saved. ':''}{unmeasuredTodoCount} requested items still need a quantity. Unassigned measurements and review notes stay out of the customer quote.</p>},
  }}/>}
  {activeHubTab==='calibration'&&files.length>1&&<details open={detailed||showDrawings} onToggle={e=>setShowDrawings(!detailed&&e.currentTarget.open)}><summary>Job drawings ({files.length})</summary><div ref={sourceSection} tabIndex={-1}><section className="qc-owner-card">{files.map(file=>{const active=set?set.activeId===file.id:true,primary=set?set.primaryId===file.id:true;return <article key={file.id} className="qc-owner-line"><div><strong>{file.name}</strong><p>{file.kind.toUpperCase()}{active?' · viewing':''}{primary?' · measurement source':''}{file.kind==='reference'?' · supporting information only':''}</p></div><div className="qc-owner-actions">{set&&<><QcButton disabled={locked||active||file.excluded||file.status!=='ready'} onClick={()=>void command('file-select',{fileId:file.id})}>View</QcButton><QcButton disabled={locked||primary||file.excluded||file.status!=='ready'||file.kind==='reference'} onClick={()=>void command('file-primary',{fileId:file.id})}>Use for measurements</QcButton></>}</div></article>;})}</section></div></details>}

  {/* Tab 1: Calibration uses the exact page frame that produced each measurement. */}
  {activeHubTab==='calibration'&&!focus&&<>{footprintAction}{scaleAnalysis}</>}
  {footprint&&!focus&&(activeHubTab==='calibration'||activeHubTab==='plan')&&
   <PdfFootprintReview page={footprint} awaitingFaces={footprintOnly} actions={<>
    {footprintRecovery}
    {activeHubTab==='plan'&&imageOverlay&&<QcButton disabled={locked} onClick={()=>chooseStage('calibration')}>Compare footprint and scan</QcButton>}

   </>}>
    {!imageOverlay&&<PdfFootprintDrawing detailed={detailed} page={footprint} preview={sharedPreview}/>}
   </PdfFootprintReview>}
  {nativePdf&&!footprintOnly&&activeHubTab==='calibration'&&!focus&&<div><CalibrationEvidence detailed={detailed} key={`${hash}:${nativePdf.page}`} document={nativePdf} state={s} ids={ids} openSource={props.openSource} sharedPreview={sharedPreview} busy={locked} active onCorrect={()=>navigate('calibrate')}/></div>}
  {activeHubTab==='calibration'&&!focus&&!nativePdf&&(image&&s.source&&s.plan?
   <ImageScaleEvidenceReview detailed={detailed} state={s} busy={locked} open={props.openPlan} command={command} footprint={imageOverlay}
    planAreaM2={candidate?.source==='scan'?planAreaM2:null} canApply={current&&a.extraction==='image'&&a.stage==='review'}
    onManual={()=>{setFocus('calibrate');setFocusRequest(n=>n+1);}}/>:
   <section className="qc-owner-card"><h3>Drawing scale</h3><p>{scaleReady?'Scale confirmed.':image?'Choose a plan image or PDF page to check its scale.':'Open scale calibration below to set a known dimension.'}</p></section>)}
  {(activeHubTab==='calibration'||activeHubTab==='materials')&&!focus&&<div className="qc-owner-actions">{kind==='pdf'&&(!candidate||image)&&<QcButton size="sm" disabled={locked} onClick={()=>navigate('choose_page')}>Change PDF page</QcButton>}{groups.length>1&&<QcButton size="sm" disabled={locked} onClick={()=>navigate('choose_group')}>Choose roof region</QcButton>}{s.structured?.source.format==='dxf'&&<QcButton size="sm" disabled={locked} onClick={()=>navigate('choose_layer')}>Choose CAD layer</QcButton>}<QcButton size="sm" variant="ghost" disabled={locked} onClick={()=>{setScopeRequirement(undefined);navigate('edit_scope');}}>Edit included scope</QcButton></div>}

  {focus&&<div ref={focusSection} tabIndex={-1}>
   <div className="qc-owner-actions"><QcButton disabled={disabled} onClick={()=>setFocus('')}>← Return to review</QcButton></div>
   {focus==='calibrate'&&(image&&s.source&&s.plan?<ImageScaleEditor detailed={detailed} key={`${hash}:${s.plan.hash}:${s.plan.page}:${scanCal?.version??0}`} state={s} busy={locked} open={props.openPlan} save={calibration=>command('agent-image-calibrate',{calibration},true)}/>:nativePdf?<CalibrationEditor detailed={detailed} key={`${hash}:${nativePdf.page}:${cal?.version??0}`} document={nativePdf} state={s} ids={ids} open={props.openSource} busy={locked} save={calibration=>void command('agent-calibrate',{calibration},true)}/>:<p>Upload or select the current plan image or extracted PDF page to set its scale.</p>)}
   {focus==='choose_page'&&<section className="qc-owner-card"><h3>Choose the roof drawing page</h3><p>Select the page containing the roof plan. The selected page is retained with its source identity before image interpretation.</p>{a?.triage&&<p>{a.triage.why||'Automatic page selection needs your review.'} {a.triage.pages.length} of {a.triage.pageCount} pages inspected{a.triage.omittedPages?`; ${a.triage.omittedPages} pages outside that visual inspection`:''}.</p>}{pageCount?<label>PDF page (1–{pageCount})<input className="qc-owner-input" type="number" min="1" max={pageCount} step="1" value={page} disabled={locked} onChange={e=>setPage(e.target.value)}/></label>:<p>Prepare this PDF first to establish its actual page count.</p>}{s.plan&&<p>Page {s.plan.page} is currently active. Choosing another page keeps the retained images, calibration and scan history in this job.</p>}{retainedPages.length>0&&<p>Retained image pages: {retainedPages.join(', ')}. Select a retained page to return to its saved work.</p>}<QcButton variant="primary" disabled={locked||!pageValid} onClick={()=>void command('agent-image-page',{page:pageNumber},true)}>Use this PDF page</QcButton></section>}
   {focus==='choose_group'&&(nativePdf&&groups.length?<GroupChooser document={nativePdf} busy={locked} open={props.openSource} selected={a?.group??null} choose={group=>void command('agent-select-group',{group},true)}/>:<p>No selectable roof groups have been extracted from this source. Inspect the retained drawing or use the existing drawing tools.</p>)}
   {focus==='choose_layer'&&<section className="qc-owner-card"><h3>Choose the source CAD layer</h3><p>Only the selected native layer will supply candidate geometry.</p><label>CAD layer<select className="qc-owner-input" value={layer} disabled={locked} onChange={e=>setLayer(e.target.value)}><option value="">Select a layer</option>{Object.entries(s.structured?.document?.layers??{}).filter(([,count])=>count>0).map(([name,count])=><option key={name} value={name}>{name} · {count} entities</option>)}</select></label><QcButton variant="primary" disabled={locked||!layer} onClick={()=>void command('agent-select-layer',{layer},true)}>Inspect this layer</QcButton></section>}
   {focus==='edit_scope'&&<JobScopeEditor state={s} candidate={candidate} current={current&&primaryActive&&!!prepared} busy={locked} focusRequirement={scopeRequirement} saveRequested={scope=>command('job-scope',{scope},true)} saveDecision={decision=>command('agent-scope-decision',{decision},true)}/> }
   {focus==='edit_geometry'&&(image&&s.source&&s.plan?<ImagePitchEditor state={s} busy={locked} open={props.openPlan} openSource={s.source.kind==='image'?undefined:props.openSource} scanElevations={retainedScan?()=>command('agent-image-pitch-evidence',{
    consent:true,sourceHash:s.source!.hash,imageHash:s.plan!.hash,page:s.plan!.page,scanId:retainedScan.requestId,
   },true):undefined} save={correction=>command('agent-image-pitches',{correction},true)}/>:nativePdf?.roofProposal?<RoofSkeletonReview document={nativePdf} dossier={s.dossier} correction={s.pdfEvidence?.proposalCorrection} calibrationOverride={cal} open={props.openSource} busy={locked} save={correction=>void command('agent-correct',{correction},true)}/>:s.structured?.document?.basis==='planar-linework'?<section className="qc-owner-card"><h3>Reconstruct the selected CAD roof</h3><PlanarReconstruction model={s.structured} busy={locked} save={planes=>void command('agent-model-planes',{planes},true)}/></section>:<section className="qc-owner-card"><h3>Drawing correction</h3><p>Use the existing drawing workspace to correct this source geometry or add the missing source evidence.</p><QcButton disabled={locked} onClick={props.advanced}>Open drawing tools</QcButton></section>)}
  </div>}

  {/* Measurements and 3D share one selection and load only on demand */}
  {!focus&&footprintOnly&&activeHubTab==='model'&&<section className="qc-owner-card"><h3>Roof planes still needed</h3>
   <p>The proposed footprint shows the roof from above. Each face needs its own boundary, pitch and direction before a 3D roof can be shown.</p>
   <div className="qc-owner-actions"><QcButton onClick={()=>chooseStage('plan')}>Inspect the footprint</QcButton></div>
  </section>}
  {!focus&&!footprintOnly&&(activeHubTab==='plan'||activeHubTab==='model')&&<div ref={reviewSection} tabIndex={-1}><UnifiedRoofReview state={s} busy={locked} detailed={detailed} onSwitchToPlan={()=>chooseStage('plan')} adoptDrainage={()=>command('job-adopt-drainage-rule',{approved:true})} saveDownpipeDraft={draft=>command('job-save-downpipe-draft',{draft})} saveJunction={decision=>command('agent-image-junction',{decision})} reviewJunction={agentAvailable&&retainedScan&&s.source&&s.plan&&kind==='pdf'?edgeId=>command('agent-image-junction-evidence',{
   consent:true,sourceHash:s.source!.hash,imageHash:s.plan!.hash,page:s.plan!.page,scanId:retainedScan.requestId,edgeId,
  }):undefined} sourceIdentity={set?.activeId??hash??undefined} openSource={props.openSource} openPlan={props.openPlan} sharedPreview={sharedPreview} reviewMode={activeHubTab==='model'?'3d':'plan'} focusSelection={selection} onSelect={setSelection} focusRequest={focusRequest} onEdit={()=>navigate('edit_geometry')} takeoffHref={linked?.takeoffHref} onOpenTakeoff={props.openTakeoff&&registered?()=>props.openTakeoff!(jobName.trim()||suggestedName):undefined}/></div>}

  {/* Tab 4: Materials Hub (Materials List | Cut List | Offcuts Map) */}
  {activeHubTab==='materials'&&!focus&&<div ref={estimateSection} tabIndex={-1} className="qc-owner-form">
    {!sheetAvailable&&<div>
     {s.agentMaterialSettings&&<p className="qc-owner-warning">Saved sheet settings cannot be used with this selection. <QcButton size="sm" disabled={locked} onClick={()=>void command('agent-material-clear')}>Use measured area instead</QcButton></p>}
     <details open={detailed}><summary>Which planning tools apply?</summary><p>{sheetIssue??'Select the current measurement source and include a measured long-run covering first.'}</p></details>
    </div>}
    {sheetAvailable&&<div role="tablist" aria-label="Materials views" className="qc-intel-subtabs">
    {([['list','Materials list'],['cutlist','Cut list'],['offcuts','Offcuts map']] as const).map(([id,label])=><button key={id} type="button" role="tab" aria-selected={materialView===id} className={`qc-intel-subtab${materialView===id?' is-active':''}`} onClick={()=>setMaterialsTab(id)}>{label}</button>)}
   </div>}
   {sheetAvailable&&materialComponent&&candidate&&<MaterialPlanning key={`${revision}:${hash}:${materialComponent?.componentId??''}:${materialComponent?.componentRevision??''}:${JSON.stringify(s.agentMaterialSettings??null)}`} expanded viewMode={materialView==='list'?'pricing':materialView} onOpenCutList={()=>setMaterialsTab('cutlist')} state={s} component={materialComponent} onSelectCovering={()=>{setMaterialsTab('list');void openPicker('covering');}} loadPreview={async(coverMm,maxLengthMm,useSaved)=>{const res=await props.command('agent-material-preview',{coverMm,maxLengthMm,lengthIncrementMm:1,useSaved:!!useSaved,componentId:materialComponent?.componentId,componentRevision:materialComponent?.componentRevision}) as {previewPlan?:State['agentMaterialPlan'];nativeSvgs?:Record<string,string>;previewStock?:import('@/app/lib/intelligence/roofing/agent-material-settings').AgentStockProfile}|null;return res?{plan:res.previewPlan,nativeSvgs:res.nativeSvgs??{},previewStock:res.previewStock}:undefined;}} busy={locked} current={current&&['audit','review'].includes(a?.stage??'')} save={settings=>command('agent-material-settings',{settings})} clear={()=>command('agent-material-clear')} onSaveProfile={materialComponent?stock=>command('business-preference-save',{scope:'company',approved:true,preference:{kind:'stock',libraryId:materialComponent.componentId,libraryRevision:materialComponent.componentRevision,...stock}}):undefined}/>}
   {materialView==='list'&&<>
    <section className="qc-owner-card">
     <div className="qc-owner-head" style={{alignItems:'center'}}>
      <div><h3>Materials &amp; pricing</h3> {prepared?.estimate&&!legacyPricing?<p><strong>{money(prepared.estimate.costs.direct,prepared.estimate.currency)}</strong> direct cost · Materials {money(totalMaterialCost,prepared.estimate.currency)} · Component labour {money(totalEmbeddedLabour,prepared.estimate.currency)}{provisional?' · provisional scale':''}</p>:<p>Measured quantities appear below. Click <strong>Add / Change</strong> on any line to match a product from your component library.</p>}</div>
      {candidate&&<QcButton size="sm" disabled={locked} onClick={()=>void command('agent-reprice')}>Refresh prices</QcButton>}
     </div>
     {requirements.length>0&&<div className="qc-owner-table"><table><thead><tr><th>Work</th><th>Measured</th><th>Product &amp; cost</th><th>Action</th></tr></thead><tbody>{requirements.map(r=>{
      const q=r.quantity??r.observedQuantity,line=activeLines.find(l=>l.requirement===r.id),held=prepared?.held.find(h=>h.requirement===r.id);
      const sel=prepared?.selections.find(x=>x.requirement===r.id);
      const isBest=!!sel?.reason?.startsWith('Best match');
      const isEmbeddedLabour=r.id==='labour'&&!line&&totalEmbeddedLabour>0;
      const canPick=r.applicability!=='excluded'&&r.id!=='labour'&&r.quantity?.value!=null&&r.quantity.value>0;
      const isPickerOpen=pickerReq===r.id;
      const query=pickerQuery.trim().toLowerCase();
      const filteredItems=(pickerCatalog?.items??[]).filter(item=>{
       if(query&&!item.name.toLowerCase().includes(query)&&!item.collectionName.toLowerCase().includes(query))return false;
       return !item.conflict&&(!item.requirement||item.requirement===r.id)&&measurementCompatible(r.id,item.measurementType);
      }).sort((a,b)=>{
       const sa=(a.inActiveCollection?20:0)+(a.requirement===r.id?10:0)+(r.id==='covering'&&planProfile&&a.family===planProfile?5:0);
       const sb=(b.inActiveCollection?20:0)+(b.requirement===r.id?10:0)+(r.id==='covering'&&planProfile&&b.family===planProfile?5:0);
       return sb-sa||a.name.localeCompare(b.name);
      });
      const canRemember=r.id!=='covering'||planProfile!=='ambiguous'&&(!planProfile||filteredItems.some(item=>item.inActiveCollection&&item.revision&&item.family===planProfile));
      return <Fragment key={r.id}>
       <tr>
        <td><strong>{r.label}</strong></td>
        <td>{q?.value==null?'Not established':`${fmt(q.value)} ${q.unit}`}{q&&<small className="block">{quantityBasis(q.basis)} · {q.features.length} source features</small>}{r.applicability==='excluded'?' · excluded':!r.quantity&&q?(q.basis==='projected-length'?' · projected only':' · partial') :''}</td>
        <td>
         {line?<>
          {line.name} · <strong>{money(line.materialCost+line.labourCost,prepared!.estimate!.currency)}</strong>
          {isBest&&<span className="qc-intel-pill" data-tone="accent" style={{marginLeft:6}}>Best match</span>}
          {line.labourRate===0&&<span className="qc-intel-pill" data-tone="neutral" style={{marginLeft:6}}>Material only · no labour rate</span>}
          <small className="block">{priceQuantity(line)}{line.labourCost>0?` · incl. ${money(line.labourCost,prepared!.estimate!.currency)} labour`:''}</small>
         </>:isEmbeddedLabour?<>
          <span className="qc-intel-pill" data-tone="success">Derived from components</span>
          <small className="block">{money(totalEmbeddedLabour,prepared!.estimate!.currency)} total labour included across matched components</small>
         </>:r.quantity?.value!=null&&r.quantity.value>0&&r.applicability!=='excluded'?<><span className="qc-intel-pill" data-tone="warning">Needs pricing · transfers measured</span>{held&&r.id==='covering'&&<small className="block">{held.reason}</small>}</>:held?.reason??r.reason}
        </td>
        <td>{canPick&&<QcButton size="sm" variant={line?'ghost':'primary'} disabled={locked} onClick={()=>void openPicker(r.id)}>{isPickerOpen?'Close':line?'Change':'+ Add component'}</QcButton>}</td>
       </tr>
       {isPickerOpen&&<tr><td colSpan={4} style={{background:'var(--qc-bg-subtle)',padding:14}}>
        <div className="qc-owner-form" style={{gap:10}}>
         <div className="qc-owner-head" style={{alignItems:'center'}}>
          <strong>Choose component for {r.label}</strong>
          {pickerCatalog&&<small>Active quote library: <strong>{pickerCatalog.activeCollectionName}</strong></small>}
         </div>
         <input type="search" className="qc-owner-input" placeholder="Search your component libraries by name or collection…" value={pickerQuery} onChange={e=>setPickerQuery(e.target.value)} aria-label={`Search components for ${r.label}`}/>
         {canRemember?<label className="qc-owner-check" style={{fontSize:13}}><input type="checkbox" checked={pickerRemember} onChange={e=>setPickerRemember(e.target.checked)}/>Save this company match in Intelligence for future {r.id==='covering'&&planProfile&&planProfile!=='ambiguous'?`${planProfile} roofing`:r.label.toLowerCase()} jobs</label>:
          planProfile!=='ambiguous'&&!pickerLoading&&filteredItems.some(item=>item.inActiveCollection&&item.revision)&&<small>Substitutions apply to this job only.</small>}
         {r.id==='covering'&&planProfile==='ambiguous'&&<p className="qc-owner-warning">Separate mixed roof systems before assigning a whole-roof covering.</p>}
         {pickerLoading?<p role="status">Loading your component libraries…</p>:filteredItems.length===0?<p className="qc-owner-muted">No compatible components matched “{pickerQuery}”.</p>:<div className="qc-intel-picker-list">
          {filteredItems.slice(0,18).map(item=>{
           const substitution=r.id==='covering'&&planProfile&&planProfile!=='ambiguous'&&item.family!==planProfile;
           const materialOnly=item.labourRate===0;
           return <div key={item.id} className="qc-intel-picker-row">
           <div>
            <strong>{item.name}</strong> <small>· {item.collectionName}{item.coverWidthMm?` · ${item.coverWidthMm} mm cover`:''}</small>
            <small className="block">{money(item.materialRate,pickerCatalog?.currency??'NZD')} mat {item.labourRate>0?`· ${money(item.labourRate,pickerCatalog?.currency??'NZD')} lab`:'· Material only (no labour rate)'}</small>
            {substitution&&<small className="block">Different or unverified profile. This change applies to this job only.</small>}
           </div>
           {item.inActiveCollection&&item.revision?<QcButton size="sm" variant="primary" onClick={()=>void applyPickedComponent(r.id,item)} disabled={locked||r.id==='covering'&&planProfile==='ambiguous'}>{substitution?(materialOnly?'Confirm substitution without labour':'Confirm substitution'):materialOnly?'Apply without labour':'Apply'}</QcButton>:<span className="qc-intel-pill" data-tone="neutral" title="Move or copy this component into your active quote library to apply directly">Other library</span>}
          </div>;})}
         </div>}
        </div>
       </td></tr>}
      </Fragment>;
     })}</tbody></table></div>}
     {options.length>0&&<details open={detailed}><summary>Other suggested product options ({options.length})</summary><div className="qc-owner-form" style={{marginTop:8}}>{options.map(option=><ComponentChoice key={`${option.requirement}:${option.items.map(i=>i.revision).join(',')}`} option={option} busy={locked} choose={(requirement,libraryId,libraryRevision)=>void command('agent-select-component',{requirement,libraryId,libraryRevision})}/>)}</div></details>}
    </section>
    {candidate&&<MeasurementGroups detailed={detailed} key={`${hash}:${s.measurementGroups?.revision??0}`} roof={candidate} saved={s.measurementGroups} busy={locked||!current} materialPurchaseActive={!!coveringLine?.materialPurchase} save={change=>command('agent-measurement-groups',{change})}/>}
   </>}
  </div>}

  {/* Persistent Bottom Fast-Track Transfer Bar (Always accessible — bypass any tab) */}
  <div ref={finalSection} tabIndex={-1}>
   <section className="qc-owner-card qc-intel-transfer-bar" aria-label="Save and transfer to Job Space">
    {linked?(()=>{
     const manualWork=(linked.userEditedComponentCount??0)>0||(linked.legacyMeasurementCount??linked.unpricedPlaceholderCount??0)>0;
     const canApprove=canCompletePriced&&!linked.pricedTransferComplete&&!manualWork&&!linked.transferUnavailable;
     const canRetry=(linked.missingMeasurementCount??0)>0;
     const title=linked.transferUnavailable?'Transfer status unavailable':canRetry?'Measurements still to save':
      linked.pricedTransferComplete?'Reviewed estimate applied':'Editable Job Space';
     const detail=linked.transferUnavailable?'Refresh to verify what was saved.':
      manualWork?'Review existing products and edits in Job Space. They will be preserved.':
      linked.pricedTransferComplete?'The priced items are in your draft.':'You can keep working before approving an estimate.';
     const retention=linked.drawingRetention;
     const retentionNeedsAction=retention?.status==='failed'||retention?.status==='needs-plan-image';
     return <>
      <div className="qc-owner-head" style={{alignItems:'center'}}>
       <div>
        <h3>{title}</h3>
        <p>{detail}</p>
        {linked.unassignedCount!==undefined&&<p>{linked.unassignedCount} unassigned · {linked.manualMeasurementCount??0} edited · {linked.heldMeasurementCount??0} held in Intelligence</p>}
        {!!linked.changedMeasurementCount&&<p>{linked.changedMeasurementCount} changed measurements to compare in Job Space. Your saved values are unchanged.</p>}
        {canRetry&&<p>{linked.missingMeasurementCount} measurements need another save. Existing quantities will be preserved.</p>}
       </div>
       <div className="qc-owner-actions">
        {canApprove&&props.completeQuotation&&<QcButton variant="primary" disabled={locked||!props.handoffEnabled} onClick={approveEstimate}>{readyFingerprint?'Approve estimate':'Review estimate'}</QcButton>}
        {canRetry&&props.openWorkspace&&<QcButton disabled={locked} onClick={()=>props.openWorkspace!(jobName.trim()||suggestedName)}>Retry measurements</QcButton>}
        {!props.openWorkspace&&<a href={linked.href} className="qc-button" data-qc-component="C02" data-qc-variant="ghost" data-qc-size="md">View saved Job Space →</a>}

        <a href={linked.customerHref} className="qc-button" data-qc-component="C02" data-qc-variant="ghost" data-qc-size="md">Customer quote</a>
       </div>
      </div>
      <QuoteEditReview key={`${linked.quoteId}:${revision}`} quoteId={linked.quoteId} disabled={locked} command={command}/>
      {retentionNeedsAction&&<div className="qc-owner-warning" role="alert" style={{marginTop:10,display:'flex',alignItems:'center',justifyContent:'space-between',gap:12,flexWrap:'wrap'}}>
       <span>{retention.status==='failed'?(retention.error??'The source drawing could not be verified on this Job Space.'):`Page ${retention.selectedPage} image has not been prepared for Digital Takeoff yet.`}</span>
       {props.retryDrawings&&<QcButton size="sm" variant="primary" disabled={locked} onClick={props.retryDrawings}>Retry drawing copy</QcButton>}
      </div>}
     </>;
    })():<>
     <div className="qc-intel-transfer-top">
      <div className="qc-intel-transfer-name">
       <label>
        <span>Job Space name</span>
        <input className="qc-owner-input" maxLength={120} disabled={locked} value={jobName} onChange={e=>{jobNameEdited.current=true;setJobName(e.target.value);}} placeholder="Enter job address or name"/>
       </label>
      </div>
      <div className="qc-intel-transfer-summary">
       {quantityHold?<strong>Whole-roof quantities held</strong>:pendingSurfacePitch?<strong>Pitch review required</strong>:directCost?<strong>{money(directCost.amount,directCost.currency)}{(unpricedMeasuredRows.length>0||unmeasuredTodoCount>0)&&<span className="qc-intel-pill" data-tone="warning" style={{marginLeft:8}}>Partial estimate</span>}</strong>:<strong>{candidate?'Measurements ready':'Preparation needed'}</strong>}
       {quantityHold?<p>Use the saved drawing in Digital Takeoff to measure the missing areas.</p>:pendingSurfacePitch?<p>Check the pending face pitches before reviewing the estimate.</p>:<p>
        {activeLines.length>0&&<span>{activeLines.length} priced</span>}
        {unpricedMeasuredRows.length>0&&<span>{activeLines.length>0?' · ':''}{unpricedMeasuredRows.length} measured (Needs pricing)</span>}
        {unmeasuredTodoCount>0&&<span>{(activeLines.length>0||unpricedMeasuredRows.length>0)?' · ':''}{unmeasuredTodoCount} to finish in Job Space</span>}
        {activeLines.length===0&&unpricedMeasuredRows.length===0&&unmeasuredTodoCount===0&&<span>Transfer extracted measurements and plans into an editable QuoteCore+ Job Space.</span>}
       </p>}
      </div>
     </div>

     {!primaryActive&&<p className="qc-owner-warning" style={{margin:0}}>Return to the measurement source before preparing its final review.</p>}
     {!scaleReady&&!hasScaleCheck&&<p className="qc-owner-warning" style={{margin:0}}>{restricted?'The printed scale is for comparison only. Use an independent real dimension for takeoff.':'Confirm drawing scale in Calibration before importing measured quantities.'}</p>}
     {hardBlockers.length>0&&<QcButton variant="secondary" disabled={locked} onClick={()=>{setActionRequest(value=>value+1);scroll(reviewChecksSection);}}>Review {hardBlockers.length} approval {hardBlockers.length===1?'check':'checks'}</QcButton>}

     <div className="qc-owner-actions" style={{justifyContent:'space-between'}}>
      <div className="qc-owner-actions">
       {props.completeQuotation?<>

        {hasPrice&&<QcButton variant="primary" disabled={locked||!canCompletePriced||!props.handoffEnabled} onClick={approveEstimate}>
         {readyFingerprint?'Approve estimate':'Review estimate'}
        </QcButton>}
       </>:<>
        {/* Legacy explicit confirmation flow retained for non-completeQuotation callers */}
        {props.reviewed&&!preview?<><QcButton variant="primary" disabled={locked||!props.handoffEnabled||!canReviewStrict} onClick={props.handoff}>Continue to native draft</QcButton><QcButton disabled={locked||!canReviewStrict} onClick={props.reviewEstimate}>Refresh prices</QcButton></>:<><QcButton variant="primary" disabled={locked||!canReviewStrict} onClick={props.reviewEstimate}>Prepare final review</QcButton>{preview&&<><label className="qc-owner-check"><input type="checkbox" checked={checked} disabled={locked||!canReviewStrict} onChange={e=>setAck(e.target.checked?{fingerprint:preview.fingerprint,revision,candidate:candidate?.inputFingerprint??''}:null)}/>I reviewed the source drawing, calibration, included scope, quantities, component choices and unresolved items shown here.</label><QcButton variant="primary" disabled={locked||!checked||!canReviewStrict} onClick={()=>props.confirmReview(preview.fingerprint)}>Save this review</QcButton></>}</>}
       </>}
      </div>
      {activeLines.length>0&&<details open={detailed} style={{fontSize:13}}><summary style={{padding:0}}>Preview {activeLines.length} priced lines</summary><div className="qc-owner-table" style={{marginTop:10}}><table><thead><tr><th>Item</th><th>Measured</th><th>Order / price basis</th><th>Direct cost</th></tr></thead><tbody>{activeLines.map((line,i)=><tr key={`${line.requirement}:${i}`}><td>{line.name}</td><td>{line.physical.value===null?'—':`${fmt(line.physical.value)} ${line.physical.unit}`}</td><td>{priceQuantity(line)}</td><td>{money(line.materialCost+line.labourCost,(preview?.currency??prepared?.estimate?.currency)??'NZD')}</td></tr>)}</tbody></table></div></details>}
     </div>
    </>}
   </section>
   {props.nativeDraft}
  </div>
 </div>;
}

/** Owner-selected pixel endpoints in the exact retained image. The existing
 * server calibration engine applies the real span to all measurements. */
function ImageScaleEditor({state,busy,open,save,detailed}:{state:State;busy:boolean;detailed:boolean;open:()=>Promise<string>;save:(calibration:Record<string,unknown>)=>Promise<unknown>}){
 const plan=state.plan!,source=state.source!,[image,setImage]=useState(''),[error,setError]=useState(''),[points,setPoints]=useState<Point[]>([]),[metres,setMetres]=useState(''),[confirmed,setConfirmed]=useState(false),openRef=useRef(open);openRef.current=open;
 const review=useMemo(()=>imageRoofReview(state),[state]);
 const restricted=!!review.scaleRestriction;
 const printedBar=restricted&&usesPrintedBar(points,review.scaleBar);
 const [evidence,setEvidence]=useState(''),scan=currentPageScan(state);
 const independentReady=!restricted||!!(scan&&evidence.trim()&&independentRoofSpan(state,points,review.scaleBar));
 useEffect(()=>{const controller=new AbortController();let url='';void(async()=>{try{const blob=await readRetainedPlanImage(await openRef.current(),plan,controller.signal);if(!controller.signal.aborted){url=URL.createObjectURL(blob);setImage(url);}}catch{if(!controller.signal.aborted)setError('Retained image preview unavailable. Reopen the source or enter the exact image endpoints below.');}})();return()=>{controller.abort();if(url)URL.revokeObjectURL(url);};},[source.hash,plan.hash,plan.page,plan.width,plan.height]);
 const distance=points.length===2?Math.hypot(points[1].x-points[0].x,points[1].y-points[0].y):0,valid=!printedBar&&points.length===2&&points.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.x>=0&&p.y>=0&&p.x<=plan.width&&p.y<=plan.height)&&distance>=10&&Number(metres)>=.001&&Number(metres)<=10000;
 const edit=(index:number,axis:'x'|'y',value:string)=>{setConfirmed(false);setPoints(old=>{const next=old.length===2?old.map(p=>({...p})):[{x:NaN,y:NaN},{x:NaN,y:NaN}];next[index][axis]=value.trim()?Number(value):NaN;return next;});};
 return <section className="qc-owner-card"><h3>Set the image scale</h3>
  {restricted?<p className="qc-owner-warning">Use an independent dimension from a site measurement or a verified dimensioned drawing. Select the same two points on this roof and enter the measured length. This updates the scanned faces only. The PDF footprint remains conditional.</p>:
   <p>Select both ends of a labelled dimension on this retained image, then enter its real length. Every source measurement will recalculate from these points. No pixel density or guessed paper scale is used.</p>}
  {error&&<p role="status">{error}</p>}
  {image&&<svg className="qc-owner-plan" role="img" aria-label="Retained image: select two known-dimension endpoints" viewBox={`0 0 ${plan.width} ${plan.height}`} onClick={e=>{if(busy)return;const matrix=e.currentTarget.getScreenCTM();if(!matrix)return;const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse());if(p.x<0||p.y<0||p.x>plan.width||p.y>plan.height)return;setConfirmed(false);setPoints(old=>old.length===2?[{x:p.x,y:p.y}]:[...old,{x:p.x,y:p.y}]);}}><image href={image} width={plan.width} height={plan.height}/>{points.length===2&&points.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y))&&<line x1={points[0].x} y1={points[0].y} x2={points[1].x} y2={points[1].y} stroke="#ea580c" strokeWidth={3} vectorEffect="non-scaling-stroke"/>}{points.filter(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)).map((p,i)=><circle key={i} cx={p.x} cy={p.y} r={Math.max(plan.width,plan.height)/150} fill="#ea580c" stroke="#fff" vectorEffect="non-scaling-stroke"/>)}</svg>}
  <p>{points.length===2&&Number.isFinite(distance)?'Two endpoints selected.':'Choose two endpoints.'}{points.length===2&&Number.isFinite(distance)&&distance<10?' Choose a longer span for a reliable calibration.':''}</p><label>Real length (metres)<input className="qc-owner-input" type="number" min=".001" max="10000" step="any" value={metres} disabled={busy} onChange={e=>{setMetres(e.target.value);setConfirmed(false);}}/></label>
  <details open={detailed}><summary>Enter exact image coordinates</summary><p>Coordinates use the retained image's top-left origin. Width {plan.width} px; height {plan.height} px.</p><div className="qc-owner-grid">{[0,1].flatMap(i=>(['x','y'] as const).map(axis=><label key={`${i}:${axis}`}>Point {i+1} {axis.toUpperCase()}<input className="qc-owner-input" type="number" min="0" max={axis==='x'?plan.width:plan.height} step="any" disabled={busy} value={Number.isFinite(points[i]?.[axis])?points[i][axis]:''} onChange={e=>edit(i,axis,e.target.value)}/></label>))}</div></details>
  {printedBar&&<p role="alert" className="qc-owner-warning">These endpoints are on the printed bar. Choose a measured dimension on the roof itself.</p>}
  {restricted&&<label>Independent dimension source<input className="qc-owner-input" maxLength={500} value={evidence} disabled={busy} onChange={e=>{setEvidence(e.target.value);setConfirmed(false);}} placeholder="For example, on-site eave measurement"/></label>}
  {restricted&&points.length===2&&!printedBar&&!independentRoofSpan(state,points,review.scaleBar)&&<p role="alert">Select both points on or next to the same roof outline.</p>}
  <label className="qc-owner-check"><input type="checkbox" checked={confirmed} disabled={busy||!valid||!independentReady} onChange={e=>setConfirmed(e.target.checked)}/>{restricted?'I verified this real dimension independently of the printed scale bar.':'I checked these endpoints and the real dimension against this source image.'}</label><div className="qc-owner-actions"><QcButton disabled={busy} onClick={()=>{setPoints([]);setConfirmed(false);}}>Clear endpoints</QcButton><QcButton variant="primary" disabled={busy||!valid||!independentReady||!confirmed} onClick={()=>void save({sourceHash:source.hash,imageHash:plan.hash,page:plan.page,points,metres:Number(metres),confirmed:true,...(restricted?{scanId:scan?.requestId,independentEvidence:evidence.trim()}:{})})}>Apply image scale and recalculate</QcButton></div>
 </section>;
}
