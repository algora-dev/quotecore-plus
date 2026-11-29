'use client';
import {useState} from 'react';
import type {recoverMeasurement} from '../../lib/takeoff/measurementRecovery';
import type {ReviewDocument} from '../../lib/takeoff/measurementReviewDisplay';
import {associationMatchesReview} from './DimensionSourceReview';
import {describeMeasurementInvestigation} from '../../lib/takeoff/measurementInvestigation';
/** Read-only pilot. No trust decisions, approval, raster load or review mutation. */
export function MeasurementRecoveryReview({result,review,expectedRevision,sourceUrl}:{result:ReturnType<typeof recoverMeasurement>;review:ReviewDocument;expectedRevision:string;sourceUrl:string|null}){
 const [selected,setSelected]=useState<string|null>(null);
 if(!associationMatchesReview(result.original,review,expectedRevision))return <p role="status">Original source or revision mismatch. Recovery geometry withheld.</p>;
 const {sourceWidth:w,sourceHeight:h}=review.frame.scene;
 const options=result.options.filter(o=>o.sourceId===result.original.planId&&o.revision===expectedRevision&&o.rasterSha256===review.frame.rasterSha256);
 const active=options.find(o=>o.id===selected);
 const selectedOptions=active?[active]:options;const points=active?.fragments.map(f=>f.center)??[];const pad=Math.max(w,h)*.04;
 const x=points.length?Math.max(0,Math.min(...points.map(p=>p.x))-pad):0,y=points.length?Math.max(0,Math.min(...points.map(p=>p.y))-pad):0;
 const right=points.length?Math.min(w,Math.max(...points.map(p=>p.x))+pad):w,bottom=points.length?Math.min(h,Math.max(...points.map(p=>p.y))+pad):h;
 const quantities=describeMeasurementInvestigation(result.replay??result.original).quantities;
 return <section className="space-y-3 rounded border p-3" aria-label="Dimension recovery review">
  <h3 className="font-semibold">Recovery review — {result.state==='held'?'Investigation required':'Conditional candidate'}</h3>
  <p>Original extraction is preserved. Joined labels are alternative interpretations, not verified measurements. No approval or calibration write.</p>
  {sourceUrl?<svg viewBox={`${x} ${y} ${right-x} ${bottom-y}`} className="block w-full" style={{maxHeight:420}} role="img" aria-label="Original plan with possible fragment locations"><image href={sourceUrl} width={w} height={h}/>{selectedOptions.flatMap(o=>o.fragments.map(f=><circle key={`${o.id}:${f.id}`} cx={f.center.x} cy={f.center.y} r={Math.max(w,h)*.006} stroke="#b45309" fill="none" strokeWidth={2} vectorEffect="non-scaling-stroke"/>))}</svg>:<p>Original raster unavailable; overlay withheld.</p>}
  <button type="button" className="underline" onClick={()=>setSelected(null)}>Fit drawing</button>
  <ul>{result.options.map(o=><li key={o.id} className="border-t py-2">{options.includes(o)?<button className="underline" type="button" onClick={()=>setSelected(o.id)}>{o.sourceId}: {o.fragments.map(f=>f.text).join(' | ')} → {o.joined}</button>:<span>{o.sourceId}: {o.fragments.map(f=>f.text).join(' | ')} → {o.joined} (secondary raster not shown)</span>}<details><summary>Original IDs and marks</summary><p>{o.fragments.map(f=>f.id).join(', ')}; spans {o.span.segmentIds?.join(', ')}; marks {o.span.assemblyWitnessIds?.join(', ')}</p><p>{result.reviewHistory.find(r=>r.optionId===o.id)?.reviewRef??'Awaiting reviewed evidence'}</p></details></li>)}</ul>
  <p>Original association: {result.original.state}; replay: {result.replay?.state??'not performed'}.</p>
  <ul>{result.findings.map((f,i)=><li key={i}>{f}</li>)}</ul>
  <div className="overflow-x-auto"><table className="w-full text-left"><caption>Physical quantities after recovery (not approved)</caption><thead><tr><th>Quantity</th><th>Value</th><th>Status</th></tr></thead><tbody>{quantities.map(q=><tr key={q.key}><td>{q.key.replaceAll('_',' ')}</td><td>{result.state==='held'||q.value===null?'—':`${q.value.toPrecision(6)} ${q.unit}`}</td><td>{result.state==='held'?'held':q.state}</td></tr>)}</tbody></table></div>
 </section>;
}
