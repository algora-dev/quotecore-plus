import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {agentGeometryFingerprint} from '../../app/lib/intelligence/roofing/agent-review';
import {addedIntakeRequirements,defaultRoofScope,requestedRequirements,scopeText} from '../../app/lib/intelligence/roofing/intake-scope';
import {jobSourceSummaries} from '../../app/lib/intelligence/owner-pilot/job-sources';
import {agentCandidateRoof} from '../../app/lib/intelligence/roofing/agent-candidate';
import {appendScopeDecision,requirementReview,type RequirementId} from '../../app/lib/intelligence/roofing/requirements';
import {initialState,type State,type Scan} from '../../app/lib/intelligence/owner-pilot/core';
import {deriveDownpipeRuns,drawingOutletNotes} from '../../app/lib/intelligence/structured-geometry/downpipe-review';
import {derivePerimeterFeatures} from '../../app/lib/intelligence/structured-geometry/roof-perimeter-features';
import {buildRoofReview} from '../../app/lib/intelligence/structured-geometry/roof-review-view';
import {defaultDrainageRule} from '../../app/lib/intelligence/owner-pilot/drainage-rule';
import {carriedDrainageReview,carryReviewAcrossDrainageEdit} from '../../app/lib/intelligence/owner-pilot/drainage-review-revision';
import {buildReviewTasks,isHardTransferBlocker} from '../../app/lib/intelligence/owner-pilot/review-tasks';
import {measurementObservations} from '../../app/lib/intelligence/owner-pilot/measurement-observations';
import {buildMeasurementPlan,checkedMeasurement,eligibleMeasurementRoof,syncMeasurementPlan,changeMeasurement,
 type MeasurementStore,type MeasurementRow} from '../../app/lib/intelligence/owner-pilot/unassigned-measurements';

