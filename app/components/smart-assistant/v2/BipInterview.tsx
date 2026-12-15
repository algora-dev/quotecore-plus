'use client';
import {useEffect,useRef,useState} from 'react';
import {QcButton} from '@/app/components/ui/v2/QcButton';
import type {Access} from '@/app/lib/smart-assistant/v2/contracts';
import type {InterviewView,InterviewKey} from '@/app/lib/intelligence/owner-pilot/bip-interview';
import type {CompanyDefaults} from '@/app/lib/intelligence/owner-pilot/company-defaults';
import {request} from './client';
import s from './assistant.module.css';
type Proposal={settings:CompanyDefaults;fingerprint:string};
function QuantityPreference({view,busy,approve,edit,manage}:{
 view:InterviewView;busy:boolean;approve:(fingerprint:string)=>void;edit:(answer:string)=>void;manage:string;
}){
 const [checked,setChecked]=useState(false);
 const status=view.quantity;
 const answer=view.entries.find(entry=>entry.key==='quantity-column'&&entry.state==='confirmed');
 if(!status||(!answer&&!status.active&&!status.conflict))return null;
 const {proposal,active}=status;
 return <div className={s.bipPanel} aria-label="Personal quantity column preference">
  <h3>Customer quantity column · My account only</h3>
  {answer&&<p>Private answer · {answer.value} · revision {answer.profileRevision}</p>}
  {active?<div role="status">
   <p>Approved personal preference · {active.showQuantities?'Show':'Hide'} quantities when I create a new quote from Intelligence. Existing quotes keep their settings.</p>
   <p>Rule {active.ruleId} · version {active.version} · approved from profile revision {active.profileRevision}</p>
   <p>Changing or deleting an interview answer leaves this rule active. Remove the rule before approving a replacement.</p>
  </div>:status.conflict||status.personalQuoteSetting?
   <p role="alert">Review the existing quote preferences before approving a separate quantity setting.</p>:
   proposal&&<>
    <p>Proposed · {proposal.preference.showQuantities?'Show':'Hide'} the quantity column for customers on my new Intelligence quotes. This overrides the company choice for this column only. Prices, branding and existing quotes stay as they are.</p>
    <label><input type="checkbox" checked={checked} disabled={busy}
      onChange={event=>setChecked(event.target.checked)}/> I approve this personal preference for future quotes.</label>
    <div className={s.bipActions}>
     <QcButton variant="primary" disabled={busy||!checked} onClick={()=>{setChecked(false);approve(proposal.fingerprint);}}>Approve and verify preference</QcButton>
     <QcButton disabled={busy} onClick={()=>edit(answer?.value??'')}>Edit private answer</QcButton>
    </div>
    <p>You can leave this proposal unapproved and return later.</p>
   </>}
  {!proposal&&<a href={manage}>Manage or revoke saved preferences</a>}
 </div>;
}
export function BipInterview({access,close}:{access:Access;close:()=>void}){
 const [view,setView]=useState<InterviewView>(),[busy,setBusy]=useState(false),[error,setError]=useState(''),[editing,setEditing]=useState<InterviewKey>(),[value,setValue]=useState(''),[limit,setLimit]=useState(''),[waste,setWaste]=useState(''),[reason,setReason]=useState(''),[proposal,setProposal]=useState<Proposal>(),[confirm,setConfirm]=useState(false),[remove,setRemove]=useState<{key:InterviewKey;operation:'delete'|'revoke'}>();
 const mounted=useRef(true),running=useRef(false),initialRead=useRef(true);
 async function send(command:Record<string,unknown>){
  if(running.current)return;running.current=true;setBusy(true);setError('');setProposal(undefined);setConfirm(false);
  try{
   const r=await request('/api/smart-assistant/v2/interview',{...command,companyId:access.companyId,userId:access.userId});
   if(!mounted.current)return;
   if(!r.interview||typeof r.interview!=='object')throw Error('Interview state could not be verified.');
   const current=r.interview as InterviewView;
   setView(current);if(r.proposal)setProposal(r.proposal as Proposal);
   const startQuantity=initialRead.current&&new URLSearchParams(window.location.search).get('topic')==='quantity-column'
    &&!current.quantity?.active&&!current.entries.some(e=>e.key==='quantity-column'&&e.state==='confirmed');
   initialRead.current=false;setEditing(startQuantity?'quantity-column':undefined);setValue('');setRemove(undefined);
  }
  catch(e){if(mounted.current){setView(undefined);setError(e instanceof Error?e.message:'Interview unavailable. Refresh before retrying.');}}
  finally{running.current=false;if(mounted.current)setBusy(false);}
 }
 useEffect(()=>{mounted.current=true;void send({action:'read'});return()=>{mounted.current=false;};},[]);
 const change=(operation:string,key?:InterviewKey,value?:string)=>void send({action:'change',revision:view!.revision,change:{operation,...(key?{key}:{}),...(value!==undefined?{value}:{}),confirmed:true}});
 const question=editing?view?.questions.find(q=>q.key===editing):view?.next;
 const valid=limit.trim()!==''&&waste.trim()!==''&&Number.isFinite(Number(limit))&&Number(limit)>=0&&Number(limit)<=100&&Number.isFinite(Number(waste))&&Number(waste)>=0&&Number(waste)<=100&&!!reason.trim();
 const invalidate=()=>{setProposal(undefined);setConfirm(false);};
 return <section className={s.bipInterview} aria-label="Complete your BIP interview">
 <h2>Complete your BIP</h2><p>Your answers stay in your private profile. You can pause here and return later. Personal preferences and company settings each need separate approval before they affect new work.</p><p>When private lookup is enabled, return to the text conversation and enter “private knowledge: overview” or “private knowledge: labour method”. The private lookup does not create chat history or use a model.</p>
 <div className={s.bipActions}><QcButton disabled={busy} onClick={close}>Return to conversation</QcButton><QcButton disabled={busy} onClick={()=>void send({action:'read'})}>Refresh saved progress</QcButton></div>
 {busy&&<p role="status">Checking saved progress…</p>}{error&&<p role="alert">{error} <a href={`/${access.workspaceSlug}/intelligence?teach=1`}>Open your BIP and select the interview stage</a></p>}
 {view&&<><p>Saved profile revision {view.revision}. Changing BIP progress invalidates temporary native pricing stages and approvals. Committed components stay as they are.</p>
 {editing!=='quantity-column'&&<QuantityPreference key={view.revision} view={view} busy={busy}
  manage={`/${access.workspaceSlug}/intelligence?teach=1`}
  edit={answer=>{setEditing('quantity-column');setValue(answer);}}
  approve={fingerprint=>void send({action:'approve-quantity',revision:view.revision,fingerprint,approved:true})}/>}
 {question?.key==='quantity-column'&&<p>Saving this answer is private. A separate approval is required to use it on future quotes.</p>}
 {question&&<div className={s.bipPanel}><h3>{question.label}</h3><label>Choose current practice<select value={value} disabled={busy} onChange={e=>setValue(e.target.value)}><option value="">Select an answer</option>{question.options.map(o=><option key={o}>{o}</option>)}</select></label><div className={s.bipActions}><QcButton variant="primary" disabled={busy||!value} onClick={()=>change('answer',question.key,value)}>Confirm and save answer</QcButton><QcButton disabled={busy} onClick={()=>change('defer',question.key)}>Skip for now</QcButton>{editing&&<QcButton disabled={busy} onClick={()=>{setEditing(undefined);setValue('');}}>Cancel edit</QcButton>}</div></div>}
 {!question&&view.reviewDefaults&&<div className={s.bipPanel}><h3>How should new estimating jobs start?</h3>{view.historical.candidatePercent!==null&&<p>Historical comparison: {view.historical.candidatePercent}% observed candidate from {view.historical.comparableJobs} comparable jobs. See the original BIP evidence for source locations. This is not a current allowance or purchase quantity.</p>}{view.historical.conflicts>0&&<p>{view.historical.conflicts} historical jobs have unresolved allowance observations.</p>}
 {view.defaults.conflict?<p role="alert">Conflicting company defaults: resolve in Company estimating defaults before creating new jobs.</p>:<><p>Enter current practice independently. No historical value is prefilled. Repeatability does not waive missing features or count differences; illustrative waste is not an order quantity.</p><label>Repeatability tolerance (%)<input type="number" min="0" max="100" step="any" value={limit} disabled={busy} onChange={e=>{setLimit(e.target.value);invalidate();}}/></label><label>Illustrative material waste (%)<input type="number" min="0" max="100" step="any" value={waste} disabled={busy} onChange={e=>{setWaste(e.target.value);invalidate();}}/></label><label>Reason (company-visible; no private details)<input maxLength={500} value={reason} disabled={busy} onChange={e=>{setReason(e.target.value);invalidate();}}/></label><QcButton disabled={busy||!valid} onClick={()=>void send({action:'preview-defaults',revision:view.revision,settings:{schemaVersion:1,policy:{limitPercent:Number(limit),...(Number(limit)>1?{reason:reason.trim()}:{})},illustrativeWastePercent:Number(waste),reason:reason.trim()}})}>Preview company defaults</QcButton>{proposal&&<div><p>Exact proposed settings: {proposal.settings.policy.limitPercent}% repeatability, {proposal.settings.illustrativeWastePercent}% illustrative waste. Reason: {proposal.settings.reason}. Applies to new isolated jobs only.</p><label><input type="checkbox" checked={confirm} disabled={busy} onChange={e=>setConfirm(e.target.checked)}/> I approve these exact company settings.</label><QcButton variant="primary" disabled={busy||!confirm} onClick={()=>void send({action:'approve-defaults',revision:view.revision,settings:proposal.settings,fingerprint:proposal.fingerprint,approved:true})}>Approve and verify company defaults</QcButton></div>}<QcButton disabled={busy} onClick={()=>change('defer-defaults')}>Review defaults later</QcButton></>}
 </div>}
 {!question&&!view.reviewDefaults&&<p>No further question is currently selected. Deferred topics can be resumed below. This is not a readiness or commercial completeness guarantee.</p>}
 {view.defaults.active.map(a=><p key={a.ruleId}>Approved company default: {a.settings.policy.limitPercent}% repeatability · {a.settings.illustrativeWastePercent}% illustrative waste · rule {a.ruleId}. To replace or revoke it, use Company estimating defaults.</p>)}
 {view.defaultsDeferred&&!view.defaults.active.length&&<QcButton disabled={busy} onClick={()=>change('resume-defaults')}>Resume company defaults review</QcButton>}
 {view.historical.sources.length>0&&<details><summary>Historical evidence references (not active rules)</summary>{view.historical.sources.map(o=><p key={`${o.jobId}:${o.observationId}`}>{o.percent}% · job {o.jobId} · observation {o.observationId} · original {o.documentId} · {o.location} · SHA-256 {o.sourceHash}</p>)}{view.historical.sourcesTruncated&&<p>Additional references are available in the BIP evidence export.</p>}</details>}
 {view.defaultsApprovalAttempts.length>0&&<details><summary>Company defaults approval attempts</summary><p>Attempts record explicit approval, not proof of a native write. Current approved defaults above are the independent native readback.</p>{view.defaultsApprovalAttempts.map((a,i)=><p key={i}>Rule {a.ruleId} · profile revision {a.profileRevision} · {a.at}</p>)}</details>}
 <details><summary>Review saved answers and deferred topics</summary>{view.entries.map(e=><div className={s.bipPanel} key={e.key}><strong>{view.questions.find(q=>q.key===e.key)?.label}</strong><p>{e.value??e.state} · revision {e.profileRevision} · {e.at}</p><div className={s.bipActions}><QcButton disabled={busy} onClick={()=>{setEditing(e.key);setValue(e.value??'');}}>Edit / resume</QcButton>{e.state==='confirmed'&&<QcButton disabled={busy} onClick={()=>setRemove({key:e.key,operation:'revoke'})}>Revoke</QcButton>}<QcButton disabled={busy} onClick={()=>setRemove({key:e.key,operation:'delete'})}>Delete answer</QcButton></div>{remove?.key===e.key&&<><p>{remove.operation==='delete'?'Remove the saved answer; minimal audit metadata and deployment backups may remain.':'Remove the answer value from active profile knowledge.'} This does not revoke company defaults.</p><QcButton disabled={busy} onClick={()=>change(remove.operation,e.key)}>Confirm {remove.operation}</QcButton><QcButton disabled={busy} onClick={()=>setRemove(undefined)}>Cancel</QcButton></>}</div>)}</details>
 <div className={s.bipActions}><QcButton disabled={busy} onClick={()=>{const u=URL.createObjectURL(new Blob([JSON.stringify({format:'qc-bip-interview-v1',profileId:view.profileId,revision:view.revision,entries:view.entries,defaultsDeferred:view.defaultsDeferred,defaultsApprovalAttempts:view.defaultsApprovalAttempts},null,2)],{type:'application/json'}));try{const a=document.createElement('a');a.href=u;a.download='quotecore-interview.json';a.click();}finally{URL.revokeObjectURL(u);}}}>Export private answers</QcButton><a href={`/${access.workspaceSlug}/intelligence?teach=1`}>Return to BIP / company defaults</a></div></>}
 </section>;
}
