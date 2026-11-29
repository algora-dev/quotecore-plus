import test from 'node:test';
import assert from 'node:assert/strict';
import {digest} from '../../app/lib/intelligence/policy/approval';
import {prepareCanonicalEstimate,canonicalDependency,canonicalBaseline,componentRow,entryRows,verifyCanonicalReadback,nativeStructuralTransport,type CanonicalSnapshot,type DraftPlan,type VerifiedSource,type QuoteScope} from '../../app/lib/smart-assistant/intelligence/canonical-estimate';
import {CanonicalEstimateService,canonicalEstimateTools,PREVIEW_ESTIMATE,COMMIT_ESTIMATE,receiptCurrent,classifyCanonicalCommit,type CanonicalEstimatePorts,type EstimateReceipt,type EstimateCommitResult} from '../../app/lib/smart-assistant/intelligence/canonical-estimate-service';
import {GoalRuntime,bindGoalRegistry,bindGoalModelStep,type GoalPorts,type Lease} from '../../app/lib/smart-assistant/intelligence/goal-runtime';
import {runModelLoop} from '../../app/lib/smart-assistant/speed/model-loop';
import {TurnTelemetry} from '../../app/lib/smart-assistant/speed/telemetry';
import type {ChatTurnInput,ChatTurnResult} from '../../app/lib/assistant/llmClient';
import type {ToolContext} from '../../app/lib/smart-assistant/orchestrator';
import type {Actor,CompanyState,IntelligenceStore,Transaction} from '../../app/lib/intelligence/persistence/store';
import type {JobScope} from '../../app/lib/intelligence/contracts/evidence';
import type {MemoryRecord} from '../../app/lib/intelligence/contracts/memory';
import {computeBuilderSummary} from '../../app/lib/pricing/commercial-summary';
import {canonicalSourceCatalog,projectCanonicalSnapshot,type RawEstimateRows,type SourceSelection} from '../../app/lib/smart-assistant/intelligence/canonical-estimate-source';
import {encodeCalibrationMetadata} from '../../app/lib/takeoff/calibrationCodec';
import {performance} from 'node:perf_hooks';
const uuid=(n:number)=>`${n.toString(16).padStart(8,'0')}-1111-4111-8111-111111111111`;
const co=uuid(1),quoteId=uuid(2),collection=uuid(3),roof=uuid(4),area=uuid(5),takeoff=uuid(6),page=uuid(7),manual=uuid(8),manualLibrary=uuid(9),user:Actor={id:'owner',kind:'user'},worker:Actor={id:'worker',kind:'worker'};
const scope:QuoteScope={kind:'quote',companyId:co,quoteId};const h=digest;
const policy:CompanyState['policy']={companyId:co,version:1,mode:'intelligent',enabledActions:['analyze_documents','prepare_estimate'],modelIds:['model'],jobBudgetMicros:1000,companyBudgetMicros:1000,maxAttempts:3,maxTaskMs:100000};
function rule(overrides:Partial<MemoryRecord>={}):MemoryRecord{return {id:'mapping1',scope:{kind:'company',companyId:co},kind:'mapping',subject:'Roof area',content:JSON.stringify({schema:'estimate_mapping_v1',libraryId:roof,pitchType:'rafter',zeroMaterialApproved:false,zeroLabourApproved:false}),sourceIds:['company-rule'],version:1,state:'active',approval:{actorId:user.id,version:1,atMs:1},...overrides};}
const verification=(row:Record<string,unknown>,geometryKey:string,quantity:number,unit:NonNullable<VerifiedSource['verification']>['unit']='m2',basis:NonNullable<VerifiedSource['verification']>['basis']='plan',pitchDegrees:number|null=0,concept='Roof area'):NonNullable<VerifiedSource['verification']>=>({rowRevision:h(row),geometryKey,quantity,unit,basis,pitchDegrees,concept,areaId:area,evidenceIds:[geometryKey]});
function fixture():CanonicalSnapshot{
 const a={id:area,quote_id:quoteId,label:'Main roof',input_mode:'calculated',calc_plan_sqm:6,calc_pitch_degrees:0,computed_sqm:6,sort_order:0};
 const t={id:takeoff,quote_id:quoteId,company_id:co,page_id:page,quote_roof_area_id:area,measurement_type:'area',measurement_value:6,measurement_unit:'meters',entry_inputs:null,canvas_points:[{x:0,y:0},{x:6,y:0},{x:6,y:1},{x:0,y:1}],component_library_id:null};
 return {scope,quote:{id:quoteId,company_id:co,entry_mode:'manual',status:'draft',shared:false,acceptance_token:null,accepted_at:null,withdrawn_at:null,declined_at:null,currency:'NZD',measurement_system:'metric',trade:'roofing',component_collection_id:collection,customer_name:'Customer',job_name:'Roof work',updated_at:'2026-01-01'},areas:[a],areaEntries:[],components:[{id:manual,quote_id:quoteId,component_library_id:manualLibrary,quote_roof_area_id:null,name:'Manual scaffold',sort_order:0,material_cost:500,labour_cost:100,calc_audit:null}],entries:[{id:uuid(10),quote_component_id:manual,raw_value:1,value_after_waste:1,sort_order:0}],sources:[{kind:'manual_area',row:a,verification:verification(a,'geom-a',6)},{kind:'takeoff',row:t,verification:verification(t,'geom-b',6)}],coverageComplete:true,context:{company_id:co,currency:'NZD',bootstrap_collection_id:collection,collections:[{id:collection,currency:'NZD'}]},libraries:[{id:roof,company_id:co,collection_id:collection,name:'Covering',is_active:true,measurement_type:'area',component_type:'main',default_material_rate:12,default_labour_rate:8,default_waste_type:'none',default_waste_percent:0,default_waste_fixed:0,default_pitch_type:'rafter',pricing_strategy:'per_pack_area',pack_size:20,pack_price:100,pack_coverage_m2:null}],memory:[rule()],policyRevision:h(policy),nowMs:1000,requesterId:user.id,genericTradesEnabled:false};
}
const preview=(s=fixture())=>prepareCanonicalEstimate(scope,s);
const append=(s:CanonicalSnapshot,p:DraftPlan)=>{s.components.push(...p.components.map(c=>componentRow(scope,c)));s.entries.push(...p.components.flatMap(entryRows));};
const codes=(s:CanonicalSnapshot)=>preview(s).decision?.issues.map(i=>i.code)??[];
const changeSource=(s:CanonicalSnapshot,index:number,fn:(src:VerifiedSource)=>void)=>{const src=s.sources[index];fn(src);src.verification!.rowRevision=h(src.row);};
test('two compatible canonical sources become one native pack line, with independent quantity/cost oracle',()=>{
 const s=fixture(),p=preview(s);assert.equal(p.state,'prepared');assert.equal(p.lineCount,1);assert.deepEqual(p.directCosts,{currency:'NZD',material:100,labour:96,direct:196});const c=p.plan!.components[0];assert.equal(c.entries.length,2);assert.equal(c.final_quantity,12);assert.equal(c.priced_quantity,1);assert.equal(c.area_id,area);assert.equal(p.customerQuoteTotal,null);
 assert.equal(c.material_cost,Math.ceil((6+6)/20)*100);assert.equal(c.labour_cost,(6+6)*8);assert.equal((c.calc_audit.intelligence_measurement_binding as {links:unknown[]}).links.length,2);
});
test('preview identity is stable across timestamps and source ordering; exact readback and repeated goal do not duplicate',()=>{
 const s=fixture(),p=preview(s);const changed=structuredClone(s);changed.nowMs+=1000;changed.sources.reverse();assert.equal(preview(changed).previewDigest,p.previewDigest);
 const before=structuredClone(s);append(s,p.plan!);assert.equal(verifyCanonicalReadback(before,s,p.plan!).length,64);assert.equal(preview(s).state,'already_priced');assert.deepEqual(s.components[0],before.components[0]);assert.deepEqual(s.entries[0],before.entries[0]);
});
test('manual or prior Intelligence line changed by human cannot be overwritten or duplicated',()=>{
 const s=fixture(),p=preview(s);append(s,p.plan!);s.components[1].material_cost=999;assert.ok(codes(s).includes('existing_component_requires_reconciliation'));
 const g=fixture();g.components[0].component_library_id=roof;g.components[0].quote_roof_area_id=area;assert.ok(codes(g).includes('existing_component_requires_reconciliation'));
});
test('readback rejects partial write, altered manual row, mutated source, wrong entry parent, wrong native price',()=>{
 for(const mutate of [(s:CanonicalSnapshot)=>s.entries.pop(),(s:CanonicalSnapshot)=>s.components[0].material_cost=0,(s:CanonicalSnapshot)=>s.sources[1].row.measurement_value=8,(s:CanonicalSnapshot)=>s.entries[1].quote_component_id=manual,(s:CanonicalSnapshot)=>s.components[1].material_cost=1]){
  const before=fixture(),p=preview(before).plan!,after=structuredClone(before);append(after,p);mutate(after);assert.throws(()=>verifyCanonicalReadback(before,after,p));}
});
test('stale source and duplicate geometry produce one decision, not a partial commercial estimate',()=>{
 const s=fixture();s.sources[1].row.measurement_value=7;assert.ok(codes(s).includes('source_verification_required'));assert.equal(preview(s).directCosts,null);
 const t=fixture();t.sources[1].verification!.geometryKey='geom-a';assert.ok(codes(t).includes('duplicate_geometry'));assert.equal(preview(t).plan,null);
 const k=fixture();k.coverageComplete=false;assert.ok(codes(k).includes('scope_coverage_required'));
});
test('pack variant, custom calculation, unknown pitch and mixed basis fail closed',()=>{
 for(const [mutate,code] of [[(s:CanonicalSnapshot)=>s.libraries[0].sold_by='lineal','specialist_calculation_required'],[(s:CanonicalSnapshot)=>s.libraries[0].units_per_area_enabled=true,'specialist_calculation_required'],[(s:CanonicalSnapshot)=>s.libraries[0].pricing_strategy='per_pack_length','pack_unit_mismatch'],[(s:CanonicalSnapshot)=>s.sources[1].verification!.pitchDegrees=null,'pitch_required'],[(s:CanonicalSnapshot)=>{s.sources[0].verification!.basis='actual';s.sources[0].verification!.pitchDegrees=null;},'mixed_component_basis_or_pitch']] as const){const s=fixture();mutate(s);assert.ok(codes(s).includes(code),code);}
});
test('independent conversion and pitch/waste oracle, including imperial source, one pooled purchase',()=>{
 const s=fixture();s.libraries[0].default_waste_type='percent';s.libraries[0].default_waste_percent=10;
 s.areas[0].calc_pitch_degrees=30;s.sources[0].verification=verification(s.areas[0],'geom-a',6,'m2','plan',30);
 changeSource(s,1,x=>{x.row.measurement_unit='feet';x.row.measurement_value=100;x.verification=verification(x.row,'geom-b',100,'ft2','plan',30);});
 const r=preview(s),c=r.plan!.components[0];const round=(n:number)=>Math.round(n*10000)/10000;const expected=round(round(6/Math.cos(Math.PI/6)*1.1)+round(round(100*.09290304)/Math.cos(Math.PI/6)*1.1));
 assert.ok(Math.abs(c.final_quantity-expected)<.0003,`${c.final_quantity} vs ${expected}`);assert.equal(c.material_cost,Math.ceil(expected/20)*100);assert.ok(Math.abs(c.labour_cost-expected*8)<.003);
});
test('company mapping may be overridden only by approved job mapping, not proposed, expired or user memory',()=>{
 const s=fixture();s.memory.push(rule({id:'bad',state:'proposed',approval:undefined}),rule({id:'expired',expiresAtMs:500}),rule({id:'user-map',scope:{kind:'user',companyId:co,userId:user.id}}));assert.equal(preview(s).state,'prepared');
 s.memory.push(rule({id:'job-map',scope:{kind:'job',companyId:co,quoteId},content:JSON.stringify({schema:'estimate_mapping_v1',libraryId:roof,pitchType:'none',zeroMaterialApproved:false,zeroLabourApproved:false})}));assert.equal(preview(s).plan!.components[0].pitch_type,'none');
 s.memory.push(rule({id:'job-map2',scope:{kind:'job',companyId:co,quoteId}}));assert.ok(codes(s).includes('duplicate_mapping'));
});
test('cross-tenant rows, unknown currency and released or digital quote never write',()=>{
 const s=fixture();s.libraries[0].company_id=uuid(99);assert.throws(()=>preview(s));const g=fixture();g.quote.currency='USD';assert.throws(()=>preview(g));
 for(const patch of [{status:'confirmed'},{entry_mode:'digital'},{shared:true},{acceptance_token:'issued'}]){const s=fixture();Object.assign(s.quote,patch);assert.ok(codes(s).includes('draft_not_editable'));}
});
test('standalone builder arithmetic remains explicit: direct cost is not customer price',()=>{
 const p=preview(),cost=p.directCosts!;const summary=computeBuilderSummary([{materialCost:cost.material,labourCost:cost.labour},{materialCost:500,labourCost:100}],{materialMarginPct:10,labourMarginPct:20,taxRate:0},50,[{id:'t',name:'Tax',rate_percent:15,include_in_quote:true,include_in_labor:false}]);assert.ok(Math.abs(summary.adjustedGrandTotal-(600*1.1+196*1.2+50)*1.15)<1e-9);assert.equal(p.customerQuoteTotal,null);
});
class Store implements IntelligenceStore{
 now=1000;revoked=false;readAllowed=true;writeAllowed=true;manualLock=false;badReadback=false;failBeforeCommit=false;loseAfterCommit=false;appendCount=0;
 state:CompanyState={enabled:true,policy:structuredClone(policy),memory:[],jobs:[{scope,revision:1,inputHash:h('job'),tasks:[],reservations:[],uploads:[],approvals:[],outbox:[],audit:[]}]};
 snapshot=fixture();receipts:EstimateReceipt[]=[];
 private active=new WeakMap<Transaction,{snapshot:CanonicalSnapshot;receipts:EstimateReceipt[]}>();
 get job(){return this.state.jobs[0];}get g(){return this.job.assistantGoals![0];}get task(){return this.job.tasks[0];}
 async transact<T>(s:JobScope,a:Actor,fn:(tx:Transaction)=>T):Promise<T>{
  const company=structuredClone(this.state),job=company.jobs[0];const tx:Transaction={company,job,authority:{scope:s,actorId:a.id,entitled:true,revoked:this.revoked,demo:false,permittedActions:company.policy.enabledActions,policyVersion:company.policy.version,jobRevision:job.revision},canControl:true,canReview:true,nowMs:this.now,approverAuthorized:()=>true};
  const data={snapshot:structuredClone(this.snapshot),receipts:structuredClone(this.receipts)};this.active.set(tx,data);const oldCount=data.receipts.length;const value=fn(tx);const writes=data.receipts.length>oldCount;
  if(writes&&this.failBeforeCommit){this.failBeforeCommit=false;throw Error('rollback');}
  this.state=company;this.snapshot=data.snapshot;this.receipts=data.receipts;
  if(writes&&this.loseAfterCommit){this.loseAfterCommit=false;throw Error('lost response');}
  return structuredClone(value);
 }
 ports:CanonicalEstimatePorts={load:(tx,requester)=>({...structuredClone(this.active.get(tx)!.snapshot),requesterId:requester,nowMs:tx.nowMs,policyRevision:h(tx.company.policy)}),canRead:(_tx,who)=>who===user.id&&this.readAllowed,canCommit:(_tx,who)=>who===user.id&&this.writeAllowed&&!this.manualLock,
  append:(tx,p)=>{this.appendCount++;const s=this.active.get(tx)!.snapshot;append(s,p);if(this.badReadback)s.components.at(-1)!.labour_cost=0;},receipt:(tx,k)=>this.active.get(tx)!.receipts.find(r=>r.previewDigest===k)??null,saveReceipt:(tx,r)=>this.active.get(tx)!.receipts.push(r)};
 goalPorts:GoalPorts={requesterAuthorized:(_tx,id)=>id===user.id&&this.readAllowed,draftWriteAuthorized:()=>this.writeAllowed&&!this.manualLock,inputRevision:(tx,g)=>canonicalDependency(this.ports.load(tx,g.requesterId)),classify:(tx,g,op,r)=>{
  const s=this.ports.load(tx,g.requesterId);if(op.kind==='model')return {state:'success',progressHash:h('model'),actualMicros:1,reason:'model'};
  if(op.kind==='reversible_draft'){const result=r as EstimateCommitResult;return classifyCanonicalCommit(s,result,'receipt'in result?this.ports.receipt(tx,result.receipt.previewDigest):null);}
  const result=r as ReturnType<typeof preview>;const fresh=preview(s);assert.equal(result.state,fresh.state);assert.equal(result.previewDigest,fresh.previewDigest);return {state:result.state==='needs_input'?'needs_input':'success',progressHash:result.previewDigest??h('priced'),actualMicros:0,reason:result.state,evidenceRef:result.previewDigest??result.decision?.id};
 },reconcile:(tx,g,ref)=>{const r=this.ports.receipt(tx,ref);assert.ok(r&&r.attemptKey===g.pending!.key&&receiptCurrent(this.ports.load(tx,g.requesterId),r));return {state:'success',progressHash:r.readbackDigest,actualMicros:0,reason:'reconciled',evidenceRef:ref};},goalAchieved:(tx,g)=>this.active.get(tx)!.receipts.some(r=>r.taskId===g.taskId&&receiptCurrent(this.ports.load(tx,g.requesterId),r))};
}
async function setup(f=new Store()){
 const runtime=new GoalRuntime(f,f.goalPorts);const task=await runtime.open(scope,user,'goal','Price and save measured draft',h('initial'),{maxCalls:10,maxIdentical:2,maxNoProgress:5});const claimed=await runtime.claim(scope,worker,task.id,task.version,1000);const lease:Lease={taskId:task.id,ownerId:worker.id,fence:claimed.fence};const service=new CanonicalEstimateService(f,f.ports),registry=bindGoalRegistry(runtime,scope,worker,lease,canonicalEstimateTools(service,scope,worker,lease),{[PREVIEW_ESTIMATE.name]:PREVIEW_ESTIMATE,[COMMIT_ESTIMATE.name]:COMMIT_ESTIMATE});
 const runPreview=()=>registry[PREVIEW_ESTIMATE.name].handler({},{companyId:co}) as Promise<ReturnType<typeof preview>>;
 const runCommit=(key:string)=>registry[COMMIT_ESTIMATE.name].handler({preview_digest:key},{companyId:co}) as Promise<EstimateCommitResult|{state:'goal_held';reason:string}>;
 return {f,runtime,lease,service,registry,runPreview,runCommit};
}
test('one shared goal: preview, authorized commit, native readback, receipt and verified completion',async()=>{
 const {f,runtime,lease,runPreview,runCommit}=await setup();const p=await runPreview();assert.equal(p.state,'prepared');assert.equal(f.snapshot.components.length,1);assert.equal('plan'in p,false);await assert.rejects(runtime.complete(scope,worker,lease));
 f.now+=10;const c=await runCommit(p.previewDigest!);assert.equal(c.state,'committed');assert.equal(f.snapshot.components.length,2);assert.equal(f.snapshot.entries.length,3);assert.equal(f.receipts.length,1);assert.equal(f.job.tasks.length,1);assert.equal(f.job.outbox.length,0);assert.equal((await runtime.complete(scope,worker,lease)).status,'completed');
});
test('same preview replay is idempotent, not a second insert or receipt',async()=>{const {f,runPreview,runCommit}=await setup();const p=await runPreview();assert.equal((await runCommit(p.previewDigest!)).state,'committed');assert.equal((await runCommit(p.previewDigest!)).state,'already_committed');assert.equal(f.appendCount,1);assert.equal(f.receipts.length,1);});
test('manual edit after preview requires refresh; no overwritten component or duplicate draft',async()=>{const {f,runPreview,runCommit}=await setup();const p=await runPreview();f.snapshot.components[0].material_cost=777;const r=await runCommit(p.previewDigest!);assert.equal(r.state,'refresh_preview');assert.equal(f.snapshot.components[0].material_cost,777);assert.equal(f.appendCount,0);const fresh=await runPreview();assert.notEqual(p.previewDigest,fresh.previewDigest);assert.equal((await runCommit(fresh.previewDigest!)).state,'committed');});
test('changed approved rate after preview holds stale command; refreshed preview prices new rate',async()=>{const {f,runPreview,runCommit}=await setup();const p=await runPreview();f.snapshot.libraries[0].pack_price=200;assert.equal((await runCommit(p.previewDigest!)).state,'refresh_preview');assert.equal(f.appendCount,0);const fresh=await runPreview();assert.equal(fresh.directCosts!.material,200);assert.equal((await runCommit(fresh.previewDigest!)).state,'committed');});
test('no general prepare grant, no manual lock override, no direct service bypass',async()=>{const {f,runPreview,runCommit,service,lease}=await setup();const p=await runPreview();await assert.rejects(service.commit(scope,worker,lease,p.previewDigest!),/admitted/);f.writeAllowed=false;await assert.rejects(runCommit(p.previewDigest!),/draft write authorization/);f.writeAllowed=true;f.manualLock=true;await assert.rejects(runCommit(p.previewDigest!),/draft write authorization/);assert.equal(f.appendCount,0);});
test('readback failure and failed atomic commit leave every canonical row and receipt unchanged',async()=>{for(const mode of ['badReadback','failBeforeCommit'] as const){const {f,runPreview,runCommit}=await setup();const p=await runPreview();f[mode]=true;const baseline=canonicalBaseline(f.snapshot);assert.equal((await runCommit(p.previewDigest!)).state,'goal_held');assert.equal(canonicalBaseline(f.snapshot),baseline);assert.equal(f.receipts.length,0);assert.ok(f.g.pending);}});
test('lost response after write is reconciled from actual receipt; never execute the insert again',async()=>{const {f,runtime,lease,runPreview,runCommit}=await setup();const p=await runPreview();f.loseAfterCommit=true;assert.equal((await runCommit(p.previewDigest!)).state,'goal_held');assert.equal(f.receipts.length,1);assert.equal(f.appendCount,1);await runtime.reconcile(scope,worker,lease.taskId,f.task.version,p.previewDigest!);assert.equal(f.g.pending,null);assert.equal(f.appendCount,1);});
test('unresolved measurement returns one decision and stops commit, without a separate workflow',async()=>{const f=new Store();f.snapshot.sources[1].verification=null;const {runPreview,runCommit}=await setup(f);const p=await runPreview();assert.equal(p.state,'needs_input');assert.ok(p.decision);assert.equal(f.task.status,'waiting_for_input');await assert.rejects(runCommit(h('fake')));assert.equal(f.appendCount,0);});
test('actual existing runModelLoop chooses canonical tools and settles one verified goal',async()=>{
 const {f,runtime,lease,registry}=await setup();let hop=0;let streamed=0;
 const step=bindGoalModelStep(runtime,scope,worker,lease,{name:'model_hop',version:'v1',action:'analyze_documents',kind:'model',modelId:'model',reserveMicros:5},async(input:ChatTurnInput):Promise<ChatTurnResult>=>{
  input.onToken('speculation');hop++;const common={tokensIn:10,tokensOut:5,totalTokens:15};if(hop===1)return {...common,text:'',toolCalls:[{id:'a',name:PREVIEW_ESTIMATE.name,arguments:'{}'}]};if(hop===2){const p=preview({...f.snapshot,nowMs:f.now});return {...common,text:'',toolCalls:[{id:'b',name:COMMIT_ESTIMATE.name,arguments:JSON.stringify({preview_digest:p.previewDigest})}]};}return {...common,text:'Saved draft',toolCalls:[]};});
 const r=await runModelLoop({messages:[{role:'user',content:'Price and save'}],registry,context:{companyId:co,runId:'run',signal:new AbortController().signal} as ToolContext,guard:async()=>{await runtime.heartbeat(scope,worker,lease,1000);},step,signal:new AbortController().signal,speed:true,telemetry:new TurnTelemetry('run','model'),onText:{delta:()=>{streamed++;},discard:()=>{}}});
 assert.equal(r.content,'Saved draft');assert.equal(f.receipts.length,1);assert.equal(streamed,0);assert.equal(f.job.tasks.length,1);assert.equal((await runtime.complete(scope,worker,lease)).status,'completed');
});
test('independent synthetic accuracy and throughput: 100 deterministic varied pack quantities',()=>{
 const started=performance.now();for(let i=1;i<=100;i++){const s=fixture();const a=i*.25,b=i*.5;const row=s.areas[0];row.calc_plan_sqm=a;row.computed_sqm=a;s.sources[0].verification=verification(row,'geom-a',a);changeSource(s,1,x=>{x.row.measurement_value=b;x.verification=verification(x.row,'geom-b',b);});const p=preview(s);assert.equal(p.directCosts?.material,Math.ceil((a+b)/20)*100);assert.equal(p.directCosts?.labour,(a+b)*8);}
 const elapsed=performance.now()-started;console.log(`R6.3 benchmark: 100 mixed-source native previews, 100 independent cost checks, ${elapsed.toFixed(1)} ms (isolated, no DB/network)`);
 assert.ok(elapsed<10000,'synthetic throughput ceiling (not a production SLA)');
});

