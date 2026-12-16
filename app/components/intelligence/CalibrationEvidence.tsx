'use client';
import {useEffect,useId,useMemo,useRef,useState} from 'react';
import type {State} from '@/app/lib/intelligence/owner-pilot/core';
import type {PdfPaths} from '@/app/lib/intelligence/structured-geometry/pdf-evidence';
import {buildCalibrationEvidence,calibrationMarkBounds,calibrationProofBounds,calibrationSvgPoint,type CalibrationProof,type CalibrationProofSpan} from '@/app/lib/intelligence/structured-geometry/calibration-evidence';
import {layoutRoofLabels} from '@/app/lib/intelligence/structured-geometry/roof-review-display';
import {QcButton} from '../ui/v2/QcButton';
import {renderNativePlanPreview,type SharedPlanPreviewState} from './native-plan-preview';
import {useRoofSvgViewport} from './useRoofSvgViewport';
import {RoofSvgLabels} from './RoofSvgLabels';

export type CalibrationEvidenceProps={
 document:PdfPaths;state:State;ids?:string[];openSource?:()=>Promise<string>;onCorrect?:()=>void;busy?:boolean;
 /** Keep mounted between review tools. First request is lazy; once requested,
  * its image survives tool changes. Replacement/unmount aborts and revokes it. */
 active?:boolean;detailed?:boolean;
 /** The same retained page raster can be embedded by an offline review. */
 background?:string;
 /** Job-scoped shared preview owned by JobWorkbench; child never revokes it. */
 sharedPreview?:SharedPlanPreviewState;
};
const number=(n:number,digits=2)=>n.toLocaleString(undefined,{maximumFractionDigits:digits});
const mm=(metres:number)=>`${number(metres*1000)} mm`;
const difference=(value:number|null)=>value===null?'Scale not applied':Math.abs(value)<.1?'<0.1 mm difference':`${value>0?'+':''}${number(value,1)} mm difference`;

