import {createHash} from 'node:crypto';
import {canonicalJson,digest} from '../policy/approval';
import type {Json} from '../../supabase/database.types';
import {BUCKETS} from '../../storage/buckets';
import {calculateSourceMeasurement,reconcileSourceStorage,type SourceCalculatedEntry} from '../../pricing/source-measurement-calculation';
import {storageNumber,sumStoredMeasurements} from '../../smart-assistant/v2/storage-number';
import type {State} from './core';
import {currentAgent} from './estimating-agent';
import {currentPlanAsset} from './page-image-binding';
import type {CanonicalRoof} from '../roofing/canonical-review';
import {measurementReview,type ResolvedMeasurementGroup,type SourceMeasurement} from '../roofing/measurement-entries';
import {requirementReview} from '../roofing/requirements';
import {requestedRequirements} from '../roofing/intake-scope';
import type {DrawingRetentionFileStatus,DrawingRetentionStatus,PlanCoordinateBasis,PlanSelectionBasis} from './native-workspace';

const asJson=(v:unknown):Json=>JSON.parse(JSON.stringify(v)) as Json;
const MAIN_REQUIREMENTS=new Set(['covering','underlay','ridge','hip','valley','barge','gutter','fascia','labour']);
export const UNPRICED_ENTRY_BATCH_SIZE=200;

export type RetainedQuoteFileRow={
 id:string;
 quote_id:string;
 company_id:string;
 file_type:string;
 file_name:string;
 file_size:number;
 mime_type:string|null;
 storage_path:string;
 thumb_path?:string|null;
 description?:string|null;
};

export type QuoteFileRetentionPorts={
 uploadObject:(storagePath:string,bytes:Buffer,contentType:string)=>Promise<{error?:string|null}>;
 finaliseUpload:(input:{companyId:string;bucket:typeof BUCKETS.QUOTE_DOCUMENTS;storagePath:string})=>Promise<{size:number;mime:string}>;
 renderAndUploadThumbnail?:(storagePath:string,bytes:Buffer,mime:string)=>Promise<string|null>;
 findQuoteFiles:(quoteId:string,companyId:string)=>Promise<RetainedQuoteFileRow[]>;
 insertQuoteFile:(row:{company_id:string;quote_id:string;file_name:string;file_size:number;file_type:'plan'|'supporting';mime_type:string;storage_path:string;thumb_path?:string|null;uploaded_by:string;description:string})=>Promise<{id:string}|{error:string}>;
 updateQuoteFile?:(id:string,companyId:string,patch:{file_type:'plan'|'supporting';description?:string})=>Promise<{error?:string|null}>;
 verifyStorageObject:(storagePath:string)=>Promise<{exists:boolean;size?:number;mime?:string;hash?:string}>;
 removeStorageObject:(storagePath:string)=>Promise<void>;
};

export type RetainedSourcePdfInput={
 name:string;
 bytes:Buffer;
 hash:string;
};

export type RetainedPlanImageInput={
 name:string;
 bytes:Buffer;
 hash:string;
 page:number;
 width?:number;
 height?:number;
};

export type RetainDrawingsInput={
 companyId:string;
 userId:string;
 quoteId:string;
 planSelection?:PlanSelectionBasis;
 sourcePdf?:RetainedSourcePdfInput|null;
 planImage?:RetainedPlanImageInput|null;
};