test('admission fingerprint binds exact preview digest, not only tool name',async()=>{const {f,runtime,lease,service,runPreview}=await setup();const p=await runPreview();let rejected=false;await runtime.execute(scope,worker,lease,COMMIT_ESTIMATE,{preview_digest:h('different')},async()=>{try{return await service.commit(scope,worker,lease,p.previewDigest!);}catch(e){rejected=true;assert.match(String(e),/admitted arguments/);throw e;}});assert.ok(rejected);assert.equal(f.appendCount,0);});
test('receipt cannot name unrelated manual row or a different preview',async()=>{const {f,runPreview,runCommit}=await setup();const p=await runPreview();await runCommit(p.previewDigest!);const r=f.receipts[0];assert.ok(receiptCurrent(f.snapshot,r));assert.equal(receiptCurrent(f.snapshot,{...r,componentIds:[manual]}),false);assert.equal(receiptCurrent(f.snapshot,{...r,previewDigest:h('other')}),false);});
test('whole-job and area product scope must not overlap',()=>{const s=fixture();s.components[0].component_library_id=roof;assert.ok(codes(s).includes('overlapping_component_scope'));});
test('native structural transport preserves all existing rows and entries',()=>{const s=fixture(),p=preview(s).plan!,t=nativeStructuralTransport(s,p);assert.deepEqual(t.before.areas,t.after.areas);assert.deepEqual(t.before.components,t.after.components.slice(0,t.before.components.length));assert.equal(t.after.components.at(-1)!.entries.length,2);s.quote.updated_at='changed';assert.throws(()=>nativeStructuralTransport(s,p));});
test('source projection uses canonical rows, transaction memory and scope coverage; missing calibration held',async()=>{const f=new Store();await f.transact(scope,worker,tx=>{tx.company.memory=[rule()];const s=fixture();const raw:RawEstimateRows={quote:s.quote,areas:s.areas,components:s.components,entries:s.entries,area_entries:s.areaEntries,context:s.context,libraries:s.libraries,genericTradesEnabled:false,takeoff:[s.sources[1].row],pages:[{id:page,quote_id:quoteId,session_id:uuid(30),image_revision:'current',calibration_metadata:null}],sessions:[{id:uuid(30),quote_id:quoteId,version:1}]};const c=canonicalSourceCatalog(tx,scope,raw);const areaRow=c.sources.find(x=>x.kind==='manual_area')!,takeoffRow=c.sources.find(x=>x.kind==='takeoff')!;const selection:SourceSelection={catalogRevision:c.revision,selected:[{kind:'manual_area',id:area,verification:verification(areaRow.row,'geom-a',6)},{kind:'takeoff',id:takeoff,verification:verification(takeoffRow.row,'geom-b',6)}],excluded:[{kind:'manual_entry',id:uuid(10),reason:'already priced scaffold'}]};const projected=projectCanonicalSnapshot(tx,scope,user.id,raw,selection);assert.equal(projected.coverageComplete,true);assert.equal(projected.memory.length,1);assert.equal(projected.sources.find(x=>x.kind==='takeoff')!.verification,null);assert.ok(codes(projected).includes('source_verification_required'));raw.sessions[0].version=2;assert.equal(projectCanonicalSnapshot(tx,scope,user.id,raw,selection).coverageComplete,false);return null;});});