export function CalibrationEvidence({document:p,state,ids,openSource,onCorrect,busy=false,active=true,detailed=false,background:embedded='',sharedPreview}:CalibrationEvidenceProps){
 const proof=useMemo(()=>buildCalibrationEvidence(p,state,ids),[p,state,ids?.join('|')]);
 const binding=JSON.stringify([p.sourceHash,p.page,p.width,p.height,p.coordinateFrame??null]),callbacks=useRef({openSource});callbacks.current={openSource};
 const [requested,setRequested]=useState(active?binding:''),[attempt,setAttempt]=useState(0);
 const [preview,setPreview]=useState({binding:'',url:'',error:'',busy:false});
 const canOpen=!!openSource,usesShared=!!sharedPreview;
 useEffect(()=>{if(active)setRequested(binding);},[active,binding]);
 useEffect(()=>{
  if(usesShared){setPreview({binding,url:'',error:'',busy:false});return;}
  setPreview({binding,url:'',error:'',busy:false});
  if(requested!==binding||embedded||!canOpen||!proof.validSource)return;
  const controller=new AbortController();let url='';setPreview({binding,url:'',error:'',busy:true});
  const timeout=setTimeout(()=>{controller.abort();setPreview({binding,url:'',error:'Original page preview timed out. Retry the retained drawing.',busy:false});},30000);
  void(async()=>{try{
   const link=await callbacks.current.openSource!();if(controller.signal.aborted)return;
   const blob=await renderNativePlanPreview(link,p,controller.signal);
   if(!controller.signal.aborted){url=URL.createObjectURL(blob);setPreview({binding,url,error:'',busy:false});}
  }catch{if(!controller.signal.aborted)setPreview({binding,url:'',error:'Original page preview is unavailable. The observations below still use retained source coordinates; retry before checking their placement.',busy:false});}
  finally{clearTimeout(timeout);}})();
  return()=>{controller.abort();clearTimeout(timeout);if(url)URL.revokeObjectURL(url);};
 // Active deliberately is not a dependency: switching review tools retains
 // the completed preview and lets a request already in progress finish.
 },[binding,requested,canOpen,embedded,attempt,proof.validSource,usesShared]);
 if(!active&&requested!==binding&&!usesShared)return null;
 const current=usesShared?sharedPreview:preview.binding===binding?preview:null,image=embedded||current?.url||'';
 const previewBusy=!!current?.busy&&!image,previewError=current?.error||'';
 const retryPreview=()=>usesShared?sharedPreview.retry():setAttempt(n=>n+1);
 const usedCount=proof.spans.filter(s=>s.used).length;
 const scaleHeadline=proof.denominator===null?'No scale applied':`${proof.status==='provisional'?'Provisional working scale':proof.status==='owner-confirmed'?'Confirmed scale':'Scale'} 1:${number(proof.denominator,4)} · Page ${p.page}${usedCount?` · ${usedCount===1?'One dimension':usedCount===2?'Two dimensions':`${usedCount} dimensions`} checked`:''}`;
 return <section className="qc-owner-card" aria-label="Calibration evidence" hidden={!active}>
  <div className="qc-owner-line"><div><h3>{proof.title}</h3><p>{scaleHeadline}</p></div>{onCorrect&&<QcButton disabled={busy} onClick={onCorrect}>{proof.status==='verified'||proof.status==='owner-confirmed'?'Edit or confirm scale':'Set or confirm scale'}</QcButton>}</div>
  {(proof.status==='invalid'||proof.status==='provisional')&&<p className="qc-owner-warning">{proof.reason}</p>}
  {proof.validSource&&<>
   {previewError&&<p role="status" className="qc-owner-warning">{previewError} <QcButton size="sm" disabled={previewBusy} onClick={retryPreview}>Retry preview</QcButton></p>}
   {!canOpen&&!embedded&&!usesShared&&<p>The original source image is not available in this view. Source-coordinate observations are shown without a background.</p>}
   <CalibrationEvidenceCanvas detailed={detailed} key={binding} document={p} proof={proof} background={image} loading={previewBusy}/>
  </>}
  {proof.warnings.length>0&&<details open={detailed}><summary>Source evidence notes ({proof.warnings.length})</summary>{proof.warnings.map(warning=><p key={warning}>{warning}</p>)}</details>}
 </section>;
}

