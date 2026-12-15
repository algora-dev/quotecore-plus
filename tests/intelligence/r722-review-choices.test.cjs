/** Current-source omission choices and advisory dismissals, with actual native
 * scope/pricing and dispatcher CAS. No provider, hosted DB or customer sends. */
require('../../tools/billing-p2/ts-runtime.cjs');
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),Module=require('node:module');
const load=Module._load;
Module._load=function(name,...args){if(name==='server-only')return {};const value=load.call(this,name,...args);return name==='react'?{...value,cache:value.cache??(fn=>fn)}:value;};
const {execute}=require('../../app/lib/intelligence/owner-pilot/server.ts');
Module._load=load;
const {initialState}=require('../../app/lib/intelligence/owner-pilot/core.ts');
const {agentScopeCandidateRoof,prepareAgentScopeDecisions}=require('../../app/lib/intelligence/owner-pilot/agent-scope.ts');
const {agentGeometryFingerprint,prepareAgentRoofReview}=require('../../app/lib/intelligence/roofing/agent-review.ts');
const {prepareProposalCosts,executeCostReview}=require('../../app/lib/intelligence/roofing/native-cost-review.ts');
const {buildReviewTasks,prepareReviewScopeAction,recordReviewTaskResolution,parseReviewTaskResolution}=require('../../app/lib/intelligence/owner-pilot/review-tasks.ts');
const {scopeText,parseScopeText,requestedRequirements}=require('../../app/lib/intelligence/roofing/intake-scope.ts');
const {requirementReview}=require('../../app/lib/intelligence/roofing/requirements.ts');
const {ensureJobSources,jobSourceSummaries}=require('../../app/lib/intelligence/owner-pilot/job-sources.ts');
const {prepareBusinessMemory}=require('../../app/lib/intelligence/owner-pilot/business-memory.ts');
const company='11111111-1111-4111-8111-111111111111',actor='22222222-2222-4222-8222-222222222222',jobId='33333333-3333-4333-8333-333333333333',collection='44444444-4444-4444-8444-444444444444',at='2026-12-05T12:00:00.000Z',hash='a'.repeat(64);
const clone=value=>JSON.parse(JSON.stringify(value));
function library(){return {currency:'NZD',collection:{id:collection,company_id:company,name:'Default',is_bootstrap:true,currency:'NZD'},rows:['Roof covering','Underlay'].map((name,i)=>({id:`55555555-5555-4555-8555-55555555555${i}`,company_id:company,collection_id:collection,name,component_type:'main',measurement_type:'area',is_active:true,is_system:false,pricing_setup_practice:false,sold_by:'area',default_material_rate:12,default_labour_rate:8,default_waste_type:'none',default_waste_percent:0,default_waste_fixed:0,default_pitch_type:'rafter',pricing_strategy:'per_unit'}))};}
function fixture(){
 const s={...initialState('Synthetic scope roof',scopeText(['covering','underlay','insulation'],'Retain the existing customer instructions.')),structured:{source:{name:'synthetic.dxf',hash,bytes:1,format:'dxf'},selectedLayer:'ROOF',document:{schemaVersion:1,sourceHash:hash,format:'dxf',units:'metres',engine:'Synthetic native CAD',origin:[0,0,0],faces:[{id:'face-1',sourceRefs:['DXF:ROOF'],outer:[[0,0,0],[10,0,0],[10,5,2],[0,5,2]],holes:[]}],inventory:{faces:1},layers:{ROOF:1},issues:[]}},estimatingAgent:{version:1,sourceHash:hash,mode:'native',extraction:'cad',stage:'review',page:null,tried:[],group:null,receipts:[],message:'Prepared',revision:4,reviewPreparedAt:at}};
 const prepared=prepareProposalCosts(company,actor,{id:jobId,revision:4,state:s},library());s.estimatingAgent.prepared=prepared;s.estimatingAgent.componentOptions=prepared.componentOptions;return s;
}
const decision=(s,requirements=['insulation'],applicability='excluded')=>({sourceHash:s.source?.hash??s.structured.source.hash,fingerprint:agentGeometryFingerprint(s),requirements,applicability,reason:'Owner checked the source and confirmed this work is outside this job.',approved:true});
const packet=s=>buildReviewTasks({state:s,jobId,revision:s.estimatingAgent?.revision??4,actorId:actor,sources:jobSourceSummaries(s),memory:prepareBusinessMemory([],{companyId:company,userId:actor,nowMs:0})});
function reprice(s,history,lib=library(),companyId=company,userId=actor){const revision=s.estimatingAgent.revision+1,next={...s,roofScopeHistory:history,estimatingAgent:{...s.estimatingAgent,revision,stage:'review',prepared:undefined,componentOptions:undefined,reviewPreparedAt:at}};const prepared=prepareProposalCosts(companyId,userId,{id:jobId,revision,state:next},lib);next.estimatingAgent.prepared=prepared;next.estimatingAgent.componentOptions=prepared.componentOptions;return next;}
const action=(p,taskId,actionId)=>({packetFingerprint:p.fingerprint,taskId,actionId});
function ignore(s,req){const p=packet(s);return reprice(s,prepareReviewScopeAction(s,s.estimatingAgent.revision,p,action(p,'quantity:'+req,'ignore_scope'),actor,at));}

