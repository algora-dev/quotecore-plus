/** Offline image evidence, native costing and sheet planning. */
require('tsx/cjs');
const test=require('node:test');
const assert=require('node:assert/strict');
const {initialState}=require('../../app/lib/intelligence/owner-pilot/core.ts');
const {scopeText}=require('../../app/lib/intelligence/roofing/intake-scope.ts');
const {digest}=require('../../app/lib/intelligence/policy/approval.ts');
const {coveringEvidence,coveringProfileEvidence}=require('../../app/lib/intelligence/roofing/component-vocabulary.ts');
const {prepareProposalCosts,executeCostReview}=require('../../app/lib/intelligence/roofing/native-cost-review.ts');
const {ownerConfirmedSubstitution,sheetPlanningIssue,sheetProductBinding}=require('../../app/lib/intelligence/roofing/sheet-eligibility.ts');
const {prepareAgentMaterialPlan,currentMaterialPurchase,materialPlanMatchesInput}=require('../../app/lib/intelligence/roofing/agent-material-plan.ts');
const id=n=>String(n).repeat(8)+'-1111-4111-8111-111111111111';
const sourceHash='a'.repeat(64),imageHash='b'.repeat(64),at='2026-12-01T12:00:00Z';
const tileNote='The new slopes call for roof tiles to match the existing main roof. The retained pitches are unconfirmed.';
function stateFor(notes=[tileNote]){
 const [a,b,c,d,e,f]=[[20,10],[120,10],[120,50],[20,50],[120,90],[20,90]].map(([x,y])=>({x,y}));
 const geometry={notes,dimension:null,faces:[{name:'North',points:[a,b,c,d],pitch:30},{name:'South',points:[d,c,e,f],pitch:30}],
  edges:[['gutter',b,a],['gutter',e,f],['ridge',d,c],['barge',b,c],['barge',c,e],['barge',f,d],['barge',d,a]].map(([kind,...points])=>({kind,points}))};
 const scan={requestId:'scan',sourceHash,imageHash,sourcePage:3,at,model:'offline',usage:null,ruleVersions:[],geometry};
 return {...initialState('Offline roof',scopeText(['covering','underlay'],'')),
  source:{name:'example.pdf',hash:sourceHash,bytes:1},pdfNativePage:3,
  plan:{page:3,width:500,height:400,bytes:1,hash:imageHash},
  attempts:[{id:'attempt',state:'completed',sourceHash,imageHash,sourcePage:3,started:at,scan}],
  calibration:{points:[a,b],metres:10},scanCalibration:{version:1,sourceHash,imageHash,page:3,status:'owner-confirmed',reason:'Source dimension'},
  estimatingAgent:{version:1,sourceHash,mode:'agent',stage:'review',extraction:'image',page:3,tried:[3],group:null,receipts:[],message:'Review',revision:4,reviewPreparedAt:at}};
}
const row=(n,name)=>({id:id(n),company_id:id(1),collection_id:id(4),name,component_type:'main',measurement_type:'area',is_active:true,is_system:false,pricing_setup_practice:false,
 sold_by:'area',default_material_rate:12,default_labour_rate:8,default_waste_type:'none',default_waste_percent:0,default_waste_fixed:0,default_pitch_type:'rafter',pricing_strategy:'per_unit'});
const metal={...row(5,'Corrugate .40g'),sold_by:'lineal',cover_width_mm:760},tile=row(6,'Concrete roof tiles'),underlay=row(7,'Roofing underlay');
const lib=(...rows)=>({currency:'NZD',collection:{id:id(4),company_id:id(1),name:'Offline',is_bootstrap:true,currency:'NZD'},rows});
const job=state=>({id:id(3),revision:4,state});
const prepare=(state,...rows)=>prepareProposalCosts(id(1),id(2),job(state),lib(...rows));
const selection={requirement:'covering',origin:'owner',libraryId:metal.id,libraryRevision:digest(metal),reason:'This job only.'};
const profile={id:'Example profile',coverMm:760,leftLapMm:0,rightLapMm:0,endAllowanceMm:0,cutGapMm:5,maxLengthMm:25000,lengthIncrementMm:1,allowEndForEnd:true,rulesConfirmed:true};
const settings={version:1,componentId:metal.id,componentRevision:digest(metal),sourceHash,confirmed:true,stockMode:'bank-first',profile};

test('only the active completed scan can supply roof-covering observations',()=>{
 const s=stateFor();
 assert.deepEqual(coveringEvidence(s),{family:'tile',page:3,fromScan:true,matchExisting:true});
 for(const change of [
  s=>s.attempts[0].state='failed',s=>s.attempts[0].scan.imageHash='f'.repeat(64),
  s=>s.attempts[0].scan.sourceHash='e'.repeat(64),s=>s.attempts[0].sourcePage=1,
  s=>s.attempts[0].scan.sourcePage=1,s=>s.plan.page=2,s=>s.estimatingAgent.page=2,
  s=>s.estimatingAgent.extraction='native',s=>s.estimatingAgent.sourceHash='e'.repeat(64),
 ]){
  const saved=structuredClone(s);change(saved);assert.equal(coveringProfileEvidence(saved),null);
 }
 const staleNative=stateFor();
 staleNative.pdfNativePage=2;
 staleNative.dossier={sourceHash,pages:[{page:2,hits:[{kind:'covering',excerpt:'Corrugated roofing'}]}]};
 assert.deepEqual(coveringEvidence(staleNative),{family:'tile',page:3,fromScan:true,matchExisting:true});
 const other=stateFor(['Tiles in the kitchen.','No roof tiles are specified.','Roof tiles are unconfirmed.',
  'Verify whether the roof is corrugated.','Existing roof tiles remain.','Corrugated wall cladding.','A membrane underlay is required.']);
 other.attempts[0].receipt={rawOutput:'Roof tiles to match existing.'};
 assert.equal(coveringProfileEvidence(other),null);
 const image=stateFor(['The elevations identify concrete roof tiles and call for roof tiles to match existing.']);
 image.source.kind='image';delete image.pdfNativePage;
 assert.equal(coveringProfileEvidence(image),'tile');
});

