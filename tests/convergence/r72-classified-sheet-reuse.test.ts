import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import type {State} from '../../app/lib/intelligence/owner-pilot/core';
import {currentSourceHash} from '../../app/lib/intelligence/owner-pilot/job-sources';
import {prepareAgentMaterialPlan,currentMaterialPurchase,type AgentMaterialSettings} from '../../app/lib/intelligence/roofing/agent-material-plan';
import {allowSheetEndForEnd,sheetProductBinding} from '../../app/lib/intelligence/roofing/sheet-eligibility';
import {prepareProposalCosts,type CostLibrary} from '../../app/lib/intelligence/roofing/native-cost-review';
import {scopeText} from '../../app/lib/intelligence/roofing/intake-scope';
import {digest} from '../../app/lib/intelligence/policy/approval';
import {storageNumber} from '../../app/lib/smart-assistant/v2/storage-number';
import {optimise,validateSolution} from '../../app/lib/takeoff/offcuts/core/solver';
import {validateDraft} from '../../app/lib/takeoff/offcuts/core/editing';
import {protectedStockRoots,rootSheetLedger} from '../../app/lib/takeoff/offcuts/core/purchaseLedger';
import {refineUnconsumedStock} from '../../app/lib/takeoff/offcuts/core/stockLength';
import {proposeUnconsumedStockEnd,UNCONSUMED_STOCK_MODEL} from '../../app/lib/takeoff/offcuts/core/stockEnds';
import {bounds,rectangle} from '../../app/lib/takeoff/offcuts/core/regions';
import type {Demand,Draft} from '../../app/lib/takeoff/offcuts/core/types';

const company='11111111-1111-4111-8111-111111111111',user='22222222-2222-4222-8222-222222222222';
const collection='33333333-3333-4333-8333-333333333333',component='44444444-4444-4444-8444-444444444444';
const row={id:component,company_id:company,collection_id:collection,name:'Corrugate .40g',component_type:'main',
 is_active:true,is_system:false,pricing_setup_practice:false,default_material_rate:9,default_labour_rate:6,
 default_waste_percent:0,default_waste_fixed:0,default_waste_type:'none',pricing_strategy:'per_unit',
 default_pitch_type:'rafter',measurement_type:'area',sold_by:'area',cover_width_mm:760};
const profile={id:'Corrugated test profile',coverMm:760,leftLapMm:0,rightLapMm:0,endAllowanceMm:0,cutGapMm:5,
 maxLengthMm:25000,lengthIncrementMm:1,allowEndForEnd:true,rulesConfirmed:true};
const numberNear=(actual:number,expected:number)=>assert.ok(Math.abs(actual-expected)<1e-7,`${actual} != ${expected}`);
const fixture=process.env.QC_RETAINED_OFFCUT_REPLAY;

test('only a supported corrugated profile defaults to end-for-end reuse, with explicit rules taking precedence',()=>{
 const corrugated=sheetProductBinding(row,digest(row));
 const asymmetric=sheetProductBinding({...row,name:'Trapezoidal roofing'},digest(row));
 const unknown=sheetProductBinding({...row,name:'General roofing'},digest(row));
 assert.equal(corrugated.family,'corrugated');
 assert.notEqual(asymmetric.family,'corrugated');
 assert.equal(allowSheetEndForEnd(corrugated),true);
 assert.equal(allowSheetEndForEnd(corrugated,false),false);
 assert.equal(allowSheetEndForEnd({...corrugated,supported:false}),false);
 assert.equal(allowSheetEndForEnd(asymmetric),false);
 assert.equal(allowSheetEndForEnd(asymmetric,true),true);
 assert.equal(allowSheetEndForEnd(unknown),false);
 assert.equal(allowSheetEndForEnd(undefined),false);
});

test('unconsumed angled stock rounds the complete required envelope up and leaves saved straight runs alone',()=>{
 const blank=rectangle(0,-300,760,3700);
 const required=[{x0:0,x1:760,top0:0,top1:155,bottom0:2853,bottom1:2447}];
 const demand={widthMm:760,required,blank} as Demand;
 const trimmed=proposeUnconsumedStockEnd(demand,{...profile,lengthIncrementMm:25,endAllowanceMm:21})!;
 const ordered=bounds(trimmed.blank);
 assert.equal(ordered.maxY-ordered.minY,2875);
 assert.deepEqual(trimmed.required,required);
 assert.deepEqual(trimmed.stockEndProof?.originalBlank,blank);
 assert.equal(trimmed.stockEndProof?.model,UNCONSUMED_STOCK_MODEL);
 assert.equal(proposeUnconsumedStockEnd({...demand,straightRunProof:{} as Demand['straightRunProof']},profile),null);
});

