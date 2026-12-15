import 'server-only';
import {createHash} from 'node:crypto';
import sharp from 'sharp';
import {randomNonce,signHmacToken,verifyHmacToken} from '../../security/hmacToken';
import type {SupabaseClient} from '@supabase/supabase-js';
import type {Database,Json} from '../../supabase/database.types';
import {createAdminClient} from '../../supabase/admin';
import {createSupabaseServerClient} from '../../supabase/server';
import {BUCKETS} from '../../storage/buckets';
import {finaliseUpload} from '../../files/upload-finaliser';
import {renderPlanThumbnail,uploadPlanThumbnail} from '../../files/plan-thumbnail';
import {mintQuoteDocumentUploadUrl} from '../../files/signed-upload';
import {isCustomUsageCompany} from '../../billing/custom/usage/store';
import {cleanupUnregisteredCustomObject} from '../../billing/custom/usage/storage';
import {createQuoteAtomic,resolveQuoteCreationDefaults} from '../../billing/quote-creation';
import type {IntelligenceQuoteBinding} from '../../billing/quote-creation';
import {isUuid,type Access} from '../../smart-assistant/v2/contracts';
import {ensure} from '../contracts/validation';
import {canonicalJson} from '../policy/approval';
import {prepareBusinessMemory} from './business-memory';
import {parseMemory} from '../contracts/memory';
import {QUOTE_TEMPLATE_COLUMNS,resolveQuotePreferences,quotePreferenceReceipt,type QuoteTemplate} from './quote-preferences';
import {nativeWorkspaceContext,parseNativeWorkspaceContext,workspaceResult,type DrawingRetentionStatus,type LinkedWorkspaceSummary,type NativeWorkspaceContext,type NativeWorkspaceResult} from './native-workspace';
import {
 classifyLinkedWorkspaceState,
 commitUploadedPlanImage,
 prepareDraftForPricedHandoff,
 resolveSelectedPlanSelection,
 retainWorkspaceDrawings,
 syncUnpricedMeasuredComponentsWithPorts,
 verifyQuoteDrawingRetention,
 type QuoteComponentEntrySnapshot,
 type QuoteComponentSnapshot,
 type QuoteFileRetentionPorts,
 type RetainedPlanImageInput,
 type RetainedQuoteFileRow,
 type RetainedSourcePdfInput,
} from './native-workspace-helpers';
import type {ReviewTaskPacket,ReviewSourceSummary} from './review-tasks';
import {MAX_PNG,type State} from './core';
import {reviewedHandoff} from '../roofing/reviewed-handoff';
import {stageReviewedHandoff,confirmReviewedHandoff} from '../roofing/reviewed-handoff.server';
import {measurementLineSchema} from '../../measurements-import/domain';
import type {CostLibrary,CostPreview} from '../roofing/native-cost-review';
import type {CanonicalRoof} from '../roofing/canonical-review';
import type {supportTrace} from './diagnostics';

export type WorkspaceJob={id:string;revision:number;state:State};
export type WorkspacePlanFiles={
 sourcePdf?:RetainedSourcePdfInput|null;
 planImage?:RetainedPlanImageInput|null;
};
export type WorkspaceOptions={
 check:()=>Promise<void>;
 packet:ReviewTaskPacket;
 sources:readonly ReviewSourceSummary[];
 collectionId?:string;
 jobName?:string;
 /** When true (e.g. opening Digital Takeoff before transfer), never insert
  * unpriced placeholder quote components so priced handoff stays unblocked. */
 skipComponentTransfer?:boolean;
 unpricedRoof?:CanonicalRoof|null;
 /** Legacy single-file reader retained for compatibility. */
 readPlanFile?:()=>Promise<{name:string;bytes:Buffer;hash:string;mimeType:string}|null>;
 /** Preferred dual-asset reader separating original PDF (supporting) and rendered page PNG (plan). */
 readPlanFiles?:()=>Promise<WorkspacePlanFiles>;
};

const asJson=(v:unknown):Json=>JSON.parse(JSON.stringify(v)) as Json;
const linkColumns='job_id,company_id,user_id,quote_id,context_revision,context';