/** Resolve the exact active plan page and coordinate basis from Intelligence state. */
export function resolveSelectedPlanSelection(state:State):PlanSelectionBasis|undefined{
 const source=state.source;
 if(!source)return undefined;
 const agent=currentAgent(state);
 if(source.kind==='image'){
  const w=state.plan?.width,h=state.plan?.height;
  return {
   sourceKind:'image',
   sourceHash:source.hash,
   page:1,
   ...(w&&h?{coordinateBasis:{origin:'top-left',units:'px',width:w,height:h,rotation:0,renderWidth:w,renderHeight:h}}:{}),
   ...(state.plan?.hash?{imageHash:state.plan.hash}:{imageHash:source.hash}),
  };
 }
 const doc=state.pdfEvidence?.document?.sourceHash===source.hash?state.pdfEvidence.document:undefined;
 const imagePage=agent?.extraction==='image'?agent.page??state.plan?.page:undefined;
 const page=imagePage??doc?.page??state.pdfNativePage??state.plan?.page??agent?.page??1;
 const readyImage=(state.plan?.page===page?{hash:state.plan.hash,width:state.plan.width,height:state.plan.height,renderFrame:state.plan.renderFrame}:undefined)
  ??[...(state.pageImages??[])].reverse().find(img=>img.sourceHash===source.hash&&img.page===page&&img.status==='ready'&&img.plan)?.plan;
 if(doc&&doc.page===page){
  const rotation=doc.footprintProposal?.sourceRotation??0;
  const basis:PlanCoordinateBasis={
   origin:'bottom-left',
   units:'pdf-pt',
   width:doc.width,
   height:doc.height,
   rotation,
   ...(readyImage?{renderWidth:readyImage.width,renderHeight:readyImage.height}:{}),
  };
  return {
   sourceKind:'pdf',
   sourceHash:source.hash,
   page,
   coordinateBasis:basis,
   ...(readyImage?{imageHash:readyImage.hash}:{}),
  };
 }
 if(readyImage){
  const rf=readyImage.renderFrame;
  const rotation:0|90|180|270=(rf?.rotation===90||rf?.rotation===180||rf?.rotation===270)?rf.rotation:0;
  const basis:PlanCoordinateBasis=rf
   ?{origin:'bottom-left',units:'pdf-pt',width:rf.width,height:rf.height,rotation,renderWidth:readyImage.width,renderHeight:readyImage.height}
   :{origin:'top-left',units:'px',width:readyImage.width,height:readyImage.height,rotation:0,renderWidth:readyImage.width,renderHeight:readyImage.height};
  return {
   sourceKind:'pdf',
   sourceHash:source.hash,
   page,
   coordinateBasis:basis,
   imageHash:readyImage.hash,
  };
 }
 return {sourceKind:'pdf',sourceHash:source.hash,page};
}

/** Find a ready retained PNG asset in Intelligence state matching the selected page. */
export function findRetainedPageImageAsset(state:State,selectedPage:number):{asset:string;hash:string;bytes:number;width:number;height:number;page:number}|null{
 const source=state.source;
 if(!source)return null;
 if(source.kind==='image'){
  const asset=currentPlanAsset(state);
  return {asset,hash:state.plan?.hash??source.hash,bytes:state.plan?.bytes??source.bytes,width:state.plan?.width??0,height:state.plan?.height??0,page:1};
 }
 if(state.plan&&state.plan.page===selectedPage){
  return {asset:currentPlanAsset(state),hash:state.plan.hash,bytes:state.plan.bytes,width:state.plan.width,height:state.plan.height,page:state.plan.page};
 }
 const archived=[...(state.pageImages??[])].reverse().find(img=>img.sourceHash===source.hash&&img.page===selectedPage&&img.status==='ready'&&img.plan);
 if(archived?.plan){
  return {asset:archived.asset,hash:archived.hash,bytes:archived.bytes,width:archived.plan.width,height:archived.plan.height,page:archived.page};
 }
 return null;
}

export function formatPlanFileDescription(selection?:PlanSelectionBasis,renderWidth?:number,renderHeight?:number):string{
 if(!selection)return 'Copied from QuoteCore+ Intelligence source drawing';
 const parts=[`Copied from QuoteCore+ Intelligence`, `page ${selection.page}`];
 if(selection.coordinateBasis){
  const b=selection.coordinateBasis;
  parts.push(`basis ${b.units} ${Math.round(b.width)}x${Math.round(b.height)} (${b.origin}, rot ${b.rotation})`);
 }
 const rw=renderWidth??selection.coordinateBasis?.renderWidth;
 const rh=renderHeight??selection.coordinateBasis?.renderHeight;
 if(rw&&rh)parts.push(`canvas ${rw}x${rh} px`);
 parts.push(`source ${selection.sourceHash.slice(0,12)}`);
 return parts.join(' · ');
}

export function formatSupportingPdfDescription(selection?:PlanSelectionBasis):string{
 if(!selection)return 'Original PDF drawing retained from QuoteCore+ Intelligence';
 return `Original PDF drawing retained from QuoteCore+ Intelligence · selected page ${selection.page} · source ${selection.sourceHash.slice(0,12)}`;
}

type DrawingIdentity={
 companyId:string;
 quoteId:string;
 sourceKind:'none'|'model'|'pdf'|'image';
 sourceHash?:string|null;
 imageHash?:string;
 selectedPage?:number;
 coordinateBasis?:PlanCoordinateBasis;
};

type VerificationPorts=Pick<QuoteFileRetentionPorts,'findQuoteFiles'|'verifyStorageObject'>;
const sha256=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex');
const digestPattern=/^[a-f0-9]{64}$/;
const quoteFolder=(input:DrawingIdentity)=>`${input.companyId}/${input.quoteId}/`;
const imagePrefix=(input:DrawingIdentity)=>`${quoteFolder(input)}intelligence-plan-p${input.selectedPage??1}-${input.sourceHash}-`;
const sourcePath=(input:DrawingIdentity)=>`${quoteFolder(input)}intelligence-source-${input.sourceHash}.pdf`;

