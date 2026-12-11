/** Native owner scope decisions, actual dispatcher CAS and optional real-PDF
 * pricing replay. No hosted API, database, worker, model or customer action. */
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
const {buildReviewTasks}=require('../../app/lib/intelligence/owner-pilot/review-tasks.ts');
const {scopeText,parseScopeText,requestedRequirements}=require('../../app/lib/intelligence/roofing/intake-scope.ts');
const {requirementReview}=require('../../app/lib/intelligence/roofing/requirements.ts');
const {ensureJobSources}=require('../../app/lib/intelligence/owner-pilot/job-sources.ts');
const company='11111111-1111-4111-8111-111111111111',actor='22222222-2222-4222-8222-222222222222',jobId='33333333-3333-4333-8333-333333333333',collection='44444444-4444-4444-8444-444444444444',at='2026-12-05T12:00:00.000Z',hash='a'.repeat(64);
const clone=value=>JSON.parse(JSON.stringify(value));
function library(){return {currency:'NZD',collection:{id:collection,company_id:company,name:'Default',is_bootstrap:true,currency:'NZD'},rows:['Roof covering','Underlay'].map((name,i)=>({id:`55555555-5555-4555-8555-55555555555${i}`,company_id:company,collection_id:collection,name,component_type:'main',measurement_type:'area',is_active:true,is_system:false,pricing_setup_practice:false,sold_by:'area',default_material_rate:12,default_labour_rate:8,default_waste_type:'none',default_waste_percent:0,default_waste_fixed:0,default_pitch_type:'rafter',pricing_strategy:'per_unit'}))};}
function fixture(){
 const s={...initialState('Synthetic scope roof',scopeText(['covering','underlay','insulation'],'Retain the existing customer instructions.')),structured:{source:{name:'synthetic.dxf',hash,bytes:1,format:'dxf'},selectedLayer:'ROOF',document:{schemaVersion:1,sourceHash:hash,format:'dxf',units:'metres',engine:'Synthetic native CAD',origin:[0,0,0],faces:[{id:'face-1',sourceRefs:['DXF:ROOF'],outer:[[0,0,0],[10,0,0],[10,5,2],[0,5,2]],holes:[]}],inventory:{faces:1},layers:{ROOF:1},issues:[]}},estimatingAgent:{version:1,sourceHash:hash,mode:'native',extraction:'cad',stage:'review',page:null,tried:[],group:null,receipts:[],message:'Prepared',revision:4,reviewPreparedAt:at}};
 const prepared=prepareProposalCosts(company,actor,{id:jobId,revision:4,state:s},library());s.estimatingAgent.prepared=prepared;s.estimatingAgent.componentOptions=prepared.componentOptions;return s;
}
const decision=(s,requirements=['insulation'],applicability='excluded')=>({sourceHash:s.source?.hash??s.structured.source.hash,fingerprint:agentGeometryFingerprint(s),requirements,applicability,reason:'Owner checked the source and confirmed this work is outside this job.',approved:true});
const packet=s=>buildReviewTasks({state:s,jobId,revision:s.estimatingAgent.revision,actorId:actor});
function reprice(s,history,lib=library(),companyId=company,userId=actor){const revision=s.estimatingAgent.revision+1,next={...s,roofScopeHistory:history,estimatingAgent:{...s.estimatingAgent,revision,stage:'review',prepared:undefined,componentOptions:undefined,reviewPreparedAt:at}};const prepared=prepareProposalCosts(companyId,userId,{id:jobId,revision,state:next},lib);next.estimatingAgent.prepared=prepared;next.estimatingAgent.componentOptions=prepared.componentOptions;return next;}

