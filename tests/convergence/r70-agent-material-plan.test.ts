import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initialState,type State} from '../../app/lib/intelligence/owner-pilot/core';
import {analyse,type GeometryDocument,type Vec} from '../../app/lib/intelligence/structured-geometry/core';
import {buildRoofReview,type RoofReviewGroup} from '../../app/lib/intelligence/structured-geometry/roof-review-view';
import {prepareAgentMaterialPlan,prepareAgentMaterialPreviewWithSvgs,currentMaterialPurchase,materialRoofGroups,materialPlanMatchesInput,parseAgentMaterialSettings,type AgentMaterialSettings} from '../../app/lib/intelligence/roofing/agent-material-plan';
import {nextCalibration} from '../../app/lib/intelligence/owner-pilot/agent-calibration';

const hash='e'.repeat(64),component='11111111-1111-4111-8111-111111111111',revision='d'.repeat(64);
const near=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-7,`${a} != ${b}`);
function settings(sourceHash=hash):AgentMaterialSettings{return {version:1,sourceHash,componentId:component,componentRevision:revision,profile:{id:'Synthetic test profile only - 750 mm',coverMm:750,leftLapMm:0,rightLapMm:0,cutGapMm:0,endAllowanceMm:0,maxLengthMm:18000,lengthIncrementMm:1,allowEndForEnd:true,rulesConfirmed:true},stockMode:'bank-first',confirmed:true};}
function state():State{
 const outer:Vec[]=[[0,0,0],[4,0,0],[4,4,0],[0,4,0]],peak:Vec=[2,2,1];
 const document:GeometryDocument={schemaVersion:1,format:'dxf',sourceHash:hash,engine:'Synthetic native hip',units:'m',origin:[0,0,0],faces:outer.map((a,i)=>({id:`f${i+1}`,outer:[a,outer[(i+1)%4],peak],holes:[],sourceRefs:[`DXF:source-${i+1}:Roof`]})),inventory:{},layers:{Roof:4},issues:[]};
 return {...initialState('Synthetic native material integration','Roof covering'),structured:{source:{name:'synthetic.dxf',bytes:1,hash,format:'dxf'},document,selectedLayer:'Roof'},estimatingAgent:{version:1,sourceHash:hash,mode:'native',extraction:'cad',stage:'review',page:null,tried:[],group:null,receipts:[],message:'Synthetic',revision:1}};
}

test('native material plan reconciles source surface, unique purchase roots and physical lengths; cache survives JSON reopen',()=>{
 const s=state(),rule=settings(),plan=prepareAgentMaterialPlan(s,rule);assert.equal(plan.status,'prepared',plan.reason);
 const purchase=plan.purchase!;near(purchase.netRoofAreaM2,analyse(s.structured!.document!).totals!.netSurface);near(purchase.purchasedLinealM,purchase.purchaseRows.reduce((n,r)=>n+r.lengthM,0));near(purchase.suppliedCoverAreaM2,purchase.purchasedLinealM*.75);
 assert.equal(purchase.newSheets,purchase.purchaseRows.length);assert.equal(new Set(purchase.purchaseRows.map(r=>r.groupId+':'+r.rootDemandId)).size,purchase.newSheets);assert.equal(plan.groups.flatMap(g=>g.faceIds).length,4);assert.ok(plan.groups.every(g=>g.nativeEngineVersion==='2.32'));
 assert.equal(plan.commercialAuthorized,false);assert.equal(plan.orderReady,false);
 const saved:State={...s,agentMaterialSettings:rule,agentMaterialPlan:plan};assert.equal(prepareAgentMaterialPlan(saved,rule),plan);assert.deepEqual(currentMaterialPurchase(saved,component,revision),purchase);
 const reopened=JSON.parse(JSON.stringify(saved)) as State;assert.deepEqual(prepareAgentMaterialPlan(reopened,rule),plan);assert.deepEqual(currentMaterialPurchase(reopened,component,revision),purchase);
});

