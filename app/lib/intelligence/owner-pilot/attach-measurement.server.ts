import 'server-only';
import type {SupabaseClient} from '@supabase/supabase-js';
import type {QuoteComponentRow,QuoteComponentEntryRow} from '../../types';
import {assertComponentCompatibleWithQuote} from '../../trades/assertCompatible';
import {buildDraft} from '../../smart-assistant/v2/draft-plan';
import {isUuid} from '../../smart-assistant/v2/contracts';
import {ensure} from '../contracts/validation';
import {isReservedPilotQuote} from '../quantities/pilot-takeoff-guard';
import {compatibleMeasurementComponent,measurementComponentSnapshot} from './measurement-component';
import type {ReviewTaskPacket} from './review-tasks';
import {outletAssignmentConflict,validMeasurementValue,type MeasurementJob,type MeasurementScope,type MeasurementRow} from './unassigned-measurements';
import {readDraftView,type DraftMeasurementView} from './unassigned-measurements.server';
import {readIntelligenceTakeoff} from './takeoff-measurements.server';

type Attachment={component:QuoteComponentRow;entries:QuoteComponentEntryRow[]};
type Request=Record<string,unknown>;
const outletTakeoffConflict='Outlet markers already have a product in Digital Takeoff. Remove those assignments before pricing the full count.';

function sameAttachment(row:MeasurementRow,record:DraftMeasurementView,body:Request){
 const receipt=row.entry_inputs.attachment;
 return record.status==='reviewed'&&receipt?.componentId===row.id&&receipt.libraryId===body.libraryId
  &&receipt.version===body.version&&record.version===receipt.version+1&&record.value===body.value
  &&receipt.confirmed===(body.confirmed===true);
}

async function savedAttachment(db:SupabaseClient,scope:MeasurementScope,id:string):Promise<Attachment>{
 const component=await db.from('quote_components').select('*').eq('quote_id',scope.quoteId).eq('id',id).single();
 ensure(!component.error&&component.data?.id===id&&component.data.quote_id===scope.quoteId,
  'Could not verify the attached product. Reopen Quote Builder.');
 const entries=await db.from('quote_component_entries').select('*').eq('quote_component_id',id).order('sort_order');
 ensure(!entries.error&&entries.data&&entries.data.every(e=>e.quote_component_id===id),
  'Could not verify the saved entries. Reopen Quote Builder.');
 return {component:component.data,entries:entries.data};
}

/** Only this native planner decides quantities, waste, pack purchases and
 * prices. Scalar mode keeps ordinary Quote Builder entry editing available.
 * The immutable evidence and receipt stay on the private source row. */
