'use client';
import {Fragment,useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import dynamic from 'next/dynamic';
import {QcButton} from '../ui/v2/QcButton';
const tabLoader=()=> <div className="qc-owner-card"><p role="status" className="qc-owner-muted">Loading view…</p></div>;
const UnifiedRoofReview=dynamic(()=>import('./UnifiedRoofReview').then(m=>m.UnifiedRoofReview),{loading:tabLoader});
const CalibrationEvidence=dynamic(()=>import('./CalibrationEvidence').then(m=>m.CalibrationEvidence),{loading:tabLoader});
import {JobReadiness} from './JobReadiness';
import {JobScopeEditor} from './JobScopeEditor';
import {buildJobReadiness,isHardTransferBlocker} from '@/app/lib/intelligence/owner-pilot/job-readiness';
import type {LinkedWorkspaceSummary} from '@/app/lib/intelligence/owner-pilot/native-workspace';
import type {RoofReviewSelection} from '@/app/lib/intelligence/structured-geometry/roof-review-view';
import {reviewStageForAction,type ReviewStage} from '@/app/lib/intelligence/owner-pilot/review-stages';
const MeasurementGroups=dynamic(()=>import('./MeasurementGroups').then(m=>m.MeasurementGroups),{loading:tabLoader});
const MaterialPlanning=dynamic(()=>import('./MaterialPlanning').then(m=>m.MaterialPlanning),{loading:tabLoader});
import {ImagePitchEditor} from './ImagePitchEditor';
const CalibrationEditor=dynamic(()=>import('./EstimatingAgent').then(m=>m.CalibrationEditor),{loading:tabLoader});
const GroupChooser=dynamic(()=>import('./EstimatingAgent').then(m=>m.GroupChooser),{loading:tabLoader});
const ComponentChoice=dynamic(()=>import('./EstimatingAgent').then(m=>m.ComponentChoice),{loading:tabLoader});
const RoofSkeletonReview=dynamic(()=>import('./RoofSkeletonReview').then(m=>m.RoofSkeletonReview),{loading:tabLoader});
import {PlanarReconstruction} from './GeometryInspection';
import {readRetainedPlanImage,useSharedPlanPreview} from './native-plan-preview';
import {currentAgent,candidateGroups} from '@/app/lib/intelligence/owner-pilot/estimating-agent';
import {canRetryNativePdf} from '@/app/lib/intelligence/owner-pilot/agent-intake';
import {currentSourceHash,currentSourceKind} from '@/app/lib/intelligence/owner-pilot/job-sources';
import {calibrationReadyForHandoff} from '@/app/lib/intelligence/owner-pilot/agent-calibration';
import {requirementReview,type RequirementId} from '@/app/lib/intelligence/roofing/requirements';
import {coveringProfileEvidence,measurementCompatible,type ProfileFamily} from '@/app/lib/intelligence/roofing/component-vocabulary';
import {requestedRequirements,suggestJobName} from '@/app/lib/intelligence/roofing/intake-scope';
import type {State,Point} from '@/app/lib/intelligence/owner-pilot/core';
import type {CanonicalRoof} from '@/app/lib/intelligence/roofing/canonical-review';
import type {CostPreview} from '@/app/lib/intelligence/roofing/native-cost-review';
import type {ReviewTaskPacket,ReviewTaskActionRequest} from '@/app/lib/intelligence/owner-pilot/review-tasks';

export type JobWorkbenchProps={
 state:State;revision:number;busy:boolean;busyMessage?:string;actionError?:string;linkedWorkspace?:LinkedWorkspaceSummary|null;nativeDestination?:{href:string;label:string};advancing?:boolean;live:boolean;budget?:{used:number;cap:number};workerStatus?:string;
 review:ReviewTaskPacket|null;candidate:CanonicalRoof|null;preview?:CostPreview;reviewed?:boolean;handoffEnabled?:boolean;focusAction?:string;
 command:(action:string,fields?:Record<string,unknown>)=>Promise<unknown>;
 prepare:(mode:'native'|'agent',consent:boolean)=>void;resume:()=>void;pause?:()=>void;openSource:()=>Promise<string>;openPlan:()=>Promise<string>;
 nativeDraft?:ReactNode;initialReviewStage?:ReviewStage;openWorkspace?:(jobName?:string)=>void;openTakeoff?:(jobName?:string)=>void;retryDrawings?:()=>void;completeQuotation?:(fingerprint:string,jobName?:string)=>void;
 onReviewAction:(request:ReviewTaskActionRequest)=>void;onReviewBatch?:(packetFingerprint:string,items:{taskId:string;actionId:string}[])=>void;advanced:()=>void;reviewEstimate:()=>void;confirmReview:(fingerprint:string)=>void;handoff:()=>void;
};
const fmt=(n:number)=>n.toLocaleString(undefined,{maximumFractionDigits:3});
const money=(n:number,currency:string)=>`${currency} ${n.toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2})}`;
const quantityBasis=(basis:string)=>basis==='projected-area'?'plan area · before pitch':basis==='gross-surface'?'roof surface · includes pitch':basis==='modelled-net-surface'?'net roof surface · includes pitch':basis==='physical-length'?'physical length · includes slope':basis==='projected-length'?'plan length · before slope':'source count';
const priceQuantity=(line:CostPreview['lines'][number])=>`${fmt(line.nativeQuantity)} ${line.quantityUnit==='m2'?'m²':line.quantityUnit??line.physical.unit}${line.requiredUnits!=null?` · ${fmt(line.requiredUnits)} units`:''}`;
type Focus='calibrate'|'choose_page'|'choose_group'|'choose_layer'|'edit_geometry'|'edit_scope'|'';
type HubTab='calibration'|'plan'|'model'|'materials';
type MaterialsSubTab='list'|'cutlist'|'offcuts';
type PickerItem={id:string;name:string;revision:string|null;collectionId:string|null;collectionName:string;inActiveCollection:boolean;measurementType:string;soldBy:string|null;coverWidthMm:number|null;materialRate:number;labourRate:number;requirement:string|null;family:string|null};
type PickerCatalog={activeCollectionId:string|null;activeCollectionName:string;currency:string;items:PickerItem[]};
const profileDisplay=(p:ProfileFamily|'ambiguous'|null)=>p==='trapezoidal'?'Trapezoidal long run':p==='corrugated'?'Corrugated long run':p==='standing-seam'?'Standing seam':p==='membrane'?'Membrane roofing':p==='tile'?'Roof tile':p==='shingle'?'Shingle roofing':p==='ambiguous'?'Multiple profiles noted':null;

const HUB_TABS:{id:HubTab;step:string;label:string}[]=[
 {id:'calibration',step:'1',label:'Calibration'},
 {id:'plan',step:'2',label:'Measurements'},
 {id:'model',step:'3',label:'3D Roof'},
 {id:'materials',step:'4',label:'Materials'},
];

/** Unified 4-tab estimating hub with shared preview ownership and fast-track
 * Job Space transfer. Every mutation goes through versioned native commands. */
export function JobWorkbench(props:JobWorkbenchProps){
 const {state:s,revision,busy,live,budget}=props,a=currentAgent(s),set=s.jobSources,hash=currentSourceHash(s),kind=currentSourceKind(s),processing=set?.processing;
 const defaultStage:ReviewStage=props.initialReviewStage??'calibration';
 const [mode,setMode]=useState<'native'|'agent'>(processing?.mode??(live?'agent':'native')),[consent,setConsent]=useState(false),[focus,setFocus]=useState<Focus>(''),[stage,setStage]=useState<ReviewStage>(defaultStage),[materialsTab,setMaterialsTab]=useState<MaterialsSubTab>('list'),[selection,setSelection]=useState<RoofReviewSelection|null>(null),[showPreparation,setShowPreparation]=useState(!props.candidate),[showDrawings,setShowDrawings]=useState(false),[focusRequest,setFocusRequest]=useState(0),[error,setError]=useState(''),[pending,setPending]=useState(false),[ack,setAck]=useState<{fingerprint:string;revision:number;candidate:string}|null>(null),[layer,setLayer]=useState(s.structured?.selectedLayer??''),[page,setPage]=useState(String(s.plan?.page??a?.triage?.selectedPage??''));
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
 // Single job-scoped preview owner shared across Calibration and Measurements.
 const sharedPreview=useSharedPlanPreview(nativePdf,props.openSource,!!nativePdf);
 const groups=useMemo(()=>nativePdf?candidateGroups(nativePdf):[],[nativePdf]),ids=a&&a.group!==null?groups[a.group]?.ids:undefined;
 const requested=useMemo(()=>requestedRequirements(s.scope),[s.scope]);
 const requirements=useMemo(()=>candidate?requirementReview(candidate,s.roofScopeHistory).filter(r=>requested.has(r.id)||r.applicability==='applicable'||!!prepared?.requirements.some(p=>p.id===r.id)||!requested.size&&!!r.observedQuantity):[],[candidate,s.roofScopeHistory,requested,prepared]);
 const options=a?.componentOptions??prepared?.componentOptions??[],remaining=budget?Math.max(0,budget.cap-budget.used):undefined,agentAvailable=live&&(remaining===undefined||remaining>0);
 const coveringLine=prepared?.estimate?.lines.find(l=>l.requirement==='covering'),selectedCovering=prepared?.selections.find(c=>c.requirement==='covering')??a?.componentSelections?.find(c=>c.requirement==='covering');
 const selectedCoveringOption=options.find(o=>o.requirement==='covering')?.items.find(i=>i.id===selectedCovering?.libraryId&&i.revision===selectedCovering.libraryRevision);
 const materialComponent=coveringLine??prepared?.sheetComponent??(selectedCovering?{componentId:selectedCovering.libraryId,componentRevision:selectedCovering.libraryRevision,name:selectedCoveringOption?.name??'Selected sheet roofing component'}:s.agentMaterialSettings?{componentId:s.agentMaterialSettings.componentId,componentRevision:s.agentMaterialSettings.componentRevision,name:'Selected sheet roofing component'}:undefined);
 const selectedMode=mode==='agent'&&!agentAvailable?'native':mode,allowed=consent||processing?.mode==='agent'&&processing.consent===true;
 const primaryActive=!set||!!set.primaryId&&set.primaryId===set.activeId;
 const cal=s.pdfEvidence?.agentCalibration,scanCal=s.scanCalibration;
 const scaleReady=image?!!s.calibration&&!!scanCal&&scanCal.status!=='provisional'&&scanCal.sourceHash===s.source?.hash&&scanCal.imageHash===s.plan?.hash&&scanCal.page===s.plan?.page:nativePdf?calibrationReadyForHandoff(nativePdf,cal,ids)||!cal&&!!s.pdfEvidence?.selection:kind==='dxf'||kind==='ifc';
 const provisional=image?scanCal?.status==='provisional':cal?.method==='provisional'||cal?.status==='provisional';
 const packet=props.review?.revision===revision?props.review:null;
 const preview=props.preview?.jobRevision===revision&&props.preview.sourceHash===hash?props.preview:undefined;
 const hardBlockers=useMemo(()=>(packet?.tasks??[]).filter(isHardTransferBlocker),[packet]);
 const blocking=!!packet?.tasks.some(t=>t.status==='held'&&t.priority==='blocker'),hasPrice=!!prepared?.estimate?.lines.length||!!preview?.lines.length;
 // Legacy complete review gate (kept strict when legacy confirmReview mode is used)
 const canReviewStrict=current&&a?.stage==='review'&&primaryActive&&!!candidate&&!!packet&&scaleReady&&!provisional&&!blocking&&hasPrice;
 // Safe partial transfer gate: allows transfer whenever scale/geometry/pricing have no hard technical blocker.
 const canTransferMeasured=current&&a?.stage==='review'&&primaryActive&&!!candidate&&!!packet&&scaleReady&&!provisional&&!hardBlockers.length;
 const canCompletePriced=canTransferMeasured&&hasPrice;
 const readiness=buildJobReadiness({revision,packet,agentCurrent:current,agentStage:a?.stage,processing:processing?.status,hasCandidate:!!candidate,hasPrice,scaleReady:!!scaleReady,provisional:!!provisional,primaryActive,reviewed:props.reviewed&&!preview});
 const checked=!!preview&&ack?.fingerprint===preview.fingerprint&&ack.revision===revision&&ack.candidate===(candidate?.inputFingerprint??'');
 const locked=disabled||!!a?.running;
 useEffect(()=>{setFocus('');setSelection(null);setStage(props.initialReviewStage??'calibration');setLayer(s.structured?.selectedLayer??'');setPage(String(s.plan?.page??a?.triage?.selectedPage??''));setError('');setAck(null);},[set?.activeId,hash]);
 const scroll=(ref:{current:HTMLElement|null})=>{ref.current?.scrollIntoView?.({behavior:'smooth',block:'start'});ref.current?.focus({preventScroll:true});};
 function chooseStage(next:ReviewStage){setStage(next);setFocus('');setFocusRequest(n=>n+1);}
 function navigate(action:string){
  const next=reviewStageForAction(action);
  if(next==='quote')setStage('calibration');
  else if(next)setStage(next);
  if(['calibrate','choose_page','choose_group','choose_layer','edit_geometry','edit_scope'].includes(action)){setFocus(action as Focus);setFocusRequest(n=>n+1);return;}
  setFocus('');
  if(action==='choose_source'||action==='inspect_source'){setShowDrawings(true);setFocusRequest(n=>n+1);return;}
  if(action==='inspect_plan'||action==='inspect_3d'){setFocusRequest(n=>n+1);return;}
  if(action==='review_estimate')scroll(finalSection);
 }
 useEffect(()=>{if(props.focusAction)navigate(props.focusAction);},[props.focusAction]);
 useEffect(()=>{if(focus)scroll(focusSection);},[focus,focusRequest]);
 useEffect(()=>{if(previousStage.current!==stage){previousStage.current=stage;scroll(stageSection);}},[stage]);
 useEffect(()=>{if(error||props.actionError)scroll(feedbackSection);},[error,props.actionError]);
 async function command(action:string,fields:Record<string,unknown>={},close=false){if(disabled)return false;setError('');setPending(true);try{const result=await props.command(action,fields);if(close)setFocus('');return result??true;}catch(e){setError(e instanceof Error?e.message:'This action could not be saved. Current work is retained.');return false;}finally{setPending(false);}}
 function reviewAction(request:ReviewTaskActionRequest){const task=packet?.tasks.find(t=>t.id===request.taskId),action=task?.actions.find(a=>a.id===request.actionId);if(action){if(action.kind==='edit_scope')setScopeRequirement(task?.requirement);navigate(action.kind);}props.onReviewAction(request);}
 const files=set?.files??(hash?[{id:'legacy',name:s.source?.name??s.structured?.source.name??'Current source',kind:kind??'reference',status:'ready',hash,excluded:false,processed:!!candidate,error:undefined}]:[]);
 const retryPdf=current&&!candidate&&(!processing||processing.status==='review')&&canRetryNativePdf(s);
 const needsResume=processing?.status==='paused'||current&&!retryPdf&&a?.stage!=='review'&&a?.stage!=='audit';
 const resumeMode=processing?.mode??a?.mode;
 const pageCount=s.dossier?.sourceHash===hash?s.dossier.pageCount:a?.triage?.pageCount??null,pageNumber=Number(page),pageValid=Number.isInteger(pageNumber)&&pageNumber>=1&&!!pageCount&&pageNumber<=pageCount,retainedPages=[...new Set((s.pageImages??[]).filter(image=>image.sourceHash===hash&&image.status==='ready').map(image=>image.page))].sort((a,b)=>a-b);
 const planAreaM2=candidate?(candidate.quantities.find(q=>q.basis==='projected-area')?.value??candidate.faces.reduce((sum,f)=>sum+f.projected,0)):null;
 const surfaceAreaM2=candidate?(candidate.quantities.find(q=>q.basis==='gross-surface'||q.basis==='modelled-net-surface')?.value??(candidate.faces.every(f=>f.gross!==null)?candidate.faces.reduce((sum,f)=>sum+(f.gross??0),0):null)):null;
 const sheetPurchase=s.agentMaterialPlan?.status==='prepared'?s.agentMaterialPlan.purchase:undefined;
 const activeLines=preview?.lines??prepared?.estimate?.lines??[];
 const directCost=preview?{amount:preview.costs.direct,currency:preview.currency}:prepared?.estimate?{amount:prepared.estimate.costs.direct,currency:prepared.estimate.currency}:null;
 const pricedReqIds=useMemo(()=>new Set(activeLines.map(l=>l.requirement)),[activeLines]);
 const unpricedMeasuredRows=useMemo(()=>requirements.filter(r=>r.applicability!=='excluded'&&!pricedReqIds.has(r.id)&&r.quantity?.value!=null&&r.quantity.value>0),[requirements,pricedReqIds]);
 const unmeasuredTodoCount=useMemo(()=>requirements.filter(r=>r.applicability!=='excluded'&&!pricedReqIds.has(r.id)&&(r.quantity?.value==null||r.quantity.value<=0)&&requested.has(r.id)).length,[requirements,pricedReqIds,requested]);
 const pitches=candidate?[...new Set(candidate.faces.map(f=>f.pitch).filter((x):x is number=>x!==null))]:[];
 const pitchLabel=pitches.length===1?`${fmt(pitches[0])}° pitch`:pitches.length>1?`${fmt(Math.min(...pitches))}°–${fmt(Math.max(...pitches))}°`:null;
 const planProfile=useMemo(()=>coveringProfileEvidence(s),[s]);
 const planProfileText=profileDisplay(planProfile);
 const isNonSheetRoof=planProfile==='tile'||planProfile==='shingle'||planProfile==='membrane';
 const coveringSelection=prepared?.selections.find(c=>c.requirement==='covering');
 const coveringIsBestMatch=!!coveringSelection?.reason?.startsWith('Best match');
 const totalEmbeddedLabour=preview?.costs.labour??prepared?.estimate?.costs.labour??0;
 const totalMaterialCost=preview?.costs.material??prepared?.estimate?.costs.material??0;
 const unpricedActionRows=useMemo(()=>unpricedMeasuredRows.filter(r=>r.id!=='labour'||totalEmbeddedLabour<=0),[unpricedMeasuredRows,totalEmbeddedLabour]);
 const activeHubTab:HubTab=stage==='plan'||stage==='model'||stage==='materials'?stage:'calibration';
 const linked=props.linkedWorkspace;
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
  const ok=await command('agent-select-component',{requirement:req,libraryId:item.id,libraryRevision:item.revision,rememberForBusiness:pickerRemember,profileFamily});
  if(ok){setPickerReq(null);setPickerQuery('');setPickerRemember(false);}
 }

 function handlePrimaryTransfer(){
  const targetName=jobName.trim()||suggestedName;
  if(props.completeQuotation&&canCompletePriced){
   if(readyFingerprint){props.completeQuotation(readyFingerprint,targetName);return;}
   props.reviewEstimate();
   return;
  }
  if(props.openWorkspace)props.openWorkspace(targetName);
 }

 return <div className="qc-owner-form" aria-label="Job workbench">
  {/* Top KPI Summary Strip */}
  {candidate&&<div className="qc-intel-kpi-strip" aria-label="Measured roof summary">
   <div className="qc-intel-kpi"><strong>{planAreaM2!==null?`${fmt(planAreaM2)} m²`:'—'}</strong><span>Plan area (before pitch)</span></div>
   <div className="qc-intel-kpi"><strong>{surfaceAreaM2!==null?`${fmt(surfaceAreaM2)} m²`:'Pending pitch'}</strong><span>Roof surface (incl. pitch)</span></div>
   <div className="qc-intel-kpi"><strong>{candidate.faces.length} faces · {candidate.edges.length} edges</strong><span>{pitchLabel??'Measured roof geometry'}</span></div>
   <div className="qc-intel-kpi qc-intel-kpi-cost"><strong>{directCost?money(directCost.amount,directCost.currency):sheetPurchase?`${sheetPurchase.newSheets} sheets · ${fmt(sheetPurchase.purchasedLinealM)} lm`:'Measured'}</strong><span>{directCost?`${activeLines.length} priced${totalEmbeddedLabour>0?` · incl. ${money(totalEmbeddedLabour,directCost.currency)} labour`:''}`:sheetPurchase?'Sheet purchase plan':'Ready for Job Space'}</span></div>
  </div>}
  {candidate&&(planProfileText||coveringLine)&&<div className="qc-intel-spec-banner" aria-label="Detected roofing specification">
   <span>{planProfileText?<>Plan specifies <strong>{planProfileText}</strong></>:<>Roof covering</>} {coveringLine?<>→ <strong>{coveringLine.name}</strong> {coveringIsBestMatch&&<span className="qc-intel-pill" data-tone="accent" style={{marginLeft:6}}>Best match</span>}</>:<>→ <span className="qc-intel-pill" data-tone="warning">Select covering product</span></>}</span>
   <QcButton size="sm" variant="ghost" disabled={locked} onClick={()=>{chooseStage('materials');setMaterialsTab('list');void openPicker('covering');}}>{coveringLine?'Change covering':'Match covering'}</QcButton>
  </div>}

  {retryPdf&&<section className="qc-owner-card qc-intel-recovery-card" aria-label="Saved PDF recovery">
   <div className="qc-owner-head" style={{alignItems:'center'}}>
    <div>
     <h3>Roof measurements need a quick retry</h3>
     <p>Your PDF is saved. Retry native measurement extraction without re-uploading or using another AI call.</p>
    </div>
    <QcButton variant="primary" disabled={locked} onClick={()=>void command('agent-retry-native',{},true)}>Retry saved PDF measurements</QcButton>
   </div>
  </section>}

  <JobReadiness readiness={readiness} packet={packet} expanded={stage==='overview'} busy={locked} onOverview={()=>chooseStage('calibration')} onReview={reviewAction} onReviewBatch={props.onReviewBatch} openWorkspace={props.openWorkspace?()=>props.openWorkspace!(jobName.trim()||suggestedName):undefined}/>

  {(error||props.actionError||props.busyMessage||props.nativeDestination)&&<div ref={feedbackSection} tabIndex={-1} className="qc-owner-action-feedback">{(error||props.actionError)&&<p role="alert" className="qc-owner-warning">{error||props.actionError}</p>}{props.busyMessage&&<p role="status" aria-live="polite" className="qc-owner-progress">{props.busyMessage}</p>}{props.nativeDestination&&<p role="status">Your Job Space is ready. <a href={props.nativeDestination.href} className="underline font-semibold">{props.nativeDestination.label} →</a></p>}</div>}

  {(!candidate||processing?.status==='running'||processing?.status==='paused')&&<details className="qc-owner-preparation" open={showPreparation} onToggle={e=>setShowPreparation(e.currentTarget.open)}><summary>{candidate?'Preparation settings':'Prepare this job'}</summary><section className="qc-owner-card" aria-busy={disabled||undefined}>
   <div className="qc-owner-head"><div><h2>Prepare this job</h2></div><QcButton disabled={locked} onClick={props.advanced}>Advanced tools</QcButton></div>
   {!processing||processing.status!=='running'?<><div className="qc-owner-actions"><label className="qc-owner-check"><input type="radio" name="job-preparation-mode" checked={selectedMode==='native'} disabled={locked} onChange={()=>setMode('native')}/>Native tools (fast, no AI calls)</label><label className="qc-owner-check"><input type="radio" name="job-preparation-mode" checked={selectedMode==='agent'} disabled={locked||!agentAvailable} onChange={()=>setMode('agent')}/>Native tools + AI fallback</label></div>
    {selectedMode==='agent'&&!processing?.consent&&<label className="qc-owner-check"><input type="checkbox" checked={allowed} disabled={locked} onChange={e=>setConsent(e.target.checked)}/>Allow AI image scan if drawings lack vector roof lines.</label>}
    <div className="qc-owner-actions">{needsResume?<QcButton variant="primary" disabled={locked||selectedMode==='agent'&&!allowed} onClick={()=>resumeMode!==selectedMode?props.prepare(selectedMode,selectedMode==='agent'&&allowed):props.resume()}>Resume preparation</QcButton>:<QcButton variant="primary" disabled={locked||!files.some(f=>f.status==='ready'&&!f.excluded)||selectedMode==='agent'&&!allowed} onClick={()=>props.prepare(selectedMode,selectedMode==='agent'&&allowed)}>{candidate?'Re-prepare drawings':'Prepare job'}</QcButton>}</div>
   </>:<div className="qc-owner-actions"><p role="status">{processing.message||'Preparing drawings…'}</p>{(props.advancing??busy)?<QcButton disabled={pending||!props.pause&&busy} onClick={()=>props.pause?props.pause():void command('job-pause')}>Pause</QcButton>:<><QcButton variant="primary" disabled={locked} onClick={props.resume}>Resume preparation</QcButton><QcButton disabled={disabled} onClick={()=>void command('job-pause')}>Pause</QcButton></>}</div>}
   {(a?.running||s.attempts.some(attempt=>attempt.state==='running'))&&<QcButton disabled={disabled} onClick={()=>void command(a?.running?'agent-recover':'recover')}>Recover interrupted step</QcButton>}
  </section>
  </details>}

  {/* Unified 4-Tab Review Hub */}
  <section ref={stageSection} tabIndex={-1} className="qc-intel-hub-nav" aria-label="Job views">
   <nav aria-label="Job review views" className="qc-intel-hub-tabs">
    {HUB_TABS.map(item=>{
     const needsScaleDot=item.id==='calibration'&&(provisional||!scaleReady)&&!!candidate;
     const materialsBadge=item.id==='materials'&&candidate?(unpricedActionRows.length>0?`${unpricedActionRows.length} to match`:activeLines.length>0?`${activeLines.length} priced`:null):null;
     return <button key={item.id} type="button" className={`qc-intel-hub-tab${activeHubTab===item.id?' is-active':''}`} aria-current={activeHubTab===item.id?'page':undefined} onClick={()=>chooseStage(item.id)}>
      <span className="qc-intel-hub-step">{item.step}</span>
      <span>{item.label}</span>
      {needsScaleDot&&<span className="qc-intel-tab-dot" title="Scale needs confirmation" aria-hidden="true"/>}
      {materialsBadge&&<span className="qc-intel-tab-badge" data-tone={unpricedActionRows.length>0?'warning':'success'}>{materialsBadge}</span>}
     </button>;
    })}
   </nav>
   {provisional&&<p className="qc-owner-warning" style={{margin:'8px 0 0'}}>{cal?`Provisional working scale 1:${fmt(cal.denominator)}`:'Provisional image scale'} — confirm scale in Calibration before importing verified measurements.</p>}
  </section>

  {activeHubTab==='calibration'&&files.length>1&&<details open={showDrawings} onToggle={e=>setShowDrawings(e.currentTarget.open)}><summary>Job drawings ({files.length})</summary><div ref={sourceSection} tabIndex={-1}><section className="qc-owner-card">{files.map(file=>{const active=set?set.activeId===file.id:true,primary=set?set.primaryId===file.id:true;return <article key={file.id} className="qc-owner-line"><div><strong>{file.name}</strong><p>{file.kind.toUpperCase()}{active?' · viewing':''}{primary?' · measurement source':''}{file.kind==='reference'?' · supporting information only':''}</p></div><div className="qc-owner-actions">{set&&<><QcButton disabled={locked||active||file.excluded||file.status!=='ready'} onClick={()=>void command('file-select',{fileId:file.id})}>View</QcButton><QcButton disabled={locked||primary||file.excluded||file.status!=='ready'||file.kind==='reference'} onClick={()=>void command('file-primary',{fileId:file.id})}>Use for measurements</QcButton></>}</div></article>;})}</section></div></details>}

  {/* Tab 1: Calibration (clean image + scale markers only, no roof measurements) */}
  {nativePdf&&<div hidden={activeHubTab!=='calibration'||!!focus}><CalibrationEvidence key={`${hash}:${nativePdf.page}`} document={nativePdf} state={s} ids={ids} openSource={props.openSource} sharedPreview={sharedPreview} busy={locked} active={activeHubTab==='calibration'&&!focus} onCorrect={()=>navigate('calibrate')}/></div>}
  {activeHubTab==='calibration'&&!focus&&!nativePdf&&<section className="qc-owner-card"><h3>Drawing scale</h3><p>{image&&scanCal?scanCal.reason:scaleReady?'Scale confirmed.':'Open scale calibration below to set a known dimension.'}</p>{image&&<QcButton variant="primary" disabled={locked||!s.plan} onClick={()=>navigate('calibrate')}>Set or check scale on plan image</QcButton>}</section>}
  {(activeHubTab==='calibration'||activeHubTab==='materials')&&!focus&&<div className="qc-owner-actions">{kind==='pdf'&&(!candidate||image)&&<QcButton size="sm" disabled={locked} onClick={()=>navigate('choose_page')}>Change PDF page</QcButton>}{groups.length>1&&<QcButton size="sm" disabled={locked} onClick={()=>navigate('choose_group')}>Choose roof region</QcButton>}{s.structured?.source.format==='dxf'&&<QcButton size="sm" disabled={locked} onClick={()=>navigate('choose_layer')}>Choose CAD layer</QcButton>}<QcButton size="sm" variant="ghost" disabled={locked} onClick={()=>{setScopeRequirement(undefined);navigate('edit_scope');}}>Edit included scope</QcButton></div>}

  {focus&&<div ref={focusSection} tabIndex={-1}>
   <div className="qc-owner-actions"><QcButton disabled={disabled} onClick={()=>setFocus('')}>← Return to review</QcButton></div>
   {focus==='calibrate'&&(image&&s.source&&s.plan?<ImageScaleEditor key={`${hash}:${s.plan.hash}:${s.plan.page}:${scanCal?.version??0}`} state={s} busy={locked} open={props.openPlan} save={calibration=>command('agent-image-calibrate',{calibration},true)}/>:nativePdf?<CalibrationEditor key={`${hash}:${nativePdf.page}:${cal?.version??0}`} document={nativePdf} state={s} ids={ids} open={props.openSource} busy={locked} save={calibration=>void command('agent-calibrate',{calibration},true)}/>:<p>Upload or select the current plan image or extracted PDF page to set its scale.</p>)}
   {focus==='choose_page'&&<section className="qc-owner-card"><h3>Choose the roof drawing page</h3><p>Select the page containing the roof plan. The selected page is retained with its source identity before image interpretation.</p>{a?.triage&&<p>{a.triage.why||'Automatic page selection needs your review.'} {a.triage.pages.length} of {a.triage.pageCount} pages inspected{a.triage.omittedPages?`; ${a.triage.omittedPages} pages outside that visual inspection`:''}.</p>}{pageCount?<label>PDF page (1–{pageCount})<input className="qc-owner-input" type="number" min="1" max={pageCount} step="1" value={page} disabled={locked} onChange={e=>setPage(e.target.value)}/></label>:<p>Prepare this PDF first to establish its actual page count.</p>}{s.plan&&<p>Page {s.plan.page} is currently active. Choosing another page keeps the retained images, calibration and scan history in this job.</p>}{retainedPages.length>0&&<p>Retained image pages: {retainedPages.join(', ')}. Select a retained page to return to its saved work.</p>}<QcButton variant="primary" disabled={locked||!pageValid} onClick={()=>void command('agent-image-page',{page:pageNumber},true)}>Use this PDF page</QcButton></section>}
   {focus==='choose_group'&&(nativePdf&&groups.length?<GroupChooser document={nativePdf} busy={locked} open={props.openSource} selected={a?.group??null} choose={group=>void command('agent-select-group',{group},true)}/>:<p>No selectable roof groups have been extracted from this source. Inspect the retained drawing or use the existing drawing tools.</p>)}
   {focus==='choose_layer'&&<section className="qc-owner-card"><h3>Choose the source CAD layer</h3><p>Only the selected native layer will supply candidate geometry.</p><label>CAD layer<select className="qc-owner-input" value={layer} disabled={locked} onChange={e=>setLayer(e.target.value)}><option value="">Select a layer</option>{Object.entries(s.structured?.document?.layers??{}).filter(([,count])=>count>0).map(([name,count])=><option key={name} value={name}>{name} · {count} entities</option>)}</select></label><QcButton variant="primary" disabled={locked||!layer} onClick={()=>void command('agent-select-layer',{layer},true)}>Inspect this layer</QcButton></section>}
   {focus==='edit_scope'&&<JobScopeEditor state={s} candidate={candidate} current={current&&primaryActive&&!!prepared} busy={locked} focusRequirement={scopeRequirement} saveRequested={scope=>command('job-scope',{scope},true)} saveDecision={decision=>command('agent-scope-decision',{decision},true)}/> }
   {focus==='edit_geometry'&&(image&&s.source&&s.plan?<ImagePitchEditor state={s} busy={locked} save={correction=>command('agent-image-pitches',{correction},true)}/>:nativePdf?.roofProposal?<RoofSkeletonReview document={nativePdf} dossier={s.dossier} correction={s.pdfEvidence?.proposalCorrection} calibrationOverride={cal} open={props.openSource} busy={locked} save={correction=>void command('agent-correct',{correction},true)}/>:s.structured?.document?.basis==='planar-linework'?<section className="qc-owner-card"><h3>Reconstruct the selected CAD roof</h3><PlanarReconstruction model={s.structured} busy={locked} save={planes=>void command('agent-model-planes',{planes},true)}/></section>:<section className="qc-owner-card"><h3>Drawing correction</h3><p>Use the existing drawing workspace to correct this source geometry or add the missing source evidence.</p><QcButton disabled={locked} onClick={props.advanced}>Open drawing tools</QcButton></section>)}
  </div>}

  {/* Tab 2 (Measurements 2D Plan) & Tab 3 (3D Roof) — kept mounted when candidate exists to preserve camera/selection */}
  {!focus&&(activeHubTab==='plan'||activeHubTab==='model')&&<div ref={reviewSection} tabIndex={-1}><UnifiedRoofReview state={s} busy={locked} sourceIdentity={set?.activeId??hash??undefined} openSource={props.openSource} openPlan={props.openPlan} sharedPreview={sharedPreview} reviewMode={activeHubTab==='model'?'3d':'plan'} focusSelection={selection} onSelect={setSelection} focusRequest={focusRequest} takeoffHref={linked?.takeoffHref} onOpenTakeoff={props.openTakeoff?()=>props.openTakeoff!(jobName.trim()||suggestedName):undefined} onEdit={()=>navigate('edit_geometry')}/></div>}

  {/* Tab 4: Materials Hub (Materials List | Cut List | Offcuts Map) */}
  {activeHubTab==='materials'&&!focus&&<div ref={estimateSection} tabIndex={-1} className="qc-owner-form">
   <div role="tablist" aria-label="Materials views" className="qc-intel-subtabs">
    {([['list','Materials list'],['cutlist','Cut list'],['offcuts','Offcuts map']] as const).map(([id,label])=><button key={id} type="button" role="tab" aria-selected={materialsTab===id} className={`qc-intel-subtab${materialsTab===id?' is-active':''}`} onClick={()=>setMaterialsTab(id)}>{label}</button>)}
   </div>
   {materialsTab==='list'&&<>
    <section className="qc-owner-card">
     <div className="qc-owner-head" style={{alignItems:'center'}}>
      <div><h3>Materials &amp; pricing</h3>{prepared?.estimate?<p><strong>{money(prepared.estimate.costs.direct,prepared.estimate.currency)}</strong> direct cost · Materials {money(totalMaterialCost,prepared.estimate.currency)} · Component labour {money(totalEmbeddedLabour,prepared.estimate.currency)}{provisional?' · provisional scale':''}</p>:<p>Measured quantities appear below. Click <strong>Add / Change</strong> on any line to match a product from your component library.</p>}</div>
      {candidate&&<QcButton size="sm" disabled={locked} onClick={()=>void command('agent-reprice')}>Refresh prices</QcButton>}
     </div>
     {unpricedActionRows.length>0&&<div className="qc-intel-unpriced-strip" aria-label="Quick-match unpriced items">
      <span className="qc-intel-unpriced-label">Match products:</span>
      {unpricedActionRows.map(row=><button key={row.id} type="button" className="qc-intel-perimeter-chip" disabled={locked} onClick={()=>void openPicker(row.id)}>
       + {row.label} ({fmt(row.quantity!.value!)} {row.quantity!.unit==='m2'?'m²':row.quantity!.unit})
      </button>)}
     </div>}
     {requirements.length>0&&<div className="qc-owner-table"><table><thead><tr><th>Work</th><th>Measured</th><th>Product &amp; cost</th><th>Action</th></tr></thead><tbody>{requirements.map(r=>{
      const q=r.quantity??r.observedQuantity,line=prepared?.estimate?.lines.find(l=>l.requirement===r.id),held=prepared?.held.find(h=>h.requirement===r.id);
      const sel=prepared?.selections.find(x=>x.requirement===r.id);
      const isBest=!!sel?.reason?.startsWith('Best match');
      const isEmbeddedLabour=r.id==='labour'&&!line&&totalEmbeddedLabour>0;
      const canPick=r.applicability!=='excluded'&&r.id!=='labour'&&r.quantity?.value!=null&&r.quantity.value>0;
      const isPickerOpen=pickerReq===r.id;
      const query=pickerQuery.trim().toLowerCase();
      const filteredItems=(pickerCatalog?.items??[]).filter(item=>{
       if(query&&!item.name.toLowerCase().includes(query)&&!item.collectionName.toLowerCase().includes(query))return false;
       return measurementCompatible(r.id,item.measurementType);
      }).sort((a,b)=>{
       const sa=(a.inActiveCollection?20:0)+(a.requirement===r.id?10:0)+(r.id==='covering'&&planProfile&&a.family===planProfile?5:0);
       const sb=(b.inActiveCollection?20:0)+(b.requirement===r.id?10:0)+(r.id==='covering'&&planProfile&&b.family===planProfile?5:0);
       return sb-sa||a.name.localeCompare(b.name);
      });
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
         </>:r.quantity?.value!=null&&r.quantity.value>0&&r.applicability!=='excluded'?<span className="qc-intel-pill" data-tone="warning">Needs pricing · transfers measured</span>:held?.reason??r.reason}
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
         <label className="qc-owner-check" style={{fontSize:13}}><input type="checkbox" checked={pickerRemember} onChange={e=>setPickerRemember(e.target.checked)}/>Remember this match in Intelligence for future {r.id==='covering'&&planProfile&&planProfile!=='ambiguous'?`${planProfile} roofing`:r.label.toLowerCase()} jobs</label>
         {pickerLoading?<p role="status">Loading your component libraries…</p>:filteredItems.length===0?<p className="qc-owner-muted">No compatible components matched “{pickerQuery}”.</p>:<div className="qc-intel-picker-list">
          {filteredItems.slice(0,18).map(item=><div key={item.id} className="qc-intel-picker-row">
           <div>
            <strong>{item.name}</strong> <small>· {item.collectionName}{item.coverWidthMm?` · ${item.coverWidthMm} mm cover`:''}</small>
            <small className="block">{money(item.materialRate,pickerCatalog?.currency??'NZD')} mat {item.labourRate>0?`· ${money(item.labourRate,pickerCatalog?.currency??'NZD')} lab`:'· Material only (no labour rate)'}</small>
           </div>
           {item.inActiveCollection&&item.revision?<QcButton size="sm" variant="primary" disabled={locked} onClick={()=>void applyPickedComponent(r.id,item)}>Apply</QcButton>:<span className="qc-intel-pill" data-tone="neutral" title="Move or copy this component into your active quote library to apply directly">Other library</span>}
          </div>)}
         </div>}
        </div>
       </td></tr>}
      </Fragment>;
     })}</tbody></table></div>}
     {options.length>0&&<details><summary>Other suggested product options ({options.length})</summary><div className="qc-owner-form" style={{marginTop:8}}>{options.map(option=><ComponentChoice key={`${option.requirement}:${option.items.map(i=>i.revision).join(',')}`} option={option} busy={locked} choose={(requirement,libraryId,libraryRevision)=>void command('agent-select-component',{requirement,libraryId,libraryRevision})}/>)}</div></details>}
    </section>
    {candidate&&<MeasurementGroups key={`${hash}:${s.measurementGroups?.revision??0}`} roof={candidate} saved={s.measurementGroups} busy={locked||!current} materialPurchaseActive={!!coveringLine?.materialPurchase} save={change=>command('agent-measurement-groups',{change})}/>}
   </>}
   {(materialsTab==='cutlist'||materialsTab==='offcuts')&&candidate&&(isNonSheetRoof?<section className="qc-owner-card"><h3>{materialsTab==='offcuts'?'Offcuts map':'Sheet cut list'}</h3><p>This drawing specifies <strong>{planProfileText}</strong>, which is priced by area and unit quantities in the <strong>Materials list</strong> rather than long-run sheet lengths. If this job is actually long-run metal roofing, select a long-run covering product in Materials list.</p><div className="qc-owner-actions"><QcButton size="sm" variant="primary" onClick={()=>setMaterialsTab('list')}>Back to Materials list</QcButton></div></section>:<MaterialPlanning key={`${hash}:${materialComponent?.componentId??''}:${materialComponent?.componentRevision??''}:${JSON.stringify(s.agentMaterialSettings??null)}`} expanded viewMode={materialsTab} state={s} component={materialComponent} onSelectCovering={()=>{setMaterialsTab('list');void openPicker('covering');}} loadPreview={async(coverMm,maxLengthMm,useSaved)=>{const res=await command('agent-material-preview',{coverMm,maxLengthMm,lengthIncrementMm:1,useSaved:!!useSaved,componentId:materialComponent?.componentId,componentRevision:materialComponent?.componentRevision}) as {previewPlan?:State['agentMaterialPlan'];nativeSvgs?:Record<string,string>}|null;return res?{plan:res.previewPlan,nativeSvgs:res.nativeSvgs??{}}:undefined;}} busy={locked} current={current&&['audit','review'].includes(a?.stage??'')} save={settings=>command('agent-material-settings',{settings})} clear={()=>command('agent-material-clear')} onSaveProfile={materialComponent?stock=>command('business-preference-save',{scope:'company',approved:true,preference:{kind:'stock',libraryId:materialComponent.componentId,libraryRevision:materialComponent.componentRevision,...stock}}):undefined}/>)}
  </div>}

  {/* Persistent Bottom Fast-Track Transfer Bar (Always accessible — bypass any tab) */}
  <div ref={finalSection} tabIndex={-1}>
   <section className="qc-owner-card qc-intel-transfer-bar" aria-label="Save and transfer to Job Space">
    {linked?(()=>{
     const transferComplete=linked.pricedTransferComplete??((linked.importedLineCount??0)>0||((linked.componentCount??0)>0&&(linked.unpricedPlaceholderCount??0)===0));
     const hasUserEdits=(linked.userEditedComponentCount??0)>0;
     const hasOnlyLegacyPlaceholders=!transferComplete&&!hasUserEdits&&(linked.unpricedPlaceholderCount??0)>0;
     const canFinishTransfer=!transferComplete&&!hasUserEdits;
     const retention=linked.drawingRetention;
     const retentionNeedsAction=retention?.status==='failed'||retention?.status==='needs-plan-image';
     return <>
      <div className="qc-owner-head" style={{alignItems:'center'}}>
       <div>
        <h3>{canFinishTransfer?(hasOnlyLegacyPlaceholders?'Job Space has unpriced placeholders — finish priced transfer':'Job Space created — items not transferred yet'):hasUserEdits&&!transferComplete?'Linked Job Space has manual edits':'Linked to Job Space'}</h3>
        <p>{canFinishTransfer?(hasOnlyLegacyPlaceholders?'This Job Space was opened earlier with unpriced placeholders only. Click below to transfer all priced items with rates intact.':`Digital Takeoff or a blank draft was opened${linked.jobName?` as “${linked.jobName}”`:''}, and your Intelligence estimate has not been transferred yet. Click below to finish transferring all priced and measured items.`):hasUserEdits&&!transferComplete?`This Job Space${linked.jobName?` (“${linked.jobName}”)`:''} already has manual edits. Open it directly so your changes are not overwritten.`:`This job has been saved into QuoteCore+ Job Space${linked.jobName?` as “${linked.jobName}”`:''}. Later edits here will not overwrite your Job Space.`}</p>
       </div>
       <div className="qc-owner-actions">
        {canFinishTransfer&&props.completeQuotation&&canTransferMeasured&&<QcButton variant="primary" disabled={locked||(canCompletePriced&&!props.handoffEnabled)} onClick={handlePrimaryTransfer}>{canCompletePriced&&!readyFingerprint?'Prepare & Finish Transfer →':'Finish Transfer to Job Space →'}</QcButton>}
        <a href={linked.href} className="qc-button" data-qc-component="C02" data-qc-variant={canFinishTransfer?'ghost':'primary'} data-qc-size="md">Open linked Job Space →</a>
        {props.openTakeoff?<QcButton variant="ghost" disabled={locked} onClick={()=>props.openTakeoff!(jobName.trim()||suggestedName)}>Digital Takeoff</QcButton>:linked.takeoffHref&&<a href={linked.takeoffHref} className="qc-button" data-qc-component="C02" data-qc-variant="ghost" data-qc-size="md">Digital Takeoff</a>}
        <a href={linked.customerHref} className="qc-button" data-qc-component="C02" data-qc-variant="ghost" data-qc-size="md">Customer quote</a>
       </div>
      </div>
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
       {directCost?<strong>{money(directCost.amount,directCost.currency)}{(unpricedMeasuredRows.length>0||unmeasuredTodoCount>0)&&<span className="qc-intel-pill" data-tone="warning" style={{marginLeft:8}}>Partial estimate</span>}</strong>:<strong>{candidate?'Measurements ready':'Preparation needed'}</strong>}
       <p>
        {activeLines.length>0&&<span>{activeLines.length} priced</span>}
        {unpricedMeasuredRows.length>0&&<span>{activeLines.length>0?' · ':''}{unpricedMeasuredRows.length} measured (Needs pricing)</span>}
        {unmeasuredTodoCount>0&&<span>{(activeLines.length>0||unpricedMeasuredRows.length>0)?' · ':''}{unmeasuredTodoCount} to finish in Job Space</span>}
        {activeLines.length===0&&unpricedMeasuredRows.length===0&&unmeasuredTodoCount===0&&<span>Transfer extracted measurements and plans into an editable QuoteCore+ Job Space.</span>}
       </p>
      </div>
     </div>

     {!primaryActive&&<p className="qc-owner-warning" style={{margin:0}}>Return to the measurement source before preparing its final review.</p>}
     {!scaleReady&&<p className="qc-owner-warning" style={{margin:0}}>Confirm drawing scale in Calibration before importing measured quantities.</p>}
     {hardBlockers.length>0&&<div className="qc-owner-warning" role="alert">
      <strong>Resolve before transferring verified measurements:</strong>
      <ul style={{margin:'6px 0 0',paddingLeft:18}}>
       {hardBlockers.map(t=><li key={t.id}><strong>{t.title}</strong> — {t.found} {t.actions[0]&&<QcButton size="sm" variant="ghost" disabled={locked} onClick={()=>navigate(t.actions[0].kind)}>{t.actions[0].label}</QcButton>}</li>)}
      </ul>
     </div>}

     <div className="qc-owner-actions" style={{justifyContent:'space-between'}}>
      <div className="qc-owner-actions">
       {props.completeQuotation?<>
        <QcButton variant="primary" disabled={locked||!canTransferMeasured||(canCompletePriced&&!props.handoffEnabled)} onClick={handlePrimaryTransfer}>
         {canCompletePriced&&!readyFingerprint?'Prepare & Save to Job Space →':'Save & Open in Job Space →'}
        </QcButton>
        {props.openWorkspace&&<QcButton variant="ghost" disabled={locked} onClick={()=>props.openWorkspace!(jobName.trim()||suggestedName)}>Finish in Job Space</QcButton>}
       </>:<>
        {/* Legacy explicit confirmation flow retained for non-completeQuotation callers */}
        {props.reviewed&&!preview?<><QcButton variant="primary" disabled={locked||!props.handoffEnabled||!canReviewStrict} onClick={props.handoff}>Continue to native draft</QcButton><QcButton disabled={locked||!canReviewStrict} onClick={props.reviewEstimate}>Refresh prices</QcButton></>:<><QcButton variant="primary" disabled={locked||!canReviewStrict} onClick={props.reviewEstimate}>Prepare final review</QcButton>{preview&&<><label className="qc-owner-check"><input type="checkbox" checked={checked} disabled={locked||!canReviewStrict} onChange={e=>setAck(e.target.checked?{fingerprint:preview.fingerprint,revision,candidate:candidate?.inputFingerprint??''}:null)}/>I reviewed the source drawing, calibration, included scope, quantities, component choices and unresolved items shown here.</label><QcButton variant="primary" disabled={locked||!checked||!canReviewStrict} onClick={()=>props.confirmReview(preview.fingerprint)}>Save this review</QcButton></>}</>}
       </>}
      </div>
      {activeLines.length>0&&<details style={{fontSize:13}}><summary style={{padding:0}}>Preview {activeLines.length} priced lines</summary><div className="qc-owner-table" style={{marginTop:10}}><table><thead><tr><th>Item</th><th>Measured</th><th>Order / price basis</th><th>Direct cost</th></tr></thead><tbody>{activeLines.map((line,i)=><tr key={`${line.requirement}:${i}`}><td>{line.name}</td><td>{line.physical.value===null?'—':`${fmt(line.physical.value)} ${line.physical.unit}`}</td><td>{priceQuantity(line)}</td><td>{money(line.materialCost+line.labourCost,(preview?.currency??prepared?.estimate?.currency)??'NZD')}</td></tr>)}</tbody></table></div></details>}
     </div>
    </>}
   </section>
   {props.nativeDraft}
  </div>
 </div>;
}

/** Owner-selected pixel endpoints in the exact retained image. The existing
 * server calibration engine applies the real span to all measurements. */
function ImageScaleEditor({state,busy,open,save}:{state:State;busy:boolean;open:()=>Promise<string>;save:(calibration:Record<string,unknown>)=>Promise<unknown>}){
 const plan=state.plan!,source=state.source!,[image,setImage]=useState(''),[error,setError]=useState(''),[points,setPoints]=useState<Point[]>([]),[metres,setMetres]=useState(''),[confirmed,setConfirmed]=useState(false),openRef=useRef(open);openRef.current=open;
 useEffect(()=>{const controller=new AbortController();let url='';void(async()=>{try{const blob=await readRetainedPlanImage(await openRef.current(),plan,controller.signal);if(!controller.signal.aborted){url=URL.createObjectURL(blob);setImage(url);}}catch{if(!controller.signal.aborted)setError('Retained image preview unavailable. Reopen the source or enter the exact image endpoints below.');}})();return()=>{controller.abort();if(url)URL.revokeObjectURL(url);};},[source.hash,plan.hash,plan.page,plan.width,plan.height]);
 const distance=points.length===2?Math.hypot(points[1].x-points[0].x,points[1].y-points[0].y):0,valid=points.length===2&&points.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.x>=0&&p.y>=0&&p.x<=plan.width&&p.y<=plan.height)&&distance>=10&&Number(metres)>=.001&&Number(metres)<=10000;
 const edit=(index:number,axis:'x'|'y',value:string)=>{setConfirmed(false);setPoints(old=>{const next=old.length===2?old.map(p=>({...p})):[{x:NaN,y:NaN},{x:NaN,y:NaN}];next[index][axis]=value.trim()?Number(value):NaN;return next;});};
 return <section className="qc-owner-card"><h3>Set the image scale</h3><p>Select both ends of a labelled dimension on this retained image, then enter its real length. Every source measurement will recalculate from these points. No pixel density or guessed paper scale is used.</p>{error&&<p role="status">{error}</p>}
  {image&&<svg className="qc-owner-plan" role="img" aria-label="Retained image: select two known-dimension endpoints" viewBox={`0 0 ${plan.width} ${plan.height}`} onClick={e=>{if(busy)return;const matrix=e.currentTarget.getScreenCTM();if(!matrix)return;const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse());if(p.x<0||p.y<0||p.x>plan.width||p.y>plan.height)return;setConfirmed(false);setPoints(old=>old.length===2?[{x:p.x,y:p.y}]:[...old,{x:p.x,y:p.y}]);}}><image href={image} width={plan.width} height={plan.height}/>{points.length===2&&points.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y))&&<line x1={points[0].x} y1={points[0].y} x2={points[1].x} y2={points[1].y} stroke="#ea580c" strokeWidth={3} vectorEffect="non-scaling-stroke"/>}{points.filter(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)).map((p,i)=><circle key={i} cx={p.x} cy={p.y} r={Math.max(plan.width,plan.height)/150} fill="#ea580c" stroke="#fff" vectorEffect="non-scaling-stroke"/>)}</svg>}
  <p>{points.length===2&&Number.isFinite(distance)?'Two endpoints selected.':'Choose two endpoints.'}{points.length===2&&Number.isFinite(distance)&&distance<10?' Choose a longer span for a reliable calibration.':''}</p><label>Real length (metres)<input className="qc-owner-input" type="number" min=".001" max="10000" step="any" value={metres} disabled={busy} onChange={e=>{setMetres(e.target.value);setConfirmed(false);}}/></label>
  <details><summary>Enter exact image coordinates</summary><p>Coordinates use the retained image's top-left origin. Width {plan.width} px; height {plan.height} px.</p><div className="qc-owner-grid">{[0,1].flatMap(i=>(['x','y'] as const).map(axis=><label key={`${i}:${axis}`}>Point {i+1} {axis.toUpperCase()}<input className="qc-owner-input" type="number" min="0" max={axis==='x'?plan.width:plan.height} step="any" disabled={busy} value={Number.isFinite(points[i]?.[axis])?points[i][axis]:''} onChange={e=>edit(i,axis,e.target.value)}/></label>))}</div></details>
  <label className="qc-owner-check"><input type="checkbox" checked={confirmed} disabled={busy||!valid} onChange={e=>setConfirmed(e.target.checked)}/>I checked these endpoints and the real dimension against this source image.</label><div className="qc-owner-actions"><QcButton disabled={busy} onClick={()=>{setPoints([]);setConfirmed(false);}}>Clear endpoints</QcButton><QcButton variant="primary" disabled={busy||!valid||!confirmed} onClick={()=>void save({sourceHash:source.hash,imageHash:plan.hash,page:plan.page,points,metres:Number(metres),confirmed:true})}>Apply image scale and recalculate</QcButton></div>
 </section>;
}
