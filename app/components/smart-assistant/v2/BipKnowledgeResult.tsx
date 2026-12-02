'use client';
import {QcButton} from '@/app/components/ui/v2/QcButton';
import type {BipKnowledgeView} from '@/app/lib/intelligence/owner-pilot/bip-knowledge';
import s from './assistant.module.css';
export function BipKnowledgeResult({view,close,workspaceSlug}:{view:BipKnowledgeView;close:()=>void;workspaceSlug:string}){
 return <section className={s.bipInterview} aria-label="Private BIP lookup result">
  <h2>Private business knowledge</h2><p>Read-only snapshot at {view.asOf}. Not saved in chat history or sent to a model. Refresh with another private lookup; this result closes after one minute.</p>
  <p>Profile revision {view.profileRevision??'not created'} · {view.facts.length} of {view.matched} matches ({view.available} available records). Matching is keyword-based, not a complete assessment or inferred rate.</p>
  {view.defaultsConflict&&<p role="alert">Conflicting native company defaults: no active default is presented. Resolve in Company estimating defaults.</p>}
  {view.historicalConflictJobs>0&&<p>{view.historicalConflictJobs} historical jobs have conflicting area observations. {view.historicalComparableJobs} have a single comparable observation; none is a current rule.</p>}
  {!view.facts.length&&<p>No matching authorized current records in this bounded lookup. This does not mean the business has no such information. Try another topic or complete your BIP.</p>}
  {view.facts.map(f=><div className={s.bipPanel} key={`${f.ref.kind}:${f.ref.id}`}><strong>{f.title}</strong><p>{f.value}</p><p>{f.category==='native-default'?'Approved native company setting':f.category==='confirmed-practice'?'Confirmed private practice — not executable':'Historical observation — not approved'} · {f.at}</p><details><summary>Exact source</summary><p>Actor {f.actor} · source {f.ref.id} · SHA-256 {f.ref.revision}</p>{f.source.kind==='interview'?<p>Profile {f.source.profileId} · answer revision {f.source.answerRevision}</p>:f.source.kind==='native-rule'?<p>Rule {f.source.ruleId} · rule set revision {f.source.rulesRevision}</p>:<p>Profile {f.source.profileId} · job {f.source.jobId} · document {f.source.documentId} · observation {f.source.observationId} · {f.source.location} · original SHA-256 {f.source.sourceHash}</p>}</details></div>)}
  <div className={s.bipActions}><QcButton onClick={close}>Dismiss private result</QcButton><a href={`/${workspaceSlug}/intelligence?teach=1`}>Review or correct in BIP</a></div>
 </section>;
}
