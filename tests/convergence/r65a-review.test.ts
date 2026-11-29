import test from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { applyWaste, computeMaterialCostByStrategy, computeMaterialPurchase, computePackCount, type PricingStrategy } from '../../app/lib/pricing/engine';
import { traceComponentCalc } from '../../app/lib/pricing/calcTracer';
import { calculateRequiredAreaUnits } from '../../app/lib/pricing/quantityCalculations';
import { componentResult } from '../../app/lib/smart-assistant/v2/component-plan';
import { storageNumber } from '../../app/lib/smart-assistant/v2/storage-number';
const pack=(totalQuantity:number,packSize:number, strategy:PricingStrategy='per_pack_area')=>({strategy,totalQuantity,packSize,packPrice:100,packCoverageM2:null,materialRate:0});
const cover=(areaM2:number,widthMm:number,capacityM:number)=>({...pack(areaM2/(widthMm/1000),capacityM,'per_pack_length'),coverBasis:{areaM2,widthMm}});
const id='11111111-1111-4111-8111-111111111111';
const snapshot=()=>({quote:{entry_mode:'manual'},component:{id,component_library_id:'lib',measurement_type:'area',input_mode:'calculated',material_rate:10,labour_rate:5,final_quantity:.28,pitch_type:'none',waste_type:'none',calc_audit:null},library:{pricing_strategy:'per_unit'},entries:[{id,raw_value:.28,value_after_waste:.28,pitch_degrees:0,page_id:null,is_combined:false,combined_from:null,sort_order:0}]});
test('exact allowance arithmetic protects a purchasing boundary BEFORE the native pack ceiling',()=>{
 assert.equal(.1+.2,.30000000000000004);assert.equal(applyWaste(.1,'fixed',0,.2),.3);
 assert.equal(applyWaste(.1,'fixed_per_segment',0,.2),.3);
 assert.equal(computePackCount(pack(applyWaste(.1,'fixed',0,.2),.3)),1);
 assert.equal(applyWaste(.2,'percent',40,0),.28);assert.equal(computePackCount(pack(applyWaste(.2,'percent',40,0),.04)),7);
 assert.equal(computePackCount(pack(applyWaste(.1001,'fixed',0,.2),.3)),2);
});
test('cover boundary is calculated from canonical m², mm and length capacity rather than rounded lm',()=>{
 const a=cover(.28,40,1);assert.equal(a.totalQuantity,7.000000000000001);
 assert.equal(computePackCount(pack(a.totalQuantity,1,'per_pack_length')),8);
 assert.deepEqual(computeMaterialPurchase(a),{cost:700,packDataMissing:false,packCount:7});
 assert.equal(computePackCount(a),7);
 assert.equal(computeMaterialPurchase(cover(.2801,40,1)).packCount,8);
 assert.equal(computeMaterialPurchase(cover(.2799,40,1)).packCount,7);
});
test('cover basis mismatch or incompatible purchasing dimension cannot silently produce a cost',()=>{
 const a=cover(.28,40,1);
 for(const x of [{...a,totalQuantity:7.1},{...a,coverBasis:{areaM2:.28,widthMm:0}},{...a,strategy:'per_pack_area' as const},{...a,strategy:'per_pack_volume' as const},{...a,coverBasis:{areaM2:NaN,widthMm:40}}]) {
  assert.equal(computeMaterialPurchase(x).packDataMissing,true);assert.equal(computeMaterialPurchase(x).packCount,0);
 }
});
test('pack and per-unit multiplication preserve decimal commercial values and storage ties',()=>{
 assert.equal(computeMaterialPurchase({...pack(3,1),packPrice:.1}).cost,.3);
 const old=.015*.09;assert.equal(old,.0013499999999999999);assert.equal(storageNumber(old),.0013);
 const next=computeMaterialCostByStrategy({...pack(.015,1,'per_unit'),materialRate:.09});assert.equal(next.cost,.00135);assert.equal(storageNumber(next.cost),.0014);
 assert.equal(calculateRequiredAreaUnits(.1,3),.3);
});
test('one trace uses the exact native purchase count and retains cover evidence',()=>{
 const a=cover(.28,40,1);const audit=traceComponentCalc({componentName:'Cover',measurementType:'lineal',entries:[],totalQuantity:a.totalQuantity,materialRate:1,labourRate:2,pricingStrategy:a.strategy,packPrice:a.packPrice,packSize:a.packSize,packCoverageM2:null,coverBasis:a.coverBasis,wasteType:'none',wastePercent:0,wasteFixed:0,pitchType:'none',pitchDegrees:0,source:'recalc'});
 assert.equal(audit.packCount,7);assert.equal(audit.pricedQuantity,7);assert.equal(audit.materialCost,700);assert.deepEqual(audit.coverBasis,{areaM2:.28,widthMm:40});
});
test('scalar Smart Assistant refuses known cover, overridden or unreconciled quantities, including on rate-only changes',()=>{
 const s=snapshot();
 for(const c of [{...s.component,cover_width_mm:40},{...s.component,is_quantity_overridden:true},{...s.component,final_quantity:7}]) assert.throws(()=>componentResult({...s,component:c},{labour_rate:6},id));
 assert.equal(componentResult(s,{labour_rate:6},id).fields.final_quantity,.28);
});
test('rate-only edit cannot silently replace previously recorded pack settings',()=>{
 const s=snapshot(),library={pricing_strategy:'per_pack_area',pack_price:100,pack_size:.04,pack_coverage_m2:null};
 const component={...s.component,calc_audit:{pricingStrategy:'per_pack_area',packPrice:100,packSize:.04,packCoverageM2:null}};
 assert.equal(componentResult({...s,component,library},{labour_rate:6},id).fields.material_cost,700);
 assert.throws(()=>componentResult({...s,component,library:{...library,pack_price:110}},{labour_rate:6},id),/saved purchasing/);
 assert.throws(()=>componentResult({...s,component,library:{...library,pack_size:.05}},{labour_rate:6},id),/saved purchasing/);
 assert.throws(()=>componentResult({...s,component,library:{pricing_strategy:'per_unit'}},{labour_rate:6},id),/saved purchasing/);
});
test('independent integer oracle: 10000 cover and 10000 derived allowance boundary cases',()=>{
 let oldCoverWrong=0,oldWasteWrong=0;const start=performance.now();
 for(let i=1;i<=10000;i++){
  const width=((i*37)%100+1)*10, capMm=((i*19)%100+1)*10, count=(i*23)%50+1, delta=i%3-1;
  // 4-decimal area in m². One pack area in those integer units = width*capMm/100.
  const capArea=width*capMm/100, areaInt=capArea*count+delta, expected=Math.floor((areaInt+capArea-1)/capArea);
  const a=cover(areaInt/10000,width,capMm/1000);
  assert.equal(computeMaterialPurchase(a).packCount,expected);
  if(computePackCount(pack(a.totalQuantity,a.packSize,'per_pack_length'))!==expected)oldCoverWrong++;
  // All products represent exact integer millionths, independently generated.
  const rawInt=(i*17)%10000+1,p=(i*29)%101,afterInt=rawInt*(100+p),cap=(afterInt+(i%3-1))/1e6;
  const expectedWaste=Math.ceil(afterInt/(afterInt+(i%3-1)));
  const corrected=applyWaste(rawInt/10000,'percent',p,0),old=(rawInt/10000)*(1+p/100);
  assert.equal(computePackCount(pack(corrected,cap)),expectedWaste);
  if(computePackCount(pack(old,cap))!==expectedWaste)oldWasteWrong++;
 }
 console.log(`R6.5A-review oracle: 20000/20000 checks; R6.5A cover mismatches ${oldCoverWrong}/10000, allowance mismatches ${oldWasteWrong}/10000; ${(performance.now()-start).toFixed(1)} ms including assertions and previous candidate comparison`);
 assert.ok(oldCoverWrong>0);assert.ok(oldWasteWrong>0);
});
