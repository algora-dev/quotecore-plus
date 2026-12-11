import {randomUUID} from 'node:crypto';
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
 verifyStorageObject:(storagePath:string)=>Promise<{exists:boolean;size?:number;mime?:string}>;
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

const isImageMime=(mime:string|null|undefined)=>!!mime&&mime.startsWith('image/')&&mime!=='image/svg+xml';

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
 const page=doc?.page??state.pdfNativePage??state.plan?.page??agent?.page??1;
 const readyImage=(state.plan?.page===page?{hash:state.plan.hash,width:state.plan.width,height:state.plan.height,renderFrame:state.plan.renderFrame}:undefined)
  ??(state.pageImages??[]).find(img=>img.sourceHash===source.hash&&img.page===page&&img.status==='ready'&&img.plan)?.plan;
 if(doc){
  const rotation:0|90|180|270=0;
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

async function persistAndVerifyQuoteFile(
 input:{
  companyId:string;
  userId:string;
  quoteId:string;
  storagePath:string;
  bytes:Buffer;
  contentType:string;
  fileName:string;
  fileType:'plan'|'supporting';
  description:string;
  existingFiles:RetainedQuoteFileRow[];
 },
 ports:QuoteFileRetentionPorts,
):Promise<DrawingRetentionFileStatus>{
 const existing=input.existingFiles.find(f=>f.storage_path===input.storagePath&&f.file_type===input.fileType);
 if(existing){
  const check=await ports.verifyStorageObject(existing.storage_path);
  if(check.exists&&(check.size??existing.file_size)>0){
   return {status:'verified',storagePath:existing.storage_path,fileId:existing.id};
  }
 }
 // 1. Upload bytes into QUOTE_DOCUMENTS
 const up=await ports.uploadObject(input.storagePath,input.bytes,input.contentType);
 if(up.error){
  return {status:'failed',storagePath:input.storagePath,error:`Storage upload failed: ${up.error}`};
 }
 // 2. Run canonical native finaliser (enforces quota + reserves custom-setup storage hold!)
 let finalised:{size:number;mime:string};
 try{
  finalised=await ports.finaliseUpload({companyId:input.companyId,bucket:BUCKETS.QUOTE_DOCUMENTS,storagePath:input.storagePath});
 }catch(err){
  await ports.removeStorageObject(input.storagePath).catch(()=>{});
  const message=err instanceof Error?err.message:'Upload finalisation failed';
  return {status:'failed',storagePath:input.storagePath,error:message};
 }
 // 3. Optional thumbnail for image plans (non-fatal)
 let thumbPath:string|null=null;
 if(input.fileType==='plan'&&isImageMime(finalised.mime)&&ports.renderAndUploadThumbnail){
  try{thumbPath=await ports.renderAndUploadThumbnail(input.storagePath,input.bytes,finalised.mime);}catch{thumbPath=null;}
 }
 // 4. Insert quote_files metadata row (or reuse if exact path already exists under another file_type)
 const samePathRow=input.existingFiles.find(f=>f.storage_path===input.storagePath);
 let fileId:string;
 if(samePathRow&&ports.updateQuoteFile){
  const upd=await ports.updateQuoteFile(samePathRow.id,input.companyId,{file_type:input.fileType,description:input.description});
  if(upd.error){
   return {status:'failed',storagePath:input.storagePath,error:`Metadata update failed: ${upd.error}`};
  }
  fileId=samePathRow.id;
 }else{
  const inserted=await ports.insertQuoteFile({
   company_id:input.companyId,
   quote_id:input.quoteId,
   file_name:input.fileName.slice(0,250),
   file_size:finalised.size,
   file_type:input.fileType,
   mime_type:finalised.mime,
   storage_path:input.storagePath,
   ...(thumbPath?{thumb_path:thumbPath}:{}),
   uploaded_by:input.userId,
   description:input.description,
  });
  if('error' in inserted){
   await ports.removeStorageObject(input.storagePath).catch(()=>{});
   return {status:'failed',storagePath:input.storagePath,error:`Metadata save failed: ${inserted.error}`};
  }
  fileId=inserted.id;
 }
 // 5. Independent readback verification of both metadata row and storage object
 const afterFiles=await ports.findQuoteFiles(input.quoteId,input.companyId);
 const verifiedRow=afterFiles.find(f=>f.id===fileId&&f.storage_path===input.storagePath&&f.file_type===input.fileType);
 const verifiedObject=await ports.verifyStorageObject(input.storagePath);
 if(!verifiedRow||!verifiedObject.exists||(verifiedObject.size??verifiedRow.file_size)<=0){
  return {status:'failed',storagePath:input.storagePath,error:'Retained drawing could not be verified after upload. Retry drawing copy.'};
 }
 return {status:'verified',storagePath:verifiedRow.storage_path,fileId:verifiedRow.id};
}

/** Retain the original PDF (supporting) and selected-page PNG (plan) in QUOTE_DOCUMENTS
 * through the canonical upload finaliser with verified readback. Never swallows errors. */
export async function retainWorkspaceDrawings(input:RetainDrawingsInput,ports:QuoteFileRetentionPorts):Promise<DrawingRetentionStatus>{
 const selectedPage=input.planSelection?.page??input.planImage?.page??1;
 const coordinateBasis=input.planSelection?.coordinateBasis;
 let existingFiles:RetainedQuoteFileRow[];
 try{
  existingFiles=await ports.findQuoteFiles(input.quoteId,input.companyId);
 }catch(err){
  const msg=err instanceof Error?err.message:'Could not inspect quote files';
  return {
   status:'failed',retryable:true,selectedPage,coordinateBasis,
   planImage:{status:'failed',error:msg},
   sourcePdf:{status:input.sourcePdf?'failed':'not-applicable',...(input.sourcePdf?{error:msg}:{})},
   error:msg,
  };
 }

 // If a legacy handoff stored a raw PDF with file_type='plan', reclassify it to
 // 'supporting' so Digital Takeoff's first-'plan' query always picks the PNG image.
 if(ports.updateQuoteFile){
  const legacyPdfPlans=existingFiles.filter(f=>f.file_type==='plan'&&(f.mime_type==='application/pdf'||f.storage_path.toLowerCase().endsWith('.pdf')));
  for(const legacy of legacyPdfPlans){
   const check=await ports.verifyStorageObject(legacy.storage_path);
   if(check.exists){
    const upd=await ports.updateQuoteFile(legacy.id,input.companyId,{file_type:'supporting',description:formatSupportingPdfDescription(input.planSelection)});
    if(!upd.error)legacy.file_type='supporting';
   }
  }
 }

 // 1. Retain original PDF as a supporting file on the quote (when source is PDF)
 let sourcePdfStatus:DrawingRetentionFileStatus={status:'not-applicable'};
 if(input.sourcePdf&&input.sourcePdf.bytes.length>0){
  const pdfPath=`${input.companyId}/${input.quoteId}/intelligence-source-${input.sourcePdf.hash.slice(0,16)}.pdf`;
  // Reuse verified legacy PDF row if already moved to supporting
  const legacyMoved=existingFiles.find(f=>f.file_type==='supporting'&&(f.storage_path===pdfPath||f.storage_path.endsWith(`-${input.sourcePdf!.hash.slice(0,16)}.pdf`)));
  if(legacyMoved){
   const check=await ports.verifyStorageObject(legacyMoved.storage_path);
   if(check.exists&&(check.size??legacyMoved.file_size)>0){
    sourcePdfStatus={status:'verified',storagePath:legacyMoved.storage_path,fileId:legacyMoved.id};
   }
  }
  if(sourcePdfStatus.status!=='verified'){
   sourcePdfStatus=await persistAndVerifyQuoteFile({
    companyId:input.companyId,userId:input.userId,quoteId:input.quoteId,
    storagePath:pdfPath,bytes:input.sourcePdf.bytes,contentType:'application/pdf',
    fileName:input.sourcePdf.name,fileType:'supporting',
    description:formatSupportingPdfDescription(input.planSelection),
    existingFiles,
   },ports);
  }
 }

 // 2. Retain selected plan page PNG as file_type='plan' for Digital Takeoff
 let planImageStatus:DrawingRetentionFileStatus={status:'not-applicable'};
 if(input.planImage&&input.planImage.bytes.length>0){
  const imgPath=`${input.companyId}/${input.quoteId}/intelligence-plan-p${input.planImage.page}-${input.planImage.hash.slice(0,16)}.png`;
  const refreshedFiles=await ports.findQuoteFiles(input.quoteId,input.companyId).catch(()=>existingFiles);
  planImageStatus=await persistAndVerifyQuoteFile({
   companyId:input.companyId,userId:input.userId,quoteId:input.quoteId,
   storagePath:imgPath,bytes:input.planImage.bytes,contentType:'image/png',
   fileName:input.planImage.name,fileType:'plan',
   description:formatPlanFileDescription(input.planSelection,input.planImage.width,input.planImage.height),
   existingFiles:refreshedFiles,
  },ports);
  if(planImageStatus.status==='verified'){
   planImageStatus={...planImageStatus,...(input.planImage.width?{width:input.planImage.width}:{}),...(input.planImage.height?{height:input.planImage.height}:{})};
  }
 }else if(input.sourcePdf||input.planSelection?.sourceKind==='pdf'){
  // Check whether a verified image plan for this selected page is already attached on the quote
  const refreshedFiles=await ports.findQuoteFiles(input.quoteId,input.companyId).catch(()=>existingFiles);
  const existingImgPlan=refreshedFiles.find(f=>f.file_type==='plan'&&isImageMime(f.mime_type));
  if(existingImgPlan){
   const check=await ports.verifyStorageObject(existingImgPlan.storage_path);
   if(check.exists&&(check.size??existingImgPlan.file_size)>0){
    planImageStatus={status:'verified',storagePath:existingImgPlan.storage_path,fileId:existingImgPlan.id};
   }else{
    planImageStatus={status:'needs-render'};
   }
  }else{
   planImageStatus={status:'needs-render'};
  }
 }

 const failedError=planImageStatus.error??sourcePdfStatus.error;
 if(planImageStatus.status==='failed'||sourcePdfStatus.status==='failed'){
  return {
   status:'failed',retryable:true,selectedPage,coordinateBasis,
   planImage:planImageStatus,sourcePdf:sourcePdfStatus,
   error:failedError??'Drawing could not be retained on the Job Space. Retry to copy it.',
  };
 }
 if(planImageStatus.status==='needs-render'){
  return {
   status:'needs-plan-image',retryable:true,selectedPage,coordinateBasis,
   planImage:planImageStatus,sourcePdf:sourcePdfStatus,
  };
 }
 return {
  status:'verified',retryable:false,selectedPage,coordinateBasis,
  planImage:planImageStatus,sourcePdf:sourcePdfStatus,
 };
}

/** Finalise and verify a client-uploaded rendered PNG plan page on an existing quote. */
export async function commitUploadedPlanImage(
 input:{
  companyId:string;
  userId:string;
  quoteId:string;
  storagePath:string;
  fileName:string;
  bytes:Buffer;
  width:number;
  height:number;
  planSelection?:PlanSelectionBasis;
 },
 ports:QuoteFileRetentionPorts,
):Promise<DrawingRetentionFileStatus>{
 const existingFiles=await ports.findQuoteFiles(input.quoteId,input.companyId);
 // Reclassify any legacy PDF plan row so the new PNG becomes the Takeoff plan.
 if(ports.updateQuoteFile){
  for(const legacy of existingFiles.filter(f=>f.file_type==='plan'&&(f.mime_type==='application/pdf'||f.storage_path.toLowerCase().endsWith('.pdf')))){
   await ports.updateQuoteFile(legacy.id,input.companyId,{file_type:'supporting',description:formatSupportingPdfDescription(input.planSelection)});
  }
 }
 let finalised:{size:number;mime:string};
 try{
  finalised=await ports.finaliseUpload({companyId:input.companyId,bucket:BUCKETS.QUOTE_DOCUMENTS,storagePath:input.storagePath});
 }catch(err){
  return {status:'failed',storagePath:input.storagePath,error:err instanceof Error?err.message:'Plan image finalisation failed'};
 }
 let thumbPath:string|null=null;
 if(isImageMime(finalised.mime)&&ports.renderAndUploadThumbnail){
  try{thumbPath=await ports.renderAndUploadThumbnail(input.storagePath,input.bytes,finalised.mime);}catch{thumbPath=null;}
 }
 const inserted=await ports.insertQuoteFile({
  company_id:input.companyId,
  quote_id:input.quoteId,
  file_name:input.fileName.slice(0,250),
  file_size:finalised.size,
  file_type:'plan',
  mime_type:finalised.mime,
  storage_path:input.storagePath,
  ...(thumbPath?{thumb_path:thumbPath}:{}),
  uploaded_by:input.userId,
  description:formatPlanFileDescription(input.planSelection,input.width,input.height),
 });
 if('error' in inserted){
  await ports.removeStorageObject(input.storagePath).catch(()=>{});
  return {status:'failed',storagePath:input.storagePath,error:`Plan metadata save failed: ${inserted.error}`};
 }
 const afterFiles=await ports.findQuoteFiles(input.quoteId,input.companyId);
 const verifiedRow=afterFiles.find(f=>f.id===inserted.id&&f.storage_path===input.storagePath&&f.file_type==='plan');
 const verifiedObject=await ports.verifyStorageObject(input.storagePath);
 if(!verifiedRow||!verifiedObject.exists||(verifiedObject.size??verifiedRow.file_size)<=0){
  return {status:'failed',storagePath:input.storagePath,error:'Rendered plan image could not be verified after upload.'};
 }
 return {status:'verified',storagePath:verifiedRow.storage_path,fileId:verifiedRow.id,width:input.width,height:input.height};
}

/** Verify whether a linked quote currently holds a verified copy of the Intelligence job's drawing(s). */
export async function verifyQuoteDrawingRetention(
 input:{
  companyId:string;
  quoteId:string;
  sourceKind:'pdf'|'image'|'model'|'none';
  sourceHash?:string|null;
  selectedPage?:number;
  coordinateBasis?:PlanCoordinateBasis;
 },
 ports:Pick<QuoteFileRetentionPorts,'findQuoteFiles'|'verifyStorageObject'>,
):Promise<DrawingRetentionStatus>{
 const selectedPage=input.selectedPage??1;
 if(input.sourceKind==='none'||input.sourceKind==='model'){
  return {
   status:'verified',retryable:false,selectedPage,coordinateBasis:input.coordinateBasis,
   planImage:{status:'not-applicable'},sourcePdf:{status:'not-applicable'},
  };
 }
 const files=await ports.findQuoteFiles(input.quoteId,input.companyId);
 let planImage:DrawingRetentionFileStatus={status:'not-applicable'};
 let sourcePdf:DrawingRetentionFileStatus={status:'not-applicable'};

 const imagePlan=files.find(f=>f.file_type==='plan'&&isImageMime(f.mime_type));
 if(imagePlan){
  const check=await ports.verifyStorageObject(imagePlan.storage_path);
  planImage=check.exists&&(check.size??imagePlan.file_size)>0
   ?{status:'verified',storagePath:imagePlan.storage_path,fileId:imagePlan.id}
   :{status:'failed',storagePath:imagePlan.storage_path,fileId:imagePlan.id,error:'Plan image object is missing from storage.'};
 }else{
  planImage=input.sourceKind==='pdf'?{status:'needs-render'}:{status:'failed',error:'Retained plan image is missing from the linked Job Space.'};
 }

 if(input.sourceKind==='pdf'){
  const pdfRows=files.filter(f=>f.mime_type==='application/pdf'||f.storage_path.toLowerCase().endsWith('.pdf'));
  const matchingPdf=(input.sourceHash?pdfRows.find(f=>f.storage_path.includes(input.sourceHash!.slice(0,16))||(f.description??'').includes(input.sourceHash!.slice(0,12))):undefined)??pdfRows[0];
  if(matchingPdf){
   const check=await ports.verifyStorageObject(matchingPdf.storage_path);
   sourcePdf=check.exists&&(check.size??matchingPdf.file_size)>0
    ?{status:'verified',storagePath:matchingPdf.storage_path,fileId:matchingPdf.id}
    :{status:'failed',storagePath:matchingPdf.storage_path,fileId:matchingPdf.id,error:'Original PDF copy is missing from storage.'};
  }else{
   sourcePdf={status:'failed',error:'Original PDF copy is missing from the linked Job Space.'};
  }
 }

 if(planImage.status==='failed'||sourcePdf.status==='failed'){
  return {
   status:'failed',retryable:true,selectedPage,coordinateBasis:input.coordinateBasis,
   planImage,sourcePdf,error:planImage.error??sourcePdf.error,
  };
 }
 if(planImage.status==='needs-render'){
  return {status:'needs-plan-image',retryable:true,selectedPage,coordinateBasis:input.coordinateBasis,planImage,sourcePdf};
 }
 return {status:'verified',retryable:false,selectedPage,coordinateBasis:input.coordinateBasis,planImage,sourcePdf};
}

// ============================================================================
// Linked-job deletion guard (protects sole accessible drawing & never wipes
// storage before DB deletion succeeds)
// ============================================================================

export type LinkedJobDeletionPorts={
 findLinkedWorkspace:(jobId:string,companyId:string)=>Promise<{quoteId:string|null}|null>;
 verifyDrawingRetention:(quoteId:string)=>Promise<DrawingRetentionStatus>;
 unlinkWorkspace:(jobId:string,companyId:string)=>Promise<{error?:string|null}>;
 deleteJobRow:(jobId:string,companyId:string,userId:string)=>Promise<{error?:string|null}>;
 removeIntelligenceStorage:()=>Promise<void>;
};

export type LinkedJobDeletionResult={deletedJobId:string};

export async function deleteIntelligenceJobSafely(
 input:{jobId:string;companyId:string;userId:string;hasSourceDrawing:boolean},
 ports:LinkedJobDeletionPorts,
):Promise<LinkedJobDeletionResult>{
 const linked=await ports.findLinkedWorkspace(input.jobId,input.companyId);
 if(linked){
  if(linked.quoteId&&input.hasSourceDrawing){
   const retention=await ports.verifyDrawingRetention(linked.quoteId);
   const hasAccessibleCopy=retention.sourcePdf.status==='verified'||retention.planImage.status==='verified';
   if(!hasAccessibleCopy||retention.status==='failed'){
    throw Error('Cannot delete this Intelligence job because the drawing copy in its linked Job Space is missing or unverified. Open the job and retry drawing transfer first so the drawing is preserved.');
   }
  }
  const unlink=await ports.unlinkWorkspace(input.jobId,input.companyId);
  if(unlink.error){
   throw Error('This job is linked to a Job Space and cannot be permanently deleted until the workspace-unlink database migration is applied. Archive it instead to hide it from your active list.');
  }
 }
 // Delete DB row BEFORE deleting private Intelligence storage so a DB failure
 // never leaves a live job row pointing at wiped storage objects.
 const del=await ports.deleteJobRow(input.jobId,input.companyId,input.userId);
 if(del.error){
  throw Error('Could not permanently delete job');
 }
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

/** True ONLY when a quote_components row is an untouched Intelligence unpriced
 * placeholder (never linked to a library item, never priced, never renamed,
 * never made customer-visible, and never linked to a reviewed import line). */
export function isUntouchedIntelligencePlaceholder(c:QuoteComponentSnapshot):boolean{
 const audit=c.calc_audit&&typeof c.calc_audit==='object'&&!Array.isArray(c.calc_audit)?c.calc_audit as Record<string,unknown>:null;
 if(audit?.intelligenceUnpriced!==true||typeof audit.requirement!=='string')return false;
 if(c.component_library_id!==null)return false;
 if(c.measurement_import_line_id!==null)return false;
 if(Number(c.material_rate??0)!==0||Number(c.labour_rate??0)!==0)return false;
 if(c.is_customer_visible!==false)return false;
 if(!c.name.endsWith('(Needs pricing)'))return false;
 if(audit.expectedTotal!==undefined&&Number.isFinite(Number(audit.expectedTotal))){
  if(Math.abs(Number(c.final_quantity??0)-Number(audit.expectedTotal))>0.0002)return false;
 }
 return true;
}

export function entriesAreUntouchedIntelligencePlaceholders(entries:readonly QuoteComponentEntrySnapshot[]):boolean{
 return entries.every(e=>{
  const inp=e.entry_inputs&&typeof e.entry_inputs==='object'&&!Array.isArray(e.entry_inputs)?e.entry_inputs as Record<string,unknown>:null;
  return inp?.intelligenceUnpriced===true;
 });
}

export type ClassifiedLinkedWorkspaceState={
 componentCount:number;
 importedLineCount:number;
 unpricedPlaceholderCount:number;
 userEditedComponentCount:number;
 pricedTransferComplete:boolean;
};

export function classifyLinkedWorkspaceState(
 components:readonly QuoteComponentSnapshot[],
 importedLineIds:ReadonlySet<string>,
):ClassifiedLinkedWorkspaceState{
 let importedLineCount=0,unpricedPlaceholderCount=0,userEditedComponentCount=0;
 for(const c of components){
  if(c.measurement_import_line_id!==null||importedLineIds.has(c.id)){
   importedLineCount+=1;
  }else if(isUntouchedIntelligencePlaceholder(c)){
   unpricedPlaceholderCount+=1;
  }else{
   userEditedComponentCount+=1;
  }
 }
 return {
  componentCount:components.length,
  importedLineCount,
  unpricedPlaceholderCount,
  userEditedComponentCount,
  pricedTransferComplete:importedLineCount>0,
 };
}

export type PrepareDraftPorts={
 readComponents:(quoteId:string)=>Promise<QuoteComponentSnapshot[]>;
 readEntriesForComponents:(componentIds:string[])=>Promise<QuoteComponentEntrySnapshot[]>;
 countRoofAreas:(quoteId:string)=>Promise<number>;
 hasImportedLines:(quoteId:string)=>Promise<boolean>;
 deleteUnpricedPlaceholderComponents:(quoteId:string,componentIds:string[])=>Promise<{error?:string|null}>;
};

/** Safely prepares a linked draft for qc_confirm_reviewed_roof_handoff:
 * - If already imported, returns 'already-imported' without touching anything.
 * - If empty, returns 'ready'.
 * - If ONLY untouched legacy intelligenceUnpriced placeholders exist (created by
 *   the old Takeoff-first behavior), removes ONLY those untouched placeholders so
 *   priced handoff can succeed cleanly.
 * - If ANY user-edited component or roof area exists, refuses to overwrite and
 *   throws a clear message preserving all user work. */
export async function prepareDraftForPricedHandoff(
 quoteId:string,
 ports:PrepareDraftPorts,
):Promise<'already-imported'|'ready'|'cleared-legacy-placeholders'>{
 if(await ports.hasImportedLines(quoteId))return 'already-imported';
 const [components,roofAreaCount]=await Promise.all([ports.readComponents(quoteId),ports.countRoofAreas(quoteId)]);
 if(roofAreaCount>0){
  throw Error('This linked Job Space already contains Digital Takeoff roof areas. Open the Job Space directly so your takeoff edits are not overwritten.');
 }
 if(!components.length)return 'ready';
 const allUntouched=components.every(isUntouchedIntelligencePlaceholder);
 if(!allUntouched){
  throw Error('This linked Job Space already contains edited components. Open the Job Space directly so your edits are not overwritten.');
 }
 const entries=await ports.readEntriesForComponents(components.map(c=>c.id));
 if(!entriesAreUntouchedIntelligencePlaceholders(entries)){
  throw Error('This linked Job Space already contains edited measurement entries. Open the Job Space directly so your edits are not overwritten.');
 }
 const cleared=await ports.deleteUnpricedPlaceholderComponents(quoteId,components.map(c=>c.id));
 if(cleared.error){
  throw Error(`Could not clear legacy unpriced placeholders before transfer: ${cleared.error}`);
 }
 return 'cleared-legacy-placeholders';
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

/** Persist all unpriced measured components and ALL of their reconciled entries
 * (in chunks of 200 — no 200-entry truncation). Safely resumable on partial
 * entry failure without duplicating rows or overwriting user edits. */
export async function syncUnpricedMeasuredComponentsWithPorts(
 input:{
  quoteId:string;
  job:{id:string;revision:number;state:State};
  roof:CanonicalRoof;
  pricedRequirements:ReadonlySet<string>;
  planSelection?:PlanSelectionBasis;
 },
 ports:UnpricedSyncPorts,
):Promise<UnpricedSyncResult>{
 const plans=buildReconciledUnpricedPlans(input.roof,input.job.state,input.pricedRequirements);
 if(!plans.length)return {added:0,verified:0,skippedUserEdited:0,failed:[]};
 const existing=await ports.readComponents(input.quoteId);
 let maxSort=0;
 const existingByReq=new Map<string,QuoteComponentSnapshot>();
 for(const c of existing){
  if(typeof c.sort_order==='number'&&c.sort_order>maxSort)maxSort=c.sort_order;
  const audit=c.calc_audit&&typeof c.calc_audit==='object'&&!Array.isArray(c.calc_audit)?c.calc_audit as Record<string,unknown>:null;
  if(audit?.intelligenceUnpriced===true&&typeof audit.requirement==='string'){
   existingByReq.set(audit.requirement,c);
  }
 }

 let added=0,verified=0,skippedUserEdited=0;
 const failed:Array<{requirement:string;error:string}>=[];

 for(const plan of plans){
  const prior=existingByReq.get(plan.requirement);
  let componentId:string;
  let isNew=false;
  if(prior){
   // Never overwrite a component the user already edited in Job Space.
   if(!isUntouchedIntelligencePlaceholder(prior)){
    skippedUserEdited+=1;
    continue;
   }
   componentId=prior.id;
  }else{
   componentId=randomUUID();
   maxSort+=1;
   const inserted=await ports.insertComponent({
    id:componentId,
    quote_id:input.quoteId,
    component_library_id:null,
    name:`${plan.label} (Needs pricing)`,
    component_type:plan.componentType,
    measurement_type:plan.measurementType,
    input_mode:'final',
    material_rate:0,labour_rate:0,material_cost:0,labour_cost:0,
    waste_type:'none',waste_percent:0,waste_fixed:0,pitch_type:'none',calc_pitch_degrees:0,
    final_quantity:plan.finalQuantity,
    priced_quantity:plan.finalQuantity,
    sort_order:maxSort,
    is_customer_visible:false,
    calc_audit:asJson({
     intelligenceUnpriced:true,
     requirement:plan.requirement,
     expectedEntryCount:plan.entries.length,
     expectedTotal:plan.finalQuantity,
     sourceHash:input.roof.sourceHash,
     sourceFingerprint:input.roof.inputFingerprint,
     jobId:input.job.id,
     jobRevision:input.job.revision,
     basis:plan.basis,
     unit:plan.unit,
     ...(input.planSelection?{planSelection:input.planSelection}:{}),
    }),
   });
   if(inserted.error){
    failed.push({requirement:plan.requirement,error:inserted.error});
    continue;
   }
   isNew=true;
  }

  // Inspect persisted entries (handles resume after partial insert failure).
  const persistedBefore=await ports.readEntries(componentId);
  if(persistedBefore.length>0&&!entriesAreUntouchedIntelligencePlaceholders(persistedBefore)){
   skippedUserEdited+=1;
   continue;
  }
  const existingOrders=new Set<number>();
  let entryEditedByUser=false;
  for(const e of persistedBefore){
   const expected=plan.entries[e.sort_order];
   if(!expected||Math.abs(Number(e.value_after_waste)-expected.valueAfterWaste)>0.0001+1e-9){
    entryEditedByUser=true;
    break;
   }
   existingOrders.add(e.sort_order);
  }
  if(entryEditedByUser){
   skippedUserEdited+=1;
   continue;
  }

  const missingEntries=plan.entries.filter(e=>!existingOrders.has(e.sortOrder));
  let batchError:string|null=null;
  for(let offset=0;offset<missingEntries.length;offset+=UNPRICED_ENTRY_BATCH_SIZE){
   const chunk=missingEntries.slice(offset,offset+UNPRICED_ENTRY_BATCH_SIZE).map(e=>({
    id:randomUUID(),
    quote_component_id:componentId,
    raw_value:e.rawValue,
    value_after_waste:e.valueAfterWaste,
    pitch_degrees:null,
    sort_order:e.sortOrder,
    entry_inputs:e.entryInputs,
   }));
   const res=await ports.insertEntriesBatch(chunk);
   if(res.error){
    batchError=res.error;
    break;
   }
  }
  if(batchError){
   failed.push({requirement:plan.requirement,error:batchError});
   continue;
  }

  // Readback verification: confirm exact count, unique sort orders, and exact reconciled sum.
  const persistedAfter=await ports.readEntries(componentId);
  const uniqueOrders=new Set(persistedAfter.map(e=>e.sort_order));
  const persistedSum=persistedAfter.length?sumStoredMeasurements(persistedAfter.map(e=>storageNumber(Number(e.value_after_waste)))):0;
  if(
   persistedAfter.length!==plan.entries.length||
   uniqueOrders.size!==plan.entries.length||
   Math.abs(persistedSum-plan.finalQuantity)>0.0001+1e-9
  ){
   failed.push({
    requirement:plan.requirement,
    error:`Entry verification failed for ${plan.label}: persisted ${persistedAfter.length}/${plan.entries.length} entries summing to ${persistedSum} (expected ${plan.finalQuantity}).`,
   });
   continue;
  }

  verified+=1;
  if(isNew||missingEntries.length>0)added+=1;
 }

 return {added,verified,skippedUserEdited,failed};
}
