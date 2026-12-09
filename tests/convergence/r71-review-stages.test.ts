import {test} from 'node:test';
import assert from 'node:assert/strict';
import {REVIEW_STAGES,reviewStageForAction,reviewStageForTask,reviewPacketForStage} from '../../app/lib/intelligence/owner-pilot/review-stages';
import type {ReviewTask,ReviewTaskPacket} from '../../app/lib/intelligence/owner-pilot/review-tasks';
const task=(kind:ReviewTask['kind'],n:number,status:ReviewTask['status']='needs-review'):ReviewTask=>({id:`task-${n}`,fingerprint:String(n).repeat(64),kind,status,priority:'review',title:kind,found:'Evidence',reason:'Review',how:['Check'],sourceId:'source',sourceHash:'a'.repeat(64),evidence:[],actions:[]});
test('overview and optional review views retain direct native-action routing',()=>{
 assert.deepEqual(REVIEW_STAGES.map(s=>s.label),['Overview','Calibration','Roof plan','3D roof','Materials','Quotation']);
 assert.equal(reviewStageForAction('calibrate'),'calibration');assert.equal(reviewStageForAction('inspect_plan'),'plan');assert.equal(reviewStageForAction('inspect_3d'),'model');assert.equal(reviewStageForAction('choose_component'),'materials');assert.equal(reviewStageForAction('review_estimate'),'quote');assert.equal(reviewStageForAction('acknowledge_check'),null);
 assert.equal(reviewStageForTask({...task('geometry',1),actions:[{id:'3d',kind:'inspect_3d',label:'Inspect'}]}),'model');
});
test('filtered review preserves original task/packet fingerprints and global holds; navigation grants no authority',()=>{
 const tasks=[task('calibration',1,'held'),task('geometry',2),task('component',3,'resolved'),task('estimate',4)],packet:ReviewTaskPacket={version:1,jobId:'job',revision:7,actorId:'actor',sourceFingerprint:'a'.repeat(64),fingerprint:'b'.repeat(64),tasks,counts:{held:1,needsReview:2,resolved:1},commercialAuthorized:false};
 const before=JSON.stringify(packet),materials=reviewPacketForStage(packet,'materials')!;
 assert.equal(materials.fingerprint,packet.fingerprint);assert.equal(materials.tasks[0],tasks[2]);assert.deepEqual(materials.counts,{held:0,needsReview:0,resolved:1});assert.equal(materials.commercialAuthorized,false);assert.equal(JSON.stringify(packet),before);assert.equal(packet.tasks[0].status,'held');assert.equal(reviewPacketForStage(packet,'model')!.tasks.length,0);assert.equal(reviewPacketForStage(null,'plan'),null);
});
