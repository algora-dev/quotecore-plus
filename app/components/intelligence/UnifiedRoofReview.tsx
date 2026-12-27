'use client';
import {useEffect,useMemo,useRef,useState} from 'react';
import {imageBinding,imageFaceLabel} from '@/app/lib/intelligence/owner-pilot/image-junction-decisions';
import type {State,Point} from '@/app/lib/intelligence/owner-pilot/core';
import {analyse} from '@/app/lib/intelligence/structured-geometry/core';
import {imageScanReview} from '@/app/lib/intelligence/structured-geometry/image-scan-review';
import {junctionReviewTargets} from '@/app/lib/intelligence/owner-pilot/image-junction-review';
import {JunctionEvidenceReview} from './JunctionEvidenceReview';
import {buildRoofReview,imageSceneEdgeMap,type RoofReviewSelection,type RoofReviewEdge} from '@/app/lib/intelligence/structured-geometry/roof-review-view';
import {derivePerimeterFeatures,type PerimeterPointFeature} from '@/app/lib/intelligence/structured-geometry/roof-perimeter-features';
import {extractRoofSpecialFeatures} from '@/app/lib/intelligence/structured-geometry/roof-special-features';
import {deriveDownpipeRuns,drawingOutletNotes,type DownpipeDraft} from '@/app/lib/intelligence/structured-geometry/downpipe-review';
import {DownpipeReview} from './DownpipeReview';
import {RoofMeshViewer,type RoofMeshEdgeLabel} from './RoofMeshViewer';
import {RoofSourcePlan,type PerimeterLayerFilter} from './RoofSourcePlan';
import {roofEdgeCategory,roofMeasurementLabel} from '@/app/lib/intelligence/structured-geometry/roof-review-display';
import {renderNativePlanPreview,readRetainedPlanImage,type SharedPlanPreviewState} from './native-plan-preview';
import {QcButton} from '../ui/v2/QcButton';
import {currentRoofPitchReadings,currentSavedRoofReview} from '@/app/lib/intelligence/owner-pilot/saved-roof-review';
import {currentPageScan} from '@/app/lib/intelligence/owner-pilot/page-image-binding';
import {originalPitchFaceIndex,suggestedRoofPitches} from '@/app/lib/intelligence/owner-pilot/drawing-pitch-evidence';
import {imageRoofReview} from '@/app/lib/intelligence/owner-pilot/image-scale-evidence';
export type {RoofReviewSelection} from '@/app/lib/intelligence/structured-geometry/roof-review-view';
export type UnifiedRoofReviewProps={state:State;detailed?:boolean;adoptDrainage?:()=>Promise<unknown>;busy?:boolean;openSource?:()=>Promise<string>;openPlan?:()=>Promise<string>;sharedPreview?:SharedPlanPreviewState;sourceIdentity?:string;initialTab?:'compare'|'plan'|'3d'|'original';reviewMode?:'compare'|'plan'|'3d'|'original';focusRequest?:number;focusSelection?:RoofReviewSelection|null;onSelect?:(selection:RoofReviewSelection|null)=>void;onEdit?:()=>void;takeoffHref?:string;onOpenTakeoff?:()=>void;onSwitchToPlan?:()=>void;saveJunction?:(decision:Record<string,unknown>)=>Promise<unknown>;reviewJunction?:(edgeId:string)=>Promise<unknown>;saveDownpipeDraft?:(draft:DownpipeDraft & {reset?:boolean})=>Promise<unknown>};
const fmt=(v:number|null,unit:string)=>v===null?'Not established':`${v.toLocaleString(undefined,{maximumFractionDigits:3})} ${unit}`;
const edgeDescription=(e:RoofReviewEdge)=>e.physical!==null?`${fmt(e.physical,'m')} physical candidate`:e.projected!==null?`${fmt(e.projected,'m')} projected; physical held`:'Scale or measurement required';
export function UnifiedRoofReview({state,detailed=false,adoptDrainage,busy=false,openSource,openPlan,sharedPreview,sourceIdentity,initialTab='compare',reviewMode,focusRequest=0,focusSelection,onSelect,onEdit,takeoffHref,onOpenTakeoff,onSwitchToPlan,saveJunction,reviewJunction,saveDownpipeDraft}:UnifiedRoofReviewProps){
 const result=useMemo(()=>{try{return {view:buildRoofReview(state),error:''};}catch(e){return {view:null,error:e instanceof Error?e.message:'Current geometry could not be validated'};}},[state]);
 const v=result.view,binding=sourceIdentity??`${v?.sourceHash??''}:${v?.page??''}:${v?.method??''}`;
 const [mode,setMode]=useState<'compare'|'plan'|'3d'|'original'>(reviewMode??initialTab),[selected,setSelected]=useState<RoofReviewSelection|null>(null),[selectedPoint,setSelectedPoint]=useState<PerimeterPointFeature|null>(null),[layerFilter,setLayerFilter]=useState<PerimeterLayerFilter>('all'),[showMarkers,setShowMarkers]=useState(true),[groupId,setGroupId]=useState(''),[hidden,setHidden]=useState<string[]>([]),[measurements,setMeasurements]=useState(true),[showPitchLabels,setShowPitchLabels]=useState(true),[componentFilter,setComponentFilter]=useState('all'),[showOther,setShowOther]=useState(false),[background,setBackground]=useState(''),[previewError,setPreviewError]=useState(''),[previewBusy,setPreviewBusy]=useState(false),[previewAttempt,setPreviewAttempt]=useState(0);
 const junctionTargets=useMemo(()=>v?junctionReviewTargets(state,v):[],[state,v]);
 const partialPreview=useMemo(()=>{
  if(mode!=='3d'&&mode!=='compare')return null;
  const suspect=junctionTargets.find(item=>item.canIsolate);
  if(!suspect)return null;
  try{
   const review=imageScanReview(state,{previewWithoutFace:suspect.target.faceId});
   const groups=review?.groupResults;
   if(!review||!v||groups?.length!==1)return null;
   const scene=groups[0].document??groups[0].preview?.document;
   return scene?{scene,suspect,meshEdges:imageSceneEdgeMap(scene,v.edges,review.scale)}:null;
  }catch{return null;} // The primary plan and review remain usable.
 },[state,mode,junctionTargets,v]);
 const [ridgeEdit,setRidgeEdit]=useState<{faceId:string;edgeIds:readonly string[];points:Point[]}|null>(null);
 const perimeter=useMemo(()=>v?derivePerimeterFeatures(v):undefined,[v]);
 const outletNotes=useMemo(()=>v&&state.drainageRule?drawingOutletNotes(state,v):[],[state,v]);
 const drainageRuns=useMemo(()=>v&&perimeter&&state.drainageRule?deriveDownpipeRuns(v,perimeter,state.drainageRule.rule,outletNotes.map(note=>note.excerpt)):[],[v,perimeter,state.drainageRule,outletNotes]);
 const downpipeMarkers=drainageRuns.flatMap(run=>run.marker&&!state.downpipeDrafts?.some(draft=>draft.binding===run.binding&&draft.count===0)?[run.marker]:[]);
 const planPerimeter=perimeter&&downpipeMarkers.length?{...perimeter,points:[...perimeter.points,...downpipeMarkers]}:perimeter;
 const specialFeatures=useMemo(()=>v?extractRoofSpecialFeatures(state,v,perimeter):undefined,[state,v,perimeter]);
 const callbacks=useRef({openSource,openPlan,onSelect});callbacks.current={openSource,openPlan,onSelect};
 const previousBinding=useRef(binding),incomingFocusKey=JSON.stringify(focusSelection);
 useEffect(()=>{if(previousBinding.current===binding)return;previousBinding.current=binding;setRidgeEdit(null);setSelected(null);setSelectedPoint(null);setGroupId('');setHidden([]);setComponentFilter('all');callbacks.current.onSelect?.(null);},[binding]);
 useEffect(()=>{setMode(reviewMode??initialTab);},[initialTab,reviewMode,focusRequest,binding]);
 useEffect(()=>{
  if(focusSelection===undefined||!v)return;if(focusSelection===null){setSelected(null);return;}
  if(focusSelection.sourceHash!==v.sourceHash||focusSelection.page!==v.page)return;
  const faces=focusSelection.kind==='face'?(v.faces.some(f=>f.id===focusSelection.id)?[focusSelection.id]:[]):v.edges.find(e=>e.id===focusSelection.id)?.faces;
  if(!faces)return;if(focusSelection.kind==='face'&&!faces.length)return;
  const group=v.groups.find(g=>g.id===focusSelection.groupId&&g.faceIds.some(id=>faces.includes(id)))??v.groups.find(g=>(g.document||g.preview)&&g.faceIds.some(id=>faces.includes(id)))??v.groups.find(g=>g.faceIds.some(id=>faces.includes(id)));
  setSelected(focusSelection);if(group)setGroupId(group.id);setHidden(old=>old.filter(id=>!faces.includes(id)));if(focusSelection.kind==='edge')setComponentFilter('all');
 },[incomingFocusKey,focusRequest,binding,v]);
 const original=v?.original,previewKey=original?.kind==='pdf'?`pdf:${original.document.sourceHash}:${original.document.page}:${original.document.width}:${original.document.height}`:original?.kind==='image'?`image:${original.hash}:${original.width}:${original.height}`:'none';
 const usesShared=original?.kind==='pdf'&&!!sharedPreview;
 const wantsOriginal=mode!=='3d',canOpen=original?.kind==='image'&&original.retainedPlan?!!openPlan:!!openSource;
 const currentPreviewBinding=`${binding}:${previewKey}`,[requestedPreview,setRequestedPreview]=useState('');
 useEffect(()=>{if(wantsOriginal&&canOpen&&original?.kind!=='none'&&!usesShared)setRequestedPreview(currentPreviewBinding);},[wantsOriginal,canOpen,currentPreviewBinding,usesShared]);
 useEffect(()=>{
  if(usesShared){setBackground('');setPreviewError('');setPreviewBusy(false);return;}
  setBackground('');setPreviewError('');if(!original||original.kind==='none'||requestedPreview!==currentPreviewBinding||!canOpen){setPreviewBusy(false);return;}
  const controller=new AbortController();let url='';setPreviewBusy(true);
  const timer=setTimeout(()=>{controller.abort();setPreviewBusy(false);setPreviewError('Original drawing preview timed out. Retry or use the retained source drawing.');},30000);
  void(async()=>{try{
   let blob:Blob;if(original.kind==='pdf')blob=await renderNativePlanPreview(await callbacks.current.openSource!(),original.document,controller.signal);
   else blob=await readRetainedPlanImage(await (original.retainedPlan?callbacks.current.openPlan!():callbacks.current.openSource!()),original,controller.signal);
   if(!controller.signal.aborted){url=URL.createObjectURL(blob);setBackground(url);}
  }catch{if(!controller.signal.aborted)setPreviewError('Original preview unavailable. The source geometry and measurements are still shown; verify against the retained drawing.');}finally{clearTimeout(timer);if(!controller.signal.aborted)setPreviewBusy(false);}})();
  return()=>{controller.abort();clearTimeout(timer);if(url)URL.revokeObjectURL(url);};
 // One retained blob per mounted source/page/frame. Switching inspection tabs
 // keeps it; replacement, retry and unmount revoke it and abort in-flight work.
 },[currentPreviewBinding,requestedPreview,canOpen,previewAttempt,usesShared]);
 const resolvedBackground=usesShared?sharedPreview.url:background;
 const resolvedPreviewBusy=usesShared?sharedPreview.busy&&!sharedPreview.url:previewBusy;
 const resolvedPreviewError=usesShared?sharedPreview.error:previewError;
 const retryPreview=()=>usesShared?sharedPreview.retry():setPreviewAttempt(n=>n+1);
 const imageRoute=v?.method==='image-scan'||state.source?.kind==='image'||state.estimatingAgent?.extraction==='image';
 if(result.error)return <section className="qc-owner-card"><h3>Roof review</h3><p role="status" className="qc-owner-warning">{result.error}. Existing source and correction tools remain available.</p>
  {onOpenTakeoff?<QcButton disabled={busy} onClick={onOpenTakeoff}>Edit in Digital Takeoff →</QcButton>:
   onEdit&&<QcButton disabled={busy} onClick={onEdit}>{imageRoute?'Edit scanned pitches':'Open drawing tools'}</QcButton>}</section>;
 if(!v)return null;
 const activeGroup=v.groups.find(g=>g.id===groupId)??v.groups.find(g=>g.document||g.preview)??v.groups[0],visible=v.faces.filter(f=>!hidden.includes(f.id)),selectedFace=selected?.kind==='face'?v.faces.find(f=>f.id===selected.id):undefined,selectedEdge=selected?.kind==='edge'?v.edges.find(e=>e.id===selected.id):undefined;
 const preview = activeGroup?.preview;
 const partial = partialPreview?.suspect.groupId===activeGroup?.id ? partialPreview : null;
 const scene = activeGroup?.document ?? preview?.document ?? partial?.scene;
 const meshEdges=partial?.meshEdges??activeGroup?.meshEdges??{};
 const diagnostics = activeGroup?.diagnostics;
 const failedJoins = diagnostics?.failedJoins ?? [];
 const nativeGaps = detailed && v.method!=='image-scan' ? v.edges.filter(edge =>
   edge.joinGapMm!==undefined && edge.faces.every(id=>activeGroup?.faceIds.includes(id))) : [];
 const criticalIssues = v.issues.filter(issue =>
   !v.drawingNotes?.includes(issue) && !((mode==='3d'||mode==='compare') && issue===activeGroup?.reason));
 const assumptions = preview?.eaves.map(eave => {
   const face = v.faces.find(f=>f.id===eave.faceId);
   const basis = eave.basis==='ridge' ? 'away from ridge' : eave.basis==='gutter' ? 'toward gutter' : 'toward outside edge';
   return `${face?.label??eave.faceId} · ${basis} · ${fmt(eave.heightMm,'mm')}`;
 });
 const scan=v.method==='image-scan'?currentPageScan(state):undefined;
 const draft=scan?currentSavedRoofReview(state):undefined;
 const pitchReadings=scan?currentRoofPitchReadings(state):[];
 const suggestions=suggestedRoofPitches(pitchReadings,scan?.geometry.faces.length??0);
 const hasScaleIssue=!!scan&&!!imageRoofReview(state).scaleIssue;
 const facePitches=new Map(v.faces.map(face=>{
  const suggestion=suggestions[originalPitchFaceIndex(face.id)],pending=face.pitch===null&&suggestion?.degrees!==undefined;
  const pitch=face.pitch??suggestion?.degrees??null;
  const inferred=!!pending&&!!suggestion.match?.inferred;
  const slopeEstimate=pending&&pitch!==null&&face.projected!==null&&!hasScaleIssue
   ? face.projected/Math.cos(pitch*Math.PI/180):null;
  return [face.id,{pitch,pending,inferred,slopeEstimate}];
 }));
 const selectedPitch=selectedFace?facePitches.get(selectedFace.id):undefined;
 const selectedNumber=selectedFace&&scan?originalPitchFaceIndex(selectedFace.id)+1:0;
 const estimatedFaceCount=[...facePitches.values()].filter(face=>face.slopeEstimate!==null).length;
 const slopingAreas=v.faces.flatMap(face=>{
  const area=face.gross??facePitches.get(face.id)?.slopeEstimate;
  return area==null?[]:[area];
 });
 const drainageSelection=drainageRuns.find(run=>run.marker?.id===selectedPoint?.id&&selectedPoint?.kind==='downpipe');
 const adjoiningFaces=(edge:RoofReviewEdge|undefined)=>{
  if(!edge)return [];
  if(edge.faces.length)return edge.faces;
  for(const group of v.groups){
   const join=group.diagnostics?.failedJoins.find(item=>item.edgeId===edge.id);
   if(join)return join.faceIds;
  }
  return [];
 };
 const selectedFaces=selectedFace?[selectedFace.id]:selectedEdge?adjoiningFaces(selectedEdge):drainageSelection?.faces.map(face=>face.id)??[];
 const select=(kind:'face'|'edge',id:string)=>{setSelectedPoint(null);const faces=kind==='face'?[id]:adjoiningFaces(v.edges.find(e=>e.id===id)),g=activeGroup?.faceIds.some(f=>faces.includes(f))?activeGroup:v.groups.find(g=>(g.document||g.preview)&&g.faceIds.some(f=>faces.includes(f)))??v.groups.find(g=>g.faceIds.some(f=>faces.includes(f)));const next={kind,id,sourceHash:v.sourceHash,...(v.page?{page:v.page}:{}),...(g?{groupId:g.id}:{})};setSelected(next);if(kind==='edge'&&componentFilter!=='all'&&roofEdgeCategory(v.edges.find(e=>e.id===id)?.kind??'')!==componentFilter)setComponentFilter('all');if(g)setGroupId(g.id);setHidden(old=>old.filter(f=>!faces.includes(f)));callbacks.current.onSelect?.(next);};
 const selectPoint=(pt:PerimeterPointFeature)=>{setSelected(null);setSelectedPoint(old=>old?.id===pt.id?null:pt);callbacks.current.onSelect?.(null);};
 const selectedMeshKeys=selectedFace?[`face:${selectedFace.id}`]:selectedEdge?Object.entries(meshEdges).filter(([,id])=>id===selectedEdge.id).map(([key])=>key):[];
 const faceLabels=Object.fromEntries(v.faces.map(f=>[f.id,f.label]));
 const edgeLabels:Record<string,RoofMeshEdgeLabel>=Object.fromEntries((scene?analyse(scene).edges:[]).map((_,i)=>{const key=`edge-${i+1}`,e=v.edges.find(x=>x.id===meshEdges[key]);return [key,e?{text:roofMeasurementLabel(e.physical,e.projected),description:`${e.label}: ${e.kind}; ${edgeDescription(e)}${e.issues.length?`; ${e.issues.join('; ')}`:''}`}:{text:'Boundary · review',description:'This model boundary has no unique source edge association; measurement held'}];}));
 const built=new Set(v.groups.flatMap(g=>g.document?.faces.map(f=>f.id)??[]));
 const previewed = new Set(v.groups.flatMap(g=>g.preview?.document.faces.map(f=>f.id)??[]));
 const originalOnly=mode==='original',hasOriginal=original?.kind!=='none';
 const categories=[...new Set(v.edges.map(e=>roofEdgeCategory(e.kind)))];
 const visibleMeshEdges=componentFilter==='all'?undefined:Object.entries(meshEdges).filter(([,id])=>{const edge=v.edges.find(e=>e.id===id);return edge&&roofEdgeCategory(edge.kind)===componentFilter;}).map(([key])=>key);
 const submitJunction=async(key:{faceId:string;edgeIds:readonly string[]},kind:string,points?:Point[])=>{
  if(!saveJunction||!scan||!state.source||!state.plan)return;
  const ok=await saveJunction({...imageBinding(state.source,state.plan,scan),faceId:key.faceId,edgeIds:key.edgeIds,kind,...(points?.length===2?{pointPx:points[0],endPx:points[1]}:{})});
  if(ok!==false)setRidgeEdit(null);
 };
 const plan=<div style={{minWidth:0}}>
  {resolvedPreviewError&&<p role="status" className="qc-owner-warning">{resolvedPreviewError} <QcButton size="sm" disabled={resolvedPreviewBusy} onClick={retryPreview}>Retry preview</QcButton></p>}
  {hasOriginal&&!canOpen&&!usesShared&&<p>Original preview is available through the retained source drawing. Source coordinates are shown below.</p>}
  <div style={{position:'relative'}}>
   {(!originalOnly||resolvedBackground)&&<RoofSourcePlan view={v} originalOnly={originalOnly} background={resolvedBackground} hidden={hidden} selectedFaces={selectedFaces} selectedEdgeId={selectedEdge?.id} selectedPointId={selectedPoint?.id} perimeter={planPerimeter} layerFilter={layerFilter} showMarkers={showMarkers} showMeasurements={measurements} pitchLabels={showPitchLabels?Object.fromEntries([...facePitches].map(([id,face])=>[id,face.pitch===null?'?':`${face.pending?'≈':''}${face.pitch}°`])):undefined} showOther={showOther} onRidgePoint={ridgeEdit&&ridgeEdit.points.length<2?(point)=>setRidgeEdit({...ridgeEdit,points:[...ridgeEdit.points,point]}):undefined} ridgePoints={ridgeEdit?.points} componentFilter={componentFilter} select={select} selectPoint={selectPoint}/>}
   {resolvedPreviewBusy&&!resolvedBackground&&<div role="status" className="qc-intel-canvas-loading"><div className="qc-intel-spinner" aria-hidden="true"/><span>Loading drawing preview…</span></div>}
  </div>
 </div>;
 const ridgeControls=ridgeEdit&&<div className="qc-owner-actions">
  <span>{ridgeEdit.points.length===2?'Check the new line.':'Pick '+(ridgeEdit.points.length===0?'the first':'the second')+' point on the face boundary.'}</span>
  <QcButton size="sm" disabled={busy||ridgeEdit.points.length!==2} onClick={()=>void submitJunction(ridgeEdit,'split-ridge',ridgeEdit.points)}>Save ridge</QcButton>
  <QcButton size="sm" variant="ghost" onClick={()=>setRidgeEdit(null)}>Cancel</QcButton>
 </div>;
 const model=<div style={{minWidth:0}}><h4>3D roof</h4>{v.groups.length>1&&<label>3D roof group<select className="qc-owner-input" value={activeGroup?.id??''} onChange={e=>{setGroupId(e.target.value);setSelected(null);setHidden([]);callbacks.current.onSelect?.(null);}}>{v.groups.map(g=><option key={g.id} value={g.id}>{g.label}{g.preview?' — conditional preview':g.document?'':' — evidence needed'}</option>)}</select></label>}
  {preview && <div role="status" className="qc-owner-warning">
   <strong className="inline-flex rounded-full border border-amber-200 bg-amber-100 px-2.5 py-1 text-xs font-medium text-amber-900">
    Conditional 3D Preview
   </strong>
   <p>Heights are assumed for this group only. The preview does not affect measurements or pricing.</p>
   <p>{failedJoins.length===1?'One join needs review.':`${failedJoins.length} joins need review.`} The largest remaining gap is {fmt(preview.maxGapMm,'mm')}.</p>
  </div>}
  {activeGroup && !preview && <p className={activeGroup.datum==='relative'||activeGroup.datum==='unconfirmed'?'qc-owner-warning':''}>
   {activeGroup.reason}
  </p>}
  {nativeGaps.length>0 && <div className="qc-owner-table"><table>
   <caption>Native join gaps · Physical lengths held</caption>
   <thead><tr><th>Edge</th><th>Faces</th><th>Maximum gap</th></tr></thead>
   <tbody>{nativeGaps.map(edge=><tr key={edge.id}>
    <td><QcButton size="sm" variant="ghost" onClick={()=>select('edge',edge.id)}>{edge.label}</QcButton></td>
    <td>{edge.faces.map(id=>faceLabels[id]??id).join(' / ')}</td>
    <td>{fmt(edge.joinGapMm!,'mm')}</td>
   </tr>)}</tbody>
  </table></div>}
  {diagnostics && !activeGroup.document && <details open={detailed}>
   <summary>3D join diagnostics</summary>
   <p>{diagnostics.supportedFaceIds.length} of {activeGroup.faceIds.length} faces have a pitch and a possible fall direction.</p>
   {preview && <>
    <p>{activeGroup.reason}. The preview fits relative eave heights to the traced joins. Its maximum allowed gap is {fmt(preview.toleranceMm,'mm')}.</p>
    <p>Fall direction and eave height above this group’s lowest eave</p>
    <ul>{assumptions?.map(line=><li key={line}>{line}</li>)}</ul>
   </>}
   {failedJoins.length>0 && <div className="qc-owner-table"><table>
    <caption>Failed joins</caption>
    <thead><tr><th>Edge</th><th>Faces</th><th>Common eave gap</th><th>Gap after fitting</th></tr></thead>
    <tbody>{failedJoins.map((join,i)=>{
      const edge = v.edges.find(e=>e.id===join.edgeId);
      return <tr key={join.edgeId+'-'+i}>
       <td>{edge ? <QcButton size="sm" variant="ghost" onClick={()=>select('edge',edge.id)}>{edge.label}</QcButton> : `Join ${i+1}`}</td>
       <td>{join.faceIds.map(id=>faceLabels[id]??id).join(' / ')}</td>
       <td>{fmt(join.maxGapMm,'mm')}</td><td>{fmt(join.residualMm,'mm')}</td>
      </tr>;
    })}</tbody>
   </table></div>}
  </details>}
  {partial&&<p className="qc-owner-warning">Partial 3D preview. {imageFaceLabel(partial.suspect.target.faceId)} remains on the plan with its measurements. Its relative roof level needs review.</p>}
  {scene ? <RoofMeshViewer document={scene} held conditionalPreview={!!preview||!!partial}
    reference={id=>v.faces.find(f=>f.id===id)?.sourceRefs.join(' · ')??'Source association not established'}
    faceLabels={faceLabels} edgeLabels={edgeLabels} perimeterPoints={preview||partial?undefined:perimeter?.points}
    selection={selectedMeshKeys[0]??''} selectionKeys={selectedMeshKeys} visibleFaceIds={visible.map(f=>f.id)}
    visibleEdgeKeys={visibleMeshEdges} labelMode={measurements?'measurements':'faces'} showTables={false}
    onSelect={key=>{
     if(key.startsWith('face:'))select('face',key.slice(5));
     else{const id=meshEdges[key];if(id)select('edge',id);}
    }}/> : <div className="qc-owner-card">
     <p>This group needs more evidence for 3D. Its source faces remain on the plan.</p>
     {onEdit&&<QcButton disabled={busy} onClick={onEdit}>{imageRoute?'Review scanned pitches':'Open drawing tools'}</QcButton>}
    </div>}
 </div>;
 return <section className="qc-owner-card" id="qc-unified-roof-review">
  <div className="qc-owner-head" style={{alignItems:'center'}}>
   <div><h3 style={{margin:0}}>{mode==='3d'?'3D roof model':'Roof measurements & perimeter'}</h3><p style={{margin:'2px 0 0'}}>{v.faces.length} faces · {v.edges.length} edges{v.page?` · Page ${v.page}`:''} · {v.scaleStatus}</p></div>
   <div className="qc-owner-actions">
    {onOpenTakeoff?<QcButton size="sm" variant="primary" disabled={busy} onClick={onOpenTakeoff}>Edit in Digital Takeoff →</QcButton>:takeoffHref?<a href={takeoffHref} className="qc-button" data-qc-component="C02" data-qc-variant="primary" data-qc-size="sm">Edit in Digital Takeoff →</a>:null}
    {onEdit&&<QcButton size="sm" variant="ghost" disabled={busy} onClick={onEdit}>{imageRoute?'Edit scanned pitches':'Pitch / edge notes'}</QcButton>}
   </div>
  </div>
  {!!junctionTargets.length&&<JunctionEvidenceReview state={state} targets={junctionTargets} busy={busy}
    openPlan={openPlan} openSource={openSource} onReview={reviewJunction} edges={v.edges}
    onLocate={edgeId=>{onSwitchToPlan?.();setMode('plan');select('edge',edgeId);}}/>}
  {draft&&mode!=='3d'&&<section aria-label="Roof review pass" className="qc-owner-form">
   <h4>Roof review pass</h4>
   <ul className="qc-owner-actions">
    {(['ridge','valley'] as const).map(kind=>{
     const edges=v.edges.filter(edge=>edge.id.startsWith('scan-edge-')&&edge.kind===kind&&edge.projected!==null);
     return edges.length?<li key={kind}><strong>{kind==='ridge'?'Ridge':'Valley'}</strong> · {fmt(edges.reduce((sum,edge)=>sum+edge.projected!,0),'m')} on plan</li>:null;
    })}
   </ul>
   {draft.checks.length>0&&<details open={detailed}><summary>Items to check</summary><ul className="grid gap-2">{draft.checks.map((check,index)=><li key={index}>{check}</li>)}</ul></details>}
  </section>}
  {mode!=='3d'&&perimeter&&<div className="qc-intel-perimeter-strip" aria-label="Perimeter and corner summary">
   <button type="button" className={`qc-intel-perimeter-chip${layerFilter==='all'?' is-active':''}`} onClick={()=>{setLayerFilter('all');setComponentFilter('all');}}>All edges ({v.edges.length})</button>
   <button type="button" className={`qc-intel-perimeter-chip${layerFilter==='fascia'?' is-active':''}`} title="Fascia includes eaves plus rakes/barges" onClick={()=>{setLayerFilter(f=>f==='fascia'?'all':'fascia');setComponentFilter('all');}}><span className="qc-intel-dot" style={{background:'#0f766e'}}/>Fascia (Eaves + Barges) · {fmt(perimeter.fasciaLengthM,'m')}</button>
   <button type="button" className={`qc-intel-perimeter-chip${layerFilter==='spouting'?' is-active':''}`} title="Spouting equals eaves only (Fascia minus rakes/barges)" onClick={()=>{setLayerFilter(f=>f==='spouting'?'all':'spouting');setComponentFilter('all');}}><span className="qc-intel-dot" style={{background:'#15803d'}}/>Spouting (Fascia − Barges) · {fmt(perimeter.spoutingLengthM,'m')}</button>
   <button type="button" className={`qc-intel-perimeter-chip${showMarkers?' is-active':''}`} onClick={()=>setShowMarkers(m=>!m)} title="Toggle external corner, internal corner & gable apex markers"><span className="qc-intel-dot" style={{background:'#0891b2'}}/>Ext corners: {perimeter.externalCorners.length} · <span className="qc-intel-dot" style={{background:'#9333ea'}}/>Int: {perimeter.internalCorners.length} · <span className="qc-intel-dot" style={{background:'#ea580c'}}/>Apexes: {perimeter.gableApexes.length}</button>
  </div>}
  <div className="qc-owner-actions" style={{fontSize:13}}>
   <label className="qc-owner-check"><input type="checkbox" checked={measurements} onChange={e=>setMeasurements(e.target.checked)}/>Edge lengths</label>
   {mode!=='3d'&&mode!=='original'&&<label className="qc-owner-check"><input type="checkbox" checked={showPitchLabels} onChange={event=>setShowPitchLabels(event.target.checked)}/>Pitch labels</label>}
   {mode!=='3d'&&<label style={{display:'inline-flex',alignItems:'center',gap:6}}>Filter <select className="qc-intel-icon-select" aria-label="Filter roof components" value={componentFilter} onChange={e=>{setComponentFilter(e.target.value);setLayerFilter('all');}}><option value="all">All components</option>{categories.map(category=><option key={category} value={category}>{category}</option>)}</select></label>}
   {mode!=='3d'&&v.unresolvedLines.length>0&&<label className="qc-owner-check"><input type="checkbox" checked={showOther} onChange={e=>setShowOther(e.target.checked)}/>Other source lines ({v.unresolvedLines.length})</label>}
  </div>
  <div style={{display:'grid',gridTemplateColumns:mode==='compare'?'repeat(auto-fit,minmax(min(100%,320px),1fr))':'minmax(0,1fr)',gap:16,alignItems:'start'}}>{mode!=='3d'&&plan}{(mode==='compare'||mode==='3d')&&model}</div>
  {mode!=='3d'&&mode!=='original'&&ridgeControls}
  {mode!=='original'&&mode!=='3d'&&!!v.junctions?.length&&<div className="qc-owner-actions">
   {v.junctions.map((j,i)=><QcButton key={j.faceId+'-'+i} size="sm" variant="ghost" onClick={()=>select('face',j.faceId)}>
    {v.faces.find(f=>f.id===j.faceId)?.label} · {j.end?'Possible ridge':'Check for a ridge'}
   </QcButton>)}
  </div>}
  {mode!=='original'&&mode!=='3d'&&saveJunction&&v.junctionDecisions?.map(d=><div key={d.faceId+'-'+d.edgeIds.join('-')} className="qc-owner-actions">
   <span>{imageFaceLabel(d.faceId)} · {d.kind==='split-ridge'?'Ridge split saved':d.kind==='exclude-face'?'Excluded from pricing':'Kept as one face'}</span>
   {d.kind==='split-ridge'&&<QcButton size="sm" variant="ghost" disabled={busy} onClick={()=>setRidgeEdit({...d,points:[]})}>Redraw ridge</QcButton>}
   <QcButton size="sm" variant="ghost" disabled={busy} onClick={()=>void submitJunction(d,'restore')}>Restore original</QcButton>
  </div>)}
  {mode!=='original'&&mode!=='3d'&&showPitchLabels&&<small>{scan?'≈ Suggested pitch · ':''}? Needs checking</small>}
  {!hasScaleIssue&&slopingAreas.length>0&&(estimatedFaceCount>0||slopingAreas.length<v.faces.length)&&
   <p><strong>{fmt(slopingAreas.reduce((sum,area)=>sum+area,0),'m²')}</strong> {estimatedFaceCount?'estimated sloping area':'measured sloping area'}
    {' '}across {slopingAreas.length} of {v.faces.length} faces{estimatedFaceCount?' including pending pitches':''}.</p>}
  {selectedPoint&&<div className="qc-owner-card" aria-live="polite" style={{padding:14}}>
   <div className="qc-owner-head" style={{alignItems:'center'}}>
    <div><h4 style={{margin:0}}>{selectedPoint.label}</h4><p style={{margin:'4px 0 0'}}>{selectedPoint.evidence}</p></div>
    <QcButton size="sm" variant="ghost" onClick={()=>setSelectedPoint(null)}>Close</QcButton>
   </div>
   <p style={{margin:0,fontSize:13}}>Systems: <strong>{selectedPoint.systems.length?selectedPoint.systems.join(', '):'Perimeter geometry'}</strong> · Incident edges: {selectedPoint.incidentEdgeIds.join(', ')}{selectedPoint.reviewCandidate?' · Flagged for review':''}</p>
  </div>}
  {(selectedFace||selectedEdge)&&<div className="qc-owner-card" aria-live="polite"><h4>Selected {selectedFace?.label??selectedEdge!.label}</h4>{selectedFace?<p>{fmt(selectedFace.projected,'m²')} projected · {fmt(selectedFace.gross,'m²')} gross sloping · {selectedFace.pitch===null?(selectedPitch?.pending?'Pitch estimate available':'Pitch not established'):`${fmt(selectedFace.pitch,'°')} pitch`}. {previewed.has(selectedFace.id)?'Conditional preview with assumed height.':built.has(selectedFace.id)?'Native candidate plane.':'3D placement requires evidence.'}</p>:<p>{selectedEdge!.kind} · {edgeDescription(selectedEdge!)}. Faces {selectedFaces.map(id=>v.faces.find(f=>f.id===id)?.label??id).join(', ')||'Not associated'}.</p>}
   {selectedFace&&v.junctions?.filter(j=>j.faceId===selectedFace.id).map((j,i)=><p key={i} className="qc-owner-warning">
    {j.end?'The dashed line shows a possible ridge.':'Check this junction for a ridge.'} Two {j.kind==='valley'?'valleys':'hips'} meet here.
    {j.holdReuse?' This face is carried as a new-material allowance until its roof shape is reviewed.':''}
   </p>)}
   {selectedFace?.pendingPitch&&<p className="qc-owner-warning">Confirm this split face’s inherited pitch before ordering its sheets.</p>}
   {selectedFace?.excluded&&<p>Excluded from quote pricing. The original drawing is retained.</p>}
   {selectedFace&&saveJunction&&v.junctions?.filter(j=>j.faceId===selectedFace.id&&/^scan-face-\d+$/.test(j.faceId)).map((j,i)=><div key={i} className="qc-owner-actions">
    {j.end&&<QcButton size="sm" disabled={busy} onClick={()=>void submitJunction(j,'split-ridge')}>Accept ridge</QcButton>}
    <QcButton size="sm" variant="ghost" disabled={busy} onClick={()=>setRidgeEdit({...j,points:[]})}>Draw ridge</QcButton>
    <QcButton size="sm" variant="ghost" disabled={busy} onClick={()=>void submitJunction(j,'dismiss')}>Keep as one face</QcButton>
    <QcButton size="sm" variant="ghost" disabled={busy} onClick={()=>void submitJunction(j,'exclude-face')}>Exclude face</QcButton>
   </div>)}
   {selectedPitch?.pending&&<p>{selectedPitch.inferred?'Inferred':'Suggested'} pitch <strong>≈{selectedPitch.pitch}°</strong>
    {selectedPitch.slopeEstimate!==null&&<> · {fmt(selectedPitch.slopeEstimate,'m²')} estimated sloping area</>} · Pending pitch confirmation</p>}
   {selectedNumber>0&&pitchReadings.flatMap((reading,index)=>{
    const match=reading.faceMatches?.find(item=>item.faceNumber===selectedNumber);
    return match?[<p key={index}><strong>Page {reading.page??v.page} · {reading.view} · {reading.kind==='elevation'?'≈':''}{reading.degrees}°{match.inferred?' · Inferred':''}</strong> · {match.reason}</p>]:[];
   })}
   {(selectedFace?.issues.filter(issue=>!selectedPitch?.pending||issue!=='Pitch missing')??selectedEdge?.issues??[]).map(issue=><p key={issue} className="qc-owner-warning">{issue}</p>)}
   <div className="qc-owner-actions"><QcButton disabled={!selectedFaces.length} onClick={()=>setHidden(v.faces.filter(f=>!selectedFaces.includes(f.id)).map(f=>f.id))}>Isolate selected faces</QcButton><QcButton disabled={!selectedFaces.length} onClick={()=>setHidden(old=>[...new Set([...old,...selectedFaces])])}>Hide selected faces</QcButton>{imageRoute&&onOpenTakeoff?<QcButton disabled={busy} onClick={onOpenTakeoff}>Edit in Digital Takeoff</QcButton>:onEdit&&<QcButton disabled={busy} onClick={onEdit}>{imageRoute?'Review scanned pitches':'Edit in drawing tools'}</QcButton>}</div>
   {detailed&&<details open><summary>Source references</summary>{(selectedFace?.sourceRefs??selectedEdge?.sourceRefs??[]).map(ref=><p key={ref} style={{overflowWrap:'anywhere'}}>{ref}</p>)}</details>}
  </div>}
  {hidden.length>0&&<p>{hidden.length} faces hidden for inspection. <QcButton onClick={()=>setHidden([])}>Show all faces</QcButton></p>}
  {state.drainageRule===undefined && adoptDrainage && v.faces.length>0 && mode!=='3d' &&
   <div className="qc-owner-actions">
    <QcButton disabled={busy} onClick={()=>void adoptDrainage()}>Use downpipe rule on this job</QcButton>
   </div>}
  {state.drainageRule&&<DownpipeReview settings={state.drainageRule} runs={drainageRuns} drafts={state.downpipeDrafts??[]} notes={outletNotes} busy={busy} save={saveDownpipeDraft}/>}
  {specialFeatures&&(specialFeatures.drainage.downpipeDiameterMm!==null||specialFeatures.drainage.maxCatchmentPerDownpipeM2!==null||specialFeatures.drainage.specNotes.length>0||specialFeatures.features.length>0)&&<details open={detailed} style={{borderTop:'1px solid var(--qc-border-divider)',paddingTop:8}}>
   <summary style={{fontSize:13}}>
    Drainage, catchments &amp; roof features
    {specialFeatures.drainage.downpipeDiameterMm?` · ${specialFeatures.drainage.downpipeDiameterMm}mm Ø downpipes`:''}
    {!state.drainageRule&&specialFeatures.drainage.minRequiredDownpipes?` (min ${specialFeatures.drainage.minRequiredDownpipes} for ${fmt(specialFeatures.drainage.roofPlanAreaM2,'m²')} catchment)`:''}
    {specialFeatures.features.length>0?` · ${specialFeatures.features.length} feature group${specialFeatures.features.length===1?'':'s'} noted`:''}
   </summary>
   <div className="qc-owner-form" style={{marginTop:10}}>
    {(specialFeatures.drainage.downpipeDiameterMm!==null||specialFeatures.drainage.maxCatchmentPerDownpipeM2!==null||specialFeatures.drainage.specNotes.length>0)&&<div className="qc-owner-card" style={{padding:12}}>
     <h4 style={{margin:0}}>Downpipes &amp; rain catchment</h4>
     <p style={{margin:'4px 0 0',fontSize:13}}>
      {specialFeatures.drainage.downpipeDiameterMm?<>Spec: <strong>{specialFeatures.drainage.downpipeDiameterMm} mm Ø downpipes</strong></>:<>Downpipe specification</>}
      {specialFeatures.drainage.maxCatchmentPerDownpipeM2?<> · max catchment <strong>{specialFeatures.drainage.maxCatchmentPerDownpipeM2} m² / downpipe</strong></>:null}
      {!state.drainageRule&&specialFeatures.drainage.minRequiredDownpipes&&specialFeatures.drainage.roofPlanAreaM2?<> · Roof plan area <strong>{fmt(specialFeatures.drainage.roofPlanAreaM2,'m²')}</strong> → minimum <strong>{specialFeatures.drainage.minRequiredDownpipes} downpipes</strong></>:null}
     </p>
     {!state.drainageRule&&specialFeatures.drainage.spoutingRuns.length>0&&<div className="qc-owner-table" style={{marginTop:8}}><table><thead><tr><th>Spouting run</th><th>Length</th><th>Draining faces</th><th>Catchment area</th></tr></thead><tbody>
      {specialFeatures.drainage.spoutingRuns.map(run=><tr key={run.edgeId}><td><strong>{run.label}</strong></td><td>{fmt(run.lengthM,'m')}</td><td>{run.faceIds.map(id=>v.faces.find(f=>f.id===id)?.label??id).join(', ')}</td><td>{run.faceAreaM2>0?fmt(run.faceAreaM2,'m²'):'—'}</td></tr>)}
     </tbody></table></div>}
     {specialFeatures.drainage.specNotes.length>0&&<ul style={{margin:'8px 0 0',paddingLeft:18,fontSize:12,color:'var(--qc-text-secondary)'}}>
      {specialFeatures.drainage.specNotes.slice(0,5).map((n,i)=><li key={i}>Page {n.page}: {n.excerpt}</li>)}
     </ul>}
    </div>}
    {specialFeatures.features.length>0&&<div className="qc-owner-card" style={{padding:12}}>
     <h4 style={{margin:0}}>Detected roof features (dormers, dutch gables, skylights, chimneys &amp; vents)</h4>
     <ul style={{margin:'8px 0 0',paddingLeft:18,fontSize:13,display:'grid',gap:6}}>
      {specialFeatures.features.map(feat=><li key={feat.id}>
       <strong>{feat.label}</strong>{feat.countHint?` (${feat.countHint})`:''} · Pages {feat.pages.join(', ')||'plan'}
       <div style={{fontSize:12,color:'var(--qc-text-secondary)',marginTop:2}}>{feat.excerpts.slice(0,3).join(' · ')}</div>
      </li>)}
     </ul>
    </div>}
   </div>
  </details>}
  {criticalIssues.map(issue=><p key={issue} className="qc-owner-warning">{issue}</p>)}
  {!!v.drawingNotes?.length && <details open={detailed}>
   <summary>Drawing notes ({v.drawingNotes.length})</summary>
   {v.drawingNotes.map((note,i)=><p key={i}>{note}</p>)}
  </details>}
  {mode!=='3d'&&<details open={detailed}><summary>All face and edge measurements</summary><p>Values are source-bound candidates. Provisional scale, physical continuity and scope findings remain separate from visual appearance. Hidden faces remain listed.</p>
   <div className="qc-owner-table"><table><thead><tr><th>Visible</th><th>Face</th><th>Projected</th><th>Gross sloping</th><th>Pitch</th><th>3D evidence</th></tr></thead><tbody>{v.faces.map(f=><tr key={f.id}><td><input type="checkbox" aria-label={`Show ${f.label}`} checked={!hidden.includes(f.id)} onChange={e=>setHidden(old=>e.target.checked?old.filter(id=>id!==f.id):[...old,f.id])}/></td><td><QcButton variant={selectedFace?.id===f.id?'primary':'ghost'} onClick={()=>select('face',f.id)}>{f.label}</QcButton></td><td>{fmt(f.projected,'m²')}</td><td>{f.gross===null&&facePitches.get(f.id)?.slopeEstimate!=null?`≈${fmt(facePitches.get(f.id)!.slopeEstimate,'m²')} · pending`:fmt(f.gross,'m²')}</td><td>{facePitches.get(f.id)?.pending?`≈${facePitches.get(f.id)!.pitch}° · pending`:fmt(f.pitch,'°')}</td><td>{previewed.has(f.id)?'Conditional preview':built.has(f.id)?'Candidate plane':'Needs evidence'}</td></tr>)}</tbody></table></div>
   <div className="qc-owner-table"><table><thead><tr><th>Edge</th><th>Candidate type</th><th>Projected</th><th>Physical</th><th>Status</th></tr></thead><tbody>{v.edges.map(e=><tr key={e.id}><td><QcButton variant={selectedEdge?.id===e.id?'primary':'ghost'} onClick={()=>select('edge',e.id)}>{e.label}</QcButton></td><td>{e.kind}</td><td>{fmt(e.projected,'m')}</td><td>{e.physical===null?'Held':fmt(e.physical,'m')}</td><td>{e.issues.join('; ')||'Conditional source measurement'}</td></tr>)}</tbody></table></div>
  </details>}
  <details open={detailed}><summary>Original evidence and coverage</summary><p>{v.frame}. This view includes identified source geometry, not a guarantee that every roof or concealed surface has been found.</p>{v.observations.length>0?<><p>Additional drawing observations to compare with the roof plan:</p>{v.observations.map((o,i)=><p key={i}>Page {o.page}: {o.excerpt}</p>)}</>:<p>No additional literal roof-level evidence is available in this review. Use elevations or other source drawings where supplied.</p>}</details>
 </section>;
}
