/** Runs the real owner server dispatcher. External services are test doubles;
 * controller, calibration, native permission parser, quantities, costs, review
 * fingerprinting and CAS dispatch execute from application source. No sockets,
 * paid model calls, hosted database or commercial write are available here. */
import {test,after,before} from 'node:test';
import assert from 'node:assert/strict';
import * as modules from 'node:module';
import {readFileSync,existsSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {initialState,type State} from '../../app/lib/intelligence/owner-pilot/core';
import {parsePdfPaths} from '../../app/lib/intelligence/structured-geometry/pdf-evidence';
import {parseDossier} from '../../app/lib/intelligence/structured-geometry/roof-recognition';
import {ownerCalibration,candidateGroups,type EstimatingAgent} from '../../app/lib/intelligence/owner-pilot/estimating-agent';
import {scopeText} from '../../app/lib/intelligence/roofing/intake-scope';
import {ownerClientResult} from '../../app/lib/intelligence/owner-pilot/client-result';

type Data=Record<string,any>;
const root=resolve(import.meta.dirname,'../..'),fixtures=process.env.QC_PLAN_REVIEW_FIXTURES!;
const company='11111111-1111-4111-8111-111111111111',user='22222222-2222-4222-8222-222222222222',collection='33333333-3333-4333-8333-333333333333',jobId='44444444-4444-4444-8444-444444444444',host='isolated.example.test';
const sourceBytes=readFileSync(resolve(fixtures,'hip.pdf'));
const raw=JSON.parse(readFileSync(resolve(fixtures,'hip-paths.json'),'utf8')),dr=JSON.parse(readFileSync(resolve(fixtures,'hip-dossier.json'),'utf8'));
const document=parsePdfPaths(raw,raw.sourceHash,1),dossier=parseDossier(dr,raw.sourceHash);
const clone=<T>(value:T):T=>JSON.parse(JSON.stringify(value));
const sections=['quotes','draft_quotes','orders','invoices','components','customers','emails','billing','settings'];
let h:Data;
function reset(){
 const state:State={...initialState('Synthetic source job',scopeText(['covering'],'')),source:{hash:raw.sourceHash,name:'synthetic.pdf',bytes:sourceBytes.length},dossier:clone(dossier),pdfNativePage:1,pdfEvidence:{document:clone(document)}};
 h={job:{id:jobId,company_id:company,user_id:user,revision:1,state,updated_at:new Date().toISOString()},writes:0,claims:0,used:0,workerCalls:0,providerCalls:0,permissionReads:0,workerError:false,sourceChanged:false,
  actor:{id:user,is_anonymous:false},profile:{id:user,company_id:company,role:'owner'},entitled:true,
  runtime:{user_id:user,company_id:company,workspace_slug:'isolated-test',phases:{p1:true,p2:true,p3:true,p4:false},permissions:Object.fromEntries(sections.map(s=>[s,'edit'])),permission_revision:1,history_after:null,write_policy:null},
  collection:{id:collection,company_id:company,name:'Default',currency:'NZD',is_bootstrap:true},
  rows:[{id:'55555555-5555-4555-8555-555555555555',company_id:company,collection_id:collection,name:'Roof covering',component_type:'main',measurement_type:'area',is_active:true,is_system:false,pricing_setup_practice:false,sold_by:'area',default_material_rate:12,default_labour_rate:8,default_waste_type:'none',default_waste_percent:0,default_waste_fixed:0,default_pitch_type:'rafter',pricing_strategy:'per_unit'}],rules:[],
  provider:async()=>{throw Error('Unexpected model request');}};
 (globalThis as Data).__QC_OWNER_ORCHESTRATION=h;
 Object.assign(process.env,{QC_INTELLIGENCE_OWNER_HOST:host,QC_INTELLIGENCE_OWNER_COMPANY:company,QC_INTELLIGENCE_OWNER_PILOT:'true',QC_INTELLIGENCE_ENVIRONMENT:'isolated',QC_INTELLIGENCE_ESTIMATING_AGENT:'true',QC_INTELLIGENCE_OWNER_OPENAI:'false',QC_INTELLIGENCE_ROOF_COST_REVIEW_QUALIFIED:'true',QC_INTELLIGENCE_ROOF_METHODS_QUALIFIED:'false',QC_INTELLIGENCE_ROOF_3D_QUALIFIED:'false',QC_INTELLIGENCE_SCAN_ROUTING_QUALIFIED:'false',SMART_ASSISTANT_V2_ENABLED:'false',QC_INTELLIGENCE_OWNER_MAX_CALLS:'8'});
 delete process.env.QC_INTELLIGENCE_OPENAI_API_KEY;delete process.env.QC_INTELLIGENCE_AGENT_MODEL;delete process.env.OPENAI_API_KEY;delete process.env.QC_INTELLIGENCE_VISION_MODEL;
 h.db={from:(table:string)=>new Query(table),rpc:async(name:string,p:Data)=>{
  if(name==='sa_v2_runtime'){h.permissionReads++;const value=clone(h.runtime);if(h.revokePermissionAfter&&h.permissionReads>=h.revokePermissionAfter)value.permission_revision++;return {data:value,error:null};}
  if(name==='claim_intelligence_owner_scan'){
   if(p.p_company!==company||p.p_user!==user||p.p_job!==jobId||p.p_revision!==h.job.revision||h.used>=p.p_cap)return {data:null,error:{code:'40001'}};
   h.used++;h.claims++;h.job={...h.job,state:clone(p.p_state),revision:h.job.revision+1};return {data:[project(h.job,'id,revision,state,updated_at')],error:null};
  }
  throw Error(`Unexpected RPC ${name}`);
 },auth:{getUser:async()=>({data:{user:h.actor},error:null})},storage:{from:(bucket:string)=>({download:async(path:string)=>{assert.equal(bucket,'intelligence-owner-private');assert.equal(path,`${company}/${user}/${jobId}/source.pdf`);return {data:new Blob([h.sourceChanged?Buffer.from('changed'):sourceBytes]),error:null};}})}};
 return h;
}
function project(row:Data,columns:string){if(columns==='*')return clone(row);return Object.fromEntries(columns.split(',').map(k=>[k,clone(row[k]??null)]));}
function field(row:Data,key:string){return key.replace(/->>?/g,'.').split('.').reduce((v,k)=>v?.[k],row as any);}
class Query{
 private filters:((r:Data)=>boolean)[]=[];private columns='*';private maximum=Infinity;private ordering:{key:string;ascending:boolean}|undefined;private patch:Data|undefined;private options:Data={};
 constructor(private table:string){}
 select(columns:string,options:Data={}){this.columns=columns;this.options=options;return this;}
 eq(k:string,v:unknown){this.filters.push(r=>field(r,k)===v);return this;}
 neq(k:string,v:unknown){this.filters.push(r=>field(r,k)!==v);return this;}
 is(k:string,v:unknown){this.filters.push(r=>(field(r,k)??null)===v);return this;}
 gt(k:string,v:string){this.filters.push(r=>field(r,k)>v);return this;}
 in(k:string,v:unknown[]){this.filters.push(r=>v.includes(field(r,k)));return this;}
 order(key:string,options:Data={}){this.ordering={key,ascending:options.ascending!==false};return this;}
 limit(n:number){this.maximum=n;return this;}
 update(patch:Data){assert.equal(this.table,'intelligence_owner_jobs','No commercial table write is supported by this harness');this.patch=patch;return this;}
 async maybeSingle(){const out=await this.result();return {...out,data:out.data?.[0]??null};}
 then(resolveValue:(value:Data)=>unknown,reject?:(error:unknown)=>unknown){return this.result().then(resolveValue,reject);}
 private async result(){
  const tables:Record<string,Data[]>={intelligence_owner_jobs:[h.job],intelligence_owner_budget:[{company_id:company,reserved_calls:h.used}],intelligence_owner_rules:h.rules,companies:[{id:company,default_currency:'NZD'}],component_collections:[h.collection],component_library:h.rows};
  if(!Object.hasOwn(tables,this.table))throw Error(`Unexpected table ${this.table}`);
  let rows=tables[this.table].filter(r=>this.filters.every(f=>f(r)));
  if(this.patch){if(rows.length){h.job={...h.job,...clone(this.patch)};h.writes++;rows=[h.job];}}
  if(this.ordering){const o=this.ordering;rows=[...rows].sort((a,b)=>String(field(a,o.key)).localeCompare(String(field(b,o.key)))*(o.ascending?1:-1));}
  const count=rows.length;rows=rows.slice(0,this.maximum);
  return {data:this.options.head?null:rows.map(r=>project(r,this.columns)),count,error:null};
 }
}
const envNames=['QC_INTELLIGENCE_OWNER_HOST','QC_INTELLIGENCE_OWNER_COMPANY','QC_INTELLIGENCE_OWNER_PILOT','QC_INTELLIGENCE_ENVIRONMENT','QC_INTELLIGENCE_ESTIMATING_AGENT','QC_INTELLIGENCE_OWNER_OPENAI','QC_INTELLIGENCE_ROOF_COST_REVIEW_QUALIFIED','QC_INTELLIGENCE_ROOF_METHODS_QUALIFIED','QC_INTELLIGENCE_ROOF_3D_QUALIFIED','QC_INTELLIGENCE_SCAN_ROUTING_QUALIFIED','SMART_ASSISTANT_V2_ENABLED','QC_INTELLIGENCE_OWNER_MAX_CALLS','QC_INTELLIGENCE_OPENAI_API_KEY','QC_INTELLIGENCE_AGENT_MODEL','OPENAI_API_KEY','QC_INTELLIGENCE_VISION_MODEL'];
const oldEnv=Object.fromEntries(envNames.map(k=>[k,process.env[k]]));
const prefix='const h=()=>globalThis.__QC_OWNER_ORCHESTRATION;';
const stubs=new Map<string,string>();
const stub=(path:string,source:string)=>stubs.set(path.startsWith('app/')?pathToFileURL(resolve(root,path)).href:path,prefix+source);
stub('server-only','export {};');
stub('openai',`export default class OpenAI {constructor(options){h().clientOptions=options;this.responses={create:async request=>{h().providerCalls++;return h().provider(request)}};this.chat={completions:{create:async()=>{throw Error('Unexpected legacy scan')}}};}}`);
stub('sharp',`export default function sharp(){throw Error('Unexpected image processing');}`);
stub('app/lib/supabase/server.ts',`export const requireUser=async()=>h().actor;export const requireCompanyContext=async()=>h().profile;export const createSupabaseServerClient=async()=>h().db;`);
stub('app/lib/supabase/admin.ts',`export const createAdminClient=()=>h().db;`);
stub('app/lib/demo/context.ts',`export const isDemoCompany=async()=>false;`);
stub('app/lib/billing/entitlements.ts',`export const loadCompanyEntitlements=async()=>({isActive:h().entitled});`);
stub('app/lib/intelligence/roofing/component-vocabulary.server.ts',`export const readRoofComponentMetadata=async()=>({available:false,concepts:[],assignments:[]});`);
stub('app/lib/intelligence/structured-geometry/worker.server.ts',`export const geometryWorkerConfigured=()=>true,ifcWorkerQualified=()=>false,supplierPdfQualified=()=>false;export const geometryWorkerStatus=async()=>'ready';export const extractDossier=async()=>h().job.state.dossier;export const extractPdfPaths=async(bytes,hash,page)=>{h().workerCalls++;if(h().workerError)throw Error('Processor unavailable');return {...h().document,page,sourceHash:hash}};export const extractModel=async()=>{throw Error('Unexpected model worker')};export const extractSupplierPdf=extractModel;`);
const unused:Record<string,string[]>={
 'app/lib/downloads/intelligence.ts':['intelligenceSheets'],'app/lib/downloads/tabular.ts':['exportOptions'],
 'app/lib/intelligence/structured-geometry/offcuts.ts':['trialModelOffcuts','trialPdfOffcuts'],'app/lib/intelligence/owner-pilot/offcuts.ts':['trialOffcuts'],
 'app/lib/intelligence/roofing/reviewed-handoff.server.ts':['handoffDestinations','stageReviewedHandoff','confirmReviewedHandoff'],
 'app/lib/pricing-setup/bip-native-preview.ts':['previewNativeSupplierCost','nativeSupplierDraftSnapshot'],
 'app/lib/pricing-setup/domain.ts':['pricingDraftSchema'],
 'app/lib/pricing-setup/bip-native-review.server.ts':['calculateBipNativeReview','projectBipNativeComponent'],
 'app/lib/intelligence/owner-pilot/bip-defaults.ts':['executeHistoricalDefaults'],
 'app/lib/intelligence/owner-pilot/bip-service.ts':['executeBip'],
 'app/lib/intelligence/owner-pilot/bip-interview-service.ts':['executeInterview'],
 'app/lib/intelligence/owner-pilot/bip-knowledge.ts':['readBipKnowledge'],
 'app/lib/intelligence/owner-pilot/bip-native-activation.ts':['nativeActivationReceiptColumns','nativeActivationReadColumns'],
 'app/lib/billing/company-type.ts':['resolveBillingType'],'app/lib/billing/component-capacity.ts':['readComponentCapacity'],
};
for(const [path,names]of Object.entries(unused))stub(path,names.map(name=>`export const ${name}=()=>{throw Error('Unexpected unrelated operation ${name}')};`).join('\n'));
const register=(modules as unknown as {registerHooks:(hooks:Data)=>{deregister:()=>void}}).registerHooks;
let hook:{deregister:()=>void};let owner:typeof import('../../app/lib/intelligence/owner-pilot/server');
before(async()=>{
 reset();h.document=clone(document);
 hook=register({resolve(specifier:string,context:Data,nextResolve:Function){
  let key=specifier;
  if(specifier.startsWith('@/'))key=pathToFileURL(resolve(root,specifier.slice(2))).href;
  else if(specifier.startsWith('.')&&context.parentURL?.startsWith('file:'))key=new URL(specifier,context.parentURL).href;
  if(key.startsWith('file:')&&!key.endsWith('.ts'))key+='.ts';
  const source=stubs.get(key)??stubs.get(specifier);
  if(source)return {url:'data:text/javascript,'+encodeURIComponent(source),shortCircuit:true};
  if(specifier.startsWith('@/'))specifier=pathToFileURL(resolve(root,specifier.slice(2))).href;
  if(specifier.startsWith('.')||specifier.startsWith('file:')){
   const url=new URL(specifier,context.parentURL??pathToFileURL(root+'/')).href;
   for(const suffix of['','.ts','.tsx','.js','/index.ts'])if(existsSync(fileURLToPath(url)+suffix))try{return nextResolve(url+suffix,context);}catch{}
  }
  return nextResolve(specifier,context);
 },load(url:string,context:Data,nextLoad:Function){
  if(url.startsWith('data:text/javascript,'))return {format:'module',source:decodeURIComponent(url.slice('data:text/javascript,'.length)),shortCircuit:true};
  return nextLoad(url,context);
 }});
 owner=await import(pathToFileURL(resolve(root,'app/lib/intelligence/owner-pilot/server.ts')).href);
});
after(()=>{hook?.deregister();for(const [key,value]of Object.entries(oldEnv)){if(value===undefined)delete process.env[key];else process.env[key]=value;}delete(globalThis as Data).__QC_OWNER_ORCHESTRATION;});
async function command(action:string,fields:Data={}){const access=await owner.authorize(host);return await owner.execute(access,host,{action,id:jobId,revision:h.job.revision,...fields}) as Data;}
async function untilReview(){for(let i=0;i<25;i++){if(h.job.state.estimatingAgent?.stage==='review')return;await command('agent-next');}throw Error('Native process did not reach review');}
function ai(){Object.assign(process.env,{QC_INTELLIGENCE_OWNER_OPENAI:'true',QC_INTELLIGENCE_OPENAI_API_KEY:'unused-test-only-key'});}
function modelReply(tool:string,args:Data){return {id:'response-local-test',status:'completed',output:[{type:'function_call',call_id:'call-local-test',name:tool,arguments:JSON.stringify(args),status:'completed'}],usage:{input_tokens:100,output_tokens:20}};}

test('owner authorization uses the exact isolated tenant/host and rejects anonymous, inactive and other tenants',async()=>{
 reset();assert.equal((await owner.authorize(host)).company,company);await assert.rejects(owner.authorize('app.quote-core.com'));
 h.actor.is_anonymous=true;await assert.rejects(owner.authorize(host));h.actor.is_anonymous=false;h.entitled=false;await assert.rejects(owner.authorize(host));h.entitled=true;h.profile.company_id=user;await assert.rejects(owner.authorize(host));
});
test('provider readiness is independent from legacy vision configuration and never exposes its key',async()=>{
 reset();Object.assign(process.env,{QC_INTELLIGENCE_OWNER_OPENAI:'true',OPENAI_API_KEY:'unused-legacy-test-key',QC_INTELLIGENCE_VISION_MODEL:'legacy-model'});
 let r=await command('get');assert.equal(r.live,true);assert.equal(r.agentLive,false);assert.ok(!JSON.stringify(r).includes('unused-legacy-test-key'));
 delete process.env.OPENAI_API_KEY;delete process.env.QC_INTELLIGENCE_VISION_MODEL;ai();r=await command('get');assert.equal(r.live,false);assert.equal(r.agentLive,true);
 await assert.rejects(command('agent-start',{mode:'agent',consent:false}),/not configured or authorized/);assert.equal(h.claims,0);
});
test('real native dispatcher reaches consolidated review at provisional scale with zero model claims, then calibrates and saves final owner review',async()=>{
 reset();h.document=clone(document);ai();await command('agent-start',{mode:'agent',consent:true});await untilReview();
 assert.equal(h.job.state.pdfEvidence.agentCalibration.method,'provisional');assert.ok(h.job.state.estimatingAgent.prepared.estimate);assert.equal(h.claims,0);assert.equal(h.providerCalls,0);
 await assert.rejects(command('roof-cost-agent-preview'),/confirmed current calibration/);
 const rev=h.job.revision;await command('agent-calibrate',{calibration:{sourceHash:raw.sourceHash,page:1,confirmed:true,method:'owner-scale',denominator:72/.0254/100}});assert.equal(h.job.revision,rev+1);await untilReview();
 const preview=(await command('roof-cost-agent-preview')).agentReviewPreview;assert.ok(preview);const before=h.writes;
 await command('roof-cost-agent-confirm',{fingerprint:preview.fingerprint,approved:true});assert.equal(h.writes,before+1);assert.equal(h.job.state.estimatingAgent.revision,h.job.revision);
 const reopened=await command('roof-cost-read-reviewed',{source:'pdf'});assert.equal(reopened.preview.fingerprint,preview.fingerprint);assert.equal(h.claims,0);
 await assert.rejects(command('roof-cost-handoff-confirm',{source:'pdf',approved:true}),/native review/);
});
test('source hash changes, stale revisions and worker downtime retain saved evidence without paid retries',async()=>{
 reset();h.document=clone(document);await command('agent-start',{mode:'native'});const revision=h.job.revision,writes=h.writes;
 await assert.rejects(command('agent-next',{revision:revision-1}),/Job changed/);assert.equal(h.writes,writes);
 h.job.state.estimatingAgent.stage='extract';h.job.state.estimatingAgent.page=1;h.sourceChanged=true;
 await assert.rejects(command('agent-next'),/Original PDF changed/);assert.equal(h.workerCalls,0);
 h.sourceChanged=false;h.workerError=true;await command('agent-next');assert.equal(h.job.revision,revision+1);assert.equal(h.job.state.estimatingAgent.stage,'image');
 assert.equal(h.job.state.pdfEvidence.document.sourceHash,raw.sourceHash);assert.equal(h.claims,0);
 h.workerError=false;await command('agent-start',{mode:'native',page:1});h.job.state.estimatingAgent.stage='extract';await command('agent-next');assert.equal(h.job.state.estimatingAgent.stage,'assess');assert.equal(h.workerCalls,2);assert.equal(h.claims,0);
});
test('real provider decision reserves atomically once, saves the chosen native tool and strips private continuation at the API boundary',async()=>{
 reset();ai();const d=h.job.state.dossier;h.job.state.pdfEvidence=undefined;h.job.state.pdfNativePage=undefined;d.pageCount=2;d.pages=[1,2].map(page=>({page,status:'text',drawingIndex:false,roles:['roof-plan'],hits:[{kind:'roof-plan',line:1,excerpt:'Roof plan',degrees:[]}]}));
 h.provider=async(request:Data)=>{assert.equal(request.model,'gpt-6.2-sol');assert.equal(request.reasoning.effort,'medium');return modelReply('extract_page',{page:2,reason:'The supported second roof-plan title matches the job scope.'});};
 await command('agent-start',{mode:'agent',consent:true});const before=h.job.revision;await command('agent-next');
 assert.equal(h.job.revision,before+2);assert.equal(h.claims,1);assert.equal(h.used,1);assert.equal(h.providerCalls,1);assert.equal(h.job.state.estimatingAgent.stage,'extract');assert.equal(h.job.state.estimatingAgent.page,2);
 assert.ok(h.job.state.estimatingAgent.conversation);assert.equal(ownerClientResult({job:h.job}).job.state.estimatingAgent.conversation,undefined);
 assert.equal(h.job.state.estimatingAgent.receipts[0].usage.input,100);assert.equal(h.clientOptions.apiKey,'unused-test-only-key');assert.equal(h.clientOptions.maxRetries,0);
});
test('interrupted decision recovery retains reservation and original claim identity and rejects a late stale result',async()=>{
 reset();ai();h.job.state.pdfEvidence=undefined;h.job.state.pdfNativePage=undefined;h.job.state.dossier={...h.job.state.dossier,pageCount:2,pages:[1,2].map(page=>({page,status:'text',roles:['roof-plan'],hits:[{kind:'roof-plan',line:1,excerpt:'Roof plan',degrees:[]}]}))};
 let finish:(value:unknown)=>void=()=>{};let started:()=>void=()=>{};const begin=new Promise<void>(resolve=>{started=resolve;});h.provider=()=>{started();return new Promise(resolve=>{finish=resolve;});};
 await command('agent-start',{mode:'agent',consent:true});const pending=command('agent-next');await begin;
 const claimedId=h.job.state.estimatingAgent.running.id;await assert.rejects(command('agent-next'),/already running/);await assert.rejects(command('agent-recover'),/still be running/);
 // Advance the persisted clock representation only; no request is replayed.
 h.job.state.estimatingAgent.running.at=new Date(Date.now()-181000).toISOString();h.job.state.estimatingAgent.running.ruleVersions=['original-rule:1'];
 await command('agent-recover');const recoveredRevision=h.job.revision;
 assert.equal(h.job.state.estimatingAgent.receipts[0].status,'unknown');assert.equal(h.job.state.estimatingAgent.receipts[0].id,claimedId);assert.deepEqual(h.job.state.estimatingAgent.receipts[0].ruleVersions,['original-rule:1']);
 finish(modelReply('extract_page',{page:1,reason:'Late response.'}));await assert.rejects(pending,/Job changed/);assert.equal(h.job.revision,recoveredRevision);assert.equal(h.claims,1);assert.equal(h.providerCalls,1);
});
test('native costing honors RPC permissions even when the unrelated Smart Assistant UI gate is off',async()=>{
 reset();h.document=clone(document);await command('agent-start',{mode:'native'});await untilReview();assert.ok(h.job.state.estimatingAgent.prepared.estimate);assert.equal(process.env.SMART_ASSISTANT_V2_ENABLED,'false');
 h.runtime.permissions.components='read_only';const writes=h.writes;await assert.rejects(command('roof-cost-prepare-proposal'),/Cost review access unavailable/);assert.equal(h.writes,writes);
 h.runtime.permissions.components='edit';h.permissionReads=0;h.revokePermissionAfter=2;await assert.rejects(command('roof-cost-prepare-proposal'),/Estimating access changed/);assert.equal(h.writes,writes);
});


test('owner can replace an existing roof group and recalibration binds to the newly selected region',async()=>{
 reset();const r=JSON.parse(readFileSync(resolve(fixtures,'overhang-paths.json'),'utf8')),d=JSON.parse(readFileSync(resolve(fixtures,'overhang-dossier.json'),'utf8'));
 const p=parsePdfPaths(r,r.sourceHash,1),groups=candidateGroups(p);assert.ok(groups.length>1);
 const calibration=ownerCalibration(p,{sourceHash:p.sourceHash,page:1,confirmed:true,method:'owner-scale',denominator:100},undefined,groups[0].ids);
 const a:EstimatingAgent={version:1,sourceHash:p.sourceHash,mode:'native',stage:'review',page:1,tried:[1],group:0,receipts:[],message:'Previously selected group.',revision:h.job.revision,componentSelections:[{requirement:'covering',libraryId:h.rows[0].id,libraryRevision:'a'.repeat(64),reason:'Previous selection'}]};
 h.job.state={...h.job.state,source:{hash:p.sourceHash,name:'overhang.pdf',bytes:readFileSync(resolve(fixtures,'overhang.pdf')).length},dossier:parseDossier(d,p.sourceHash),pdfEvidence:{document:p,agentCalibration:calibration},estimatingAgent:a};
 await command('agent-select-group',{group:1});assert.equal(h.job.state.estimatingAgent.group,1);assert.equal(h.job.state.estimatingAgent.componentSelections,undefined);
 await command('agent-next');assert.notEqual(h.job.state.pdfEvidence.agentCalibration.viewId,calibration.viewId);assert.equal(h.job.state.pdfEvidence.agentCalibration.version,calibration.version!+1);assert.equal(h.claims,0);assert.equal(h.workerCalls,0);
});