function createQuoteFileRetentionPorts(admin:SupabaseClient,companyId:string):QuoteFileRetentionPorts{
 const typedAdmin=admin as unknown as SupabaseClient<Database>;
 return {
  async uploadObject(storagePath,bytes,contentType){
   const {error}=await admin.storage.from(BUCKETS.QUOTE_DOCUMENTS).upload(storagePath,bytes,{contentType,upsert:false});
   return {error:error?.message??null};
  },
  async finaliseUpload(input){
   return finaliseUpload({...input,adminClient:typedAdmin});
  },
  async renderAndUploadThumbnail(storagePath,bytes){
   const thumb=await renderPlanThumbnail(bytes);
   if(!thumb)return null;
   return uploadPlanThumbnail(typedAdmin,storagePath,thumb);
  },
  async findQuoteFiles(quoteId,cid){
   const {data,error}=await admin.from('quote_files')
    .select('id,quote_id,company_id,file_type,file_name,file_size,mime_type,storage_path,thumb_path,description')
    .eq('quote_id',quoteId)
    .eq('company_id',cid)
    .order('uploaded_at',{ascending:true});
   if(error)throw Error(`Could not inspect quote files: ${error.message}`);
   return (data??[]) as RetainedQuoteFileRow[];
  },
  async insertQuoteFile(row){
   const {data,error}=await admin.from('quote_files').insert(row).select('id').single();
   if(error||!data?.id)return {error:error?.message??'Quote file metadata insert failed'};
   return {id:String(data.id)};
  },
  async updateQuoteFile(id,cid,patch){
   const {error}=await admin.from('quote_files').update(patch).eq('id',id).eq('company_id',cid);
   return {error:error?.message??null};
  },
  async verifyStorageObject(storagePath){
   const lastSlash=storagePath.lastIndexOf('/');
   const prefix=lastSlash>=0?storagePath.slice(0,lastSlash):'';
   const objectName=lastSlash>=0?storagePath.slice(lastSlash+1):storagePath;
   const {data,error}=await admin.storage.from(BUCKETS.QUOTE_DOCUMENTS).list(prefix,{search:objectName,limit:5});
   if(error||!data)return {exists:false};
   const obj=data.find(o=>o.name===objectName);
   if(!obj)return {exists:false};
   const meta=(obj.metadata??{}) as {size?:number;mimetype?:string};
   return {exists:true,size:typeof meta.size==='number'?meta.size:undefined,mime:meta.mimetype};
  },
  async removeStorageObject(storagePath){
   if(await isCustomUsageCompany(companyId)){
    await cleanupUnregisteredCustomObject({companyId,bucket:BUCKETS.QUOTE_DOCUMENTS,path:storagePath}).catch(()=>{});
    return;
   }
   await admin.storage.from(BUCKETS.QUOTE_DOCUMENTS).remove([storagePath]).catch(()=>{});
  },
 };
}

function createUnpricedSyncPorts(admin:SupabaseClient){
 return {
  async readComponents(quoteId:string):Promise<QuoteComponentSnapshot[]>{
   const {data,error}=await admin.from('quote_components')
    .select('id,quote_id,component_library_id,name,material_rate,labour_rate,final_quantity,is_customer_visible,measurement_import_line_id,sort_order,calc_audit')
    .eq('quote_id',quoteId)
    .order('sort_order',{ascending:true});
   if(error)throw Error(`Could not inspect quote components: ${error.message}`);
   return (data??[]) as QuoteComponentSnapshot[];
  },
  async readEntries(componentId:string):Promise<QuoteComponentEntrySnapshot[]>{
   const {data,error}=await admin.from('quote_component_entries')
    .select('id,quote_component_id,raw_value,value_after_waste,sort_order,entry_inputs')
    .eq('quote_component_id',componentId)
    .order('sort_order',{ascending:true})
    .limit(5000);
   if(error)throw Error(`Could not inspect component entries: ${error.message}`);
   return (data??[]) as QuoteComponentEntrySnapshot[];
  },
  async insertComponent(row:Parameters<Parameters<typeof syncUnpricedMeasuredComponentsWithPorts>[1]['insertComponent']>[0]){
   const {error}=await admin.from('quote_components').insert(row);
   return {error:error?.message??null};
  },
  async insertEntriesBatch(rows:Parameters<Parameters<typeof syncUnpricedMeasuredComponentsWithPorts>[1]['insertEntriesBatch']>[0]){
   const {error}=await admin.from('quote_component_entries').insert(rows);
   return {error:error?.message??null};
  },
 };
}

async function resolvePlanFilesFromOptions(options:WorkspaceOptions,selectedPage:number):Promise<WorkspacePlanFiles|null>{
 if(options.readPlanFiles)return options.readPlanFiles();
 if(options.readPlanFile){
  const legacy=await options.readPlanFile();
  if(!legacy||!legacy.bytes.length)return null;
  if(legacy.mimeType==='image/png'||legacy.mimeType==='image/jpeg'){
   return {planImage:{name:legacy.name,bytes:legacy.bytes,hash:legacy.hash,page:selectedPage}};
  }
  return {sourcePdf:{name:legacy.name,bytes:legacy.bytes,hash:legacy.hash}};
 }
 return null;
}

export async function verifyLinkedQuoteDrawings(admin:SupabaseClient,companyId:string,quoteId:string,state:State):Promise<DrawingRetentionStatus>{
 const planSelection=resolveSelectedPlanSelection(state);
 const sourceKind=state.source?(state.source.kind==='image'?'image':'pdf'):state.structured?'model':'none';
 const ports=createQuoteFileRetentionPorts(admin,companyId);
 return verifyQuoteDrawingRetention({
  companyId,
  quoteId,
  sourceKind,
  sourceHash:state.source?.hash??null,
  selectedPage:planSelection?.page,
  coordinateBasis:planSelection?.coordinateBasis,
 },ports);
}