test('quick Ignore leaves an omitted item unpriced using native scope history, and Restore brings it back',()=>{
 const s=fixture(),original=JSON.stringify(s),geometry=agentScopeCandidateRoof(s),p=packet(s),t=p.tasks.find(t=>t.id==='quantity:insulation');
 assert(t.actions.some(a=>a.kind==='ignore_scope'&&a.label==='Ignore for this quote'));
 const next=ignore(s,'insulation'),after=packet(next),excluded=after.tasks.find(t=>t.id==='scope:excluded:insulation');
 assert.equal(JSON.stringify(s),original);assert.deepEqual(agentScopeCandidateRoof(next).quantities,geometry.quantities);
 assert.equal(excluded.status,'resolved');assert(excluded.actions.some(a=>a.kind==='restore_scope'));assert.equal(next.roofScopeHistory.at(-1).actor,actor);assert.match(next.roofScopeHistory.at(-1).reason,/Owner chose Ignore/);
 assert.equal(next.estimatingAgent.prepared.estimate.lines.length,2);assert(!next.estimatingAgent.prepared.held.some(h=>h.requirement==='insulation'));assert(!next.estimatingAgent.prepared.estimate.lines.some(l=>l.requirement==='insulation'));
 const reopened=clone(next);assert.equal(packet(reopened).tasks.find(t=>t.id===excluded.id).status,'resolved');
 const restored=reprice(reopened,prepareReviewScopeAction(reopened,reopened.estimatingAgent.revision,after,action(after,excluded.id,'restore_scope'),actor,at));
 assert.equal(packet(restored).tasks.find(t=>t.id==='quantity:insulation').status,'held');assert.equal(restored.roofScopeHistory.at(-1).applicability,'unknown');assert.equal(restored.estimatingAgent.prepared.estimate.lines.length,2);assert.equal(restored.roofCostReview,undefined);
});

test('advisory Ignore persists across reopen, restores without a note, and never changes measurements or scope',()=>{
 const s=fixture();s.estimatingAgent.issues=[{code:'page-coverage',message:'Check supporting roof pages if needed.'}];
 const p=packet(s),t=p.tasks.find(t=>t.id.startsWith('issue:page-coverage:'));
 const receipts=recordReviewTaskResolution(p,action(p,t.id,'ignore_check'),actor,at),next={...clone(s),reviewTaskResolutions:receipts};next.estimatingAgent.revision++;
 const saved=packet(next),ignored=saved.tasks.find(t=>t.id===receipts[0].taskId);assert.equal(ignored.status,'resolved');assert.equal(ignored.resolution.decision,'ignored');assert.match(ignored.resolutionSummary,/No quantities or quote items changed/);
 assert.deepEqual(next.structured,s.structured);assert.equal(next.roofScopeHistory,undefined);assert.equal(next.roofCostReview,undefined);assert.deepEqual(next.estimatingAgent.prepared,s.estimatingAgent.prepared);
 const reopened=clone(next),p2=packet(reopened);assert.equal(p2.tasks.find(x=>x.id===t.id).status,'resolved');
 reopened.reviewTaskResolutions=recordReviewTaskResolution(p2,action(p2,t.id,'restore_check'),actor,at,reopened.reviewTaskResolutions);reopened.estimatingAgent.revision++;
 assert.equal(packet(reopened).tasks.find(x=>x.id===t.id).status,'needs-review');assert.deepEqual(reopened.reviewTaskResolutions,[]);
});

