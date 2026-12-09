import {test} from 'node:test';
import assert from 'node:assert/strict';
import {isFullWidthStock} from '../../app/lib/takeoff/offcuts/core/fullWidthStock';
import {offcutsFrom,offcutsFromMaterial} from '../../app/lib/takeoff/offcuts/core/material';
import {matchCoherentSets} from '../../app/lib/takeoff/offcuts/core/coherentMatching';
import {findFit} from '../../app/lib/takeoff/offcuts/core/fit';
import {area,subtract,rectangle,rotate180,intersect,unionAll,extendY} from '../../app/lib/takeoff/offcuts/core/regions';
import {materialSettings,materialState} from './r71-material-review-support';
import {rebuildInventory} from '../../app/lib/takeoff/offcuts/core/inventory';
import {optimise,validateSolution} from '../../app/lib/takeoff/offcuts/core/solver';
import {validateDraft} from '../../app/lib/takeoff/offcuts/core/editing';
import {rootSheetLedger} from '../../app/lib/takeoff/offcuts/core/purchaseLedger';
import {nativeRequest,materialRoofGroups,materialInputFingerprint} from '../../app/lib/intelligence/roofing/agent-material-plan';
import {buildRoofReview} from '../../app/lib/intelligence/structured-geometry/roof-review-view';
import {DEFAULT_SETTINGS} from '../../app/lib/takeoff/offcuts/core/types';
import type {Demand,Offcut,Region,Solution} from '../../app/lib/takeoff/offcuts/core/types';

const profile=materialSettings().profile;
const demand=(required:Region,change:Partial<Demand>={}):Demand=>({id:'source',faceId:'face-a',laneIndex:0,lap:1,widthMm:750,origin:{x:0,y:0},frame:{origin:{x:0,y:0},u:{x:1,y:0},v:{x:0,y:1},mmPerSceneUnit:1,pitchCos:1},required,cover:required,blank:rectangle(0,-1,750,1000),...change});
const source=(region:Region):Offcut=>({id:'old-cut',sourceDemandId:'original',sourceFaceId:'original-face',region,widthMm:750,lap:1});

test('a one-millimetre bridge cannot turn a partial hip offcut into full-profile stock',()=>{
 const bridge:Region=[{x0:0,x1:540,top0:-1,top1:-1,bottom0:0,bottom1:0},{x0:540,x1:750,top0:-1,top1:-1,bottom0:0,bottom1:232}];
 const target=demand([{x0:0,x1:148,top0:0,top1:164,bottom0:164,bottom1:164}],{id:'terminal',lap:-1});
 assert.equal(isFullWidthStock(bridge,750),false);
 assert.equal(isFullWidthStock(rotate180(bridge,750),750),false);
 assert.equal(findFit(source(bridge),target,profile),null,'Full bounding width and positive area at every x are insufficient.');
 // Supplier rounding is real metal, but its actual thickness cannot be hidden.
 assert.equal(findFit(source(rectangle(0,0,750,1)),target,profile),null);
});

test('an angled return cannot bypass full-profile checks by following an approved hip slope',()=>{
 // Observed after the first corrected same-PDF replay: the 449 mm left arm
 // has only 4.54 mm depth while a partial triangular lobe remains on the right.
 const angledReturn:Region=[{x0:0,x1:449,top0:0,top1:495.5,bottom0:4.54,bottom1:500.04},{x0:449,x1:750,top0:495.5,top1:163.5,bottom0:500.04,bottom1:832.04}];
 assert.equal(isFullWidthStock(angledReturn,750),false);
 assert.equal(isFullWidthStock(rotate180(angledReturn,750),750),false);
 const terminal=demand([{x0:449,x1:750,top0:500,top1:170,bottom0:500,bottom1:500}],{id:'corner'});assert.equal(findFit(source(angledReturn),terminal,profile),null,'Receiver fit independently rejects the return despite sufficient metal in its local corner.');
 for(const add of [1,50,250])assert.equal(isFullWidthStock(angledReturn.map(b=>({...b,bottom0:b.bottom0+add,bottom1:b.bottom1+add})),750),false,'A larger attached return is still a return.');
 const genuineV:Region=[{x0:0,x1:449,top0:0,top1:495.5,bottom0:1000,bottom1:1100},{x0:449,x1:750,top0:495.5,top1:163.5,bottom0:1100,bottom1:1200}];
 assert.equal(isFullWidthStock(genuineV,750),true,'A complete V cut with physical depth across both arms remains valid.');
 const parallelV:Region=genuineV.map(b=>({...b,bottom0:b.top0+800,bottom1:b.top1+800}));
 assert.equal(isFullWidthStock(parallelV,750),true,'Two complete parallel V cuts do not create a partial lobe.');
});

