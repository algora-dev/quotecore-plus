import 'server-only';
import type {SupabaseClient} from '@supabase/supabase-js';
import {ensure} from '../contracts/validation';
import {nativeTakeoffEntryKey, summarizeIntelligenceTakeoff, type IntelligenceTakeoffRow} from '../../takeoff/intelligenceCanvas';

export async function readIntelligenceTakeoff(db:SupabaseClient,quoteId:string,companyId:string){
  const {data:pages,error}=await db.from('takeoff_pages').select('id,intelligence_import').eq('quote_id',quoteId)
    .not('intelligence_import','is',null);
  ensure(!error,'Could not verify saved Digital Takeoff measurements.');
  if(!pages?.length)return summarizeIntelligenceTakeoff([],[]);
  const pageIds=pages.map(page=>page.id);
  const {data,error:marksError}=await db.from('quote_takeoff_measurements')
    .select('page_id,component_library_id,measurement_type,measurement_unit,measurement_value,canvas_points,is_visible,entry_inputs')
    .eq('quote_id',quoteId).eq('company_id',companyId).in('page_id',pageIds).limit(1501);
  ensure(!marksError&&data&&data.length<=1500,'Could not verify saved Digital Takeoff measurements.');
  const marks=data as IntelligenceTakeoffRow[];
  const libraryIds=[...new Set(marks.flatMap(mark=>mark.component_library_id?[mark.component_library_id]:[]))];
  const systemNames=new Map<string,string>();
  const nativeEntries=new Set<string>();
  if(libraryIds.length){
    const {data:library,error:libraryError}=await db.from('component_library').select('id,name,is_system')
      .eq('company_id',companyId).in('id',libraryIds);
    ensure(!libraryError&&library,'Could not verify the saved Takeoff components.');
    for(const item of library)if(item.is_system)systemNames.set(item.id,item.name);
    const productIds=library.filter(item=>!item.is_system).map(item=>item.id);
    if(productIds.length){
      const {data:components,error:componentError}=await db.from('quote_components').select('id,component_library_id')
        .eq('quote_id',quoteId).in('component_library_id',productIds);
      ensure(!componentError&&components,'Could not verify the priced Takeoff components.');
      if(components.length){
        const libraryByComponent=new Map(components.map(component=>[component.id,component.component_library_id]));
        const {data:entries,error:entryError}=await db.from('quote_component_entries')
          .select('quote_component_id,page_id,entry_inputs').in('quote_component_id',components.map(component=>component.id))
          .in('page_id',pageIds).limit(1501);
        ensure(!entryError&&entries&&entries.length<=1500,'Could not verify the priced Takeoff entries.');
        for(const entry of entries){
          const source=entry.entry_inputs?.source_geometry_id;
          const component=libraryByComponent.get(entry.quote_component_id);
          if(typeof source==='string'&&entry.page_id&&component)nativeEntries.add(nativeTakeoffEntryKey(entry.page_id,component,source));
        }
      }
    }
  }
  return summarizeIntelligenceTakeoff(marks,pages.map(page=>({...page.intelligence_import,pageId:page.id})),{systemNames,nativeEntries});
}