test('retained classified valleys reuse offcuts and lower stock while preserving receiver and pricing evidence',{skip:!fixture},()=>{
 const {state:retained,revision}=JSON.parse(readFileSync(fixture!,'utf8')) as {state:State;revision:number};
 const state={...retained,scope:scopeText(['covering'],'')};
 const settings:AgentMaterialSettings={version:1,sourceHash:currentSourceHash(state)!,componentId:component,componentRevision:digest(row),
  profile,stockMode:'bank-first',straightRuns:{version:2,mode:'longest'},confirmed:true};
 let draft:Draft|undefined;
 const plan=prepareAgentMaterialPlan(state,settings,Date.now,(_id,result)=>{draft=result;});
 assert.equal(plan.status,'prepared',plan.reason);
 assert.ok(draft?.solution);
 const layouts=draft.solution;
 const exact=prepareAgentMaterialPlan(state,{...settings,stockMode:'per-lane'});
 assert.equal(exact.status,'prepared',exact.reason);
 assert.ok(plan.purchase!.purchasedLinealM<exact.purchase!.purchasedLinealM);
 assert.ok(plan.purchase!.newSheets<exact.purchase!.newSheets);
 assert.ok(plan.groups.some(group=>group.reusedPositions>0));
 assert.deepEqual(plan.groups.flatMap(group=>group.faceIds),['scan-face-1','scan-face-2','scan-face-3','scan-face-4','scan-face-5','scan-face-6']);
 assert.ok(plan.unclassifiedCuts?.length);
 const labelledCuts=new Set(draft.roof.edges.filter(edge=>['valley','hip','broken_hip'].includes(edge.kind)).map(edge=>edge.id));
 assert.ok(layouts.demands.flatMap(d=>d.cutEdges??[]).every(edge=>labelledCuts.has(edge.id)));
 const ledger=rootSheetLedger(layouts);
 assert.equal(ledger.valid,true,JSON.stringify(ledger.issues));
 assert.deepEqual(validateDraft(draft).filter(issue=>issue.severity==='error'),[]);
 assert.ok(layouts.demands.some(d=>d.stockEndProof?.model===UNCONSUMED_STOCK_MODEL));
 const reserved=protectedStockRoots(layouts);
 for(const d of layouts.demands.filter(d=>d.stockEndProof?.model===UNCONSUMED_STOCK_MODEL)){
  assert.equal(reserved.has(d.id),false);
  const b=bounds(d.blank);
  const increments=(b.maxY-b.minY)/profile.lengthIncrementMm;
  numberNear(increments,Math.round(increments));
 }
 const incumbent=optimise(draft,{bankVariant:{id:'test-evidenced-donor',primaryBankIds:['bank:scan-face-5'],
  seedFaceId:'scan-face-5',registrationVariant:0,memberAxisContinuation:false}});
 const trimmed=refineUnconsumedStock(draft,incumbent,validateSolution);
 assert.notEqual(trimmed,incumbent);
 assert.deepEqual(trimmed.placements,incumbent.placements);
 assert.deepEqual(trimmed.receiverSafety,incumbent.receiverSafety);
 const used=new Set(trimmed.placements.flatMap(p=>p.offcutId?[p.offcutId]:[]));
 const selectedCuts=(s:typeof trimmed)=>s.offcuts.filter(o=>used.has(o.id)).sort((a,b)=>a.id.localeCompare(b.id));
 assert.deepEqual(selectedCuts(trimmed),selectedCuts(incumbent));
 assert.deepEqual(validateDraft({...draft,solution:trimmed}).filter(i=>i.severity==='error'),[]);
 const forged=structuredClone(trimmed),trimmedId=forged.bankLayout!.stockEndRefinement!.unconsumedDemandIds![0];
 forged.receiverSafety!.families.push({...structuredClone(forged.receiverSafety!.families[0]),
  freshDemandIds:[trimmedId],sourceOffcutIds:[],scenarios:[]} as NonNullable<typeof forged.receiverSafety>['families'][number]);
 assert.ok(rootSheetLedger(forged).issues.some(issue=>issue.code==='STOCK_END_PROOF'&&issue.objectId===trimmedId));

 const library:CostLibrary={currency:'NZD',collection:{id:collection,company_id:company,is_bootstrap:true,currency:'NZD'},rows:[row]};
 const priced={...state,agentMaterialSettings:settings,agentMaterialPlan:plan,
  estimatingAgent:{...state.estimatingAgent!,componentSelections:undefined}};
 const costs=prepareProposalCosts(company,user,{id:'55555555-5555-4555-8555-555555555555',revision,state:priced},library);
 const line=costs.estimate?.lines.find(l=>l.requirement==='covering');
 assert.ok(line?.materialPurchase,JSON.stringify(costs.held));
 numberNear(line.physical.value!,83.40531437058512);
 assert.equal(line.materialCost,storageNumber(storageNumber(plan.purchase!.suppliedCoverAreaM2)*9));
 assert.equal(line.labourCost,storageNumber(line.physical.value!*6));
 assert.equal(currentMaterialPurchase({...priced,agentMaterialPlan:{...plan,unplannedFaces:['F1']}},component,digest(row)),null);
});