test('return rejection is geometric rather than an arbitrary minimum length or width band',()=>{
 for(const thickness of [.001,1,1.662429571,40,250]){
  const region:Region=[{x0:0,x1:274,top0:0,top1:303,bottom0:303+thickness,bottom1:303+thickness},{x0:274,x1:750,top0:303,top1:303,bottom0:303+thickness,bottom1:303+thickness}];
  assert.equal(isFullWidthStock(region,750),false,`${thickness} mm return is still a return.`);
 }
});

test('whole-width rectangles, skewed trapezoids, triangles and V ends retain their exact shape',()=>{
 const valid:Region[]=[rectangle(0,0,750,164),
  [{x0:0,x1:750,top0:0,top1:0,bottom0:0,bottom1:827.5334392}],
  [{x0:0,x1:750,top0:12,top1:12.04,bottom0:400,bottom1:1227.4}],
  [{x0:0,x1:320,top0:0,top1:300,bottom0:1500,bottom1:1500},{x0:320,x1:750,top0:300,top1:0,bottom0:1500,bottom1:1500}]];
 for(const region of valid){const before=JSON.stringify(region);assert.equal(isFullWidthStock(region,750),true);assert.equal(isFullWidthStock(rotate180(region,750),750),true);assert.equal(JSON.stringify(region),before);}
});

test('native generation removes the thin bridge instead of registering its partial triangular lobe',()=>{
 const required:Region=[{x0:0,x1:540,top0:0,top1:0,bottom0:1000,bottom1:1000},{x0:540,x1:750,top0:0,top1:232,bottom0:1000,bottom1:1000}];
 const d=demand(required,{reusableCut:true,cutEdges:[{id:'hip',a:{x:540,y:0},b:{x:750,y:232},kind:'hip'}]});
 const cuts=offcutsFrom(d,profile),target=demand([{x0:0,x1:148,top0:0,top1:164,bottom0:164,bottom1:164}],{id:'terminal',lap:-1});
 assert.ok(cuts.every(o=>isFullWidthStock(o.region,750)));
 assert.ok(cuts.every(o=>area(subtract(o.region,subtract(d.blank,required)))<1e-6));
 assert.ok(cuts.every(o=>findFit(o,target,profile)===null));
 assert.ok(cuts.every(o=>Math.max(...o.region.flatMap(b=>[b.bottom0-b.top0,b.bottom1-b.top1]))<=1+1e-6));
});

test('a large true square-ended core is retained without allocating the attached partial corner',()=>{
 const available:Region=[{x0:0,x1:690,top0:-2400,top1:-2400,bottom0:67,bottom1:67},{x0:690,x1:750,top0:-2400,top1:-2400,bottom0:67,bottom1:0}];
 const required:Region=[{x0:0,x1:690,top0:67,top1:67,bottom0:2000,bottom1:2000},{x0:690,x1:750,top0:67,top1:0,bottom0:2000,bottom1:2000}];
 const d=demand(required,{blank:rectangle(0,-2400,750,2000),reusableCut:true,cutEdges:[{id:'hip',a:{x:690,y:67},b:{x:750,y:0},kind:'hip'}]});
 const cuts=offcutsFrom(d,profile),target=demand(rectangle(0,0,750,2000),{id:'full-sheet'});
 assert.ok(cuts.some(o=>findFit(o,target,profile)),'Valid full-profile rectangular metal must remain usable.');
 assert.ok(cuts.every(o=>isFullWidthStock(o.region,750)&&area(subtract(o.region,available))<1e-5));
 assert.ok(area(unionAll(cuts.map(o=>o.region)))<=area(available)+1e-5);
 for(let i=0;i<cuts.length;i++)for(let j=i+1;j<cuts.length;j++)assert.ok(area(intersect(cuts[i].region,cuts[j].region))<1e-5);
 const recut=offcutsFromMaterial(target,profile,cuts[0].region,cuts[0]);
 assert.ok(recut.every(o=>isFullWidthStock(o.region,750)));
});