// Previous releases used a truncated source hash. Only adopt a legacy PDF
// after comparing the actual file bytes against the complete source digest.
function isSourcePath(input:DrawingIdentity,path:string){
 const prefix=quoteFolder(input),short=input.sourceHash?.slice(0,16);
 return path===sourcePath(input)||path===`${prefix}intelligence-source-${short}.pdf`||path===`${prefix}intelligence-plan-${short}.pdf`;
}

function matchesIdentity(input:DrawingIdentity,file:RetainedQuoteFileRow,kind:'pdf'|'image'):string|undefined{
 if(!input.sourceHash||!digestPattern.test(input.sourceHash)||file.company_id!==input.companyId||file.quote_id!==input.quoteId)return;
 if(kind==='pdf'){
  if(file.mime_type==='application/pdf'&&['supporting','plan'].includes(file.file_type)&&isSourcePath(input,file.storage_path))return input.sourceHash;
  return;
 }
 if(file.mime_type!=='image/png'||file.file_type!=='plan')return;
 const prefix=imagePrefix(input),path=file.storage_path;
 if(!path.startsWith(prefix)||!path.endsWith('.png'))return;
 const hash=path.slice(prefix.length,-4);
 if(!digestPattern.test(hash)||(input.imageHash&&input.imageHash!==hash))return;
 if(input.sourceKind==='image'&&input.sourceHash!==hash)return;
 return hash;
}

async function findVerifiedFile(
 input:DrawingIdentity,kind:'pdf'|'image',files:RetainedQuoteFileRow[],ports:VerificationPorts,
):Promise<DrawingRetentionFileStatus>{
 let invalid=false;
 for(const file of files){
  const expectedHash=matchesIdentity(input,file,kind);
  if(!expectedHash)continue;
  const object=await ports.verifyStorageObject(file.storage_path);
  if(object.exists&&object.size===file.file_size&&file.file_size>0&&object.mime===file.mime_type&&object.hash===expectedHash){
   return {status:'verified',storagePath:file.storage_path,fileId:file.id};
  }
  invalid=true;
 }
 if(kind==='image'&&input.sourceKind==='pdf'&&!invalid)return {status:'needs-render'};
 const label=kind==='pdf'?'Original PDF':'Selected plan image';
 return {status:'failed',error:`${label} could not be verified on the linked Job Space.`};
}

function retentionResult(
 input:DrawingIdentity,planImage:DrawingRetentionFileStatus,sourcePdf:DrawingRetentionFileStatus,
):DrawingRetentionStatus{
 const error=planImage.error??sourcePdf.error;
 const status=planImage.status==='failed'||sourcePdf.status==='failed'?'failed':planImage.status==='needs-render'?'needs-plan-image':'verified';
 return {status,retryable:status!=='verified',selectedPage:input.selectedPage??1,coordinateBasis:input.coordinateBasis,planImage,sourcePdf,...(error?{error}:{})};
}

/** The mint and commit preflight only needs the PDF when a verified image
 * already exists. Avoid downloading a large PDF twice on the normal path. */
export async function existingVerifiedPlan(input:DrawingIdentity,ports:VerificationPorts):Promise<DrawingRetentionStatus|undefined>{
 const files=await ports.findQuoteFiles(input.quoteId,input.companyId);
 const image=await findVerifiedFile(input,'image',files,ports);
 if(image.status!=='verified')return;
 return retentionResult(input,image,await findVerifiedFile(input,'pdf',files,ports));
}

export async function verifyQuoteDrawingRetention(input:DrawingIdentity,ports:VerificationPorts):Promise<DrawingRetentionStatus>{
 const na:DrawingRetentionFileStatus={status:'not-applicable'};
 if(input.sourceKind==='none'||input.sourceKind==='model')return retentionResult(input,na,na);
 const files=await ports.findQuoteFiles(input.quoteId,input.companyId);
 const [image,pdf]=await Promise.all([
  findVerifiedFile(input,'image',files,ports),
  input.sourceKind==='pdf'?findVerifiedFile(input,'pdf',files,ports):na,
 ]);
 return retentionResult(input,image,pdf);
}