test('native calibrated geometry is recomputed; tampered stored quantity and image revision are held',async()=>{const f=new Store();await f.transact(scope,worker,tx=>{const s=fixture();const metadata=encodeCalibrationMetadata({accepted:[{id:'ref',source:'manual',candidateId:null,referenceId:null,candidateRevision:null,sceneP1:{x:0,y:0},sceneP2:{x:10,y:0},confirmedDistance:10,confirmedUnit:'m',originalLabelText:null,valueCorrected:false}],workingUnit:'meters',imageRevision:'current'});const raw:RawEstimateRows={quote:s.quote,areas:s.areas,components:s.components,entries:s.entries,area_entries:s.areaEntries,context:s.context,libraries:s.libraries,genericTradesEnabled:false,takeoff:[s.sources[1].row],pages:[{id:page,quote_id:quoteId,session_id:uuid(30),image_revision:'current',calibration_metadata:metadata}],sessions:[{id:uuid(30),quote_id:quoteId,version:1}]};const current=()=>canonicalSourceCatalog(tx,scope,raw).sources.find(x=>x.kind==='takeoff')!.row.calibrationCurrent;assert.equal(current(),true);raw.takeoff[0].measurement_value=7;assert.equal(current(),false);raw.takeoff[0].measurement_value=6;raw.pages[0].image_revision='changed';assert.equal(current(),false);return null;});});