test('changed source geometry or changed advisory restores its finding automatically',()=>{
 const s=fixture();s.estimatingAgent.issues=[{code:'page-coverage',message:'Original advice'}];const p=packet(s),task=p.tasks.find(t=>t.id.startsWith('issue:page-coverage:'));s.reviewTaskResolutions=recordReviewTaskResolution(p,action(p,task.id,'ignore_check'),actor,at);
 const changed=clone(s);changed.structured.document.faces[0].outer[1][0]=11;assert.equal(packet(changed).tasks.find(t=>t.id===task.id).status,'needs-review');
 const newMessage=clone(s);newMessage.estimatingAgent.issues[0].message='Different advice';assert(packet(newMessage).tasks.some(t=>t.id.startsWith('issue:page-coverage:')&&t.status==='needs-review'));
 const excluded=ignore(fixture(),'insulation');excluded.structured.document.faces[0].outer[1][0]=11;assert.equal(packet(excluded).tasks.find(t=>t.id==='quantity:insulation').status,'held');assert(!packet(excluded).tasks.some(t=>t.id==='scope:excluded:insulation'));
});

test('technical source and calibration holds cannot be dismissed or treated as zero',()=>{
 const s=initialState('Uncalibrated image',scopeText(['covering'],''));s.source={kind:'image',name:'roof.png',bytes:1,hash};s.plan={page:1,bytes:1,hash,width:800,height:600};
 const p=packet(s);for(const t of p.tasks.filter(t=>t.status==='held')){assert(!t.actions.some(a=>['ignore_scope','ignore_check'].includes(a.kind)));assert.throws(()=>recordReviewTaskResolution(p,action(p,t.id,'ignore_check'),actor,at));assert.throws(()=>prepareReviewScopeAction(s,4,p,action(p,t.id,'ignore_scope'),actor,at));}
 const priced=fixture(),prepared=priced.estimatingAgent.prepared;prepared.held.push({requirement:'covering',reason:'Current product rate required'});const pp=packet(priced),hold=pp.tasks.find(t=>t.id==='component:covering');assert(hold);assert(!hold.actions.some(a=>a.kind==='ignore_scope'||a.kind==='ignore_check'));
});

test('quick choices reject stale packet, actor injection and forged current-source authority',()=>{
 const s=fixture(),p=packet(s),r=action(p,'quantity:insulation','ignore_scope');
 for(const invalid of [{...r,packetFingerprint:'b'.repeat(64)},{...r,actor},{...r,commercialAuthorized:true},{...r,note:5}])assert.throws(()=>prepareReviewScopeAction(s,4,p,invalid,actor,at));
 assert.throws(()=>prepareReviewScopeAction(s,5,p,r,actor,at));assert.throws(()=>prepareReviewScopeAction(s,4,p,r,'other-actor',at));
 const selected=clone(s);selected.pdfEvidence={selection:{}};assert.throws(()=>prepareReviewScopeAction(selected,4,p,r,actor,at),/Intelligence candidate|current/);
 assert.throws(()=>parseReviewTaskResolution({version:1,jobId,taskId:'x',taskFingerprint:hash,sourceFingerprint:hash,decision:'ignored',note:'',actor,at,commercialAuthorized:true}));
});

