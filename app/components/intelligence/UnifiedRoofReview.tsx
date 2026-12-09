'use client';
import {useEffect,useMemo,useRef,useState} from 'react';
import type {State} from '@/app/lib/intelligence/owner-pilot/core';
import {analyse} from '@/app/lib/intelligence/structured-geometry/core';
import {buildRoofReview,type RoofReviewSelection,type RoofReviewEdge} from '@/app/lib/intelligence/structured-geometry/roof-review-view';
import {RoofMeshViewer,type RoofMeshEdgeLabel} from './RoofMeshViewer';
import {RoofSourcePlan} from './RoofSourcePlan';
import {roofEdgeCategory,roofMeasurementLabel} from '@/app/lib/intelligence/structured-geometry/roof-review-display';
import {renderNativePlanPreview,readRetainedPlanImage} from './native-plan-preview';
import {QcButton} from '../ui/v2/QcButton';
export type {RoofReviewSelection} from '@/app/lib/intelligence/structured-geometry/roof-review-view';
export type UnifiedRoofReviewProps={state:State;busy?:boolean;openSource?:()=>Promise<string>;openPlan?:()=>Promise<string>;sourceIdentity?:string;initialTab?:'compare'|'plan'|'3d'|'original';reviewMode?:'compare'|'plan'|'3d'|'original';focusRequest?:number;focusSelection?:RoofReviewSelection|null;onSelect?:(selection:RoofReviewSelection|null)=>void;onEdit?:()=>void};
const fmt=(v:number|null,unit:string)=>v===null?'Not established':`${v.toLocaleString(undefined,{maximumFractionDigits:3})} ${unit}`;
const edgeDescription=(e:RoofReviewEdge)=>e.physical!==null?`${fmt(e.physical,'m')} physical candidate`:e.projected!==null?`${fmt(e.projected,'m')} projected; physical held`:'Scale or measurement required';
export function UnifiedRoofReview({state,busy=false,openSource,openPlan,sourceIdentity,initialTab='compare',reviewMode,focusRequest=0,focusSelection,onSelect,onEdit}:UnifiedRoofReviewProps){
 const result=useMemo(()=>{try{return {view:buildRoofReview(state),error:''};}catch(e){return {view:null,error:e instanceof Error?e.message:'Current geometry could not be validated'};}},[state]);
 const v=result.view,binding=sourceIdentity??`${v?.sourceHash??''}:${v?.page??''}:${v?.method??''}`;
 const [mode,setMode]=useState<'compare'|'plan'|'3d'|'original'>(reviewMode??initialTab),[selected,setSelected]=useState<RoofReviewSelection|null>(null),[groupId,setGroupId]=useState(''),[hidden,setHidden]=useState<string[]>([]),[measurements,setMeasurements]=useState(true),[componentFilter,setComponentFilter]=useState('all'),[showOther,setShowOther]=useState(false),[background,setBackground]=useState(''),[previewError,setPreviewError]=useState(''),[previewBusy,setPreviewBusy]=useState(false),[previewAttempt,setPreviewAttempt]=useState(0);
 const callbacks=useRef({openSource,openPlan,onSelect});callbacks.current={openSource,openPlan,onSelect};
 const previousBinding=useRef(binding),incomingFocusKey=JSON.stringify(focusSelection);
 useEffect(()=>{if(previousBinding.current===binding)return;previousBinding.current=binding;setSelected(null);setGroupId('');setHidden([]);setComponentFilter('all');callbacks.current.onSelect?.(null);},[binding]);
 useEffect(()=>{setMode(reviewMode??initialTab);},[initialTab,reviewMode,focusRequest,binding]);
 useEffect(()=>{
  if(focusSelection===undefined||!v)return;if(focusSelection===null){setSelected(null);return;}
  if(focusSelection.sourceHash!==v.sourceHash||focusSelection.page!==v.page)return;
  const faces=focusSelection.kind==='face'?(v.faces.some(f=>f.id===focusSelection.id)?[focusSelection.id]:[]):v.edges.find(e=>e.id===focusSelection.id)?.faces;
  if(!faces)return;if(focusSelection.kind==='face'&&!faces.length)return;
  const group=v.groups.find(g=>g.id===focusSelection.groupId&&g.faceIds.some(id=>faces.includes(id)))??v.groups.find(g=>g.document&&g.faceIds.some(id=>faces.includes(id)))??v.groups.find(g=>g.faceIds.some(id=>faces.includes(id)));
  setSelected(focusSelection);if(group)setGroupId(group.id);setHidden(old=>old.filter(id=>!faces.includes(id)));if(focusSelection.kind==='edge')setComponentFilter('all');
 },[incomingFocusKey,focusRequest,binding,v]);
 const original=v?.original,previewKey=original?.kind==='pdf'?`pdf:${original.document.sourceHash}:${original.document.page}:${original.document.width}:${original.document.height}`:original?.kind==='image'?`image:${original.hash}:${original.width}:${original.height}`:'none';
 const wantsOriginal=mode!=='3d',canOpen=original?.kind==='image'&&original.retainedPlan?!!openPlan:!!openSource;
 const currentPreviewBinding=`${binding}:${previewKey}`,[requestedPreview,setRequestedPreview]=useState('');
 useEffect(()=>{if(wantsOriginal&&canOpen&&original?.kind!=='none')setRequestedPreview(currentPreviewBinding);},[wantsOriginal,canOpen,currentPreviewBinding]);
 useEffect(()=>{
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
 },[currentPreviewBinding,requestedPreview,canOpen,previewAttempt]);
 if(result.error)return <section className="qc-owner-card"><h3>Roof review</h3><p role="status" className="qc-owner-warning">{result.error}. Existing source and correction tools remain available.</p>{onEdit&&<QcButton disabled={busy} onClick={onEdit}>Open drawing tools</QcButton>}</section>;
 if(!v)return null;
 const activeGroup=v.groups.find(g=>g.id===groupId)??v.groups.find(g=>g.document)??v.groups[0],visible=v.faces.filter(f=>!hidden.includes(f.id)),selectedFace=selected?.kind==='face'?v.faces.find(f=>f.id===selected.id):undefined,selectedEdge=selected?.kind==='edge'?v.edges.find(e=>e.id===selected.id):undefined;
 const selectedFaces=selectedFace?[selectedFace.id]:selectedEdge?.faces??[];
 const select=(kind:'face'|'edge',id:string)=>{const faces=kind==='face'?[id]:v.edges.find(e=>e.id===id)?.faces??[],g=activeGroup?.faceIds.some(f=>faces.includes(f))?activeGroup:v.groups.find(g=>g.document&&g.faceIds.some(f=>faces.includes(f)))??v.groups.find(g=>g.faceIds.some(f=>faces.includes(f)));const next={kind,id,sourceHash:v.sourceHash,...(v.page?{page:v.page}:{}),...(g?{groupId:g.id}:{})};setSelected(next);if(kind==='edge'&&componentFilter!=='all'&&roofEdgeCategory(v.edges.find(e=>e.id===id)?.kind??'')!==componentFilter)setComponentFilter('all');if(g)setGroupId(g.id);setHidden(old=>old.filter(f=>!faces.includes(f)));callbacks.current.onSelect?.(next);};
 const selectedMeshKeys=selectedFace?[`face:${selectedFace.id}`]:selectedEdge?Object.entries(activeGroup?.meshEdges??{}).filter(([,id])=>id===selectedEdge.id).map(([key])=>key):[];
 const faceLabels=Object.fromEntries(v.faces.map(f=>[f.id,f.label]));
 const edgeLabels:Record<string,RoofMeshEdgeLabel>=Object.fromEntries((activeGroup?.document?analyse(activeGroup.document).edges:[]).map((_,i)=>{const key=`edge-${i+1}`,e=v.edges.find(x=>x.id===activeGroup.meshEdges[key]);return [key,e?{text:roofMeasurementLabel(e.physical,e.projected),description:`${e.label}: ${e.kind}; ${edgeDescription(e)}${e.issues.length?`; ${e.issues.join('; ')}`:''}`}:{text:'Boundary · review',description:'This model boundary has no unique source edge association; measurement held'}];}));
 const built=new Set(v.groups.flatMap(g=>g.document?.faces.map(f=>f.id)??[]));
 const originalOnly=mode==='original',hasOriginal=original?.kind!=='none';
 const categories=[...new Set(v.edges.map(e=>roofEdgeCategory(e.kind)))];
 const visibleMeshEdges=componentFilter==='all'?undefined:Object.entries(activeGroup?.meshEdges??{}).filter(([,id])=>{const edge=v.edges.find(e=>e.id===id);return edge&&roofEdgeCategory(edge.kind)===componentFilter;}).map(([key])=>key);
 const plan=<div style={{minWidth:0}}><h4>{originalOnly?'Original drawing':'Plan and original overlay'}</h4>
  {previewBusy&&<p role="status">Opening the retained drawing…</p>}{previewError&&<p role="status">{previewError} <QcButton disabled={previewBusy} onClick={()=>setPreviewAttempt(n=>n+1)}>Retry preview</QcButton></p>}
  {hasOriginal&&!canOpen&&<p>Original preview is available through the retained source drawing. Source coordinates are shown below.</p>}
  {(!originalOnly||background)&&<RoofSourcePlan view={v} originalOnly={originalOnly} background={background} hidden={hidden} selectedFaces={selectedFaces} selectedEdgeId={selectedEdge?.id} showMeasurements={measurements} showOther={showOther} componentFilter={componentFilter} select={select}/>}
 </div>;
 const model=<div style={{minWidth:0}}><h4>3D roof</h4>{v.groups.length>1&&<label>3D roof group<select className="qc-owner-input" value={activeGroup?.id??''} onChange={e=>{setGroupId(e.target.value);setSelected(null);setHidden([]);callbacks.current.onSelect?.(null);}}>{v.groups.map(g=><option key={g.id} value={g.id}>{g.label}{g.document?'':' — evidence needed'}</option>)}</select></label>}
  {activeGroup&&<p className={activeGroup.datum==='relative'||activeGroup.datum==='unconfirmed'?'qc-owner-warning':''}>{activeGroup.reason}</p>}
  {activeGroup?.document?<RoofMeshViewer document={activeGroup.document} held reference={id=>v.faces.find(f=>f.id===id)?.sourceRefs.join(' · ')??'Source association not established'} faceLabels={faceLabels} edgeLabels={edgeLabels} selection={selectedMeshKeys[0]??''} selectionKeys={selectedMeshKeys} visibleFaceIds={visible.map(f=>f.id)} visibleEdgeKeys={visibleMeshEdges} labelMode={measurements?'measurements':'faces'} showTables={false} onSelect={key=>{if(key.startsWith('face:'))select('face',key.slice(5));else{const id=activeGroup.meshEdges[key];if(id)select('edge',id);}}}/>:<div className="qc-owner-card"><p>No supported planes are available for this group yet. Its source faces remain on the plan for review.</p>{onEdit&&<QcButton disabled={busy} onClick={onEdit}>Review pitch, direction or height evidence</QcButton>}</div>}
 </div>;
 return <section className="qc-owner-card" id="qc-unified-roof-review">
  <h3>Roof review</h3><p><strong>{v.faces.length} source faces · {built.size} with 3D placement</strong>{v.page?` · Page ${v.page}`:''} · {v.sourceName}</p><p className={v.provisional?'qc-owner-warning':''}>{v.scaleStatus}. {v.method==='image-scan'?'Image interpretation with native geometric review.':'Existing native geometry and measurements.'}</p>
  {reviewMode&&<details><summary>Other drawing views</summary><div className="qc-owner-actions"><QcButton onClick={()=>setMode('compare')}>Compare plan and 3D</QcButton>{hasOriginal&&<QcButton onClick={()=>setMode('original')}>Original drawing</QcButton>}{mode!==reviewMode&&<QcButton onClick={()=>setMode(reviewMode)}>Return to {reviewMode==='3d'?'3D':'plan'} review</QcButton>}</div></details>}
  {!reviewMode&&<div className="qc-owner-actions" aria-label="Roof review views">{(['compare','plan','3d','original'] as const).filter(x=>x!=='original'||hasOriginal).map(x=><QcButton key={x} variant={mode===x?'primary':'ghost'} aria-pressed={mode===x} onClick={()=>setMode(x)}>{x==='compare'?'Compare plan and 3D':x==='plan'?'Plan':x==='3d'?'3D':'Original drawing'}</QcButton>)}</div>}
  <div className="qc-owner-actions"><label className="qc-owner-check"><input type="checkbox" checked={measurements} onChange={e=>setMeasurements(e.target.checked)}/>Show edge measurements</label><label>Components <select className="qc-owner-input" aria-label="Filter roof components" value={componentFilter} onChange={e=>setComponentFilter(e.target.value)}><option value="all">All components</option>{categories.map(category=><option key={category} value={category}>{category}</option>)}</select></label>{v.unresolvedLines.length>0&&<label className="qc-owner-check"><input type="checkbox" checked={showOther} onChange={e=>setShowOther(e.target.checked)}/>Show other source lines ({v.unresolvedLines.length})</label>}</div>
  <div style={{display:'grid',gridTemplateColumns:mode==='compare'?'repeat(auto-fit,minmax(min(100%,320px),1fr))':'minmax(0,1fr)',gap:16,alignItems:'start'}}>{mode!=='3d'&&plan}{(mode==='compare'||mode==='3d')&&model}</div>
  {(selectedFace||selectedEdge)&&<div className="qc-owner-card" aria-live="polite"><h4>Selected {selectedFace?.label??selectedEdge!.label}</h4>{selectedFace?<p>{fmt(selectedFace.projected,'m²')} projected · {fmt(selectedFace.gross,'m²')} gross sloping · {selectedFace.pitch===null?'Pitch not established':`${fmt(selectedFace.pitch,'°')} pitch`}. {built.has(selectedFace.id)?'Native candidate plane.':'3D placement requires evidence.'}</p>:<p>{selectedEdge!.kind} · {edgeDescription(selectedEdge!)}. Faces {selectedEdge!.faces.map(id=>v.faces.find(f=>f.id===id)?.label??id).join(', ')||'Not associated'}.</p>}
   {(selectedFace?.issues??selectedEdge?.issues??[]).map(issue=><p key={issue} className="qc-owner-warning">{issue}</p>)}
   <div className="qc-owner-actions"><QcButton disabled={!selectedFaces.length} onClick={()=>setHidden(v.faces.filter(f=>!selectedFaces.includes(f.id)).map(f=>f.id))}>Isolate selected faces</QcButton><QcButton disabled={!selectedFaces.length} onClick={()=>setHidden(old=>[...new Set([...old,...selectedFaces])])}>Hide selected faces</QcButton>{onEdit&&<QcButton disabled={busy} onClick={onEdit}>Edit in drawing tools</QcButton>}</div>
   <details><summary>Source references</summary>{(selectedFace?.sourceRefs??selectedEdge?.sourceRefs??[]).map(ref=><p key={ref} style={{overflowWrap:'anywhere'}}>{ref}</p>)}</details>
  </div>}
  {hidden.length>0&&<p>{hidden.length} faces hidden for inspection. <QcButton onClick={()=>setHidden([])}>Show all faces</QcButton></p>}
  {v.issues.length>0&&<details open><summary>Items to review ({v.issues.length})</summary>{v.issues.map(issue=><p key={issue} className="qc-owner-warning">{issue}</p>)}</details>}
  <details><summary>All face and edge measurements</summary><p>Values are source-bound candidates. Provisional scale, physical continuity and scope findings remain separate from visual appearance. Hidden faces remain listed.</p>
   <div className="qc-owner-table"><table><thead><tr><th>Visible</th><th>Face</th><th>Projected</th><th>Gross sloping</th><th>Pitch</th><th>3D evidence</th></tr></thead><tbody>{v.faces.map(f=><tr key={f.id}><td><input type="checkbox" aria-label={`Show ${f.label}`} checked={!hidden.includes(f.id)} onChange={e=>setHidden(old=>e.target.checked?old.filter(id=>id!==f.id):[...old,f.id])}/></td><td><QcButton variant={selectedFace?.id===f.id?'primary':'ghost'} onClick={()=>select('face',f.id)}>{f.label}</QcButton></td><td>{fmt(f.projected,'m²')}</td><td>{fmt(f.gross,'m²')}</td><td>{fmt(f.pitch,'°')}</td><td>{built.has(f.id)?'Candidate plane':'Needs evidence'}</td></tr>)}</tbody></table></div>
   <div className="qc-owner-table"><table><thead><tr><th>Edge</th><th>Candidate type</th><th>Projected</th><th>Physical</th><th>Status</th></tr></thead><tbody>{v.edges.map(e=><tr key={e.id}><td><QcButton variant={selectedEdge?.id===e.id?'primary':'ghost'} onClick={()=>select('edge',e.id)}>{e.label}</QcButton></td><td>{e.kind}</td><td>{fmt(e.projected,'m')}</td><td>{e.physical===null?'Held':fmt(e.physical,'m')}</td><td>{e.issues.join('; ')||'Conditional source measurement'}</td></tr>)}</tbody></table></div>
  </details>
  <details><summary>Original evidence and coverage</summary><p>{v.frame}. This view includes identified source geometry, not a guarantee that every roof or concealed surface has been found.</p>{v.observations.length>0?<><p>Additional drawing observations to compare with the roof plan:</p>{v.observations.map((o,i)=><p key={i}>Page {o.page}: {o.excerpt}</p>)}</>:<p>No additional literal roof-level evidence is available in this review. Use elevations or other source drawings where supplied.</p>}</details>
 </section>;
}
