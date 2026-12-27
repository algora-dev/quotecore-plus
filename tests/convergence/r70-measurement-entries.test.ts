import {test} from 'node:test';
import assert from 'node:assert/strict';
import {measurementReview,updateMeasurementGroups,type MeasurementGroupState} from '../../app/lib/intelligence/roofing/measurement-entries';
import type {CanonicalRoof} from '../../app/lib/intelligence/roofing/canonical-review';
import {calculateSourceMeasurement,reconcileSourceStorage,applySourceMaterialPurchase,type SourceMeasurementOriginal,type SourceMaterialPurchase} from '../../app/lib/pricing/source-measurement-calculation';
import {retainedSourceCalculation} from '../../app/lib/pricing/source-measurement-recalc';
import {cutListQuotePatch} from '../../app/lib/intelligence/owner-pilot/cut-list-quote';
import {parseDraft,buildDraft} from '../../app/lib/smart-assistant/v2/draft-plan';
import {componentResult} from '../../app/lib/smart-assistant/v2/component-plan';
import {calculateQuantityBySpacing} from '../../app/lib/pricing/quantityCalculations';
import {storageNumber} from '../../app/lib/smart-assistant/v2/storage-number';
const source='a'.repeat(64),fingerprint='b'.repeat(64),id='11111111-1111-4111-8111-111111111111',collection='22222222-2222-4222-8222-222222222222';
function roof():CanonicalRoof{return {schemaVersion:1,source:'model',sourceHash:source,inputFingerprint:fingerprint,locator:'synthetic local source',frame:'metres',faces:[{id:'f1',sourceRefs:['source:f1'],projected:36,gross:40,net:40,pitch:25},{id:'f2',sourceRefs:['source:f2'],projected:54,gross:60,net:60,pitch:25}],edges:[2,3,4].map((physical,i)=>({id:'r'+i,kind:'ridge',faces:['f1','f2'],projected:physical,physical})),quantities:[{basis:'gross-surface',unit:'m2',value:100,features:['f1','f2']}],findings:[],repeatabilityTolerance:1,absoluteAccuracyVerified:false,quantityApproved:false,commercialAuthorized:false};}
function mutate(r:CanonicalRoof,current:MeasurementGroupState|undefined,group:Record<string,unknown>){const v=measurementReview(r,current);return updateMeasurementGroups(r,current,{sourceHash:source,topologyFingerprint:v.topologyFingerprint,revision:v.revision,operation:'upsert',group});}
function original(id:string,value:number,unit:'m'|'m2'|'each'='m'):SourceMeasurementOriginal{return {id,label:id,kind:unit==='m2'?'face':unit==='each'?'count':'ridge',sourceRefs:['source:'+id],faces:unit==='m2'?[id]:['f1','f2'],projected:unit==='each'?null:value,physical:value,unit,basis:unit==='m2'?'gross-surface':unit==='each'?'opening-count':'physical-length'};}
function entry(originals:SourceMeasurementOriginal[],extra:Record<string,unknown>={}){return {quantity:originals.reduce((n,o)=>n+o.physical,0),unit:originals[0].unit,measurement:{version:1,sourceHash:source,sourceFingerprint:fingerprint,requirement:originals[0].unit==='m2'?'covering':originals[0].unit==='each'?'penetrations':'ridge',groupId:'group-'+originals.map(o=>o.id).join('-'),label:'Measured source',allowanceBasis:'per-feature',originals,...extra}};}
function library(extra:Record<string,unknown>={}){return {id,collection_id:collection,name:'Measured component',component_type:'main',measurement_type:'lineal',is_active:true,default_material_rate:12,default_labour_rate:8,default_pitch_type:'valley_hip',default_waste_type:'none',default_waste_percent:0,default_waste_fixed:0,pricing_strategy:'per_unit',...extra};}
function draft(entries:ReturnType<typeof entry>[],lib:Record<string,unknown>,extra:Record<string,unknown>={}){const context={currency:'NZD',bootstrap_collection_id:collection,collections:[{id:collection,currency:'NZD'}]};const component={library_id:id,entries,basis:'actual',pitch_type:'none',pitch_degrees:0,area_index:null,...extra};return buildDraft(parseDraft({customer_name:'Synthetic',job_name:'Retained source',measurement_system:'metric',pitch_degrees:0,trade:'roofing',areas:[],components:[component]},context,false),context,[lib],undefined,undefined,{sourceMeasurements:true}).children.components[0];}
function purchase():SourceMaterialPurchase{return {receiptFingerprint:'c'.repeat(64),sourceHash:source,purchasedLinealM:160,suppliedCoverAreaM2:120,suppliedProfileAreaM2:128,netRoofAreaM2:100,newSheets:2,effectiveCoverMm:750,purchaseRows:[{groupId:'roof',rootDemandId:'s1',faceId:'f1',lengthM:80,effectiveCoverM:.75,profileWidthM:.8,sectionId:null,supplyBlockId:null,role:'bank'},{groupId:'roof',rootDemandId:'s2',faceId:'f2',lengthM:80,effectiveCoverM:.75,profileWidthM:.8,sectionId:null,supplyBlockId:null,role:'bank'}],warnings:[]};}

