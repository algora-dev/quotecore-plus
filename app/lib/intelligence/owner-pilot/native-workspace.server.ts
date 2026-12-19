import 'server-only';
import {createHash} from 'node:crypto';
import {randomNonce,signHmacToken,verifyHmacToken} from '../../security/hmacToken';
import {readIntelligenceTakeoff} from './takeoff-measurements.server';
import {attachedMeasurements} from './measurement-attachments.server';
import {carriedDrainageReview} from './drainage-review-revision';
import {checkReviewedMeasurements,eligibleMeasurementRoof,syncMeasurementPlan,type NativeMeasurementSummary} from './unassigned-measurements';
import {draftMeasurementPlan,measurementStore,transferredMeasurements} from './unassigned-measurements.server';
import {sumStoredMeasurements} from '../../smart-assistant/v2/storage-number';
import sharp from 'sharp';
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
import {QUOTE_TEMPLATE_COLUMNS,resolveQuotePreferences,quotePreferenceReceipt,quoteProfileScope,type QuoteTemplate} from './quote-preferences';
import {nativeWorkspaceContext,parseNativeWorkspaceContext,workspaceResult,type DrawingRetentionStatus,type LinkedWorkspaceSummary,type NativeWorkspaceContext,type NativeWorkspaceResult} from './native-workspace';
import {
 classifyLinkedWorkspaceState,
 existingVerifiedPlan,
 resolveSelectedPlanSelection,
 retainWorkspaceDrawings,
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
import {reviewedHandoff,reviewedHandoffImportId} from '../roofing/reviewed-handoff';
import {stageReviewedHandoff,confirmReviewedHandoff} from '../roofing/reviewed-handoff.server';
import {measurementLineSchema} from '../../measurements-import/domain';
import type {CostLibrary,CostPreview} from '../roofing/native-cost-review';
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
 /** Save internal scalar measurements independently from priced components. */
 saveMeasurements?:boolean;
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
   const {data,error}=await admin.storage.from(BUCKETS.QUOTE_DOCUMENTS).download(storagePath);
   if(error||!data||!data.size)return {exists:false};
   const hash=createHash('sha256').update(Buffer.from(await data.arrayBuffer())).digest('hex');
   return {exists:true,size:data.size,mime:data.type,hash};
  },
  async removeStorageObject(storagePath){
   const registered=await admin.from('quote_files').select('id').eq('company_id',companyId).eq('storage_path',storagePath).limit(1);
   if(registered.error||registered.data?.length)return;
   if(await isCustomUsageCompany(companyId)){
    await cleanupUnregisteredCustomObject({companyId,bucket:BUCKETS.QUOTE_DOCUMENTS,path:storagePath}).catch(()=>{});
    return;
   }
   await admin.storage.from(BUCKETS.QUOTE_DOCUMENTS).remove([storagePath]).catch(()=>{});
  },
 };
}

function createTransferReader(admin:SupabaseClient){
 return {
  async readComponents(quoteId:string):Promise<QuoteComponentSnapshot[]>{
   const {data,error}=await admin.from('quote_components')
    .select('id,quote_id,component_library_id,name,material_rate,labour_rate,final_quantity,priced_quantity,is_customer_visible,measurement_import_line_id,sort_order,calc_audit')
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
  imageHash:planSelection?.imageHash,
  selectedPage:planSelection?.page,
  coordinateBasis:planSelection?.coordinateBasis,
 },ports);
}

/** A priced import is terminal only for the exact saved review and when
 * every imported line still points at its own persisted quote component. */