test('scale changes invalidate stock plans and rerun the native engine with fixed product width, rather than scaling purchased quantities',()=>{
 const s=state(),rule=settings(),plan=prepareAgentMaterialPlan(s,rule),saved={...s,agentMaterialSettings:rule,agentMaterialPlan:plan};
 const changed=structuredClone(saved);changed.structured!.document!.faces=changed.structured!.document!.faces.map(f=>({...f,outer:f.outer.map(v=>v.map(n=>n*2) as Vec)}));
 assert.equal(currentMaterialPurchase(changed,component,revision),null);const next=prepareAgentMaterialPlan(changed,rule);assert.equal(next.status,'prepared',next.reason);assert.notEqual(next.inputFingerprint,plan.inputFingerprint);near(next.purchase!.netRoofAreaM2,plan.purchase!.netRoofAreaM2*4);assert.equal(next.purchase!.effectiveCoverMm,750);assert.ok(next.purchase!.newSheets>plan.purchase!.newSheets);assert.ok(next.purchase!.purchasedLinealM>plan.purchase!.purchasedLinealM*2);
});

test('source, component revision, profile changes and tampered purchase rows invalidate material receipts',()=>{
 const s=state(),rule=settings(),plan=prepareAgentMaterialPlan(s,rule),saved:State={...s,agentMaterialSettings:rule,agentMaterialPlan:plan};
 const changedProfile={...saved,agentMaterialSettings:{...rule,profile:{...rule.profile,coverMm:760}}};assert.equal(currentMaterialPurchase(changedProfile,component,revision),null);
 assert.equal(currentMaterialPurchase(saved,component,'f'.repeat(64)),null);assert.equal(currentMaterialPurchase(saved,'22222222-2222-4222-8222-222222222222',revision),null);
 const changedSource=structuredClone(saved);changedSource.structured!.source.hash='f'.repeat(64);assert.equal(currentMaterialPurchase(changedSource,component,revision),null);
 const changed=structuredClone(saved);changed.agentMaterialPlan!.purchase!.purchaseRows[0].lengthM+=.001;assert.equal(currentMaterialPurchase(changed,component,revision),null);assert.notEqual(prepareAgentMaterialPlan(changed,rule),changed.agentMaterialPlan);
 for(const flag of ['commercialAuthorized','orderReady']){const bad=JSON.parse(JSON.stringify(saved));bad.agentMaterialPlan[flag]=true;assert.equal(currentMaterialPurchase(bad,component,revision),null);assert.equal(materialPlanMatchesInput(bad,rule,bad.agentMaterialPlan),false);}
 assert.throws(()=>parseAgentMaterialSettings({...rule,profile:{...rule.profile,coverMm:0}}));assert.throws(()=>parseAgentMaterialSettings({...rule,confirmed:false}));
});

test('geometry holes, nonplanar or missing source geometry remain held instead of yielding partial stock quantities',()=>{
 const s=state(),original=s.structured!.document!;const cases:State[]=[];
 const hole=structuredClone(s);hole.structured!.document!.faces[0].holes=[[[1,.5,.25],[1.1,.5,.25],[1.1,.6,.3],[1,.6,.3]]];cases.push(hole);
 const flat=structuredClone(s);flat.structured!.document!.faces[0].outer=flat.structured!.document!.faces[0].outer.map(v=>[v[0],v[1],0]);cases.push(flat);
 const missing=structuredClone(s);delete missing.structured!.document;cases.push(missing);
 for(const c of cases){const r=prepareAgentMaterialPlan(c,settings());assert.equal(r.status,'held');assert.equal(r.purchase,undefined);assert.equal(materialPlanMatchesInput(c,settings(),r),true,'Current held input must not force repeated automatic preparation.');assert.equal(materialPlanMatchesInput(s,settings(),r),false,'Available geometry must invalidate the old unavailable sentinel.');}
 assert.equal(original.faces.length,4);
});

