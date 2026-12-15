require('../../tools/billing-p2/ts-runtime.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const { defaultReviewLayout, readReviewLayout, reviewLayoutKeys, reviewModules, REVIEW_DEPTHS } =
  require('../../app/lib/intelligence/owner-pilot/review-layout.ts');
const { sheetProductBinding, sheetPlanningIssue } = require('../../app/lib/intelligence/roofing/sheet-eligibility.ts');
const { coveringProfileEvidence } = require('../../app/lib/intelligence/roofing/component-vocabulary.ts');
const { OWNER_JOB_LIST_SELECT, ownerClientResult } = require('../../app/lib/intelligence/owner-pilot/client-result.ts');
const { beginReviewTiming } = require('../../app/components/intelligence/review-timing.ts');
const product = {
  id:'product', name:'Corrugated roof covering', is_active:true, is_system:false, pricing_setup_practice:false,
  measurement_type:'area', sold_by:'lineal', cover_width_mm:750, pricing_strategy:'per_unit',
};
const binding = row => sheetProductBinding({...product,...row}, 'revision');
const roof = {faces:[{pitch:21,gross:60}]};

test('review presets are presentation-only, scoped and resilient to old or malformed storage', () => {
  assert.equal(defaultReviewLayout(true).depth,'Minimal');
  assert.equal(defaultReviewLayout(false).depth,'Standard');
  const keys = reviewLayoutKeys('workspace','owner','job');
  assert.notEqual(keys.personal,reviewLayoutKeys('workspace','other','job').personal);
  assert.notEqual(keys.personal,reviewLayoutKeys('elsewhere','owner','job').personal);
  assert.notEqual(keys.job,reviewLayoutKeys('workspace','owner','other').job);
  assert.equal(reviewLayoutKeys('workspace',undefined,'job'),null);
  assert.equal(readReviewLayout('{'),null);
  assert.equal(readReviewLayout('{"version":2,"depth":"Minimal"}'),null);
  for (const depth of REVIEW_DEPTHS) {
    const input = {version:1,depth,pinned:['quote','bad','quote'],collapsed:['drawings','required'],approved:true,quantity:2};
    const layout = readReviewLayout(JSON.stringify(input));
    assert.deepEqual(layout,{version:1,depth,pinned:['quote'],collapsed:['drawings']});
    const modules = reviewModules(layout,true);
    assert.equal(modules[0].id,'quote');
    assert.equal(modules.find(m=>m.id==='drawings').collapsed,true);
    assert.equal(modules.length,4);
    assert(!reviewModules(layout,false).some(m=>m.id==='measurements'));
  }
});

test('only current compatible whole-roof stock products can expose sheet tools', () => {
  assert.equal(sheetPlanningIssue(binding(), 'corrugated', roof),null);
  assert.equal(sheetPlanningIssue(binding({name:'Roof covering'}),null,roof),null);
  assert(sheetPlanningIssue(undefined,null,roof));
  for(const profile of ['tile','shingle','membrane','ambiguous','standing-seam'])
    assert(sheetPlanningIssue(binding(),profile,roof));
  for(const row of [
    {name:'Roof tiles'}, {name:'Asphalt shingles'}, {name:'Roof membrane'}, {name:'Roof covering',sold_by:'area'},
    {name:'Underlay'}, {name:'Corrugated and tiled roofing'}, {cover_width_mm:0}, {cover_width_mm:undefined},
    {units_per_area_enabled:true}, {is_active:false}, {pricing_setup_practice:true}, {measurement_type:'count'},
  ]) assert(sheetPlanningIssue(binding(row),null,roof),JSON.stringify(row));
  assert(sheetPlanningIssue(binding(),null,{faces:[]}));
  assert(sheetPlanningIssue(binding(),null,{faces:[...roof.faces,{pitch:0,gross:10}]}));
  assert(sheetPlanningIssue(binding(),null,{faces:[{pitch:null,gross:null}]}));
});

test('covering families bind to the current drawing and identify mixed shingle jobs', () => {
  const state = {pdfNativePage:1,source:{hash:'a'},dossier:{sourceHash:'a',pages:[{page:1,hits:[{kind:'covering',excerpt:'Asphalt roof shingles'}]}]}};
  assert.equal(coveringProfileEvidence(state),'shingle');
  state.dossier.pages[0].hits.push({kind:'covering',excerpt:'Corrugated roofing'});
  assert.equal(coveringProfileEvidence(state),'ambiguous');
  state.source.hash='b';
  assert.equal(coveringProfileEvidence(state),null);
});

test('the server list projection omits full workspaces, keeps dashboard counts and model comparison eligibility', () => {
  assert(!OWNER_JOB_LIST_SELECT.split(',').includes('state'));
  assert(!OWNER_JOB_LIST_SELECT.includes('workspace'));
  const raw = {id:'job',revision:2,title:'Job',multi:'1',progress:'review',file0:'ready',file1:'ready',excluded1:'true',file2:'uploading',
    modelSource:{name:'model.dxf',format:'dxf'},modelHash:'hash',firstFace:'face',junk:'private'};
  const {jobs:[row]} = ownerClientResult({jobs:[raw]});
  assert.equal(row.summary.sourceCount,1);
  assert.equal(row.summary.status,'Prepared for review');
  assert.equal(row.summary.model.hasFaces,true);
  assert.equal(row.state.title,'Job');
  assert(!JSON.stringify(row).includes('private'));
});

test('local review timing records a milestone once without job contents or identifiers', () => {
  const event='qc.intelligence.first-result';
  performance.clearMarks(event);
  const record = beginReviewTiming('open');
  const state = { title:'secret',source:{name:'private.pdf',bytes:88000},scope:'private',estimatingAgent:{extraction:'image'} };
  record('first-result',state);
  record('first-result',state);
  const marks = performance.getEntriesByName(event);
  assert.equal(marks.length,1);
  assert.deepEqual(marks[0].detail,{origin:'open',size:'under-5MB',pages:'unknown',extraction:'raster',material:'unknown'});
  assert(!JSON.stringify(marks).includes('private'));
});