function CalibrationEvidenceCanvas({document:p,proof,background,loading=false,detailed}:{document:PdfPaths;detailed:boolean;proof:CalibrationProof;background:string;loading?:boolean}){
 const helpId=useId(),[selected,setSelected]=useState(''),[showObserved,setShowObserved]=useState(false);
 const viewport=useRoofSvgViewport({x:0,y:0,width:p.width,height:p.height},`${p.sourceHash}:${p.page}:${p.width}:${p.height}`);
 const used=proof.spans.filter(span=>span.used),observed=proof.spans.filter(span=>!span.used),visible=proof.spans.filter(span=>span.used||showObserved||selected===span.id),activeSpan=proof.spans.find(span=>span.id===selected),activeMark=proof.scaleMarks.find(mark=>mark.id===selected);
 const select=(id:string)=>{
  setSelected(id);const span=proof.spans.find(s=>s.id===id),mark=proof.scaleMarks.find(s=>s.id===id);
  if(span)viewport.fit(calibrationProofBounds(p,span));else if(mark)viewport.fit(calibrationMarkBounds(p,mark));
 };
 const labels=layoutRoofLabels(visible.map(span=>{const a=calibrationSvgPoint(p,span.a),b=calibrationSvgPoint(p,span.b);return {id:span.id,text:mm(span.printedMetres),anchor:viewport.toScreen((a[0]+b[0])/2,(a[1]+b[1])/2),selected:selected===span.id,priority:span.used?30:10};}),viewport.size.width,viewport.size.height);
 const sx=viewport.view.width/viewport.size.width,sy=viewport.view.height/viewport.size.height;
 const row=(span:CalibrationProofSpan)=><div key={span.id} className="qc-owner-card" data-calibration-row={span.id} style={{padding:12,margin:0}}>
  <QcButton variant={selected===span.id?'primary':'ghost'} aria-label={`Show ${mm(span.printedMetres)} ${span.source==='owner'?'your known dimension':'printed dimension'} on source`} onClick={()=>select(span.id)}>{span.source==='owner'?'Your known dimension':`Printed ${mm(span.printedMetres)}`}</QcButton>
  <p style={{margin:'6px 0'}}>{span.measuredMetres===null?'Apply a scale to compare this span.':<><strong>{mm(span.measuredMetres)}</strong> measured from the retained endpoints · {difference(span.differenceMm)}</>}</p>
  <p style={{margin:0}}>{span.used?(span.source==='owner'?'Used for your calibration.':'Used in the accepted native scale check.'):'Observed on this page; not used to accept the current scale.'}{span.agrees===false?' This span disagrees with the applied scale.':''}</p>
 </div>;
 return <>
  <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,240px),1fr))',gap:10,marginBottom:12}} aria-label="Dimensions used for calibration">{used.map(row)}</div>
  {used.length===0&&<p>No dimension is recorded as accepted proof of this scale.</p>}
  {proof.scaleMarks.length>0&&<div className="qc-owner-actions" aria-label="Printed scale locations">{proof.scaleMarks.map(mark=><QcButton key={mark.id} variant={selected===mark.id?'primary':'ghost'} aria-label={`Show ${mark.text} on source`} onClick={()=>select(mark.id)}>Show printed 1:{number(mark.denominator)}</QcButton>)}</div>}
  <div className="qc-owner-actions" aria-label="Calibration viewport controls"><QcButton size="sm" aria-label="Zoom into calibration evidence" onClick={()=>viewport.zoom(1.3)}>+</QcButton><QcButton size="sm" aria-label="Zoom out of calibration evidence" onClick={()=>viewport.zoom(1/1.3)}>−</QcButton><QcButton size="sm" onClick={()=>{setSelected('');viewport.reset();}}>Fit source page</QcButton>{observed.length>0&&<label className="qc-owner-check"><input type="checkbox" checked={showObserved} onChange={e=>setShowObserved(e.target.checked)}/>Show other observed dimensions ({observed.length})</label>}</div>
  <div style={{position:'relative',minHeight:280}}>
   <svg ref={viewport.ref} {...viewport.handlers} className="qc-owner-plan" viewBox={viewport.viewBox} role="group" tabIndex={0} aria-describedby={helpId} aria-label="Original source page with calibration evidence" data-calibration-original={!!background} style={{height:'min(60vh,520px)',minHeight:320,width:'100%',minWidth:0,touchAction:'none',cursor:'grab',opacity:loading&&!background?.18:1,transition:'opacity .18s ease'}}>
    {background&&<image href={background} x={0} y={0} width={p.width} height={p.height} preserveAspectRatio="none"/>}
    {(!loading||background)&&proof.scaleMarks.map(mark=>{const [x0,y0,x1,y1]=mark.bounds,chosen=mark.id===selected;return <rect key={mark.id} data-scale-mark={mark.id} data-calibration-used={mark.used} x={x0} y={p.height-y1} width={x1-x0} height={y1-y0} fill={chosen?'#fed7aa':'#ffedd5'} fillOpacity={chosen?.32:.13} stroke="#ea580c" strokeWidth={chosen?3:2} vectorEffect="non-scaling-stroke" role="button" tabIndex={0} aria-label={`Select printed ${mark.text} on source`} aria-pressed={chosen} onClick={()=>select(mark.id)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();select(mark.id);}}}><title>{mark.text} · native source text location</title></rect>;})}
    {(!loading||background)&&visible.map(span=>{const a=calibrationSvgPoint(p,span.a),b=calibrationSvgPoint(p,span.b),chosen=selected===span.id,color=span.used?'#ea580c':'#64748b';return <g key={span.id} data-calibration-span={span.id} data-calibration-used={span.used}>
     {span.tickRefs.map(ref=>{const line=p.topology?.lines.find(l=>l.ref===ref);if(!line)return null;const ta=calibrationSvgPoint(p,line.a),tb=calibrationSvgPoint(p,line.b);return <line key={ref} x1={ta[0]} y1={ta[1]} x2={tb[0]} y2={tb[1]} stroke={color} strokeWidth={chosen?3:2} vectorEffect="non-scaling-stroke"/>;})}
     <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={color} strokeWidth={chosen?3:2} strokeDasharray={span.used?undefined:'4 3'} vectorEffect="non-scaling-stroke"/>
     {[a,b].map((point,i)=><ellipse key={i} data-calibration-endpoint={`${span.id}:${i}`} cx={point[0]} cy={point[1]} rx={3.2*sx} ry={3.2*sy} fill={color} stroke="white" strokeWidth={1.3} vectorEffect="non-scaling-stroke"/>)}
     <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke="transparent" strokeWidth={14} vectorEffect="non-scaling-stroke" role="button" tabIndex={0} aria-label={`Select ${mm(span.printedMetres)} calibration endpoints`} aria-pressed={chosen} onClick={()=>select(span.id)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();select(span.id);}}}/>
    </g>;})}
    {(!loading||background)&&<RoofSvgLabels labels={labels.placed} view={viewport.view} width={viewport.size.width} height={viewport.size.height} describe={id=>{const span=proof.spans.find(s=>s.id===id)!;return `${mm(span.printedMetres)} calibration evidence: ${span.measuredMetres===null?'scale not applied':`${mm(span.measuredMetres)} measured; ${difference(span.differenceMm)}`}`;}} select={select}/>}
   </svg>
   {loading&&!background&&<div role="status" className="qc-intel-canvas-loading"><div className="qc-intel-spinner" aria-hidden="true"/><span>Loading drawing page {p.page}…</span></div>}
  </div>
  <p id={helpId}>Select a dimension or printed scale to zoom to its source. Drag to pan; scroll or pinch to zoom. Arrows pan, + / − zoom, Home fits the page.{!background?' The original image is not currently displayed.':''}</p>
  {activeSpan&&<div aria-live="polite"><p><strong>{activeSpan.source==='owner'?'Your supplied span':`Printed ${mm(activeSpan.printedMetres)}`}</strong>{activeSpan.measuredMetres!==null?` · Native distance at 1:${number(proof.denominator!)}: ${number(activeSpan.measuredMetres*1000,4)} mm · ${difference(activeSpan.differenceMm)}`:''}</p><details open={detailed}><summary>Exact source endpoints and comparison</summary><p>PDF points (bottom-left origin): A ({number(activeSpan.a[0],8)}, {number(activeSpan.a[1],8)}), B ({number(activeSpan.b[0],8)}, {number(activeSpan.b[1],8)}).</p><p>{activeSpan.source==='native'?`Dimension stroke ${activeSpan.ref}; end marks ${activeSpan.tickRefs.join(', ')}.`:'These endpoints were provided by you.'}</p>{activeSpan.differenceMm!==null&&<p>Signed difference: {number(activeSpan.differenceMm,8)} mm ({number(activeSpan.differencePercent!,6)}%). The native comparison tolerance for this span is ±{number(activeSpan.toleranceMm)} mm.</p>}</details></div>}
  {activeMark&&<p aria-live="polite">{activeMark.text} is highlighted at its retained native text bounds on page {p.page}. {activeMark.used?'Independent nearby dimensions corroborate this ratio.':'This printed ratio is an observation; it does not independently establish the scale.'}</p>}
  <p>Orange endpoint markers identify the dimensions used for the saved calibration. Other observations are grey. Evidence applies to this source page and roof region; it does not establish scale for other pages.</p>
  {observed.length>0&&<details open={detailed||!used.length}><summary>Other observed dimensions ({observed.length})</summary><div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,240px),1fr))',gap:10,marginTop:10}}>{observed.map(row)}</div></details>}
 </>;
}
