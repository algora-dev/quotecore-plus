import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_SETTINGS,DEFAULT_PROFILE,type SolveRequest,type Demand} from '../../app/lib/takeoff/offcuts/core/types';
import {generateDemands} from '../../app/lib/takeoff/offcuts/core/material';
import {optimise,validateSolution} from '../../app/lib/takeoff/offcuts/core/solver';
import {validateDraft} from '../../app/lib/takeoff/offcuts/core/editing';
import {rootSheetLedger} from '../../app/lib/takeoff/offcuts/core/purchaseLedger';
import {bounds,area,subtract} from '../../app/lib/takeoff/offcuts/core/regions';
const longest={version:2 as const,mode:'longest' as const};
const length=(d:Demand)=>bounds(d.blank).maxY-bounds(d.blank).minY;
function request(skew=180,increment=1,pitch=0):SolveRequest{
 const polygon=[{x:0,y:0},{x:7500,y:0},{x:7500,y:4000+skew},{x:0,y:4000}];
 return {roof:{schemaVersion:1,quoteId:'synthetic',pageId:'roof',areaScopeId:null,imageRevision:'image',sceneWidth:7500,sceneHeight:5000,mmPerSceneUnit:1,calibrationConfirmed:true,outlines:[{id:'roof',name:'roof',polygon}],edges:[],sourceRevision:'r72-straight-source'},faces:[{id:'roof',name:'roof',polygon,boundary:[],flow:{x:0,y:1},lap:1,lapLocked:true,pitchDeg:pitch,laneOffsetMm:0,laneOffsetLocked:true,confirmed:true,provenance:'manual'}],profile:{...DEFAULT_PROFILE,id:'750',coverMm:750,cutGapMm:0,lengthIncrementMm:increment,rulesConfirmed:true},settings:{...DEFAULT_SETTINGS,stockMode:'per-lane',straightRuns:longest,optimiseLapDirections:false,maxTrials:1,maxMilliseconds:500,provisionalReuse:false,globalBankSearch:false}};
}
const demands=(r:SolveRequest)=>generateDemands(r.roof,r.faces,r.profile,r.settings);

test('source-defined straight section exceeds previous 50/100 mm, 1% and .5 degree caps and uses exactly the longest blank',()=>{
 const r=request(),raw=demands({...r,settings:{...r.settings,straightRuns:{version:2,mode:'exact'}}}),next=demands(r);
 assert.equal(raw.length,10);assert.ok(length(raw.at(-1)!)-length(raw[0])>100);assert.equal(new Set(raw.map(length)).size,10);
 assert.deepEqual([...new Set(next.map(length))],[4180]);assert.equal(new Set(next.map(d=>d.straightRunProof!.groupId)).size,1);
 for(let i=0;i<10;i++){assert.deepEqual(next[i].required,raw[i].required);assert.deepEqual(next[i].cover,raw[i].cover);assert.deepEqual(next[i].straightRunProof!.originalBlank,raw[i].blank);assert.ok(area(subtract(next[i].required,next[i].blank))<.001);}
 const s=optimise(r),l=rootSheetLedger(s);assert.notEqual(s.status,'invalid',JSON.stringify(s.issues));assert.ok(l.valid,JSON.stringify(l.issues));assert.equal(l.totals.newSheets,10);assert.ok(Math.abs(l.totals.purchasedLinealM-41.8)<1e-7);assert.deepEqual(validateSolution(s).filter(i=>i.severity==='error'),[]);assert.deepEqual(validateDraft({schemaVersion:1,...r,solution:JSON.parse(JSON.stringify(s))}).filter(i=>i.severity==='error'),[]);
});

test('only configured supplier increment and actual end allowances extend the longest stock; no median underlength',()=>{
 const r=request(38,1),next=demands(r);assert.deepEqual([...new Set(next.map(length))],[4038]);
 r.profile.lengthIncrementMm=25;assert.deepEqual([...new Set(demands(r).map(length))],[4050]);
 r.profile.lengthIncrementMm=1;r.profile.endAllowanceMm=10;assert.deepEqual([...new Set(demands(r).map(length))],[4058]);
 assert.equal(next[0].straightRunProof!.model,'straight-run-longest-v2');
});

test('true steps and separate faces remain separate coherent sections without altering measured coverage',()=>{
 const r=request(0),polygon=[{x:0,y:0},{x:7500,y:0},{x:7500,y:4000},{x:4500,y:4000},{x:4500,y:2000},{x:3000,y:2000},{x:3000,y:4000},{x:0,y:4000}];
 r.faces[0].polygon=polygon;r.roof.outlines[0].polygon=polygon;
 const raw=demands({...r,settings:{...r.settings,straightRuns:{version:2,mode:'exact'}}}),next=demands(r),proofs=next.filter(d=>d.straightRunProof).map(d=>d.straightRunProof!);
 assert.ok(new Set(proofs.map(p=>p.groupId)).size>=2);assert.ok(proofs.every(p=>!p.demandIds.includes(next[0].id)||!p.demandIds.includes(next.at(-1)!.id)));
 next.forEach((d,i)=>{assert.deepEqual(d.required,raw[i].required);assert.deepEqual(d.cover,raw[i].cover);});
});