test('native scope uses the same source fingerprint as pricing and retains original quantities',()=>{
 const s=fixture(),before=JSON.stringify(s),roof=agentScopeCandidateRoof(s);assert.equal(roof.inputFingerprint,agentGeometryFingerprint(s));
 assert.equal(s.estimatingAgent.prepared.estimate.lines.length,2);assert.equal(packet(s).tasks.find(t=>t.id==='quantity:insulation').status,'held');
 const history=prepareAgentScopeDecisions(s,4,decision(s),actor,at),next=reprice(s,history),after=agentScopeCandidateRoof(next);
 assert.equal(JSON.stringify(s),before);assert.deepEqual(after.faces,roof.faces);assert.deepEqual(after.edges,roof.edges);assert.deepEqual(after.quantities,roof.quantities);
 assert.equal(history.length,1);assert.equal(history[0].actor,actor);assert.equal(history[0].jobRevision,4);assert.equal(history[0].fingerprint,roof.inputFingerprint);
 assert.equal(next.estimatingAgent.prepared.estimate.lines.length,2);assert.equal(next.estimatingAgent.prepared.held.some(h=>h.requirement==='insulation'),false);assert.equal(packet(next).tasks.some(t=>t.requirement==='insulation'&&t.status==='held'),false);
 assert.equal(after.commercialAuthorized,false);assert.equal(after.quantityApproved,false);assert.equal(next.roofCostReview,undefined);
});
test('including or leaving an unmeasured item unknown never invents its quantity or removes its hold',()=>{
 for(const applicability of ['applicable','unknown']){const s=fixture(),next=reprice(s,prepareAgentScopeDecisions(s,4,decision(s,['insulation'],applicability),actor,at));assert(next.estimatingAgent.prepared.held.some(h=>h.requirement==='insulation'));assert.equal(packet(next).tasks.find(t=>t.id==='quantity:insulation').status,'held');assert.equal(requirementReview(agentScopeCandidateRoof(next),next.roofScopeHistory).find(r=>r.id==='insulation').quantity,null);}
});
test('explicit scope decisions bind source, native geometry, current revision and selected measurement source',()=>{
 const s=fixture(),raw=decision(s);
 for(const invalid of [{...raw,sourceHash:'b'.repeat(64)},{...raw,fingerprint:'b'.repeat(64)}])assert.throws(()=>prepareAgentScopeDecisions(s,4,invalid,actor,at));
 assert.throws(()=>prepareAgentScopeDecisions(s,5,raw,actor,at),/revision/);
 const changed=clone(s);changed.structured.document.faces[0].outer[1][0]=11;assert.throws(()=>prepareAgentScopeDecisions(changed,4,raw,actor,at),/changed/);
 const multi=ensureJobSources(s);multi.jobSources.primaryId=null;assert.throws(()=>prepareAgentScopeDecisions(multi,4,decision(multi),actor,at),/measurement source/);
 const running=clone(s);running.estimatingAgent.running={id:'request',at};assert.throws(()=>prepareAgentScopeDecisions(running,4,raw,actor,at),/idle/);
});
test('scope batch refuses actor/authority injection, unknown or duplicate IDs, absent reason and false approval',()=>{
 const s=fixture(),raw=decision(s),before=JSON.stringify(s);
 const invalid=[{...raw,actor:'forged'},{...raw,companyId:'forged'},{...raw,quantityApproved:true},{...raw,commercialAuthorized:true},{...raw,approved:false},{...raw,reason:''},{...raw,reason:' '},{...raw,reason:'x'.repeat(501)},{...raw,requirements:[]},{...raw,requirements:['insulation','insulation']},{...raw,requirements:['apron']},{...raw,requirements:['unrecognized']},{...raw,requirements:[1]},{...raw,applicability:'zero'}];
 for(const value of invalid)assert.throws(()=>prepareAgentScopeDecisions(s,4,value,actor,at));assert.equal(JSON.stringify(s),before);
});
test('a batch is all-or-nothing at the existing native scope history limit',()=>{
 const s=fixture(),entry={requirement:'covering',applicability:'unknown',reason:'Earlier review',fingerprint:agentGeometryFingerprint(s),actor,at,jobRevision:1};s.roofScopeHistory=Array.from({length:199},()=>({...entry}));const before=JSON.stringify(s);
 assert.throws(()=>prepareAgentScopeDecisions(s,4,decision(s,['insulation','underlay']),actor,at),/history limit/);assert.equal(JSON.stringify(s),before);
});
test('scope editor preserves the native request envelope and separate business instructions',()=>{
 const original=scopeText(['covering','underlay','flashings'],'Keep existing roof except for this measured section.\nConfirm access first.'),parsed=parseScopeText(original);assert.deepEqual(parsed.groups,['covering','underlay','flashings']);assert.equal(scopeText(parsed.groups,parsed.note),original);
 const revised=scopeText(parsed.groups,'Updated owner instructions.');assert.deepEqual([...requestedRequirements(revised)],[...requestedRequirements(original)]);assert.match(revised,/Additional instructions: Updated owner instructions\./);
 assert.deepEqual(parseScopeText(original.replace(/\n/g,'\r\n')),parsed);assert.equal(parseScopeText('Replace the specified roof.'),null);assert.deepEqual([...requestedRequirements('Replace the specified roof.')],[]);
 assert.equal(parseScopeText('Requested roofing scope: Unknown group.'),null);assert.throws(()=>scopeText([],''),/Choose/);
});

