import 'server-only';
import type {SupabaseClient} from '@supabase/supabase-js';
import {ensure} from '../contracts/validation';
import {buildMeasurementPlan,changeMeasurement,checkedMeasurement,eligibleMeasurementRoof,sameMeasurementBasis,
 type MeasurementRow,type MeasurementScope,type MeasurementStore,type MeasurementJob} from './unassigned-measurements';
import {attachedMeasurements} from './measurement-attachments.server';
import type {HeldMeasurementItem,MeasurementReviewStatus} from './measurement-observations';
import type {ReviewTaskPacket} from './review-tasks';
import {reviewedHandoffImportId,parseReviewedHandoffName} from '../roofing/reviewed-handoff';

type StoredMeasurement=Pick<MeasurementRow,'id'|'company_id'|'quote_id'|'measurement_value'|'source_geometry_id'|'entry_inputs'>&{job_id:string};

export function measurementStore(db:SupabaseClient,scope:MeasurementScope):MeasurementStore{
 const table=()=>db.from('intelligence_unassigned_measurements');
 const workspace={company_id:scope.companyId,quote_id:scope.quoteId,job_id:scope.jobId};
 return {
  async read(){
   const {data,error}=await table().select('id,company_id,quote_id,job_id,measurement_value,source_geometry_id,entry_inputs').match(workspace).order('id').limit(101);
   ensure(!error&&data&&data.length<=100,'Could not verify the saved unassigned measurements. Reopen Job Space.');
   return (data as StoredMeasurement[]).map(({job_id,...row})=>{
    ensure(job_id===scope.jobId,'Stored measurement belongs to another job.');
    return checkedMeasurement(scope,{...row,component_library_id:null,quote_roof_area_id:null,page_id:null,unassigned:true,
     measurement_type:row.entry_inputs?.evidence?.unit==='m'?'line':'point',measurement_unit:'meters',is_visible:false,canvas_points:null});
   });
  },
  async insert(rows){
   if(!rows.length)return;
   const records=rows.map(raw=>{
    const {id,company_id,quote_id,measurement_value,source_geometry_id,entry_inputs}=checkedMeasurement(scope,raw);
    return {id,company_id,quote_id,job_id:scope.jobId,measurement_value,source_geometry_id,entry_inputs};
   });
   const {error}=await table().insert(records);
   ensure(!error,'Some unassigned measurements could not be saved.');
  },
  async update(before,after){
   const next=checkedMeasurement(scope,after);
   const {data,error}=await table().update({
    measurement_value:next.measurement_value,entry_inputs:next.entry_inputs,
    source_geometry_id:next.source_geometry_id,updated_at:new Date().toISOString(),
   }).match(workspace).eq('id',before.id).eq('source_geometry_id',before.source_geometry_id).eq('measurement_value',before.measurement_value)
    .eq('entry_inputs->>version',String(before.entry_inputs.version)).select('id').maybeSingle();
   ensure(!error&&data?.id===before.id,'Another tab changed this measurement. Reload Job Space to see the saved value.');
  },
 };
}

export function draftMeasurementPlan(scope:MeasurementScope,job:MeasurementJob,packet?:ReviewTaskPacket,priced?:ReadonlySet<string>){
 // A suggestion or approval receipt alone does not create a component on the native quote.
 return buildMeasurementPlan(scope,job,eligibleMeasurementRoof(job,packet),priced);
}

export type DraftMeasurementView={
 id:string;version:number;label:string;unit:'m2'|'m'|'each';value:number;original:number;basis:string;source:string;
 reviewStatus:MeasurementReviewStatus;calibration:string;scope:MeasurementRow['entry_inputs']['evidence']['scope'];groupCount:number;status:'current'|'changed'|'held'|'reviewed';
 incoming?:{value:number;source:string;fingerprint:string;unit:'m2'|'m'|'each';scope:DraftMeasurementView['scope'];scopeOnly:boolean};
};
export type DraftView={rows:DraftMeasurementView[];revision:number;editable:boolean;held:number;heldItems?:HeldMeasurementItem[]};
const sourceLabel=(e:MeasurementRow['entry_inputs']['evidence'])=>e.sourceName+(e.page?' · page '+e.page:'')+' · '+e.sourceHash.slice(0,10);

/** Only a committed, linked native product takes over editing. A staged
 * review, even after a lost response, is never a permanent edit lock. */