export async function readLinkedWorkspaces(
 db:SupabaseClient,
 companyId:string,
 userId:string,
 workspaceSlug='',
 jobIds?:string[],
 jobStateById?:ReadonlyMap<string,State>,
):Promise<Record<string,LinkedWorkspaceSummary>>{
 let q=db.from('intelligence_native_workspaces').select('job_id,quote_id,context_revision,context').eq('company_id',companyId).eq('user_id',userId);
 if(jobIds?.length)q=q.in('job_id',jobIds);
 const res=await q.limit(200);
 if(res.error||!res.data?.length)return {};
 const quoteIds=res.data.map(r=>r.quote_id).filter(isUuid);
 const compsByQuote=new Map<string,QuoteComponentSnapshot[]>();
 const importedCompIdsByQuote=new Map<string,Set<string>>();
 if(quoteIds.length){
  const [comps,imports]=await Promise.all([
   db.from('quote_components')
    .select('id,quote_id,component_library_id,name,material_rate,labour_rate,final_quantity,is_customer_visible,measurement_import_line_id,sort_order,calc_audit')
    .in('quote_id',quoteIds)
    .limit(5000),
   db.from('quote_measurement_imports')
    .select('id,quote_id')
    .eq('company_id',companyId)
    .in('quote_id',quoteIds)
    .limit(1000),
  ]);
  if(!comps.error&&comps.data){
   for(const c of comps.data as QuoteComponentSnapshot[]){
    const list=compsByQuote.get(c.quote_id)??[];
    list.push(c);
    compsByQuote.set(c.quote_id,list);
   }
  }
  if(!imports.error&&imports.data?.length){
   const importQuote=new Map(imports.data.map(i=>[String(i.id),String(i.quote_id)]));
   const importIds=[...importQuote.keys()];
   const lines=await db.from('quote_measurement_import_lines')
    .select('import_id,status,component_id')
    .eq('company_id',companyId)
    .in('import_id',importIds)
    .eq('status','imported')
    .limit(5000);
   if(!lines.error&&lines.data){
    for(const l of lines.data){
     const qid=importQuote.get(String(l.import_id));
     if(qid&&isUuid(l.component_id)){
      const set=importedCompIdsByQuote.get(qid)??new Set<string>();
      set.add(l.component_id);
      importedCompIdsByQuote.set(qid,set);
     }
    }
   }
  }
 }
 const out:Record<string,LinkedWorkspaceSummary>={};
 for(const row of res.data){
  if(!isUuid(row.job_id)||!isUuid(row.quote_id))continue;
  const href=workspaceSlug?`/${workspaceSlug}/quotes/${row.quote_id}`:`/quotes/${row.quote_id}`;
  let title:string|undefined;
  let parsedContext:NativeWorkspaceContext|undefined;
  try{parsedContext=parseNativeWorkspaceContext(row.context);title=parsedContext.title;}catch{}
  const state=classifyLinkedWorkspaceState(
   compsByQuote.get(row.quote_id)??[],
   importedCompIdsByQuote.get(row.quote_id)??new Set<string>(),
  );
  let drawingRetention:DrawingRetentionStatus|undefined;
  const jobState=jobStateById?.get(row.job_id);
  if(jobState){
   drawingRetention=await verifyLinkedQuoteDrawings(db,companyId,row.quote_id,jobState).catch(()=>undefined);
  }else if(jobIds?.length===1&&parsedContext?.planSelection){
   const ports=createQuoteFileRetentionPorts(db,companyId);
   drawingRetention=await verifyQuoteDrawingRetention({
    companyId,
    quoteId:row.quote_id,
    sourceKind:parsedContext.planSelection.sourceKind,
    sourceHash:parsedContext.planSelection.sourceHash,
    selectedPage:parsedContext.planSelection.page,
    coordinateBasis:parsedContext.planSelection.coordinateBasis,
   },ports).catch(()=>undefined);
  }
  out[row.job_id]={
   quoteId:row.quote_id,
   href,
   customerHref:`${href}/customer-edit`,
   takeoffHref:`${href}/takeoff`,
   jobName:title,
   contextRevision:Number(row.context_revision??1),
   componentCount:state.componentCount,
   pricedTransferComplete:state.pricedTransferComplete,
   importedLineCount:state.importedLineCount,
   unpricedPlaceholderCount:state.unpricedPlaceholderCount,
   userEditedComponentCount:state.userEditedComponentCount,
   ...(drawingRetention?{drawingRetention}:{}),
  };
 }
 return out;
}

export async function nativeWorkspaceRuleSnapshot(db:SupabaseClient,company:string){
 const result:unknown[]=[];let cursor:string|undefined;
 for(;;){let q=db.from('intelligence_owner_rules').select('id,user_id,record,revoked_at').eq('company_id',company).order('id').limit(200);if(cursor)q=q.gt('id',cursor);const r=await q;ensure(!r.error&&r.data,'current quote preference snapshot');for(const row of r.data){ensure(isUuid(row.id)&&(!cursor||row.id>cursor),'current quote preference page order');const memory=parseMemory(row.record);ensure(memory.id===row.id&&memory.scope.companyId===company,'current quote preference tenant');result.push(row);cursor=row.id;}if(r.data.length<200)break;}
 return result;
}
function authorizeWorkspace(access:Access){ensure(access.phases.p1&&access.permissions.draft_quotes==='edit','native workspace edit access');}

