import 'server-only';
import type {SupabaseClient} from '@supabase/supabase-js';
import {ensure} from '../contracts/validation';
import type {MeasurementRow,MeasurementScope} from './unassigned-measurements';

/** A receipt belongs to the private measurement. It survives normal native
 * quantity/rate edits, which replace calc_audit and can replace every entry.
 * A deliberate native deletion releases the source for another assignment. */
export async function attachedMeasurements(db:SupabaseClient,scope:MeasurementScope,stored?:MeasurementRow[]){
 let rows:Pick<MeasurementRow,'id'|'entry_inputs'>[]|undefined=stored;
 if(!rows){
  const {data,error}=await db.from('intelligence_unassigned_measurements').select('id,entry_inputs')
   .match({company_id:scope.companyId,job_id:scope.jobId,quote_id:scope.quoteId}).limit(101);
  ensure(!error&&data&&data.length<=100,'Could not verify the saved measurement assignments.');
  rows=data;
 }
 const receipts=rows.filter(r=>r.entry_inputs.attachment);
 if(!receipts.length)return new Set<string>();
 ensure(receipts.every(({id,entry_inputs:i})=>i.attachment?.componentId===id&&i.evidence.jobId===scope.jobId
  &&i.attachment.version+1===i.version),'The saved measurement assignment changed.');
 const {data,error}=await db.from('quote_components').select('id').eq('quote_id',scope.quoteId).in('id',receipts.map(r=>r.id));
 ensure(!error&&data,'Could not verify the attached products.');
 const live=new Set(data.map(c=>c.id));
 return new Set(receipts.filter(r=>live.has(r.id)).map(r=>r.entry_inputs.evidence.requirement));
}
