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
  assert.deepEqual(REVIEW_DEPTHS,['Standard','Detailed']);
  assert.equal(defaultReviewLayout().depth,'Standard');
  assert.deepEqual(readReviewLayout('{"version":1,"depth":"Minimal","pinned":["materials"],"collapsed":["drawings"]}'),
    {version:1,depth:'Standard',pinned:['materials'],collapsed:['drawings']});
  assert.equal(readReviewLayout('{"version":1,"depth":"Unknown"}'),null);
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

test('switching review detail keeps the native geometry, prices and saved choices intact', async t => {
  const { JSDOM } = require('jsdom');
  const dom = new JSDOM('<div id="root"></div>', {url:'https://local.test/',pretendToBeVisual:true});
  const { window } = dom;
  window.HTMLCanvasElement.prototype.getContext = () => null;
  const globals = {window,document:window.document,sessionStorage:window.sessionStorage,
    localStorage:window.localStorage,IS_REACT_ACT_ENVIRONMENT:true};
  const prior = Object.getOwnPropertyDescriptors(globalThis);
  Object.assign(globalThis,globals);
  // The workbench imports the PDF preview's browser worker via import.meta.url.
  const unregisterESM = require('tsx/esm/api').register();
  const unregister = require('tsx/cjs/api').register();
  const css = require.extensions['.css'];
  require.extensions['.css'] = () => {};
  t.after(async () => {
    if (css) require.extensions['.css'] = css;
    else delete require.extensions['.css'];
    unregister();
    await unregisterESM();
    for (const key of Object.keys(globals)) {
      if (prior[key]) Object.defineProperty(globalThis,key,prior[key]);
      else delete globalThis[key];
    }
    window.close();
  });
  const { createElement, act } = require('react');
  const { createRoot } = require('react-dom/client');
  const { JobWorkbench } = require('../../app/components/intelligence/JobWorkbench.tsx');
  const { initialState } = require('../../app/lib/intelligence/owner-pilot/core.ts');
  const { scopeText } = require('../../app/lib/intelligence/roofing/intake-scope.ts');
  const { canonicalRoof } = require('../../app/lib/intelligence/roofing/canonical-review.ts');
  const { prepareProposalCosts } = require('../../app/lib/intelligence/roofing/native-cost-review.ts');
  const company='11111111-1111-4111-8111-111111111111', actorId='22222222-2222-4222-8222-222222222222';
  const jobId='33333333-3333-4333-8333-333333333333', collection='44444444-4444-4444-8444-444444444444', hash='a'.repeat(64);
  const state = initialState('Roof review',scopeText(['covering'],''));
  state.structured = {source:{name:'Roof.dxf',hash,bytes:1,format:'dxf'},selectedLayer:'ROOF',
    document:{schemaVersion:1,sourceHash:hash,format:'dxf',units:'metres',engine:'Native CAD',origin:[0,0,0],
      faces:[{id:'face-1',sourceRefs:['DXF:ROOF'],outer:[[0,0,0],[10,0,0],[10,5,2],[0,5,2]],holes:[]}],
      inventory:{faces:1},layers:{ROOF:1},issues:[]}};
  state.estimatingAgent = {version:1,sourceHash:hash,mode:'native',extraction:'cad',stage:'review',page:null,
    tried:[],group:null,receipts:[],message:'Prepared',revision:4};
  const candidate = canonicalRoof(state,'model');
  const library = {currency:'NZD',collection:{id:collection,company_id:company,name:'Default',is_bootstrap:true,currency:'NZD'},
    rows:[{...product,id:'55555555-5555-4555-8555-555555555555',company_id:company,collection_id:collection,name:'Roof covering',
      component_type:'main',sold_by:'area',default_material_rate:12,default_labour_rate:8,default_waste_type:'none',
      default_waste_percent:0,default_waste_fixed:0,default_pitch_type:'rafter'}]};
  const prepared = prepareProposalCosts(company,actorId,{id:jobId,revision:4,state},library);
  state.estimatingAgent.prepared = prepared;
  state.estimatingAgent.componentOptions = [{requirement:'covering',label:'Alternatives',
    items:[{id:'option',revision:'v1',name:'Other approved covering'}]}];
  state.jobSources = {version:1,primaryId:'source',activeId:'source',files:[
    {id:'source',...state.structured.source,kind:'dxf',status:'ready'},
    {id:'other',name:'Reference.pdf',kind:'pdf',hash:'b'.repeat(64),status:'ready'}
  ]};
  assert.ok(prepared.estimate.costs.direct > 0 && prepared.selections.length);
  const snapshot = JSON.stringify({state,candidate});
  const keys = reviewLayoutKeys('workspace',actorId,jobId);
  window.localStorage.setItem(keys.personal,JSON.stringify({version:1,depth:'Minimal',pinned:['quote']}));
  const review = {jobId,actorId,revision:4,fingerprint:'review',tasks:[
    {id:'check',title:'Check this item',kind:'geometry',status:'held',priority:'blocker',actions:[],how:[],evidence:[]}
  ]};
  const calls = [];
  const root = createRoot(window.document.querySelector('#root'));
  const select = selector => window.document.querySelector(selector);
  const click = label => act(async () => {
    const button = [...window.document.querySelectorAll('button')].find(b => b.textContent === label || b.lastElementChild?.textContent === label);
    assert.ok(button,label);
    button.click();
  });
  try {
    await act(async () => root.render(createElement(JobWorkbench,{state,candidate,review,workspaceSlug:'workspace',
      revision:4,busy:false,live:false,command:async action => calls.push(action)})));
    assert.deepEqual([...window.document.querySelectorAll('.qc-review-depth button')].map(b => b.textContent),REVIEW_DEPTHS);
    assert.equal(select('.qc-review-depth [aria-pressed=true]').textContent,'Standard');
    assert.equal(window.document.querySelectorAll('.qc-review-module').length,4);
    assert.equal(select('.qc-review-module h3').textContent,'Customer quote');
    assert.equal(select('.qc-review-evidence'),null);
    const summary = () => select('[aria-label="Measured roof summary"]').textContent;
    const before = summary();
    assert.match(before,/m².*NZD/);
    for (const depth of ['Detailed','Standard']) {
      await click(depth);
      assert.equal(readReviewLayout(window.sessionStorage.getItem(keys.job)).depth,depth);
      assert.equal(!!select('.qc-review-evidence'),depth === 'Detailed');
      assert.equal(select('[aria-label="Required checks"] details').open,depth === 'Detailed');
      assert.match(select('[aria-label="Required checks"]').textContent,/Check this item/);
      assert.equal(summary(),before);
      assert.equal(JSON.stringify({state,candidate}),snapshot);
    }
    const check = select('[aria-label="Required checks"]').parentElement;
    assert.equal(check.hidden,false);
    assert.equal(select('.qc-review-filter [aria-expanded=true]').dataset.tone,'danger');
    await click('Evidence & notes');
    assert.equal(check.hidden,true);
    assert.equal(select('.qc-review-filter [aria-expanded=true]').dataset.tone,'neutral');
    const actionButton = select('.qc-review-filter [data-tone=danger]');
    await act(async () => actionButton.click());
    assert.equal(check.hidden,false);
    await click('Calibration');
    const panel = title => [...window.document.querySelectorAll('summary')].find(el => el.textContent.startsWith(title)).parentElement;
    assert.equal(panel('Job drawings').open,false);
    await click('Detailed');
    assert.equal(panel('Job drawings').open,true);
    await click('Standard');
    assert.equal(panel('Job drawings').open,false);
    await click('Measurements');
    await act(async () => { await import('../../app/components/intelligence/UnifiedRoofReview.tsx'); });
    assert.equal(panel('All face and edge measurements').open,false);
    await act(async()=>{panel('All face and edge measurements').open=true;});
    assert.ok(panel('All face and edge measurements').open);
    await click('Detailed');
    assert.equal(panel('All face and edge measurements').open,true);
    await click('Standard');
    await click('3D Roof');
    assert.equal(panel('Original evidence and coverage').open,false);
    await click('Detailed');
    assert.ok(panel('Original evidence and coverage').open);
    await click('Standard');
    await click('Materials');
    await act(async () => {
      await import('../../app/components/intelligence/MeasurementGroups.tsx');
      await import('../../app/components/intelligence/EstimatingAgent.tsx');
    });
    const groups = panel('Individual measurements and allowances');
    const suggestions = panel('Other suggested product options');
    assert.equal(groups.open,false);
    assert.equal(suggestions.open,false);
    await click('Detailed');
    assert.ok(groups.open && suggestions.open);
    const feature = groups.querySelector('input[type=checkbox]');
    await act(async () => feature.click());
    await click('Standard');
    assert.ok(!groups.open && !suggestions.open);
    await click('Detailed');
    assert.equal(panel('Individual measurements and allowances').querySelector('input[type=checkbox]').checked,true);
    assert.equal(summary(),before);
    assert.equal(JSON.stringify({state,candidate}),snapshot);
    assert.deepEqual(calls,[]);
    let opened = false;
    await act(async () => root.render(createElement(JobWorkbench,{state,candidate,review:{...review,tasks:[]},workspaceSlug:'workspace',
      revision:4,busy:false,live:false,command:async action => calls.push(action),openWorkspace:()=>{opened=true;}})));
    assert.equal(select('.qc-owner-readiness .qc-intel-pill').textContent,'Draft ready');
    assert.equal(select('.qc-review-filter [aria-expanded=true]'),null);
    await act(async () => select('.qc-owner-readiness [data-qc-variant=primary]').click());
    assert.equal(opened,true);
    assert.deepEqual(calls,[]);

    opened=false;
    const agent=state.estimatingAgent;
    const unpriced={...state,estimatingAgent:{...agent,prepared:{...agent.prepared,estimate:null}}};
    await act(async () => root.render(createElement(JobWorkbench,{state:unpriced,candidate,review:{...review,tasks:[]},workspaceSlug:'workspace',
      revision:4,busy:false,live:false,command:async action=>calls.push(action),openWorkspace:()=>{opened=true;}})));
    assert.equal(select('.qc-owner-readiness .qc-intel-pill').textContent,'Measurements ready · pricing pending');
    assert.equal(select('.qc-review-filter [data-tone=danger]'),null);
    assert.equal(select('.qc-review-filter [aria-expanded=true]'),null);
    await act(async()=>select('.qc-owner-readiness [data-qc-variant=primary]').click());
    assert.equal(opened,true);
    await click('Results');
    await click('Suggested checks (1)');
    await click('Review products and prices');
    assert.equal(select('.qc-intel-hub-tab[aria-current=page]')?.lastElementChild?.textContent,'Materials');
    assert.deepEqual(calls,[]);
  } finally { await act(async () => root.unmount()); }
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
