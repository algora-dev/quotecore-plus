import {sameScope,type JobScope} from '../contracts/evidence';
import {ensure,hash,id,integer,text,unique} from '../contracts/validation';
import {parsePolicy} from '../contracts/policy';
import type {Actor,Transaction} from '../persistence/store';
import {digest} from '../policy/approval';
import {quoteScope,type QuoteScope} from './model';
import {prepareAllocation,reconcileFinancial,type FinancialProjection} from './reconcile';
import {financialView} from '../hub/financial-model';

export type CloseReceipt={scope:QuoteScope;previewDigest:string;approvedBy:string;atMs:number;reason:string};
export type AllocationReceipt={scope:QuoteScope;previewDigest:string;approvedBy:string;atMs:number;proposal:ReturnType<typeof prepareAllocation>};
export type FinancialTransaction=Transaction & {
 snapshot:unknown;canReadFinancial:boolean;canPrepareFinancial:boolean;canReviewFinancial:boolean;
 /** Explicit default-off R4 capability, independent of existing invoice feature. */
 financialPilotEnabled:boolean;financialApproverAuthorized(actorId:string):boolean;
 /** Company-wide split ACL, evidence verification and duplicate index under lock. */
 canAllocateTo(quoteId:string):boolean;allocationDocuments:unknown;
 closes:CloseReceipt[];allocationReviews:AllocationReceipt[];
};
/** Unregistered port: authenticate human/worker, authorize source access and lock
 * company cost register + all affected jobs + approvals + canonical revisions.
 * Load snapshot, verified historical baseline and coverage from trusted records.
 * Journal writes only, no ledger mutation/payment. Atomic rollback and uniqueness
 * across processes mandatory; no network inside callbacks. */
export interface FinancialStore{transactFinancial<T>(scope:QuoteScope,actor:Actor,fn:(tx:FinancialTransaction)=>T):Promise<T>}
export class FinancialService{
 constructor(private readonly store:FinancialStore){}
 private run<T>(scope:JobScope,actor:Actor,fn:(tx:FinancialTransaction,s:QuoteScope)=>T){const s=quoteScope(scope);id(actor.id,'actor');ensure(actor.kind==='user'||actor.kind==='worker','actor kind');return this.store.transactFinancial(s,actor,tx=>{
  const p=parsePolicy(tx.company.policy),a=tx.authority;integer(tx.nowMs,'time',1);
  ensure(sameScope(s,tx.job.scope)&&sameScope(s,a.scope)&&a.actorId===actor.id&&p.companyId===s.companyId&&a.entitled===true&&a.revoked===false&&a.demo===false&&a.policyVersion===p.version&&a.jobRevision===tx.job.revision&&tx.canReadFinancial===true,'financial access');
  ensure(tx.company.enabled===true&&p.mode!=='manual'&&tx.financialPilotEnabled===true,'financial pilot disabled');
  if(actor.kind==='worker')ensure(p.mode==='intelligent'&&tx.canPrepareFinancial===true,'financial worker denied');
  unique(tx.closes,c=>c.previewDigest,'duplicate close receipts');unique(tx.allocationReviews,c=>c.previewDigest,'duplicate allocation receipts');return fn(tx,s);
 });}
 private human(tx:FinancialTransaction,actor:Actor){ensure(actor.kind==='user'&&tx.canReview===true&&tx.canReviewFinancial===true&&tx.financialApproverAuthorized(actor.id)===true,'human financial approval required');}
 private projection(tx:FinancialTransaction,s:QuoteScope){const p=reconcileFinancial(tx.snapshot,s,tx.nowMs);return {...p,previewDigest:digest({reconciliation:p.previewDigest,jobRevision:tx.job.revision,policyVersion:tx.company.policy.version,inputHash:tx.job.inputHash})};}
 private final(tx:FinancialTransaction,p:FinancialProjection){return p.readyForClose&&tx.closes.some(c=>sameScope(c.scope,p.baseline.scope)&&c.previewDigest===p.previewDigest&&c.atMs>=p.baseline.acceptedAtMs&&c.atMs<=tx.nowMs&&tx.financialApproverAuthorized(c.approvedBy)===true);}
 view(scope:JobScope,actor:Actor){return this.run(scope,actor,(tx,s)=>{const p=this.projection(tx,s);return financialView(p,this.final(tx,p),actor.kind==='user'&&tx.canReviewFinancial&&tx.canReview&&tx.financialApproverAuthorized(actor.id));});}
 previewAllocation(scope:JobScope,actor:Actor,documentId:string,lineId:string,allocation:unknown){return this.run(scope,actor,(tx,s)=>{
  ensure(tx.canPrepareFinancial===true,'allocation preparation denied');return this.allocation(tx,s,documentId,lineId,allocation);
 });}
 private allocation(tx:FinancialTransaction,s:QuoteScope,documentId:string,lineId:string,allocation:unknown){const p=prepareAllocation(tx.allocationDocuments,s.companyId,tx.nowMs,documentId,lineId,allocation);ensure(p.proposed.some(a=>a.quoteId===s.quoteId)||p.previous.some(a=>a.quoteId===s.quoteId),'allocation unrelated to job');ensure([...p.proposed,...p.previous].every(a=>tx.canAllocateTo(a.quoteId)===true),'split allocation ACL');return {...p,previewDigest:digest({proposal:p.previewDigest,scope:s,policyVersion:tx.company.policy.version,jobRevision:tx.job.revision})};}
 /** Review only. A future canonical adapter must revalidate the receipt and write
  * against current register revision. Never treat this receipt as posting. */
 approveAllocation(scope:JobScope,actor:Actor,documentId:string,lineId:string,allocation:unknown,previewDigest:string){return this.run(scope,actor,(tx,s)=>{
  this.human(tx,actor);ensure(tx.canPrepareFinancial===true,'allocation preparation denied');const p=this.allocation(tx,s,documentId,lineId,allocation);ensure(p.previewDigest===hash(previewDigest,'preview'),'stale allocation review');
  const prior=tx.allocationReviews.find(x=>x.previewDigest===p.previewDigest);if(prior){ensure(sameScope(prior.scope,s),'receipt scope');return {reviewed:true as const,applied:false as const,previewDigest:p.previewDigest};}
  tx.allocationReviews.push({scope:s,previewDigest:p.previewDigest,approvedBy:actor.id,atMs:tx.nowMs,proposal:p});tx.job.audit.push({actorId:actor.id,atMs:tx.nowMs,event:'financial_allocation_reviewed',target:p.previewDigest});return {reviewed:true as const,applied:false as const,previewDigest:p.previewDigest};
 });}
 close(scope:JobScope,actor:Actor,previewDigest:string,reason:string){return this.run(scope,actor,(tx,s)=>{
  this.human(tx,actor);const p=this.projection(tx,s);ensure(p.readyForClose&&p.previewDigest===hash(previewDigest,'preview'),'incomplete or stale reconciliation');const why=text(reason,'close reason',1000);
  const prior=tx.closes.find(x=>x.previewDigest===p.previewDigest);if(prior){ensure(sameScope(prior.scope,s)&&this.final(tx,p),'prior close no longer authorized');return financialView(p,true,true);}
  tx.closes.push({scope:s,previewDigest:p.previewDigest,approvedBy:actor.id,atMs:tx.nowMs,reason:why});tx.job.audit.push({actorId:actor.id,atMs:tx.nowMs,event:'financial_reconciliation_reviewed',target:p.previewDigest});return financialView(p,true,true);
 });}
}