test('evidenced aggregate and equivalent component previews produce one complete material group; disagreement stays held',()=>{
 const view=buildRoofReview(state())!,aggregate={...view.groups[0],id:'all',datum:'evidenced' as const};
 const parts:RoofReviewGroup[]=[0,2].map((start,i)=>({...aggregate,id:`part-${i}`,faceIds:aggregate.document!.faces.slice(start,start+2).map(f=>f.id),document:{...aggregate.document!,faces:aggregate.document!.faces.slice(start,start+2)}}));
 const combined={...view,groups:[aggregate,...parts]};assert.deepEqual(materialRoofGroups(combined),[aggregate]);
 const changed=JSON.parse(JSON.stringify(combined));changed.groups[1].document!.faces[0].outer[0][2]+=.01;assert.throws(()=>materialRoofGroups(changed),/faces differ/);
 const unknown={...combined,groups:[{...aggregate,datum:'relative' as const},...parts]};assert.throws(()=>materialRoofGroups(unknown),/evidenced scope/);
 assert.throws(()=>materialRoofGroups({...view,groups:[aggregate,{...aggregate,id:'duplicate'}]}),/More than one complete/);
 const wrong=structuredClone(combined);wrong.groups[1].document!.sourceHash='f'.repeat(64);assert.throws(()=>materialRoofGroups(wrong),/current source/);
 assert.throws(()=>materialRoofGroups({...view,groups:parts.slice(0,1)}),/exactly once/);
});

const fixture=process.env.QC_R70_CANDIDATE_STATE;
test('private automatic roof candidate reaches native offcuts using explicitly hypothetical profile; recalibration revokes receipt',{skip:!fixture},()=>{
 const s=JSON.parse(readFileSync(fixture!,'utf8')) as State,rule=settings(s.source!.hash),plan=prepareAgentMaterialPlan(s,rule);assert.equal(plan.status,'prepared',plan.reason);assert.equal(plan.groups.flatMap(g=>g.faceIds).length,10);assert.ok(plan.purchase!.purchaseRows.length);assert.ok(plan.purchase!.warnings.some(w=>w.includes('catchments')));assert.equal(plan.commercialAuthorized,false);
 const saved={...s,agentMaterialSettings:rule,agentMaterialPlan:plan};assert.deepEqual(currentMaterialPurchase(JSON.parse(JSON.stringify(saved)),component,revision),plan.provisional?null:plan.purchase);
 const p=s.pdfEvidence!,changed:State={...saved,pdfEvidence:{...p,agentCalibration:nextCalibration(p.document,{...p.agentCalibration!,denominator:200,method:'provisional',refs:[]},p.agentCalibration)}};
 assert.equal(currentMaterialPurchase(changed,component,revision),null);
 const doubled=prepareAgentMaterialPlan(changed,rule);assert.equal(doubled.status,'prepared',doubled.reason);assert.equal(doubled.provisional,true);near(doubled.purchase!.netRoofAreaM2,plan.purchase!.netRoofAreaM2*4);assert.equal(doubled.purchase!.effectiveCoverMm,750);assert.ok(doubled.purchase!.newSheets>plan.purchase!.newSheets);assert.notEqual(doubled.purchase!.receiptFingerprint,plan.purchase!.receiptFingerprint);
 assert.equal(currentMaterialPurchase({...changed,agentMaterialPlan:doubled},component,revision),null);
});

test('one sheet calculation supplies the native map and cut receipt, and cached maps never re-solve',()=>{
 const s=state(),rule=settings();
 const preview=prepareAgentMaterialPreviewWithSvgs(s,rule);
 assert.equal(preview.plan.status,'prepared',preview.plan.reason);
 assert.deepEqual(Object.keys(preview.nativeSvgs),preview.plan.groups.map(g=>g.id));
 assert.ok(preview.plan.groups.every(g=>g.review&&preview.nativeSvgs[g.id]?.includes('<svg')));
 for(const svg of Object.values(preview.nativeSvgs)){
  assert.match(svg,/<clipPath id="installed-face-0">/);
  assert.match(svg,/data-installed-face="[^"]+" data-material-role="(?:new-cut|filler)" clip-path="url\(#installed-face-/);
  assert.doesNotMatch(svg,/ - source offcut|data-cover-mark=|data-action="flip-lap"/);
 }
 const retained=prepareAgentMaterialPreviewWithSvgs({...s,agentMaterialSettings:rule,agentMaterialPlan:preview.plan},rule);
 assert.equal(retained.plan,preview.plan);
 assert.deepEqual(retained.nativeSvgs,{},'A retained receipt uses its own captured layout.');
 assert.deepEqual(retained.plan.purchase,preview.plan.purchase);
});
