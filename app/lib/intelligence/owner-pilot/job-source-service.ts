/** Retained multi-file intake using the existing private buckets and job CAS.
 * Storage ports are authenticated server operations; paths never come from a client. */
import {boundedText,MAX_PDF,MAX_PNG,type State} from './core';
import {MAX_MODEL} from '../structured-geometry/core';
import {addPendingJobSource,assertFileId,clearSourceWorkspace,emptySourceWorkspace,ensureJobSources,registerJobSource,selectJobSource,sourceHasRunningOperation,type JobSource,type JobSourceKind,type SourceWorkspace} from './job-sources';
export type SourceRow={id:string;revision:number;state:State;updated_at:string};
export type JobSourcePorts={
 save:(state:State)=>Promise<SourceRow>;
 mint:(source:JobSource)=>Promise<{path:string;token:string;bucket:string}>;
 read:(source:JobSource)=>Promise<Uint8Array>;
 open:(source:JobSource)=>Promise<string>;
 hash:(bytes:Uint8Array)=>string;
 imageFrame:(bytes:Uint8Array)=>Promise<{format?:string;width?:number;height?:number;pages?:number}>;
};
const kindOf=(value:unknown):JobSourceKind=>{if(typeof value!=='string'||!['pdf','image','dxf','ifc','reference'].includes(value))throw Error('Unsupported source type');return value as JobSourceKind;};
const hashOf=(value:unknown)=>{if(typeof value!=='string'||!/^[a-f0-9]{64}$/.test(value))throw Error('Invalid original file hash');return value;};
const limit=(kind:JobSourceKind)=>kind==='pdf'?MAX_PDF:kind==='image'?MAX_PNG:MAX_MODEL;
export async function executeJobSource(row:SourceRow,action:string,input:Record<string,unknown>,p:JobSourcePorts){
 const state=ensureJobSources(row.state);
 if(action==='file-open'){
  const file=state.jobSources?.files.find(f=>f.id===input.fileId&&f.status==='ready');if(!file)throw Error('Retained file unavailable');
  const data=await p.read(file);if(p.hash(data)!==file.hash||data.byteLength!==file.bytes)throw Error('Retained original changed');
  return {url:await p.open(file)};
 }
 if(sourceHasRunningOperation(state))throw Error('An operation is running. Check its saved result before changing files.');
 if(action==='file-mint'){
  const id=assertFileId(input.fileId),name=boundedText(input.name,250),kind=kindOf(input.kind),hash=hashOf(input.hash),bytes=input.size;
  if(!Number.isSafeInteger(bytes)||(bytes as number)<1||(bytes as number)>limit(kind))throw Error('File size exceeds the supported limit');
  if(kind==='pdf'&&!/\.pdf$/i.test(name)||kind==='dxf'&&!/\.dxf$/i.test(name)||kind==='ifc'&&!/\.ifc$/i.test(name))throw Error('File extension does not match the chosen source type');
  const current=ensureJobSources(state),existing=current.jobSources!.files.find(f=>f.id===id)??current.jobSources!.files.find(f=>f.hash===hash&&f.kind===kind);
  if(existing){
   if(existing.hash!==hash||existing.bytes!==bytes||existing.kind!==kind)throw Error('Source identity belongs to another upload');
   if(existing.status==='ready')return {job:row.state.jobSources?row:await p.save(current),fileId:existing.id,registered:true};
   return {job:row,fileId:existing.id,upload:await p.mint(existing)};
  }
  let normalization:JobSource['normalization'];
  if(input.normalization!==undefined){const n=input.normalization as Record<string,unknown>;if(!n||typeof n!=='object'||kind!=='image')throw Error('Invalid image normalization');normalization={originalName:boundedText(n.originalName,250),originalHash:hashOf(n.originalHash),format:boundedText(n.format,40)};}
  const next=addPendingJobSource(current,{id,name,kind,bytes:bytes as number,hash,...(normalization?{normalization}:{})});
  const saved=await p.save(next),file=saved.state.jobSources!.files.find(f=>f.id===id)!;
  return {job:saved,fileId:id,upload:await p.mint(file)};
 }
 const set=state.jobSources,file=set?.files.find(f=>f.id===input.fileId);if(!file||!set)throw Error('This source is not in the current job');
 if(action==='file-register'){
  if(file.status==='ready')return {job:row,fileId:file.id,registered:true};
  const data=await p.read(file);if(data.byteLength!==file.bytes||p.hash(data)!==file.hash)throw Error('Upload not confirmed. Retry registration using the retained file.');
  const workspace:SourceWorkspace=emptySourceWorkspace();
  if(file.kind==='pdf'){
   if(String.fromCharCode(...data.subarray(0,5))!=='%PDF-')throw Error('The retained file is not a PDF');
   workspace.source={name:file.name,hash:file.hash,bytes:file.bytes};
  }else if(file.kind==='image'){
   const meta=await p.imageFrame(data);if(meta.format!=='png'||!Number.isSafeInteger(meta.width)||!Number.isSafeInteger(meta.height)||!meta.width||!meta.height||meta.width<200||meta.height<200||meta.width*meta.height>16000000||(meta.pages??1)!==1)throw Error('Retain a single-frame PNG plan within the supported image dimensions');
   workspace.source={name:file.name,hash:file.hash,bytes:file.bytes,kind:'image'};
   workspace.plan={page:1,hash:file.hash,bytes:file.bytes,width:meta.width,height:meta.height};
  }else if(file.kind==='dxf'||file.kind==='ifc'){
   if(file.kind==='ifc'&&!new TextDecoder().decode(data.subarray(0,100)).trimStart().startsWith('ISO-10303-21;'))throw Error('Only plain IFC STEP files are supported');
   workspace.structured={source:{format:file.kind,name:file.name,hash:file.hash,bytes:file.bytes}};
  }
  return {job:await p.save(registerJobSource(state,file.id,workspace,row.revision+1)),fileId:file.id,registered:true};
 }
 if(action==='file-select'||action==='file-primary'){
  if(action==='file-primary'&&file.kind==='reference')throw Error('This reference file has no supported measurement adapter. Choose a drawing or model for measurements.');
  let next=selectJobSource(state,file.id,row.revision+1);
  next={...next,jobSources:{...next.jobSources!,...(action==='file-primary'?{primaryId:file.id,primarySelection:'owner' as const,primaryReason:'Owner selected this retained source for the measured estimate. Other sources remain comparison evidence.'}:{}),...(set.processing?{processing:{...set.processing,status:'paused',message:'Reviewing the retained source. Resume to prepare remaining work.'}}:{})}};
  return {job:await p.save(next)};
 }
 if(action==='file-exclude'){
  if(typeof input.excluded!=='boolean')throw Error('Choose whether this source belongs in the job');
  if(set.processing?.status==='running')throw Error('Pause preparation before changing included sources');
  let next:State={...state,jobSources:{...set,files:set.files.map(f=>f.id===file.id?{...f,excluded:input.excluded as boolean}:f),primaryId:set.primaryId===file.id&&input.excluded?null:set.primaryId}};
  if(set.activeId===file.id&&input.excluded){
   const other=next.jobSources!.files.find(f=>f.status==='ready'&&!f.excluded);
   if(other)next=selectJobSource(next,other.id,row.revision+1);
   else next={...clearSourceWorkspace(next),jobSources:{...next.jobSources!,activeId:null}};
  }
  return {job:await p.save(next)};
 }
 throw Error('Unknown job source operation');
}