async function retainFile(
 input:DrawingIdentity&{userId:string},kind:'pdf'|'image',
 file:RetainedSourcePdfInput,description:string,files:RetainedQuoteFileRow[],ports:QuoteFileRetentionPorts,
):Promise<DrawingRetentionFileStatus>{
 const mime=kind==='pdf'?'application/pdf':'image/png';
 const fileType=kind==='pdf'?'supporting':'plan';
 const path=kind==='pdf'?sourcePath(input):`${imagePrefix(input)}${file.hash}.png`;
 if(!file.bytes.length||sha256(file.bytes)!==file.hash||file.hash!==(kind==='pdf'?input.sourceHash:input.imageHash)){
  return {status:'failed',error:'Drawing content differs from the selected source. Refresh the job.'};
 }
 const existing=await findVerifiedFile(input,kind,files,ports);
 if(existing.status==='verified'){
  // Only the exact Intelligence source can be reclassified. User attachments
  // and all other PDF plans keep their own roles and descriptions.
  const row=files.find(f=>f.id===existing.fileId);
  if(kind==='pdf'&&row?.file_type==='plan'){
   const update=await ports.updateQuoteFile?.(row.id,input.companyId,{file_type:'supporting',description});
   if(!update||update.error)return {status:'failed',error:'Could not retain the legacy PDF as a supporting document.'};
  }
  return existing;
 }
 const up=await ports.uploadObject(path,file.bytes,mime);
 if(up.error){
  const reread=await findVerifiedFile(input,kind,await ports.findQuoteFiles(input.quoteId,input.companyId),ports);
  return reread.status==='verified'?reread:{status:'failed',error:'Drawing upload failed. Retry the drawing copy.'};
 }
 // An exact metadata row may already exist for a missing object. Its quota
 // was charged when registered, so verify the restored object directly.
 const row=files.find(f=>f.storage_path===path);
 if(!row){
  try{
   const metadata=await ports.finaliseUpload({companyId:input.companyId,bucket:BUCKETS.QUOTE_DOCUMENTS,storagePath:path});
   if(metadata.mime!==mime||metadata.size!==file.bytes.length)throw Error('Stored drawing metadata changed.');
   const thumbPath=kind==='image'?await ports.renderAndUploadThumbnail?.(path,file.bytes,mime).catch(()=>null):null;
   const inserted=await ports.insertQuoteFile({
    company_id:input.companyId,quote_id:input.quoteId,file_name:file.name.slice(0,250),
    file_size:metadata.size,file_type:fileType,mime_type:mime,storage_path:path,
    ...(thumbPath?{thumb_path:thumbPath}:{}),uploaded_by:input.userId,description,
   });
   if('error' in inserted)throw Error('Drawing metadata could not be saved.');
  }catch(err){
   // A lost insert response can mean the row already committed. Never clean
   // up a registered object, even when the earlier metadata read was empty.
   const after=await ports.findQuoteFiles(input.quoteId,input.companyId);
   if(after.some(f=>f.storage_path===path))return findVerifiedFile(input,kind,after,ports);
   await ports.removeStorageObject(path).catch(()=>{});
   return {status:'failed',error:err instanceof Error?err.message:'Drawing finalisation failed.'};
  }
 }
 const verified=await findVerifiedFile(input,kind,await ports.findQuoteFiles(input.quoteId,input.companyId),ports);
 return verified.status==='verified'?verified:{status:'failed',error:'Retained drawing could not be verified. Retry drawing copy.'};
}

/** Server-generated paths bind the source and selected page to the exact
 * retained bytes. Browser uploads are staged separately and never registered
 * directly as quote attachments. */
export async function retainWorkspaceDrawings(input:RetainDrawingsInput,ports:QuoteFileRetentionPorts):Promise<DrawingRetentionStatus>{
 const selection=input.planSelection;
 const sourceKind=selection?.sourceKind??(input.sourcePdf?'pdf':input.planImage?'image':'none');
 const identity={
  companyId:input.companyId,userId:input.userId,quoteId:input.quoteId,sourceKind,
  sourceHash:selection?.sourceHash??input.sourcePdf?.hash??input.planImage?.hash,
  selectedPage:selection?.page??input.planImage?.page??1,
  imageHash:selection?.imageHash??input.planImage?.hash,
  coordinateBasis:selection?.coordinateBasis,
 } satisfies DrawingIdentity&{userId:string};
 const na:DrawingRetentionFileStatus={status:'not-applicable'};
 if(sourceKind==='none')return retentionResult(identity,na,na);
 try{
  const files=await ports.findQuoteFiles(input.quoteId,input.companyId);
  const pdf=sourceKind!=='pdf'?na:input.sourcePdf
   ?await retainFile(identity,'pdf',input.sourcePdf,formatSupportingPdfDescription(selection),files,ports)
   :await findVerifiedFile(identity,'pdf',files,ports);
  const image=input.planImage;
  if(image&&(image.page!==identity.selectedPage||sourceKind==='image'&&image.hash!==identity.sourceHash)){
   return retentionResult(identity,{status:'failed',error:'Plan image does not match the selected drawing.'},pdf);
  }
  const plan=image
   ?await retainFile(identity,'image',image,formatPlanFileDescription(selection,image.width,image.height),files,ports)
   :await findVerifiedFile(identity,'image',files,ports);
  if(image&&plan.status==='verified'){
   plan.width=image.width;
   plan.height=image.height;
  }
  return retentionResult(identity,plan,pdf);
 }catch{
  return retentionResult(identity,{status:'failed',error:'Could not verify retained files. Retry drawing copy.'},sourceKind==='pdf'?{status:'failed'}:na);
 }
}

