'use client';
import {useEffect,useMemo,useRef,useState} from 'react';
import {QcButton} from '../ui/v2/QcButton';
import {currentAgent,AGENT_MAX_CALLS,AGENT_MODEL,AGENT_REASONING,candidateGroups,calibrationAssessment} from '@/app/lib/intelligence/owner-pilot/estimating-agent';
import {calibrationReadyForHandoff,scaledProposalConnectivity} from '@/app/lib/intelligence/owner-pilot/agent-calibration';
import {suggestedScanPage} from '@/app/lib/intelligence/structured-geometry/scan-routing';
import {planDefaults} from '@/app/lib/intelligence/structured-geometry/roof-plan-review';
import {proposalRequirementsRoof} from '@/app/lib/intelligence/roofing/proposal-requirements';
import {requirementReview} from '@/app/lib/intelligence/roofing/requirements';
import {requestedRequirements} from '@/app/lib/intelligence/roofing/intake-scope';
import type {CostPreview} from '@/app/lib/intelligence/roofing/native-cost-review';
import type {State} from '@/app/lib/intelligence/owner-pilot/core';
import type {PdfPaths,XY} from '@/app/lib/intelligence/structured-geometry/pdf-evidence';
import {renderNativePlanPreview} from './native-plan-preview';
import {CalibrationEvidence} from './CalibrationEvidence';
import {buildCalibrationEvidence,calibrationMarkBounds,calibrationProofBounds,calibrationSvgPoint} from '@/app/lib/intelligence/structured-geometry/calibration-evidence';
import {useRoofSvgViewport} from './useRoofSvgViewport';
import {RoofSkeletonReview} from './RoofSkeletonReview';
import type {ProposalCorrection} from '@/app/lib/intelligence/structured-geometry/roof-proposal-correction';
const fmt=(n:number)=>n.toLocaleString(undefined,{maximumFractionDigits:2});
type Props={
 state:State;revision:number;busy:boolean;live:boolean;budget?:{used:number;cap:number|null};workerStatus?:string;
 inspect:()=>void;checkWorker:()=>void;start:(mode:'native'|'agent',page?:number)=>void;resume:()=>void;recover:()=>void;
 calibrate:(input:unknown)=>void;reprice:()=>void;correct:(input:ProposalCorrection)=>void;open:()=>Promise<string>;advanced:()=>void;
 chooseGroup?:(group:number)=>void;chooseComponent?:(requirement:string,libraryId:string,libraryRevision:string)=>void;
 reviewEstimate?:()=>void;confirmReview?:(fingerprint:string)=>void;reviewPreview?:CostPreview;reviewed?:boolean;handoff?:()=>void;handoffEnabled?:boolean;
};
function useOriginalPreview(p:PdfPaths,open:()=>Promise<string>){
 const [image,setImage]=useState(''),[error,setError]=useState('');const openRef=useRef(open);openRef.current=open;
 useEffect(()=>{const controller=new AbortController();let url='';setImage('');setError('');
  void openRef.current().then(link=>renderNativePlanPreview(link,p,controller.signal)).then(blob=>{if(!controller.signal.aborted){url=URL.createObjectURL(blob);setImage(url);}},()=>{if(!controller.signal.aborted)setError('Original preview is unavailable. Retry or open the retained drawing from advanced tools.');});
  return()=>{controller.abort();if(url)URL.revokeObjectURL(url);};
 },[p.sourceHash,p.page,p.width,p.height]);
 return {image,error};
}
export function GroupChooser({document:p,busy,open,choose,selected}:{document:PdfPaths;busy:boolean;open:()=>Promise<string>;choose?:(group:number)=>void;selected:number|null}){
 const groups=candidateGroups(p),[choice,setChoice]=useState(selected===null?'':String(selected)),{image,error}=useOriginalPreview(p,open);
 const index=choice===''?null:Number(choice),ids=index===null?[]:groups[index]?.ids??[],paths=[...p.paths,...(p.topology?.cells??[])].filter(c=>ids.includes(c.id));
 return <section className="qc-owner-card"><h3>{choose?'Choose the roof region':'Selected roof region'}</h3>
  <p>{choose?'Compare the highlighted outlines with the drawing, then choose the region to estimate. Other regions are not combined automatically.':'The highlighted outlines are the source geometry used for this estimate.'}</p>
  {error&&<p role="alert">{error}</p>}
  <svg className="qc-owner-plan" viewBox={`0 0 ${p.width} ${p.height}`} role="img" aria-label="Original drawing with selected roof candidate outlines">
   {image&&<image href={image} width={p.width} height={p.height}/>}
   {paths.map(path=><polygon key={path.id} points={path.ring.map(v=>`${v[0]},${p.height-v[1]}`).join(' ')} fill="rgba(255,107,53,.18)" stroke="#c2410c" strokeWidth={2} vectorEffect="non-scaling-stroke"/>)}
  </svg>
  {choose&&<><label>Drawing region<select className="qc-owner-input" value={choice} disabled={busy} onChange={e=>setChoice(e.target.value)}><option value="">Select a region to preview</option>{groups.map((g,i)=><option key={i} value={i}>Region {i+1} · {g.ids.length} faces · {g.sourceGroup==='all'?'all linework':g.sourceGroup==='solid'?'solid lines':g.sourceGroup==='dashed'?'dashed lines':'closed outlines'}</option>)}</select></label><QcButton variant="primary" disabled={busy||index===null} onClick={()=>{if(index!==null)choose(index);}}>Use this roof region</QcButton></>}
 </section>;
}
export function ComponentChoice({option,busy,choose}:{option:{requirement:string;label:string;items:{id:string;name:string;revision:string;reason?:string}[]};busy:boolean;choose:(requirement:string,libraryId:string,libraryRevision:string)=>void}){
 const [selected,setSelected]=useState('');const item=option.items.find(i=>i.id===selected);
 return <div className="qc-owner-actions"><label>{option.label}<select className="qc-owner-input" value={selected} disabled={busy} onChange={e=>setSelected(e.target.value)}><option value="">Choose a company component</option>{option.items.map(i=><option key={i.id} value={i.id}>{i.name}</option>)}</select></label><QcButton disabled={busy||!item} onClick={()=>{if(item)choose(option.requirement,item.id,item.revision);}}>Use component</QcButton></div>;
}
export function CalibrationEditor({document:p,state,ids,open,busy,save,detailed=false}:{document:PdfPaths;detailed?:boolean;state:State;ids?:string[];open:()=>Promise<string>;busy:boolean;save:(v:unknown)=>void}){
 const [image,setImage]=useState(''),[error,setError]=useState(''),[points,setPoints]=useState<XY[]>([]),[mode,setMode]=useState<'owner-scale'|'owner-points'>('owner-points'),[confirmed,setConfirmed]=useState(false),[scale,setScale]=useState(String((state.pdfEvidence?.agentCalibration?.method==='provisional'?null:state.pdfEvidence?.agentCalibration?.denominator)??calibrationAssessment(p,state.dossier,ids).candidate??p.calibrationProposal?.denominator??(state.dossier?planDefaults(state.dossier,p.page).denominator??'':''))),[metres,setMetres]=useState('');
 const restricted=!!p.footprintProposal?.scaleRestriction,[independentEvidence,setIndependentEvidence]=useState('');
 const proof=useMemo(()=>buildCalibrationEvidence(p,state,ids),[p,state,ids?.join('|')]),viewport=useRoofSvgViewport({x:0,y:0,width:p.width,height:p.height},`${p.sourceHash}:${p.page}:${p.width}:${p.height}`),openRef=useRef(open);openRef.current=open;
 useEffect(()=>{const controller=new AbortController();let url='';setImage('');setError('');void openRef.current().then(link=>renderNativePlanPreview(link,p,controller.signal)).then(blob=>{if(!controller.signal.aborted){url=URL.createObjectURL(blob);setImage(url);}},()=>{if(!controller.signal.aborted)setError('Original page preview unavailable. Retry opening the job.');});return()=>{controller.abort();if(url)URL.revokeObjectURL(url);};},[p.sourceHash,p.page,p.width,p.height]);
 return <section className="qc-owner-card"><h3>Check the scale on page {p.page}</h3><p>{calibrationAssessment(p,state.dossier,ids).reason}</p><p>{restricted?'Select two endpoints of a site measurement or a verified dimension on this roof. The printed scale is for comparison only.':'Choose two endpoints of a known dimension, or confirm the effective scale for this roof region.'} Saving recalculates measurements from the retained drawing.</p>
 {proof.validSource&&<div className="qc-owner-actions">{proof.spans.map(d=><QcButton key={d.id} onClick={()=>viewport.fit(calibrationProofBounds(p,d))}>Show {fmt(d.printedMetres*1000)} mm{d.used?' · used':''}</QcButton>)}{proof.scaleMarks.map(mark=><QcButton key={mark.id} onClick={()=>viewport.fit(calibrationMarkBounds(p,mark))}>Show printed 1:{fmt(mark.denominator)}</QcButton>)}</div>}
 {error&&<p role="alert">{error}</p>}
 <div className="qc-owner-actions"><QcButton onClick={()=>viewport.zoom(1.3)}>Zoom in</QcButton><QcButton onClick={()=>viewport.zoom(1/1.3)}>Zoom out</QcButton><QcButton onClick={viewport.reset}>Fit source page</QcButton></div>
 <svg ref={viewport.ref} {...viewport.handlers} className="qc-owner-plan" viewBox={viewport.viewBox} tabIndex={0} aria-label="Original roof plan. Select two endpoints, or use the Confirm scale button below." style={{height:440,width:'100%',touchAction:'none'}} onClick={e=>{if(!image||busy||mode!=='owner-points')return;const m=e.currentTarget.getScreenCTM();if(!m)return;const v=new DOMPoint(e.clientX,e.clientY).matrixTransform(m.inverse());if(v.x<0||v.x>p.width||v.y<0||v.y>p.height)return;setConfirmed(false);setPoints(old=>old.length===2?[[v.x,p.height-v.y]]:[...old,[v.x,p.height-v.y]]);}}>
  {image&&<image href={image} width={p.width} height={p.height}/>}
  {proof.scaleMarks.map(mark=><rect key={mark.id} x={mark.bounds[0]} y={p.height-mark.bounds[3]} width={mark.bounds[2]-mark.bounds[0]} height={mark.bounds[3]-mark.bounds[1]} fill="#ffedd5" fillOpacity={.15} stroke="#ea580c" strokeWidth={2} vectorEffect="non-scaling-stroke"><title>{mark.text} · native source text location</title></rect>)}
  {proof.spans.map(d=>{const a=calibrationSvgPoint(p,d.a),b=calibrationSvgPoint(p,d.b);return <g key={d.id}><line x1={a[0]} x2={b[0]} y1={a[1]} y2={b[1]} stroke={d.used?'#ea580c':'#64748b'} strokeDasharray={d.used?undefined:'4 3'} strokeWidth={2} vectorEffect="non-scaling-stroke"/>{[a,b].map((v,i)=><circle key={i} cx={v[0]} cy={v[1]} r={3*viewport.view.width/viewport.size.width} fill={d.used?'#ea580c':'#64748b'} stroke="white" strokeWidth={1} vectorEffect="non-scaling-stroke"/>)}</g>;})}
  {points.length===2&&<line x1={points[0][0]} y1={p.height-points[0][1]} x2={points[1][0]} y2={p.height-points[1][1]} stroke="#0284c7" strokeWidth={3} vectorEffect="non-scaling-stroke"/>}{points.map((v,i)=><circle key={i} cx={v[0]} cy={p.height-v[1]} r={4*viewport.view.width/viewport.size.width} fill="#0284c7" stroke="white" vectorEffect="non-scaling-stroke"/>)}</svg>
 <p>Click to select an endpoint; drag to pan; scroll or pinch to zoom. Orange marks show accepted calibration evidence. Your new points are blue.</p>
 {proof.spans.length>0&&<details open={detailed}><summary>Recorded source comparisons</summary>{proof.spans.map(d=><p key={d.id}>{fmt(d.printedMetres*1000)} mm {d.source==='owner'?'supplied':'printed'} · {d.measuredMetres===null?'scale not applied':`${fmt(d.measuredMetres*1000)} mm measured at the saved scale · ${Math.abs(d.differenceMm!)<.1?'<0.1':fmt(Math.abs(d.differenceMm!))} mm difference`}{d.used?' · used in saved calibration':' · comparison only'}</p>)}</details>}
 <div className="qc-owner-actions"><QcButton variant={mode==='owner-points'?'primary':'ghost'} disabled={busy} onClick={()=>{setMode('owner-points');setConfirmed(false);}}>Known dimension</QcButton>{!restricted&&<QcButton variant={mode==='owner-scale'?'primary':'ghost'} disabled={busy} onClick={()=>{setMode('owner-scale');setConfirmed(false);}}>Confirm / override scale</QcButton>}</div>
 {mode==='owner-points'?<><p>Select both dimension endpoints on the original drawing.</p><div className="qc-owner-actions"><label>Actual span (m)<input type="number" min=".001" step="any" className="qc-owner-input" value={metres} disabled={busy} onChange={e=>{setMetres(e.target.value);setConfirmed(false);}}/></label><QcButton disabled={busy} onClick={()=>{setPoints([]);setConfirmed(false);}}>Clear points</QcButton></div></>:<label>Effective scale 1 : N<input type="number" min="1" max="100000" step="any" className="qc-owner-input" value={scale} disabled={busy} onChange={e=>{setScale(e.target.value);setConfirmed(false);}}/></label>}
 {restricted&&<label>Independent dimension source<input maxLength={500} className="qc-owner-input" value={independentEvidence} disabled={busy} onChange={e=>{setIndependentEvidence(e.target.value);setConfirmed(false);}} placeholder="For example, on-site eave measurement"/></label>}
 <label className="qc-owner-check"><input type="checkbox" disabled={busy} checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> {restricted?'I verified this dimension independently of the printed scale.':'I checked this scale against the original drawing and relevant roof region.'}</label>
 <QcButton variant="primary" disabled={busy||!confirmed||restricted&&(!independentEvidence.trim()||mode!=='owner-points')||(mode==='owner-points'?(points.length!==2||!Number(metres)):!Number(scale))} onClick={()=>save({sourceHash:p.sourceHash,page:p.page,confirmed:true,method:mode,...(mode==='owner-points'?{points,metres:Number(metres),...(restricted?{independentEvidence:independentEvidence.trim()}:{})}:{denominator:Number(scale)})})}>Apply scale and recalculate</QcButton></section>;
}
export function EstimatingAgent(props:Props){
 const {state:s,revision,busy,live,budget,workerStatus}=props,a=currentAgent(s),p=s.pdfEvidence?.document,d=s.dossier;
 const [mode,setMode]=useState<'agent'|'native'>(live?'agent':'native'),[consent,setConsent]=useState(false),[page,setPage]=useState(''),[editCalibration,setEditCalibration]=useState(false),[showGeometry,setShowGeometry]=useState(false),[showGroups,setShowGroups]=useState(false),[reviewAcknowledgement,setReviewAcknowledgement]=useState<{fingerprint:string;revision:number}|null>(null);
 const current=!!a&&a.revision===revision,stage=current?a.stage:null,preferred=d?suggestedScanPage(d):null,available=budget?.cap===null?Infinity:budget?Math.max(0,budget.cap-budget.used):0,jobAllowance=budget?.cap===null?Infinity:Math.max(0,AGENT_MAX_CALLS-(a?.receipts.length??0)),ai=live&&available>0&&jobAllowance>0;
 const groups=useMemo(()=>p?candidateGroups(p):[],[p]);
 const selectedMode=mode==='agent'&&!ai?'native':mode,ids=a&&a.group!==null?groups[a.group]?.ids:undefined,cal=s.pdfEvidence?.agentCalibration;
 const calibrated=!!p&&calibrationReadyForHandoff(p,cal,ids),provisional=cal?.method==='provisional'||cal?.status==='provisional';
 const roof=useMemo(()=>{try{return stage==='review'||stage==='audit'||stage==='cost'?proposalRequirementsRoof(s):null;}catch{return null;}},[s,stage]);
 const prepared=current?a?.prepared:undefined,requested=requestedRequirements(s.scope),rows=prepared?.requirements??(roof?requirementReview(roof,s.roofScopeHistory).filter(r=>requested.has(r.id)):[]);
 const terminal=stage==='review'||stage==='calibration'||stage==='image'||stage==='held',needsGroup=current&&a?.group===null&&!p?.roofProposal&&groups.length>1;
 const connectivity=p?scaledProposalConnectivity(p,cal):null,options=a?.componentOptions??prepared?.componentOptions??[];
 const preview=props.reviewPreview?.jobRevision===revision?props.reviewPreview:undefined;
 const issues=[...new Set([...(a?.issues?.map(issue=>issue.message)??[]),...(provisional?['Confirm the working scale against a known dimension before draft handoff.']:[]),...(needsGroup?['Choose which roof region belongs in this estimate.']:[]),...(prepared?.held.map(h=>`${h.requirement}: ${h.reason}`)??[]),...(stage==='image'?['Native geometry is insufficient on the inspected pages. Choose another page or use image-assisted extraction.']:[]),...(stage==='held'&&a?[a.message]:[])])];
 const reviewChecked=!!preview&&reviewAcknowledgement?.fingerprint===preview.fingerprint&&reviewAcknowledgement.revision===revision;
 return <>
  <section className="qc-owner-card" aria-label="Estimate processing" aria-busy={busy}>
   <div className="qc-owner-line"><div><h2>Intelligence estimate</h2><p>{s.source?.name} · original retained</p></div><span>{workerStatus==='ready'?'Processor ready':workerStatus==='unavailable'?'Processor unavailable':workerStatus==='not-configured'?'Processor not configured':'Connection not checked'}</span><QcButton variant="ghost" disabled={busy} onClick={props.checkWorker}>Check connection</QcButton></div>
   <ol className="qc-owner-steps"><li data-done={!!s.source}>1 · Uploaded</li><li data-done={!!d}>2 · Inspected</li><li data-done={!!roof}>3 · Measured{provisional?' · scale to check':''}</li><li data-done={!!prepared}>4 · Estimate prepared</li><li data-done={!!props.reviewed}>5 · Review</li></ol>
   {!d?<><p>Inspect drawing pages, notes and usable geometry with native tools.</p><QcButton variant="primary" disabled={busy} onClick={props.inspect}>Inspect drawing</QcButton></>:<p>{d.pageCount} drawing pages · {p?`Page ${p.page} · ${p.contentKind??'unknown'} content`:preferred?`Page ${preferred} is the roof-plan candidate`:'Roof-plan page requires interpretation'}</p>}
   {d&&(!current||!a)&&<>
    {a&&!current&&<p className="qc-owner-warning">The job changed. Prepare an updated estimate from its saved evidence.</p>}
    <h3>Prepare this estimate</h3>
    <label className="qc-owner-scope-choice"><input type="radio" checked={selectedMode==='agent'} disabled={busy||!ai} onChange={()=>{setMode('agent');setConsent(false);}}/> Native extraction with AI reasoning {ai?'(recommended)':'(not connected or allowance exhausted)'}</label>
    <label className="qc-owner-scope-choice"><input type="radio" checked={selectedMode==='native'} disabled={busy} onChange={()=>setMode('native')}/> Native tools only</label>
    <p>Use original vectors where supported. Reasoning resolves evidence-backed choices about pages, roof regions and company components. Straightforward steps run without an AI request.</p>
    <p>{live?`${AGENT_MODEL} · ${AGENT_REASONING} reasoning${!ai?' · reasoning allowance used; native preparation remains available':''}`:'AI reasoning is not connected. Native preparation remains available.'}</p>
    {preferred===null&&<label>Roof-plan page (optional)<select className="qc-owner-input" value={page} disabled={busy} onChange={e=>setPage(e.target.value)}><option value="">Assess page evidence automatically</option>{d.pages.filter(x=>!x.drawingIndex&&x.status!=='unreadable').map(x=><option key={x.page} value={x.page}>Page {x.page}{x.roles.length?` · ${x.roles.join(', ')}`:''}</option>)}</select></label>}
    {selectedMode==='agent'&&<label className="qc-owner-check"><input type="checkbox" checked={consent} disabled={busy} onChange={e=>setConsent(e.target.checked)}/> {budget?.cap===null?'Allow reasoning requests for this test job using drawing evidence and approved business instructions.':`Allow up to ${Math.min(jobAllowance,available)} reasoning requests for this job using drawing evidence and approved business instructions. ${available} workspace requests remain.`}</label>}
    <QcButton variant="primary" disabled={busy||d.truncated||selectedMode==='agent'&&!consent} onClick={()=>props.start(selectedMode,page?Number(page):undefined)}>Prepare estimate</QcButton>
    {d.truncated&&<p className="qc-owner-warning">The drawing inventory exceeds supported limits. Review the retained source in advanced tools.</p>}
   </>}
   {current&&a&&<>
    <p role="status" aria-live="polite"><strong>{a.running?'Assessing an AI decision…':busy?a.message:stage==='review'?(issues.length?'Estimate prepared with items to resolve':'Estimate prepared for your review'):a.message}</strong></p>
    {a.running?<QcButton disabled={busy} onClick={props.recover}>Recover interrupted decision after 3 minutes</QcButton>:!terminal?<QcButton variant="primary" disabled={busy} onClick={props.resume}>Resume saved processing</QcButton>:null}
    {a.receipts.length>0&&<details><summary>Reasoning record · {a.receipts.length} request(s)</summary>{a.receipts.map((r,i)=><p key={i}>{r.tool??'Decision unavailable'} · {r.status}{r.reason?` — ${r.reason}`:''}{r.usage?` (${r.usage.input} input / ${r.usage.output} output tokens)`:''}</p>)}</details>}
    {!a.running&&a.mode==='agent'&&!terminal&&<QcButton variant="ghost" disabled={busy} onClick={()=>props.start('native')}>Continue with native tools</QcButton>}
   </>}
   {cal&&<p className={provisional?'qc-owner-warning':undefined}>{provisional?`Working scale 1:${fmt(cal.denominator)} — confirm at review. The system will keep preparing the job.`:`Scale 1:${fmt(cal.denominator)} · ${cal.status==='verified'||['corroborated','derived'].includes(cal.method)?'checked against independent source dimensions':'confirmed by you'}`}</p>}
   <div className="qc-owner-actions">
    {p&&current&&!a?.running&&terminal&&<QcButton variant="ghost" disabled={busy} onClick={()=>setEditCalibration(v=>!v)}>{editCalibration?'Close scale editor':provisional?'Confirm or correct scale':'Review or change scale'}</QcButton>}
    <QcButton variant="ghost" disabled={busy||!!a?.running} onClick={props.advanced}>Advanced tools / image extraction</QcButton>
   </div>
  </section>
  {current&&terminal&&issues.length>0&&<section className="qc-owner-card" aria-label="Items to resolve"><h2>{issues.length} item{issues.length===1?'':'s'} to resolve</h2><p>Everything prepared so far is saved. Address the items below, then review the updated estimate.</p><ul>{issues.map(issue=><li key={issue}>{issue}</li>)}</ul></section>}
  {p&&current&&terminal&&<CalibrationEvidence document={p} state={s} ids={ids} openSource={props.open} busy={busy} active={stage==='calibration'&&!editCalibration} onCorrect={()=>setEditCalibration(true)}/>}
  {p&&current&&editCalibration&&<CalibrationEditor key={`${p.sourceHash}:${p.page}:${cal?.version??0}:${ids?.join(',')??''}`} document={p} state={s} ids={ids} open={props.open} busy={busy} save={v=>{setEditCalibration(false);props.calibrate(v);}}/>}
  {p&&current&&terminal&&(needsGroup||showGroups)&&props.chooseGroup&&<GroupChooser key={`${p.sourceHash}:${p.page}:group`} document={p} busy={busy} open={props.open} selected={a?.group??null} choose={g=>{setShowGroups(false);props.chooseGroup?.(g);}}/>}
  {current&&terminal&&options.length>0&&props.chooseComponent&&<section className="qc-owner-card"><h3>Choose remaining company components</h3><p>These options are from your current library. Selecting one recalculates the estimate using its native pricing settings.</p>{options.map(option=><ComponentChoice key={`${option.requirement}:${option.items.map(i=>i.revision).join(',')}`} option={option} busy={busy} choose={props.chooseComponent!}/>)}</section>}
  {roof&&stage==='review'&&<section className="qc-owner-card"><h2>Measurements and estimate</h2>
   {prepared?.estimate?<p><strong>{prepared.estimate.currency} {fmt(prepared.estimate.costs.direct)}</strong> · direct costs for prepared items, before margin and tax{provisional?' · provisional scale':''}</p>:<p>Measurements are prepared. Company pricing is not yet available for these items.</p>}
   <div className="qc-owner-table"><table><thead><tr><th>Requirement</th><th>Quantity{provisional?' · provisional':''}</th><th>Company component / action</th></tr></thead><tbody>{rows.map(r=>{const q=r.observedQuantity??r.quantity,line=prepared?.estimate?.lines.find(x=>x.requirement===r.id);return <tr key={r.id}><td>{r.label}</td><td>{q?.value==null?'Not established':`${fmt(q.value)} ${q.unit}`}{r.applicability==='excluded'?' · excluded from scope':q&&!r.quantity?(q.basis==='projected-length'?' · projected only':' · partial physical'):''}</td><td>{line?`${line.name} · ${prepared!.estimate!.currency} ${fmt(line.materialCost+line.labourCost)}`:prepared?.held.find(x=>x.requirement===r.id)?.reason??r.reason}</td></tr>;})}</tbody></table></div>
   <div className="qc-owner-actions"><QcButton disabled={busy} onClick={props.reprice}>Refresh estimate</QcButton><QcButton disabled={busy} onClick={()=>setShowGeometry(v=>!v)}>{showGeometry?'Hide drawing review':'Inspect or edit measured roof'}</QcButton>{groups.length>1&&props.chooseGroup&&<QcButton disabled={busy} onClick={()=>setShowGroups(v=>!v)}>Change roof region</QcButton>}</div>
   {prepared?.quotePreference&&<p>Your saved quote section order{prepared.quotePreference.templateId?' and template preference':''} will accompany the native draft review.</p>}
   <details><summary>Measurement evidence and remaining limitations</summary>{roof.findings.map((finding,i)=><p key={i}>{finding}</p>)}</details>
   {connectivity&&<details><summary>Recorded drawing connections · {connectivity.joins.length}</summary><p>Connections stay attached to their source points. A scale change updates each connection length and its drawing-relative band together.</p><p>Current bands: {fmt(connectivity.toleranceMetres*1000)} mm for ordinary connections; {fmt(connectivity.axisToleranceMetres*1000)} mm for supported extensions. These describe drawing interpretation.</p><div className="qc-owner-table"><table><thead><tr><th>Connection</th><th>Recorded extension at current scale</th><th>Current band</th></tr></thead><tbody>{connectivity.joins.map((j,i)=><tr key={`${j.run}:${j.end}`}><td>{i+1}</td><td>{fmt(j.movementMetres*1000)} mm</td><td>{fmt(j.bandMetres*1000)} mm</td></tr>)}</tbody></table></div></details>}
  </section>}
  {current&&stage==='review'&&showGeometry&&p&&(p.roofProposal&&cal?<RoofSkeletonReview key={`${p.sourceHash}:${p.page}:${revision}`} document={p} dossier={d} correction={s.pdfEvidence?.proposalCorrection} calibrationOverride={cal} open={props.open} busy={busy} save={props.correct}/>:a?.group!==null?<GroupChooser document={p} selected={a?.group??null} busy={busy} open={props.open}/>:null)}
  {current&&terminal&&!roof&&d&&!needsGroup&&<section className="qc-owner-card"><h3>Continue from another drawing page</h3><label>Roof-plan page<select className="qc-owner-input" value={page} onChange={e=>setPage(e.target.value)} disabled={busy}><option value="">Choose page</option>{d.pages.filter(x=>!x.drawingIndex&&x.status!=='unreadable').map(x=><option key={x.page} value={x.page}>Page {x.page}</option>)}</select></label><QcButton disabled={busy||!page} onClick={()=>props.start(selectedMode,Number(page))}>Read selected page</QcButton></section>}
  {current&&stage==='review'&&roof&&props.reviewEstimate&&<section className="qc-owner-card"><h2>Final review</h2>
   {props.reviewed?<><p>Your review is saved against the current drawing, scale, scope and component prices.</p>{props.handoff&&<QcButton variant="primary" disabled={busy||!props.handoffEnabled} onClick={props.handoff}>Continue to native draft</QcButton>}{!props.handoffEnabled&&<p>Native draft transfer is not enabled for this workspace yet. Your reviewed estimate is saved.</p>}</>:<>
    <p>Check the drawing, roof scope, quantities and selected products together. Changes to scale, geometry or products require a refreshed review.</p>
    <QcButton variant="primary" disabled={busy||!calibrated||!prepared?.estimate} onClick={props.reviewEstimate}>Prepare final review</QcButton>
    {!calibrated&&<p>Confirm the scale above before preparing the final review.</p>}
    {preview&&<><p><strong>{preview.currency} {fmt(preview.costs.direct)}</strong> · current reviewed-item direct cost, before margin and tax</p><ul>{preview.lines.map((line,i)=><li key={`${line.requirement}:${i}`}>{line.name} · {line.physical.value===null?'Not established':fmt(line.physical.value)} {line.physical.unit} · {preview.currency} {fmt(line.materialCost+line.labourCost)}</li>)}</ul>{preview.unresolved.length>0&&<div className="qc-owner-warning"><strong>Unresolved scope</strong><ul>{preview.unresolved.map(item=><li key={item.id}>{item.label}: {item.reason}</li>)}</ul></div>}
     <label className="qc-owner-check"><input type="checkbox" checked={reviewChecked} disabled={busy} onChange={e=>setReviewAcknowledgement(e.target.checked&&preview?{fingerprint:preview.fingerprint,revision}:null)}/> I reviewed the source drawing, calibration, included roof scope, measurements and component choices shown here.</label>
     <QcButton variant="primary" disabled={busy||!reviewChecked||!calibrated||!props.confirmReview} onClick={()=>props.confirmReview?.(preview.fingerprint)}>Save this review</QcButton>
    </>}
   </>}
  </section>}
 </>;
}