test('applying a cut list updates the existing covering with its saved rates and retains measured labour after reopening', () => {
  const input = {
    source: {kind: 'intelligence', jobId: id, source: 'model', sourceHash: source, sourceFingerprint: fingerprint},
    entries: [entry([original('f1', 40, 'm2')]), entry([original('f2', 60, 'm2')])],
  };
  const lib = library({measurement_type: 'area', sold_by: 'lineal', cover_width_mm: 750,
    default_waste_type: 'percent', default_waste_percent: 10});
  const covering = draft(input.entries, lib, {source: input.source});
  const component = {...covering, cover_width_mm: 750, measurement_import_line_id: id,
    component_library_id: id, material_rate: 10, labour_rate: 7, is_rate_overridden: true};
  const entries = covering.entries!;
  const patch = cutListQuotePatch(component, entries, purchase(), input)!;
  assert.equal(patch.fields.waste_type, 'none');
  assert.equal(patch.fields.waste_percent, 0);
  assert.equal(patch.fields.waste_fixed, 0);
  assert.equal(patch.fields.final_quantity, 160);
  assert.equal(patch.fields.material_cost, 1600);
  assert.equal(patch.fields.labour_cost, storageNumber((100 / .75) * 7));
  assert.deepEqual(patch.entries.map(e => e.id), entries.map(e => e.id));
  const reopened = {...component, ...patch.fields};
  const reopenedEntries = entries.map((e, i) => ({...e, ...patch.entries[i]}));
  assert.equal(reopened.waste_type, 'none');
  assert.equal(reopened.waste_percent, 0);
  assert.equal(reopened.waste_fixed, 0);
  assert.deepEqual(reopenedEntries.map(e => e.raw_value), [40, 60]);
  assert.equal(retainedSourceCalculation(reopened, reopenedEntries, 750)?.labourQuantity, 100 / .75);
  assert.equal(cutListQuotePatch(reopened, reopenedEntries, purchase(), input), null);
  const cleared = cutListQuotePatch(reopened, reopenedEntries, null, input)!;
  assert.equal(cleared.fields.waste_type, 'percent');
  assert.equal(cleared.fields.waste_percent, 10);
  assert.equal(cleared.fields.final_quantity, storageNumber(110 / .75));
  assert.equal(cleared.fields.material_cost, storageNumber(110 / .75 * 10));
  assert.equal(cleared.fields.labour_cost, patch.fields.labour_cost);
  assert.equal(cleared.fields.calc_audit.materialPurchase, undefined);
  assert.deepEqual(cleared.entries.map(entry => entry.entry_inputs), entries.map(entry => entry.entry_inputs));
  const measured = {...reopened, ...cleared.fields};
  const measuredEntries = reopenedEntries.map((e, i) => ({...e, ...cleared.entries[i]}));
  assert.equal(cutListQuotePatch(measured, measuredEntries, null, input), null);
  const result = componentResult({component: measured, quote: {entry_mode:'manual', currency:'NZD'},
    library: lib, entries: measuredEntries}, {material_rate: 12, labour_rate: 9}, id);
  assert.equal(result.fields.labour_cost, 1200);
  assert.equal(result.fields.material_cost, 1760);
  for (const change of [{is_waste_overridden: true}, {intelligence_takeoff_owned:true}, {is_pitch_overridden:true},
    {measurement_import_line_id:null}, {cover_width_mm:740}, {waste_percent:10}]) {
    assert.throws(() => cutListQuotePatch({...reopened, ...change}, reopenedEntries, null, input), /edited measurements/);
  }
  assert.throws(() => cutListQuotePatch(reopened, reopenedEntries, null,
    {...input,source:{...input.source,sourceFingerprint:'d'.repeat(64)}}), /edited measurements/);

  assert.throws(() => cutListQuotePatch({...component, is_quantity_overridden: true}, entries, purchase(), input), /edited measurements/);
  assert.throws(() => cutListQuotePatch(component, [{...entries[0], page_id: id}, entries[1]], purchase(), input), /edited measurements/);
  assert.throws(() => cutListQuotePatch(component, entries, purchase(), {...input, entries: [...input.entries].reverse()}), /different/);
});

