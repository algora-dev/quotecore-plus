import 'server-only';
import type {SupabaseClient} from '@supabase/supabase-js';
import {readWorkflowVocabulary,readWorkflowEpoch} from '../../smart-assistant/workflow-controller/configuration.server';
import type {RoofComponentMetadata} from './component-vocabulary';
/** Reuse existing company concept assignments, regardless of whether the user
 * enabled the voice interface. No mutation, no assistant access expansion. */
export async function readRoofComponentMetadata(client:SupabaseClient,company:string):Promise<RoofComponentMetadata>{
 try{
  const v=await readWorkflowVocabulary(client,company);
  const {data,error,count}=await (client as any).from('assistant_v2_library_members').select('component_id,collection_id,concept_key',{count:'exact'}).eq('company_id',company).order('component_id').limit(1001);
  if(error||!Array.isArray(data)||data.length>1000||count!==data.length||await readWorkflowEpoch(client,company)!==v.epoch)throw Error('Incomplete vocabulary');
  return {available:true,concepts:v.concepts,assignments:data.map((m:any)=>({id:m.component_id,collectionId:m.collection_id,conceptKey:m.concept_key}))};
 }catch{return {available:false,concepts:[],assignments:[]};}
}