test('R6.5A candidate: distinct plan pitches share pack purchase, preserve explicit zero and exact readback',()=>{
 const s=fixture();s.sources[1].verification!.pitchDegrees=60;
 s.libraries[0].pack_size=20;
 const p=preview(s);assert.equal(p.state,'prepared');const c=p.plan!.components[0];
 assert.equal(c.final_quantity,18);assert.equal(c.material_cost,100);assert.equal(c.labour_cost,144);
 assert.deepEqual(c.entries.map(e=>e.pitch_degrees).sort((a,b)=>Number(a)-Number(b)),[0,60]);
 const after=structuredClone(s);append(after,p.plan!);assert.equal(verifyCanonicalReadback(s,after,p.plan!).length,64);
 assert.equal(preview(after).state,'already_priced');
});
test('R6.5A candidate: approved zero pack price is valid; unapproved zero remains held',()=>{
 const s=fixture();s.libraries[0].pack_price=0;assert.ok(codes(s).includes('pack_price_missing'));
 const content=JSON.parse(s.memory[0].content);content.zeroMaterialApproved=true;s.memory[0].content=JSON.stringify(content);
 const p=preview(s);assert.equal(p.state,'prepared');assert.equal(p.directCosts!.material,0);assert.equal(p.plan!.components[0].priced_quantity,1);
});