test('direct stock imports retain group allowances, measured labour and quote rate edits through replacement and clear', () => {
  const input = {
    source: {kind:'intelligence',jobId:id,source:'model',sourceHash:source,sourceFingerprint:fingerprint},
    entries: [entry([original('f1',40,'m2')], {waste:{type:'percent',value:5}}), entry([original('f2',60,'m2')])],
  };
  const lib = library({measurement_type:'area', sold_by:'area', cover_width_mm:750,
    default_waste_type:'fixed', default_waste_fixed:3});
  const native = draft(input.entries,lib,{source:input.source});
  assert.equal(native.final_quantity,105);
  assert.equal(native.labour_cost,800);
  const direct = draft(input.entries,lib,{source:input.source,material_purchase:purchase()});
  const component = {...direct,component_library_id:id,measurement_import_line_id:id,cover_width_mm:750};
  const edited = componentResult({component,quote:{entry_mode:'manual',currency:'NZD'},library:lib,
    entries:direct.entries},{material_rate:14,labour_rate:9},id);
  const changed = {...component,...edited.fields};
  const next = {...purchase(), receiptFingerprint:'f'.repeat(64)};
  const replaced = cutListQuotePatch(changed,direct.entries!,next,input)!;
  const entries = direct.entries!.map((e,i)=>({...e,...replaced.entries[i]}));
  const restored = cutListQuotePatch({...changed,...replaced.fields},entries,null,input)!;
  assert.equal(restored.fields.final_quantity,native.final_quantity);
  assert.equal(restored.fields.material_cost,1470);
  assert.equal(restored.fields.labour_cost,900);
  assert.equal(restored.fields.waste_fixed,3);
  assert.deepEqual(restored.entries.map(e=>e.value_after_waste),[42,63]);
  assert.deepEqual(restored.fields.calc_audit.overrides.map(o=>o.field),['material_rate','labour_rate']);
  assert.equal(restored.fields.calc_audit.labourQuantity,100);
  assert.equal(draft(input.entries,lib).labour_cost,840,'ordinary pricing without an Intelligence origin is unchanged');
});

test('clearing a purchased cover reuses native length-pack rounding and per-group allowance', () => {
  const input = {source:{kind:'intelligence',jobId:id,source:'model',sourceHash:source,sourceFingerprint:fingerprint},
    entries:[entry([original('f1',40,'m2'),original('f2',60,'m2')],{allowanceBasis:'per-group'})]};
  const lib = library({measurement_type:'area',sold_by:'lineal',cover_width_mm:750,
    pricing_strategy:'per_pack_length',pack_price:50,pack_size:5,default_waste_type:'fixed_per_segment',default_waste_fixed:2});
  const direct = draft(input.entries,lib,{source:input.source,material_purchase:purchase()});
  const component = {...direct,component_library_id:id,measurement_import_line_id:id,cover_width_mm:750};
  const restored = cutListQuotePatch(component,direct.entries!,null,input)!;
  assert.equal(restored.fields.final_quantity,136);
  assert.equal(restored.fields.priced_quantity,28);
  assert.equal(restored.fields.material_cost,1400);
  assert.equal(restored.fields.labour_cost,800);
  assert.equal(restored.fields.calc_audit.coverBasis?.areaM2,102);
});

