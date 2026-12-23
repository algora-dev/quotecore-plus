import {test} from 'node:test';
import assert from 'node:assert/strict';
import {isFullWidthStock,physicalProfileWidth} from '../../app/lib/takeoff/offcuts/core/fullWidthStock';
import {offcutsFrom,offcutsFromMaterial} from '../../app/lib/takeoff/offcuts/core/material';
import {rectangle,area,subtract,intersect,unionAll} from '../../app/lib/takeoff/offcuts/core/regions';
import {findFit} from '../../app/lib/takeoff/offcuts/core/fit';
import {validateSolution,optimise} from '../../app/lib/takeoff/offcuts/core/solver';
import {rootSheetLedger} from '../../app/lib/takeoff/offcuts/core/purchaseLedger';
import {validateDraft} from '../../app/lib/takeoff/offcuts/core/editing';
import {chainDraft,materialSettings,materialState,componentId,componentRevision} from './r71-material-review-support';
import {MATERIAL_ADAPTER_VERSION,parseAgentMaterialSettings} from '../../app/lib/intelligence/roofing/agent-material-settings';
import {prepareAgentMaterialPlan,currentMaterialPurchase,materialPlanMatchesInput} from '../../app/lib/intelligence/roofing/agent-material-plan';
import type {Demand,Region,Offcut} from '../../app/lib/takeoff/offcuts/core/types';
const profile=materialSettings().profile;
const demand=(required:Region,changes:Partial<Demand>={}):Demand=>({id:'source',faceId:'face-a',laneIndex:0,lap:1,widthMm:750,origin:{x:0,y:0},frame:{origin:{x:0,y:0},u:{x:1,y:0},v:{x:0,y:1},mmPerSceneUnit:1,pitchCos:1},required,cover:required,blank:rectangle(0,0,750,4000),...changes});
const piece=(region:Region,lap:1|-1=1):Offcut=>({id:'cut',sourceDemandId:'source',sourceFaceId:'face-a',region,widthMm:750,lap});

test('physical profile width rejects strips, holes and return bridges while preserving diagonal and V ends',()=>{
 for(const region of [rectangle(0,0,750,2000),[{x0:0,x1:750,top0:0,top1:0,bottom0:0,bottom1:1500}],
  [{x0:0,x1:375,top0:0,top1:300,bottom0:1500,bottom1:1500},{x0:375,x1:750,top0:300,top1:0,bottom0:1500,bottom1:1500}]])assert.equal(isFullWidthStock(region,750),true);
 const invalid=[rectangle(0,0,100,4000),rectangle(650,0,750,4000),
  [...rectangle(0,0,500,4000),...rectangle(500,3000,750,4000)],
  [...rectangle(0,0,750,100),...rectangle(0,200,750,300)],
  [{x0:0,x1:750,top0:0,top1:0,bottom0:NaN,bottom1:100}]];
 for(const region of invalid)assert.equal(isFullWidthStock(region,750),false,JSON.stringify(region));
 assert.equal(physicalProfileWidth({...profile,leftLapMm:20,rightLapMm:30}),800);
 assert.equal(isFullWidthStock(rectangle(0,0,750,1000),800),false,'Physical overlaps are real product metal, not scaled/effective-width substitutes.');
});

test('a lengthwise trim never enters inventory, even with forged nominal width or legacy missing edge metadata',()=>{
 const side=demand(rectangle(0,0,150,4000));
 assert.deepEqual(offcutsFrom(side,profile),[]);
 const target=demand(rectangle(650,0,750,1000),{id:'receiver'});
 assert.equal(findFit(piece(rectangle(650,0,750,2000)),target,profile),null);
 assert.ok(findFit(piece(rectangle(0,0,750,2000)),target,profile),'A real full-width blank can supply a narrow terminal roof position.');
});

test('terminal V cut retains real full-width diagonal ends and discards the longitudinal connecting return',()=>{
 const required:Region=[{x0:250,x1:750,top0:1000,top1:500,bottom0:1000,bottom1:1500}];
 const d=demand(required,{reusableCut:true,cutEdges:[{id:'upper',a:{x:250,y:1000},b:{x:750,y:500},kind:'hip'},{id:'lower',a:{x:250,y:1000},b:{x:750,y:1500},kind:'valley'}]});
 const original=subtract(d.blank,required),cuts=offcutsFrom(d,profile);
 assert.equal(cuts.length,2);assert.ok(cuts.every(o=>isFullWidthStock(o.region,750)));
 assert.ok(cuts.every(o=>area(subtract(o.region,original))<1e-6));
 assert.ok(area(intersect(cuts[0].region,cuts[1].region))<1e-6);
 assert.ok(area(unionAll(cuts.map(o=>o.region)))<=area(original)+1e-6,'Full-width end pieces cannot create additional inventory.');
 assert.ok(cuts.every(o=>isFullWidthStock(o.region,750)),'A connecting return cannot remain attached as a reusable lengthwise strip.');
 assert.ok(cuts.every(o=>o.cutKind==='hip'||o.cutKind==='valley'));
 const triangle=demand([{x0:0,x1:750,top0:0,top1:0,bottom0:500,bottom1:1250}],{id:'destination',lap:-1});
 assert.ok(cuts.some(o=>findFit(o,triangle,profile)),'Legitimate end-for-end diagonal reuse is retained.');
});

