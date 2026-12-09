'use client';
import {useEffect,useId,useState} from 'react';
import {QcButton} from '../ui/v2/QcButton';
import type {ReviewTask,ReviewTaskActionRequest,ReviewTaskPacket} from '@/app/lib/intelligence/owner-pilot/review-tasks';

type Props={packet:ReviewTaskPacket|null;busy:boolean;onAction:(request:ReviewTaskActionRequest)=>unknown};
const statusLabel=(task:ReviewTask)=>task.status==='held'?'Needs information':task.status==='resolved'?'Recorded':'Review';

/** The server supplies facts, allowed remedies and current bindings. This view
 * only directs the owner into those native actions; a checked reminder is not
 * a technical override or approval of the commercial estimate. */
export function GuidedReview({packet,busy,onAction}:Props){
 const heading=useId(),noteId=useId();
 const [selectedId,setSelectedId]=useState<string|null>(null),[notApplicable,setNotApplicable]=useState(false),[note,setNote]=useState('');
 const pending=packet?.tasks.filter(t=>t.status!=='resolved')??[],resolved=packet?.tasks.filter(t=>t.status==='resolved')??[];
 const active=pending.find(t=>t.id===selectedId)??pending[0]??null;
 const index=active?pending.findIndex(t=>t.id===active.id):-1;
 useEffect(()=>{setNotApplicable(false);setNote('');},[packet?.fingerprint,active?.id]);
 const select=(id:string)=>{setSelectedId(id);setNotApplicable(false);setNote('');};
 function act(actionId:string){
  if(!packet||!active||busy)return;
  const selected=active.actions.find(a=>a.id===actionId);if(!selected)return;
  if(selected.kind==='not_applicable'&&!notApplicable){setNotApplicable(true);return;}
  if(selected.kind==='not_applicable'&&!note.trim())return;
  onAction({packetFingerprint:packet.fingerprint,taskId:active.id,actionId,...(selected.kind==='not_applicable'?{note:note.trim()}:{})});
 }
 return <section className="qc-owner-card qc-owner-guided-review" aria-labelledby={heading} aria-busy={busy||undefined}>
  <div className="qc-owner-head"><div><h2 id={heading}>Review this job</h2><p>Open a finding to see the evidence and available corrections. You can inspect these in any order or continue in the job workspace.</p></div>{packet&&<p aria-live="polite">{packet.counts.held} need information · {packet.counts.needsReview} to review · {packet.counts.resolved} recorded</p>}</div>
  {!packet?<p>The review will appear after the current job has been inspected.</p>:!packet.tasks.length?<p>No review findings have been prepared yet. Prepare the current drawing to see its measurements and next actions.</p>:<>
   {pending.length>0&&<nav aria-label="Job review decisions" className="qc-owner-finding-actions flex flex-wrap gap-2">{pending.map((task,i)=><QcButton key={task.id} size="sm" disabled={busy} variant={active?.id===task.id?'secondary':'ghost'} aria-current={active?.id===task.id?'step':undefined} onClick={()=>select(task.id)}>{i+1}. {task.title}</QcButton>)}</nav>}
   {active?<article className="qc-owner-review-task qc-owner-form min-w-0 rounded-xl border border-slate-200 p-4" aria-labelledby={`${heading}-task`}>
    <div className="qc-owner-head"><div><p className="text-sm text-slate-500">Decision {index+1} of {pending.length} · {statusLabel(active)}</p><h3 id={`${heading}-task`}>{active.title}</h3></div></div>
    <div><h4 className="font-semibold">What we found</h4><p className="whitespace-pre-wrap break-words">{active.found}</p></div>
    <div><h4 className="font-semibold">Why it matters</h4><p className="whitespace-pre-wrap break-words">{active.reason}</p></div>
    <div><h4 className="font-semibold">What to do</h4><ol className="list-decimal space-y-1 pl-5">{active.how.map((step,i)=><li key={i}>{step}</li>)}</ol></div>
    {active.guidance&&<aside className="rounded-xl border border-orange-200 bg-orange-50/40 p-3"><h4 className="font-semibold">AI guidance</h4><p className="whitespace-pre-wrap break-words">{active.guidance.explanation}</p></aside>}
    {active.evidence.length>0&&<details><summary>Source and instruction references</summary><ul className="break-words">{active.evidence.map((entry,i)=><li key={`${entry.reference}:${i}`}>{entry.label} · {entry.kind==='business-rule'?'Approved business instruction':'Native finding'}</li>)}</ul></details>}
    {active.actions.some(a=>a.kind==='ignore_scope')&&<p className="qc-owner-muted">Ignore for this quote leaves this item out and unpriced. You can restore it from the recorded items.</p>}
    {notApplicable?<div className="qc-owner-form"><label htmlFor={noteId}>Why does this instruction not apply to this job?</label><textarea id={noteId} className="qc-owner-input" rows={3} maxLength={1000} disabled={busy} value={note} onChange={e=>setNote(e.target.value)} placeholder="For example: the existing roof remains, so disposal is outside this job."/><p>This records the business check only. Use job scope review to add or remove quote items.</p><div className="qc-owner-actions"><QcButton variant="primary" disabled={busy||!note.trim()} onClick={()=>act('not_applicable')}>Record not applicable</QcButton><QcButton disabled={busy} onClick={()=>{setNotApplicable(false);setNote('');}}>Keep reviewing</QcButton></div></div>:<div className="qc-owner-actions flex-wrap">{active.actions.map((item,i)=><QcButton key={item.id} disabled={busy} variant={i===0?'primary':'ghost'} onClick={()=>act(item.id)}>{item.label}</QcButton>)}</div>}
    <div className="qc-owner-actions"><QcButton disabled={busy||index===0} onClick={()=>select(pending[index-1].id)}>Previous decision</QcButton><QcButton disabled={busy||index>=pending.length-1} onClick={()=>select(pending[index+1].id)}>Next decision</QcButton></div>
   </article>:<p>The recorded checks are below. Continue to the native estimate review to inspect the current quantities, products and costs.</p>}
   {resolved.length>0&&<details><summary>{resolved.length} recorded {resolved.length===1?'item':'items'}</summary><div className="qc-owner-form">{resolved.map(task=>{const restore=task.actions.find(a=>a.kind==='restore_check'||a.kind==='restore_scope');return <article className="qc-owner-line" key={task.id}><div><h3>{task.title}</h3><p>{task.resolutionSummary??task.found}</p></div>{restore&&<QcButton size="sm" disabled={busy} aria-label={`Restore to review: ${task.title}`} onClick={()=>onAction({packetFingerprint:packet.fingerprint,taskId:task.id,actionId:restore.id})}>Restore to review</QcButton>}</article>;})}</div></details>}
  </>}
 </section>;
}
