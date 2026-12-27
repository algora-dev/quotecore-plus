import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import type {State} from '../../app/lib/intelligence/owner-pilot/core';
import {junctionReviewTargets,savedJunctionEvidence} from '../../app/lib/intelligence/owner-pilot/image-junction-review';
import {buildReviewTasks} from '../../app/lib/intelligence/owner-pilot/review-tasks';
import {buildRoofReview,imageSceneEdgeMap} from '../../app/lib/intelligence/structured-geometry/roof-review-view';
import {imageScanReview} from '../../app/lib/intelligence/structured-geometry/image-scan-review';
import {coveringProfileEvidence} from '../../app/lib/intelligence/roofing/component-vocabulary';
import {agentImageEvidence} from '../../app/lib/intelligence/owner-pilot/estimating-agent';
import {agentCandidateRoof} from '../../app/lib/intelligence/roofing/agent-candidate';

const replay=process.env.QC_INTELLIGENCE_HYBRID_REPLAY;
function retained(title:string):State{
 const rows=JSON.parse(readFileSync(replay!,'utf8')) as {state:State}[];
 const job=rows.find(item=>item.state.title===title);
 assert.ok(job);
 return job.state;
}

test('saved Test 333 keeps the split, reports tiles and needs no failed-join AI review',{skip:!replay},()=>{
 const state=retained('Test 333'),view=buildRoofReview(state)!;
 const context=agentImageEvidence(state,state.estimatingAgent!)!;
 assert.equal(context.faces,7);
 assert.deepEqual(context.pendingFaceIds,['scan-face-3a','scan-face-3b']);
 assert.equal(context.calibration.status,'verified');
 assert.equal(view.faces.length,7);
 assert.deepEqual(view.faces.filter(face=>face.pendingPitch).map(face=>face.label),['F3a','F3b']);
 assert.equal(state.scanCalibration?.status,'verified');
 assert.equal(view.groups[0].preview?.document.faces.length,7);
 assert.equal(junctionReviewTargets(state,view).length,0);
 assert.equal(coveringProfileEvidence(state),'tile');
 assert.ok(Math.abs(agentCandidateRoof(state)!.quantities.find(q=>q.basis==='gross-surface')!.value!-83.1992)<.005);
 const packet=buildReviewTasks({state,jobId:'offline-333',revision:25,actorId:'offline-reviewer'});
 assert.equal(packet.tasks.find(task=>task.id==='geometry:pitch')?.status,'held');
 assert.match(packet.tasks.find(task=>task.id==='estimate:stale')?.found??'',/covering does not match/);
 assert.ok(!packet.tasks.some(task=>task.id==='estimate:review'));
});

test('saved Test 444 isolates the wall-join question from native area and unsupported cut directions',{skip:!replay},()=>{
 const state=retained('Test 444'),view=buildRoofReview(state)!;
 const context=agentImageEvidence(state,state.estimatingAgent!)!;
 assert.equal(context.faces,6);
 assert.deepEqual(context.faceDetails.map(face=>face.pitch),[22,22,40.3,40.3,14.3,36.9]);
 assert.deepEqual(context.pendingFaceIds,[]);
 assert.equal(context.calibration.status,'provisional');
 const [item]=junctionReviewTargets(state,view);
 assert.equal(item.target.edgeId,'scan-edge-13');
 assert.equal(item.target.faceId,'scan-face-5');
 assert.deepEqual(item.target.adjacentFaceIds,['scan-face-3','scan-face-4']);
 assert.ok(item.canIsolate);
 assert.ok(item.target.fits?.some(fit=>fit.residualMm>1500));
 assert.equal(state.scanCalibration?.status,'provisional');
 assert.equal(coveringProfileEvidence(state),'tile');
 assert.equal(view.groups[0].preview,undefined);
 assert.ok(!view.sheetFaces?.some(face=>['scan-face-5','scan-face-6'].includes(face.id)));
 const partial=imageScanReview(state,{previewWithoutFace:item.target.faceId})!;
 const scene=partial.groupResults[0].preview?.document;
 assert.equal(scene?.faces.length,5);
 const edges=Object.values(imageSceneEdgeMap(scene!,view.edges,partial.scale));
 assert.ok(edges.length>0);
 assert.ok(view.edges.some(edge=>edges.includes(edge.id)&&edge.kind==='barge'));
 assert.ok(view.edges.some(edge=>edges.includes(edge.id)&&edge.kind==='valley'));
 const area=agentCandidateRoof(state)!;
 assert.equal(area.faces.length,6);
 assert.ok(Math.abs(area.quantities.find(q=>q.basis==='gross-surface')!.value!-98.2884)<.005);

 const attempt=state.attempts.find(attempt=>attempt.scan)!;
 const scan=attempt.scan!,plan=state.plan!,frame=state.pageImages!.find(item=>item.page===2)!.plan!;
 attempt.junctionReviews=[{key:item.key,requestId:'test-targeted-junction',at:'2026-12-27T02:02:00Z',evidence:{
  edgeId:item.target.edgeId,faceId:item.target.faceId,adjacentFaceIds:item.target.adjacentFaceIds,
  sourceHash:scan.sourceHash,imageHash:plan.hash,page:plan.page,scanId:scan.requestId,
  kind:'wall-abutment',reason:'Possible lower wing roof against the main wall (mock replay).',fall:null,
  marks:[{page:frame.page,imageHash:frame.hash,view:'Rear elevation',kind:'profile',a:{x:200,y:200},b:{x:320,y:160}}],
 }}];
 const restored=JSON.parse(JSON.stringify(state)) as State;
 assert.equal(savedJunctionEvidence(restored,junctionReviewTargets(restored,buildRoofReview(restored)!)[0])?.evidence.kind,'wall-abutment');
 assert.deepEqual(agentCandidateRoof(restored),area);
 assert.equal(savedJunctionEvidence({...restored,pageImages:restored.pageImages?.filter(item=>item.page!==2)},item),undefined);
});
