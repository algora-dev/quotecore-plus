import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import type {State} from '../../app/lib/intelligence/owner-pilot/core';
import {buildTakeoffCanvas} from '../../app/lib/intelligence/owner-pilot/takeoff-canvas';
import {independentScaleKey} from '../../app/lib/intelligence/owner-pilot/image-scale-evidence';
import {currentPageScan} from '../../app/lib/intelligence/owner-pilot/page-image-binding';
import {buildMeasurementPlan,changeMeasurement,checkedMeasurement,draftOutletBalances,eligibleMeasurementRoof,
  outletAssignmentConflict,syncMeasurementPlan,type MeasurementRow,type MeasurementStore} from '../../app/lib/intelligence/owner-pilot/unassigned-measurements';
import {buildRoofReview} from '../../app/lib/intelligence/structured-geometry/roof-review-view';
import {derivePerimeterFeatures} from '../../app/lib/intelligence/structured-geometry/roof-perimeter-features';
import {deriveDownpipeRuns,drawingOutletNotes,reviewedDownpipeRuns} from '../../app/lib/intelligence/structured-geometry/downpipe-review';
import {INTELLIGENCE_CANVAS,nativeTakeoffEntryKey,summarizeIntelligenceTakeoff,type IntelligenceTakeoffRow} from '../../app/lib/takeoff/intelligenceCanvas';
import {outletSummary} from '../../app/lib/takeoff/outletBalance';

const sourceHash='a'.repeat(64),pageId='roof',page=3;
const receipt={sourceHash,page,pageId,representedKinds:['downpipe-outlet'],outlets:{total:4,pendingRuns:0}};
const marker=(id:string,x:number):IntelligenceTakeoffRow=>({
  page_id:pageId,measurement_type:'point',measurement_unit:'meters',measurement_value:1,is_visible:true,
  canvas_points:[{x,y:4}],entry_inputs:{origin:INTELLIGENCE_CANVAS,source_geometry_id:id,
    intelligence_kind:'downpipe-outlet',intelligence_label:'Possible outlet',intelligence_seed_points:[{x,y:4}]},
});
const balances=(rows:IntelligenceTakeoffRow[])=>summarizeIntelligenceTakeoff(rows,[receipt]).outletPages[0].balance;

test('visible positions, candidate markers, exact priced entries and saved counts stay distinct',()=>{
  const first=marker('1',5),second=marker('2',10),added=marker('3',15);
  added.entry_inputs={...added.entry_inputs as object,intelligence_added:true};
  const summary=balances([first,second]);
  assert.deepEqual(summary,{total:4,pendingRuns:0,placed:0,candidates:2,unlocated:2,excess:0,priced:0,assigned:0});
  assert.equal(outletSummary(summary),'4 total · 0 placed · 2 candidate markers · 2 unlocated');
  assert.equal(balances([]).unlocated,4);
  assert.equal(balances([first,{...second,is_visible:false}]).unlocated,3);
  assert.equal(balances([first,{...second,canvas_points:[]}]).unlocated,3);
  assert.equal(balances([first,second,added]).unlocated,1);
  const moved={...first,canvas_points:[{x:25,y:4}]};
  assert.equal(balances([moved,second,added]).placed,2);
  const extra=balances([first,second,added,marker('4',20),marker('5',25)]);
  assert.deepEqual([extra.total,extra.unlocated,extra.excess],[4,0,1]);
  const priced=summarizeIntelligenceTakeoff([{...first,component_library_id:'product'},second],[receipt],{
    systemNames:new Map(),nativeEntries:new Set([nativeTakeoffEntryKey(pageId,'product','1')]),
  });
  assert.equal(priced.outletPages[0].balance.priced,1);
  assert.equal(priced.outletPages[0].balance.unlocated,2);
  assert.equal(outletAssignmentConflict(priced.outletPages),true);
  assert.deepEqual(priced.quantities,[]);
  assert.ok(!priced.requirements.has('downpipe:outlets'));
  const other=summarizeIntelligenceTakeoff([first,{...second,page_id:'other'}],[receipt,{pageId:'other',page:2,sourceHash}]);
  assert.equal(other.outletPages[0].balance.unlocated,3);
  assert.equal(other.outletPages[1].balance.total,undefined);
});