test('shape, lap, orientation and recut eligibility apply together without shrinking the physical requirement',()=>{
 const full=piece([{x0:0,x1:750,top0:0,top1:0,bottom0:500,bottom1:1500}]);
 const target=demand([{x0:0,x1:750,top0:0,top1:0,bottom0:400,bottom1:1400}],{id:'target'});
 assert.ok(findFit(full,target,profile));
 assert.equal(findFit({...full,widthMm:700},target,profile),null);
 assert.equal(findFit(full,{...target,lap:-1},{...profile,allowEndForEnd:false}),null);
 assert.equal(findFit(full,{...target,required:rectangle(0,0,750,1600)},profile),null);
 const cut=offcutsFromMaterial(demand(rectangle(0,0,100,1000),{id:'recut',reusableCut:true,cutEdges:[]}),profile,full.region,full);
 assert.ok(cut.every(o=>isFullWidthStock(o.region,750)),'An inherited full-width piece cannot mint a width-reduced child.');
});

test('independent validator and purchase ledger reject historical/forged strips and partial-width purchases',()=>{
 const draft=chainDraft(),bad=structuredClone(draft.solution!);
 bad.offcuts[0].region=rectangle(0,1000,120,6000);
 assert.ok(validateSolution(bad).some(i=>i.code==='LONGITUDINAL_STRIP'));
 assert.ok(rootSheetLedger(bad).issues.some(i=>i.code==='LEDGER_LONGITUDINAL_STRIP'));
 const narrow=structuredClone(draft.solution!);narrow.demands[0].blank=rectangle(0,0,120,6000);
 assert.ok(rootSheetLedger(narrow).issues.some(i=>i.code==='LEDGER_FULL_WIDTH_STOCK'));
});

test('v1/v2/v3 historical receipts cannot authorize quantities after the full-width policy revision; originals remain untouched',()=>{
 const state=materialState(),settings={...materialSettings(),straightRuns:{version:2 as const,mode:'longest' as const}};
 const plan=prepareAgentMaterialPlan(state,settings);assert.equal(plan.status,'prepared',plan.reason);assert.equal(plan.adapterVersion,MATERIAL_ADAPTER_VERSION);
 const saved={...state,agentMaterialSettings:settings,agentMaterialPlan:plan};
 for(const version of ['qc.agent-material.v1','qc.agent-material.v2','qc.agent-material.v3','qc.agent-material.v4','qc.agent-material.v5'] as const){
  const legacy={...saved,agentMaterialPlan:{...plan,adapterVersion:version}},before=JSON.stringify(legacy);
  assert.equal(currentMaterialPurchase(legacy,componentId,componentRevision),null);
  assert.equal(materialPlanMatchesInput(legacy,settings,legacy.agentMaterialPlan),false);
  const refreshed=prepareAgentMaterialPlan(legacy,settings);assert.equal(refreshed.adapterVersion,MATERIAL_ADAPTER_VERSION);assert.equal(JSON.stringify(legacy),before);
 }
 const reopened=JSON.parse(JSON.stringify(saved));assert.ok(currentMaterialPurchase(reopened,componentId,componentRevision));
 for(const group of plan.groups){assert.equal(group.nativeEngineVersion,'2.32');assert.equal(group.review!.stockPolicy,'full-width-end-cuts-no-returns-v2');assert.ok(group.review!.positions.every(p=>p.suppliedWidthMm===750&&p.suppliedBands?.length));}
});

test('new longest/exact settings are strict; legacy preference hashes can be read and new execution uses longest',()=>{
 const base=materialSettings();
 for(const mode of ['longest','exact'] as const)assert.deepEqual(parseAgentMaterialSettings({...base,straightRuns:{version:2,mode}}).straightRuns,{version:2,mode});
 for(const bad of [{version:2,mode:'median'},{version:2,mode:'longest',maxSpreadMm:50},{version:2,mode:'exact',quantity:1},{version:1,mode:'longest',maxSpreadMm:50}])assert.throws(()=>parseAgentMaterialSettings({...base,straightRuns:bad}));
 const old={...base,straightRuns:{version:1 as const,maxSpreadMm:10}};assert.deepEqual(parseAgentMaterialSettings(old),old);
 const plan=prepareAgentMaterialPlan(materialState(),old);assert.equal(plan.status,'prepared',plan.reason);assert.ok(plan.groups.every(g=>g.review?.lengthPolicy.version===2&&g.review.lengthPolicy.mode==='straight-run-longest'));
});