test('every source length remains independent and assigned exactly once before grouping',()=>{const r=roof(),v=measurementReview(r),ridge=v.requirements.find(r=>r.id==='ridge')!;assert.equal(ridge.features.length,3);assert.deepEqual(ridge.groups.map(g=>g.physical),[2,3,4]);assert.equal(ridge.groups.reduce((n,g)=>n+g.physical,0),9);assert.equal(JSON.stringify(r),JSON.stringify(roof()));});
test('partial grouping preserves unselected originals; moving a member, remove and reset are reversible',()=>{const r=roof();let s=mutate(r,undefined,{id:'ridge-group',requirement:'ridge',label:'Main run',featureIds:['r0','r1'],allowanceBasis:'per-feature'});let v=measurementReview(r,s),g=v.requirements.find(r=>r.id==='ridge')!.groups;assert.deepEqual(g.map(x=>x.featureIds),[['r0','r1'],['r2']]);s=mutate(r,s,{id:'separate',requirement:'ridge',label:'Separate',featureIds:['r1'],allowanceBasis:'per-group',waste:{type:'fixed',value:.5}});g=measurementReview(r,s).requirements.find(r=>r.id==='ridge')!.groups;assert.equal(g.flatMap(x=>x.featureIds).sort().join(','),'r0,r1,r2');assert.equal(g.reduce((n,g)=>n+g.physical,0),9);v=measurementReview(r,s);s=updateMeasurementGroups(r,s,{sourceHash:source,topologyFingerprint:v.topologyFingerprint,revision:v.revision,operation:'remove',groupId:'ridge-group'});assert.equal(measurementReview(r,s).requirements.find(r=>r.id==='ridge')!.groups.length,3);v=measurementReview(r,s);s=updateMeasurementGroups(r,s,{sourceHash:source,topologyFingerprint:v.topologyFingerprint,revision:v.revision,operation:'reset'});assert.equal(s.groups.length,0);});
test('repeated members, unknown features and stale edit revision are rejected',()=>{const r=roof(),v=measurementReview(r);assert.throws(()=>mutate(r,undefined,{requirement:'ridge',label:'Bad',featureIds:['r0','r0'],allowanceBasis:'per-group'}));assert.throws(()=>mutate(r,undefined,{requirement:'ridge',label:'Bad',featureIds:['missing'],allowanceBasis:'per-group'}));assert.throws(()=>updateMeasurementGroups(r,undefined,{sourceHash:source,topologyFingerprint:v.topologyFingerprint,revision:1,operation:'reset'}));});
test('scale and pitch changes retain feature grouping; source/topology changes hold groups',()=>{const r=roof(),s=mutate(r,undefined,{requirement:'ridge',label:'Grouped',featureIds:['r0','r1'],allowanceBasis:'per-feature',waste:{type:'fixed',value:.5}});const scaled={...r,inputFingerprint:'d'.repeat(64),faces:r.faces.map(f=>({...f,projected:f.projected*4,gross:f.gross!*4,net:f.net!*4,pitch:30})),edges:r.edges.map(e=>({...e,projected:e.projected*2,physical:e.physical!*2})),quantities:r.quantities.map(q=>({...q,value:q.value!*4}))};const v=measurementReview(scaled,s);assert.equal(v.staleReason,null);const group=v.requirements.find(r=>r.id==='ridge')!.groups[0];assert.equal(group.physical,10);assert.deepEqual(group.waste,{type:'fixed',value:.5});assert.equal(measurementReview({...scaled,edges:scaled.edges.map((e,i)=>i===0?{...e,kind:'hip'}:e)},s).staleRequirements.includes('ridge'),true);assert.ok(measurementReview({...scaled,sourceHash:'e'.repeat(64)},s).staleReason);});
test('fixed allowance remains physical and distinguishes each source segment from one group',()=>{const originals=[original('r1',2),original('r2',3),original('r3',4)],lib=library({default_waste_type:'fixed',default_waste_fixed:.5});assert.equal(calculateSourceMeasurement(entry(originals),lib,0).afterWaste,10.5);assert.equal(calculateSourceMeasurement(entry(originals,{allowanceBasis:'per-group'}),lib,0).afterWaste,9.5);assert.equal(calculateSourceMeasurement(entry(originals.map(x=>({...x,physical:x.physical*2,projected:x.projected!*2}))),lib,0).afterWaste,19.5);});
test('explicit none/percent/fixed override is local to a selected group',()=>{const lib=library({default_waste_type:'fixed_per_segment',default_waste_fixed:.5});const a=calculateSourceMeasurement(entry([original('r1',2),original('r2',3)],{waste:{type:'none',value:0}}),lib,0),b=calculateSourceMeasurement(entry([original('r3',4)],{waste:{type:'percent',value:10}}),lib,1);assert.equal(a.afterWaste,5);assert.equal(b.afterWaste,4.4);assert.equal(a.sourceMeasurement.originals.length,2);});
test('source storage reconciles aggregate rounding without replacing original physical values',()=>{const es=[1,2,3].map((i)=>calculateSourceMeasurement(entry([original('r'+i,1.00004)]),library(),i-1));const reconciled=reconcileSourceStorage(es);assert.equal(storageNumber(reconciled.reduce((n,e)=>n+e.afterWaste,0)),3.0001);assert.equal(reconciled.flatMap(e=>e.sourceMeasurement.originals).every(f=>f.physical===1.00004),true);assert.ok(reconciled.some(e=>'storage_rounding_adjustment' in e.entryInputs));});
test('source native draft preserves entries and actual length without a second pitch',()=>{const es=[entry([original('r1',3)]),entry([original('r2',4)])],c=draft(es,library({default_waste_type:'fixed',default_waste_fixed:.5}));assert.equal(c.final_quantity,8);assert.equal(c.pitch_type,'none');assert.equal(c.entries!.length,2);assert.equal(c.entries![0].raw_value,3);assert.equal((c.entries![0] as any).entry_inputs.source_measurement.originals[0].physical,3);assert.equal(c.material_cost,96);});
test('lineal cover conversion reuses native pricing with area originals and count audit',()=>{const c=draft([entry([original('f1',40,'m2')]),entry([original('f2',60,'m2')])],library({measurement_type:'area',sold_by:'lineal',cover_width_mm:750}));assert.equal(c.measurement_type,'lineal');assert.equal(c.final_quantity,133.3333);assert.equal(c.material_rate,9);assert.equal(c.labour_rate,6);assert.equal(c.material_cost,1200);assert.equal(c.labour_cost,800);assert.deepEqual(c.entries!.map(e=>e.raw_value),[40,60]);assert.equal((c.calc_audit as any).coverBasis.areaM2,100);});
test('area packs and supplementary unit counts retain native semantics',()=>{const c=draft([entry([original('f1',100,'m2')])],library({measurement_type:'area',pricing_strategy:'per_pack_coverage',pack_coverage_m2:50,pack_price:100,units_per_area_enabled:true,units_per_area:7.5}));assert.equal(c.final_quantity,100);assert.equal(c.required_units,750);assert.equal(c.priced_quantity,2);assert.equal(c.material_cost,200);assert.equal(c.labour_cost,800);});
test('spacing rounds per feature or per group through the native spacing calculator',()=>{const lib=library({measurement_type:'quantity_by_spacing',quantity_spacing_m:.5,quantity_spacing_allowance_percent:10,quantity_spacing_round_up:5});const es=[original('a',5),original('b',4)],a=draft([entry(es)],lib),b=draft([entry(es,{allowanceBasis:'per-group'})],lib);assert.equal(a.final_quantity,calculateQuantityBySpacing({linealMetres:5,spacingMetres:.5,allowancePercent:10,roundUp:5})+calculateQuantityBySpacing({linealMetres:4,spacingMetres:.5,allowancePercent:10,roundUp:5}));assert.equal(a.final_quantity,25);assert.equal(b.final_quantity,20);assert.equal(a.quantity_unit,'each');assert.throws(()=>draft([entry(es,{waste:{type:'fixed',value:.5}})],lib),/spacing allowance/);});
test('count entries require identified counted source features; outlets remain unquantified',()=>{const r=roof();r.quantities.push({basis:'opening-count',unit:'each',value:2,features:['o1','o2']});const v=measurementReview(r);assert.equal(v.requirements.find(r=>r.id==='penetrations')!.groups.length,2);assert.equal(v.requirements.some(r=>r.id==='outlets'),false);const c=draft([entry([original('o1',1,'each')]),entry([original('o2',1,'each')])],library({measurement_type:'count'}));assert.equal(c.final_quantity,2);assert.equal(c.entries!.length,2);r.quantities[r.quantities.length-1].value=3;assert.equal(measurementReview(r).requirements.some(r=>r.id==='penetrations'),false);});
test('validated sheet stock replaces only covering purchase quantity; labour stays on installed roof area',()=>{const lib=library({measurement_type:'area',sold_by:'lineal',cover_width_mm:750,default_waste_type:'percent',default_waste_percent:10});const c=draft([entry([original('f1',40,'m2')]),entry([original('f2',60,'m2')])],lib,{material_purchase:purchase()});assert.equal(c.final_quantity,160);assert.equal(c.material_cost,1440);assert.equal(c.labour_cost,800);assert.equal(c.waste_type,'none');assert.deepEqual(c.entries!.map(e=>e.raw_value),[40,60]);assert.deepEqual(c.entries!.map(e=>e.value_after_waste),[60,60]);assert.equal((c.calc_audit as any).materialPurchase.purchaseRows.length,2);assert.equal((c.calc_audit as any).labourQuantity,100/.75);});
test('changed cover, duplicate stock identities, missing faces and unreconciled receipt cannot price',()=>{const es=[entry([original('f1',40,'m2')]),entry([original('f2',60,'m2')])],lib=library({measurement_type:'area',sold_by:'lineal',cover_width_mm:760});assert.throws(()=>draft(es,lib,{material_purchase:purchase()}),/cover/);const calculated=es.map((e,i)=>calculateSourceMeasurement(e,library({measurement_type:'area'}),i));for(const bad of [{...purchase(),purchasedLinealM:180},{...purchase(),sourceHash:'d'.repeat(64)},{...purchase(),purchaseRows:[purchase().purchaseRows[0],purchase().purchaseRows[0]]},{...purchase(),purchaseRows:purchase().purchaseRows.map(r=>({...r,faceId:'unknown'}))}])assert.throws(()=>applySourceMaterialPurchase(calculated,bad));});
test('saved source reprice preserves original/group overrides and offcut installation labour; edits hold before lost provenance',()=>{const lib=library({measurement_type:'area',sold_by:'lineal',cover_width_mm:750});const c=draft([entry([original('f1',40,'m2')]),entry([original('f2',60,'m2')])],lib,{material_purchase:purchase()});const component={...c,component_library_id:id,cover_width_mm:750};assert.ok(retainedSourceCalculation(component,c.entries! as unknown as Record<string,unknown>[],750));const result=componentResult({component,quote:{entry_mode:'manual',currency:'NZD'},library:lib,entries:c.entries},{material_rate:10,labour_rate:7},id);assert.equal(result.fields.material_cost,1600);assert.equal(result.fields.labour_cost,storageNumber((100/.75)*7));assert.equal((result.fields.calc_audit as any).sourceMeasurementEntries.length,2);assert.deepEqual(result.entries,[]);assert.throws(()=>componentResult({component,quote:{entry_mode:'manual',currency:'NZD'},library:lib,entries:c.entries},{raw_quantity:70},id),/Intelligence/);assert.throws(()=>retainedSourceCalculation(component,c.entries!.slice(0,1) as unknown as Record<string,unknown>[],750),/removed or added/);const corrupt=c.entries!.map((e,i)=>i===0?{...e,value_after_waste:61}:e);assert.throws(()=>retainedSourceCalculation(component,corrupt as unknown as Record<string,unknown>[],750),/Stored source quantities/);});
test('legacy manual draft stays outside source mode and retains specialist eligibility guards',()=>{const lib=library({measurement_type:'area',sold_by:'lineal',cover_width_mm:750}),context={currency:'NZD',bootstrap_collection_id:collection,collections:[{id:collection,currency:'NZD'}]};const spec=parseDraft({customer_name:'Manual',job_name:'Existing',measurement_system:'metric',pitch_degrees:0,trade:'roofing',areas:[],components:[{library_id:id,quantity:100,unit:'m2',basis:'actual',area_index:null}]},context,false);assert.throws(()=>buildDraft(spec,context,[lib]),/specialised/);assert.equal(retainedSourceCalculation({calc_audit:null},[],null),null);});

