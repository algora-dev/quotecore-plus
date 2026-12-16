import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {agentGeometryFingerprint} from '../../app/lib/intelligence/roofing/agent-review';
import {agentCandidateRoof} from '../../app/lib/intelligence/roofing/agent-candidate';
import {requirementReview} from '../../app/lib/intelligence/roofing/requirements';
import {initialState,type State,type Scan} from '../../app/lib/intelligence/owner-pilot/core';
import {deriveDownpipeRuns,drawingOutletNotes} from '../../app/lib/intelligence/structured-geometry/downpipe-review';
import {derivePerimeterFeatures} from '../../app/lib/intelligence/structured-geometry/roof-perimeter-features';
import {buildRoofReview} from '../../app/lib/intelligence/structured-geometry/roof-review-view';
import {defaultDrainageRule} from '../../app/lib/intelligence/owner-pilot/drainage-rule';
import {carriedDrainageReview,carryReviewAcrossDrainageEdit} from '../../app/lib/intelligence/owner-pilot/drainage-review-revision';
import {measurementObservations} from '../../app/lib/intelligence/owner-pilot/measurement-observations';
import {buildMeasurementPlan,checkedMeasurement,eligibleMeasurementRoof,syncMeasurementPlan,changeMeasurement,
 type MeasurementStore,type MeasurementRow} from '../../app/lib/intelligence/owner-pilot/unassigned-measurements';

const sourceHash='a'.repeat(64),imageHash='b'.repeat(64);
const id='10000000-0000-4000-8000-000000000001';
const scope={jobId:id,companyId:'10000000-0000-4000-8000-000000000002',quoteId:'10000000-0000-4000-8000-000000000003'};
const points=[{x:100,y:100},{x:350,y:100},{x:350,y:350},{x:100,y:350}];
function job(){
 const s=initialState('Roof','Roofing, ridge, valley, barge, gutter, fascia, downpipes');
 s.source={name:'retained.pdf',hash:sourceHash,bytes:1};
 s.plan={hash:imageHash,page:3,width:1000,height:800,bytes:1};
 s.calibration={points:points.slice(0,2),metres:5};
 s.scanCalibration={sourceHash,imageHash,page:3,status:'owner-confirmed',version:1,reason:'Retained calibration'};
 const scan:Scan={at:'2026-12-16T12:00:00Z',sourceHash,imageHash,requestId:'source',model:'synthetic',usage:null,ruleVersions:[],
  geometry:{faces:[{name:'Main',pitch:30,points}],edges:[
   {kind:'gutter',points:points.slice(0,2)},{kind:'barge',points:points.slice(1,3)},
   {kind:'ridge',points:[{x:140,y:200},{x:340,y:200}]},{kind:'valley',points:[{x:140,y:210},{x:240,y:210}]},
  ],notes:[],dimension:null}};
 s.attempts=[{id:'completed',state:'completed',sourcePage:3,scan} as State['attempts'][number]];
 s.estimatingAgent={version:1,sourceHash,extraction:'image',mode:'agent',stage:'review',revision:4,page:3,group:null,receipts:[],tried:[],message:'Fixture review'};
 return {id,revision:4,state:s};
}

test('projected scan aliases preserve observations while canonical requirements remain held',()=>{
 const row=job(),candidate=eligibleMeasurementRoof(row)!;
 assert.ok(candidate);
 const reviews=requirementReview(candidate);
 for(const [id,value] of [['gutter',5],['barge',5],['fascia',10],['ridge',4],['valley',2]] as const){
  const review=reviews.find(req=>req.id===id);
  assert.equal(review?.quantity,null);
  assert.deepEqual([review?.observedQuantity?.basis,review?.observedQuantity?.value],['projected-length',value]);
 }
 const plan=buildMeasurementPlan(scope,row,candidate);
 assert.deepEqual(plan.rows.filter(r=>r.entry_inputs.evidence.reviewStatus==='projected-only').map(r=>r.entry_inputs.evidence.requirement),
  ['ridge','valley','barge','gutter','fascia']);
 assert.ok(plan.rows.every(record=>checkedMeasurement(scope,record)));
});

test('older jobs adopt a private rule without disturbing geometry, native review identity or manual quantities',async()=>{
 const older=job(),geometry=agentGeometryFingerprint(older.state),candidate=eligibleMeasurementRoof(older)!;
 const original=buildMeasurementPlan(scope,older,candidate);
 assert.ok(!original.rows.some(row=>row.entry_inputs.evidence.requirement.startsWith('downpipe:')));
 const review={fingerprint:'e'.repeat(64),sourceHash,source:'scan' as const,sourceFingerprint:geometry,jobRevision:3,collectionRevision:'f'.repeat(64),selections:[],actor:id,at:'2026-12-16T12:00:00Z'};
 older.state.roofCostReview=review;
 const state={...older.state,drainageRule:{rule:{...defaultDrainageRule,storeyHeightM:3},origin:null},
  drainageReviewRevision:carryReviewAcrossDrainageEdit(older.state,4),
  estimatingAgent:{...older.state.estimatingAgent!,revision:5}};
 const adopted={...older,revision:5,state};
 assert.equal(agentGeometryFingerprint(state),geometry);
 assert.equal(carriedDrainageReview(state,5),review);
 assert.equal(carriedDrainageReview(state,6),undefined);
 const plan=buildMeasurementPlan(scope,adopted,eligibleMeasurementRoof(adopted)!);
 assert.deepEqual(plan.rows.filter(row=>row.entry_inputs.evidence.requirement.startsWith('downpipe:')).map(row=>[
  row.entry_inputs.evidence.requirement,row.measurement_value,row.entry_inputs.evidence.unit,row.entry_inputs.evidence.reviewStatus,
 ]),[['downpipe:outlets',1,'each','pending'],['downpipe:vertical-pipe',3,'m','pending']]);
 assert.ok(plan.heldItems?.some(item=>item.key==='downpipe:fittings'&&item.value===undefined));
 let stored:MeasurementRow[]=[];
 const store:MeasurementStore={read:async()=>stored,insert:async rows=>{stored=[...stored,...rows];},update:async(before,after)=>{
  stored=stored.map(row=>row.id===before.id?after:row);
 }};
 await syncMeasurementPlan(original,store);
 const ridge=stored.find(row=>row.entry_inputs.evidence.requirement==='ridge')!;
 await changeMeasurement(store,ridge,{kind:'edit',value:4.25});
 await syncMeasurementPlan(plan,store);
 await syncMeasurementPlan(plan,store);
 assert.equal(new Set(stored.map(row=>row.id)).size,plan.rows.length);
 assert.equal(stored.find(row=>row.id===ridge.id)?.measurement_value,4.25);
});