function serverFixture(initial=fixture()){
 let row={id:jobId,revision:initial.estimatingAgent.revision,state:clone(initial),updated_at:at,company_id:company,user_id:actor},writes=0,race=false;
 const db={from(table){
  if(table==='intelligence_owner_rules'){const q={select(){return q;},eq(){return q;},order(){return q;},limit(){return q;},is(){return q;},gt(){return q;},then(resolve){return Promise.resolve({data:[],error:null}).then(resolve);}};return q;}
  assert.equal(table,'intelligence_owner_jobs');let filters=[],excluded=[],update;const q={select(){return q;},eq(k,v){filters.push([k,v]);return q;},neq(k,v){excluded.push([k,v]);return q;},update(value){update=value;return q;},async maybeSingle(){if(update&&race){row={...row,revision:row.revision+1};race=false;}if(!filters.every(([k,v])=>row[k]===v)||!excluded.every(([k,v])=>row[k]!==v))return {data:null,error:null};if(update){writes++;row={...row,...clone(update)};}return {data:clone(row),error:null};}};return q;
 }};
 return {access:{company,user:actor,db},read:()=>clone(row),writes:()=>writes,race:()=>{race=true;}};
}
const request=(s,taskId='quantity:insulation',actionId='ignore_scope')=>({action:'review-action',id:jobId,revision:s.estimatingAgent.revision,...action(packet(s),taskId,actionId)});
process.env.QC_INTELLIGENCE_ESTIMATING_AGENT='true';
test('actual dispatcher quick exclusion records one guarded scope write and native repricing continuation',async()=>{
 const s=fixture(),h=serverFixture(s),out=await execute(h.access,'isolated.invalid',request(s));
 assert.equal(h.writes(),1);assert.equal(out.reviewReprice,true);assert.equal(out.reviewAction.kind,'ignore_scope');assert.equal(out.job.revision,5);assert.equal(out.job.state.estimatingAgent.stage,'cost');assert.equal(out.job.state.estimatingAgent.prepared,undefined);assert.equal(out.job.state.estimatingAgent.componentOptions,undefined);assert.equal(out.job.state.estimatingAgent.conversation,undefined);assert.equal(out.job.state.roofScopeHistory[0].actor,actor);assert.equal(out.job.state.roofScopeHistory[0].applicability,'excluded');assert.deepEqual(out.job.state.structured,s.structured);
 const next=reprice(out.job.state,out.job.state.roofScopeHistory),restored=serverFixture(next),result=await execute(restored.access,'isolated.invalid',request(next,'scope:excluded:insulation','restore_scope'));assert.equal(result.reviewReprice,true);assert.equal(result.job.state.roofScopeHistory.at(-1).applicability,'unknown');assert.equal(restored.writes(),1);
});
test('actual dispatcher advisory Ignore/Restore changes only saved check receipts and current revision',async()=>{
 const s=fixture();s.estimatingAgent.issues=[{code:'page-coverage',message:'Check supporting pages'}];const id=packet(s).tasks.find(t=>t.id.startsWith('issue:page-coverage:')).id,h=serverFixture(s);
 const out=await execute(h.access,'isolated.invalid',request(s,id,'ignore_check'));assert.equal(h.writes(),1);assert.equal(out.jobReview.tasks.find(t=>t.id===id).status,'resolved');assert.equal(out.reviewReprice,undefined);assert.deepEqual(out.job.state.estimatingAgent.prepared,s.estimatingAgent.prepared);assert.equal(out.job.state.roofScopeHistory,undefined);
 const restored=await execute(h.access,'isolated.invalid',request(out.job.state,id,'restore_check'));assert.equal(h.writes(),2);assert.equal(restored.jobReview.tasks.find(t=>t.id===id).status,'needs-review');assert.deepEqual(restored.job.state.reviewTaskResolutions,[]);
});
test('actual quick-choice dispatcher rejects stale CAS, changed packet, actor/company and injected fields without writes',async()=>{
 const s=fixture();for(const invalid of [{revision:3},{packetFingerprint:'b'.repeat(64)},{actor:'forged'},{approved:true}]){const h=serverFixture(s);await assert.rejects(execute(h.access,'isolated.invalid',{...request(s),...invalid}));assert.equal(h.writes(),0);}
 for(const invalid of [{user:'99999999-9999-4999-8999-999999999999'},{company:'99999999-9999-4999-8999-999999999999'}]){const h=serverFixture(s);await assert.rejects(execute({...h.access,...invalid},'isolated.invalid',request(s)));assert.equal(h.writes(),0);}
 const h=serverFixture(s);h.race();await assert.rejects(execute(h.access,'isolated.invalid',request(s)),/Job changed/);assert.equal(h.writes(),0);assert.equal(h.read().state.roofScopeHistory,undefined);
});

