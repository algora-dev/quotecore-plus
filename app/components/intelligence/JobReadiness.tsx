'use client';
import {useState} from 'react';
import {QcButton} from '../ui/v2/QcButton';
import type {JobReadiness as Readiness} from '@/app/lib/intelligence/owner-pilot/job-readiness';
import type {ReviewTask,ReviewTaskActionRequest,ReviewTaskPacket} from '@/app/lib/intelligence/owner-pilot/review-tasks';

type Props={readiness:Readiness;packet:ReviewTaskPacket|null;expanded:boolean;busy:boolean;onOverview:()=>void;onReview:(request:ReviewTaskActionRequest)=>void;openWorkspace?:()=>void};
/** Current findings offer one native remedy and a quick owner choice. Ignoring
 * an omission records its exclusion; hiding advice never approves a quantity. */
export function JobReadiness({readiness:r,packet,expanded,busy,onOverview,onReview,openWorkspace}:Props){
 const [showAll,setShowAll]=useState(false);
 const findings=[...r.required,...r.suggested],visible=showAll?findings:findings.slice(0,5);
 const count=findings.length;
 const act=(task:ReviewTask,actionId:string)=>{if(packet&&!busy)onReview({packetFingerprint:packet.fingerprint,taskId:task.id,actionId});};
 const row=(task:ReviewTask)=>{
  const ignore=task.actions.find(a=>a.kind==='ignore_scope'||a.kind==='ignore_check');
  return <li key={task.id} className="qc-owner-line"><div><h4>{task.title} <small>{task.status==='held'&&task.priority==='blocker'?'· Information needed':'· Suggested check'}</small></h4><p>{task.found}</p><details><summary>Why and how to check</summary><p>{task.reason}</p><ol className="list-decimal pl-5">{task.how.map((step,i)=><li key={i}>{step}</li>)}</ol>{task.evidence.length>0&&<ul>{task.evidence.map((e,i)=><li key={i}>{e.label}</li>)}</ul>}</details></div><div className="qc-owner-finding-actions">{task.actions[0]&&packet&&<QcButton size="sm" disabled={busy} onClick={()=>act(task,task.actions[0].id)}>{task.actions[0].label}</QcButton>}{ignore&&packet&&<QcButton size="sm" variant="ghost" disabled={busy} aria-label={`${ignore.label}: ${task.title}`} onClick={()=>act(task,ignore.id)}>{ignore.label}</QcButton>}</div></li>;
 };
 return <section className="qc-owner-card qc-owner-readiness" aria-label="Job status and next action" data-readiness={r.status}>
  <div className="qc-owner-head"><div><h2>{r.title}</h2><p>{r.description}</p></div>{openWorkspace&&<QcButton disabled={busy} onClick={openWorkspace}>Open job workspace</QcButton>}</div>
  {r.current&&<p aria-live="polite">{r.required.length} need information · {r.suggested.length} suggested {r.suggested.length===1?'check':'checks'}{r.recorded.length?` · ${r.recorded.length} recorded`:''}</p>}
  {expanded?<>
   {r.missingPreparation.length>0&&<ul>{r.missingPreparation.map(text=><li key={text}>{text}</li>)}</ul>}
   {visible.length>0&&<ul aria-label="Outstanding job findings" className="qc-owner-form">{visible.map(row)}</ul>}
   {findings.some(t=>t.actions.some(a=>a.kind==='ignore_scope'))&&<p className="qc-owner-muted">Ignore for this quote leaves that item out and unpriced. You can restore it below whenever needed.</p>}
   {findings.length>5&&<QcButton size="sm" onClick={()=>setShowAll(!showAll)}>{showAll?'Show short list':`Show all ${findings.length} findings`}</QcButton>}
   {r.recorded.length>0&&<details className="qc-owner-recorded-checks"><summary>{r.recorded.length} recorded checks and ignored items</summary><ul>{r.recorded.map(task=>{const restore=task.actions.find(a=>a.kind==='restore_check'||a.kind==='restore_scope');return <li key={task.id} className="qc-owner-line"><div><strong>{task.title}</strong><p>{task.resolutionSummary??task.found}</p></div>{restore&&<QcButton size="sm" disabled={busy} aria-label={`Restore to review: ${task.title}`} onClick={()=>act(task,restore.id)}>Restore to review</QcButton>}</li>;})}</ul></details>}
  </>:count>0?<QcButton size="sm" onClick={onOverview}>View {count} {count===1?'finding':'findings'}</QcButton>:null}
  {!!openWorkspace&&!r.canPrepareEstimate&&<p>Continue in the native workspace whenever you want. The source link and unresolved findings stay with the job; unverified quantities are not imported as approved measurements.</p>}
 </section>;
}
