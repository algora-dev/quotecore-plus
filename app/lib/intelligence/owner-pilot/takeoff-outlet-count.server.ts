import 'server-only';
import type {SupabaseClient} from '@supabase/supabase-js';
import {outletCount} from '../../takeoff/outletBalance';
import {ensure} from '../contracts/validation';

/** Read through the signed-in workspace policy. A deleted product releases
 * its private source, just as it does in Quote Builder. */
export async function savedOutletCount(db:SupabaseClient,quoteId:string){
  const {data,error}=await db.from('intelligence_unassigned_measurements')
    .select('id,measurement_value,entry_inputs').eq('quote_id',quoteId)
    .eq('entry_inputs->evidence->>requirement','downpipe:outlets').maybeSingle();
  ensure(!error,'Could not verify the saved outlet count.');
  if(!data)return;
  const inputs=data.entry_inputs,evidence=inputs?.evidence,total=Number(data.measurement_value);
  ensure(inputs?.origin==='intelligence-draft-v1'&&evidence?.requirement==='downpipe:outlets'&&
    Number.isSafeInteger(total)&&total>0,'Check the saved outlet measurement in Quote Builder.');
  let attached=false;
  if(inputs.attachment){
    ensure(inputs.attachment.componentId===data.id,'Check the outlet product in Quote Builder.');
    const product=await db.from('quote_components').select('id').eq('quote_id',quoteId).eq('id',data.id).maybeSingle();
    ensure(!product.error,'Could not verify the outlet product.');
    attached=!!product.data;
  }
  return {sourceHash:evidence.sourceHash,page:evidence.page,total,edited:inputs.edited===true,attached};
}

export function pageOutletCount(receipt:{sourceHash?:string;page?:number;outlets?:unknown}|undefined,
  saved:Awaited<ReturnType<typeof savedOutletCount>>){
  const seeded=outletCount(receipt?.outlets);
  if(!receipt||!saved||receipt.sourceHash!==saved.sourceHash||receipt.page!==saved.page)return seeded;
  return {total:saved.total,pendingRuns:seeded?.pendingRuns??0,edited:saved.edited,attached:saved.attached};
}
