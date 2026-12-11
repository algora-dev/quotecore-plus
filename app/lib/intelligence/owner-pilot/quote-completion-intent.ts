import {ensure,record,integer,hash,choice,text} from '../contracts/validation';
import type {State} from './core';

type Job={id:string;revision:number;state:State};
export type QuoteCompletionIntent={revision:number;source:'pdf'|'model'|'scan';fingerprint:string;approved:true;jobName?:string};
export function parseQuoteCompletionIntent(raw:unknown):QuoteCompletionIntent{
 const value=record(raw,'quotation completion',['action','revision','source','fingerprint','approved','jobName']);
 const hasJobName=value.jobName!==undefined;
 ensure(value.action==='roof-cost-complete'&&value.approved===true&&Object.keys(value).length===(hasJobName?6:5),'explicit current quotation confirmation');
 const jobName=hasJobName?text(value.jobName,'job name',120):undefined;
 return {revision:integer(value.revision,'quotation revision',1),source:choice(value.source,'quotation source',['pdf','model','scan'] as const),fingerprint:hash(value.fingerprint,'quotation fingerprint'),approved:true,...(jobName?{jobName}:{})};
}
/** A response can be lost after saving the review but before opening the draft.
 * Only that exact confirmation may resume at its one resulting revision. This
 * does not relax revision checks for changes, previews or a different quote. */
export function isCurrentReviewedCompletion(job:Job,user:string,intent:{revision:unknown;source:unknown;fingerprint:unknown;approved:unknown}):boolean{
 const saved=job.state.roofCostReview;
 return !!job.state.agentRoofReview&&!!saved&&!saved.revokedAt&&saved.actor===user&&saved.jobRevision+1===job.revision&&
  (intent.revision===job.revision||intent.revision===saved.jobRevision)&&intent.approved===true&&saved.source===intent.source&&saved.fingerprint===intent.fingerprint;
}
export function validateCompletionRevision(job:Job,user:string,intent:QuoteCompletionIntent){
 const reviewed=isCurrentReviewedCompletion(job,user,intent);
 ensure(reviewed||job.revision===intent.revision,'Job changed. Refresh to continue.');
 return reviewed;
}
