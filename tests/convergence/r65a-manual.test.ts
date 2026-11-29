import test from 'node:test';
import assert from 'node:assert/strict';
import {setManualClient,recalcComponentFromEntries,recalcAllQuoteComponents} from './r65a-manual-harness.generated';
import {computeMaterialCostByStrategy} from '../../app/lib/pricing/engine';
const componentId='comp';
const makeClient=(fault?:string, overrides:Record<string,unknown>={}, libOverrides:Record<string,unknown>={})=>{
 const entries=[{raw_value:.12,value_after_waste:.12,sort_order:0,pitch_degrees:0},{raw_value:.16,value_after_waste:.16,sort_order:1,pitch_degrees:0}];
 const comp={id:componentId,name:'Cover',component_library_id:'lib',measurement_type:'area',material_rate:1,labour_rate:5,pitch_type:'rafter',calc_pitch_degrees:30,...overrides};
 const library={pricing_strategy:'per_pack_area',pack_price:100,pack_size:.04,pack_coverage_m2:null,sold_by:null,cover_width_mm:null,...libOverrides};
 let writes:Record<string,unknown>[]=[];
 const result=(data:unknown,fail=false)=>Promise.resolve({data:fail?null:data,error:fail?Error('injected'):null});
 const client={from(table:string){return {
  select(columns:string){return {eq(){
   if(table==='quote_component_entries')return result(entries,fault==='entries');
   if(table==='component_library')return {maybeSingle:()=>result(fault==='library-missing'?null:fault==='bad-pack'?{...library,pack_size:null}:fault==='bad-cover'?{...library,sold_by:'lineal',cover_width_mm:0}:library,fault==='library')};
   if(table==='quote_components'&&columns==='id')return result([{id:componentId}],fault==='list');
   return {single:()=>result(comp,fault==='component')};
  }};},
  update(row:Record<string,unknown>){writes.push(row);return {eq(){return {select(){return {single:()=>result(fault==='zero-row'?null:{id:componentId},fault==='update')};}};}};}
 };}};
 return {client,writes};
};
test('actual manual recalc function uses same native pack calculation and audit',async()=>{
 const f=makeClient();setManualClient(f.client);const result=await recalcComponentFromEntries(componentId);
 assert.equal(result.final_quantity,.28);assert.equal(result.material_cost,700);assert.equal(result.priced_quantity,7);assert.ok(Math.abs(result.labour_cost-1.4)<1e-12);assert.equal(f.writes.length,1);
 const audit=f.writes[0].calc_audit as Record<string,unknown>;assert.equal(audit.materialCost,result.material_cost);assert.equal(audit.packCount,7);assert.equal(audit.packDataMissing,false);
 assert.equal(computeMaterialCostByStrategy({strategy:'per_pack_area',totalQuantity:.28,materialRate:1,packPrice:100,packSize:.04,packCoverageM2:null}).cost,result.material_cost);
});
test('failed source read or invalid configuration cannot overwrite stored costs',async()=>{
 for(const fault of ['entries','component','library','library-missing','bad-pack','bad-cover']){const f=makeClient(fault);setManualClient(f.client);await assert.rejects(recalcComponentFromEntries(componentId));assert.equal(f.writes.length,0,fault);}
 const f=makeClient(undefined,{units_per_area_enabled:true,units_per_area:null});setManualClient(f.client);await assert.rejects(recalcComponentFromEntries(componentId));assert.equal(f.writes.length,0);
});
test('manual update failure or zero affected rows cannot return success',async()=>{
 for(const fault of ['update','zero-row']){const f=makeClient(fault);setManualClient(f.client);await assert.rejects(recalcComponentFromEntries(componentId));assert.equal(f.writes.length,1);}
});
test('failed full quote component list read cannot silently return success',async()=>{const f=makeClient('list');setManualClient(f.client);await assert.rejects(recalcAllQuoteComponents('quote'));assert.equal(f.writes.length,0);});

test('native lineal-cover recalculation uses saved width, exact purchase count, and m² for required units',async()=>{
 const f=makeClient(undefined,{measurement_type:'lineal',cover_width_mm:40,units_per_area_enabled:true,units_per_area:25},{sold_by:'lineal',cover_width_mm:40,pricing_strategy:'per_pack_length',pack_size:1});
 setManualClient(f.client);const result=await recalcComponentFromEntries(componentId);
 assert.equal(result.priced_quantity,7);assert.equal(result.material_cost,700);assert.equal(result.required_units,7);
 const a=f.writes[0].calc_audit as Record<string,unknown>;assert.equal(a.packCount,7);assert.deepEqual(a.coverBasis,{areaM2:.28,widthMm:40});assert.equal(a.materialCost,result.material_cost);
});
test('changed or ambiguous effective cover and wrong pack dimension hold before replacing totals',async()=>{
 for(const [c,l] of [
  [{measurement_type:'lineal',cover_width_mm:50},{sold_by:'lineal',cover_width_mm:40,pricing_strategy:'per_pack_length',pack_size:1}],
  [{measurement_type:'lineal',cover_width_mm:null},{sold_by:'lineal',cover_width_mm:40,pricing_strategy:'per_pack_length',pack_size:1}],
  [{measurement_type:'lineal',cover_width_mm:40},{sold_by:null,cover_width_mm:40,pricing_strategy:'per_unit'}],
  [{measurement_type:'area',cover_width_mm:40},{sold_by:'lineal',cover_width_mm:40,pricing_strategy:'per_pack_length',pack_size:1}],
  [{measurement_type:'lineal',cover_width_mm:40},{sold_by:'lineal',cover_width_mm:40,pricing_strategy:'per_pack_area'}],
 ] as const){const f=makeClient(undefined,c,l);setManualClient(f.client);await assert.rejects(recalcComponentFromEntries(componentId));assert.equal(f.writes.length,0);}
});
test('DB decimal strings normalize without mistaking a null pack price for zero',async()=>{
 const f=makeClient(undefined,{labour_rate:'5'},{pack_price:'100',pack_size:'0.04'});setManualClient(f.client);const r=await recalcComponentFromEntries(componentId);assert.equal(r.material_cost,700);assert.equal(r.labour_cost,1.4);
 const g=makeClient(undefined,{}, {pack_price:null});setManualClient(g.client);await assert.rejects(recalcComponentFromEntries(componentId));assert.equal(g.writes.length,0);
});
test('native manual recalculation and assistant share the saved-purchasing drift guard',async()=>{
 const audit={pricingStrategy:'per_pack_area',packPrice:100,packSize:.04,packCoverageM2:null,overrides:[]};
 const a=makeClient(undefined,{calc_audit:audit});setManualClient(a.client);assert.equal((await recalcComponentFromEntries(componentId)).material_cost,700);
 const b=makeClient(undefined,{calc_audit:audit},{pack_price:120});setManualClient(b.client);await assert.rejects(recalcComponentFromEntries(componentId),/Saved purchasing/);assert.equal(b.writes.length,0);
});
