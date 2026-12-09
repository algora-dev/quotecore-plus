import {test} from 'node:test';
import assert from 'node:assert/strict';
import {nativeDraftCommand,type NativeDraftAction,type NativeDraftFields} from '../../app/lib/intelligence/owner-pilot/native-draft-command';
import {parseQuoteCompletionIntent,isCurrentReviewedCompletion} from '../../app/lib/intelligence/owner-pilot/quote-completion-intent';
import {executeCostReview,type CostJob} from '../../app/lib/intelligence/roofing/native-cost-review';
import {scopeText} from '../../app/lib/intelligence/roofing/intake-scope';
import {materialState,componentId} from './r71-material-review-support';
import type {State} from '../../app/lib/intelligence/owner-pilot/core';
const company='10000000-0000-4000-8000-000000000001',user='20000000-0000-4000-8000-000000000001',collection='30000000-0000-4000-8000-000000000001',jobId='60000000-0000-4000-8000-000000000001',now=Date.UTC(2026,11,5,12);
function harness(){
 const state=materialState();state.scope=scopeText(['covering'],'Native command contract fixture');state.estimatingAgent={...state.estimatingAgent!,reviewPreparedAt:new Date(now).toISOString()};
 let job:CostJob={id:jobId,revision:1,state},writes=0;
 const library={currency:'NZD',collection:{id:collection,company_id:company,name:'Fixture',is_bootstrap:true,currency:'NZD'},rows:[{id:componentId,company_id:company,collection_id:collection,name:'Roof covering',component_type:'main',measurement_type:'area',is_active:true,is_system:false,pricing_setup_practice:false,sold_by:'area',default_material_rate:12,default_labour_rate:8,default_waste_type:'none',default_waste_percent:0,default_waste_fixed:0,default_pitch_type:'none',pricing_strategy:'per_unit'}]};
 const ports={authorize:async()=>{},read:async()=>job,readLibrary:async()=>library,cas:async(previous:CostJob,state:State)=>{assert.equal(previous.revision,job.revision);writes++;job={...job,revision:job.revision+1,state};return job;}};
 const command=(action:NativeDraftAction,fields:NativeDraftFields={})=>nativeDraftCommand({id:job.id,revision:job.revision,source:'model'},action,fields);
 return {ports,command,job:()=>job,writes:()=>writes};
}
const withoutId=(value:Record<string,unknown>)=>{const {id,...body}=value;assert.equal(id,jobId);return body;};
test('retained panel preview reaches the actual native cost parser without a source-field rejection or write',async()=>{
 const h=harness(),command=h.command('roof-cost-agent-preview');
 const result=await executeCostReview(company,user,withoutId(command),h.ports,now);
 assert.ok('agentReviewPreview' in result&&result.agentReviewPreview?.lines.length===1);
 assert.equal(h.writes(),0);assert.equal(h.job().revision,1);assert.equal('source' in command,false);
});
test('a saved native review is read at its original fingerprint and remains a terminal completion retry',async()=>{
 const h=harness(),preview=await executeCostReview(company,user,withoutId(h.command('roof-cost-agent-preview')),h.ports,now);
 assert.ok('agentReviewPreview' in preview&&preview.agentReviewPreview);
 await executeCostReview(company,user,{action:'roof-cost-agent-confirm',revision:1,fingerprint:preview.agentReviewPreview.fingerprint,approved:true},h.ports,now+1000);
 const saved=await executeCostReview(company,user,withoutId(h.command('roof-cost-read-reviewed')),h.ports,now+2000);
 assert.ok('preview' in saved&&saved.preview);assert.equal(saved.preview.fingerprint,preview.agentReviewPreview.fingerprint);
 const intent=parseQuoteCompletionIntent(withoutId(h.command('roof-cost-complete',{fingerprint:saved.preview.fingerprint,approved:true})));
 assert.equal(isCurrentReviewedCompletion(h.job(),user,intent),true);assert.equal(h.writes(),1);assert.equal(h.job().revision,2);
});
test('manual workspace command is independent of unavailable measurement source and cannot carry accidental pricing approval',()=>{
 const h=harness(),before=JSON.stringify(h.job());
 const command=nativeDraftCommand({id:jobId,revision:1,source:null},'native-workspace-open');
 assert.deepEqual(command,{action:'native-workspace-open',id:jobId,revision:1});assert.equal(JSON.stringify(h.job()),before);
 assert.throws(()=>nativeDraftCommand({id:jobId,revision:1,source:'model'},'native-workspace-open',{approved:true}));
});
test('shared retained-panel adapter refuses payload injection and incomplete confirmation before dispatch',()=>{
 const context={id:jobId,revision:1,source:'model'};
 for(const action of ['roof-cost-agent-preview','roof-cost-read-reviewed','native-workspace-open'] as const){
  assert.throws(()=>nativeDraftCommand(context,action,{source:'pdf'} as NativeDraftFields));
  assert.throws(()=>nativeDraftCommand(context,action,{fingerprint:'a'.repeat(64),approved:true}));
 }
 for(const fields of [{},{fingerprint:'a'.repeat(64)},{approved:true},{fingerprint:'invalid',approved:true},{fingerprint:'a'.repeat(64),approved:false},{fingerprint:'a'.repeat(64),approved:true,quoteId:jobId}])assert.throws(()=>nativeDraftCommand(context,'roof-cost-complete',fields as NativeDraftFields));
 assert.throws(()=>nativeDraftCommand({...context,source:'other'},'roof-cost-complete',{fingerprint:'a'.repeat(64),approved:true}));
 assert.throws(()=>nativeDraftCommand({...context,id:'other'},'roof-cost-agent-preview'));
 assert.throws(()=>nativeDraftCommand({...context,revision:0},'roof-cost-agent-preview'));
});
