import {ensure,record,text,integer,list,choice,hash} from '../contracts/validation';
import {isUuid} from '../../smart-assistant/v2/contracts';
import type {ReviewTaskPacket} from './review-tasks';
import type {ReviewSourceSummary} from './review-tasks';
import {isRoutineEstimateReview} from './job-readiness';

export type NativeWorkspaceContext={version:1;jobId:string;jobRevision:number;title:string;sourceFingerprint:string;reviewFingerprint:string;sources:{id:string;name:string;kind:string}[];findings:{id:string;status:'held'|'needs-review';title:string;found:string;how:string[]}[];totalSources?:number;totalFindings?:number;preferenceIssues:string[];sourceContextOnly:true;createdFrom:'intelligence'};
export type NativeWorkspaceResult={quoteId:string;href:string;customerHref?:string;reused:boolean;reviewRequired:boolean;findings:number;completion:'editable-workspace'|'draft-ready';imported?:number;unpricedImported?:number;sourceHref:string};
export type LinkedWorkspaceSummary={quoteId:string;href:string;customerHref:string;takeoffHref?:string;jobName?:string;contextRevision:number;componentCount?:number};
export function nativeWorkspaceContext(job:{id:string;revision:number;state:{title:string}},packet:ReviewTaskPacket,sources:readonly ReviewSourceSummary[],preferenceIssues:string[]=[]):NativeWorkspaceContext{
 ensure(isUuid(job.id)&&packet.jobId===job.id&&packet.revision===job.revision,'workspace current review context');
 ensure(preferenceIssues.length<=20,'workspace preference notices');
 const findings=packet.tasks.filter(t=>t.status!=='resolved'&&!isRoutineEstimateReview(t));
 // This is a short native-workspace notice, not a second copy of the source
 // record. Counts and the source link preserve access to every full finding.
 const short=(value:string,max:number)=>value.length>max?value.slice(0,max-1)+'…':value;
 return {version:1,jobId:job.id,jobRevision:job.revision,title:text(job.state.title,'workspace title',120),sourceFingerprint:packet.sourceFingerprint,reviewFingerprint:packet.fingerprint,sources:sources.slice(0,40).map(s=>({id:s.id,name:short(s.name,160),kind:s.kind})),findings:findings.slice(0,20).map(t=>({id:t.id,status:t.status as 'held'|'needs-review',title:short(t.title,160),found:short(t.found,500),how:t.how.slice(0,2).map(h=>short(h,300))})),totalSources:sources.length,totalFindings:findings.length,preferenceIssues,sourceContextOnly:true,createdFrom:'intelligence'};
}
export function parseNativeWorkspaceContext(raw:unknown):NativeWorkspaceContext{
 const v=record(raw,'workspace source context',['version','jobId','jobRevision','title','sourceFingerprint','reviewFingerprint','sources','findings','totalSources','totalFindings','preferenceIssues','sourceContextOnly','createdFrom']);
 ensure(v.version===1&&isUuid(v.jobId)&&v.sourceContextOnly===true&&v.createdFrom==='intelligence','workspace context identity');
 return {version:1,jobId:v.jobId,jobRevision:integer(v.jobRevision,'source revision',1),title:text(v.title,'source job title',120),sourceFingerprint:hash(v.sourceFingerprint,'source fingerprint'),reviewFingerprint:hash(v.reviewFingerprint,'review fingerprint'),sources:list(v.sources,'workspace sources',x=>{const s=record(x,'workspace source',['id','name','kind']);return {id:text(s.id,'source id',128),name:text(s.name,'source name',255),kind:text(s.kind,'source kind',30)};},100),findings:list(v.findings,'workspace findings',x=>{const f=record(x,'workspace finding',['id','status','title','found','how']);return {id:text(f.id,'finding id',200),status:choice(f.status,'finding status',['held','needs-review'] as const),title:text(f.title,'finding title',300),found:text(f.found,'finding detail',4000),how:list(f.how,'finding actions',x=>text(x,'finding action',2000),6)};},100),...(v.totalSources===undefined?{}:{totalSources:integer(v.totalSources,'source file count',0)}),...(v.totalFindings===undefined?{}:{totalFindings:integer(v.totalFindings,'source finding count',0)}),preferenceIssues:list(v.preferenceIssues,'workspace preference notices',x=>text(x,'preference notice',2000),20),sourceContextOnly:true,createdFrom:'intelligence'};
}
export function workspaceResult(workspaceSlug:string,quoteId:string,context:NativeWorkspaceContext,reused:boolean,imported?:number,unpricedImported?:number):NativeWorkspaceResult{
 ensure(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(workspaceSlug)&&isUuid(quoteId),'native workspace route');
 if(imported!==undefined)ensure(Number.isInteger(imported)&&imported>0,'verified native imported count');
 if(unpricedImported!==undefined)ensure(Number.isInteger(unpricedImported)&&unpricedImported>=0,'verified native unpriced count');
 const href=`/${workspaceSlug}/quotes/${quoteId}`;
 return {quoteId,href,customerHref:`${href}/customer-edit`,sourceHref:`/${workspaceSlug}/intelligence?job=${context.jobId}`,reused,reviewRequired:!!((context.totalFindings??context.findings.length)||context.preferenceIssues.length),findings:(context.totalFindings??context.findings.length)+context.preferenceIssues.length,completion:imported===undefined?'editable-workspace':'draft-ready',...(imported===undefined?{}:{imported}),...(unpricedImported?{unpricedImported}:{})};
}