test('same PDF four quick omissions retain nine native priced items, then restoring one restores its hold',{skip:!process.env.QC_SCOPE_REVIEW_FIXTURE},()=>{
 const data=JSON.parse(fs.readFileSync(process.env.QC_SCOPE_REVIEW_FIXTURE,'utf8')),lib=data.library;let s=clone(data.state);s.estimatingAgent.stage='review';s.estimatingAgent.revision=4;s.estimatingAgent.reviewPreparedAt=at;
 const companyId=lib.collection.company_id;s.estimatingAgent.prepared=prepareProposalCosts(companyId,actor,{id:jobId,revision:4,state:s},lib);
 const original=JSON.stringify({pdf:s.pdfEvidence,settings:s.agentMaterialSettings,stock:s.agentMaterialPlan,groups:s.measurementGroups});
 for(const req of ['insulation','apron','other-flashing','outlets']){const p=packet(s),history=prepareReviewScopeAction(s,s.estimatingAgent.revision,p,action(p,'quantity:'+req,'ignore_scope'),actor,at);s=reprice(s,history,lib,companyId,actor);assert.equal(s.estimatingAgent.prepared.estimate.lines.length,9);}
 assert.equal(s.estimatingAgent.prepared.held.length,0);assert.equal(packet(s).tasks.filter(t=>t.id.startsWith('scope:excluded:')).length,4);assert.equal(JSON.stringify({pdf:s.pdfEvidence,settings:s.agentMaterialSettings,stock:s.agentMaterialPlan,groups:s.measurementGroups}),original);
 const p=packet(s);s=reprice(s,prepareReviewScopeAction(s,s.estimatingAgent.revision,p,action(p,'scope:excluded:outlets','restore_scope'),actor,at),lib,companyId,actor);assert.deepEqual(s.estimatingAgent.prepared.held.map(h=>h.requirement),['outlets']);assert.equal(s.estimatingAgent.prepared.estimate.lines.length,9);assert.equal(s.roofCostReview,undefined);
});

