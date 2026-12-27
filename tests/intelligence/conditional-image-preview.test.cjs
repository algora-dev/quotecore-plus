/** Offline image reconstruction and presentation checks. Set QC_RETAINED_ROOF_REPLAY
 * to a local, untracked {revision,state} projection to replay the six-face job. */
require('tsx/cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {createElement} = require('react');
const {renderToStaticMarkup} = require('react-dom/server');
const {initialState} = require('../../app/lib/intelligence/owner-pilot/core.ts');
const {canonicalRoof} = require('../../app/lib/intelligence/roofing/canonical-review.ts');
const {requirementReview} = require('../../app/lib/intelligence/roofing/requirements.ts');
const {scopeText} = require('../../app/lib/intelligence/roofing/intake-scope.ts');
const {prepareProposalCosts} = require('../../app/lib/intelligence/roofing/native-cost-review.ts');
const {materialRoofGroups,prepareAgentMaterialPreviewWithSvgs,currentMaterialPurchase} = require('../../app/lib/intelligence/roofing/agent-material-plan.ts');
const {analyse} = require('../../app/lib/intelligence/structured-geometry/core.ts');
const {imageScanReview} = require('../../app/lib/intelligence/structured-geometry/image-scan-review.ts');
const {buildRoofReview} = require('../../app/lib/intelligence/structured-geometry/roof-review-view.ts');
const {solveCommonEaves} = require('../../app/lib/intelligence/structured-geometry/roof-plan-review.ts');
const {reconstruct} = require('../../app/lib/intelligence/structured-geometry/reconstruct.ts');
const {derivePerimeterFeatures} = require('../../app/lib/intelligence/structured-geometry/roof-perimeter-features.ts');

const originalCss = require.extensions['.css'];
require.extensions['.css'] = () => {};
const {UnifiedRoofReview} = require('../../app/components/intelligence/UnifiedRoofReview.tsx');
const {MaterialPlanning} = require('../../app/components/intelligence/MaterialPlanning.tsx');
if (originalCss) require.extensions['.css'] = originalCss;
else delete require.extensions['.css'];

const hash = 'b'.repeat(64);
const at = '2026-12-01T12:00:00Z';
const near = (a,b) => assert.ok(Math.abs(a-b)<1e-6, `${a} differs from ${b}`);

function fixture({skew=0.4,groups=1} = {}) {
  const geometry = {faces:[], edges:[],notes:['Compare roof heights with the original elevation.'], dimension:null};
  for (let i=0; i<groups; i++) {
    const x = 20 + i*200;
    const a = {x,y:10}, b = {x:x+100,y:10};
    const c = {x:x+100,y:50}, d = {x,y:50};
    const e = {x:x+100,y:90+skew}, f = {x,y:90};
    geometry.faces.push({name:'Upper',points:[a,b,c,d],pitch:30},{name:'Lower',points:[d,c,e,f],pitch:30});
    const edge = (kind,p,q) => geometry.edges.push({kind,points:[p,q]});
    edge('gutter',b,a);
    edge('gutter',e,f);
    edge('ridge',d,c);
    edge('barge',b,c);
    edge('barge',c,e);
    edge('barge',f,d);
    edge('barge',d,a);
  }
  const scan = {requestId:'retained',sourceHash:hash,imageHash:hash,at,model:'offline',usage:null,ruleVersions:[],geometry};
  return {
    ...initialState('Offline roof',scopeText(['covering'],'')),
    source:{kind:'image',name:'drawing.png',hash,bytes:1},
    plan:{page:1,width:500,height:400,hash,bytes:1},
    attempts:[{id:'retained',started:at,state:'completed',scan}],
    calibration:{points:[{x:20,y:10},{x:120,y:10}],metres:10},
    scanCalibration:{version:1,sourceHash:hash,imageHash:hash,page:1,status:'owner-confirmed',reason:'Source dimension'},
    estimatingAgent:{version:1,sourceHash:hash,mode:'agent',stage:'review',extraction:'image',page:1,
      tried:[1],group:null,receipts:[],message:'Review roof',revision:4,reviewPreparedAt:at},
  };
}

const componentId='11111111-1111-4111-8111-111111111111',componentRevision='d'.repeat(64);
const sheetSettings={version:1,sourceHash:hash,componentId,componentRevision,stockMode:'bank-first',confirmed:true,
  profile:{id:'synthetic sheets',coverMm:760,leftLapMm:0,rightLapMm:0,endAllowanceMm:0,cutGapMm:5,
    maxLengthMm:25000,lengthIncrementMm:1,allowEndForEnd:false,rulesConfirmed:true}};

test('separate roof planes still produce a complete cut list and map without assumed offcut savings',()=>{
  const state=fixture({skew:3,groups:2}),before=JSON.stringify(state);
  assert.equal(imageScanReview(state).document,null);
  assert.ok(buildRoofReview(state).edges.every(edge=>edge.physical===null));
  const {plan,nativeSvgs}=prepareAgentMaterialPreviewWithSvgs(state,sheetSettings);
  assert.equal(plan.status,'prepared',plan.reason);
  assert.equal(plan.geometryBasis,'measured-image-faces');
  assert.deepEqual(plan.groups.flatMap(group=>group.faceIds),['scan-face-1','scan-face-2','scan-face-3','scan-face-4']);
  assert.ok(plan.purchase.newSheets>0);
  assert.equal(plan.purchase.newSheets,plan.purchase.purchaseRows.length);
  assert.equal(plan.groups[0].reusedPositions,0);
  assert.ok(plan.groups[0].review);
  assert.ok(nativeSvgs['image-faces'].includes('<svg'));
  near(plan.purchase.netRoofAreaM2,imageScanReview(state).gross);
  assert.ok(plan.purchase.suppliedCoverAreaM2>=plan.purchase.netRoofAreaM2);
  assert.equal(plan.orderReady,false);
  assert.equal(JSON.stringify(state),before);
  const saved={...state,agentMaterialPlan:plan,agentMaterialSettings:sheetSettings};
  assert.deepEqual(currentMaterialPurchase(saved,componentId,componentRevision),plan.purchase);
  const changed=structuredClone(saved);
  changed.attempts[0].scan.geometry.faces[0].pitch=32;
  assert.equal(currentMaterialPurchase(changed,componentId,componentRevision),null);
});

test('pricing shows high purchased cover even with no usable offcuts',()=>{
  const state=fixture(),rules={...sheetSettings,profile:{...sheetSettings.profile,coverMm:3000}};
  const {plan}=prepareAgentMaterialPreviewWithSvgs(state,rules);
  assert.equal(plan.status,'prepared',plan.reason);
  const html=renderToStaticMarkup(createElement(MaterialPlanning,{
    state:{...state,agentMaterialPlan:plan,agentMaterialSettings:rules},
    component:{componentId,componentRevision,name:'Corrugate',sheetProfile:{coverMm:3000}},viewMode:'pricing',
    busy:false,current:true,save:async()=>true,clear:async()=>true,onOpenCutList:()=>{},
  }));
  assert.match(html,/Review material allowance/);
  assert.match(html,/20% extra cover/);
  assert.match(html,/New stock for every position/);
  assert.match(html,/Review cut list/);
  assert.match(html,/Use measured area instead/);
});

test('clearing an applied cut list is available directly from pricing and calls the clear action once', async t=>{
  const {JSDOM}=require('jsdom');
  const {act,useState}=require('react');
  const {createRoot}=require('react-dom/client');
  const {window}=new JSDOM('<div id="root"></div>',{pretendToBeVisual:true});
  const globals={window,document:window.document,IS_REACT_ACT_ENVIRONMENT:true};
  const prior=Object.getOwnPropertyDescriptors(globalThis);
  Object.assign(globalThis,globals);
  const root=createRoot(window.document.getElementById('root'));
  t.after(async()=>{
    await act(async()=>root.unmount());
    for(const key of Object.keys(globals)){
      if(prior[key])Object.defineProperty(globalThis,key,prior[key]);
      else delete globalThis[key];
    }
    window.close();
  });
  let clears=0;
  const state=fixture(),{plan}=prepareAgentMaterialPreviewWithSvgs(state,sheetSettings);
  function App(){
    const [applied,setApplied]=useState(true);
    return createElement(MaterialPlanning,{
      state:applied?{...state,agentMaterialPlan:plan,agentMaterialSettings:sheetSettings}:state,
      component:{componentId,componentRevision,name:'Corrugate',sheetProfile:{coverMm:760}},viewMode:'pricing',
      busy:false,current:true,save:async()=>true,clear:async()=>{clears++;setApplied(false);},
    });
  }
  await act(async()=>root.render(createElement(App)));
  const button=()=>[...window.document.querySelectorAll('button')].find(button=>button.textContent==='Use measured area instead');
  assert.ok(button());
  assert.equal(button().closest('details'),null);
  await act(async()=>button().click());
  assert.equal(clears,1);
  assert.equal(button(),undefined);
});

test('an unclassified angled boundary cannot produce reusable stock and is flagged in both sheet views',()=>{
  const state=fixture({skew:15});
  state.attempts[0].scan.geometry.edges[1].kind='uncertain';
  const {plan}=prepareAgentMaterialPreviewWithSvgs(state,sheetSettings);
  assert.equal(plan.status,'prepared',plan.reason);
  assert.deepEqual(plan.unclassifiedCuts,['scan-edge-2']);
  assert.ok(plan.groups.every(group=>group.reusedPositions===0));
  for(const viewMode of ['cutlist','offcuts']){
    const html=renderToStaticMarkup(createElement(MaterialPlanning,{
      state:{...state,agentMaterialPlan:plan,agentMaterialSettings:sheetSettings},
      component:{componentId,componentRevision,name:'Corrugate',sheetProfile:{coverMm:760}},viewMode,
      busy:false,current:true,save:async()=>true,clear:async()=>true,
    }));
    assert.match(html,/Some angled edges have no classification. Classify them in Digital Takeoff/);
  }
});

test('a measurable subset stays visible without pricing the whole roof as that subset',()=>{
  const state=fixture();
  state.attempts[0].scan.geometry.faces[1].pitch=null;
  const {plan}=prepareAgentMaterialPreviewWithSvgs(state,sheetSettings);
  assert.equal(plan.status,'prepared',plan.reason);
  assert.deepEqual(plan.unplannedFaces,['F2']);
  assert.deepEqual(plan.groups[0].faceIds,['scan-face-1']);
  const saved={...state,agentMaterialPlan:plan,agentMaterialSettings:sheetSettings};
  assert.equal(currentMaterialPurchase(saved,componentId,componentRevision),null);
  delete plan.unplannedFaces;
  assert.equal(currentMaterialPurchase(saved,componentId,componentRevision),null,'Removing the missing face marker invalidates the receipt');
});

function commercialSnapshot(state) {
  const id = n => String(n).repeat(8)+'-1111-4111-8111-111111111111';
  const library = {
    currency:'NZD',
    collection:{id:id(4),company_id:id(1),name:'Offline',is_bootstrap:true,currency:'NZD'},
    rows:[{
      id:id(5),company_id:id(1),collection_id:id(4),name:'Roof covering',component_type:'main',
      measurement_type:'area',is_active:true,is_system:false,pricing_setup_practice:false,sold_by:'area',
      default_material_rate:12,default_labour_rate:8,default_waste_type:'none',default_waste_percent:0,
      default_waste_fixed:0,default_pitch_type:'rafter',pricing_strategy:'per_unit',
    }],
  };
  const roof = canonicalRoof(state,'scan');
  const costs = prepareProposalCosts(id(1),id(2),{id:id(3),revision:4,state},library);
  assert.ok(costs.estimate?.lines.length);
  assert.equal(costs.commercialAuthorized,false);
  return JSON.stringify({state,roof,requirements:requirementReview(roof,[]),estimate:costs.estimate});
}

function render(state,detailed,reviewMode='3d') {
  return renderToStaticMarkup(createElement(UnifiedRoofReview,{
    state,detailed,reviewMode,adoptDrainage:async()=>{},onEdit:()=>{},
  }));
}

function assertIsolated(state) {
  const review = imageScanReview(state);
  const view = buildRoofReview(state);
  const plain = buildRoofReview(state,{conditionalPreview:false});
  assert.equal(review.document,null);
  assert.equal(view.groups[0].document,null);
  assert.equal(view.groups[0].datum,'preview-assumed');
  assert.equal(view.groups[0].preview.commercialAuthorized,false);
  assert.equal(view.commercialAuthorized,false);
  assert.equal(plain.groups[0].preview,undefined);
  assert.equal(plain.groups[0].diagnostics,undefined);
  assert.deepEqual(view.faces,plain.faces);
  assert.deepEqual(view.edges,plain.edges);
  assert.deepEqual(derivePerimeterFeatures(view),derivePerimeterFeatures(plain));
  assert.ok(view.edges.every(e=>e.id.startsWith('scan-edge-') && e.physical===null && e.observedPhysical===null));
  assert.throws(()=>materialRoofGroups(view),/sheet planning/);
  assert.equal(analyse(review.preview.document).totals,null);
}

test('slightly skewed trace fits relative heights while exact common eaves and native continuity stay held',()=>{
  const state = fixture(), review = imageScanReview(state);
  assert.equal(solveCommonEaves(review.plan,'test',30,0,'Test').reconstruction,null);
  assert.deepEqual(review.supportedFaceIds,['scan-face-1','scan-face-2']);
  assert.deepEqual(review.preview.eaves.map(e=>e.basis),['gutter','gutter']);
  assert.equal(review.failedJoins.length,1);
  const join = review.failedJoins[0];
  assert.equal(join.edgeId,'scan-edge-3');
  assert.ok(join.maxGapMm > join.residualMm && join.residualMm > 0);
  near(join.residualMm,review.preview.maxGapMm);
  const doc = review.preview.document;
  const planes = analyse(doc).faces.map((f,i)=>({
    id:f.id,pitch:f.pitch,downhill:f.downhill,anchorVertex:0,height:doc.faces[i].outer[0][2],reference:'Preview replay',
  }));
  const strict = reconstruct(review.plan,'test',{sourceHash:hash,layer:'test',planes});
  assert.equal(strict.conditionalSurface,null);
  near(strict.gaps[0].maxGap*1000,join.residualMm);
  assertIsolated(state);
});

test('exact image solutions remain exact, and a barge cannot act as an inferred gutter',()=>{
  const state = fixture({skew:0}), exact = imageScanReview(state);
  assert.ok(exact.document);
  assert.equal(exact.preview,null);
  assert.deepEqual(exact.failedJoins,[]);
  for (const e of state.attempts[0].scan.geometry.edges) e.kind = e.kind==='ridge'?'uncertain':'barge';
  const held = imageScanReview(state);
  assert.equal(held.document,null);
  assert.equal(held.preview,null);
  assert.deepEqual(held.supportedFaceIds,[]);
});

test('large residuals, stale bindings and missing pitches cannot create a model',()=>{
  const state = fixture({skew:36}), review = imageScanReview(state);
  assert.ok(review.failedJoins.some(j=>j.residualMm>400));
  assert.match(review.reason,/exceeds this image’s preview limit/);
  assert.equal(review.preview,null);
  assert.equal(review.document,null);
  state.attempts[0].scan.geometry.faces[0].pitch = null;
  const missing = imageScanReview(state);
  assert.equal(missing.preview,null);
  assert.deepEqual(missing.supportedFaceIds,['scan-face-2']);
  const ui = render(state,false);
  assert.match(ui,/Review scanned pitches/);
  assert.doesNotMatch(ui,/Review pitch, direction or height evidence|Conditional 3D Preview/);
  state.scanCalibration.page = 2;
  assert.equal(imageScanReview(state),null);
});

test('two disconnected traced roofs have independent local datums and no combined document',()=>{
  const state = fixture({groups:2}), review = imageScanReview(state);
  assert.equal(review.groupResults.length,2);
  assert.equal(review.preview,null);
  assert.equal(review.document,null);
  for (const group of review.groupResults) {
    assert.equal(group.datum,'preview-assumed');
    assert.equal(group.document,null);
    assert.equal(Math.min(...group.preview.eaves.map(e=>e.heightMm)),0);
    assert.deepEqual(group.preview.document.faces.map(f=>f.id),group.faceIds);
    assert.equal(group.failedJoins.length,1);
  }
  assert.equal(buildRoofReview(state).groups.length,2);
  const first = JSON.stringify(review.groupResults[0]);
  state.attempts[0].scan.geometry.faces[3].pitch = 32;
  assert.equal(JSON.stringify(imageScanReview(state).groupResults[0]),first);
});

test('Standard and Detailed show the same preview warning and preserve measurements, selections and pricing',()=>{
  const state = fixture();
  const before = commercialSnapshot(state);
  const standard = render(state,false), detailed = render(state,true);
  for (const markup of [standard,detailed]) {
    assert.match(markup,/Conditional 3D Preview/);
    assert.match(markup,/does not affect measurements or pricing/);
    assert.match(markup,/largest remaining gap/);
  }
  assert.match(standard,/<details><summary>3D join diagnostics/);
  assert.match(detailed,/<details open=""><summary>3D join diagnostics/);
  assert.match(standard,/Failed joins/);
  assert.match(detailed,/Gap after fitting/);
  const plan = render(state,false,'plan'), expanded = render(state,true,'plan');
  assert.match(plan,/Use downpipe rule on this job/);
  for(const name of ['All face and edge measurements','Drawing notes','Original evidence and coverage']){
    assert.match(plan,new RegExp(`<details><summary>${name}`));
    assert.match(expanded,new RegExp(`<details open=""><summary>${name}`));
  }
  assert.equal(commercialSnapshot(state),before);
});

test('Standard disclosures open on demand and a failed join selects both adjacent faces',async t=>{
  const {JSDOM}=require('jsdom');
  const {act}=require('react');
  const {createRoot}=require('react-dom/client');
  const {window}=new JSDOM('<div id="root"></div>',{pretendToBeVisual:true});
  window.HTMLCanvasElement.prototype.getContext=()=>null;
  const globals={window,document:window.document,IS_REACT_ACT_ENVIRONMENT:true};
  const prior=Object.getOwnPropertyDescriptors(globalThis);
  Object.assign(globalThis,globals);
  const root=createRoot(window.document.getElementById('root'));
  t.after(async()=>{
    await act(async()=>root.unmount());
    for(const key of Object.keys(globals)){
      if(prior[key])Object.defineProperty(globalThis,key,prior[key]);
      else delete globalThis[key];
    }
    window.close();
  });

  const state=fixture({groups:2});
  state.dossier={sourceHash:hash,pages:[{page:1,hits:[{excerpt:'80 mm downpipe and skylight'}]}]};
  state.attempts[0].scan.drawingPitches=[{
    kind:'elevation',view:'Elevation A',degrees:30,faceMatches:[{faceNumber:1,reason:'Slope shown in Elevation A'}],
  }];
  const view=buildRoofReview(state),join=view.groups[0].diagnostics.failedJoins[0];
  assert.deepEqual(view.edges.find(edge=>edge.id===join.edgeId).faces,[]);
  const document=window.document;
  const disclosure=title=>[...document.querySelectorAll('details > summary')].find(summary=>summary.textContent.startsWith(title));
  const highlighted=()=>[...document.querySelectorAll('[data-face-color][aria-pressed="true"]')];
  const click=async element=>await act(async()=>element.dispatchEvent(new window.MouseEvent('click',{bubbles:true})));
  await act(async()=>root.render(createElement(UnifiedRoofReview,{state,initialTab:'compare'})));
  const drainage=disclosure('Drainage, catchments & roof features');
  const diagnostics=disclosure('3D join diagnostics');
  assert.equal(drainage.parentElement.open,false);
  assert.equal(diagnostics.parentElement.open,false);
  await act(async()=>{diagnostics.parentElement.open=true;});
  assert.equal(diagnostics.parentElement.open,true);
  await click(diagnostics.parentElement.querySelector('tbody button'));
  assert.equal(highlighted().length,2);
  assert.doesNotMatch(document.body.textContent,/Faces Not associated/);

  await click(highlighted()[0]);
  assert.match(document.body.textContent,/Slope shown in Elevation A/);
  await act(async()=>root.render(createElement(UnifiedRoofReview,{state,initialTab:'compare',detailed:true})));
  assert.equal(drainage.parentElement.open,true);
  assert.equal(diagnostics.parentElement.open,true);
});

test('Detailed lists native mismatches without switching to an image preview',()=>{
  const {ownerCalibration} = require('../../app/lib/intelligence/owner-pilot/agent-calibration.ts');
  const rectangle = (a,b) => [[a,0],[b,0],[b,100],[a,100]];
  const document = {
    schemaVersion:1,sourceHash:hash,page:1,width:500,height:300,paths:[],candidateCount:0,omitted:{},
    engine:'Offline PDF topology',truncated:false,
    roofProposal:{
      reviewRequired:true,outline:rectangle(0,100),outlineRefs:['outline-a','outline-b'],
      lines:[{a:[50,0],b:[50,100],refs:['ridge'],connected:true,preferred:true}],
      faces:[rectangle(0,50),rectangle(50,100)],
      fallEvidence:[180,0.1].map((downhill,face)=>({
        face,pitch:25,downhill,shaftRef:'shaft-'+face,headRef:'head-'+face,labelPoint:[25+50*face,50],
      })),
    },
  };
  const state = {
    ...initialState('Native gap','Roof covering'),source:{name:'roof.pdf',hash,bytes:1},pdfNativePage:1,
    pdfEvidence:{document,agentCalibration:ownerCalibration(document,{
      sourceHash:hash,page:1,method:'owner-scale',denominator:100,confirmed:true,
    })},
  };
  const view = buildRoofReview(state);
  const edge = view.edges.find(e=>e.faces.length===2);
  assert.equal(edge.physical,null);
  assert.ok(edge.joinGapMm>0);
  assert.ok(view.groups.every(g=>!g.preview));
  const standard = render(state,false), detailed = render(state,true);
  assert.match(standard,/physical quantities remain held/);
  assert.doesNotMatch(standard,/Native join gaps/);
  assert.match(detailed,/Native join gaps/);
  assert.doesNotMatch(detailed,/Conditional 3D Preview/);
});

test('retained revision 38 six-face image remains held with a separately fitted, unpriced preview',
  {skip:!process.env.QC_RETAINED_ROOF_REPLAY},()=>{
    const {revision,state} = JSON.parse(readFileSync(process.env.QC_RETAINED_ROOF_REPLAY,'utf8'));
    assert.equal(revision,38);
    const before = JSON.stringify(state);
    const review = imageScanReview(state);
    assert.equal(review.supportedFaceIds.length,6);
    assert.equal(review.preview.document.faces.length,6);
    assert.equal(review.failedJoins.length,6);
    assert.ok(review.failedJoins.every(j=>j.edgeId.startsWith('scan-edge-') && j.maxGapMm>0));
    assert.deepEqual(review.preview.eaves.map(e=>e.basis),['ridge','exterior','ridge','gutter','gutter','gutter']);
    assert.ok(review.preview.maxGapMm>0 && review.preview.maxGapMm<=review.preview.toleranceMm);
    assert.ok(Math.max(...review.failedJoins.map(j=>j.maxGapMm))>review.preview.toleranceMm);
    assertIsolated(state);
    assert.match(render(state,true),/Failed joins/);
    assert.equal(JSON.stringify(state),before);
  });