/** One native manual draft for this source job. The RPC serializes creation,
 * billing and linkage. Reopening never reapplies preferences or changes native
 * components, commercial approval, quote status or the source review revision. */
export async function openNativeWorkspace(access:Access,job:WorkspaceJob,options:WorkspaceOptions):Promise<NativeWorkspaceResult>{
 authorizeWorkspace(access);ensure(isUuid(job.id)&&options.packet.actorId===access.userId,'native workspace source actor');await options.check();
 const admin=createAdminClient() as unknown as SupabaseClient,user=await createSupabaseServerClient() as unknown as SupabaseClient;
 const existing=await user.from('intelligence_native_workspaces').select(linkColumns).eq('job_id',job.id).eq('company_id',access.companyId).eq('user_id',access.userId).maybeSingle();
 ensure(!existing.error,'Native workspace completion is not installed. Keep this job and apply its reviewed migration before continuing.');
 const planSelection=resolveSelectedPlanSelection(job.state);
 let context:NativeWorkspaceContext,quoteId:string,reused=!!existing.data;
 if(existing.data){
  ensure(isUuid(existing.data.quote_id),'The linked workspace was removed. Start a new Intelligence job to create a replacement.');
  context=nativeWorkspaceContext(job,options.packet,options.sources,parseNativeWorkspaceContext(existing.data.context).preferenceIssues,planSelection);
  await options.check();
  const refreshed=await admin.rpc('qc_ensure_intelligence_native_workspace',{p:{company_id:access.companyId,user_id:access.userId,job_id:job.id,job_revision:job.revision,permission_revision:access.permissionRevision,context,existing_only:true}});
  ensure(!refreshed.error&&refreshed.data===existing.data.quote_id,'Linked workspace changed. Refresh the source job before retrying.');quoteId=existing.data.quote_id;
 }else{
  const ruleSnapshot=await nativeWorkspaceRuleSnapshot(admin,access.companyId);
  const memory=prepareBusinessMemory((ruleSnapshot as {id:string;user_id:string;record:unknown;revoked_at:string|null}[]).map(r=>({record:parseMemory(r.record),revokedAt:r.revoked_at})),{companyId:access.companyId,userId:access.userId,nowMs:Date.now()});
  const [templates,company,creation]=await Promise.all([
   user.from('customer_quote_templates').select(QUOTE_TEMPLATE_COLUMNS).eq('company_id',access.companyId).order('id').limit(201),
   user.from('companies').select('default_currency,default_tax_rate').eq('id',access.companyId).single(),
   resolveQuoteCreationDefaults(access.companyId)
  ]);
  ensure(!templates.error&&templates.data&&templates.data.length<=200&&!company.error&&company.data,'Current native quote defaults could not be read.');
  const application=resolveQuotePreferences(memory,access.companyId,templates.data as unknown as QuoteTemplate[]),d=application.defaults;
  context=nativeWorkspaceContext(job,options.packet,options.sources,application.issues,planSelection);
  const template=application.templateRevision?(templates.data as unknown as QuoteTemplate[]).find(t=>t.id===application.preference?.templateId)??null:null;
  const binding:IntelligenceQuoteBinding={jobId:job.id,jobRevision:job.revision,permissionRevision:access.permissionRevision,context:asJson(context),defaults:asJson(d),preferenceReceipt:quotePreferenceReceipt(application),preferenceSnapshot:asJson(application),rules:asJson(ruleSnapshot),template:asJson(template)};
  const resolvedJobName=options.jobName?.trim().slice(0,120)||job.state.title;
  const notes=[`Prepared from Intelligence: ${resolvedJobName}`,`Source job: /${access.workspaceSlug}/intelligence?job=${job.id}`,'Complete missing information and review before sending.',...context.findings.map(f=>`${f.title}: ${f.found}`),...context.preferenceIssues].join('\n');
  await options.check();
  try{
   quoteId=await createQuoteAtomic(access.companyId,access.userId,{customerName:'Customer to confirm',jobName:resolvedJobName,notesInternal:notes,measurementSystem:'metric',entryMode:'manual',trade:creation.trade,componentCollectionId:options.collectionId??creation.componentCollectionId,currency:company.data.default_currency??'NZD',taxRate:Number(company.data.default_tax_rate??0),materialMarginPercent:d.material_margin_percent,laborMarginPercent:d.labor_margin_percent,materialMarginEnabled:d.material_margin_enabled,laborMarginEnabled:d.labor_margin_enabled,cqCompanyName:d.cq_company_name,cqCompanyAddress:d.cq_company_address,cqCompanyPhone:d.cq_company_phone,cqCompanyEmail:d.cq_company_email,cqCompanyLogoUrl:d.cq_company_logo_url,cqFooterText:d.cq_footer_text},binding);
  }catch(original){
   try{
    await options.check();
    const winner=await user.from('intelligence_native_workspaces').select(linkColumns).eq('job_id',job.id).eq('company_id',access.companyId).eq('user_id',access.userId).maybeSingle();
    ensure(!winner.error&&winner.data&&isUuid(winner.data.quote_id),'no exact concurrent workspace');
    context=nativeWorkspaceContext(job,options.packet,options.sources,parseNativeWorkspaceContext(winner.data.context).preferenceIssues,planSelection);
    const adopted=await admin.rpc('qc_ensure_intelligence_native_workspace',{p:{company_id:access.companyId,user_id:access.userId,job_id:job.id,job_revision:job.revision,permission_revision:access.permissionRevision,context,existing_only:true}});
    ensure(!adopted.error&&adopted.data===winner.data.quote_id,'concurrent workspace link changed');
    quoteId=winner.data.quote_id;reused=true;
   }catch{throw original;}
  }
 }
 await options.check();
 const [link,quote]=await Promise.all([user.from('intelligence_native_workspaces').select(linkColumns).eq('job_id',job.id).eq('company_id',access.companyId).eq('user_id',access.userId).single(),user.from('quotes').select('id,company_id,created_by_user_id').eq('id',quoteId).eq('company_id',access.companyId).eq('created_by_user_id',access.userId).single()]);
 ensure(!link.error&&!quote.error&&quote.data?.id===quoteId&&link.data?.quote_id===quoteId&&link.data.context_revision===job.revision&&canonicalJson(link.data.context)===canonicalJson(context),'Native workspace was not independently verified. Refresh the saved source job before retrying.');

 let unpricedImported:number|undefined;
 if(!options.skipComponentTransfer&&options.unpricedRoof){
  const syncResult=await syncUnpricedMeasuredComponentsWithPorts({
   quoteId,job,roof:options.unpricedRoof,pricedRequirements:new Set(),planSelection,
  },createUnpricedSyncPorts(admin));
  if(syncResult.failed.length){
   throw Error(`Some measured items could not be verified on the Job Space (${syncResult.failed.map(f=>f.requirement).join(', ')}). Retry transfer to complete them without duplicating saved items.`);
  }
  unpricedImported=syncResult.added;
 }

 let drawingRetention:DrawingRetentionStatus|undefined;
 const planFiles=await resolvePlanFilesFromOptions(options,planSelection?.page??1);
 if(planFiles&&(planFiles.sourcePdf||planFiles.planImage)){
  drawingRetention=await retainWorkspaceDrawings({
   companyId:access.companyId,
   userId:access.userId,
   quoteId,
   planSelection,
   sourcePdf:planFiles.sourcePdf,
   planImage:planFiles.planImage,
  },createQuoteFileRetentionPorts(admin,access.companyId));
 }
 return workspaceResult(access.workspaceSlug,quoteId,context,reused,undefined,unpricedImported,drawingRetention);
}

