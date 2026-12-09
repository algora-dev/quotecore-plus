import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildMaterialReview} from '../../app/lib/intelligence/roofing/material-review';
import {materialLayoutLabels,materialPurchaseSchedule,materialReviewSelection,type MaterialReviewGroup} from '../../app/lib/intelligence/roofing/material-review-types';
import {rootSheetLedger} from '../../app/lib/takeoff/offcuts/core/purchaseLedger';
import {quantitySummary} from '../../app/lib/takeoff/offcuts/core/quantities';
import {parseAgentMaterialSettings} from '../../app/lib/intelligence/roofing/agent-material-settings';
import {currentMaterialPurchase,materialInputFingerprint,materialPlanMatchesInput,prepareAgentMaterialPlan} from '../../app/lib/intelligence/roofing/agent-material-plan';
import {chainDraft,materialSettings,materialState,componentId,componentRevision} from './r71-material-review-support';
import {DEFAULT_SETTINGS,type Draft,type RoofFace} from '../../app/lib/takeoff/offcuts/core/types';
import {optimise} from '../../app/lib/takeoff/offcuts/core/solver';

const near=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-7,`${a} differs from ${b}`);
test('compact native review retains immediate donor, original parent and physical recut orientation without duplicate purchases',()=>{
 const draft=chainDraft(),ledger=rootSheetLedger(draft.solution!);assert.equal(ledger.valid,true,JSON.stringify(ledger.issues));
 const q=quantitySummary(draft.solution!),review=buildMaterialReview(draft,q,ledger),selection=materialReviewSelection(review,'final-receiver')!;
 assert.equal(review.positions.length,3);assert.equal(review.roots.length,1);assert.equal(review.totals.newSheets,1);assert.equal(review.totals.reusedPositions,2);
 assert.equal(selection.donor!.id,'recut-donor');assert.equal(selection.root.id,'parent');assert.deepEqual(selection.chain.map(p=>p.id),['parent','recut-donor','final-receiver']);
 assert.equal(selection.receiver.rotation,0);assert.equal(selection.receiver.toRoot.sign,-1);assert.equal(selection.receiver.originalLeftEdgeAt,'right');assert.equal(selection.receiver.generation,2);
 assert.equal(selection.donor!.rotation,180);near(review.totals.purchasedLinealM,6);near(review.totals.suppliedCoverAreaM2,4.5);near(review.totals.netRoofAreaM2,2.25);near(review.totals.balanceErrorM2,0);
 assert.deepEqual(JSON.parse(JSON.stringify(review)),review);assert.equal(review.sections.flatMap(s=>s.purchasedRootIds).length,1);
 const broken=structuredClone(review);broken.positions[2].donorId='missing';assert.equal(materialReviewSelection(broken,'final-receiver'),null);
 const cycle=structuredClone(review);cycle.positions[1].donorId='final-receiver';assert.equal(materialReviewSelection(cycle,'final-receiver'),null);
});

test('purchase schedule groups exact actual stock only, keeps supplier profiles separate and allocates every parent once',()=>{
 const review=buildMaterialReview(chainDraft()),groups:MaterialReviewGroup[]=[{id:'g1',label:'Main roof',review},{id:'g2',label:'Lower roof',review:structuredClone(review)}];
 let schedule=materialPurchaseSchedule(groups,componentId,componentRevision);assert.equal(schedule.length,1);assert.equal(schedule[0].count,2);near(schedule[0].linealM,12);assert.equal(schedule[0].sections.reduce((n,s)=>n+s.count,0),2);assert.equal(schedule[0].roots.length,2);
 groups[1].review.roots[0].lengthMm=6000+1e-12;schedule=materialPurchaseSchedule(groups,componentId,componentRevision);assert.equal(schedule.length,1,'Native ledger numerical equality suppresses floating subtraction noise only.');assert.equal(schedule[0].lengthMm,6000);assert.equal(groups[1].review.roots[0].lengthMm,6000+1e-12,'The exact original receipt is not changed.');
 groups[1].review.roots[0].lengthMm=6000;
 groups[1].review.roots[0].lengthMm+=.01;schedule=materialPurchaseSchedule(groups,componentId,componentRevision);assert.equal(schedule.length,2,'Different actual lengths must not disappear through display rounding.');
 groups[1].review.roots[0].lengthMm=6000;groups[1].review.profileId='another profile';assert.equal(materialPurchaseSchedule(groups,componentId,componentRevision).length,2);
 assert.throws(()=>materialPurchaseSchedule([groups[0],groups[0]],componentId,componentRevision),/duplicated/);
});

test('projection rejects physical parent corruption rather than presenting a plausible offcut flow',()=>{
 const broken=chainDraft();broken.solution!.placements[2].offcutId='first-cut';assert.throws(()=>buildMaterialReview(broken),/physical sheet receipt/);
 const absent=chainDraft();absent.solution!.demands.pop();assert.throws(()=>buildMaterialReview(absent),/physical sheet receipt|Every native/);
 const stale=chainDraft();stale.roof.sourceRevision='changed';assert.throws(()=>buildMaterialReview(stale),/source or stock settings are stale/);
 const product=chainDraft();product.profile={...product.profile,coverMm:760};assert.throws(()=>buildMaterialReview(product),/source or stock settings are stale/);
});