/** Linked deletion requires a separately approved atomic unlink contract.
 * The foreign key also prevents a link created after the preflight check
 * from racing the revision-scoped job delete. */
export async function deleteIntelligenceJobSafely(
 input:{jobId:string;companyId:string;userId:string;revision:number},
 ports:{
  findLinkedWorkspace:(jobId:string,companyId:string)=>Promise<{quoteId:string|null}|null>;
  deleteJobRow:(jobId:string,companyId:string,userId:string,revision:number)=>Promise<{deleted:boolean}>;
  removeIntelligenceStorage:()=>Promise<void>;
 },
):Promise<{deletedJobId:string}>{
 if(await ports.findLinkedWorkspace(input.jobId,input.companyId)){
  throw Error('This Intelligence job has a linked workspace. Archive the job to hide it from your active list.');
 }
 const result=await ports.deleteJobRow(input.jobId,input.companyId,input.userId,input.revision);
 if(!result.deleted)throw Error('Job changed or could not be deleted. Refresh the job list.');
 await ports.removeIntelligenceStorage().catch(()=>{});
 return {deletedJobId:input.jobId};
}

// ============================================================================
// Verified Transfer State & Legacy Placeholder Protection
// ============================================================================

export type QuoteComponentSnapshot={
 id:string;
 quote_id:string;
 component_library_id:string|null;
 name:string;
 material_rate:number|string|null;
 labour_rate:number|string|null;
 final_quantity:number|string|null;
 priced_quantity?:number|string|null;
 is_customer_visible:boolean|null;
 measurement_import_line_id:string|null;
 sort_order?:number|null;
 calc_audit:unknown;
};

export type QuoteComponentEntrySnapshot={
 id:string;
 quote_component_id:string;
 raw_value:number|string;
 value_after_waste:number|string;
 sort_order:number;
 entry_inputs:unknown;
};

/** Legacy rows have no immutable measurement snapshot. They must remain in
 * the native draft for manual review, even when their old markers survive. */
function isUntouchedIntelligencePlaceholder(c:QuoteComponentSnapshot):boolean{
 const audit=c.calc_audit as Record<string,unknown>|null;
 return audit?.intelligenceUnpriced===true&&audit.transferVersion===1&&typeof audit.requirement==='string'
  &&c.id===transferId('component',c.quote_id,audit.requirement)
  &&c.component_library_id===null&&c.measurement_import_line_id===null
  &&Number(c.material_rate)===0&&Number(c.labour_rate)===0&&c.is_customer_visible===false
  &&c.name.endsWith('(Needs pricing)')&&Number(c.final_quantity)===audit.expectedTotal;
}

export function classifyLinkedWorkspaceState(
 components:readonly QuoteComponentSnapshot[],
 importedComponents:ReadonlySet<string>,
 expectedPricedCount:number,
){
 let importedLineCount=0,unpricedPlaceholderCount=0,userEditedComponentCount=0;
 for(const c of components){
  if(c.measurement_import_line_id&&importedComponents.has(c.id))importedLineCount++;
  else if(isUntouchedIntelligencePlaceholder(c))unpricedPlaceholderCount++;
  else userEditedComponentCount++;
 }
 return {
  componentCount:components.length,importedLineCount,unpricedPlaceholderCount,userEditedComponentCount,
  pricedTransferComplete:expectedPricedCount>0&&importedLineCount===expectedPricedCount,
 };
}

// ============================================================================
// Reconciled, Atomic/Safely-Resumable Unpriced Measurement Transfer (>200 rows)
// ============================================================================

export type ReconciledUnpricedComponentPlan={
 requirement:string;
 label:string;
 componentType:'main'|'extra';
 measurementType:'area'|'lineal'|'count';
 unit:'m2'|'m'|'each';
 basis:string;
 finalQuantity:number;
 entries:Array<{
  sortOrder:number;
  rawValue:number;
  valueAfterWaste:number;
  label:string;
  entryInputs:Json;
 }>;
};

