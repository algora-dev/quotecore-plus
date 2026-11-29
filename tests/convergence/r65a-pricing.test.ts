import test from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { computeMaterialCostByStrategy, computePackCount, type PricingStrategy } from '../../app/lib/pricing/engine';
import { calculateQuantityBySpacing, roundUpToNext } from '../../app/lib/pricing/quantityCalculations';
import { sumDecimalQuantities, decimalPackCount } from '../../app/lib/pricing/decimal-quantity';
import { buildDraft, parseDraft } from '../../app/lib/smart-assistant/v2/draft-plan';
import { componentResult } from '../../app/lib/smart-assistant/v2/component-plan';
import { quoteFinancialValuesFromSnapshot } from '../../app/lib/smart-assistant/speed/quote-totals';
import { computeBuilderSummary } from '../../app/lib/pricing/commercial-summary';
const pack = (totalQuantity:number, packSize:number|null, packPrice:number|null=10, strategy:PricingStrategy='per_pack_area', packCoverageM2:number|null=null)=>({strategy,totalQuantity,packSize,packPrice,packCoverageM2,materialRate:12});
const id='11111111-1111-4111-8111-111111111111',product='22222222-2222-4222-8222-222222222222';
const context={currency:'NZD',bootstrap_collection_id:id,collections:[{id,currency:'NZD'}]};
const lib={id:product,collection_id:id,is_active:true,name:'Cover',measurement_type:'area',component_type:'main',default_material_rate:10,default_labour_rate:5,default_waste_type:'none',default_waste_percent:0,default_waste_fixed:0,default_pitch_type:'rafter',pricing_strategy:'per_pack_area',pack_price:100,pack_size:.04,pack_coverage_m2:null};
const draft=(component:Record<string,unknown>,library:Record<string,unknown>=lib)=>buildDraft(parseDraft({customer_name:'Test',job_name:'Roof',measurement_system:'metric',trade:'roofing',collection_id:id,pitch_degrees:0,areas:[],components:[{library_id:product,basis:'plan',pitch_type:'rafter',area_index:null,...component}]},context,false),context,[library]).children.components[0];
test('decimal pack boundary: old quotient purchases 8 rather than 7',()=>{
 assert.equal(Math.ceil(.28/.04),8);assert.equal(computePackCount(pack(.28,.04)),7);assert.equal(computeMaterialCostByStrategy(pack(.28,.04)).cost,70);
});
test('genuine excess is not erased by an epsilon',()=>{
 assert.equal(computePackCount(pack(.2801,.04)),8);assert.equal(computePackCount(pack(.2800000000000001,.04)),8);assert.equal(computePackCount(pack(.2799,.04)),7);
});
test('all four purchasing strategies use identical exact boundary math',()=>{
 for(const strategy of ['per_pack_area','per_pack_length','per_pack_volume','per_pack_coverage'] as const){const a=pack(.28,strategy==='per_pack_coverage'?20:.04,25,strategy,.04);assert.equal(computePackCount(a),7);assert.deepEqual(computeMaterialCostByStrategy(a),{cost:175,packDataMissing:false});}
});
test('zero-priced packs are valid, missing and negative prices are not',()=>{
 assert.deepEqual(computeMaterialCostByStrategy(pack(6,20,0)),{cost:0,packDataMissing:false});
 for(const p of [null,-1,NaN,Infinity])assert.equal(computeMaterialCostByStrategy(pack(6,20,p)).packDataMissing,true);
});
test('bad capacity, nonfinite and unsafe counts never become valid zero cost',()=>{
 for(const capacity of [null,0,-1,NaN,Infinity])assert.equal(computeMaterialCostByStrategy(pack(6,capacity)).packDataMissing,true);
 for(const quantity of [-1,NaN,Infinity,1e30]){assert.equal(computeMaterialCostByStrategy(pack(quantity,.04)).packDataMissing,true);assert.equal(computePackCount(pack(quantity,.04)),0);}
 assert.equal(computeMaterialCostByStrategy(pack(0,null)).packDataMissing,false);
});
test('per unit behaviour remains unchanged',()=>{assert.deepEqual(computeMaterialCostByStrategy(pack(2,null,null,'per_unit')),{cost:24,packDataMissing:false});assert.equal(computePackCount(pack(2,null,null,'per_unit')),0);});
test('stored decimal aggregation preserves individual positive and signed values',()=>{
 assert.equal(sumDecimalQuantities([.1,.2]),.3);assert.equal(sumDecimalQuantities([.1,.1,.1,.1,.1,.1,.1]),.7);assert.equal(sumDecimalQuantities([1.3,-.1,-.2]),1);assert.equal(sumDecimalQuantities([]),0);
 assert.throws(()=>sumDecimalQuantities([NaN]));assert.throws(()=>sumDecimalQuantities([1e16,1]));
});
test('native planner aggregates stored entry quantities before purchasing',()=>{
 const c=draft({entries:[{quantity:.12,unit:'m2'},{quantity:.16,unit:'m2'}]});assert.equal(c.final_quantity,.28);assert.equal(c.priced_quantity,7);assert.equal(c.material_cost,700);assert.equal(c.labour_cost,1.4);assert.equal(c.entries!.length,2);
});
test('native planner retains explicit individual plan pitches and per-entry waste',()=>{
 const c=draft({pitch_degrees:30,entries:[{quantity:6,unit:'m2',pitch_degrees:0},{quantity:6,unit:'m2',pitch_degrees:60}]},{...lib,pack_size:20,default_waste_type:'fixed_per_segment',default_waste_fixed:1});
 assert.equal(c.final_quantity,20);assert.equal(c.material_cost,100);assert.deepEqual(c.entries!.map(e=>e.pitch_degrees),[0,60]);assert.deepEqual(c.entries!.map(e=>e.value_after_waste),[7,13]);
});
test('actual measurement cannot receive an entry pitch correction again',()=>{assert.throws(()=>draft({basis:'actual',entries:[{quantity:6,unit:'m2',pitch_degrees:30}]}),/non-plan/);});
test('unsupported and dimensionally inconsistent native draft variants are explicitly held',()=>{
 for(const config of [{sold_by:'lineal'},{units_per_area_enabled:true},{quantity_spacing_m:.4},{pricing_strategy:'per_pack_length'}])assert.throws(()=>draft({quantity:6,unit:'m2'},{...lib,...config}));
});
test('spacing retains strict next multiple at exact decimal boundaries',()=>{
 const args={linealMetres:0.29,spacingMetres:0.01,allowancePercent:0,roundUp:1 as const};
 assert.equal(Math.floor(0.29/0.01+Number.EPSILON)+1,29);assert.equal(calculateQuantityBySpacing(args),30);
 assert.equal(calculateQuantityBySpacing({...args,linealMetres:2.5,spacingMetres:.5,roundUp:5}),10);
 assert.equal(calculateQuantityBySpacing({...args,linealMetres:5,spacingMetres:.5,roundUp:10}),20);
 assert.equal(roundUpToNext(10,10),20);
});
test('spacing allowance and non-boundary cases match rational calculation',()=>{
 const args={linealMetres:2.5,spacingMetres:.5,allowancePercent:20,roundUp:1 as const};assert.equal(calculateQuantityBySpacing(args),7);assert.equal(calculateQuantityBySpacing({...args,allowancePercent:-10}),6);assert.equal(calculateQuantityBySpacing({...args,linealMetres:2.49,allowancePercent:0}),5);assert.equal(calculateQuantityBySpacing({...args,spacingMetres:0}),0);assert.equal(calculateQuantityBySpacing({...args,allowancePercent:NaN}),0);
});
test('assistant reader and shared native summary match explicit margin/custom/tax oracle',()=>{
 const taxes=[{id:'vat',name:'VAT',rate_percent:15,include_in_quote:true,include_in_labor:false},{id:'local',name:'Local',rate_percent:2,include_in_quote:false,include_in_labor:true}];
 const lines=[{line_type:'custom',custom_amount:25,is_visible:true,include_in_total:true},{line_type:'custom',custom_amount:100,is_visible:false,include_in_total:true},{line_type:'component',custom_amount:200,is_visible:true,include_in_total:true},{line_type:'custom',custom_amount:50,is_visible:true,include_in_total:false}];
 const snapshot={complete:true,as_of:'2026-01-01',default_currency:'NZD',quote:{currency:'NZD',material_margin_percent:10,labor_margin_percent:20,tax_rate:0},taxes,lines,components:[{material_cost:100,labour_cost:50}]};
 const values=quoteFinancialValuesFromSnapshot(snapshot);assert.equal(values.builderTotal,224.25);assert.equal(values.customerTotal,373.75);
 const summary=computeBuilderSummary([{materialCost:100,labourCost:50}],{materialMarginPct:10,labourMarginPct:20,taxRate:0},25,taxes);assert.equal(summary.adjustedGrandTotal,224.25);
 assert.equal(quoteFinancialValuesFromSnapshot({...snapshot,components:null}).builderTotal,null);
});
test('legacy builder and saved customer tax interpretations remain intentionally distinct',()=>{
 const v=quoteFinancialValuesFromSnapshot({complete:true,as_of:'x',default_currency:'NZD',quote:{currency:'NZD',material_margin_percent:0,labor_margin_percent:0,tax_rate:.15},taxes:[],lines:[{line_type:'component',custom_amount:100,is_visible:true,include_in_total:true}],components:[{material_cost:100,labour_cost:0}]});assert.equal(v.builderTotal,100);assert.equal(v.customerTotal,115);
});
test('independent fixed-point integer oracles: pack and spacing boundaries (10,000 each)',()=>{
 let oldPackWrong=0,oldSpacingWrong=0; const start=performance.now();
 for(let i=1;i<=10000;i++){
  // Four-decimal stored quantity; integer arithmetic is exact within these limits.
  const cap=(i*37)%1000+1, count=(i*13)%200+1, delta=i%3-1, qty=cap*count+delta;
  const expected=Math.floor((qty+cap-1)/cap);const a=pack(qty/10000,cap/10000);
  assert.equal(computePackCount(a),expected);if(Math.ceil(a.totalQuantity/a.packSize!)!==expected)oldPackWrong++;
  const spacing=(i*29)%500+1, length=spacing*((i*7)%200+1)+delta, allowance=[0,5,10,20][i%4], increment=([1,5,10] as const)[i%3];
  const expectedSpacing=length<=0?0:(Math.floor(length*(100+allowance)/(spacing*100*increment))+1)*increment;
  assert.equal(calculateQuantityBySpacing({linealMetres:length/10000,spacingMetres:spacing/10000,allowancePercent:allowance,roundUp:increment}),expectedSpacing);
  const old=length<=0?0:(Math.floor(((length/10000)/(spacing/10000))*(1+allowance/100)/increment+Number.EPSILON)+1)*increment;if(old!==expectedSpacing)oldSpacingWrong++;
 }
 console.log(`R6.5A oracle: 20000/20000 checks; legacy pack mismatches ${oldPackWrong}/10000, legacy spacing mismatches ${oldSpacingWrong}/10000; ${(performance.now()-start).toFixed(1)} ms including assertions and legacy comparison`);
 assert.ok(oldPackWrong>0);assert.ok(oldSpacingWrong>0);
});

test('required units rejects nonfinite measurement or overflow, preserves explicit zero', async()=>{
 const {calculateRequiredAreaUnits}=await import('../../app/lib/pricing/quantityCalculations');
 assert.equal(calculateRequiredAreaUnits(20,4),80);assert.equal(calculateRequiredAreaUnits(20,0),0);assert.equal(calculateRequiredAreaUnits(NaN,4),null);assert.equal(calculateRequiredAreaUnits(1e308,10),null);
});