function serverFixture(initial=fixture()){
 let row={id:jobId,revision:4,state:clone(initial),updated_at:at,company_id:company,user_id:actor},writes=0,race=false;
 const db={from(table){assert.equal(table,'intelligence_owner_jobs');let filters=[],excluded=[],update;const q={select(){return q;},eq(k,v){filters.push([k,v]);return q;},neq(k,v){excluded.push([k,v]);return q;},update(value){update=value;return q;},async maybeSingle(){if(update&&race){row={...row,revision:row.revision+1};race=false;}if(!filters.every(([k,v])=>row[k]===v)||!excluded.every(([k,v])=>row[k]!==v))return {data:null,error:null};if(update){writes++;row={...row,...clone(update)};}return {data:clone(row),error:null};}};return q;}};
 return {access:{company,user:actor,db},read:()=>clone(row),writes:()=>writes,race:()=>{race=true;}};
}
const body=s=>({action:'agent-scope-decision',id:jobId,revision:4,decision:decision(s)});
process.env.QC_INTELLIGENCE_ESTIMATING_AGENT='true';
test('actual owner dispatcher records one batch CAS, invalidates prior approval and schedules native cost refresh',async()=>{
 const s=fixture();s.agentRoofReview=prepareAgentRoofReview(s,actor,at);s.roofCostReview={source:'model',sourceHash:hash,sourceFingerprint:agentGeometryFingerprint(s),fingerprint:'f'.repeat(64),jobRevision:3,collectionRevision:'c'.repeat(64),selections:[],actor,at};s.reviewedAt=at;
 const h=serverFixture(s),out=await execute(h.access,'isolated.invalid',body(s));assert.equal(h.writes(),1);assert.equal(out.job.revision,5);assert.equal(out.job.state.estimatingAgent.revision,5);assert.equal(out.job.state.estimatingAgent.stage,'cost');assert.equal(out.job.state.estimatingAgent.prepared,undefined);assert.equal(out.job.state.estimatingAgent.componentOptions,undefined);assert.equal(out.job.state.estimatingAgent.conversation,undefined);assert.equal(out.job.state.agentRoofReview,undefined);assert.equal(out.job.state.roofCostReview,undefined);assert.equal(out.job.state.reviewedAt,null);assert.equal(out.job.state.roofCostReviewHistory.length,1);assert(out.job.state.roofCostReviewHistory[0].revokedAt);assert.deepEqual(out.job.state.structured,s.structured);assert.equal(out.job.state.jobSources,undefined);
});
test('actual dispatcher rejects stale job CAS, wrong actor/company and top-level actor injection before scope writes',async()=>{
 const s=fixture();for(const alteration of [{revision:3},{actor:'forged'}]){const h=serverFixture(s);await assert.rejects(execute(h.access,'isolated.invalid',{...body(s),...alteration}));assert.equal(h.writes(),0);}
 for(const alteration of [{user:'99999999-9999-4999-8999-999999999999'},{company:'99999999-9999-4999-8999-999999999999'}]){const h=serverFixture(s);await assert.rejects(execute({...h.access,...alteration},'isolated.invalid',body(s)),/unavailable/);assert.equal(h.writes(),0);}
 const conflict=serverFixture(s);conflict.race();await assert.rejects(execute(conflict.access,'isolated.invalid',body(s)),/Job changed/);assert.equal(conflict.writes(),0);assert.equal(conflict.read().state.roofScopeHistory,undefined);
});
test('actual dispatcher preserves unselected holds and never accepts a stale scope source',async()=>{
 const s=fixture();s.scope=scopeText(['covering','underlay','insulation','drainage'],'');const h=serverFixture(s),out=await execute(h.access,'isolated.invalid',body(s));const refreshed=reprice(out.job.state,out.job.state.roofScopeHistory);assert(packet(refreshed).tasks.some(t=>t.id==='quantity:outlets'&&t.status==='held'));assert(!packet(refreshed).tasks.some(t=>t.id==='quantity:insulation'));
 const invalid=serverFixture(s);await assert.rejects(execute(invalid.access,'isolated.invalid',{...body(s),decision:{...decision(s),sourceHash:'b'.repeat(64)}}));assert.equal(invalid.writes(),0);
});