function buildFallbackGroup(
 roof:CanonicalRoof,
 req:{id:string;label:string;quantity:{value:number|null;unit:'m2'|'m'|'each';basis:string;features:string[]}},
):ResolvedMeasurementGroup[]{
 const q=req.quantity;
 const features:SourceMeasurement[]=[];
 if(q.unit==='m2'){
  for(const fid of q.features){
   const face=roof.faces.find(f=>f.id===fid);
   const val=q.basis==='modelled-net-surface'?face?.net:(face?.gross??face?.projected);
   if(val&&Number.isFinite(val)&&val>0){
    features.push({id:fid,label:`${req.label} · ${fid}`,kind:'face',sourceRefs:[...(face?.sourceRefs??[`${roof.locator}: ${fid}`])],faces:[fid],projected:face?.projected??null,physical:val,unit:'m2',basis:q.basis as SourceMeasurement['basis']});
   }
  }
 }else if(q.unit==='m'){
  for(const eid of q.features){
   const edge=roof.edges.find(e=>e.id===eid);
   const val=edge?.physical??edge?.projected;
   if(val&&Number.isFinite(val)&&val>0){
    features.push({id:eid,label:`${req.label} · ${eid}`,kind:edge?.kind??'edge',sourceRefs:[`${roof.locator}: ${eid}`],faces:[...(edge?.faces??[])],projected:edge?.projected??null,physical:val,unit:'m',basis:q.basis as SourceMeasurement['basis']});
   }
  }
 }else{
  const count=q.value??0;
  if(Number.isSafeInteger(count)&&count===q.features.length){
   for(const cid of q.features){
    features.push({id:cid,label:`${req.label} · ${cid}`,kind:'count',sourceRefs:[`${roof.locator}: ${cid}`],faces:[],projected:null,physical:1,unit:'each',basis:q.basis as SourceMeasurement['basis']});
   }
  }
 }
 if(!features.length&&q.value&&q.value>0){
  features.push({id:q.features[0]??req.id,label:req.label,kind:q.unit==='each'?'count':q.unit==='m2'?'face':'edge',sourceRefs:[`${roof.locator}: ${req.id}`],faces:[],projected:null,physical:q.value,unit:q.unit,basis:q.basis as SourceMeasurement['basis']});
 }
 return features.map((f,idx)=>({
  id:`auto-${req.id}-${idx}`,
  requirement:req.id as ResolvedMeasurementGroup['requirement'],
  label:f.label,
  featureIds:[f.id],
  allowanceBasis:'per-feature',
  automatic:true,
  features:[f],
  projected:f.projected,
  physical:f.physical,
  unit:f.unit,
  basis:f.basis,
 }));
}

/** Reuse measurementReview + calculateSourceMeasurement + reconcileSourceStorage
 * so every single source entry (including >200 entries) is retained and sums
 * EXACTLY to finalQuantity at QuoteCore+'s 4-decimal storage precision. */
export function buildReconciledUnpricedPlans(
 roof:CanonicalRoof,
 state:State,
 pricedRequirements:ReadonlySet<string>,
):ReconciledUnpricedComponentPlan[]{
 const requested=requestedRequirements(state.scope);
 const rows=requirementReview(roof,state.roofScopeHistory).filter(r=>{
  if(r.applicability==='excluded'||pricedRequirements.has(r.id))return false;
  if(requested.size>0&&!requested.has(r.id)&&r.applicability!=='applicable')return false;
  return r.quantity?.value!==null&&r.quantity?.value!==undefined&&Number.isFinite(r.quantity.value)&&r.quantity.value>0&&r.quantity.features.length>0;
 });
 if(!rows.length)return [];
 const reviewed=measurementReview(roof,state.measurementGroups);
 const plans:ReconciledUnpricedComponentPlan[]=[];
 for(const row of rows){
  const q=row.quantity!;
  const measurementType:ReconciledUnpricedComponentPlan['measurementType']=q.unit==='m2'?'area':q.unit==='each'?'count':'lineal';
  const componentType:ReconciledUnpricedComponentPlan['componentType']=MAIN_REQUIREMENTS.has(row.id)?'main':'extra';
  const reviewedReq=reviewed.requirements.find(r=>r.id===row.id);
  const groups=reviewedReq&&reviewedReq.groups.length?reviewedReq.groups:buildFallbackGroup(roof,{id:row.id,label:row.label,quantity:q});
  const syntheticLibrary={
   measurement_type:measurementType,
   default_waste_type:'none',
   default_waste_percent:0,
   default_waste_fixed:0,
  };
  const calculated:SourceCalculatedEntry[]=groups.map((g,sortOrder)=>calculateSourceMeasurement({
   quantity:g.physical,
   unit:g.unit,
   measurement:{
    version:1,
    sourceHash:roof.sourceHash,
    sourceFingerprint:roof.inputFingerprint,
    requirement:row.id,
    groupId:g.id,
    label:g.label.slice(0,120),
    allowanceBasis:g.allowanceBasis,
    originals:g.features,
   },
  },syntheticLibrary,sortOrder));
  const reconciled=reconcileSourceStorage(calculated);
  const finalQuantity=sumStoredMeasurements(reconciled.map(e=>e.afterWaste));
  const exactExpected=storageNumber(groups.reduce((n,g)=>n+g.physical,0));
  if(Math.abs(finalQuantity-exactExpected)>0.0001+1e-9){
   throw Error(`Measured entries for ${row.label} did not reconcile to total (${finalQuantity} vs ${exactExpected}).`);
  }
  plans.push({
   requirement:row.id,
   label:row.label,
   componentType,
   measurementType,
   unit:q.unit,
   basis:q.basis,
   finalQuantity,
   entries:reconciled.map((e,idx)=>({
    sortOrder:idx,
    rawValue:e.rawValue,
    valueAfterWaste:e.afterWaste,
    label:groups[idx].label,
    entryInputs:asJson({...e.entryInputs,note:groups[idx].label,intelligenceUnpriced:true}),
   })),
  });
 }
 return plans;
}