test('changed calibration keeps actual product width and regenerates proof; malformed and old policy proofs fail current receipts',()=>{
 const r=request(),s=optimise(r),before=s.demands[0].straightRunProof!.sourceFingerprint;
 const scaled={...r,roof:{...r.roof,mmPerSceneUnit:2,sourceRevision:'scale-change'}};const d=demands(scaled);
 assert.ok(d.every(v=>v.widthMm===750));assert.notEqual(d[0].straightRunProof!.sourceFingerprint,before);
 for(const mutate of [(x:typeof s)=>{x.demands[0].straightRunProof!.model='straight-run-longest-v1';},(x:typeof s)=>{x.demands[0].straightRunProof!.originalLengthMm-=1;},(x:typeof s)=>{delete x.demands[0].straightRunProof;},(x:typeof s)=>{x.demands[0].blank[0].bottom0-=1;}]){const bad=structuredClone(s);mutate(bad);assert.ok(rootSheetLedger(bad).issues.some(i=>i.code==='STRAIGHT_RUN_PROOF'));}
 assert.ok(validateDraft({schemaVersion:1,...scaled,solution:s}).some(i=>i.severity==='error'));
});

test('native default is longest, while imported historical absence and v1 rules keep their stored meaning',async()=>{
 const {parseDraft}=await import('../../app/lib/takeoff/offcuts/core/codec');
 assert.deepEqual(DEFAULT_SETTINGS.straightRuns,longest);
 const r=request(),legacy={...r,settings:{...r.settings,straightRuns:undefined}};
 const parsed=parseDraft(JSON.stringify({schemaVersion:1,...legacy,solution:null}));assert.equal(parsed.settings.straightRuns,undefined);
 const capped=parseDraft(JSON.stringify({schemaVersion:1,...r,settings:{...r.settings,straightRuns:{version:1,maxSpreadMm:50}},solution:null}));assert.deepEqual(capped.settings.straightRuns,{version:1,maxSpreadMm:50});
 const current=parseDraft(JSON.stringify({schemaVersion:1,...r,solution:null}));assert.deepEqual(current.settings.straightRuns,longest);
});

test('v232 worker receipts reject prior engines and modified payloads; current physical result persists as a native review',async()=>{
 const {WORKER_PROTOCOL,checkedPlanMatches,requestFingerprint,solutionFingerprint}=await import('../../app/lib/takeoff/offcuts/reliability/protocol');
 const {createReviewDocument,restoreReviewDocument,reviewScope}=await import('../../app/lib/takeoff/offcuts/persistence/reviews');
 const {roofRevision}=await import('../../app/lib/takeoff/offcuts/adapters/quotecore');
 const {confirmReviewedFace}=await import('../../app/lib/takeoff/offcuts/core/directions');
 const r=request();r.roof.sourceRevision=roofRevision(r.roof);r.faces=r.faces.map(confirmReviewedFace);
 const solution=optimise(r),checks=validateDraft({schemaVersion:1,...r,solution}),receipt={solution,checks,requestFingerprint:requestFingerprint(r),solutionFingerprint:solutionFingerprint(solution)};
 assert.equal(WORKER_PROTOCOL,'qc-offcuts-worker-v232');assert.equal(checkedPlanMatches(receipt,r),true);
 for(const version of ['2.30','2.31'] as const){const historical={...solution,engineVersion:version};assert.equal(checkedPlanMatches({...receipt,solution:historical,solutionFingerprint:solutionFingerprint(historical)},r),false);}
 const wrong=structuredClone(receipt);wrong.solution.demands[0].blank[0].bottom0-=1;assert.equal(checkedPlanMatches(wrong,r),false);
 const document=createReviewDocument({draft:{schemaVersion:1,...r,solution},sourceRoof:r.roof,plans:[solution],selectedPlanIndex:0,diagnostics:{initialDetection:null,issues:[],repairs:[],adjustments:[]}});
 const saved=JSON.stringify(document),restored=restoreReviewDocument(JSON.parse(saved),reviewScope(r.roof));assert.equal(restored.plans.length,1,JSON.stringify(restored.warnings));assert.equal(restored.plans[0].engineVersion,'2.32');assert.equal(JSON.stringify(document),saved);assert.equal(restored.draft.settings.straightRuns?.version,2);
});