async function inspectWorkspaceTransfer(
 db:SupabaseClient,companyId:string,userId:string,quoteId:string,job:WorkspaceJob,
){
 const ports=createTransferReader(db);
 const components=await ports.readComponents(quoteId);
 const receipt=carriedDrainageReview(job.state,job.revision);
 const currentReview=receipt?.actor===userId?receipt:undefined;
 const imported=new Set<string>();
 const expected=currentReview?.selections.length??0;
 if(currentReview&&expected){
  const importId=reviewedHandoffImportId(companyId,quoteId);
  const session=await db.from('quote_measurement_imports').select('source_name,extracted_count')
   .eq('id',importId).eq('quote_id',quoteId).eq('company_id',companyId).eq('user_id',userId).maybeSingle();
  ensure(!session.error,'Could not inspect the saved transfer.');
  const sourceName=`Intelligence candidate ${currentReview.fingerprint} ${job.id} ${currentReview.jobRevision+1} ${currentReview.source}`;
  if(session.data?.source_name===sourceName&&session.data.extracted_count===expected){
   const lines=await db.from('quote_measurement_import_lines').select('id,status,component_id')
    .eq('import_id',importId).eq('company_id',companyId).eq('user_id',userId);
   ensure(!lines.error&&lines.data,'Could not inspect the saved transfer lines.');
   if(lines.data.length===expected){
    for(const line of lines.data){
     const component=components.find(c=>c.id===line.component_id&&c.measurement_import_line_id===line.id);
     if(line.status==='imported'&&component){
      const entries=await ports.readEntries(component.id);
      if(entries.length&&entries.every(e=>e.quote_component_id===component.id&&Number.isFinite(Number(e.raw_value))&&Number.isFinite(Number(e.value_after_waste)))
       &&sumStoredMeasurements(entries.map(e=>Number(e.value_after_waste)))===Number(component.final_quantity))imported.add(component.id);
     }
    }
   }
  }
 }
 const state=classifyLinkedWorkspaceState(components,imported,expected);
 const scope={companyId,quoteId,jobId:job.id};
 const takeoff=await readIntelligenceTakeoff(db,quoteId,companyId);
 const plan=draftMeasurementPlan(scope,job,undefined,takeoff.requirements);
 // An older unpriced component is already a native editable home. Never
 // create a second quantity for it or silently rewrite its saved entries.
 const legacy=legacyRequirements(components);
 const assigned=plan.rows.length&&components.length?await transferredMeasurements(db,scope,userId):new Set<string>();
 plan.rows=plan.rows.filter(({entry_inputs:{evidence:e}})=>!legacy.has(e.requirement)&&!assigned.has(e.requirement));
 const measurements=await syncMeasurementPlan(plan,measurementStore(db,scope),true);
 return {...state,...measurements,legacyMeasurementCount:legacy.size};
}