test('draft zero is distinct from an unmeasured outlet count and an opted-out rule',()=>{
 const row=job(),roof=eligibleMeasurementRoof(row)!;
 const view=buildRoofReview(row.state)!;
 const rule=defaultDrainageRule;
 const [run]=deriveDownpipeRuns(view,derivePerimeterFeatures(view),rule,[]);
 const state={...row.state,drainageRule:{rule,origin:null}};
 function review(count:number|null){
  return measurementObservations({...state,downpipeDrafts:[{runId:run.id,binding:run.binding,count,dropM:null}]},roof,requirementReview(roof));
 }
 assert.equal(review(0).held.find(item=>item.key==='downpipe:outlets')?.value,0);
 assert.ok(review(null).held.some(item=>item.key==='downpipe:outlets'&&item.value===undefined));
 const off=measurementObservations({...state,drainageRule:{rule:{...rule,enabled:false},origin:null}},roof,requirementReview(roof));
 assert.ok(![...off.rows,...off.held].some(item=>item.key.startsWith('downpipe:')));
});

test('retained six-face fixture reconciles plan runs and finds both downpipe drafts', {skip:!process.env.QC_RETAINED_ROOF_REPLAY},async()=>{
 const saved=JSON.parse(readFileSync(process.env.QC_RETAINED_ROOF_REPLAY!,'utf8')) as {revision:number;state:State};
 const older={id,revision:saved.revision,state:saved.state};
 const roof=agentCandidateRoof(older.state)!;
 assert.ok(roof);
 const readings=measurementObservations(older.state,roof,requirementReview(roof));
 const byKey=new Map(readings.rows.map(row=>[row.key,row]));
 assert.equal(byKey.get('ridge')?.value,14.1573);
 assert.equal(byKey.get('valley')?.value,7.6132);
 assert.equal(byKey.get('barge')?.value,16.9382);
 assert.equal(byKey.get('gutter')?.value,9.6629);
 const adopted={...older.state,drainageRule:{rule:defaultDrainageRule,origin:null},
  drainageReviewRevision:carryReviewAcrossDrainageEdit(older.state,older.revision),
  estimatingAgent:{...older.state.estimatingAgent!,revision:older.revision+1}};
 const next={...older,state:adopted,revision:older.revision+1};
 assert.equal(agentGeometryFingerprint(adopted),agentGeometryFingerprint(older.state));
 assert.equal(adopted.scanCalibration,older.state.scanCalibration);
 assert.equal(adopted.imagePitchCorrection,older.state.imagePitchCorrection);
 const view=buildRoofReview(adopted,{conditionalPreview:false})!;
 const runs=deriveDownpipeRuns(view,derivePerimeterFeatures(view),defaultDrainageRule,drawingOutletNotes(adopted,view).map(note=>note.excerpt));
 assert.deepEqual(runs.map(run=>run.faces.map(face=>face.id).sort()),[['scan-face-5'],['scan-face-4','scan-face-6']]);
 const priced=new Set(['covering','underlay']);
 const before=buildMeasurementPlan(scope,older,eligibleMeasurementRoof(older),priced);
 const after=buildMeasurementPlan(scope,next,eligibleMeasurementRoof(next),priced);
 assert.equal(!!before.blocked,false);
 assert.equal(!!after.blocked,false);
 const outlet=after.rows.find(row=>row.entry_inputs.evidence.requirement==='downpipe:outlets');
 assert.equal(outlet?.measurement_value,2);
 const stored=structuredClone(before.rows.filter(row=>['fixings','labour'].includes(row.entry_inputs.evidence.requirement)));
 const store:MeasurementStore={read:async()=>stored,insert:async rows=>{stored.push(...rows);},update:async()=>assert.fail('Sync must preserve existing rows')};
 await syncMeasurementPlan(after,store);
 await syncMeasurementPlan(after,store);
 const keys=stored.map(row=>row.entry_inputs.evidence.requirement);
 assert.equal(new Set(keys).size,keys.length);
 assert.ok(['ridge','valley','barge','gutter','fascia','downpipe:outlets'].every(key=>keys.includes(key)));
 assert.ok([...priced].every(key=>!keys.includes(key)));
});