/** Explicitly retry copying and verifying retained drawings on an already-linked Job Space. */
export async function retryNativeWorkspaceDrawings(
 access:Access,
 job:WorkspaceJob,
 readPlanFiles:()=>Promise<WorkspacePlanFiles>,
):Promise<{quoteId:string;drawingRetention:DrawingRetentionStatus}>{
 authorizeWorkspace(access);
 const admin=createAdminClient() as unknown as SupabaseClient,user=await createSupabaseServerClient() as unknown as SupabaseClient;
 const link=await user.from('intelligence_native_workspaces').select('quote_id').eq('job_id',job.id).eq('company_id',access.companyId).eq('user_id',access.userId).maybeSingle();
 ensure(!link.error&&link.data&&isUuid(link.data.quote_id),'Linked Job Space not found for this job.');
 const quoteId=link.data.quote_id;
 const planSelection=resolveSelectedPlanSelection(job.state);
 const files=await readPlanFiles();
 const drawingRetention=await retainWorkspaceDrawings({
  companyId:access.companyId,
  userId:access.userId,
  quoteId,
  planSelection,
  sourcePdf:files.sourcePdf,
  planImage:files.planImage,
 },createQuoteFileRetentionPorts(admin,access.companyId));
 return {quoteId,drawingRetention};
}

type PlanUploadReceipt={
 purpose:'intelligence-plan-v1';
 companyId:string;
 userId:string;
 quoteId:string;
 jobId:string;
 revision:number;
 sourceHash:string;
 page:number;
 size:number;
 hash:string;
 path:string;
 exp:number;
 nonce:string;
};