test('resumed owner scope refresh in agent mode completes natively despite available investigation and product choices',async()=>{
 const {ownerCalibration,deterministicChoice,nextTools}=require('../../app/lib/intelligence/owner-pilot/estimating-agent.ts');
 const document={schemaVersion:1,sourceHash:hash,page:1,width:300,height:300,paths:[],candidateCount:0,omitted:{},engine:'Synthetic retained PDF',truncated:false,roofProposal:{reviewRequired:true,outline:[[0,0],[100,0],[100,100],[0,100]],outlineRefs:['a','b'],lines:[{a:[50,0],b:[50,100],refs:['ridge'],connected:true,preferred:true}],faces:[[[0,0],[50,0],[50,100],[0,100]],[[50,0],[100,0],[100,100],[50,100]]],fallEvidence:[{face:0,pitch:25,downhill:180,shaftRef:'a',headRef:'b',labelPoint:[20,20]},{face:1,pitch:25,downhill:0,shaftRef:'c',headRef:'d',labelPoint:[80,20]}]}};
 const s=fixture();s.source={name:'synthetic.pdf',hash,bytes:1};s.structured=undefined;s.pdfNativePage=1;s.pdfEvidence={document,agentCalibration:ownerCalibration(document,{sourceHash:hash,page:1,method:'owner-scale',denominator:100,confirmed:true})};s.dossier={schemaVersion:1,sourceHash:hash,engine:'Synthetic native dossier',pageCount:2,truncated:false,pages:[{page:1,width:300,height:300,status:'text',roles:['roof-plan'],hits:[]},{page:2,width:300,height:300,status:'text',roles:['elevation'],hits:[]}]};s.scope=scopeText(['covering','underlay','insulation','drainage'],'');s.estimatingAgent={...s.estimatingAgent,mode:'agent',extraction:'native',page:1,tried:[1]};s.estimatingAgent.prepared=prepareProposalCosts(company,actor,{id:jobId,revision:4,state:s},library());
 const h=serverFixture(s),out=await execute(h.access,'isolated.invalid',request(s));assert.equal(out.job.state.estimatingAgent.reviewRefresh.kind,'scope-choice');assert.equal(out.job.state.estimatingAgent.mode,'agent');
 const costed=reprice(out.job.state,out.job.state.roofScopeHistory);costed.estimatingAgent.stage='audit';assert(costed.estimatingAgent.prepared.held.length>0);assert(nextTools(costed,costed.estimatingAgent).includes('inspect_supporting_page'));assert.equal(deterministicChoice(costed,costed.estimatingAgent),null);
 // Resume a separately loaded job after the native cost stage, with transport,
 // provider allowance claims and worker requests unavailable in this harness.
 // The dedicated owner-choice path must finish before any of them are touched.
 const fresh=serverFixture(clone(costed));let network=0,claims=0;fresh.access.db.rpc=async()=>{claims++;throw Error('Unexpected provider allowance claim');};const priorFetch=global.fetch;global.fetch=async()=>{network++;throw Error('Unexpected worker/provider request');};
 try{const result=await execute(fresh.access,'isolated.invalid',{action:'agent-next',id:jobId,revision:costed.estimatingAgent.revision});assert.equal(result.job.state.estimatingAgent.stage,'review');assert.equal(result.job.state.estimatingAgent.mode,'agent');assert.equal(result.job.state.estimatingAgent.reviewRefresh,undefined);assert.equal(result.job.state.estimatingAgent.receipts.length,0);assert(result.job.state.estimatingAgent.prepared.held.some(h=>h.requirement==='outlets'));assert.equal(network,0);assert.equal(claims,0);assert.equal(fresh.writes(),1);}finally{global.fetch=priorFetch;}
});

test('mixed advisory dismissal and scope exclusions are a single CAS, with evidence and source geometry retained', async()=>{
 const s=fixture();
 s.scope=scopeText(['covering','flashings','insulation'],'');
 s.estimatingAgent.issues=[{code:'page-coverage',message:'Check retained detail drawings.'}];
 s.estimatingAgent.prepared=prepareProposalCosts(company,actor,{id:jobId,revision:4,state:s},library());
 const p=packet(s),advisory=p.tasks.find(t=>t.id.startsWith('issue:page-coverage:'));
 const absent=p.tasks.find(t=>t.id.startsWith('quantity:')&&t.priority==='review'&&t.actions.some(a=>a.kind==='ignore_scope'));
 assert(absent);
 const items=[{taskId:advisory.id,actionId:'ignore_check'},{taskId:'quantity:insulation',actionId:'ignore_scope'},{taskId:absent.id,actionId:'ignore_scope'}];
 const command={action:'review-action-batch',id:jobId,revision:4,packetFingerprint:p.fingerprint,items};
 const h=serverFixture(s);
 await assert.rejects(execute(h.access,'isolated.invalid',{...command,items:[items[0],items[0]]}));
 await assert.rejects(execute(h.access,'isolated.invalid',{...command,items:[items[1],{taskId:advisory.id,actionId:'inspect_plan'}]}));
 assert.equal(h.writes(),0);
 const result=await execute(h.access,'isolated.invalid',command);
 assert.equal(h.writes(),1);
 assert.equal(result.reviewReprice,true);
 const saved=result.job.state;
 assert.equal(saved.roofScopeHistory.length,2);
 assert.equal(saved.reviewTaskResolutions[0].taskId,advisory.id);
 assert.deepEqual(saved.structured,s.structured);
 assert(!saved.roofCostReview);
 const reopened=packet(reprice(saved,saved.roofScopeHistory));
 assert.equal(reopened.tasks.find(t=>t.id===advisory.id).status,'resolved');
});