const replay=process.env.QC_INTELLIGENCE_HYBRID_REPLAY;
test('Test 444 synthetic independent scale keeps 3+1 pending, two candidate locations and one editable source on reopen',
  {skip:!replay},async()=>{
  const jobs=JSON.parse(readFileSync(replay!,'utf8')) as {state:State;revision:number}[];
  const saved=jobs.find(job=>job.state.title==='Test 444')!;
  const scope={jobId:'10000000-0000-4000-8000-000000000001',companyId:'10000000-0000-4000-8000-000000000002',
    quoteId:'10000000-0000-4000-8000-000000000003'};
  const job={...structuredClone(saved),id:scope.jobId},state=job.state;
  assert.equal(eligibleMeasurementRoof(job),null);
  // Offline only. Simulate an independently checked roof span at the same
  // metres per pixel. Never promote the retained printed scale or fixture.
  const scan=currentPageScan(state)!,scale=state.calibration!,[a,b]=scale.points;
  const [c,d]=scan.geometry.edges[0].points;
  const metres=scale.metres*Math.hypot(c.x-d.x,c.y-d.y)/Math.hypot(a.x-b.x,a.y-b.y);
  state.calibration={points:[c,d],metres};
  state.scanCalibration={...state.scanCalibration!,status:'owner-confirmed',
    independent:{scanId:scan.requestId,span:independentScaleKey(state.calibration),evidence:'Synthetic span for offline replay'}};
  const view=buildRoofReview(state,{conditionalPreview:false})!;
  const runs=deriveDownpipeRuns(view,derivePerimeterFeatures(view),state.drainageRule!.rule,
    drawingOutletNotes(state,view).map(note=>note.excerpt));
  assert.equal(runs.length,2);
  state.downpipeDrafts=runs.map((run,index)=>({runId:run.id,binding:run.binding,count:index===0?3:1,dropM:3}));
  const review=reviewedDownpipeRuns(runs,state.downpipeDrafts);
  assert.deepEqual([review.total,review.markers.length,review.pendingRuns],[4,2,0]);
  const blank=reviewedDownpipeRuns(runs,state.downpipeDrafts.map((draft,i)=>({...draft,count:i?null:0,dropM:null})));
  assert.deepEqual([blank.total,blank.markers.length,blank.pendingRuns],[0,0,1]);
  const roof=eligibleMeasurementRoof(job)!;
  assert.equal(roof.faces.length,6);
  assert.ok(Math.abs(roof.quantities.find(q=>q.basis==='gross-surface')!.value!-98.2884)<.005);
  const canvas=buildTakeoffCanvas(state,{...state.plan!,sourceHash:view.sourceHash})!;
  const points=canvas.marks.filter(m=>m.entry.intelligence_kind==='downpipe-outlet');
  assert.deepEqual(points.map(m=>[m.value,m.points.length]),[[1,1],[1,1]]);
  const rows=canvas.marks.map(m=>({page_id:pageId,measurement_type:m.type,measurement_unit:'meters',
    measurement_value:m.value,is_visible:true,canvas_points:m.points,entry_inputs:m.entry}));
  const source={pageId,sourceHash:view.sourceHash,page:view.page!,representedKinds:['downpipe-outlet','downpipe:outlets']};
  const result=summarizeIntelligenceTakeoff(rows,[{...source,outlets:canvas.outlets}]);
  const legacy=summarizeIntelligenceTakeoff(rows,[source]);
  const plan=buildMeasurementPlan(scope,job,roof,result.requirements);
  const baseline={...job,state:{...state,downpipeDrafts:undefined}};
  const previous=buildMeasurementPlan(scope,baseline,eligibleMeasurementRoof(baseline),legacy.requirements);
  const comparison=draftOutletBalances(previous.rows,plan,legacy.outletPages)[0];
  assert.deepEqual([comparison.balance.total,comparison.balance.unlocated,comparison.incoming?.total,
    comparison.incoming?.unlocated],[2,0,4,2]);
  const outlets=plan.rows.filter(r=>r.entry_inputs.evidence.requirement==='downpipe:outlets');
  assert.equal(outlets.length,1);
  const original=checkedMeasurement(scope,outlets[0]);
  assert.equal(original.entry_inputs.evidence.reviewStatus,'pending');
  assert.deepEqual(original.entry_inputs.evidence.groups.map(group=>group.value),[3,1]);
  assert.equal(plan.rows.find(r=>r.entry_inputs.evidence.requirement==='downpipe:vertical-pipe')?.measurement_value,12);
  assert.ok(!legacy.requirements.has('downpipe:outlets'));
  assert.equal(draftOutletBalances([],plan,legacy.outletPages)[0].needsSync,true);
  let stored:MeasurementRow[]=[];
  const store:MeasurementStore={read:async()=>structuredClone(stored),insert:async records=>{stored.push(...structuredClone(records));},
    update:async(before,after)=>{stored=stored.map(row=>row.id===before.id?after:row);}};
  await syncMeasurementPlan(plan,store);
  const balance=draftOutletBalances(stored,plan,legacy.outletPages)[0].balance;
  assert.deepEqual([balance.total,balance.placed,balance.candidates,balance.unlocated],[4,0,2,2]);
  await changeMeasurement(store,original,{kind:'edit',value:5});
  await syncMeasurementPlan(plan,store);
  const reopened=stored.filter(r=>r.id===original.id);
  assert.equal(reopened.length,1);
  assert.equal(reopened[0].measurement_value,5);
  assert.deepEqual(reopened[0].entry_inputs.evidence,original.entry_inputs.evidence);
  const edited=draftOutletBalances(stored,plan,result.outletPages)[0];
  assert.deepEqual([edited.measurementId,edited.balance.total,edited.balance.unlocated],[original.id,5,3]);
  const other=draftOutletBalances(stored,plan,[{...result.outletPages[0],sourceHash:'c'.repeat(64)}])[0];
  assert.equal(other.measurementId,undefined);
  assert.equal(saved.state.scanCalibration?.status,'provisional');
});