/** Mint a signed QUOTE-DOCUMENTS upload URL + HMAC receipt for the rendered selected PDF page PNG. */
export async function mintNativeWorkspacePlanImageUpload(
 access:Access,
 job:WorkspaceJob,
 input:{quoteId:string;page:number;size:number;hash:string},
):Promise<{alreadyVerified:true;drawingRetention:DrawingRetentionStatus}|{alreadyVerified:false;bucket:string;storagePath:string;token:string;receipt:string}>{
 authorizeWorkspace(access);
 ensure(isUuid(input.quoteId)&&Number.isInteger(input.page)&&input.page>=1&&input.page<=500&&Number.isSafeInteger(input.size)&&input.size>=1&&input.size<=MAX_PNG&&/^[a-f0-9]{64}$/.test(input.hash),'Valid rendered plan page upload required');
 const planSelection=resolveSelectedPlanSelection(job.state);
 ensure(planSelection&&planSelection.sourceKind==='pdf'&&planSelection.page===input.page,'The selected roof plan page changed. Reload the job and retry.');
 const admin=createAdminClient() as unknown as SupabaseClient,user=await createSupabaseServerClient() as unknown as SupabaseClient;
 const link=await user.from('intelligence_native_workspaces').select('quote_id').eq('job_id',job.id).eq('company_id',access.companyId).eq('user_id',access.userId).maybeSingle();
 ensure(!link.error&&link.data?.quote_id===input.quoteId,'Linked Job Space does not match this job.');
 const current=await verifyLinkedQuoteDrawings(admin,access.companyId,input.quoteId,job.state);
 if(current.planImage.status==='verified'){
  return {alreadyVerified:true,drawingRetention:current};
 }
 const mint=await mintQuoteDocumentUploadUrl({
  scope:{kind:'quote',quoteId:input.quoteId},
  filename:`intelligence-plan-p${input.page}.png`,
  contentType:'image/png',
  claimedSize:input.size,
 });
 if(!mint.ok)throw Error(mint.message);
 const receipt=signHmacToken<PlanUploadReceipt>({
  purpose:'intelligence-plan-v1',
  companyId:access.companyId,
  userId:access.userId,
  quoteId:input.quoteId,
  jobId:job.id,
  revision:job.revision,
  sourceHash:planSelection.sourceHash,
  page:input.page,
  size:input.size,
  hash:input.hash,
  path:mint.storagePath,
  exp:Date.now()+15*60*1000,
  nonce:randomNonce(),
 },'SUPABASE_SERVICE_ROLE_KEY');
 return {alreadyVerified:false,bucket:mint.bucket,storagePath:mint.storagePath,token:mint.token,receipt};
}

/** Verify an uploaded rendered plan page PNG against its HMAC upload receipt, run finaliseUpload
 * + thumbnail + metadata insert + readback verification, and return DrawingRetentionStatus. */
export async function commitNativeWorkspacePlanImageUpload(
 access:Access,
 job:WorkspaceJob,
 input:{quoteId:string;receipt:string;page:number;hash:string;fileName:string},
):Promise<{quoteId:string;drawingRetention:DrawingRetentionStatus}>{
 authorizeWorkspace(access);
 ensure(isUuid(input.quoteId)&&Number.isInteger(input.page)&&input.page>=1&&input.page<=500&&/^[a-f0-9]{64}$/.test(input.hash)&&typeof input.receipt==='string'&&input.receipt.length>0,'Valid rendered plan commit required');
 const planSelection=resolveSelectedPlanSelection(job.state);
 ensure(planSelection&&planSelection.sourceKind==='pdf'&&planSelection.page===input.page,'The selected roof plan page changed. Reload the job and retry.');
 const receipt=verifyHmacToken<PlanUploadReceipt>(input.receipt,'SUPABASE_SERVICE_ROLE_KEY');
 ensure(
  receipt?.purpose==='intelligence-plan-v1'&&
  receipt.companyId===access.companyId&&
  receipt.userId===access.userId&&
  receipt.quoteId===input.quoteId&&
  receipt.jobId===job.id&&
  receipt.revision===job.revision&&
  receipt.sourceHash===planSelection.sourceHash&&
  receipt.page===input.page&&
  receipt.hash===input.hash&&
  receipt.path.startsWith(`${access.companyId}/${input.quoteId}/`)&&
  !receipt.path.includes('..')&&
  !receipt.path.includes('//'),
  'This plan upload receipt is invalid or expired. Retry drawing copy.',
 );
 const admin=createAdminClient() as unknown as SupabaseClient,user=await createSupabaseServerClient() as unknown as SupabaseClient;
 const link=await user.from('intelligence_native_workspaces').select('quote_id').eq('job_id',job.id).eq('company_id',access.companyId).eq('user_id',access.userId).maybeSingle();
 ensure(!link.error&&link.data?.quote_id===input.quoteId,'Linked Job Space does not match this job.');

 const ports=createQuoteFileRetentionPorts(admin,access.companyId);
 const downloaded=await admin.storage.from(BUCKETS.QUOTE_DOCUMENTS).download(receipt.path);
 if(downloaded.error||!downloaded.data||downloaded.data.size!==receipt.size||receipt.size>MAX_PNG){
  await ports.removeStorageObject(receipt.path);
  throw Error('Uploaded plan page image could not be read from storage. Retry opening Digital Takeoff.');
 }
 const fileBytes=Buffer.from(await downloaded.data.arrayBuffer());
 const actualHash=createHash('sha256').update(fileBytes).digest('hex');
 if(actualHash!==receipt.hash){
  await ports.removeStorageObject(receipt.path);
  throw Error('Uploaded plan page image checksum mismatch. Retry opening Digital Takeoff.');
 }
 const meta=await sharp(fileBytes,{limitInputPixels:16000000}).metadata();
 if(meta.format!=='png'||!meta.width||!meta.height||meta.width<200||meta.height<200||meta.width*meta.height>16000000||(meta.pages??1)!==1){
  await ports.removeStorageObject(receipt.path);
  throw Error('Rendered plan image format or dimensions are unsupported.');
 }
 if(planSelection.coordinateBasis&&planSelection.coordinateBasis.width>0&&planSelection.coordinateBasis.height>0){
  const {width,height,rotation}=planSelection.coordinateBasis;
  const expectedRatio=rotation===90||rotation===270?height/width:width/height;
  const actualRatio=meta.width/meta.height;
  if(Math.abs(actualRatio/expectedRatio-1)>0.02){
   await ports.removeStorageObject(receipt.path);
   throw Error('Rendered plan image aspect ratio does not match the selected PDF page frame.');
  }
 }
 const committed=await commitUploadedPlanImage({
  companyId:access.companyId,
  userId:access.userId,
  quoteId:input.quoteId,
  storagePath:receipt.path,
  fileName:input.fileName.slice(0,250),
  bytes:fileBytes,
  width:meta.width,
  height:meta.height,
  planSelection:{...planSelection,page:input.page,imageHash:actualHash,coordinateBasis:planSelection.coordinateBasis?{...planSelection.coordinateBasis,renderWidth:meta.width,renderHeight:meta.height}:undefined},
 },ports);
 if(committed.status!=='verified'){
  throw Error(committed.error??'Rendered plan image could not be verified on the Job Space.');
 }
 const drawingRetention=await verifyLinkedQuoteDrawings(admin,access.companyId,input.quoteId,job.state);
 return {quoteId:input.quoteId,drawingRetention};
}

