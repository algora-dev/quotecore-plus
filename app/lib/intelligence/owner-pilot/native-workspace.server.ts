import 'server-only';
import type {SupabaseClient} from '@supabase/supabase-js';
import type {Json} from '../../supabase/database.types';
import {createAdminClient} from '../../supabase/admin';
import {createSupabaseServerClient} from '../../supabase/server';
import {createQuoteAtomic,resolveQuoteCreationDefaults} from '../../billing/quote-creation';
import type {IntelligenceQuoteBinding} from '../../billing/quote-creation';
import {isUuid,type Access} from '../../smart-assistant/v2/contracts';
import {ensure} from '../contracts/validation';
import {canonicalJson} from '../policy/approval';
import {prepareBusinessMemory} from './business-memory';
import {parseMemory} from '../contracts/memory';
import {QUOTE_TEMPLATE_COLUMNS,resolveQuotePreferences,quotePreferenceReceipt,type QuoteTemplate} from './quote-preferences';
import {nativeWorkspaceContext,parseNativeWorkspaceContext,workspaceResult,type NativeWorkspaceContext,type NativeWorkspaceResult} from './native-workspace';
import type {ReviewTaskPacket,ReviewSourceSummary} from './review-tasks';
import type {State} from './core';
import {reviewedHandoff} from '../roofing/reviewed-handoff';
import {stageReviewedHandoff,confirmReviewedHandoff} from '../roofing/reviewed-handoff.server';
import {measurementLineSchema} from '../../measurements-import/domain';
import type {CostLibrary,CostPreview} from '../roofing/native-cost-review';
import type {supportTrace} from './diagnostics';

export type WorkspaceJob={id:string;revision:number;state:State};
export type WorkspaceOptions={check:()=>Promise<void>;packet:ReviewTaskPacket;sources:readonly ReviewSourceSummary[];collectionId?:string};
const asJson=(v:unknown):Json=>JSON.parse(JSON.stringify(v)) as Json;
const linkColumns='job_id,company_id,user_id,quote_id,context_revision,context';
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
 let context:NativeWorkspaceContext,quoteId:string,reused=!!existing.data;
 if(existing.data){
  ensure(isUuid(existing.data.quote_id),'The linked workspace was removed. Start a new Intelligence job to create a replacement.');
  context=nativeWorkspaceContext(job,options.packet,options.sources,parseNativeWorkspaceContext(existing.data.context).preferenceIssues);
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
  context=nativeWorkspaceContext(job,options.packet,options.sources,application.issues);
  const template=application.templateRevision?(templates.data as unknown as QuoteTemplate[]).find(t=>t.id===application.preference?.templateId)??null:null;
  const binding:IntelligenceQuoteBinding={jobId:job.id,jobRevision:job.revision,permissionRevision:access.permissionRevision,context:asJson(context),defaults:asJson(d),preferenceReceipt:quotePreferenceReceipt(application),preferenceSnapshot:asJson(application),rules:asJson(ruleSnapshot),template:asJson(template)};
  const notes=[`Prepared from Intelligence: ${job.state.title}`,`Source job: /${access.workspaceSlug}/intelligence?job=${job.id}`,'Complete missing information and review before sending.',...context.findings.map(f=>`${f.title}: ${f.found}`),...context.preferenceIssues].join('\n');
  await options.check();
  try{
   quoteId=await createQuoteAtomic(access.companyId,access.userId,{customerName:'Customer to confirm',jobName:job.state.title,notesInternal:notes,measurementSystem:'metric',entryMode:'manual',trade:creation.trade,componentCollectionId:options.collectionId??creation.componentCollectionId,currency:company.data.default_currency??'NZD',taxRate:Number(company.data.default_tax_rate??0),materialMarginPercent:d.material_margin_percent,laborMarginPercent:d.labor_margin_percent,materialMarginEnabled:d.material_margin_enabled,laborMarginEnabled:d.labor_margin_enabled,cqCompanyName:d.cq_company_name,cqCompanyAddress:d.cq_company_address,cqCompanyPhone:d.cq_company_phone,cqCompanyEmail:d.cq_company_email,cqCompanyLogoUrl:d.cq_company_logo_url,cqFooterText:d.cq_footer_text},binding);
  }catch(original){
   // A second tab may consume the final allowed quote slot for THIS same job
   // before this request reaches the native quota precheck. Adopt only its
   // authoritative persisted link; never retry creation or skip billing.
   try{
    await options.check();
    const winner=await user.from('intelligence_native_workspaces').select(linkColumns).eq('job_id',job.id).eq('company_id',access.companyId).eq('user_id',access.userId).maybeSingle();
    ensure(!winner.error&&winner.data&&isUuid(winner.data.quote_id),'no exact concurrent workspace');
    context=nativeWorkspaceContext(job,options.packet,options.sources,parseNativeWorkspaceContext(winner.data.context).preferenceIssues);
    const adopted=await admin.rpc('qc_ensure_intelligence_native_workspace',{p:{company_id:access.companyId,user_id:access.userId,job_id:job.id,job_revision:job.revision,permission_revision:access.permissionRevision,context,existing_only:true}});
    ensure(!adopted.error&&adopted.data===winner.data.quote_id,'concurrent workspace link changed');
    quoteId=winner.data.quote_id;reused=true;
   }catch{throw original;}
  }
 }
 await options.check();
 const [link,quote]=await Promise.all([user.from('intelligence_native_workspaces').select(linkColumns).eq('job_id',job.id).eq('company_id',access.companyId).eq('user_id',access.userId).single(),user.from('quotes').select('id,company_id,created_by_user_id').eq('id',quoteId).eq('company_id',access.companyId).eq('created_by_user_id',access.userId).single()]);
 ensure(!link.error&&!quote.error&&quote.data?.id===quoteId&&link.data?.quote_id===quoteId&&link.data.context_revision===job.revision&&canonicalJson(link.data.context)===canonicalJson(context),'Native workspace was not independently verified. Refresh the saved source job before retrying.');
 return workspaceResult(access.workspaceSlug,quoteId,context,reused);
}
/** The explicit completion intent uses the existing reviewed import planner and
 * existing native all-or-nothing confirmation. It adds no pricing/component
 * writer and cannot import a provisional calibration or unapproved purchase. */