const sourceHash='a'.repeat(64),imageHash='b'.repeat(64);
const id='10000000-0000-4000-8000-000000000001';
const scope={jobId:id,companyId:'10000000-0000-4000-8000-000000000002',quoteId:'10000000-0000-4000-8000-000000000003'};
const points=[{x:100,y:100},{x:350,y:100},{x:350,y:350},{x:100,y:350}];
function job(){
 const s=initialState('Roof',scopeText(['covering','flashings','drainage'],''));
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

function exclude(row:ReturnType<typeof job>,keys:RequirementId[]){
 const roof=eligibleMeasurementRoof(row)!;
 for(const requirement of keys){
  row.state.roofScopeHistory=appendScopeDecision(roof,row.state.roofScopeHistory??[],{
   requirement,applicability:'excluded',reason:'Outside the priced job',fingerprint:roof.inputFingerprint,approved:true,
  },id,row.revision,'2026-12-16T12:00:00Z');
 }
 return roof;
}

test('excluded roof lines and enabled drainage persist privately across repeated sync',async()=>{
 const row=job(),roof=exclude(row,['ridge','valley','outlets']);
 const plan=()=>buildMeasurementPlan(scope,row,roof);
 const reference=(key:string)=>plan().rows.find(r=>r.entry_inputs.evidence.requirement===key)!;
 for(const [key,value] of [['ridge',4],['valley',2]] as const){
  const stored=checkedMeasurement(scope,reference(key));
  const evidence=stored.entry_inputs.evidence;
  assert.deepEqual([stored.measurement_value,evidence.scope,evidence.reviewStatus,evidence.basis],
   [value,'excluded','projected-only','projected-length']);
 }
 assert.ok(!plan().rows.some(r=>r.entry_inputs.evidence.requirement.startsWith('downpipe:')));
 row.state.drainageRule={rule:{...defaultDrainageRule,storeyHeightM:3},origin:null};
 for(const [key,value] of [['downpipe:outlets',1],['downpipe:vertical-pipe',3]] as const){
  const r=reference(key);
  assert.deepEqual([r.measurement_value,r.entry_inputs.evidence.scope,r.entry_inputs.evidence.reviewStatus],[value,'excluded','pending']);
 }
 assert.ok(plan().heldItems?.some(r=>r.key==='downpipe:fittings'));
 let stored:MeasurementRow[]=[];
 const store:MeasurementStore={read:async()=>structuredClone(stored),insert:async rows=>{stored=[...stored,...rows];},
  update:async()=>assert.fail('Sync updated a saved row')};
 await syncMeasurementPlan(plan(),store);
 await syncMeasurementPlan(plan(),store);
 const reopened=await store.read();
 assert.equal(new Set(reopened.map(r=>r.id)).size,plan().rows.length);
 assert.deepEqual(reopened,plan().rows);
});

test('manual physical lengths survive scope updates across regrouping but refresh when geometry changes',async()=>{
 const row=job(),roof=eligibleMeasurementRoof(row)!;
 const setLength=(physical:number)=>({...roof,edgeGroupHeld:roof.edgeGroupHeld?.filter(kind=>kind!=='ridge'),edges:roof.edges.map(edge=>edge.kind==='ridge'?{...edge,physical}:edge)});
 const candidate=setLength(4);
 const ridge=(candidateRoof:typeof roof)=>buildMeasurementPlan(scope,row,candidateRoof).rows.find(r=>r.entry_inputs.evidence.requirement==='ridge')!;
 let stored=ridge(candidate);
 const store:MeasurementStore={read:async()=>[stored],insert:async()=>assert.fail('Unexpected insert'),
  update:async(_before,after)=>{stored=after;}};
 await changeMeasurement(store,stored,{kind:'edit',value:4.25});
 const decide=(applicability:'excluded'|'unknown'|'applicable')=>{
  row.state.roofScopeHistory=appendScopeDecision(candidate,row.state.roofScopeHistory??[],{
   requirement:'ridge',applicability,reason:'Scope changed',fingerprint:candidate.inputFingerprint,approved:true,
  },id,row.revision,'2026-12-16T12:00:00Z');
 };
 decide('excluded');
 const reference=ridge(candidate);
 assert.equal(reference.entry_inputs.evidence.basis,'physical-length');
 assert.equal(reference.entry_inputs.evidence.reviewStatus,'confirmed');
 assert.notEqual(stored.entry_inputs.evidence.groups[0].id,reference.entry_inputs.evidence.groups[0].id);
 await changeMeasurement(store,stored,{kind:'accept',source:reference});
 assert.equal(stored.measurement_value,4.25);
 for(const chosen of ['unknown','applicable'] as const){
  decide(chosen);
  await changeMeasurement(store,stored,{kind:'accept',source:ridge(candidate)});
  assert.equal(stored.measurement_value,4.25);
  assert.equal(stored.entry_inputs.edited,true);
 }
 await changeMeasurement(store,stored,{kind:'accept',source:ridge(setLength(5))});
 assert.equal(stored.measurement_value,5);
 assert.equal(stored.entry_inputs.edited,false);
});

test('projected gutter, fascia and barge observations produce actionable, non-transfer-blocking review tasks',()=>{
 const row=job(),packet=buildReviewTasks({state:row.state,jobId:id,revision:row.revision,actorId:id});
 for(const key of ['gutter','fascia','barge']){
  const task=packet.tasks.find(task=>task.id==='quantity:'+key);
  assert.ok(task);
  assert.doesNotMatch(task.title,/^No /);
  assert.match(task.found,/projected on plan is available/);
  assert.equal(task.status,'held');
  assert.equal(task.priority,'blocker');
  assert.equal(isHardTransferBlocker(task),false);
 }
});

test('legacy combined underlay remains requested without becoming explicitly selected insulation',()=>{
 const scope='Requested roofing scope: Underlay / insulation; Battens / purlins.';
 assert.deepEqual([...requestedRequirements(scope)],['underlay','insulation','battens','purlins']);
 assert.deepEqual([...addedIntakeRequirements(scope)],['battens','purlins']);
 assert.deepEqual([...addedIntakeRequirements(scopeText(['underlay','insulation'],''))],['insulation']);
});

test('scope added at intake stays visible without silently confirming it',()=>{
 const row=job();
 row.state.scope=scopeText([...defaultRoofScope,'insulation','structure'],'');
 const packet=buildReviewTasks({state:row.state,jobId:id,revision:row.revision,actorId:id});
 for(const key of ['insulation','battens','purlins']){
  const task=packet.tasks.find(item=>item.id==='quantity:'+key);
  assert.equal(task?.explicitScope,true);
  assert.equal(task?.status,'held');
  assert.ok(task?.actions.some(action=>action.kind==='ignore_scope'));
  assert.ok(!task?.actions.some(action=>action.kind==='ignore_check'));
 }
});
test('a calibrated image with pending pitch saves only plan references without releasing pricing',()=>{
 const row=job(),scan=row.state.attempts[0].scan!;
 scan.geometry.faces[0].pitch=null;
 scan.drawingPitches=[{view:'Elevation on A',kind:'elevation',a:{x:400,y:200},b:{x:500,y:149},degrees:27.2}];
 const packet=buildReviewTasks({state:row.state,jobId:id,revision:row.revision,actorId:id});
 const pitch=packet.tasks.find(task=>task.id==='geometry:pitch');
 assert.ok(pitch&&isHardTransferBlocker(pitch));
 assert.match(pitch.title,/F1/);
 assert.match(pitch.found,/Elevation on A/);
 assert.equal(pitch.actions[0].kind,'edit_geometry');
 const candidate=eligibleMeasurementRoof(row,packet);
 assert.ok(candidate);
 const draft=buildMeasurementPlan(scope,row,candidate);
 assert.equal(draft.blocked,true);
 const byKey=new Map(draft.rows.map(r=>[r.entry_inputs.evidence.requirement,r]));
 for(const [key,value,basis] of [['plan:roof-area',25,'projected-area'],['ridge',4,'projected-length'],['valley',2,'projected-length']] as const){
  const saved=byKey.get(key);
  assert.ok(saved);
  assert.deepEqual([saved.measurement_value,saved.entry_inputs.evidence.basis,saved.entry_inputs.evidence.reviewStatus],
   [value,basis,'held']);
 }
 for(const key of ['covering','underlay','fixings','labour'])assert.equal(byKey.has(key),false);
 row.state.scanCalibration!.status='provisional';
 assert.equal(eligibleMeasurementRoof(row,packet),null);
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
 const scopedRoof=eligibleMeasurementRoof(older)!;
 // This projection predates the saved commercial exclusions. Apply the
 // observed live scope choices against the retained geometry for the replay.
 const existing=requirementReview(scopedRoof,older.state.roofScopeHistory);
 const missing=(['ridge','valley','outlets'] as const).filter(key=>!existing.some(r=>r.id===key&&r.applicability==='excluded'));
 exclude(older,missing);
 adopted.roofScopeHistory=older.state.roofScopeHistory;
 const priced=new Set(['covering','underlay']);
 const before=buildMeasurementPlan(scope,older,eligibleMeasurementRoof(older),priced);
 const after=buildMeasurementPlan(scope,next,eligibleMeasurementRoof(next),priced);
 assert.equal(!!before.blocked,false);
 assert.equal(!!after.blocked,false);
 const outlet=after.rows.find(row=>row.entry_inputs.evidence.requirement==='downpipe:outlets');
 assert.equal(outlet?.measurement_value,2);
 assert.equal(outlet?.entry_inputs.evidence.scope,'excluded');
 const recorded=new Map(before.rows.map(r=>[r.entry_inputs.evidence.requirement,r]));
 const readinessState={...older.state,scope:scopeText(['covering','flashings','drainage'],'')};
 const readiness=buildReviewTasks({state:readinessState,jobId:id,revision:older.revision,actorId:id,sources:jobSourceSummaries(readinessState)});
 for(const key of ['barge','gutter','fascia']){
  const task=readiness.tasks.find(t=>t.id==='quantity:'+key);
  assert.ok(task);
  assert.match(task.found,/projected on plan is available/);
  assert.equal(isHardTransferBlocker(task),false);
 }
 for(const [key,value] of [['ridge',14.1573],['valley',7.6132]] as const){
  assert.equal(recorded.get(key)?.measurement_value,value);
  assert.equal(recorded.get(key)?.entry_inputs.evidence.scope,'excluded');
 }
 assert.equal(recorded.get('gutter')?.entry_inputs.evidence.reviewStatus,'projected-only');
 const stored=structuredClone(before.rows.filter(row=>['fixings','labour'].includes(row.entry_inputs.evidence.requirement)));
 const store:MeasurementStore={read:async()=>stored,insert:async rows=>{stored.push(...rows);},update:async()=>assert.fail('Sync must preserve existing rows')};
 await syncMeasurementPlan(after,store);
 await syncMeasurementPlan(after,store);
 const keys=stored.map(row=>row.entry_inputs.evidence.requirement);
 assert.equal(new Set(keys).size,keys.length);
 assert.ok(['ridge','valley','barge','gutter','fascia','downpipe:outlets'].every(key=>keys.includes(key)));
 assert.ok([...priced].every(key=>!keys.includes(key)));
});
