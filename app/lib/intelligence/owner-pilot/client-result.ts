/** Browser rows are read-only views. Full workspaces and provider continuation
 * stay in the owned server record and are reloaded for every operation. */
import type {State,Attempt} from './core';
import {JOB_SOURCE_LIMIT} from './job-sources';
export type OwnerJobSummary={status:string;sourceCount:number;archived?:boolean;model?:{format:'dxf'|'ifc';sourceHash:string;basis?:string;faceCount?:number;hasFaces?:boolean}};

/** PostgREST JSON projections. Never select a full file or a model's faces
 * for list navigation. Those can contain several copies of drawing evidence. */
export const OWNER_JOB_LIST_SELECT = [
 'id','revision','updated_at','title:state->>title','archived:state->>archivedAt',
 'sourceName:state->source->>name','agentStage:state->estimatingAgent->>stage',
 'readyPage:state->plan->>page','reviewed:state->>reviewedAt',
 'progress:state->jobSources->processing->>status','multi:state->jobSources->>version',
 'modelSource:state->structured->source','modelReviewed:state->structured->>reviewedAt',
 'modelHash:state->structured->document->>sourceHash','modelBasis:state->structured->document->>basis',
 'firstFace:state->structured->document->faces->0->>id',
 ...Array.from({length:JOB_SOURCE_LIMIT},(_,i)=>[
  'file'+i+':state->jobSources->files->'+i+'->>status',
  'excluded'+i+':state->jobSources->files->'+i+'->>excluded',
 ]).flat(),
].join(',');

export function projectedOwnerJob(r:Record<string,unknown>){
 const model=r.modelSource as NonNullable<State['structured']>['source']|null;
 const sourceCount=r.multi?Array.from({length:JOB_SOURCE_LIMIT},(_,i)=>i).filter(i=>r['file'+i]==='ready'&&r['excluded'+i]!=='true').length:Number(!!r.sourceName)+Number(!!model);
 const status=r.archived?'Archived':r.progress==='running'?'Preparation saved in progress':r.progress==='paused'?'Preparation paused':r.progress==='review'||r.agentStage==='review'?'Prepared for review':r.modelReviewed?'Model review recorded':r.firstFace?'Model faces extracted':model?'Model uploaded':r.reviewed?'Review recorded':r.readyPage?'Plan ready':r.sourceName?'Drawing uploaded':'Awaiting drawings';
 const summary:OwnerJobSummary={status,sourceCount,...(r.archived?{archived:true}:{}),...(r.modelHash&&model?{model:{format:model.format,sourceHash:String(r.modelHash),basis:r.modelBasis?String(r.modelBasis):undefined,hasFaces:!!r.firstFace}}:{})};
 return {id:r.id,revision:r.revision,updated_at:r.updated_at,summary,state:{title:String(r.title??''),...(r.archived?{archivedAt:r.archived}:{}),...(r.sourceName?{source:{name:String(r.sourceName)}}:{}),...(model?{structured:{source:model}}:{})}};
}

function summary(s:State):OwnerJobSummary{
 const m=s.structured,d=m?.document,a=s.estimatingAgent,processing=s.jobSources?.processing;
 return {status:s.archivedAt?'Archived':processing?.status==='running'?'Preparation saved in progress':processing?.status==='paused'?'Preparation paused':processing?.status==='review'?'Prepared for review':a?.stage==='review'?'Prepared for review':m?.reviewedAt?'Model review recorded':d?.faces.length?'Model faces extracted':m?'Model uploaded':s.reviewedAt?'Review recorded':s.plan?'Plan ready':s.source?'Drawing uploaded':'Awaiting drawings',sourceCount:s.jobSources?.files.filter(f=>f.status==='ready'&&!f.excluded).length??Number(!!s.source)+Number(!!m),...(s.archivedAt?{archived:true}:{}),...(d?{model:{format:m!.source.format,sourceHash:d.sourceHash,basis:d.basis,faceCount:d.faces.length}}:{})};
}
const publicAttempt=(attempt:Attempt,compact:boolean):Attempt=>{
 const {scan,receipt,...rest}=attempt;
 const record=receipt??(scan?{requestId:scan.requestId,model:scan.model,usage:scan.usage,rawOutput:null}:undefined);
 return {...rest,...(!compact&&scan?{scan}:{}),...(record?{receipt:{...record,rawOutput:null}}:{})};
};
function publicWorkspace(s:State,view:'current'|'source'|'list'):Record<string,unknown>{
 const compact=view!=='current';
 const next:Record<string,unknown>=compact?{
  title:s.title,scope:s.scope,source:s.source??null,plan:s.plan??null,policy:s.policy,waste:s.waste,
  attempts:view==='list'?[]:s.attempts.map(a=>publicAttempt(a,true)),calibration:null,reviewNote:'',reviewedAt:s.reviewedAt??null,
  ...(s.archivedAt?{archivedAt:s.archivedAt}:{}),
  ...(s.structured?{structured:{source:s.structured.source,reviewedAt:s.structured.reviewedAt}}:{})
 }:{...s,attempts:s.attempts.map(a=>publicAttempt(a,false))};
 if(s.estimatingAgent&&view!=='list'){
  const {conversation:_,investigation,...savedAgent}=s.estimatingAgent;
  // Supporting native pages and detailed tool responses are retained server
  // evidence. Browser progress uses their identities and execution receipts,
  // not another copy of every extracted vector page in each source workspace.
  const agent={...savedAgent,...(investigation?{investigation:{...investigation,pending:undefined,pages:[],receipts:investigation.receipts.map(({result:__,...receipt})=>receipt)}}:{})};
  if(compact){const {prepared:__,componentOptions:___,componentSelections:____,...progress}=agent;next.estimatingAgent=progress;}
  else next.estimatingAgent=agent;
 }
 // A list is navigation metadata only. Sending every source's context and
 // native warnings across 50 rows can exceed the host response limit even
 // when each saved job is small. Open reloads the complete owned job.
 if(s.jobSources&&view!=='list')next.jobSources={...s.jobSources,files:s.jobSources.files.map(f=>({...f,workspace:publicWorkspace(f.workspace as State,'source')}))};
 return next;
}
export function ownerClientResult<T>(value:T):T{
 if(!value||typeof value!=='object'||Array.isArray(value))return value;
 const result=value as Record<string,unknown>;
 const row=(input:unknown,compact:boolean)=>{
  if(!input||typeof input!=='object'||Array.isArray(input))return input;
  const r=input as Record<string,unknown>,s=r.state;
  if(compact&&!s&&'title' in r)return projectedOwnerJob(r);
  if(!s||typeof s!=='object'||Array.isArray(s))return input;
  return {...r,summary:summary(s as State),state:publicWorkspace(s as State,compact?'list':'current')};
 };
 return {...result,...('job' in result?{job:row(result.job,false)}:{}),...(Array.isArray(result.jobs)?{jobs:result.jobs.map(r=>row(r,true))}:{})} as T;
}