test('recomputed square-core inventory preserves the approved cut, kerf clearance and original physical parent',()=>{
 const p={...profile,cutGapMm:3};
 const required:Region=[{x0:0,x1:690,top0:67,top1:67,bottom0:2000,bottom1:2000},{x0:690,x1:750,top0:67,top1:0,bottom0:2000,bottom1:2000}];
 const d=demand(required,{blank:rectangle(0,-2400,750,2000),reusableCut:true,cutEdges:[{id:'hip',a:{x:690,y:67},b:{x:750,y:0},kind:'hip'}]});
 const placements=[{demandId:d.id,kind:'new' as const,rotation:0 as const,translateY:0}],offcuts=offcutsFrom(d,p);
 assert.ok(offcuts.length>0);assert.deepEqual(rebuildInventory([d],placements,p),{offcuts,unresolved:[]});
 for(const o of offcuts){
  assert.equal(o.rootDemandId,d.id);assert.equal(o.sourceDemandId,d.id);assert.equal(o.cutKind,'hip');assert.ok(o.cutSetId);
  assert.ok(area(intersect(o.region,extendY(required,p.cutGapMm)))<1e-5);
  assert.ok(area(subtract(o.region,d.blank))<1e-5);
 }
 for(let i=0;i<offcuts.length;i++)for(let j=i+1;j<offcuts.length;j++)assert.ok(area(intersect(extendY(offcuts[i].region,p.cutGapMm),offcuts[j].region))<1e-5);
 const supplied=area(d.blank),installed=area(required),solution:Solution={schemaVersion:1,engineVersion:'2.32',sourceRevision:'synthetic-core',facesRevision:'synthetic-core',profile:p,settings:{...DEFAULT_SETTINGS,stockMode:'per-lane'},demands:[d],placements,offcuts,lapByFace:{[d.faceId]:d.lap},metrics:{newMaterialMm2:supplied,baselineNewMaterialMm2:supplied,netRoofMm2:installed,installedPhysicalMm2:installed,wasteMm2:supplied-installed,savedMm2:0,newSheetCount:1,reusedPieceCount:0},search:{method:'bounded-multistart',completedTrials:1,elapsedMs:0,budgetReached:false,provenOptimal:false},issues:[],status:'prototype-review',orderReady:false};
 assert.deepEqual(validateSolution(solution).filter(i=>i.severity==='error'),[]);assert.equal(rootSheetLedger(solution).valid,true);
 for(const mutate of [
  (s:Solution)=>{s.offcuts[0].region[0].bottom0+=2;s.offcuts[0].region[0].bottom1+=2;},
  (s:Solution)=>{s.offcuts[0].rootDemandId='other-parent';},
  (s:Solution)=>{s.offcuts[0].widthMm=100;},
  (s:Solution)=>{s.profile.cutGapMm=8;},
  (s:Solution)=>{s.demands[0].cutEdges=[];}
 ]){const bad=structuredClone(solution);mutate(bad);assert.ok(validateSolution(bad).some(i=>i.code==='INVENTORY_MISMATCH'),'Saved metadata cannot substitute for actual source cut and clearance.');}
});

test('source validation rejects forged cut geometry and narrow demand widths even when cached metadata is edited together',()=>{
 const state=materialState(),settings=materialSettings(),group=materialRoofGroups(buildRoofReview(state)!)[0],r=nativeRequest(group.document!,group.id,settings,materialInputFingerprint(state,settings));
 const solution=optimise(r),draft={schemaVersion:1 as const,...r,solution};
 assert.deepEqual(validateDraft(draft).filter(i=>i.severity==='error'),[]);
 for(const mutate of [
  (s:Solution)=>{s.demands[0].widthMm=100;s.demands[0].blank=rectangle(0,0,100,4000);},
  (s:Solution)=>{s.demands.find(d=>d.cutEdges?.length)!.cutEdges![0].a.y+=10;},
  (s:Solution)=>{s.offcuts[0].sourceFaceId='forged-source';},
  (s:Solution)=>{s.offcuts[0].region=rectangle(0,0,150,4000);s.offcuts[0].widthMm=750;}
 ]){const bad=structuredClone(draft);mutate(bad.solution);assert.ok(validateDraft(bad).some(i=>i.severity==='error'));}
});


test('coherent receiver matching independently rejects full-width metadata attached to a physical return',()=>{
 const bridge:Region=[{x0:0,x1:540,top0:-1,top1:-1,bottom0:0,bottom1:0},{x0:540,x1:750,top0:-1,top1:-1,bottom0:0,bottom1:232}];
 const target=demand([{x0:0,x1:148,top0:0,top1:164,bottom0:164,bottom1:164}],{id:'terminal',lap:-1});
 const forged={...source(bridge),sourceLaneIndex:0,cutKind:'hip' as const,cutSetId:'old-approved-label'};
 const result=matchCoherentSets([target],[forged],profile);
 assert.equal(result.used.size,0);assert.equal(result.placements[0].kind,'new');
 const valid={...forged,region:rectangle(0,0,750,1000)};
 assert.equal(matchCoherentSets([target],[valid],profile).used.size,1,'Legitimate full-profile receiver stock remains usable.');
 assert.equal(findFit({...valid,widthMm:100},{...target,widthMm:100},profile),null,'Matching forged nominal widths cannot shrink the actual physical profile.');
 assert.equal(matchCoherentSets([{...target,widthMm:100}],[{...valid,widthMm:100}],profile).used.size,0);
});