export async function readLinkedWorkspaces(
 db:SupabaseClient,
 companyId:string,
 userId:string,
 workspaceSlug='',
 jobIds?:string[],
 jobsById?:ReadonlyMap<string,WorkspaceJob>,
 verifiedDrawings?:{quoteId:string;drawingRetention:DrawingRetentionStatus},
):Promise<Record<string,LinkedWorkspaceSummary>>{
 let q=db.from('intelligence_native_workspaces').select('job_id,quote_id,context_revision,context').eq('company_id',companyId).eq('user_id',userId);
 if(jobIds?.length)q=q.in('job_id',jobIds);
 const res=await q.limit(200);
 if(res.error||!res.data?.length)return {};
 const out:Record<string,LinkedWorkspaceSummary>={};
 for(const row of res.data){
  if(!isUuid(row.job_id)||!isUuid(row.quote_id))continue;
  const href=workspaceSlug?`/${workspaceSlug}/quotes/${row.quote_id}`:`/quotes/${row.quote_id}`;
  let title:string|undefined;
  try{title=parseNativeWorkspaceContext(row.context).title;}catch{}
  const job=jobsById?.get(row.job_id);
  const [transfer,drawingRetention]=job?await Promise.all([
   inspectWorkspaceTransfer(db,companyId,userId,row.quote_id,job).catch(()=>({transferUnavailable:true})),
   verifiedDrawings?.quoteId===row.quote_id?verifiedDrawings.drawingRetention:verifyLinkedQuoteDrawings(db,companyId,row.quote_id,job.state).catch(()=>undefined),
  ]):[{},undefined];
  out[row.job_id]={
   quoteId:row.quote_id,href,customerHref:`${href}/customer-edit`,takeoffHref:`${href}/takeoff`,
   jobName:title,contextRevision:Number(row.context_revision??1),...transfer,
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

function legacyRequirements(components:QuoteComponentSnapshot[]){
 return new Set(components.flatMap(c=>{
  const audit=c.calc_audit as Record<string,unknown>|null;
  return audit?.intelligenceUnpriced===true&&typeof audit.requirement==='string'?[audit.requirement]:[];
 }));
}

export async function syncWorkspaceDraftMeasurements(admin:SupabaseClient,access:Access,job:WorkspaceJob,quoteId:string,options:Pick<WorkspaceOptions,'packet'|'check'>,priced?:ReadonlySet<string>,takeoffRequirements?:ReadonlySet<string>){
 const scope={companyId:access.companyId,quoteId,jobId:job.id};
 const represented=takeoffRequirements??(await readIntelligenceTakeoff(admin,quoteId,access.companyId)).requirements;
 const plan=draftMeasurementPlan(scope,job,options.packet,new Set([...represented,...(priced??[])]));
 if(!plan.rows.length)return {heldMeasurementCount:plan.held,unassignedCount:0,measuredTransferComplete:!plan.blocked};
 ensure(access.permissions.components==='edit','Edit permission is required to transfer measurements.');
 const components=await createTransferReader(admin).readComponents(quoteId);
 const legacy=legacyRequirements(components);
 const assigned=components.length?await transferredMeasurements(admin,scope,access.userId):new Set<string>();
 plan.rows=plan.rows.filter(({entry_inputs:{evidence:e}})=>!legacy.has(e.requirement)&&!assigned.has(e.requirement));
 await options.check();
 await checkMeasurementDraft(admin,access,quoteId);
 const result=await syncMeasurementPlan(plan,measurementStore(admin,scope));
 await options.check();
 return result;
}

async function checkMeasurementDraft(admin:SupabaseClient,access:Access,quoteId:string){
 ensure(access.permissions.components==='edit','Edit permission is required to transfer measurements.');
 const quote=await admin.from('quotes').select('status,entry_mode,measurement_system,acceptance_token,accepted_at,declined_at,withdrawn_at')
  .eq('id',quoteId).eq('company_id',access.companyId).eq('created_by_user_id',access.userId).single();
 const q=quote.data;
 ensure(!quote.error&&q?.status==='draft'&&q.entry_mode==='manual'&&q.measurement_system==='metric'
  &&q.acceptance_token==null&&q.accepted_at==null&&q.declined_at==null&&q.withdrawn_at==null,
  'Measurements can only be transferred to your editable, unsent native draft.');

}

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
  const profile=quoteProfileScope(job.state,planSelection);
  const application=resolveQuotePreferences(memory,access.companyId,templates.data as unknown as QuoteTemplate[],profile),d=application.defaults;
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
 const result=workspaceResult(access.workspaceSlug,quoteId,context,reused,undefined,undefined,drawingRetention);
 if(!options.saveMeasurements)return result;
 const measurements=await syncWorkspaceDraftMeasurements(admin,access,job,quoteId,options);
 return {...result,...measurements};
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
 exp:number;
 nonce:string;
 purpose:'intelligence-plan-v1';
 companyId:string;
 userId:string;
 quoteId:string;
 jobId:string;
 revision:number;
 sourceHash:string;
 page:number;
 hash:string;
 size:number;
 path:string;
};

async function checkedPlanUpload(access:Access,job:WorkspaceJob,input:{quoteId:string;page:number;hash:string}){
 authorizeWorkspace(access);
 const selection=resolveSelectedPlanSelection(job.state);
 ensure(selection?.sourceKind==='pdf'&&input.page===selection.page&&isUuid(input.quoteId)&&/^[a-f0-9]{64}$/.test(input.hash),'The selected PDF page changed. Refresh the job.');
 const user=await createSupabaseServerClient() as unknown as SupabaseClient;
 const link=await user.from('intelligence_native_workspaces').select('quote_id').eq('job_id',job.id).eq('company_id',access.companyId).eq('user_id',access.userId).maybeSingle();
 ensure(!link.error&&link.data?.quote_id===input.quoteId,'Linked Job Space does not match this job.');
 ensure(!selection.imageHash||selection.imageHash===input.hash,'The retained plan image changed. Refresh the job and verify the selected plan page.');
 return selection;
}

function verifiedPlanBeforeUpload(admin:SupabaseClient,companyId:string,quoteId:string,selection:NonNullable<ReturnType<typeof resolveSelectedPlanSelection>>){
 return existingVerifiedPlan({
  companyId,quoteId,sourceKind:'pdf',sourceHash:selection.sourceHash,imageHash:selection.imageHash,
  selectedPage:selection.page,coordinateBasis:selection.coordinateBasis,
 },createQuoteFileRetentionPorts(admin,companyId));
}

/** Only a server-issued, expiring receipt can promote a staged image.
 * The client never names a registered quote object to read or remove. */
export async function mintNativeWorkspacePlanImageUpload(
 access:Access,job:WorkspaceJob,input:{quoteId:string;page:number;size:number;hash:string},
){
 const selection=await checkedPlanUpload(access,job,input);
 ensure(Number.isSafeInteger(input.size)&&input.size>0&&input.size<=MAX_PNG,'Valid rendered plan page size required');
 const admin=createAdminClient() as unknown as SupabaseClient;
 const current=await verifiedPlanBeforeUpload(admin,access.companyId,input.quoteId,selection);
 if(current)return {alreadyVerified:true as const,drawingRetention:current};
 const mint=await mintQuoteDocumentUploadUrl({
  scope:{kind:'pending'},filename:`intelligence-plan-p${input.page}.png`,contentType:'image/png',claimedSize:input.size,
 });
 if(!mint.ok)throw Error(mint.message);
 const receipt=signHmacToken<PlanUploadReceipt>({
  purpose:'intelligence-plan-v1',companyId:access.companyId,userId:access.userId,quoteId:input.quoteId,
  jobId:job.id,revision:job.revision,sourceHash:selection.sourceHash,page:selection.page,
  path:mint.storagePath,size:input.size,hash:input.hash,exp:Date.now()+15*60*1000,nonce:randomNonce(),
 },'SUPABASE_SERVICE_ROLE_KEY');
 return {alreadyVerified:false as const,bucket:mint.bucket,storagePath:mint.storagePath,token:mint.token,receipt};
}

export async function commitNativeWorkspacePlanImageUpload(
 access:Access,job:WorkspaceJob,input:{quoteId:string;receipt:string;page:number;hash:string;fileName:string},
):Promise<{quoteId:string;drawingRetention:DrawingRetentionStatus}>{
 const selection=await checkedPlanUpload(access,job,input);
 const receipt=verifyHmacToken<PlanUploadReceipt>(input.receipt,'SUPABASE_SERVICE_ROLE_KEY');
 ensure(receipt?.purpose==='intelligence-plan-v1'&&receipt.companyId===access.companyId&&receipt.userId===access.userId
  &&receipt.quoteId===input.quoteId&&receipt.jobId===job.id&&receipt.revision===job.revision
  &&receipt.sourceHash===selection.sourceHash&&receipt.page===selection.page&&receipt.hash===input.hash
  &&receipt.path.startsWith(`${access.companyId}/_pending/`)&&isUuid(receipt.path.split('/')[2]?.replace(/\.png$/,''))
  &&receipt.path.split('/').length===3,'This upload is invalid or expired. Retry drawing copy.');
 const admin=createAdminClient() as unknown as SupabaseClient;
 const storage=admin.storage.from(BUCKETS.QUOTE_DOCUMENTS);
 const ports=createQuoteFileRetentionPorts(admin,access.companyId);
 const current=await verifiedPlanBeforeUpload(admin,access.companyId,input.quoteId,selection);
 if(current){
  await ports.removeStorageObject(receipt.path).catch(()=>{});
  return {quoteId:input.quoteId,drawingRetention:current};
 }
 const downloaded=await storage.download(receipt.path);
 ensure(!downloaded.error&&downloaded.data&&downloaded.data.size===receipt.size&&receipt.size<=MAX_PNG,'Uploaded plan page could not be read. Retry drawing copy.');
 const bytes=Buffer.from(await downloaded.data.arrayBuffer());
 ensure(createHash('sha256').update(bytes).digest('hex')===receipt.hash,'Rendered plan checksum changed. Retry drawing copy.');
 const meta=await sharp(bytes,{limitInputPixels:16000000}).metadata();
 ensure(meta.format==='png'&&meta.width&&meta.height&&meta.width>=200&&meta.height>=200&&meta.width*meta.height<=16000000&&(meta.pages??1)===1,'Rendered plan image format or dimensions are unsupported.');
 if(selection.coordinateBasis){
  const {width,height}=selection.coordinateBasis;
  // Browser PDF viewport dimensions already incorporate the page rotation.
  const expectedRatio=width/height;
  ensure(Math.abs((meta.width/meta.height)/expectedRatio-1)<=0.02,'Rendered image differs from the selected page frame.');
 }
 const drawingRetention=await retainWorkspaceDrawings({
  companyId:access.companyId,userId:access.userId,quoteId:input.quoteId,
  planSelection:{...selection,imageHash:receipt.hash},
  planImage:{name:input.fileName,bytes,hash:receipt.hash,page:receipt.page,width:meta.width,height:meta.height},
 },ports);
 // Only this unregistered staging object is eligible for cleanup. Ordinary
 // quote attachments live in a disjoint folder and never reach this call.
 await ports.removeStorageObject(receipt.path).catch(()=>{});
 return {quoteId:input.quoteId,drawingRetention};
}

/** The explicit completion intent uses the existing reviewed import planner and
 * existing native all-or-nothing confirmation. It adds no pricing/component
 * writer and cannot import a provisional calibration or unapproved purchase. */
export async function completeNativeQuotation(access:Access,job:WorkspaceJob,p:CostPreview,lib:CostLibrary,rules:unknown[],options:WorkspaceOptions,trace?:ReturnType<typeof supportTrace>):Promise<NativeWorkspaceResult>{
 ensure(p.company===access.companyId&&p.user===access.userId&&p.jobId===job.id&&p.jobRevision+1===job.revision&&job.state.roofCostReview?.fingerprint===p.fingerprint,'exact current reviewed completion');
 const eligible=eligibleMeasurementRoof(job,options.packet);
 ensure(eligible&&eligible.source===p.source&&eligible.sourceHash===p.sourceHash,'Review the current roof measurements before transferring the estimate. The manual workspace remains available.');
 const opened=await openNativeWorkspace(access,job,{...options,saveMeasurements:false,readPlanFile:undefined,readPlanFiles:undefined,collectionId:p.collectionId});
 const admin=createAdminClient() as unknown as SupabaseClient,user=await createSupabaseServerClient() as unknown as SupabaseClient;
 const plan=reviewedHandoff(p,opened.quoteId);
 const priced=new Set((p.lines??[]).map(line=>line.requirement));
 const scope={companyId:access.companyId,quoteId:opened.quoteId,jobId:job.id};
 const currentMeasurements=options.saveMeasurements?draftMeasurementPlan(scope,job,options.packet,new Set()):null;
 const checkReviewed=async()=>{
  await options.check();
  if(currentMeasurements){
   const store=measurementStore(admin,scope);
   const attached=await attachedMeasurements(admin,scope,await store.read());
   ensure(![...priced].some(requirement=>attached.has(requirement)),'A measurement is already attached in Quote Builder. Review the existing item before transferring this estimate.');
   await checkReviewedMeasurements(store,currentMeasurements,priced);
  }
 };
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

 // The native stage and confirmation enforce an empty draft under lock.
 // Existing placeholders and manual rows stay intact for review in Job Space.
 const retained=await readSession();ensure(!retained.error,'native import lookup');
 if(!retained.data){
  try{await stageReviewedHandoff(access,p,opened.quoteId,checkReviewed,trace);}
  catch(original){try{await options.check();const rows=await readExact();ensure(imported(rows)||allSelected(rows)||rows.every(l=>l.status==='candidate'&&l.component_id===null),'concurrent stage differs');}catch{throw original;}}
 }
 const selected=await readExact();
 ensure(imported(selected)||allSelected(selected)||selected.every(l=>l.status==='candidate'&&l.component_id===null),'Some prepared items were excluded or changed in the native workspace. Continue in the editable workspace to review those choices.');
 if(!imported(selected)){
  await checkReviewed();
  try{
   const selection=await admin.rpc('qc_select_intelligence_reviewed_handoff',{p:{permission_revision:access.permissionRevision,company_id:p.company,user_id:p.user,quote_id:opened.quoteId,job_id:p.jobId,job_revision:job.revision,fingerprint:p.fingerprint,source:p.source,library_id:p.collectionId,currency:p.currency,approved:true,session,lines:selected}});
   ensure(!selection.error,'Native selection changed. Refresh the saved review or open the existing workspace.');
  }catch(original){
   try{await options.check();const rows=await readExact();ensure(rows.every((l,i)=>l.id===selected[i].id)&&(imported(rows)||allSelected(rows)),'concurrent selection differs');}catch{throw original;}
  }
 }
 let receipt:Awaited<ReturnType<typeof confirmReviewedHandoff>>;
 try{receipt=await confirmReviewedHandoff(access,p,opened.quoteId,plan.id,lib,rules,imported(selected)?options.check:checkReviewed,trace);}
 catch(original){
  try{await options.check();const rows=await readExact();ensure(rows.every((l,i)=>l.id===selected[i].id)&&imported(rows),'native completion not terminal');receipt=await confirmReviewedHandoff(access,p,opened.quoteId,plan.id,lib,rules,options.check,trace);}catch{throw original;}
 }
 ensure(receipt.ok&&receipt.quoteId===opened.quoteId&&receipt.imported===plan.lines.length&&receipt.total===plan.lines.length,'All prepared items were not confirmed. Continue in the editable workspace to review the native result.');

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
 const measurements:Partial<NativeMeasurementSummary>=options.saveMeasurements?await syncWorkspaceDraftMeasurements(admin,access,job,opened.quoteId,options,priced):{};
 return {...workspaceResult(access.workspaceSlug,opened.quoteId,context,opened.reused,receipt.imported,undefined,drawingRetention),...measurements,reviewRequired:opened.reviewRequired,findings:opened.findings};
}