test('native purchase categories and section roots remain authoritative even when an installed piece looks straight',()=>{
 const draft=chainDraft(),q=quantitySummary(draft.solution!),ledger=rootSheetLedger(draft.solution!);
 q.purchaseRows[0].role='filler';q.sections.find(s=>s.purchasedDemandIds.includes('parent'))!.role='new-filler';
 const review=buildMaterialReview(draft,q,ledger);assert.equal(review.roots[0].kind,'filler');assert.equal(review.totals.fillerRoots,1);assert.equal(review.totals.straightRoots,0);
 // The optional precomputed summary is produced by the caller's native engine;
 // altered purchase dimensions cannot be accepted even with the same source.
 q.purchaseRows[0].lengthM=5;assert.throws(()=>buildMaterialReview(draft,q,ledger),/differs from the native stock ledger/);
});

test('straight-run opt-in is strict, legacy absent settings stay absent and any policy change invalidates the cached receipt',()=>{
 const state=materialState(),settings=materialSettings(),parsed=parseAgentMaterialSettings(settings);assert.equal('straightRuns' in parsed,false);
 const enabled=parseAgentMaterialSettings({...settings,straightRuns:{version:1,maxSpreadMm:50}});assert.deepEqual(enabled.straightRuns,{version:1,maxSpreadMm:50});assert.notEqual(materialInputFingerprint(state,settings),materialInputFingerprint(state,enabled));
 for(const policy of [null,{version:2,maxSpreadMm:50},{version:1,maxSpreadMm:101},{version:1,maxSpreadMm:-1},{version:1,maxSpreadMm:NaN},{version:1,maxSpreadMm:50,shorten:true}])assert.throws(()=>parseAgentMaterialSettings({...settings,straightRuns:policy}));
 const plan=prepareAgentMaterialPlan(state,settings);assert.equal(plan.status,'prepared',plan.reason);assert.ok(plan.groups.every(g=>g.review&&!g.svg));
 const saved={...state,agentMaterialSettings:settings,agentMaterialPlan:plan};assert.ok(currentMaterialPurchase(saved,componentId,componentRevision));assert.equal(materialPlanMatchesInput(saved,enabled,plan),false);assert.equal(currentMaterialPurchase({...saved,agentMaterialSettings:enabled},componentId,componentRevision),null);
 const changed=structuredClone(saved);changed.agentMaterialPlan.groups[0].review!.positions[0].rootId='another root';assert.equal(currentMaterialPurchase(changed,componentId,componentRevision),null,'Display provenance is signed into the receipt too.');
 const legacy={...saved,agentMaterialPlan:{...plan,adapterVersion:'qc.agent-material.v1' as const}};assert.equal(currentMaterialPurchase(legacy,componentId,componentRevision),null);assert.equal(materialPlanMatchesInput(legacy,settings,legacy.agentMaterialPlan),false);const refreshed=prepareAgentMaterialPlan(legacy,settings);assert.equal(refreshed.adapterVersion,'qc.agent-material.v4');assert.notEqual(refreshed,legacy.agentMaterialPlan);
});

test('native standardized run review shows original range, actual order length and added purchase without altering source measurements',()=>{
 const polygon=[{x:0,y:0},{x:7500,y:0},{x:7500,y:4038},{x:0,y:4000}];
 const face:RoofFace={id:'straight-face',name:'Straight roof',polygon,boundary:[],flow:{x:0,y:1},pitchDeg:0,lap:1,lapLocked:true,laneOffsetMm:0,laneOffsetLocked:true,confirmed:true,provenance:'manual'};
 const draft:Draft={schemaVersion:1,roof:{schemaVersion:1,quoteId:'synthetic',pageId:'roof',areaScopeId:null,imageRevision:'synthetic',sceneWidth:7500,sceneHeight:4100,mmPerSceneUnit:1,calibrationConfirmed:true,outlines:[{id:face.id,name:face.name,polygon}],edges:[],sourceRevision:'synthetic-straight-proof'},faces:[face],profile:materialSettings().profile,settings:{...DEFAULT_SETTINGS,stockMode:'per-lane',straightRuns:{version:1,maxSpreadMm:50},maxTrials:1,maxMilliseconds:500,optimiseLapDirections:false,globalBankSearch:false,provisionalReuse:false},solution:null};
 draft.solution=optimise(draft);const review=buildMaterialReview(draft),run=review.straightRuns[0],schedule=materialPurchaseSchedule([{id:'main',label:'Main',review}],componentId,componentRevision);
 assert.equal(review.straightRuns.length,1);assert.equal(run.positionIds.length,10);near(run.orderLengthMm,4038);near(run.minOriginalLengthMm,4004);near(run.maxOriginalLengthMm,4038);near(run.addedPurchasedLengthMm,167);near(review.totals.addedPurchasedLengthMm,167);assert.equal(schedule.length,1);assert.equal(schedule[0].count,10);near(schedule[0].linealM,40.38);
 assert.equal(new Set(review.positions.map(p=>p.originalBlankLengthMm)).size,10);assert.equal(new Set(review.positions.map(p=>p.requiredLengthMm)).size,10);assert.deepEqual(review.faces[0].polygon,polygon.map(p=>[p.x,p.y]));
 assert.ok(review.roots.every(r=>r.lengthBasis==='straight-run-longest'));assert.ok(materialLayoutLabels(review).length<review.positions.length,'Repeated actual stock lengths should have a compact section label, retaining every selectable source position.');
});