export async function transferredMeasurements(db:SupabaseClient,scope:MeasurementScope,userId:string,stored?:MeasurementRow[]){
 const result=await attachedMeasurements(db,scope,stored);
 const importId=reviewedHandoffImportId(scope.companyId,scope.quoteId);
 const session=await db.from('quote_measurement_imports').select('source_name')
  .eq('id',importId).eq('quote_id',scope.quoteId).eq('company_id',scope.companyId).eq('user_id',userId).maybeSingle();
 ensure(!session.error,'Could not inspect the native estimate.');
 if(!session.data)return result;
 const receipt=parseReviewedHandoffName(session.data.source_name);
 ensure(receipt.jobId===scope.jobId,'The existing estimate came from another job. Inspect it in the builder.');
 const lines=await db.from('quote_measurement_import_lines').select('id,component_id,source_excerpt')
  .eq('import_id',importId).eq('company_id',scope.companyId).eq('user_id',userId).eq('status','imported');
 ensure(!lines.error&&lines.data,'Could not verify native product assignments.');
 if(!lines.data.length)return result;
 const products=await db.from('quote_components').select('id,measurement_import_line_id')
  .eq('quote_id',scope.quoteId).in('id',lines.data.map(line=>line.component_id));
 ensure(!products.error&&products.data,'Could not inspect the saved products.');
 for(const line of lines.data){
  const match=/^Candidate [a-f0-9]{64}; measurement [a-f0-9]{64}; ([a-z-]+); component [a-f0-9]{64}; review ([a-f0-9]{64})$/.exec(line.source_excerpt);
  if(match&&match[2]===receipt.fingerprint&&products.data.some(c=>c.id===line.component_id&&c.measurement_import_line_id===line.id))result.add(match[1]);
 }
 return result;
}

export async function readDraftView(
 db:SupabaseClient,scope:MeasurementScope,userId:string,job:MeasurementJob,packet:ReviewTaskPacket,
){
 const store=measurementStore(db,scope);
 const [quote,stored]=await Promise.all([
  db.from('quotes').select('status,entry_mode,measurement_system,acceptance_token,accepted_at,declined_at,withdrawn_at')
   .eq('id',scope.quoteId).eq('company_id',scope.companyId).eq('created_by_user_id',userId).single(),
  store.read(),
 ]);
 ensure(!quote.error&&quote.data,'Could not verify this native draft.');
 const q=quote.data,editable=q.status==='draft'&&q.entry_mode==='manual'&&q.measurement_system==='metric'
  &&q.acceptance_token==null&&q.accepted_at==null&&q.declined_at==null&&q.withdrawn_at==null;
 const plan=draftMeasurementPlan(scope,job,packet,new Set());
 const transferred=stored.length?await transferredMeasurements(db,scope,userId,stored):new Set<string>();
 const rows:DraftMeasurementView[]=[];
 for(const row of stored){
  const {evidence:e,version}=row.entry_inputs;
  const next=plan.rows.find(r=>r.id===row.id);
  const changed=!!next&&next.source_geometry_id!==row.source_geometry_id;
  const incoming=changed?{value:next.measurement_value,source:sourceLabel(next.entry_inputs.evidence),
   fingerprint:next.source_geometry_id,unit:next.entry_inputs.evidence.unit,
   scope:next.entry_inputs.evidence.scope,scopeOnly:sameMeasurementBasis(row,next)}:undefined;
  let status:DraftMeasurementView['status']=!next?'held':changed?'changed':'current';
  if(transferred.has(e.requirement))status='reviewed';
  rows.push({id:row.id,version,label:e.label,value:row.measurement_value,original:e.measured,unit:e.unit,basis:e.basis,
   source:sourceLabel(e),calibration:e.calibrationStatus+' · v'+e.calibrationVersion,groupCount:e.groups.length,
   scope:e.scope,status,reviewStatus:e.reviewStatus??(e.requirement==='fixings'||e.requirement==='labour'?'held':'confirmed'),...(incoming?{incoming}:{})});
 }
 const view:DraftView={rows,editable,revision:job.revision,held:plan.held,heldItems:plan.heldItems};
 return {view,store,stored,plan};
}


export async function editDraftMeasurement(
 db:SupabaseClient,scope:MeasurementScope,userId:string,job:MeasurementJob,packet:ReviewTaskPacket,
 body:Record<string,unknown>,check:()=>Promise<void>,
){
 const {view,store,stored,plan}=await readDraftView(db,scope,userId,job,packet);
 const row=stored.find(r=>r.id===body.measurementId),record=view.rows.find(r=>r.id===body.measurementId);
 ensure(view.editable&&row&&record&&record.version===body.version,'This measurement or quote has changed. Reload Job Space.');
 await check();
 if(body.operation==='accept'){
  const source=plan.rows.find(r=>r.id===row.id);
  ensure(source&&source.source_geometry_id===body.fingerprint&&record.status==='changed','Drawing changed. Review the current source again.');
  await changeMeasurement(store,row,{kind:'accept',source});
 }else if(body.operation==='edit'){
  ensure(record.scope!=='excluded','Restore this item to the quote scope before editing its quantity.');
  ensure(typeof body.value==='number'&&record.status==='current','Review this measurement against the current drawing first.');
  await changeMeasurement(store,row,{kind:'edit',value:body.value});
 }else throw Error('Choose a measurement action.');
}