test('conflicting selected-page evidence holds covering and preserves other measured work',()=>{
 const s=stateFor();
 const page={page:3,hits:[{kind:'covering',excerpt:'Corrugated roofing'}]};
 s.dossier={sourceHash,pages:[page]};
 assert.equal(coveringProfileEvidence(s),'ambiguous');
 s.estimatingAgent.componentSelections=[{...selection,substitutedProfile:'tile'}];
 s.pdfNativePage=2;
 const p=prepare(s,metal,tile,underlay);
 assert.deepEqual(p.estimate.lines.map(l=>l.requirement),['underlay']);
 assert.match(p.held.find(h=>h.requirement==='covering').reason,/separate the roof areas/i);
 assert.equal(p.sheetComponent,undefined);
 page.drawingIndex=true;assert.equal(coveringProfileEvidence(s),null);
 page.drawingIndex=false;page.page=1;assert.equal(coveringProfileEvidence(s),'tile');
 page.page=3;s.dossier.sourceHash='c'.repeat(64);assert.equal(coveringProfileEvidence(s),'tile');
});

test('a tile note prevents automatic metal pricing, keeps quantities and advises on retained scope through final preview',async()=>{
 const s=stateFor(),before=JSON.stringify(s),p=prepare(s,metal,underlay);
 assert.deepEqual(p.estimate.lines.map(l=>l.requirement),['underlay']);
 assert.ok(p.requirements.find(r=>r.id==='covering').quantity.value>0);
 assert.equal(p.sheetComponent,undefined);assert.equal(p.sheetProduct,undefined);
 assert.ok(!p.componentOptions.some(o=>o.requirement==='covering'));
 const hold=p.held.find(h=>h.requirement==='covering').reason;
 assert.match(hold,/page 3.*roof tiles.*match the existing roof.*new covering.*substitution/i);
 const result=await executeCostReview(id(1),id(2),{action:'roof-cost-agent-preview',revision:4},{
  authorize:async()=>{},read:async()=>job(s),readLibrary:async()=>lib(metal,underlay),cas:async()=>assert.fail('Preview wrote state'),
 });
 assert.equal(result.agentReviewPreview.unresolved.find(r=>r.id==='covering').reason,hold);
 assert.equal(JSON.stringify(s),before);
 const matched=prepare(s,metal,underlay,tile);
 assert.equal(matched.estimate.lines.find(l=>l.requirement==='covering').componentId,tile.id);
 assert.equal(matched.sheetComponent,undefined);
});

test('sheet planning and pricing require the same exact owner-confirmed alternative',()=>{
 const s=stateFor(),product=sheetProductBinding(metal,digest(metal));
 for(const choice of [selection,{...selection,origin:'agent',substitutedProfile:'tile'},
  {...selection,substitutedProfile:'shingle'},{...selection,substitutedProfile:'tile',libraryRevision:'e'.repeat(64)}]){
  s.estimatingAgent.componentSelections=[choice];
  assert.equal(ownerConfirmedSubstitution(s,'tile',product),false);
  assert.ok(sheetPlanningIssue(product,'tile',undefined,s));
  const p=prepare(s,metal,underlay);
  assert.ok(!p.selections.some(l=>l.requirement==='covering'));assert.equal(p.sheetComponent,undefined);
 }
 s.estimatingAgent.componentSelections=[{...selection,substitutedProfile:'tile'}];
 const p=prepare(s,metal,tile,underlay);
 assert.equal(p.sheetComponent.componentId,metal.id);
 assert.match(p.selections.find(l=>l.requirement==='covering').reason,/Owner confirmed.*tile.*job only/);
 assert.equal(coveringProfileEvidence(s),'tile');
 assert.equal(sheetPlanningIssue(product,'tile',undefined,s),null);
 s.agentMaterialSettings=settings;s.agentMaterialPlan=prepareAgentMaterialPlan(s,settings);
 const quoted=prepare(s,metal,underlay);
 assert.equal(quoted.estimate.lines.find(l=>l.requirement==='covering').materialPurchase.receiptFingerprint,s.agentMaterialPlan.purchase.receiptFingerprint);
 delete s.estimatingAgent.componentSelections;
 assert.ok(!prepare(s,metal,underlay).selections.some(l=>l.requirement==='covering'));
});

test('provisional sheet layouts remain inspectable but cannot set purchase quantities',()=>{
 const s=stateFor(['Corrugated metal roofing.']);
 s.scanCalibration.status='provisional';
 s.agentMaterialSettings=settings;s.agentMaterialPlan=prepareAgentMaterialPlan(s,settings);
 const plan=s.agentMaterialPlan;
 assert.equal(plan.status,'prepared',plan.reason);assert.ok(plan.provisional&&plan.purchase.newSheets>0);
 assert.equal(materialPlanMatchesInput(s,settings,plan),true);
 assert.equal(currentMaterialPurchase(s,metal.id,digest(metal)),null);
 const p=prepare(s,metal,underlay);
 assert.match(p.held.find(h=>h.requirement==='covering').reason,/confirm the drawing scale/i);
 assert.deepEqual(p.estimate.lines.map(l=>l.requirement),['underlay']);
});
