/** No service calls: native product preparation is exercised with current
 * approved business-rule snapshots and retained choice provenance. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {initialState,type State} from '../../app/lib/intelligence/owner-pilot/core';
import {parseDossier} from '../../app/lib/intelligence/structured-geometry/roof-recognition';
import {parsePdfPaths} from '../../app/lib/intelligence/structured-geometry/pdf-evidence';
import {scopeText} from '../../app/lib/intelligence/roofing/intake-scope';
import {prepareProposalCosts,executeCostReview,type CostJob,type CostLibrary} from '../../app/lib/intelligence/roofing/native-cost-review';
import {ownerCalibration,provisionalCalibration,applyChoice,validateChoice,nativeChoice,type EstimatingAgent} from '../../app/lib/intelligence/owner-pilot/estimating-agent';
import {makeBusinessPreference,prepareBusinessMemory,type BusinessPreference} from '../../app/lib/intelligence/owner-pilot/business-memory';
import {restoredAgentRoof} from '../../app/lib/intelligence/roofing/agent-review';
import {canonicalRoof} from '../../app/lib/intelligence/roofing/canonical-review';
import {digest} from '../../app/lib/intelligence/policy/approval';
import {beginAgent} from '../../app/lib/intelligence/owner-pilot/agent-intake';
const fixtures=process.env.QC_PLAN_REVIEW_FIXTURES!;
const company='11111111-1111-4111-8111-111111111111',user='22222222-2222-4222-8222-222222222222',collection='33333333-3333-4333-8333-333333333333';
const ids=['44444444-4444-4444-8444-444444444444','55555555-5555-4555-8555-555555555555','66666666-6666-4666-8666-666666666666'];
const now=Date.UTC(2026,11,4);
function fixture(scope=['covering']):CostJob{
 const raw=JSON.parse(readFileSync(join(fixtures,'hip-paths.json'),'utf8')),dr=JSON.parse(readFileSync(join(fixtures,'hip-dossier.json'),'utf8'));
 const p=parsePdfPaths(raw,raw.sourceHash,1),d=parseDossier(dr,raw.sourceHash);
 const a:EstimatingAgent={version:1,sourceHash:p.sourceHash,mode:'agent',stage:'assess',page:1,tried:[1],group:null,receipts:[],message:'test',revision:1};
 const state:State={...initialState('Synthetic hip',scopeText(scope as Parameters<typeof scopeText>[0],'')),source:{hash:p.sourceHash,name:'synthetic.pdf',bytes:1},dossier:d,pdfNativePage:1,pdfEvidence:{document:p,agentCalibration:ownerCalibration(p,{sourceHash:p.sourceHash,page:1,confirmed:true,method:'owner-scale',denominator:72/.0254/100})},estimatingAgent:a};
 const selected=applyChoice(a,nativeChoice(state,a));
 return {id:'77777777-7777-4777-8777-777777777777',revision:1,state:{...state,estimatingAgent:{...selected,stage:'cost'}}};
}
function component(id:string,name:string,extra:Record<string,unknown>={}){return {id,company_id:company,collection_id:collection,name,component_type:'main',measurement_type:'area',is_active:true,is_system:false,pricing_setup_practice:false,sold_by:'area',default_material_rate:12,default_labour_rate:8,default_waste_type:'none',default_waste_percent:0,default_waste_fixed:0,default_pitch_type:'rafter',pricing_strategy:'per_unit',...extra};}
function library(rows=[component(ids[0],'Longrun steel A'),component(ids[1],'Longrun steel B')]):CostLibrary{return {currency:'NZD',collection:{id:collection,company_id:company,name:'Default',is_bootstrap:true,currency:'NZD'},rows};}
function remembered(lib:CostLibrary,preferences:BusinessPreference[]){
 const rows=preferences.map((p,i)=>({record:makeBusinessPreference(company,user,`88888888-8888-4888-8888-${String(i+1).padStart(12,'0')}`,p,'company',now),revokedAt:null}));
 return {...lib,businessMemory:prepareBusinessMemory(rows,{companyId:company,userId:user,nowMs:now})};
}
function preference(lib:CostLibrary,index:number):BusinessPreference{return {kind:'component',requirement:'covering',libraryId:String(lib.rows[index].id),libraryRevision:digest(lib.rows[index]),collectionId:collection,collectionRevision:digest(lib.collection),currency:lib.currency,profileFamily:null};}

function chosen(job:CostJob,lib:CostLibrary,origin?:'owner'|'agent',memoryRevision?:string):CostJob{
 const selection={requirement:'covering',libraryId:ids[0],libraryRevision:digest(lib.rows[0]),reason:'Retained product choice for this job.',...(origin?{origin}:{}),...(memoryRevision?{memoryRevision}:{})};
 return {...job,state:{...job.state,estimatingAgent:{...job.state.estimatingAgent!,componentSelections:[selection]}}};
}
function revise(){const base=library(),old=remembered(base,[preference(base,0)]),current=remembered(base,[preference(base,1)]);assert.notEqual(old.businessMemory.revision,current.businessMemory.revision);return {base,old,current};}

test('a new approved business product replaces an old automated choice through current native preparation',()=>{
 const {old,current}=revise(),job=chosen(fixture(),old,'agent',old.businessMemory.revision),before=JSON.stringify(job);
 const prepared=prepareProposalCosts(company,user,job,current);
 assert.equal(prepared.estimate!.lines[0].componentId,ids[1]);assert.equal(prepared.selections[0].libraryRevision,digest(current.rows[1]));
 assert.equal(prepared.businessMemoryRevision,current.businessMemory.revision);assert.equal(prepared.componentChoiceNotices?.[0].code,'automated-choice-refreshed');
 assert.equal(JSON.stringify(job),before);assert.equal(job.state.estimatingAgent!.componentSelections![0].memoryRevision,old.businessMemory.revision);
 assert.equal(prepared.commercialAuthorized,false);
});

test('revoking guidance invalidates its old automated product without hiding that product from fresh compatible choices',()=>{
 const {base,old}=revise(),current=remembered(base,[]),job=chosen(fixture(),old,'agent',old.businessMemory.revision);
 const prepared=prepareProposalCosts(company,user,job,current);
 assert.equal(prepared.estimate,null);assert.deepEqual(prepared.componentOptions.find(o=>o.requirement==='covering')!.items.map(i=>i.id),[ids[0],ids[1]]);
 assert.equal(prepared.componentChoiceNotices?.[0].code,'automated-choice-refreshed');assert.equal(prepared.reconfirmComponentRequirements,undefined);
});

test('an automated choice under the same current memory revision is reused with native prices',()=>{
 const lib=remembered(library(),[]),job=chosen(fixture(),lib,'agent',lib.businessMemory.revision),prepared=prepareProposalCosts(company,user,job,lib);
 assert.equal(prepared.estimate!.lines[0].componentId,ids[0]);assert.equal(prepared.componentChoiceNotices,undefined);assert.equal(prepared.reconfirmComponentRequirements,undefined);
 assert.equal(prepared.estimate!.lines[0].materialRate,12);
});

test('an explicit owner product survives changed business guidance and records the differing current preference',()=>{
 const {old,current}=revise(),job=chosen(fixture(),old,'owner',old.businessMemory.revision),before=JSON.stringify(job),prepared=prepareProposalCosts(company,user,job,current);
 assert.equal(prepared.estimate!.lines[0].componentId,ids[0]);assert.equal(prepared.componentChoiceNotices?.[0].code,'owner-choice-differs');
 assert.match(prepared.componentChoiceNotices![0].reason,/explicit owner choice.*differs/i);assert.equal(prepared.held.some(h=>h.requirement==='covering'),false);
 assert.equal(JSON.stringify(job),before);assert.equal(prepared.businessMemoryRevision,current.businessMemory.revision);
});

test('owner intent never bypasses changed native component revisions or invalid rates',()=>{
 const {old,current}=revise(),job=chosen(fixture(),old,'owner',old.businessMemory.revision),changed={...current,rows:current.rows.map((r,i)=>i===0?{...r,default_material_rate:99}:r)};
 const prepared=prepareProposalCosts(company,user,job,changed);
 assert.equal(prepared.estimate,null);assert(prepared.held.some(h=>h.requirement==='covering'&&/stale/.test(h.reason)));
 assert(prepared.componentOptions.some(o=>o.items.some(i=>i.id===ids[0]&&i.revision===digest(changed.rows[0]))));
});

test('a valid explicit job product remains usable when the business preference conflicts, with visible guidance review',()=>{
 const base=library(),conflicted=remembered(base,[preference(base,0),preference(base,1)]),job=chosen(fixture(),base,'owner');
 const prepared=prepareProposalCosts(company,user,job,conflicted);
 assert.equal(prepared.estimate!.lines[0].componentId,ids[0]);assert(prepared.held.some(h=>h.requirement==='business-guidance'));
 assert.equal(prepared.componentChoiceNotices?.[0].code,'owner-choice-differs');assert.match(prepared.componentChoiceNotices![0].reason,/guidance needs review/);
});

test('unattributed legacy choices are preserved and held after memory changes rather than silently replaced or re-authorized',()=>{
 const {old,current}=revise();let job=chosen(fixture(),old);job.state.estimatingAgent!.componentSelectionMemoryRevision=old.businessMemory.revision;
 const original=JSON.stringify(job.state.estimatingAgent!.componentSelections);
 for(let pass=0;pass<3;pass++){
  const prepared=prepareProposalCosts(company,user,job,current);
  assert.equal(prepared.estimate,null);assert.deepEqual(prepared.reconfirmComponentRequirements,['covering']);assert(prepared.held.some(h=>/Confirm this job product/.test(h.reason)));
  assert.deepEqual(prepared.componentOptions.find(o=>o.requirement==='covering')!.items.map(i=>i.id),[ids[0],ids[1]]);
  job={...job,state:{...job.state,estimatingAgent:{...job.state.estimatingAgent!,prepared,componentOptions:prepared.componentOptions}}};
 }
 assert.equal(JSON.stringify(job.state.estimatingAgent!.componentSelections),original);assert.equal(job.state.estimatingAgent!.componentSelectionMemoryRevision,old.businessMemory.revision);
});

test('an unknown legacy memory binding cannot be laundered by the newly saved preparation revision',()=>{
 const {old,current}=revise();let job=chosen(fixture(),old);
 job.state.estimatingAgent!.prepared=prepareProposalCosts(company,user,fixture(),old);
 for(let pass=0;pass<3;pass++){
  const prepared=prepareProposalCosts(company,user,job,current);assert.equal(prepared.estimate,null);assert.deepEqual(prepared.reconfirmComponentRequirements,['covering']);
  job={...job,state:{...job.state,estimatingAgent:{...job.state.estimatingAgent!,prepared,componentOptions:prepared.componentOptions}}};
 }
 assert.equal(job.state.estimatingAgent!.componentSelections![0].origin,undefined);assert.equal(job.state.estimatingAgent!.componentSelections![0].memoryRevision,undefined);
});

test('a legacy choice with a stable matching guidance snapshot remains compatible until that snapshot changes',()=>{
 const {old}=revise(),job=chosen(fixture(),old);job.state.estimatingAgent!.componentSelectionMemoryRevision=old.businessMemory.revision;
 const prepared=prepareProposalCosts(company,user,job,old);assert.equal(prepared.estimate!.lines[0].componentId,ids[0]);assert.equal(prepared.reconfirmComponentRequirements,undefined);
});

test('restarting after an unknown legacy hold cannot adopt the newly prepared guidance revision as the old choice provenance',()=>{
 const {old,current}=revise();let job=chosen(fixture(),old);
 for(let pass=0;pass<3;pass++){
  const prepared=prepareProposalCosts(company,user,job,current);assert.deepEqual(prepared.reconfirmComponentRequirements,['covering']);
  job.state.estimatingAgent={...job.state.estimatingAgent!,prepared};
  job={...job,revision:job.revision+1,state:{...job.state,estimatingAgent:beginAgent(job.state,job.revision+1,'native')}};
  assert.equal(job.state.estimatingAgent!.componentSelectionMemoryRevision,undefined);assert.equal(job.state.estimatingAgent!.componentSelections![0].origin,undefined);
 }
 assert.equal(prepareProposalCosts(company,user,job,current).estimate,null);
});

test('provider tool arguments cannot forge owner origin or the approved memory revision',()=>{
 const job=fixture(),lib=remembered(library(),[]),prepared=prepareProposalCosts(company,user,job,lib),agent={...job.state.estimatingAgent!,stage:'audit' as const,prepared,componentOptions:prepared.componentOptions},option=prepared.componentOptions[0],item=option.items[0];
 const decision={tool:'choose_component',page:null,group:null,requirement:option.requirement,componentId:item.id,componentRevision:item.revision,reason:'Current product matches the roof.'};
 assert.throws(()=>validateChoice(job.state,agent,{...decision,origin:'owner'}),/Unsupported/);
 assert.throws(()=>validateChoice(job.state,agent,{...decision,memoryRevision:lib.businessMemory.revision}),/Unsupported/);
 assert.throws(()=>validateChoice(job.state,agent,{tool:'choose_components',page:null,group:null,reason:decision.reason,selections:[{requirement:option.requirement,libraryId:item.id,libraryRevision:item.revision,reason:decision.reason,origin:'owner'}]}),/Unexpected|Unsupported/);
});