/** The explicit completion intent uses the existing reviewed import planner and
 * existing native all-or-nothing confirmation. It adds no pricing/component
 * writer and cannot import a provisional calibration or unapproved purchase. */
export async function completeNativeQuotation(access:Access,job:WorkspaceJob,p:CostPreview,lib:CostLibrary,rules:unknown[],options:WorkspaceOptions,trace?:ReturnType<typeof supportTrace>):Promise<NativeWorkspaceResult>{
 ensure(p.company===access.companyId&&p.user===access.userId&&p.jobId===job.id&&p.jobRevision+1===job.revision&&job.state.roofCostReview?.fingerprint===p.fingerprint,'exact current reviewed completion');
 const opened=await openNativeWorkspace(access,job,{...options,skipComponentTransfer:true,unpricedRoof:undefined,readPlanFile:undefined,readPlanFiles:undefined,collectionId:p.collectionId});
 const admin=createAdminClient() as unknown as SupabaseClient,user=await createSupabaseServerClient() as unknown as SupabaseClient;
 const plan=reviewedHandoff(p,opened.quoteId);
 const planSelection=resolveSelectedPlanSelection(job.state);
 const session={id:plan.id,quote_id:opened.quoteId,company_id:access.companyId,user_id:access.userId,source_kind:'text',source_name:plan.sourceName,library_id:p.collectionId,default_basis:'actual',extracted_count:plan.lines.length};
 const readSession=()=>user.from('quote_measurement_imports').select('id,quote_id,company_id,user_id,source_kind,source_name,library_id,default_basis,extracted_count').eq('id',plan.id).eq('company_id',access.companyId).eq('user_id',access.userId).maybeSingle();
 const readExact=async()=>{
  const retained=await readSession();ensure(!retained.error&&canonicalJson(retained.data)===canonicalJson(session),'Linked native import changed. Open the workspace to review its current contents.');
  const selected=await user.from('quote_measurement_import_lines').select('id,source_index,source_excerpt,status,line_data,component_id').eq('import_id',plan.id).eq('company_id',access.companyId).eq('user_id',access.userId).order('source_index');
  ensure(!selected.error&&selected.data?.length===plan.lines.length,'native completion lines unavailable');
  for(let i=0;i<selected.data.length;i++){const actual=selected.data[i],expected=plan.lines[i];ensure(isUuid(actual.id)&&actual.source_index===expected.source_index&&actual.source_excerpt===expected.source_excerpt&&canonicalJson(actual.line_data)===canonicalJson(measurementLineSchema.parse(expected.line_data)),'Native import was edited. Continue in the editable workspace.');}
  return selected.data;
 };
 const imported=(rows:Awaited<ReturnType<typeof readExact>>)=>rows.every(l=>l.status==='imported'&&isUuid(l.component_id));
 const allSelected=(rows:Awaited<ReturnType<typeof readExact>>)=>rows.every(l=>l.status==='selected'&&l.component_id===null);

 // Safely handle legacy drafts that already have untouched unpriced placeholders
 // from the earlier Takeoff-first behavior, without ever overwriting user edits.
 await prepareDraftForPricedHandoff(opened.quoteId,{
  async readComponents(quoteId){
   const {data,error}=await admin.from('quote_components')
    .select('id,quote_id,component_library_id,name,material_rate,labour_rate,final_quantity,is_customer_visible,measurement_import_line_id,sort_order,calc_audit')
    .eq('quote_id',quoteId);
   if(error)throw Error(`Could not inspect linked draft components: ${error.message}`);
   return (data??[]) as QuoteComponentSnapshot[];
  },
  async readEntriesForComponents(componentIds){
   if(!componentIds.length)return [];
   const {data,error}=await admin.from('quote_component_entries')
    .select('id,quote_component_id,raw_value,value_after_waste,sort_order,entry_inputs')
    .in('quote_component_id',componentIds)
    .limit(5000);
   if(error)throw Error(`Could not inspect linked draft entries: ${error.message}`);
   return (data??[]) as QuoteComponentEntrySnapshot[];
  },
  async countRoofAreas(quoteId){
   const {count,error}=await admin.from('quote_roof_areas').select('id',{count:'exact',head:true}).eq('quote_id',quoteId);
   if(error)throw Error(`Could not inspect linked draft roof areas: ${error.message}`);
   return count??0;
  },
  async hasImportedLines(quoteId){
   const imports=await admin.from('quote_measurement_imports').select('id').eq('quote_id',quoteId).eq('company_id',access.companyId);
   if(imports.error||!imports.data?.length)return false;
   const lines=await admin.from('quote_measurement_import_lines')
    .select('id',{count:'exact',head:true})
    .in('import_id',imports.data.map(r=>r.id))
    .eq('status','imported');
   return !lines.error&&(lines.count??0)>0;
  },
  async deleteUnpricedPlaceholderComponents(quoteId,componentIds){
   if(!componentIds.length)return {error:null};
   const delEntries=await admin.from('quote_component_entries').delete().in('quote_component_id',componentIds);
   if(delEntries.error)return {error:delEntries.error.message};
   const delComps=await admin.from('quote_components').delete().eq('quote_id',quoteId).in('id',componentIds);
   return {error:delComps.error?.message??null};
  },
 });

 const retained=await readSession();ensure(!retained.error,'native import lookup');
 if(!retained.data){
  try{await stageReviewedHandoff(access,p,opened.quoteId,options.check,trace);}
  catch(original){try{await options.check();const rows=await readExact();ensure(imported(rows)||allSelected(rows)||rows.every(l=>l.status==='candidate'&&l.component_id===null),'concurrent stage differs');}catch{throw original;}}
 }
 const selected=await readExact();
 ensure(imported(selected)||allSelected(selected)||selected.every(l=>l.status==='candidate'&&l.component_id===null),'Some prepared items were excluded or changed in the native workspace. Continue in the editable workspace to review those choices.');
 if(!imported(selected)){
  await options.check();
  try{
   const selection=await admin.rpc('qc_select_intelligence_reviewed_handoff',{p:{permission_revision:access.permissionRevision,company_id:p.company,user_id:p.user,quote_id:opened.quoteId,job_id:p.jobId,job_revision:job.revision,fingerprint:p.fingerprint,source:p.source,library_id:p.collectionId,currency:p.currency,approved:true,session,lines:selected}});
   ensure(!selection.error,'Native selection changed. Refresh the saved review or open the existing workspace.');
  }catch(original){
   try{await options.check();const rows=await readExact();ensure(rows.every((l,i)=>l.id===selected[i].id)&&(imported(rows)||allSelected(rows)),'concurrent selection differs');}catch{throw original;}
  }
 }
 let receipt:Awaited<ReturnType<typeof confirmReviewedHandoff>>;
 try{receipt=await confirmReviewedHandoff(access,p,opened.quoteId,plan.id,lib,rules,options.check,trace);}
 catch(original){
  try{await options.check();const rows=await readExact();ensure(rows.every((l,i)=>l.id===selected[i].id)&&imported(rows),'native completion not terminal');receipt=await confirmReviewedHandoff(access,p,opened.quoteId,plan.id,lib,rules,options.check,trace);}catch{throw original;}
 }
 ensure(receipt.ok&&receipt.quoteId===opened.quoteId&&receipt.imported===plan.lines.length&&receipt.total===plan.lines.length,'All prepared items were not confirmed. Continue in the editable workspace to review the native result.');

 let unpricedImported:number|undefined;
 if(options.unpricedRoof){
  const pricedReqs=new Set((p.lines??[]).map(l=>l.requirement));
  const syncResult=await syncUnpricedMeasuredComponentsWithPorts({
   quoteId:opened.quoteId,job,roof:options.unpricedRoof,pricedRequirements:pricedReqs,planSelection,
  },createUnpricedSyncPorts(admin));
  if(syncResult.failed.length){
   throw Error(`Priced items were imported, but some additional measured items could not be verified (${syncResult.failed.map(f=>f.requirement).join(', ')}). Retry transfer to finish them without duplicating saved items.`);
  }
  unpricedImported=syncResult.added;
 }

 let drawingRetention:DrawingRetentionStatus|undefined;
 const planFiles=await resolvePlanFilesFromOptions(options,planSelection?.page??1);
 if(planFiles&&(planFiles.sourcePdf||planFiles.planImage)){
  drawingRetention=await retainWorkspaceDrawings({
   companyId:access.companyId,
   userId:access.userId,
   quoteId:opened.quoteId,
   planSelection,
   sourcePdf:planFiles.sourcePdf,
   planImage:planFiles.planImage,
  },createQuoteFileRetentionPorts(admin,access.companyId));
 }
 const context=nativeWorkspaceContext(job,options.packet,options.sources,[],planSelection);
 return {...workspaceResult(access.workspaceSlug,opened.quoteId,context,opened.reused,receipt.imported,unpricedImported,drawingRetention),reviewRequired:opened.reviewRequired,findings:opened.findings};
}