export type UnpricedSyncPorts={
 readComponents:(quoteId:string)=>Promise<QuoteComponentSnapshot[]>;
 readEntries:(componentId:string)=>Promise<QuoteComponentEntrySnapshot[]>;
 insertComponent:(row:{
  id:string;quote_id:string;component_library_id:null;name:string;component_type:'main'|'extra';
  measurement_type:'area'|'lineal'|'count';input_mode:'final';
  material_rate:0;labour_rate:0;material_cost:0;labour_cost:0;
  waste_type:'none';waste_percent:0;waste_fixed:0;pitch_type:'none';calc_pitch_degrees:0;
  final_quantity:number;priced_quantity:number;sort_order:number;
  is_customer_visible:false;calc_audit:Json;
 })=>Promise<{error?:string|null}>;
 insertEntriesBatch:(rows:Array<{id:string;quote_component_id:string;raw_value:number;value_after_waste:number;pitch_degrees:null;sort_order:number;entry_inputs:Json}>)=>Promise<{error?:string|null}>;
};

export type UnpricedSyncResult={
 added:number;
 verified:number;
 skippedUserEdited:number;
 failed:Array<{requirement:string;error:string}>;
};

type UnpricedSyncInput={
 quoteId:string;
 job:{id:string;revision:number;state:State};
 roof:CanonicalRoof;
 pricedRequirements:ReadonlySet<string>;
 planSelection?:PlanSelectionBasis;
};

function transferId(kind:'component'|'entry',parentId:string,key:string|number){
 const hash=digest({namespace:'qc.intelligence.measured.v1',kind,parentId,key});
 return `${hash.slice(0,8)}-${hash.slice(8,12)}-8${hash.slice(13,16)}-a${hash.slice(17,20)}-${hash.slice(20,32)}`;
}

function expectedComponent(input:UnpricedSyncInput,plan:ReconciledUnpricedComponentPlan,sortOrder:number):Parameters<UnpricedSyncPorts['insertComponent']>[0]{
 return {
  id:transferId('component',input.quoteId,plan.requirement),
  quote_id:input.quoteId,
  component_library_id:null,
  name:`${plan.label} (Needs pricing)`,
  component_type:plan.componentType,measurement_type:plan.measurementType,input_mode:'final',
  material_rate:0,labour_rate:0,material_cost:0,labour_cost:0,
  waste_type:'none',waste_percent:0,waste_fixed:0,pitch_type:'none',calc_pitch_degrees:0,
  final_quantity:plan.finalQuantity,priced_quantity:plan.finalQuantity,sort_order:sortOrder,
  is_customer_visible:false,
  calc_audit:asJson({
   intelligenceUnpriced:true,transferVersion:1,requirement:plan.requirement,
   expectedEntryCount:plan.entries.length,expectedTotal:plan.finalQuantity,
   sourceHash:input.roof.sourceHash,sourceFingerprint:input.roof.inputFingerprint,
   jobId:input.job.id,jobRevision:input.job.revision,basis:plan.basis,unit:plan.unit,
   entryFingerprint:digest(plan.entries.map(entry=>digest(entry))),
   ...(input.planSelection?{planSelection:input.planSelection}:{}),
  }),
 };
}

function matchesComponent(actual:QuoteComponentSnapshot,expected:ReturnType<typeof expectedComponent>){
 return actual.id===expected.id&&actual.quote_id===expected.quote_id&&actual.name===expected.name
  &&isUntouchedIntelligencePlaceholder(actual)
  &&Number(actual.final_quantity)===expected.final_quantity&&Number(actual.priced_quantity)===expected.priced_quantity
  &&canonicalJson(actual.calc_audit)===canonicalJson(expected.calc_audit);
}

