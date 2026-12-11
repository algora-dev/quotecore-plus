/** Native preparation regression. Every source, account, product and price is
 * synthetic; no provider call, real owner approval or database write occurs. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initialState,type State} from '../../app/lib/intelligence/owner-pilot/core';
import {provisionalCalibration} from '../../app/lib/intelligence/owner-pilot/agent-calibration';
import {buildReviewTasks} from '../../app/lib/intelligence/owner-pilot/review-tasks';
import type {PdfPaths} from '../../app/lib/intelligence/structured-geometry/pdf-evidence';
import {proposalRequirementsRoof} from '../../app/lib/intelligence/roofing/proposal-requirements';
import {agentGeometryFingerprint} from '../../app/lib/intelligence/roofing/agent-review';
import {scopeText,requestedRequirements} from '../../app/lib/intelligence/roofing/intake-scope';
import {requirementReview,appendScopeDecision,appendRequestedScopeBatch,REQUIREMENTS_VERSION} from '../../app/lib/intelligence/roofing/requirements';
import {prepareProposalCosts,costOptionsForRoof,type CostJob,type CostLibrary} from '../../app/lib/intelligence/roofing/native-cost-review';
import {classifyRoofComponent} from '../../app/lib/intelligence/roofing/component-vocabulary';
import {digest} from '../../app/lib/intelligence/policy/approval';

const hash='a'.repeat(64),company='11111111-1111-4111-8111-111111111111',user='22222222-2222-4222-8222-222222222222';
const collection='33333333-3333-4333-8333-333333333333',cover='44444444-4444-4444-8444-444444444444',underlay='55555555-5555-4555-8555-555555555555',insulation='66666666-6666-4666-8666-666666666666';
function fixture():CostJob{
 const document:PdfPaths={schemaVersion:1,sourceHash:hash,page:1,width:300,height:300,paths:[],candidateCount:0,omitted:{},engine:'Synthetic insulation allocation regression',truncated:false,roofProposal:{reviewRequired:true,outline:[[0,0],[100,0],[100,100],[0,100]],outlineRefs:['synthetic-outline'],lines:[{a:[50,0],b:[50,100],refs:['synthetic-ridge'],connected:true,preferred:true}],faces:[[[0,0],[50,0],[50,100],[0,100]],[[50,0],[100,0],[100,100],[50,100]]],fallEvidence:[{face:0,pitch:25,downhill:180,shaftRef:'a',headRef:'b',labelPoint:[20,20]},{face:1,pitch:25,downhill:0,shaftRef:'c',headRef:'d',labelPoint:[80,20]}]}};
 const state:State={...initialState('Synthetic insulation coverage',scopeText(['covering','underlay','insulation'],'')),source:{name:'synthetic.pdf',hash,bytes:1},dossier:{schemaVersion:1,sourceHash:hash,pageCount:1,truncated:false,engine:'Synthetic drawing evidence',pages:[{page:1,status:'text',roles:['roof-plan','pitch'],hits:[{kind:'pitch',line:1,excerpt:'Roof pitch 25 degrees',degrees:[25]}]}]},pdfNativePage:1,pdfEvidence:{document,agentCalibration:provisionalCalibration(document)},estimatingAgent:{version:1,sourceHash:hash,mode:'agent',stage:'cost',page:1,tried:[1],group:null,receipts:[],message:'Synthetic preparation',revision:1}};
 return {id:'77777777-7777-4777-8777-777777777777',revision:1,state};
}
function component(id:string,name:string,extra:Record<string,unknown>={}){return {id,company_id:company,collection_id:collection,name,component_type:'main',measurement_type:'area',is_active:true,is_system:false,pricing_setup_practice:false,sold_by:'area',default_material_rate:12,default_labour_rate:8,default_waste_type:'none',default_waste_percent:0,default_waste_fixed:0,default_pitch_type:'rafter',pricing_strategy:'per_unit',...extra};}
function library(extra:Record<string,unknown>={}):CostLibrary{return {currency:'NZD',collection:{id:collection,company_id:company,name:'Synthetic default',is_bootstrap:true,currency:'NZD'},rows:[component(cover,'Roof covering'),component(underlay,'Underlay'),component(insulation,'Ceiling insulation',extra)]};}
function verifyPrepared(job:CostJob,lib:CostLibrary){
 const before=JSON.stringify(job),prepared=prepareProposalCosts(company,user,job,lib);
 assert.deepEqual(prepared.estimate!.lines.map(l=>l.requirement),['covering','underlay']);
 assert(prepared.estimate!.lines.every(l=>l.physical.basis==='gross-surface'&&l.nativeQuantity>0&&l.materialCost>0));
 assert.equal(prepared.selections.some(s=>s.requirement==='insulation'),false);
 assert.equal(prepared.componentOptions.some(o=>o.requirement==='insulation'),false);
 assert(prepared.held.some(h=>h.requirement==='insulation'&&/separately measured coverage/.test(h.reason)));
 const requirement=prepared.requirements.find(r=>r.id==='insulation')!;
 assert.equal(requirement.quantity,null);assert.equal(requirement.observedQuantity,null);
 assert.match(requirement.reason,/separately measured coverage, layer count and system basis/);
 assert.equal(prepared.commercialAuthorized,false);assert.equal(JSON.stringify(job),before);
 return prepared;
}

test('requirement projection keeps covering, underlay and labour area while insulation has no substituted roof quantity',()=>{
 const job=fixture(),roof=proposalRequirementsRoof(job.state)!,rows=requirementReview(roof);
 const gross=roof.quantities.find(q=>q.basis==='gross-surface')!;assert(gross.value!>0);
 for(const id of ['covering','underlay','labour'])assert.deepEqual(rows.find(r=>r.id===id)!.quantity,gross);
 const row=rows.find(r=>r.id==='insulation')!;assert.equal(row.state,'unresolved');assert.equal(row.quantity,null);assert.equal(row.observedQuantity,null);
 assert.match(row.reason,/ceiling or roof plane/);assert.equal(REQUIREMENTS_VERSION,4);assert.deepEqual(rows.find(r=>r.id==='fixings')!.quantity,gross);assert.match(rows.find(r=>r.id==='fixings')!.reason,/not a screw count/);
});

test('actual native preparation prices covering and underlay while insulation remains a local coverage hold',()=>{
 verifyPrepared(fixture(),library());
});

test('component names, call names, native slots and concept mappings identify a product but cannot establish insulation coverage',()=>{
 for(const extra of [{name:'Insulation'},{name:'Roof plane insulation'},{name:'Thermal product',assistant_call_name:'Insulation'},{name:'Thermal product',takeoff_slot:'insulation'}]){
  const lib=library(extra);assert.equal(classifyRoofComponent(lib.rows[2]).requirement,'insulation');verifyPrepared(fixture(),lib);
 }
 const lib=library({name:'Thermal product'});lib.metadata={available:true,concepts:[{key:'custom_thermal',displayName:'Insulation',aliases:['thermal layer'],behavior:'underlay',builtin:false}],assignments:[{id:insulation,collectionId:collection,conceptKey:'custom_thermal'}]};
 assert.equal(classifyRoofComponent(lib.rows[2],lib.metadata).explicit,true);verifyPrepared(fixture(),lib);
});

test('printed schedule observations remain source evidence and do not become a single automatic insulation quantity',()=>{
 const job=fixture();job.state.dossier={schemaVersion:1,sourceHash:hash,pageCount:1,truncated:false,engine:'Synthetic source notes',pages:[{page:1,status:'text',roles:['roof-plan','components'],hits:[{kind:'components',line:1,excerpt:'Main insulated ceiling area: 10 m2, 2 layers R3.6. Perimeter insulation: 2 m2 R3.4. Garage excluded.',degrees:[]}]}]};
 const before=JSON.stringify(job.state.dossier);verifyPrepared(job,library());assert.equal(JSON.stringify(job.state.dossier),before);
});

test('synthetic owner scope approval and a retained product choice cannot stand in for a measured coverage basis',()=>{
 const job=fixture(),roof={...proposalRequirementsRoof(job.state)!,inputFingerprint:agentGeometryFingerprint(job.state)},lib=library();
 job.state.roofScopeHistory=appendScopeDecision(roof,[],{requirement:'insulation',applicability:'applicable',reason:'Synthetic scope approval only',fingerprint:roof.inputFingerprint,approved:true},user,1,'2026-12-04T00:00:00Z');
 job.state.estimatingAgent!.componentSelections=[{requirement:'insulation',libraryId:insulation,libraryRevision:digest(lib.rows[2]),reason:'Synthetic owner product choice only',origin:'owner'}];
 const prepared=verifyPrepared(job,lib);assert.equal(prepared.requirements.find(r=>r.id==='insulation')!.applicability,'applicable');
 const options=costOptionsForRoof(company,job,roof,lib,undefined,requestedRequirements(job.state.scope));
 assert.equal(options.requirements.some(r=>r.id==='insulation'),false);
});

test('approved company product mapping cannot restore a missing insulation measurement',()=>{
 const job=fixture(),lib=library(),roof=proposalRequirementsRoof(job.state)!;
 const methods={active:[{ref:{id:'88888888-8888-4888-8888-888888888888',revision:'b'.repeat(64)},settings:{schemaVersion:1 as const,requirement:'insulation' as const,libraryId:insulation,libraryRevision:digest(lib.rows[2]),collectionRevision:digest(lib.collection),currency:lib.currency,applicability:'Synthetic reusable product mapping',source:{jobId:job.id,jobRevision:1,sourceHash:hash,sourceFingerprint:roof.inputFingerprint,costFingerprint:'c'.repeat(64)}},actor:user,atMs:1}],conflicts:[],revision:'d'.repeat(64)};
 const prepared=prepareProposalCosts(company,user,job,lib,methods);
 assert.deepEqual(prepared.estimate!.lines.map(l=>l.requirement),['covering','underlay']);assert.equal(prepared.selections.some(s=>s.requirement==='insulation'),false);
 assert(prepared.held.some(h=>h.requirement==='insulation'));
});

test('batch scope confirmation cannot classify unmeasured insulation as a measured item and explicit exclusion stays excluded',()=>{
 const job=fixture(),roof=proposalRequirementsRoof(job.state)!,requested=requestedRequirements(job.state.scope);
 assert.throws(()=>appendRequestedScopeBatch(roof,[],{approved:true,fingerprint:roof.inputFingerprint,requirements:['insulation']},requested,user,1,'2026-12-04T00:00:00Z'),/current measured/);
 const history=appendScopeDecision(roof,[],{requirement:'insulation',applicability:'excluded',reason:'Synthetic exclusion',fingerprint:roof.inputFingerprint,approved:true},user,1,'2026-12-04T00:00:00Z');
 const row=requirementReview(roof,history).find(r=>r.id==='insulation')!;assert.equal(row.state,'excluded');assert.equal(row.quantity,null);assert.match(row.reason,/Explicit job scope exclusion/);
});

test('guided review retains priced roof work and a distinct actionable insulation coverage task',()=>{
 const job=fixture(),lib=library(),prepared=verifyPrepared(job,lib),roof=proposalRequirementsRoof(job.state)!;
 job.state.estimatingAgent={...job.state.estimatingAgent!,stage:'review',prepared};
 const packet=buildReviewTasks({state:job.state,jobId:job.id,revision:job.revision,actorId:user,roof});
 const insulationTask=packet.tasks.find(t=>t.id==='quantity:insulation')!;
 assert(insulationTask);assert.equal(insulationTask.title,'Check insulation coverage and layers');assert.match(insulationTask.found,/separately measured coverage/);
 assert(insulationTask.how.some(s=>/existing native takeoff/.test(s)));assert.equal(insulationTask.actions.some(a=>a.kind==='edit_geometry'),false);
 assert.equal(packet.tasks.some(t=>t.id==='component:insulation'),false);
 assert.equal(packet.tasks.some(t=>t.id==='quantity:covering'||t.id==='quantity:underlay'),false);
 assert(packet.tasks.some(t=>t.id==='estimate:review'&&/2 priced candidate items/.test(t.found)));
});

test('missing roof pitch cannot hide the independent insulation coverage task or imply that pitch will solve it',()=>{
 const job=fixture();job.state.pdfEvidence!.document.roofProposal!.fallEvidence=[];
 job.state.dossier!.pages[0].hits=[];
 const roof=proposalRequirementsRoof(job.state)!;assert(roof.faces.some(f=>f.pitch===null));
 const prepared=prepareProposalCosts(company,user,job,library());job.state.estimatingAgent={...job.state.estimatingAgent!,stage:'review',prepared};
 const packet=buildReviewTasks({state:job.state,jobId:job.id,revision:job.revision,actorId:user,roof});
 const pitch=packet.tasks.find(t=>t.id==='geometry:pitch')!;assert(pitch);assert.doesNotMatch(JSON.stringify(pitch),/insulation/i);
 assert(packet.tasks.some(t=>t.id==='quantity:insulation'&&/coverage/.test(t.found)));
});