export async function completeNativeQuotation(access:Access,job:WorkspaceJob,p:CostPreview,lib:CostLibrary,rules:unknown[],options:WorkspaceOptions,trace?:ReturnType<typeof supportTrace>):Promise<NativeWorkspaceResult>{
 ensure(p.company===access.companyId&&p.user===access.userId&&p.jobId===job.id&&p.jobRevision+1===job.revision&&job.state.roofCostReview?.fingerprint===p.fingerprint,'exact current reviewed completion');
 const opened=await openNativeWorkspace(access,job,{...options,collectionId:p.collectionId});
 const admin=createAdminClient() as unknown as SupabaseClient,user=await createSupabaseServerClient() as unknown as SupabaseClient;
 const plan=reviewedHandoff(p,opened.quoteId);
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
  // The native transaction may have committed in another request or its reply
  // may have been lost. Only an all-imported, unchanged terminal receipt can
  // enter this read-only replay. An uncertain selected state is never retried.
  try{await options.check();const rows=await readExact();ensure(rows.every((l,i)=>l.id===selected[i].id)&&imported(rows),'native completion not terminal');receipt=await confirmReviewedHandoff(access,p,opened.quoteId,plan.id,lib,rules,options.check,trace);}catch{throw original;}
 }
 ensure(receipt.ok&&receipt.quoteId===opened.quoteId&&receipt.imported===plan.lines.length&&receipt.total===plan.lines.length,'All prepared items were not confirmed. Continue in the editable workspace to review the native result.');
 const context=nativeWorkspaceContext(job,options.packet,options.sources);
 return {...workspaceResult(access.workspaceSlug,opened.quoteId,context,opened.reused,receipt.imported),reviewRequired:opened.reviewRequired,findings:opened.findings};
}