function entriesMatch(componentId:string,plan:ReconciledUnpricedComponentPlan,rows:QuoteComponentEntrySnapshot[]){
 // Each successful bulk insert is an atomic, contiguous batch. A gap or a
 // partial batch means the native entries were subsequently changed.
 if(rows.length<plan.entries.length&&rows.length%UNPRICED_ENTRY_BATCH_SIZE!==0)return false;
 for(const [index,row] of rows.entries()){
  const expected=plan.entries[index];
  if(!expected||row.sort_order!==index||row.quote_component_id!==componentId
   ||row.id!==transferId('entry',componentId,row.sort_order)
   ||Number(row.raw_value)!==expected.rawValue||Number(row.value_after_waste)!==expected.valueAfterWaste
   ||canonicalJson(row.entry_inputs)!==canonicalJson(expected.entryInputs))return false;
 }
 return true;
}

function matchingRequirement(rows:QuoteComponentSnapshot[],expected:ReturnType<typeof expectedComponent>,requirement:string){
 return rows.filter(row=>{
  const audit=row.calc_audit as Record<string,unknown>|null;
  return row.id===expected.id||(audit?.intelligenceUnpriced===true&&audit.requirement===requirement);
 });
}

/** Deterministic database primary keys serialize competing inserts. Never
 * upsert a native row. Re-read conflicts and adopt only the same snapshot. */
export async function syncUnpricedMeasuredComponentsWithPorts(
 input:UnpricedSyncInput,
 ports:UnpricedSyncPorts,
 verifyOnly=false,
):Promise<UnpricedSyncResult>{
 const plans=buildReconciledUnpricedPlans(input.roof,input.job.state,input.pricedRequirements);
 const result:UnpricedSyncResult={added:0,verified:0,skippedUserEdited:0,failed:[]};
 if(!plans.length)return result;
 const existing=await ports.readComponents(input.quoteId);
 let maxSort=existing.reduce((max,c)=>Math.max(max,c.sort_order??0),0);
 for(const plan of plans){
  const expected=expectedComponent(input,plan,++maxSort);
  const fail=(error:string)=>result.failed.push({requirement:plan.requirement,error});
  let matches=matchingRequirement(existing,expected,plan.requirement);
  let added=false;
  if(!matches.length&&!verifyOnly){
   const inserted=await ports.insertComponent(expected);
   added=!inserted.error;
   matches=matchingRequirement(await ports.readComponents(input.quoteId),expected,plan.requirement);
  }
  if(!matches.length){
   fail('The measured component has not been transferred.');
   continue;
  }
  if(matches.length!==1||!matchesComponent(matches[0],expected)){
   result.skippedUserEdited++;
   fail('The saved component has changed. Review its measurements in Job Space.');
   continue;
  }
  const before=await ports.readEntries(expected.id);
  if(!entriesMatch(expected.id,plan,before)){
   result.skippedUserEdited++;
   fail('The saved entries have changed. Review their values in Job Space.');
   continue;
  }
  const missing=plan.entries.slice(before.length);
  if(!verifyOnly){
   for(let offset=0;offset<missing.length;offset+=UNPRICED_ENTRY_BATCH_SIZE){
    const chunk=missing.slice(offset,offset+UNPRICED_ENTRY_BATCH_SIZE).map(entry=>({
     id:transferId('entry',expected.id,entry.sortOrder),quote_component_id:expected.id,
     raw_value:entry.rawValue,value_after_waste:entry.valueAfterWaste,pitch_degrees:null,
     sort_order:entry.sortOrder,entry_inputs:entry.entryInputs,
    }));
    const inserted=await ports.insertEntriesBatch(chunk);
    if(inserted.error){
     const raced=await ports.readEntries(expected.id);
     if(!entriesMatch(expected.id,plan,raced)||!chunk.every(row=>raced.some(e=>e.id===row.id)))break;
    }else added=true;
   }
  }
  const [parents,entries]=verifyOnly?[matches,before]:await Promise.all([
   ports.readComponents(input.quoteId).then(rows=>matchingRequirement(rows,expected,plan.requirement)),
   ports.readEntries(expected.id),
  ]);
  if(parents.length!==1||!matchesComponent(parents[0],expected)
   ||entries.length!==plan.entries.length||!entriesMatch(expected.id,plan,entries)
   ||sumStoredMeasurements(entries.map(e=>storageNumber(Number(e.value_after_waste))))!==Number(parents[0].final_quantity)){
   fail('The saved component and its measurement entries could not be reconciled.');
   continue;
  }
  result.verified++;
  if(added)result.added++;
 }
 return result;
}
