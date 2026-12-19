import 'server-only';
import type {SupabaseClient} from '@supabase/supabase-js';
import {ensure} from '../contracts/validation';
import {summarizeIntelligenceTakeoff,type IntelligenceTakeoffRow} from '../../takeoff/intelligenceCanvas';

export async function readIntelligenceTakeoff(db:SupabaseClient,quoteId:string,companyId:string){
  const {data:pages,error}=await db.from('takeoff_pages').select('id,intelligence_import').eq('quote_id',quoteId)
    .not('intelligence_import','is',null);
  ensure(!error,'Could not verify saved Digital Takeoff measurements.');
  if(!pages?.length)return summarizeIntelligenceTakeoff([],[]);
  const {data,error:marksError}=await db.from('quote_takeoff_measurements')
    .select('page_id,measurement_type,measurement_unit,measurement_value,canvas_points,is_visible,entry_inputs')
    .eq('quote_id',quoteId).eq('company_id',companyId).in('page_id',pages.map(page=>page.id))
    .eq('entry_inputs->>origin','intelligence-canvas-v1').limit(1501);
  ensure(!marksError&&data&&data.length<=1500,'Could not verify saved Digital Takeoff measurements.');
  return summarizeIntelligenceTakeoff(data as IntelligenceTakeoffRow[],pages.map(page=>page.intelligence_import));
}
