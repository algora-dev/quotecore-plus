import {test} from 'node:test';
import assert from 'node:assert/strict';
import {blocksEstimateApproval,buildJobReadiness,isRoutineEstimateReview,type JobReadinessInput} from '../../app/lib/intelligence/owner-pilot/job-readiness';
import {parseQuoteCompletionIntent,isCurrentReviewedCompletion,validateCompletionRevision} from '../../app/lib/intelligence/owner-pilot/quote-completion-intent';
import {initialState,type State} from '../../app/lib/intelligence/owner-pilot/core';
import type {ReviewTask,ReviewTaskPacket} from '../../app/lib/intelligence/owner-pilot/review-tasks';
const h='a'.repeat(64),actor='11111111-1111-4111-8111-111111111111',id='22222222-2222-4222-8222-222222222222';
const task=(id:string,status:ReviewTask['status']='needs-review',priority:ReviewTask['priority']='review',kind:ReviewTask['kind']='business'):ReviewTask=>({id,status,priority,kind,fingerprint:h,title:'Check the source',found:'Native evidence',reason:'Check applies to this job',how:['Inspect the source.'],sourceId:'source',sourceHash:h,evidence:[],actions:[{id:'inspect_plan',kind:'inspect_plan',label:'Inspect plan'}]});
const packet=(tasks:ReviewTask[]=[],revision=4):ReviewTaskPacket=>({version:1,jobId:id,revision,actorId:actor,sourceFingerprint:h,fingerprint:'b'.repeat(64),tasks,counts:{held:tasks.filter(t=>t.status==='held').length,needsReview:tasks.filter(t=>t.status==='needs-review').length,resolved:tasks.filter(t=>t.status==='resolved').length},commercialAuthorized:false});
const ready=():JobReadinessInput=>({revision:4,packet:packet(),agentCurrent:true,agentStage:'review',processing:'review',hasCandidate:true,hasPrice:true,scaleReady:true,provisional:false,primaryActive:true});
test('ready job requires current native preparation and has no visit checklist',()=>{
 const input=ready(),before=JSON.stringify(input),result=buildJobReadiness(input);
 assert.equal(result.status,'ready');assert.equal(result.canPrepareEstimate,true);assert.equal(result.missingPreparation.length,0);assert.equal(JSON.stringify(input),before);assert.equal('visited' in result,false);
});
test('routine final estimate review is the next action rather than an outstanding warning',()=>{
 const input=ready();input.packet=packet([task('estimate:review','needs-review','review','estimate')]);
 assert.equal(buildJobReadiness(input).status,'ready');assert.equal(buildJobReadiness(input).suggested.length,0);
 for(const variant of [task('estimate:stale','held','blocker','estimate'),task('estimate:review','held','blocker','estimate'),task('estimate:review','needs-review','review','calibration')])assert.equal(isRoutineEstimateReview(variant),false);
});
test('real native blockers and suggested business checks stay distinct and retain exact remedies',()=>{
 const input=ready(),held=task('calibration:current','held','blocker','calibration'),suggestion=task('business:disposal'),done=task('business:roofing','resolved');input.packet=packet([suggestion,held,done]);
 const result=buildJobReadiness(input);assert.equal(result.status,'needs-input');assert.equal(result.canPrepareEstimate,false);assert.equal(result.required[0],held);assert.equal(result.suggested[0],suggestion);assert.equal(result.recorded[0],done);
 input.packet=packet([suggestion,done]);assert.equal(buildJobReadiness(input).status,'review-suggested');assert.equal(buildJobReadiness(input).canPrepareEstimate,true);
});
test('unproven scope stays accessible while only explicit scope and technical blockers lead review',()=>{
 const scope=Array.from({length:15},(_,i)=>task('quantity:'+i,'held','blocker','geometry'));
 const input={...ready(),packet:packet(scope)};
 const draft=buildJobReadiness(input);
 assert.equal(draft.canPrepareEstimate,true);
 assert.equal(draft.partialDraft,true);
 assert.equal(blocksEstimateApproval(scope[0]),false);
 assert.deepEqual(draft.required,[]);
 assert.deepEqual(draft.scopeChecks,scope);
 const included={...scope[0],explicitScope:true as const};
 const pitch=task('geometry:pitch','held','blocker','geometry');
 const review=buildJobReadiness({...input,packet:packet([included,...scope.slice(1),pitch])});
 assert.deepEqual(review.required,[included,pitch]);
 assert.equal(review.scopeChecks?.length,14);
 assert.equal(review.canPrepareEstimate,false);
 assert.equal(blocksEstimateApproval({...included,status:'needs-review'}),true);
 assert.equal(blocksEstimateApproval({...included,status:'resolved'}),false);
});
test('stale packets and unfinished or provisional preparations cannot announce readiness',()=>{
 for(const change of [{packet:packet([],3)},{packet:null},{agentCurrent:false},{agentStage:'audit'},{hasCandidate:false},{scaleReady:false},{provisional:true},{primaryActive:false}]){
  const result=buildJobReadiness({...ready(),...change});assert.equal(result.status,'needs-input',JSON.stringify(change));assert.equal(result.canPrepareEstimate,false);assert.ok(result.missingPreparation.length);
 }
});
test('pricing stays optional for a current editable draft while technical and stale-estimate holds remain actionable',()=>{
 const input={...ready(),hasPrice:false};
 const unpriced=buildJobReadiness(input);
 assert.equal(unpriced.status,'review-suggested');
 assert.equal(unpriced.canPrepareEstimate,false);
 assert.equal(unpriced.pricingNotice,true);
 assert.deepEqual(unpriced.missingPreparation,[]);
 const product=task('component:fascia','held','blocker','component');
 const estimate=buildJobReadiness({...input,packet:packet([product])});
 assert.equal(estimate.canPrepareEstimate,false);
 assert.equal(estimate.pricingNotice,false);
 assert.deepEqual(estimate.required,[]);
 assert.deepEqual(estimate.suggested,[product]);
 const stale=task('estimate:stale','held','blocker','component');
 const pitch=task('geometry:pitch','held','blocker','geometry');
 const held=buildJobReadiness({...input,packet:packet([product,stale,pitch])});
 assert.equal(held.status,'needs-input');
 assert.deepEqual(held.required,[stale,pitch]);
 assert.deepEqual(held.suggested,[product]);
});
test('running and paused work keep findings without changing their status',()=>{
 const held=task('geometry:pitch','held','blocker','geometry'),input={...ready(),packet:packet([held]),processing:'running' as const},before=JSON.stringify(input);
 assert.equal(buildJobReadiness(input).status,'preparing');assert.equal(buildJobReadiness(input).required[0],held);assert.equal(JSON.stringify(input),before);
 assert.equal(buildJobReadiness({...ready(),agentStage:'cost',processing:'paused'}).title,'Preparation is paused');
});
const intent=(revision=4)=>parseQuoteCompletionIntent({action:'roof-cost-complete',revision,source:'pdf',fingerprint:h,approved:true});
const reviewed=()=>({id,revision:5,state:{...initialState('Review fixture','Roof covering'),agentRoofReview:{} as NonNullable<State['agentRoofReview']>,roofCostReview:{fingerprint:h,source:'pdf' as const,sourceFingerprint:h,sourceHash:h,jobRevision:4,collectionRevision:h,selections:[],actor,at:'2026-12-05T00:00:00.000Z'}}});
test('completion requires explicit exact review fields; no arbitrary quote, template or commercial write fields',()=>{
 assert.equal(intent().approved,true);
 for(const mutation of [{approved:false},{fingerprint:'x'},{revision:0},{revision:'4'},{source:'other'},{quoteId:id},{templateId:id},{send:true},{action:'roof-cost-agent-confirm'}])assert.throws(()=>parseQuoteCompletionIntent({action:'roof-cost-complete',revision:4,source:'pdf',fingerprint:h,approved:true,...mutation}));
});
test('new completion requires its exact current revision and does not imply a saved review',()=>{
 const job={id,revision:4,state:initialState('Fixture','Roof')};assert.equal(validateCompletionRevision(job,actor,intent()),false);assert.throws(()=>validateCompletionRevision({...job,revision:5},actor,intent()));
});
test('a lost response can resume only the exact immediately committed review',()=>{
 const job=reviewed();assert.equal(isCurrentReviewedCompletion(job,actor,intent(4)),true);assert.equal(isCurrentReviewedCompletion(job,actor,intent(5)),true);assert.equal(validateCompletionRevision(job,actor,intent(4)),true);
 assert.equal(isCurrentReviewedCompletion(job,actor,intent(3)),false);assert.equal(isCurrentReviewedCompletion({...job,revision:6},actor,intent(4)),false);assert.equal(isCurrentReviewedCompletion(job,'another-user',intent()),false);
 for(const change of [{fingerprint:'b'.repeat(64)},{source:'scan'},{approved:false}])assert.equal(isCurrentReviewedCompletion(job,actor,{...intent(),...change}),false);
 const revoked=reviewed();revoked.state.roofCostReview={...revoked.state.roofCostReview,revokedAt:'2026-12-05T01:00:00Z'} as typeof revoked.state.roofCostReview;assert.equal(isCurrentReviewedCompletion(revoked,actor,intent()),false);
 const noAgent={...job,state:{...job.state,agentRoofReview:undefined}};assert.equal(isCurrentReviewedCompletion(noAgent,actor,intent()),false);
});