test('an unassigned or non-sheet job rejects a forged default preview and saves no settings',async()=>{
 const s=fixture(),h=serverFixture(s);
 assert.equal(s.estimatingAgent.prepared.sheetComponent,undefined);
 for(const action of ['agent-material-preview','agent-material-settings']){
  await assert.rejects(execute(h.access,'isolated.invalid',{action,id:jobId,revision:4,componentId:'default-longrun-preview',componentRevision:'preview-v1'}),/choose a current long-run covering/);
 }
 assert.equal(h.writes(),0);
});

test('zero labour is held for a current owner decision, never inferred from a component or automated selection',()=>{
 const s=fixture(),lib=library(),{digest}=require('../../app/lib/intelligence/policy/approval.ts');
 lib.rows[0].default_labour_rate=0;
 const calculate=()=>prepareProposalCosts(company,actor,{id:jobId,revision:4,state:s},lib);
 const line=()=>calculate().estimate?.lines.find(l=>l.requirement==='covering');
 assert(!line());
 assert(calculate().held.some(h=>h.requirement==='covering'&&/labour/.test(h.reason)));
 const selection={requirement:'covering',libraryId:lib.rows[0].id,libraryRevision:digest(lib.rows[0]),reason:'Owner chose this product',origin:'owner'};
 s.estimatingAgent.componentSelections=[selection];
 assert(!line());
 selection.confirmedNoLabour=true;
 assert.equal(line().labourCost,0);
 selection.origin='agent';
 assert(!line());
});

test('an incompatible covering requires explicit profile-specific owner confirmation and stays out of stock planning',()=>{
 const {ownerCalibration}=require('../../app/lib/intelligence/owner-pilot/estimating-agent.ts');
 const {digest}=require('../../app/lib/intelligence/policy/approval.ts');
 const document={schemaVersion:1,sourceHash:hash,page:1,width:300,height:300,paths:[],candidateCount:0,omitted:{},engine:'Synthetic retained PDF',truncated:false,roofProposal:{reviewRequired:true,outline:[[0,0],[100,0],[100,100],[0,100]],outlineRefs:['a','b'],lines:[{a:[50,0],b:[50,100],refs:['ridge'],connected:true,preferred:true}],faces:[[[0,0],[50,0],[50,100],[0,100]],[[50,0],[100,0],[100,100],[50,100]]],fallEvidence:[{face:0,pitch:25,downhill:180,shaftRef:'a',headRef:'b',labelPoint:[20,20]},{face:1,pitch:25,downhill:0,shaftRef:'c',headRef:'d',labelPoint:[80,20]}]}};
 const s=fixture();
 s.source={name:'drawing.pdf',hash,bytes:1};
 s.structured=undefined;
 s.pdfNativePage=1;
 s.pdfEvidence={document,agentCalibration:ownerCalibration(document,{sourceHash:hash,page:1,method:'owner-scale',denominator:100,confirmed:true})};
 s.dossier={schemaVersion:1,sourceHash:hash,engine:'Synthetic native dossier',pageCount:1,truncated:false,pages:[{page:1,width:300,height:300,status:'text',roles:['roof-plan'],hits:[{kind:'covering',line:1,excerpt:'Trapezoidal roof covering',degrees:[]}]}]};
 s.estimatingAgent={...s.estimatingAgent,extraction:'native',page:1,tried:[1]};
 const lib=library();
 Object.assign(lib.rows[0],{name:'Corrugated roof covering',sold_by:'lineal',cover_width_mm:760});
 const calculate=()=>prepareProposalCosts(company,actor,{id:jobId,revision:4,state:s},lib);
 const line=()=>calculate().estimate?.lines.find(l=>l.requirement==='covering');
 assert(!line());
 assert(calculate().held.some(h=>h.requirement==='covering'&&/substitution/.test(h.reason)));
 const selection={requirement:'covering',libraryId:lib.rows[0].id,libraryRevision:digest(lib.rows[0]),reason:'Owner chose this product',origin:'owner'};
 s.estimatingAgent.componentSelections=[selection];
 assert(!line());
 selection.substitutedProfile='trapezoidal';
 assert.equal(line().name,lib.rows[0].name);
 assert.equal(calculate().sheetComponent,undefined);
 s.dossier.pages[0].hits.push({kind:'covering',line:2,excerpt:'Shingles',degrees:[]});
 assert(!line());
});
