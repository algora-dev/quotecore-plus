'use client';
import {useState} from 'react';
import type {AssociationResult,AssociationRow} from '../../lib/takeoff/dimensionSourceAssociation';
import type {ReviewDocument} from '../../lib/takeoff/measurementReviewDisplay';
import {reviewReason} from '../../lib/takeoff/measurementReviewDisplay';
import {describeMeasurementInvestigation} from '../../lib/takeoff/measurementInvestigation';
const actions:Record<string,string>={
 dimension_label_inventory_mismatch:'Compare the reviewed label inventory against the original drawing; recover missing text or inspect unexpected text.',
 unreadable_or_missing_dimension:'Inspect the raw dimension text and units; recover fragments from the original PDF or an independently verified crop.',
 missing_endpoint_marks:'Inspect the full dimension span and both endpoint marks on the original drawing.',
 ambiguous_endpoint_marks:'Inspect overlapping or duplicate marks; do not choose a witness automatically.',
 ambiguous_span:'Inspect competing source spans and their endpoint marks.',
 ambiguous_or_unregistered_station:'Verify which physical station each endpoint refers to; do not snap to a nearest station.',
 axis_conflict_in_chain:'Review all dimensions on this physical axis across the current plan and section; no single observation has been identified as wrong.',
 physical_constraint_conflict_or_incomplete:'Inspect the physical constraint findings and all related dimensions. Do not average conflicting values.',
 unit_note_conflict_or_missing:'Verify the applicable written unit note and any explicit unit exceptions.',
 source_registration_mismatch:'Reload and verify the correct document, revision, viewport and registered view.',
 pdf_capture_binding_mismatch:'Reload the exact original PDF and matching raster revision.',
};
const rowKey=(r:AssociationRow)=>JSON.stringify([r.sourceId,r.zoneId,r.labelId]);
export function associationMatchesReview(result:AssociationResult,review:ReviewDocument,expectedRevision:string){
 const src=result.sources.find(s=>s.sourceId===result.planId),f=review.frame;
 return result.revision===expectedRevision&&!!src&&src.rasterSha256===f.rasterSha256&&src.viewId===f.viewId&&src.pageId===f.scene.pageId&&src.imageRevision===f.scene.imageRevision&&src.sourceWidth===f.scene.sourceWidth&&src.sourceHeight===f.scene.sourceHeight;
}
/** Original plan pixels only. Cross-view source rows are shown as text until
 * an independently authorized and raster-verified secondary view is loaded. */