test('same real PDF: nine native priced lines survive four explicit exclusions and become an eligible current preview',{skip:!process.env.QC_SCOPE_REVIEW_FIXTURE},async()=>{
 const fixture=JSON.parse(fs.readFileSync(process.env.QC_SCOPE_REVIEW_FIXTURE,'utf8')),s=clone(fixture.state),lib=fixture.library;
 const companyId=lib.collection.company_id,userId=actor;s.estimatingAgent.stage='review';s.estimatingAgent.revision=4;s.estimatingAgent.reviewPreparedAt=at;
 const before=prepareProposalCosts(companyId,userId,{id:jobId,revision:4,state:s},lib);assert.equal(before.estimate.lines.length,9);assert.deepEqual(before.held.map(h=>h.requirement).sort(),['apron','insulation','other-flashing','outlets']);s.estimatingAgent.prepared=before;
 const sourceBefore=JSON.stringify({pdf:s.pdfEvidence,materialSettings:s.agentMaterialSettings,materialPlan:s.agentMaterialPlan,groups:s.measurementGroups});const requested=['insulation','apron','other-flashing','outlets'];
 const partial=reprice(s,prepareAgentScopeDecisions(s,4,decision(s,requested.slice(0,3)),userId,at),lib,companyId,userId);assert(partial.estimatingAgent.prepared.held.some(h=>h.requirement==='outlets'));assert.equal(packet(partial).tasks.find(t=>t.id==='quantity:outlets').status,'held');
 const next=reprice(s,prepareAgentScopeDecisions(s,4,decision(s,requested),userId,at),lib,companyId,userId);assert.equal(next.estimatingAgent.prepared.estimate.lines.length,9);assert.deepEqual(next.estimatingAgent.prepared.held,[]);assert.equal(packet(next).tasks.some(t=>t.status==='held'&&t.priority==='blocker'),false);
 assert.equal(JSON.stringify({pdf:next.pdfEvidence,materialSettings:next.agentMaterialSettings,materialPlan:next.agentMaterialPlan,groups:next.measurementGroups}),sourceBefore);
 let job={id:jobId,revision:5,state:next},writes=0;const ports={authorize:async()=>{},read:async()=>job,readLibrary:async()=>lib,cas:async(current,state)=>{assert.equal(current.revision,job.revision);writes++;job={...job,revision:job.revision+1,state};return job;}};
 const out=await executeCostReview(companyId,userId,{action:'roof-cost-agent-preview',revision:5},ports);assert.equal(writes,0);assert.equal(out.agentReviewPreview.lines.length,9);assert.equal(out.agentReviewPreview.sourceFingerprint,agentGeometryFingerprint(next));assert.equal(out.agentReviewPreview.quantityApproved,false);assert.equal(out.agentReviewPreview.commercialAuthorized,false);
});