test('lineal packs and cover-based length packs use the existing native pack capacity',()=>{const a=draft([entry([original('a',2.7)]),entry([original('b',2.7)])],library({pricing_strategy:'per_pack_length',pack_size:3,pack_price:10}));assert.equal(a.final_quantity,5.4);assert.equal(a.priced_quantity,2);assert.equal(a.material_cost,20);const b=draft([entry([original('f1',2.01,'m2')])],library({measurement_type:'area',sold_by:'lineal',cover_width_mm:750,pricing_strategy:'per_pack_length',pack_size:2.5,pack_price:40}));assert.equal(b.final_quantity,2.68);assert.equal(b.priced_quantity,2);assert.equal(b.material_cost,80);});

test('a sheet profile width does not convert area-priced source lines or their installed labour during rate edits',()=>{const lib=library({measurement_type:'area',sold_by:'area',cover_width_mm:750}),es=[entry([original('f1',40,'m2')]),entry([original('f2',60,'m2')])];for(const stock of [false,true]){const c=draft(es,lib,stock?{material_purchase:purchase()}:{}),component={...c,component_library_id:id,cover_width_mm:750};const result=componentResult({component,quote:{entry_mode:'manual',currency:'NZD'},library:lib,entries:c.entries},{material_rate:13,labour_rate:9},id);assert.equal(result.fields.final_quantity,stock?120:100);assert.equal(result.fields.material_cost,(stock?120:100)*13);assert.equal(result.fields.labour_cost,900);}});