export async function attachDraftMeasurement(
 db:SupabaseClient,scope:MeasurementScope,userId:string,job:MeasurementJob,packet:ReviewTaskPacket,
 body:Request,check:()=>Promise<void>,permissionRevision:number,
):Promise<Attachment>{
 ensure(Number.isSafeInteger(permissionRevision)&&permissionRevision>=0&&body.operation==='attach'&&body.revision===job.revision&&job.id===scope.jobId
  &&packet.actorId===userId&&packet.jobId===job.id&&packet.revision===job.revision
  &&!isReservedPilotQuote(scope.quoteId)&&isUuid(body.libraryId),'Choose a current measurement and a matching library product.');
 const {view,stored}=await readDraftView(db,scope,userId,job,packet);
 const row=stored.find(r=>r.id===body.measurementId),record=view.rows.find(r=>r.id===body.measurementId);
 ensure(view.editable&&row&&record&&record.value===body.value&&validMeasurementValue(record.value,record.unit),
  'This quote or quantity changed. Reload the saved measurements.');
 if(sameAttachment(row,record,body)){
  await check();
  return savedAttachment(db,scope,row.id);
 }
 ensure(record.scope!=='excluded'&&row.entry_inputs.evidence.scope!=='excluded',
  'This measurement is excluded from the quote. Restore it to the quote scope in Intelligence before attaching a product.');
 ensure(record.version===body.version&&record.status==='current'&&record.reviewStatus!=='held',
  'Review this measurement against the current drawing before attaching it.');
 ensure((record.reviewStatus==='confirmed'&&record.scope==='applicable')||body.confirmed===true,
  'Confirm the saved quantity for pricing before attaching this measurement.');
 const [lib,quote]=await Promise.all([
  db.from('component_library').select('*').eq('company_id',scope.companyId).eq('id',body.libraryId).maybeSingle(),
  db.from('quotes').select('currency,trade,component_collection_id').eq('company_id',scope.companyId)
   .eq('created_by_user_id',userId).eq('id',scope.quoteId).single(),
 ]);
 const product=lib.data,q=quote.data;
 ensure(!lib.error&&product&&product.id===body.libraryId&&product.company_id===scope.companyId
  &&compatibleMeasurementComponent(record.unit,product),'Choose an active library product with a matching measurement unit.');
 ensure(!quote.error&&q?.trade==='roofing'&&isUuid(product.collection_id)
  &&(q.component_collection_id==null||q.component_collection_id===product.collection_id),
  'The quote or product library changed. Reopen Quote Builder.');
 ensure(measurementComponentSnapshot(product)===body.fingerprint,'The product changed. Reopen Quote Builder to check its current price.');
 ensure([product.default_material_rate,product.default_labour_rate].every(n=>typeof n==='number'&&Number.isFinite(n)&&n>=0),
  'Review the material and labour rates for this product.');
 await assertComponentCompatibleWithQuote({companyId:scope.companyId,quoteId:scope.quoteId,componentId:body.libraryId});
 const input={library_id:product.id,quantity:row.measurement_value,unit:record.unit,basis:'actual',pitch_type:'none',area_index:null};
 const draft=buildDraft({
  customerName:'',jobName:job.state.title,measurementSystem:'metric',pitch:0,trade:'roofing',
  collectionId:product.collection_id,areas:[],components:[input],
 },{currency:q.currency},[{...product,is_active:product.is_active!==false}]);
 const native={...draft.children.components[0],id:row.id};
 ensure(native.entry.raw_value===row.measurement_value&&native.final_quantity>0,'The saved quantity no longer matches this product.');
 await check();
 if(row.entry_inputs.evidence.requirement==='downpipe:outlets'){
  const takeoff=await readIntelligenceTakeoff(db,scope.quoteId,scope.companyId);
  if(outletAssignmentConflict(takeoff.outletPages))throw Error(outletTakeoffConflict);
 }
 const {error,data}=await db.rpc('qc_attach_intelligence_measurement',{p:{
  company_id:scope.companyId,quote_id:scope.quoteId,user_id:userId,job_id:job.id,job_revision:job.revision,
  permission_revision:permissionRevision,
  measurement_id:row.id,version:record.version,value:row.measurement_value,source_geometry_id:row.source_geometry_id,
  review_status:record.reviewStatus,confirmed:body.confirmed===true,library:product,currency:q.currency,native,
 }});
 if(error||data!==row.id){
  if(error?.code==='40001'&&error.message==='attach_outlet_takeoff_conflict')throw Error(outletTakeoffConflict);
  if(error?.code==='PGRST202'||error?.code==='42883')throw Error('Measurement attachment is not installed yet. Your saved measurements are still available.');
  // Another tab may have committed this exact request while we were pricing.
  // A different product, quantity or source version is never a successful retry.
  const fresh=await readDraftView(db,scope,userId,job,packet);
  const actual=fresh.stored.find(r=>r.id===row.id),current=fresh.view.rows.find(r=>r.id===row.id);
  ensure(fresh.view.editable&&actual&&current&&sameAttachment(actual,current,body),
   'Could not confirm this attachment. Check the current measurement, product and quote before retrying.');
 }
 await check();
 return savedAttachment(db,scope,row.id);
}