export function DimensionSourceReview({result,review,expectedRevision,sourceUrl}:{result:AssociationResult;review:ReviewDocument;expectedRevision:string;sourceUrl:string|null}){
 const [selected,setSelected]=useState<string|null>(null);
 if(!associationMatchesReview(result,review,expectedRevision))return <section role="status"><p>Dimension association source or revision could not be matched. Reload the exact original review source. No measurement or overlay is displayed.</p>{result.revision===expectedRevision&&result.state==='held'&&<ul>{result.findings.map((f,i)=><li key={i}>{reviewReason(f.code)}</li>)}</ul>}</section>;
 const investigation=describeMeasurementInvestigation(result);
 const {sourceWidth:w,sourceHeight:h}=review.frame.scene;
 const planRows=result.rows.filter(r=>r.sourceId===result.planId),active=planRows.find(r=>rowKey(r)===selected);
 const points=active?[active.center,...(active.endpoints??[])]:[];
 const pad=Math.max(w,h)*.035;
 const bounds=points.length?{x:Math.max(0,Math.min(...points.map(p=>p.x))-pad),y:Math.max(0,Math.min(...points.map(p=>p.y))-pad),right:Math.min(w,Math.max(...points.map(p=>p.x))+pad),bottom:Math.min(h,Math.max(...points.map(p=>p.y))+pad)}:null;
 const view=bounds?`${bounds.x} ${bounds.y} ${bounds.right-bounds.x} ${bounds.bottom-bounds.y}`:`0 0 ${w} ${h}`;
 return <section className="space-y-3 rounded-lg border p-3" aria-label="Written dimension source association">
  <h3 className="font-semibold">Written dimension association — {result.state==='held'?'Investigation required':'Reconstruction candidate'}</h3>
  <p>Original PDF labels, endpoint marks and independently registered physical stations. No quantity approval or calibration change. Roof scope and topology still require independent review.</p>
  <button type="button" className="rounded border px-3 py-1" onClick={()=>setSelected(null)}>Fit original drawing</button>
  {sourceUrl?<svg viewBox={view} className="block w-full" style={{maxHeight:420}} role="img" aria-label="Original plan with dimension source evidence"><image href={sourceUrl} width={w} height={h}/>{(active?[active]:planRows).map(r=>{const color=r.status==='associated'?'#0e7490':'#b91c1c';return <g key={rowKey(r)}>{r.endpoints&&<line x1={r.endpoints[0].x} y1={r.endpoints[0].y} x2={r.endpoints[1].x} y2={r.endpoints[1].y} stroke={color} strokeWidth={3} vectorEffect="non-scaling-stroke"/>}<circle cx={r.center.x} cy={r.center.y} r={Math.max(w,h)*.007} fill="none" stroke={color} strokeWidth={2} vectorEffect="non-scaling-stroke"/></g>;})}</svg>:<p>Original raster not verified; overlay withheld.</p>}
  <div className="overflow-x-auto"><table className="w-full text-left"><caption className="text-left font-semibold">Source dimensions — select a plan row to inspect its label and endpoints</caption><thead><tr><th>Source</th><th>Written text</th><th>Stations</th><th>Evidence / status</th></tr></thead><tbody>{result.rows.map(r=><tr key={rowKey(r)} className="border-t align-top"><td>{r.sourceId} / {r.zoneId}</td><td>{r.sourceId===result.planId?<button type="button" className="underline" onClick={()=>setSelected(rowKey(r))}>{r.raw}</button>:r.raw}</td><td>{r.dimension?`${r.dimension.axis}: ${r.dimension.from} → ${r.dimension.to}`:'Unresolved'}{r.dimension?.unitEvidence&&<p className="text-xs">{r.dimension.unitEvidence.raw}</p>}</td><td>{r.status}{r.reason&&<p>{actions[r.reason]??reviewReason(r.reason)}</p>}<details><summary>Evidence IDs</summary><p>{r.labelId}; spans: {r.segmentIds?.join(', ')??'—'}; marks: {(r.assemblyWitnessIds??r.witnessIds)?.join(', ')??'—'}</p></details></td></tr>)}</tbody></table></div>
  <div className="overflow-x-auto"><table className="w-full text-left"><caption className="text-left font-semibold">Physical quantity status — no quantity approval</caption><thead><tr><th>Quantity</th><th>Value</th><th>Evidence status</th></tr></thead><tbody>{investigation.quantities.map(q=><tr key={q.key}><td>{q.key.replaceAll('_',' ')}</td><td>{q.value===null?'—':`${q.value.toPrecision(6)} ${q.unit}`}</td><td>{q.state}: {q.reason}</td></tr>)}</tbody></table></div>
  {investigation.dispositions.length>0&&<details><summary>Reviewed non-dimension labels</summary><ul>{investigation.dispositions.map(d=><li key={`${d.sourceId}:${d.id}`}>{d.sourceId}: {d.raw} — {d.reason} ({d.reviewRef})</li>)}</ul></details>}
  {investigation.actions.length>0&&<details open><summary>Targeted investigation tasks (not yet executed by AI)</summary><ul>{investigation.actions.map((a,i)=><li key={i}>{a.sourceId??'Drawing package'} {a.labelId??''}: {a.question}</li>)}</ul></details>}
  <p>Other source views are listed by source and zone. Their original raster must be independently verified before a graphical overlay is shown.</p>
  {result.findings.length>0&&<ul className="list-disc pl-5">{result.findings.map((f,i)=><li key={i}>{[f.sourceId,f.zoneId,f.labelId].filter(Boolean).join(' / ')} {actions[f.code]??reviewReason(f.code)}</li>)}</ul>}
  {result.geometry?.findings.filter(f=>f.code.includes('conflict')).map((f,i)=><p key={i}>{reviewReason(f.code)}: {f.ids.join(', ')} {f.residual===undefined?'':`— residual ${f.residual.toPrecision(5)}`}. The residual does not establish which dimension is wrong.</p>)}
 </section>;
}