test('R6.5B canonical source catalog rejects crossing geometry, count mismatch and conflicting calibration',async()=>{const f=new Store();await f.transact(scope,worker,tx=>{const s=fixture();const ref={id:'ref',source:'manual' as const,candidateId:null,referenceId:null,candidateRevision:null,sceneP1:{x:0,y:0},sceneP2:{x:10,y:0},confirmedDistance:10,confirmedUnit:'m' as const,originalLabelText:null,valueCorrected:false};const metadata=encodeCalibrationMetadata({accepted:[ref],workingUnit:'meters',imageRevision:'current'});const raw:RawEstimateRows={quote:s.quote,areas:s.areas,components:s.components,entries:s.entries,area_entries:s.areaEntries,context:s.context,libraries:s.libraries,genericTradesEnabled:false,takeoff:[{...s.sources[1].row}],pages:[{id:page,quote_id:quoteId,session_id:uuid(30),image_revision:'current',calibration_metadata:metadata}],sessions:[{id:uuid(30),quote_id:quoteId,version:1}]};const row=()=>canonicalSourceCatalog(tx,scope,raw).sources.find(x=>x.kind==='takeoff')!.row;raw.takeoff[0].canvas_points=[{x:0,y:0},{x:10,y:8},{x:10,y:0},{x:0,y:10}];raw.takeoff[0].measurement_value=10;assert.equal(row().calibrationCurrent,false);raw.takeoff[0].measurement_type='point';raw.takeoff[0].canvas_points=[{x:1,y:2}];raw.takeoff[0].measurement_value=2;assert.equal(row().calibrationCurrent,false);raw.takeoff[0].measurement_value=1;assert.equal(row().calibrationCurrent,true);raw.pages[0].calibration_metadata=encodeCalibrationMetadata({accepted:[ref,{...ref,id:'ref2',sceneP1:{x:0,y:1},sceneP2:{x:10,y:1},confirmedDistance:15}],workingUnit:'meters',imageRevision:'current'});assert.equal(row().measurementDiagnostic,'conflicting_calibration');return null;});});
