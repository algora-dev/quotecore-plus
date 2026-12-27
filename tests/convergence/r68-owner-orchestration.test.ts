/** Runs the real owner server dispatcher. External services are test doubles;
 * controller, calibration, native permission parser, quantities, costs, review
 * fingerprinting and CAS dispatch execute from application source. No sockets,
 * paid model calls, hosted database or commercial write are available here. */
import {test,after,before} from 'node:test';
import assert from 'node:assert/strict';
import * as modules from 'node:module';
import {readFileSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {deflateSync} from 'node:zlib';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {initialState,type State} from '../../app/lib/intelligence/owner-pilot/core';
import {parsePdfPaths} from '../../app/lib/intelligence/structured-geometry/pdf-evidence';
import {parseDossier} from '../../app/lib/intelligence/structured-geometry/roof-recognition';
import {AGENT_MAX_CALLS} from '../../app/lib/intelligence/owner-pilot/estimating-agent';
import {jobReasoningCalls,captureActiveSource,sourceStorageSegment} from '../../app/lib/intelligence/owner-pilot/job-sources';
import {makeBusinessPreference} from '../../app/lib/intelligence/owner-pilot/business-memory';
import {digest as nativeDigest} from '../../app/lib/intelligence/policy/approval';
import {scopeText} from '../../app/lib/intelligence/roofing/intake-scope';
import {ownerClientResult} from '../../app/lib/intelligence/owner-pilot/client-result';
import {parsePdfFootprintProposal,pdfFootprintQuantities} from '../../app/lib/intelligence/structured-geometry/pdf-footprint';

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
 const state:State=initialState('Synthetic attached drawings',scopeText(['covering'],''));
 h={job:{id:jobId,company_id:company,user_id:user,revision:1,state,updated_at:new Date().toISOString()},writes:0,claims:0,used:0,workerCalls:0,providerCalls:0,permissionReads:0,workerError:false,sourceChanged:false,
  actor:{id:user,is_anonymous:false},profile:{id:user,company_id:company,role:'owner'},entitled:true,
  runtime:{user_id:user,company_id:company,workspace_slug:'isolated-test',phases:{p1:true,p2:true,p3:true,p4:false},permissions:Object.fromEntries(sections.map(s=>[s,'edit'])),permission_revision:1,history_after:null,write_policy:null},
  collection:{id:collection,company_id:company,name:'Default',currency:'NZD',is_bootstrap:true},
  rows:[{id:'55555555-5555-4555-8555-555555555555',company_id:company,collection_id:collection,name:'Roof covering',component_type:'main',measurement_type:'area',is_active:true,is_system:false,pricing_setup_practice:false,sold_by:'area',default_material_rate:12,default_labour_rate:8,default_waste_type:'none',default_waste_percent:0,default_waste_fixed:0,default_pitch_type:'rafter',pricing_strategy:'per_unit'}],rules:[],
  storage:new Map<string,Buffer>(),storageCalls:[],workerRequests:[],dossierError:new Set<string>(),modelError:new Set<string>(),document:clone(document),
  provider:async()=>{throw Error('Unexpected model request');}};
 (globalThis as Data).__QC_R68_ORCHESTRATION=h;
 Object.assign(process.env,{QC_INTELLIGENCE_OWNER_HOST:host,QC_INTELLIGENCE_OWNER_COMPANY:company,QC_INTELLIGENCE_OWNER_PILOT:'true',QC_INTELLIGENCE_ENVIRONMENT:'isolated',QC_INTELLIGENCE_ESTIMATING_AGENT:'true',QC_INTELLIGENCE_OWNER_OPENAI:'false',QC_INTELLIGENCE_ROOF_COST_REVIEW_QUALIFIED:'true',QC_INTELLIGENCE_ROOF_METHODS_QUALIFIED:'false',QC_INTELLIGENCE_ROOF_3D_QUALIFIED:'false',QC_INTELLIGENCE_SCAN_ROUTING_QUALIFIED:'false',SMART_ASSISTANT_V2_ENABLED:'false',QC_INTELLIGENCE_OWNER_MAX_CALLS:'8'});
 delete process.env.QC_INTELLIGENCE_OPENAI_API_KEY;delete process.env.QC_INTELLIGENCE_AGENT_MODEL;delete process.env.OPENAI_API_KEY;delete process.env.QC_INTELLIGENCE_VISION_MODEL;
 h.db={from:(table:string)=>new Query(table),rpc:async(name:string,p:Data)=>{
  if(name==='sa_v2_runtime'){h.permissionReads++;const value=clone(h.runtime);if(h.revokePermissionAfter&&h.permissionReads>=h.revokePermissionAfter)value.permission_revision++;return {data:value,error:null};}
  if(name==='claim_intelligence_owner_scan'){
   if(p.p_company!==company||p.p_user!==user||p.p_job!==jobId||p.p_revision!==h.job.revision||h.used>=p.p_cap)return {data:null,error:{code:'40001'}};
   h.used++;h.claims++;h.job={...h.job,state:clone(p.p_state),revision:h.job.revision+1};return {data:[project(h.job,'id,revision,state,updated_at')],error:null};
  }
  throw Error(`Unexpected RPC ${name}`);
 },auth:{getUser:async()=>({data:{user:h.actor},error:null})},storage:{from:(bucket:string)=>({
  download:async(path:string)=>{recordStorage('download',bucket,path);const bytes=h.storage.get(bucket+'/'+path);return bytes?{data:new Blob([bytes]),error:null}:{data:null,error:{message:'Missing synthetic source'}};},
  createSignedUploadUrl:async(path:string,options:Data)=>{recordStorage('mint',bucket,path);assert.equal(options.upsert,false);return {data:{path,token:'local-upload-token'},error:null};},
  createSignedUrl:async(path:string)=>{recordStorage('open',bucket,path);return {data:{signedUrl:'https://retained.invalid/'+path},error:null};}
 })}};
 h.dossier=clone(dossier);h.modelDocument=modelDocument;return h;
}
function recordStorage(operation:string,bucket:string,path:string){
 assert.ok(['intelligence-owner-private','intelligence-geometry-private'].includes(bucket));
 assert.ok(path.startsWith(`${company}/${user}/${jobId}/files/`),'Storage access must use the authenticated tenant, actor, job and retained file ID');
 assert.ok(!path.includes('..'));h.storageCalls.push({operation,bucket,path});
}
function project(row:Data,columns:string){
 if(columns==='*')return clone(row);
 return Object.fromEntries(columns.split(',').map(column=>{
  const [name,expression=name]=column.split(':');
  const value=field(row,expression)??null;
  return [name,expression.includes('->>')&&value!==null?String(value):clone(value)];
 }));
}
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
 async insert(row:Data){assert.equal(this.table,'intelligence_owner_rules');h.rules.push(clone(row));return {error:null};}
 update(patch:Data){assert.equal(this.table,'intelligence_owner_jobs','No commercial table write is supported by this harness');this.patch=patch;return this;}
 async maybeSingle(){const out=await this.result();return {...out,data:out.data?.[0]??null};}
 then(resolveValue:(value:Data)=>unknown,reject?:(error:unknown)=>unknown){return this.result().then(resolveValue,reject);}
 private async result(){
  const tables:Record<string,Data[]>={intelligence_owner_jobs:[h.job],intelligence_owner_budget:[{company_id:company,reserved_calls:h.used}],intelligence_owner_rules:h.rules,companies:[{id:company,default_currency:'NZD'}],component_collections:[h.collection],component_library:h.rows};
  if(!Object.hasOwn(tables,this.table))throw Error(`Unexpected table ${this.table}`);
  let rows=tables[this.table].filter(r=>this.filters.every(f=>f(r)));
  if(this.patch){if(h.rejectNextCas){h.rejectNextCas=false;h.job={...h.job,revision:h.job.revision+1};rows=[];}else if(rows.length){h.job={...h.job,...clone(this.patch)};if(h.tamperNextSave){h.tamperNextSave=false;h.job.state.title+=' changed unexpectedly by storage';}h.writes++;rows=[h.job];}}
  if(this.ordering){const o=this.ordering;rows=[...rows].sort((a,b)=>String(field(a,o.key)).localeCompare(String(field(b,o.key)))*(o.ascending?1:-1));}
  const count=rows.length;rows=rows.slice(0,this.maximum);
  return {data:this.options.head?null:rows.map(r=>project(r,this.columns)),count,error:null};
 }
}
const envNames=['QC_INTELLIGENCE_OWNER_HOST','QC_INTELLIGENCE_OWNER_COMPANY','QC_INTELLIGENCE_OWNER_PILOT','QC_INTELLIGENCE_ENVIRONMENT','QC_INTELLIGENCE_ESTIMATING_AGENT','QC_INTELLIGENCE_OWNER_OPENAI','QC_INTELLIGENCE_ROOF_COST_REVIEW_QUALIFIED','QC_INTELLIGENCE_ROOF_METHODS_QUALIFIED','QC_INTELLIGENCE_ROOF_3D_QUALIFIED','QC_INTELLIGENCE_SCAN_ROUTING_QUALIFIED','SMART_ASSISTANT_V2_ENABLED','QC_INTELLIGENCE_OWNER_MAX_CALLS','QC_INTELLIGENCE_OPENAI_API_KEY','QC_INTELLIGENCE_AGENT_MODEL','OPENAI_API_KEY','QC_INTELLIGENCE_VISION_MODEL'];
const oldEnv=Object.fromEntries(envNames.map(k=>[k,process.env[k]]));
const prefix='const h=()=>globalThis.__QC_R68_ORCHESTRATION;';
const stubs=new Map<string,string>();
const stub=(path:string,source:string)=>stubs.set(path.startsWith('app/')?pathToFileURL(resolve(root,path)).href:path,prefix+source);
stub('server-only','export {};');
stub('openai',`export default class OpenAI {constructor(options){h().clientOptions=options;this.responses={create:async request=>{h().providerCalls++;return h().provider(request)}};this.chat={completions:{create:async()=>{throw Error('Unexpected legacy scan')}}};}}`);
stub('sharp',`export default function sharp(bytes){return {metadata:async()=>({format:bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))?'png':'unknown',width:bytes.readUInt32BE(16),height:bytes.readUInt32BE(20),pages:1})}};`);
stub('app/lib/supabase/server.ts',`export const requireUser=async()=>h().actor;export const requireCompanyContext=async()=>h().profile;export const createSupabaseServerClient=async()=>h().db;`);
stub('app/lib/supabase/admin.ts',`export const createAdminClient=()=>h().db;`);
stub('app/lib/demo/context.ts',`export const isDemoCompany=async()=>false;`);
stub('app/lib/billing/entitlements.ts',`export const loadCompanyEntitlements=async()=>({isActive:h().entitled});`);
stub('app/lib/intelligence/roofing/component-vocabulary.server.ts',`export const readRoofComponentMetadata=async()=>({available:false,concepts:[],assignments:[]});`);
stub('app/lib/intelligence/structured-geometry/worker.server.ts',`export const geometryWorkerConfigured=()=>true,ifcWorkerQualified=()=>false,supplierPdfQualified=()=>false;export const geometryWorkerStatus=async()=>'ready';
export const extractDossier=async(bytes,hash)=>{h().workerRequests.push({kind:'dossier',hash,bytes:bytes.length});if(h().dossierError.has(hash))throw Error('Native inventory unavailable');return {...h().dossier,sourceHash:hash};};
export const extractPdfPaths=async(bytes,hash,page)=>{h().workerCalls++;h().workerRequests.push({kind:'paths',hash,page,bytes:bytes.length});if(h().workerError)throw Error('Processor unavailable');return {...h().document,page,sourceHash:hash}};
export const extractModel=async(bytes,source,layer)=>{h().workerRequests.push({kind:'model',hash:source.hash,layer,bytes:bytes.length});if(h().modelError.has(source.hash))throw Error('Native CAD unavailable');return h().modelDocument(source,layer);};
export const extractSupplierPdf=async()=>{throw Error('Unexpected supplier worker')};`);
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
 reset();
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
after(()=>{hook?.deregister();for(const [key,value]of Object.entries(oldEnv)){if(value===undefined)delete process.env[key];else process.env[key]=value;}delete(globalThis as Data).__QC_R68_ORCHESTRATION;});
async function command(action:string,fields:Data={},nativeConfirm=false){const access=await owner.authorize(host);return await owner.execute(access,host,{action,id:jobId,revision:h.job.revision,...fields},undefined,nativeConfirm) as Data;}
async function untilReview(){for(let i=0;i<25;i++){if(h.job.state.estimatingAgent?.stage==='review')return;await command('agent-next');}throw Error('Native process did not reach review');}
function ai(){Object.assign(process.env,{QC_INTELLIGENCE_OWNER_OPENAI:'true',QC_INTELLIGENCE_OPENAI_API_KEY:'unused-test-only-key'});}

const fileId=(n:number)=>`77777777-7777-4777-8777-${String(n).padStart(12,'0')}`;
const hash=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex');
function png(seed=1,width=1000,height=800){
 // Valid deterministic PNGs are generated in memory. Sharp is a service double
 // for its metadata read only; the real provider checks the retained PNG/hash.
 const crc=(bytes:Buffer)=>{let value=0xffffffff;for(const byte of bytes){value^=byte;for(let bit=0;bit<8;bit++)value=value&1?0xedb88320^(value>>>1):value>>>1;}return(value^0xffffffff)>>>0;};
 const chunk=(name:string,data:Buffer)=>{const tag=Buffer.from(name),length=Buffer.alloc(4),check=Buffer.alloc(4);length.writeUInt32BE(data.length);check.writeUInt32BE(crc(Buffer.concat([tag,data])));return Buffer.concat([length,tag,data,check]);};
 const header=Buffer.alloc(13);header.writeUInt32BE(width);header.writeUInt32BE(height,4);header[8]=8;header[9]=0;
 const pixels=Buffer.alloc((width+1)*height,255);for(let y=0;y<height;y++)pixels[y*(width+1)]=0;pixels[1]=seed;
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',deflateSync(pixels)),chunk('IEND',Buffer.alloc(0))]);
}
const geometry=(dimension=true)=>({faces:[
 {name:'North face',points:[{x:100,y:100},{x:200,y:100},{x:200,y:140},{x:100,y:140}],pitch:Math.atan(.5)*180/Math.PI},
 {name:'South face',points:[{x:100,y:140},{x:200,y:140},{x:200,y:180},{x:100,y:180}],pitch:Math.atan(.5)*180/Math.PI}
],edges:[{kind:'ridge',points:[{x:100,y:140},{x:200,y:140}]}],notes:['Synthetic geometry only. Openings have not been established.'],dimension:dimension?{points:[{x:100,y:100},{x:200,y:100}],metres:10,label:'10 m'}:null});
function imageReply(dimension=true){return {id:`response-image-${h.providerCalls}`,model:'gpt-6.2-sol',status:'completed',output:[{type:'message',role:'assistant',status:'completed',content:[{type:'output_text',text:JSON.stringify(geometry(dimension))}]}],usage:{input_tokens:120,output_tokens:80}};}
function imageProvider(dimension=true){h.provider=async(request:Data)=>{
 assert.equal(request.model,'gpt-6.2-sol');assert.equal(request.reasoning.effort,'medium');assert.equal(request.store,false);
 assert.equal(request.text.format.name,'roof_geometry_candidate');assert.equal(request.text.format.strict,true);
 assert.match(request.input[0].content[1].image_url,/^data:image\/png;base64,/);
 return imageReply(dimension);
};}
function modelDocument(source:Data,layer:string){return {schemaVersion:1,format:source.format,sourceHash:source.hash,engine:'Native CAD service fixture',units:'INSUNITS=6; metres per unit 1',origin:[0,0,0],inventory:{'3DFACE':2},layers:{ROOF:2,NOTES:1},issues:[],faces:layer?[
 {id:'north',sourceRefs:['DXF:1:'+layer],outer:[[0,0,0],[10,0,0],[10,4,2],[0,4,2]],holes:[]},
 {id:'south',sourceRefs:['DXF:2:'+layer],outer:[[0,4,2],[10,4,2],[10,8,0],[0,8,0]],holes:[]}
]:[]};}
async function upload(kind:'image'|'pdf'|'dxf'|'reference',bytes:Buffer,n=1){
 const id=fileId(n),name=`retained-${n}.${kind==='image'?'png':kind==='reference'?'txt':kind}`;
 const minted=await command('file-mint',{fileId:id,name,kind,hash:hash(bytes),size:bytes.length});
 assert.equal(minted.fileId,id);assert(minted.upload);assert.equal(minted.upload.path,`${company}/${user}/${jobId}/files/${id}/source.${kind==='image'?'png':kind==='reference'?'bin':kind}`);
 h.storage.set(minted.upload.bucket+'/'+minted.upload.path,bytes);
 const registered=await command('file-register',{fileId:id});assert.equal(registered.registered,true);
 return {id,name,hash:hash(bytes),...minted.upload};
}
async function imageJob(dimension=true){reset();ai();imageProvider(dimension);const file=await upload('image',png());await command('file-primary',{fileId:file.id});await command('agent-start',{mode:'agent',consent:true});return file;}
async function confirmImage(metres=10){const s=h.job.state;return command('agent-image-calibrate',{calibration:{sourceHash:s.source.hash,imageHash:s.plan.hash,page:s.plan.page,confirmed:true,points:[{x:100,y:100},{x:200,y:100}],metres}});}
async function confirmPitches(){
 const s=h.job.state,scan=s.attempts.find((attempt:Data)=>attempt.scan?.imageHash===s.plan.hash)?.scan;
 assert(scan?.geometry.faces.every((face:Data)=>face.pitch===null));
 const pitch=Math.atan(.5)*180/Math.PI;
 await command('agent-image-pitches',{correction:{
  sourceHash:s.source.hash,imageHash:s.plan.hash,page:s.plan.page,scanId:scan.requestId,confirmed:true,
  evidence:'Two matched slopes in the reference elevation.',
  faces:scan.geometry.faces.map((_:Data,index:number)=>({faceId:'scan-face-'+(index+1),pitch})),
 }});
}
const measured=()=>h.job.state.estimatingAgent.prepared.estimate.lines[0].physical.value as number;
const near=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-6,`${a} != ${b}`);
async function finishJob(){for(let i=0;i<100;i++){if(h.job.state.jobSources?.processing?.status==='review')return;const result=await command('job-next');assert.equal(result.renderRequest,undefined,'This fixture must finish using retained native/image work');}throw Error('Single-job preparation did not finish');}
function rememberCheck(){
 const id='88888888-8888-4888-8888-888888888888';
 const record=makeBusinessPreference(company,user,id,{kind:'checklist',key:'lifting-access',category:'watch-out',title:'Check lifting access',guidance:'Inspect site access and confirm any lifting restriction.',requirement:null,profileFamily:null},'company',Date.now()-1000);
 h.rules.push({id,company_id:company,user_id:user,record,revoked_at:null});return record;
}
function rememberProduct(index:number){
 const id='99999999-9999-4999-8999-999999999999',product=h.rows[index];
 const record=makeBusinessPreference(company,user,id,{kind:'component',requirement:'covering',libraryId:product.id,libraryRevision:nativeDigest(product),collectionId:collection,collectionRevision:nativeDigest(h.collection),currency:'NZD',profileFamily:null},'company',Date.now()-1000);
 h.rules.push({id,company_id:company,user_id:user,record,revoked_at:null});
}
async function ambiguousImage(){
 await imageJob();h.rows[0].name='Longrun steel A';h.rows.push({...h.rows[0],id:'66666666-6666-4666-8666-666666666666',name:'Longrun steel B'});
 await command('agent-next');await confirmPitches();await command('agent-next');assert.equal(h.job.state.estimatingAgent.stage,'audit');
 const option=h.job.state.estimatingAgent.componentOptions.find((o:Data)=>o.requirement==='covering');assert.equal(option.items.length,2);return option;
}
test('covering preferences reject mismatched products with or without job-only confirmation',async()=>{
 reset();
 const replay=process.env.QC_INTELLIGENCE_HYBRID_REPLAY;
 if(replay){
  const saved=JSON.parse(readFileSync(replay,'utf8')).find((row:Data)=>row.state.title==='Test 333');
  assert.ok(saved);
  h.job={...h.job,state:saved.state,revision:saved.revision};
 }else{
  await imageJob();await command('agent-next');await confirmPitches();await untilReview();
  h.job.state.attempts[0].scan.geometry.notes=['The new roof calls for concrete roof tiles.'];
 }
 const {coveringProfileEvidence}=await import('../../app/lib/intelligence/roofing/component-vocabulary');
 assert.equal(coveringProfileEvidence(h.job.state),'tile');
 h.rows[0].name='Corrugate .40g';
 h.rows.push({...h.rows[0],id:'66666666-6666-4666-8666-666666666666',name:'Concrete roof tiles'});
 const fields=(product:Data)=>({requirement:'covering',libraryId:product.id,libraryRevision:nativeDigest(product),rememberForBusiness:true,profileFamily:'tile'});
 for(const confirmation of [{},{confirmProfile:'tile'},{profileFamily:null}]){
  await command('agent-select-component',{...fields(h.rows[0]),...confirmation});
  assert.equal(h.rules.length,0);
 }
 await command('agent-select-component',{...fields(h.rows[1]),profileFamily:'corrugated'});
 assert.equal(h.rules.length,0);
 await command('agent-select-component',fields(h.rows[1]));
 assert.equal(h.rules.length,1);
 assert.equal(JSON.parse(h.rules[0].record.content).libraryId,h.rows[1].id);
});

async function checkRequest(){const packet=(await command('get')).jobReview;const task=packet.tasks.find((t:Data)=>t.kind==='business'&&t.status!=='resolved');assert(task);return {packet,request:{packetFingerprint:packet.fingerprint,taskId:task.id,actionId:'acknowledge_check'}};}

test('image intake makes one Sol medium ScanAssist claim, prepares provisional native cost and recalibrates before saved final review',async()=>{
 const file=await imageJob();const initial=h.job.revision;await command('agent-next');
 assert.equal(h.claims,1);assert.equal(h.providerCalls,1);assert.equal(h.job.revision,initial+2);
 assert.equal(h.job.state.attempts[0].state,'completed');assert.equal(h.job.state.scanCalibration.status,'provisional');
 assert.equal(h.job.state.estimatingAgent.stage,'cost');assert.equal(h.job.state.attempts[0].scan.sourceHash,file.hash);
 await untilReview();assert.equal(h.job.state.estimatingAgent.prepared.estimate,null);
 assert.equal((await command('get')).jobReview.tasks.find((task:Data)=>task.id==='geometry:pitch').status,'held');
 await confirmPitches();await untilReview();const before=measured();near(before,80*Math.sqrt(1.25));
 const beforeGeometry=JSON.stringify(h.job.state.attempts[0].scan.geometry);
 await assert.rejects(command('roof-cost-agent-preview'),/confirmed current image calibration/);
 await confirmImage(20);await untilReview();near(measured(),before*4);assert.equal(JSON.stringify(h.job.state.attempts[0].scan.geometry),beforeGeometry);
 const preview=(await command('roof-cost-agent-preview')).agentReviewPreview;assert.equal(preview.source,'scan');assert.equal(preview.quantityApproved,false);assert.equal(preview.commercialAuthorized,false);
 await command('roof-cost-agent-confirm',{fingerprint:preview.fingerprint,approved:true});
 h.job=clone(h.job);const reopened=await command('roof-cost-read-reviewed',{source:'scan'});assert.equal(reopened.preview.fingerprint,preview.fingerprint);
 assert.equal(h.job.state.agentRoofReview.source,'scan');assert.equal(h.job.state.agentRoofReview.sourceFileId,file.id);assert.equal(h.job.state.roofCostReview.source,'scan');
 const workspace=h.job.state.jobSources.files.find((f:Data)=>f.id===file.id).workspace;assert.deepEqual(workspace.agentRoofReview,h.job.state.agentRoofReview);assert.deepEqual(workspace.roofCostReview,h.job.state.roofCostReview);assert.equal(workspace.estimatingAgent.revision,h.job.revision);
 assert.equal(h.providerCalls,1);assert.equal(h.claims,1);assert.equal(h.workerRequests.length,0);assert.equal(h.clientOptions.maxRetries,0);
});

test('image without any readable dimension retains geometry and offers a known-span remedy without inventing scale or repeating the model',async()=>{
 await imageJob(false);await command('agent-next');assert.equal(h.job.state.estimatingAgent.stage,'review');assert.equal(h.job.state.calibration,null);
 const scan=JSON.stringify(h.job.state.attempts[0].scan);assert.equal(h.job.state.estimatingAgent.prepared,undefined);
 const review=(await command('get')).jobReview,task=review.tasks.find((t:Data)=>t.id==='calibration:image');assert.equal(task.status,'held');assert(task.actions.some((a:Data)=>a.kind==='calibrate'));
 await command('agent-next');assert.equal(h.providerCalls,1);await confirmImage();await confirmPitches();await untilReview();near(measured(),80*Math.sqrt(1.25));
 assert.equal(JSON.stringify(h.job.state.attempts[0].scan),scan);assert.equal(h.claims,1);assert.equal(h.job.state.scanCalibration.status,'owner-confirmed');
});

test('an owner supplies missing image pitches through the real dispatcher and native cost/review updates without another model request',async()=>{
 const file=await imageJob();h.provider=async()=>{const response=imageReply();response.output[0].content[0].text=JSON.stringify({...geometry(),faces:geometry().faces.map(f=>({...f,pitch:null}))});return response;};
 await command('agent-next');await confirmImage();await untilReview();
 const raw=JSON.stringify(h.job.state.attempts[0].scan),s=h.job.state,correction={sourceHash:s.source.hash,imageHash:s.plan.hash,page:s.plan.page,scanId:s.attempts[0].scan.requestId,confirmed:true,evidence:'Roof elevation notes confirm both roof faces are 30 degrees.',faces:[{faceId:'scan-face-1',pitch:30},{faceId:'scan-face-2',pitch:30}]};
 let packet=(await command('get')).jobReview;assert.equal(packet.tasks.find((t:Data)=>t.id==='geometry:pitch').status,'held');assert.equal(s.estimatingAgent.prepared.estimate,null);
 const before=h.writes;await assert.rejects(command('agent-image-pitches',{correction:{...correction,actor:'forged'}}),/image pitch request/);assert.equal(h.writes,before);
 await command('agent-image-pitches',{correction});assert.equal(h.job.state.estimatingAgent.stage,'cost');assert.equal(h.job.state.estimatingAgent.revision,h.job.revision);assert.equal(h.job.state.imagePitchCorrection.actor,user);await untilReview();
 near(measured(),80/Math.cos(Math.PI/6));assert.equal(JSON.stringify(h.job.state.attempts[0].scan),raw);assert.equal(h.claims,1);assert.equal(h.providerCalls,1);
 packet=(await command('get')).jobReview;assert.equal(packet.tasks.some((t:Data)=>t.id==='geometry:pitch'&&t.status==='held'),false);
 const preview=(await command('roof-cost-agent-preview')).agentReviewPreview;await command('roof-cost-agent-confirm',{fingerprint:preview.fingerprint,approved:true});
 assert.equal(h.job.state.agentRoofReview.source,'scan');assert.equal(h.job.state.agentRoofReview.sourceHash,file.hash);
 await command('agent-image-pitches',{correction:{...correction,evidence:'Source revision changes both slopes to 35 degrees.',faces:correction.faces.map(f=>({...f,pitch:35}))}});assert.equal(h.job.state.agentRoofReview,undefined);await untilReview();
 near(measured(),80/Math.cos(35*Math.PI/180));await assert.rejects(command('roof-cost-agent-confirm',{fingerprint:preview.fingerprint,approved:true}),/changed|current|fingerprint/i);
 assert.equal(h.job.state.imagePitchCorrection.version,2);assert.equal(JSON.stringify(h.job.state.attempts[0].scan),raw);assert.equal(h.providerCalls,1);assert.equal(h.claims,1);
 h.job=clone(h.job);const reopened=await command('get');assert.equal(reopened.job.state.imagePitchCorrection.version,2);
 const workspace=h.job.state.jobSources.files.find((f:Data)=>f.id===file.id).workspace;assert.deepEqual(workspace.imagePitchCorrection,h.job.state.imagePitchCorrection);
});

async function failedPdfJob(legacyStraightRidge=false,legacyDimension=true){
 reset();ai();
 const file=await upload('pdf',sourceBytes);h.dossierError.add(file.hash);
 await command('job-start',{mode:'native'});await finishJob();
 await command('job-start',{mode:'agent',consent:true});await command('job-next');
 assert.equal((await command('job-next')).renderRequest.needsPage,true);
 await command('agent-image-page',{page:1});
 assert.equal((await command('job-next')).renderRequest.page,1);
 const image=png(),imageHash=hash(image),renderFrame={sourceHash:file.hash,page:1,width:500,height:400,rotation:0};
 const minted=await command('agent-plan-mint',{page:1,hash:imageHash,size:image.length,renderFrame});
 const path=minted.upload.bucket+'/'+minted.upload.path;
 h.storage.set(path,image);
 await command('agent-plan-register',{page:1,hash:imageHash});
 h.provider=async()=>{
  const reply=imageReply(),invalid=geometry();invalid.faces.push(invalid.faces[0]);
  reply.output[0].content[0].text=JSON.stringify(invalid);
  return reply;
 };
 await finishJob();
 assert.equal(h.job.state.attempts[0].state,'failed');
 if(legacyStraightRidge){
  // Simulate a persisted receipt rejected by the earlier two-point parser.
  const result=geometry(legacyDimension);result.edges[0].points.splice(1,0,{x:150,y:140});
  const rawOutput=JSON.stringify({...result,faces:result.faces.map(f=>({...f,pitch:null}))});
  for(const state of [h.job.state,h.job.state.jobSources.files[0].workspace])state.attempts[0].receipt.rawOutput=rawOutput;
 }
 h.job=clone(h.job);
 return {file,image,path};
}

function conditionalFootprint(){
 const refs=['left','top','right','bottom'];
 const proposal={
  schemaVersion:1,reviewRequired:true,commercialAuthorized:false,sourceRotation:270,
  existingLabel:[20,100],proposedLabel:[40,100],scaleRestriction:'Do not scale except for Building Control purposes.',
  pitchEvidence:[{page:1,degrees:39,label:'Roof plan 39°'},{page:2,degrees:22,label:'Elevation 22°'}],
  scaleBar:{a:[20,30],b:[303.5,30],metres:5,denominator:50,refs:['bar']},
  full:{ring:[[40,120],[320,120],[320,360],[40,360]],refs},
  addition:{ring:[[260,120],[320,120],[320,210],[260,210]],refs,hatchRefs:['hatch']},
 };
 return {proposal,refs:new Set([...refs,'bar','hatch'])};
}

test('conditional vector footprint preserves restrictions and rejects invalid ref, scale and addition evidence',()=>{
 const {proposal,refs}=conditionalFootprint();
 const parsed=parsePdfFootprintProposal(proposal,720,576,refs);
 const q=pdfFootprintQuantities(parsed);
 near(q.fullAreaM2,67200*(5/283.5)**2);
 near(q.additionAreaM2,5400*(5/283.5)**2);
 near(q.retainedAreaM2,q.fullAreaM2-q.additionAreaM2);
 assert.deepEqual(parsed.pitchEvidence.map(x=>x.degrees),[39,22]);
 assert.throws(()=>parsePdfFootprintProposal({...proposal,scaleBar:{...proposal.scaleBar,denominator:100}},720,576,refs),/printed scale/);
 assert.throws(()=>parsePdfFootprintProposal({...proposal,full:{...proposal.full,refs:[...proposal.full.refs,'missing']}},720,576,refs),/Unbound/);
 assert.throws(()=>parsePdfFootprintProposal({...proposal,addition:{...proposal.addition,ring:[[310,120],[350,120],[350,210],[310,210]]}},720,576,refs),/inside/);
});

test('a restricted printed bar is applied only by explicit owner choice with zero additional AI calls',async()=>{
 reset();ai();imageProvider(false);
 const {proposal,refs}=conditionalFootprint();
 h.document={...h.document,width:720,height:576,roofProposal:undefined,topology:{...h.document.topology,held:true,cells:[]},
  footprintProposal:parsePdfFootprintProposal(proposal,720,576,refs)};
 const file=await upload('pdf',sourceBytes);
 await command('job-start',{mode:'native'});await finishJob();
 await command('agent-saved-roof-fallback',{consent:true});
 assert.equal((await command('agent-next')).renderRequest.page,1);
 const image=png(),imageHash=hash(image),renderFrame={sourceHash:file.hash,page:1,width:720,height:576,rotation:270};
 const minted=await command('agent-plan-mint',{page:1,hash:imageHash,size:image.length,renderFrame});
 h.storage.set(minted.upload.bucket+'/'+minted.upload.path,image);
 await command('agent-plan-register',{page:1,hash:imageHash});
 await command('agent-next');
 const scan=h.job.state.attempts[0].scan;
 const fields={sourceHash:file.hash,imageHash,page:1,scanId:scan.requestId,confirmed:true};
 const claims=h.claims,calls=h.providerCalls;
 for(const invalid of [{confirmed:false},{scanId:'stale'},{metres:2}]){
  await assert.rejects(command('agent-image-scale-override',{...fields,...invalid}),/acknowledge/i);
 }
 await command('agent-image-scale-override',fields);
 const reopened=await command('get'),s=reopened.job.state;
 assert.deepEqual(s.attempts[0].scan,scan);
 assert.equal(s.calibration.metres,5);
 assert.equal(s.scanCalibration.status,'provisional');
 assert.ok(s.scanCalibration.printedOverride);
 assert.equal(s.estimatingAgent.stage,'review');
 assert(reopened.jobReview.tasks.some((t:Data)=>t.id==='calibration:restriction'&&t.status==='held'));
 const revision=h.job.revision;
 await command('agent-image-scale-override',fields);
 assert.equal(h.job.revision,revision);
 assert.equal(h.claims,claims);
 assert.equal(h.providerCalls,calls);
});

test('a new native job records conditional proposed footprint and finishes without a paid call',async()=>{
 reset();ai();
 const {proposal,refs}=conditionalFootprint();
 h.document={...h.document,footprintProposal:parsePdfFootprintProposal(proposal,720,576,refs)};
 await upload('pdf',sourceBytes);
 await command('job-start',{mode:'native'});
 await finishJob();
 const reopened=await command('get'),s=reopened.job.state;
 assert.equal(s.pdfEvidence.document.footprintProposal.commercialAuthorized,false);
 assert.equal(s.estimatingAgent.stage,'review');
 assert.equal(s.estimatingAgent.mode,'native');
 assert.equal(s.attempts.length,0);
 assert.equal(h.providerCalls,0);
 assert.equal(h.claims,0);
});

const footprintAcceptance=[process.env.QC_FOOTPRINT_REAL_PDF,process.env.QC_FOOTPRINT_REAL_PATH_RESULT,process.env.QC_FOOTPRINT_REAL_DOSSIER];
test('the retained acceptance PDF reaches whole-roof conditional review with no AI reservation', {skip:!footprintAcceptance.every(path=>path&&existsSync(path))},async()=>{
 reset();ai();
 const [pdfPath,resultPath,dossierPath]=footprintAcceptance as string[];
 const pdf=readFileSync(pdfPath),sourceHash=hash(pdf);
 h.document=parsePdfPaths(JSON.parse(readFileSync(resultPath,'utf8')),sourceHash,3);
 h.dossier=parseDossier(JSON.parse(readFileSync(dossierPath,'utf8')),sourceHash);
 await upload('pdf',pdf);
 await command('job-start',{mode:'agent',consent:true});
 await finishJob();
 const {job,jobReview,candidate}=await command('get');
 const retained=job.state.pdfEvidence.document;
 assert.equal(retained.page,3);
 assert.equal(retained.sourceHash,sourceHash);
 const {footprintProposal}=retained;
 assert.equal(footprintProposal.sourceRotation,270);
 assert.equal(footprintProposal.scaleBar.denominator,50);
 assert.equal(footprintProposal.scaleBar.metres,5);
 assert.match(footprintProposal.scaleRestriction,/Building Control/i);
 assert.deepEqual([...new Set<number>(footprintProposal.pitchEvidence.map((item:{degrees:number})=>item.degrees))].sort((a,b)=>a-b),[22,39]);
 const q=pdfFootprintQuantities(footprintProposal);
 assert.ok(Math.abs(q.fullAreaM2-82.25)<.08);
 assert.ok(Math.abs(q.additionAreaM2-30.04)<.08);
 assert.equal(candidate,null);
 assert(jobReview.tasks.some((task:Data)=>task.kind==='calibration'&&task.status==='held'));
 assert.equal(h.providerCalls,0);
 assert.equal(h.claims,0);
 assert.equal(job.state.agentRoofReview,undefined);
});

test('a saved image job can read the same page footprint once without replacing the earlier attempt',async()=>{
 const {file}=await failedPdfJob(true);
 const {proposal,refs}=conditionalFootprint();
 h.document={...h.document,footprintProposal:parsePdfFootprintProposal(proposal,720,576,refs)};
 const before=clone(h.job.state.attempts),calls=h.providerCalls,claims=h.claims,workerCalls=h.workerCalls;
 await assert.rejects(command('agent-pdf-footprint',{sourceHash:file.hash,page:2}),/current saved roof page/);
 await assert.rejects(command('agent-pdf-footprint',{sourceHash:'f'.repeat(64),page:1}),/current saved PDF/);
 await command('agent-pdf-footprint',{sourceHash:file.hash,page:1});
 await command('agent-pdf-footprint',{sourceHash:file.hash,page:1});
 const s=(await command('get')).job.state;
 assert.deepEqual(s.attempts,before);
 assert.equal(s.pdfEvidence.document.page,1);
 assert.ok(s.pdfEvidence.document.footprintProposal.scaleRestriction);
 assert.equal(h.providerCalls,calls);
 assert.equal(h.claims,claims);
 assert.equal(h.workerCalls,workerCalls+1);
});

test('visual scale analysis recovers one failed PDF receipt and holds quantities until the selected roof view is confirmed',async()=>{
 const {file,image,path}=await failedPdfJob(true,false);
 const failed=clone(h.job.state.attempts[0]),calls=h.providerCalls,claims=h.claims;
 const target={sourceHash:file.hash,imageHash:hash(image),page:1,scanId:failed.receipt.requestId};
 const request={...target,consent:true};
 const roofBar={kind:'scale-bar',label:'5 m',metres:5,denominator:100,a:{x:50,y:260},b:{x:333.5,y:260}};
 const floorBar={kind:'scale-bar',label:'5 m',metres:5,denominator:50,a:{x:50,y:680},b:{x:617,y:680}};
 const views=[
  {id:'roof',label:'Roof plan',kind:'roof',bounds:{x:80,y:80,width:150,height:120},denominator:100,notToScale:false,spans:[roofBar]},
  {id:'floor',label:'Floor plan',kind:'floor',bounds:{x:20,y:350,width:700,height:370},denominator:50,notToScale:false,spans:[floorBar]},
 ];
 // The earlier native retry left the job awaiting an image. There is neither
 // a current approved dimension or an independent PDF frame from the worker.
 for(const s of [h.job.state,h.job.state.jobSources.files[0].workspace]){
  s.estimatingAgent.stage='image';s.estimatingAgent.extraction='native';
  s.calibration={points:[roofBar.a,roofBar.b],metres:8};
  s.scanCalibration={sourceHash:file.hash,imageHash:'f'.repeat(64),page:1,version:1,status:'owner-confirmed',reason:'Previous image'};
 }
 h.workerError=true;
 h.provider=async(input:Data)=>{
  h.scaleRequest=input;
  return {id:'scale-only-1',model:'gpt-6.2-sol',status:'completed',output_text:JSON.stringify({views}),usage:{input_tokens:100,output_tokens:60}};
 };
 await assert.rejects(command('agent-image-scale-evidence',{...request,consent:false}),/Authorize/);
 await assert.rejects(command('agent-image-scale-evidence',{...request,scanId:'stale'}),/current PDF/);
 await assert.rejects(command('agent-image-scale-evidence',{...request,views}),/Unexpected/);
 h.storage.set(path,png(2));
 await assert.rejects(command('agent-image-scale-evidence',request),/source bytes changed/);
 h.storage.set(path,image);
 assert.equal(h.providerCalls,calls);assert.equal(h.claims,claims);
 await command('agent-image-scale-evidence',request);
 assert.equal(h.providerCalls,calls+1);assert.equal(h.claims,claims+1);
 assert.equal(h.scaleRequest.text.format.name,'drawing_view_scale_evidence');
 assert.equal(h.scaleRequest.text.format.strict,true);assert.equal(h.scaleRequest.store,false);
 assert.equal(h.scaleRequest.input[0].content[1].image_url,'data:image/png;base64,'+image.toString('base64'));
 h.job=clone(h.job);
 const reopened=await command('get'),s=reopened.job.state,attempt=s.attempts[0],proof=attempt.scan?.scaleEvidence;
 assert.equal(s.attempts.length,1);assert.equal(attempt.state,'completed');assert.equal(attempt.id,failed.id);
 assert.deepEqual(attempt.receipt,failed.receipt);assert.equal(attempt.scan.requestId,failed.receipt.requestId);
 assert.equal(attempt.scan.geometry.dimension,null);assert.deepEqual(attempt.scan.geometry.edges[0].points,geometry().edges[0].points);
 assert.equal(proof.selectedViewId,'roof');assert.equal(proof.status,'provisional');assert.equal(proof.views.length,2);
 assert.equal(s.estimatingAgent.extraction,'image');assert.equal(s.estimatingAgent.stage,'review');
 assert.equal(s.estimatingAgent.receipts.at(-1).id,'scale-only-1');assert.equal(jobReasoningCalls(s),2);
 assert.equal(s.scanCalibration.status,'provisional');
 assert.equal(s.scanCalibration.imageHash,hash(image));
 assert.deepEqual(s.calibration,{points:[roofBar.a,roofBar.b],metres:5});
 assert(reopened.jobReview.tasks.some((task:Data)=>task.id==='calibration:image'&&task.status==='held'));
 assert.equal(s.agentRoofReview,undefined);assert.equal(s.roofCostReview,undefined);
 assert.deepEqual(s.jobSources.files[0].workspace.attempts[0].scan.scaleEvidence,proof);
 await command('agent-image-scale-evidence',request);
 const accept={...target,viewId:'roof',confirmed:true};
 for(const invalid of [{viewId:'floor'},{confirmed:false},{page:2},{imageHash:'c'.repeat(64)},{metres:50},{points:[floorBar.a,floorBar.b]}])
  await assert.rejects(command('agent-image-scale-confirm',{...accept,...invalid}));
 assert.equal(h.job.state.scanCalibration.status,'provisional');
 await command('agent-image-scale-confirm',accept);
 assert.equal(h.job.state.scanCalibration.status,'owner-confirmed');assert.equal(h.job.state.estimatingAgent.stage,'cost');
 assert.equal(h.job.state.estimatingAgent.mode,'native');
 assert.deepEqual(h.job.state.calibration,s.calibration);assert.equal(h.job.state.agentRoofReview,undefined);
 assert.equal(h.providerCalls,calls+1);assert.equal(h.claims,claims+1);
});

test('saved PDF recovery validates the original image receipt once, holds mixed-sheet scale and pitch, and makes no new request',async()=>{
 const {path,image}=await failedPdfJob(true);
 const before=clone(h.job.state),old=before.attempts[0],workers=h.workerRequests.length;
 const packet=(await command('get')).jobReview;
 assert(packet.tasks.some((t:Data)=>t.id==='geometry:unavailable'&&t.status==='held'));
 assert(!packet.tasks.some((t:Data)=>t.id==='calibration:image'));
 await assert.rejects(command('agent-retry-native',{rawOutput:old.receipt.rawOutput}),/only the saved PDF/);
 h.storage.set(path,png(2));
 await assert.rejects(command('agent-retry-native'),/source bytes changed/);
 assert.deepEqual(h.job.state,before);h.storage.set(path,image);
 await command('agent-retry-native');
 const reopened=await command('get'),s=reopened.job.state;
 assert.equal(s.attempts.length,1);assert.equal(s.attempts[0].id,old.id);assert.equal(s.attempts[0].state,'completed');
 assert.deepEqual(s.attempts[0].receipt,old.receipt);assert.equal(s.attempts[0].scan.requestId,old.receipt.requestId);
 assert.deepEqual(s.attempts[0].scan.geometry.edges[0].points,geometry().edges[0].points);
 assert.deepEqual(s.plan,before.plan);assert.deepEqual(s.pageImages,before.pageImages);
 assert.equal(s.scanCalibration.status,'provisional');assert.equal(s.estimatingAgent.stage,'review');assert.equal(s.estimatingAgent.mode,'native');
 assert.equal(s.estimatingAgent.prepared,undefined);assert.equal(s.agentRoofReview,undefined);
 assert(reopened.jobReview.tasks.some((t:Data)=>t.id==='calibration:image'&&t.status==='held'));
 assert(reopened.jobReview.tasks.some((t:Data)=>t.id==='geometry:pitch'&&t.status==='held'));
 assert.equal(ownerClientResult(reopened).job.state.attempts[0].receipt.rawOutput,null);
 await assert.rejects(command('agent-retry-native'),/current preparation/);
 assert.equal(h.workerRequests.length,workers);assert.equal(h.providerCalls,1);assert.equal(h.claims,1);assert.equal(jobReasoningCalls(s),1);
});

test('saved PDF recovery preserves confirmed endpoints when the previous scan becomes usable',async()=>{
 await failedPdfJob(true);
 await confirmImage(7);await untilReview();
 const previous=clone(h.job.state.scanCalibration),cal=clone(h.job.state.calibration);
 await command('agent-retry-native');
 assert.deepEqual(h.job.state.scanCalibration,previous);assert.deepEqual(h.job.state.calibration,cal);
 assert.equal(h.job.state.estimatingAgent.prepared,undefined);assert.equal(h.providerCalls,1);
});

test('saved PDF recovery retries native inspection after an outage and never repeats a failed paid scan',async()=>{
 const {file}=await failedPdfJob();
 const saved=clone(h.job.state),revision=h.job.revision;
 await assert.rejects(command('agent-retry-native'),/Native inventory unavailable/);
 assert.equal(h.job.revision,revision);assert.deepEqual(h.job.state,saved);
 h.dossierError.clear();
 await command('agent-retry-native');
 assert.equal(h.job.state.estimatingAgent.stage,'extract');
 await untilReview();
 const s=h.job.state;
 assert.equal(s.pdfEvidence.document.sourceHash,file.hash);assert.equal(s.pdfEvidence.document.page,1);
 assert.deepEqual(s.attempts,saved.attempts);assert.deepEqual(s.pageImages,saved.pageImages);
 assert.equal(s.estimatingAgent.mode,'native');assert.equal(h.providerCalls,1);assert.equal(h.claims,1);
 assert.equal(s.agentRoofReview,undefined);assert.equal(s.pdfEvidence.agentCalibration.status,'provisional');
});

test('whole-job preparation leaves a failed image route when inventory recovers, including with AI mode selected',async()=>{
 for(const mode of ['native','agent']){
  await failedPdfJob();h.dossierError.clear();
  const attempts=clone(h.job.state.attempts);
  await command('job-start',{mode,consent:mode==='agent'});await finishJob();
  assert(h.workerRequests.some((r:Data)=>r.kind==='paths'&&r.page===1));
  assert.deepEqual(h.job.state.attempts,attempts);assert.equal(h.providerCalls,1);assert.equal(h.claims,1);
 }
});

test('held vector roof uses one consented image request without repeating inventory or projecting the saved page scale',async()=>{
 reset();
 h.document={...h.document,roofProposal:undefined,topology:{...h.document.topology,held:true,cells:[]}};
 const file=await upload('pdf',sourceBytes);
 await command('job-start',{mode:'native',consent:false});
 await finishJob();
 assert.equal(h.job.state.estimatingAgent.stage,'image');
 assert.match(h.job.state.jobSources.processing.message,/stopped before the roof could be measured/);
 const page=h.job.state.pdfEvidence.document.page;
 await command('agent-calibrate',{calibration:{sourceHash:file.hash,page,method:'owner-scale',denominator:50,confirmed:true}});
 assert.match(h.job.state.estimatingAgent.message,/Dimension saved.*could not establish the roof/);
 const requests=h.workerRequests.length;
 await assert.rejects(command('agent-saved-roof-fallback',{consent:false}),/authorize one AI/);
 ai();
 imageProvider(false);
 await command('agent-saved-roof-fallback',{consent:true});
 const {renderRequest}=await command('agent-next');
 assert.equal(renderRequest.page,page);
 const image=png(),imageHash=hash(image);
 const minted=await command('agent-plan-mint',{page,hash:imageHash,size:image.length,
  renderFrame:{sourceHash:file.hash,page,width:1000,height:800,rotation:0}});
 h.storage.set(minted.upload.bucket+'/'+minted.upload.path,image);
 await command('agent-plan-register',{page,hash:imageHash});
 await command('agent-next');
 assert.equal(h.job.state.estimatingAgent.mode,'native');
 assert.equal(h.job.state.estimatingAgent.stage,'review');
 assert.equal(h.job.state.pdfEvidence.agentCalibration.denominator,50);
 assert.equal(h.job.state.calibration,null);
 assert.equal(h.claims,1);
 assert.equal(h.providerCalls,1);
 assert.equal(h.workerRequests.length,requests);
 await assert.rejects(command('agent-saved-roof-fallback',{consent:true}),/authorize one AI/);
 assert.equal(h.claims,1);
});

test('a supporting elevation stays separate from the primary plan for fallback and explicit saved-scan pitch review',async()=>{
 const {agentGeometryFingerprint}=await import('../../app/lib/intelligence/roofing/agent-review');
 const {agentCandidateRoof}=await import('../../app/lib/intelligence/roofing/agent-candidate');
 const {currentRoofPitchReadings}=await import('../../app/lib/intelligence/owner-pilot/saved-roof-review');
 for(const refresh of [false,true]){
  reset();ai();
  h.document={...h.document,roofProposal:undefined,topology:{...h.document.topology,held:true,cells:[]}};
  h.dossier.pages[2]={page:3,status:'text',roles:['reference'],hits:[]};
  const file=await upload('pdf',sourceBytes);
  await command('job-start',{mode:'native',consent:false});await finishJob();
  await command('agent-saved-roof-fallback',{consent:true});
  const primary=h.job.state.pdfEvidence.document.page;
  assert.equal((await command('agent-next')).renderRequest.page,primary);
  async function retain(page:number,pitchSupport=false){
   const data=png(page),identity={page,hash:hash(data),pitchSupport};
   const minted=await command('agent-plan-mint',{...identity,size:data.length,renderFrame:{sourceHash:file.hash,page,width:1000,height:800,rotation:0}});
   const path=minted.upload.bucket+'/'+minted.upload.path;
   h.storage.set(path,data);
   h.job=clone(h.job);
   await command('agent-plan-register',identity);
   return {path,data};
  }
  const plan=await retain(primary);
  if(refresh){
   imageProvider(false);await command('agent-next');await confirmPitches();await confirmImage();await untilReview();
  }
  const before=clone(h.job.state),scan=before.attempts[0]?.scan;
  const action='agent-image-pitch-evidence';
  const fields={consent:true,scanId:scan?.requestId,sourceHash:file.hash,page:primary,imageHash:hash(plan.data)};
  if(refresh)await assert.rejects(command(action,fields),/supporting drawing image|supporting page/i);
  await assert.rejects(retain(4,true),/supporting/);
  const elevation=await retain(2,true);
  const attached=h.job.state;
  assert.deepEqual(attached.plan,before.plan);assert.deepEqual(attached.attempts,before.attempts);
  assert.deepEqual(attached.calibration,before.calibration);assert.deepEqual(attached.imagePitchCorrection,before.imagePitchCorrection);
  assert.equal(attached.estimatingAgent.stage,before.estimatingAgent.stage);
  assert.equal(attached.estimatingAgent.page,primary);
  const mark={page:2,view:'Proposed rear elevation',kind:'elevation',a:{x:100,y:230},b:{x:200,y:180},printedDegrees:null,
   faceMatches:[{faceNumber:1,reason:'Section cuts the northern slope.',inferred:false}]};
  const drawingPitches=[mark,{...mark,page:4},{...mark,b:{x:1200,y:200}}];
  h.provider=async(request:Data)=>{
   h.pitchRequest=request;
   const response=imageReply(false);
   response.output[0].content[0].text=JSON.stringify({...(refresh?{}:geometry(false)),drawingPitches});
   return response;
  };
  const revision=h.job.revision;
  if(refresh){
   for(const invalid of [{consent:false},{scanId:'stale'},{page:2},{sourceHash:'a'.repeat(64)},{drawingPitches}])
    await assert.rejects(command(action,{...fields,...invalid}));
   const corrupt=Buffer.from(elevation.data);corrupt[corrupt.length-1]^=1;
   h.storage.set(elevation.path,corrupt);
   await assert.rejects(command(action,fields));
   h.storage.set(elevation.path,elevation.data);
   assert.equal(h.claims,1);assert.equal(h.providerCalls,1);
   await command(action,fields);
  }else await command('agent-next');
  const {content}=h.pitchRequest.input[0];
  assert.equal(content.length,4);
  assert.equal(JSON.parse(content[0].text).page,primary);assert.equal(JSON.parse(content[2].text).page,2);
  assert.equal(JSON.parse(content[2].text).role,'pitch-evidence-only');
  assert.equal(content[1].image_url,'data:image/png;base64,'+plan.data.toString('base64'));
  assert.equal(content[3].image_url,'data:image/png;base64,'+elevation.data.toString('base64'));
  assert.equal(h.pitchRequest.text.format.name,refresh?'drawing_pitch_review':'roof_geometry_candidate');
  h.job=clone(h.job);
  const s=(await command('get')).job.state,result=s.attempts[0].scan;
  assert.equal(s.attempts.length,1);assert.deepEqual(s.plan,before.plan);assert.equal(s.estimatingAgent.stage,'review');
  const marks=currentRoofPitchReadings(s),review=refresh?s.attempts[0].pitchRefresh:result.pitchReview;
  assert.equal(marks.length,1);assert.equal(marks[0].page,2);assert.equal(marks[0].degrees,26.6);
  assert.equal(marks[0].imageHash,hash(elevation.data));assert.equal(marks[0].sourceHash,file.hash);
  assert.equal(result.geometry.faces[0].pitch,null);
  assert.deepEqual(review.pages,[2]);assert.equal(h.job.revision,revision+2);
  if(refresh){
   assert.deepEqual(h.pitchRequest.text.format.schema.required,['drawingPitches']);
   assert.deepEqual(JSON.parse(content[0].text).faces.map((face:Data)=>face.faceNumber),[1,2]);
   assert.equal(s.estimatingAgent.receipts.at(-1).id,review.requestId);
   assert.notEqual(result.requestId,review.requestId);
   assert.deepEqual(result,scan);
   assert.deepEqual(s.calibration,before.calibration);assert.equal(s.scanCalibration.status,'owner-confirmed');
   assert.equal(agentGeometryFingerprint(s),agentGeometryFingerprint(before));
   assert.ok(agentCandidateRoof(before)?.inputFingerprint);
   assert.equal(agentCandidateRoof(s)?.inputFingerprint,agentCandidateRoof(before)?.inputFingerprint);
   assert.deepEqual(s.jobSources.files[0].workspace.attempts[0].pitchRefresh,review);
   assert.deepEqual(s.attempts[0].receipt,before.attempts[0].receipt);
   assert.deepEqual(s.imagePitchCorrection,before.imagePitchCorrection);
  }
  await command(action,{...fields,scanId:result.requestId});
  assert.equal(h.providerCalls,refresh?2:1);assert.equal(h.claims,h.providerCalls);assert.equal(jobReasoningCalls(s),h.claims);
 }
});

test('one tampered ready elevation blocks the entire pitch request before claiming or calling the provider',async()=>{
 for(const refresh of [false,true]){
  reset();ai();
  h.document={...h.document,roofProposal:undefined,topology:{...h.document.topology,held:true,cells:[]}};
  h.dossier.pages[1]={page:2,status:'text',roles:['elevation'],hits:[]};
  h.dossier.pages[2]={page:3,status:'text',roles:['elevation'],hits:[]};
  const file=await upload('pdf',sourceBytes);
  await command('job-start',{mode:'native',consent:false});await finishJob();
  await command('agent-saved-roof-fallback',{consent:true});
  const page=h.job.state.pdfEvidence.document.page;
  assert.equal((await command('agent-next')).renderRequest.page,page);
  async function attach(sheet:number,pitchSupport:boolean){
   const data=png(sheet),identity={page:sheet,hash:hash(data),pitchSupport};
   const minted=await command('agent-plan-mint',{...identity,size:data.length,
    renderFrame:{sourceHash:file.hash,page:sheet,width:1000,height:800,rotation:0}});
   const path=minted.upload.bucket+'/'+minted.upload.path;
   h.storage.set(path,data);
   await command('agent-plan-register',identity);
   return {path,data};
  }
  const plan=await attach(page,false);
  if(refresh){imageProvider(false);await command('agent-next');}
  const intact=await attach(2,true),tampered=await attach(3,true);
  const before=clone(h.job),claims=h.claims,calls=h.providerCalls;
  const attempt=()=>refresh
   ?command('agent-image-pitch-evidence',{consent:true,scanId:before.state.attempts[0].scan.requestId,
     sourceHash:file.hash,page,imageHash:hash(plan.data)})
   :command('agent-next');
  const sameSize=Buffer.from(tampered.data);sameSize[sameSize.length-1]^=1;
  for(const corrupt of [sameSize,tampered.data.subarray(0,-1)]){
   h.storage.set(tampered.path,corrupt);
   await assert.rejects(attempt(),/retained pitch page source bytes changed/i);
   assert.equal(h.claims-claims,0);
   assert.equal(h.providerCalls-calls,0);
   assert.deepEqual(h.job,before);
   assert.deepEqual(h.storage.get(intact.path),intact.data);
  }
 }
});

const junctionReplay=process.env.QC_INTELLIGENCE_HYBRID_REPLAY;
const junctionPdf=process.env.QC_FOOTPRINT_REAL_PDF;
test('Test 444 targets the failed E13 join in one high-effort review and keeps the original scan',{skip:!junctionReplay||!junctionPdf},async()=>{
 reset();ai();
 const {prepareImagePitchCorrection}=await import('../../app/lib/intelligence/owner-pilot/image-corrections');
 const {pageImageAsset}=await import('../../app/lib/intelligence/owner-pilot/page-image-binding');
 const {agentGeometryFingerprint}=await import('../../app/lib/intelligence/roofing/agent-review');
 const {buildRoofReview}=await import('../../app/lib/intelligence/structured-geometry/roof-review-view');
 const {junctionReviewTargets,savedJunctionEvidence}=await import('../../app/lib/intelligence/owner-pilot/image-junction-review');
 const row=JSON.parse(readFileSync(junctionReplay!,'utf8')).find((r:Data)=>r.state.title==='Test 444');
 assert.ok(row);
 const s=row.state as State;
 const source=s.source!,plan=s.plan!,scanAttempt=s.attempts.find(a=>a.scan)!;
 const original=readFileSync(junctionPdf!);
 assert.equal(hash(original),source.hash);
 const storageRoot=`intelligence-owner-private/${company}/${user}/${jobId}/${sourceStorageSegment(s)}`;
 h.storage.set(storageRoot+'source.pdf',original);
 for(const item of s.pageImages!){
  const frame=item.plan!;
  const image=png(item.page,frame.width,frame.height);
  const newHash=hash(image),asset=pageImageAsset(item.page,newHash);
  Object.assign(item,{asset,hash:newHash,bytes:image.length});
  Object.assign(frame,{asset,hash:newHash,bytes:image.length});
  h.storage.set(storageRoot+asset,image);
  if(item.page===plan.page)Object.assign(plan,frame);
 }
 const scan=scanAttempt.scan!;
 scan.imageHash=plan.hash;
 scanAttempt.imageHash=plan.hash;
 s.scanCalibration!.imageHash=plan.hash;
 const oldPitch=s.imagePitchCorrection!;
 delete s.imagePitchCorrection;
 const identity={sourceHash:source.hash,imageHash:plan.hash,page:plan.page,scanId:scan.requestId};
 s.imagePitchCorrection=prepareImagePitchCorrection(s,{...identity,confirmed:true,faces:oldPitch.faces,evidence:oldPitch.evidence},user,oldPitch.at);
 h.job={...h.job,state:captureActiveSource(s),revision:row.revision};
 const current=h.job.state as State;
 const target=junctionReviewTargets(current,buildRoofReview(current)!)[0];
 assert.equal(target.target.edgeId,'scan-edge-13');
 const boundary=target.target.boundary!;
 const fields={...identity,edgeId:target.target.edgeId,consent:true};
 const before=agentGeometryFingerprint(current);
 h.provider=async(request:Data)=>{
  assert.equal(request.reasoning.effort,'high');
  assert.equal(request.store,false);
  const content=request.input[0].content;
  assert.equal(content.filter((item:Data)=>item.type==='input_image').length,2);
  const reply=imageReply();
  reply.output[0].content[0].text=JSON.stringify({kind:'wall-abutment',reason:'Elevation indicates a lower wing against the main wall.',
   marks:[{page:plan.page,kind:'junction',view:'Proposed roof plan',a:boundary.a,b:boundary.b},
    {page:2,kind:'profile',view:'Rear elevation',a:{x:180,y:280},b:{x:280,y:250}},
    {page:2,kind:'fall-arrow',view:'Wrong fall sheet',a:{x:180,y:280},b:{x:280,y:250}}]});
  return reply;
 };
 for(const invalid of [{consent:false},{scanId:'unknown'},{edgeId:'scan-edge-1'}])
  await assert.rejects(command('agent-image-junction-evidence',{...fields,...invalid}));
 const held=h.job;
 const missing=clone(h.job);
 const elevation=missing.state.pageImages.find((item:Data)=>item.page===2);
 assert.ok(elevation?.renderFrame);
 missing.state.pageImages=missing.state.pageImages.filter((item:Data)=>item.page!==2);
 missing.state.attempts[0].scan.pitchReview={requestId:'already-checked',pages:[2]};
 h.job={...missing,state:captureActiveSource(missing.state)};
 await assert.rejects(command('agent-image-junction-evidence',fields),/Prepare the supporting elevations/);
 const attachment={page:2,hash:elevation.hash,pitchSupport:true};
 await command('agent-plan-mint',{...attachment,size:elevation.bytes,renderFrame:elevation.renderFrame});
 await command('agent-plan-register',attachment);
 assert.deepEqual(h.job.state.plan,held.state.plan);
 assert.deepEqual(h.job.state.attempts[0].scan.pitchReview.pages,[2]);
 h.job=held;
 const supportAsset=storageRoot+s.pageImages!.find(item=>item.page===2)!.asset;
 const intact=h.storage.get(supportAsset)!;
 h.storage.set(supportAsset,Buffer.alloc(intact.length,1));
 await assert.rejects(command('agent-image-junction-evidence',fields),/Retained pitch page source bytes changed/);
 h.storage.set(supportAsset,intact);
 assert.equal(h.claims,0);
 assert.equal(h.providerCalls,0);
 await command('agent-image-junction-evidence',fields);
 const reopened=(await command('get')).job.state as State;
 const saved=savedJunctionEvidence(reopened,target)?.evidence;
 assert.equal(saved?.kind,'wall-abutment');
 assert.deepEqual(saved?.issues,['fall-unverified']);
 assert.deepEqual(saved?.marks.map(mark=>[mark.page,mark.kind]),[[3,'junction'],[2,'profile']]);
 assert.equal(saved?.fall,null);
 assert.equal(reopened.estimatingAgent!.receipts.at(-1)?.reasoning,'high');
 assert.deepEqual(reopened.attempts[0].scan,current.attempts[0].scan);
 assert.deepEqual(reopened.imagePitchCorrection,current.imagePitchCorrection);
 assert.equal(agentGeometryFingerprint(reopened),before);
 await command('agent-image-junction-evidence',fields);
 assert.equal(h.claims,1);
 assert.equal(h.providerCalls,1);

 // Replay the same saved input against a malformed provider envelope in isolation.
 h.job=held;h.claims=0;h.providerCalls=0;h.used=0;
 h.provider=async()=>{
  const reply=imageReply();
  reply.output[0].content[0].text=JSON.stringify({kind:'wall-abutment',reason:'Unusable evidence.',marks:[],price:42});
  return reply;
 };
 await command('agent-image-junction-evidence',fields);
 const malformed=(await command('get')).job.state as State;
 const heldEvidence=savedJunctionEvidence(malformed,target)?.evidence;
 assert.equal(heldEvidence?.kind,'unknown');
 assert.deepEqual(heldEvidence?.issues,['response-format']);
 assert.deepEqual(heldEvidence?.marks,[]);
 assert.equal(malformed.estimatingAgent?.receipts.at(-1)?.failure,'junction_invalid');
 assert.equal(agentGeometryFingerprint(malformed),before);
 await command('agent-image-junction-evidence',fields);
 assert.equal(h.claims,1);
 assert.equal(h.providerCalls,1);
});

test('a recovered PDF worker failure leaves an advisory after image fallback, while real calibration still blocks final review',async()=>{
 reset();ai();imageProvider();const file=await upload('pdf',sourceBytes);h.dossierError.add(file.hash);
 await command('job-start',{mode:'agent',consent:true});await command('job-next');h.dossierError.clear();
 await command('job-next');assert.equal(h.job.state.estimatingAgent.stage,'image');
 assert.equal((await command('job-next')).renderRequest.needsPage,true);await command('agent-image-page',{page:1});
 const requested=(await command('job-next')).renderRequest;assert.equal(requested.page,1);assert.equal(requested.sourceHash,file.hash);
 const image=png(),uploadImage=await command('mint',{kind:'png',size:image.length});h.storage.set(uploadImage.bucket+'/'+uploadImage.path,image);
 await command('register',{kind:'png',size:image.length,hash:hash(image),page:1});await finishJob();
 let packet=(await command('get')).jobReview;assert.equal(packet.tasks.find((t:Data)=>t.id==='calibration:image').status,'held');
 const recovered=packet.tasks.find((t:Data)=>t.id===`source:${file.id}`);assert.equal(recovered.status,'needs-review');assert.match(recovered.reason,/Current measurements are available/);
 await confirmImage();await confirmPitches();await untilReview();packet=(await command('get')).jobReview;assert.equal(packet.counts.held,0);assert.equal(packet.tasks.find((t:Data)=>t.id===`source:${file.id}`).status,'needs-review');
 const preview=(await command('roof-cost-agent-preview')).agentReviewPreview;assert.equal(preview.source,'scan');await command('roof-cost-agent-confirm',{fingerprint:preview.fingerprint,approved:true});
 assert.equal(h.providerCalls,1);assert.equal(h.claims,1);assert.equal(h.job.state.agentRoofReview.sourceHash,file.hash);assert.equal(h.workerRequests.length,1);
});

test('real CAD dispatcher inventories layers, selects the native roof layer and keeps model pricing/review identities',async()=>{
 reset();const bytes=Buffer.from('0\nSECTION\n2\nENTITIES\n999\nSYNTHETIC DXF\n0\nENDSEC\n0\nEOF\n');const file=await upload('dxf',bytes);
 await command('file-primary',{fileId:file.id});await command('agent-start',{mode:'native'});await untilReview();
 assert.deepEqual(h.workerRequests.map((x:Data)=>({kind:x.kind,layer:x.layer,hash:x.hash,bytes:x.bytes})),[{kind:'model',layer:'',hash:file.hash,bytes:bytes.length},{kind:'model',layer:'ROOF',hash:file.hash,bytes:bytes.length}]);
 assert.equal(h.job.state.structured.selectedLayer,'ROOF');assert.equal(h.job.state.estimatingAgent.page,null);assert.equal(h.job.state.estimatingAgent.extraction,'cad');near(measured(),80*Math.sqrt(1.25));
 const preview=(await command('roof-cost-agent-preview')).agentReviewPreview;assert.equal(preview.source,'model');await command('roof-cost-agent-confirm',{fingerprint:preview.fingerprint,approved:true});
 assert.equal(h.job.state.agentRoofReview.source,'model');assert.equal(h.job.state.agentRoofReview.page,null);assert.equal((await command('roof-cost-read-reviewed',{source:'model'})).preview.fingerprint,preview.fingerprint);
 assert.equal(h.providerCalls,0);assert.equal(h.claims,0);
});

test('every estimate approval and handoff rejects unresolved explicitly requested scope',async()=>{
 reset();
 const file=await upload('dxf',Buffer.from('0\nSECTION\n2\nENTITIES\n999\nSYNTHETIC DXF\n0\nENDSEC\n0\nEOF\n'));
 h.job.state.scope=scopeText(['covering','insulation'],'');
 await command('file-primary',{fileId:file.id});
 await command('agent-start',{mode:'native'});await untilReview();
 const preview=(await command('roof-cost-agent-preview')).agentReviewPreview;
 const task=(await command('get')).jobReview.tasks.find((item:Data)=>item.id==='quantity:insulation');
 assert.equal(task.explicitScope,true);
 assert.equal(task.status,'held');
 const initialWrites=h.writes;
 const fields={fingerprint:preview.fingerprint,approved:true};
 await assert.rejects(command('roof-cost-agent-confirm',fields),/explicitly requested work/);
 await assert.rejects(command('roof-cost-confirm',{...fields,source:'model',input:{}}),/explicitly requested work/);
 await assert.rejects(command('roof-cost-complete',{...fields,source:'model'}),/explicitly requested work/);
 await assert.rejects(command('roof-cost-handoff',{...fields,source:'model',quoteId:collection}),/explicitly requested work/);
 await assert.rejects(command('roof-cost-handoff-confirm',{...fields,source:'model',quoteId:collection,importId:jobId},true),/explicitly requested work/);
 assert.equal(h.writes,initialWrites);
 assert.equal(h.claims,0);
});

test('review capture still rejects an unexpected storage mutation rather than relaxing exact saved-state verification',async()=>{
 await imageJob();await command('agent-next');await confirmImage();await confirmPitches();await untilReview();
 const preview=(await command('roof-cost-agent-preview')).agentReviewPreview;h.tamperNextSave=true;
 await assert.rejects(command('roof-cost-agent-confirm',{fingerprint:preview.fingerprint,approved:true}),/candidate review write not verified/);
 assert.match(h.job.state.title,/changed unexpectedly by storage/);assert.equal(h.claims,1);
});

test('all attached native sources are inventoried before preparation, and a failed CAD source does not stop the PDF',async()=>{
 reset();const bad=await upload('dxf',Buffer.from('0\nSECTION\n999\nUnavailable native source\n0\nEOF\n'),1),pdf=await upload('pdf',sourceBytes,2);h.modelError.add(bad.hash);
 await command('job-start',{mode:'native'});assert.equal(h.job.state.jobSources.processing.phase,'inventory');
 await command('job-next');assert.equal(h.job.state.jobSources.activeId,pdf.id);assert.equal(h.job.state.estimatingAgent,undefined);
 await command('job-next');assert.equal(h.job.state.jobSources.processing.phase,'prepare');assert.equal(h.job.state.jobSources.activeId,bad.id);
 assert.deepEqual(h.workerRequests.map((x:Data)=>x.kind),['model','dossier']);assert.equal(h.providerCalls,0);
 await finishJob();const set=h.job.state.jobSources,failed=set.files.find((f:Data)=>f.id===bad.id),prepared=set.files.find((f:Data)=>f.id===pdf.id);
 assert(failed.processed);assert.match(failed.error,/could not complete/);assert(prepared.processed);assert.equal(set.primaryId,pdf.id);assert.equal(set.activeId,pdf.id);
 assert(h.job.state.estimatingAgent.prepared.estimate);assert.equal(prepared.workspace.dossier.sourceHash,pdf.hash);assert.equal(h.providerCalls,0);assert.equal(h.claims,0);
 assert(h.workerRequests.some((r:Data)=>r.kind==='paths'&&r.hash===pdf.hash));
});

test('source switching persists independent receipts and the global job reasoning allowance cannot be reset per file',async()=>{
 reset();ai();imageProvider();const files:Awaited<ReturnType<typeof upload>>[]=[];for(let i=1;i<=AGENT_MAX_CALLS+1;i++)files.push(await upload('image',png(i),i));
 for(let i=0;i<files.length;i++){
  await command('file-select',{fileId:files[i].id});await command('agent-start',{mode:'agent',consent:true});await command('agent-next');await untilReview();
  assert.equal(h.providerCalls,Math.min(i+1,AGENT_MAX_CALLS));assert.equal(jobReasoningCalls(h.job.state),Math.min(i+1,AGENT_MAX_CALLS));
 }
 assert.equal(h.claims,AGENT_MAX_CALLS);assert.equal(h.job.state.attempts.length,0);assert.equal(h.job.state.estimatingAgent.stage,'review');
 await command('file-select',{fileId:files[0].id});assert.equal(h.job.state.attempts.length,1);assert.equal(h.job.state.attempts[0].scan.sourceHash,files[0].hash);assert.equal(h.job.state.estimatingAgent.revision,h.job.revision);assert.equal(jobReasoningCalls(h.job.state),AGENT_MAX_CALLS);
 await command('file-primary',{fileId:files[0].id});h.job=clone(h.job);const reopened=await command('get');assert.equal(reopened.sources.length,files.length);assert.equal(reopened.job.state.jobSources.primaryId,files[0].id);
 const before=h.writes;const duplicate=await command('file-mint',{fileId:fileId(99),kind:'image',name:'duplicate.png',hash:files[0].hash,size:h.job.state.source.bytes});assert.equal(duplicate.registered,true);assert.equal(duplicate.fileId,files[0].id);assert.equal(h.writes,before);
 await command('file-open',{fileId:files[0].id});assert(h.storageCalls.some((r:Data)=>r.operation==='open'&&r.path.includes(`/files/${files[0].id}/`)));
});

test('a running image reservation locks all file switches and duplicate advances until its single saved result returns',async()=>{
 reset();ai();const one=await upload('image',png(1),1),two=await upload('image',png(2),2);await command('file-select',{fileId:one.id});await command('agent-start',{mode:'agent',consent:true});
 let finish:(value:unknown)=>void=()=>{};let started:()=>void=()=>{};const begin=new Promise<void>(resolve=>{started=resolve;});h.provider=()=>{started();return new Promise(resolve=>{finish=resolve;});};
 const pending=command('agent-next');await begin;assert.equal(h.job.state.attempts[0].state,'running');assert.equal(h.claims,1);
 await assert.rejects(command('file-select',{fileId:two.id}),/operation is running/);await assert.rejects(command('agent-next'),/already running/);await assert.rejects(command('job-start',{mode:'native'}),/already running/);
 assert.equal(h.job.state.jobSources.activeId,one.id);finish(imageReply());await pending;assert.equal(h.job.state.attempts[0].state,'completed');assert.equal(h.providerCalls,1);
 await command('file-select',{fileId:two.id});assert.equal(h.job.state.attempts.length,0);await command('file-select',{fileId:one.id});assert.equal(h.job.state.attempts[0].state,'completed');assert.equal(jobReasoningCalls(h.job.state),1);
});

test('recovering an interrupted image claim advances the agent revision and rejects a late response without repeating paid work',async()=>{
 const file=await imageJob();let finish:(value:unknown)=>void=()=>{},started:()=>void=()=>{};
 const begin=new Promise<void>(resolve=>{started=resolve;});h.provider=()=>{started();return new Promise(resolve=>{finish=resolve;});};
 const pending=command('agent-next').then(()=>null,(error:unknown)=>error);await begin;
 assert.equal(h.job.state.attempts[0].state,'running');const revision=h.job.revision;
 await assert.rejects(command('recover'),/still running/);
 h.job.state.attempts[0].started=new Date(Date.now()-181000).toISOString();await command('recover');
 assert.equal(h.job.revision,revision+1);assert.equal(h.job.state.estimatingAgent.revision,h.job.revision);assert.equal(h.job.state.estimatingAgent.stage,'review');assert.equal(h.job.state.attempts[0].state,'unknown');
 finish(imageReply());const late=await pending;assert(late instanceof Error);assert.match(late.message,/Job changed/);
 await command('agent-next');assert.equal(h.job.state.attempts[0].state,'unknown');assert.equal(h.providerCalls,1);assert.equal(h.claims,1);
 await command('agent-start',{mode:'agent',consent:true});await command('agent-next');assert.equal(h.providerCalls,1);assert.equal(h.job.state.estimatingAgent.stage,'review');assert.match(h.job.state.estimatingAgent.message,/prior request/i);
 const workspace=h.job.state.jobSources.files.find((f:Data)=>f.id===file.id).workspace;assert.equal(workspace.attempts[0].state,'unknown');assert.equal(workspace.estimatingAgent.revision,h.job.revision);assert.equal(jobReasoningCalls(h.job.state),1);
});

test('company allowance and retained byte identity are checked before image requests, including other-tenant path attempts',async()=>{
 const file=await imageJob();h.used=8;await command('agent-next');assert.equal(h.providerCalls,0);assert.equal(h.claims,0);assert.equal(h.job.state.estimatingAgent.stage,'review');
 h.used=0;await command('agent-start',{mode:'agent',consent:true});h.storage.set(file.bucket+'/'+file.path,png(9));await assert.rejects(command('agent-next'),/Retained image changed|retained.*image|source.*changed/i);assert.equal(h.claims,0);assert.equal(h.providerCalls,0);
 const count=h.storageCalls.length;await assert.rejects(command('file-open',{id:company,fileId:file.id}),/Job unavailable/);assert.equal(h.storageCalls.length,count);
 h.profile.company_id=user;await assert.rejects(command('file-open',{fileId:file.id}),/access unavailable/);assert.equal(h.storageCalls.length,count);
 h.profile.company_id=company;await assert.rejects(command('file-mint',{fileId:'../foreign',name:'forged.png',kind:'image',hash:file.hash,size:100}),/identity|source/i);assert.equal(h.claims,0);
});

test('review actions reject additional approval fields rather than silently discarding them',async()=>{
 reset();rememberCheck();await upload('image',png());const {request}=await checkRequest();const before=h.writes;
 await assert.rejects(command('review-action',{...request,quantityApproved:true}),/Invalid|Unexpected|unsupported|fields/i);assert.equal(h.writes,before);
});

test('review actions use exact current packet IDs, never turn business acknowledgment into scope approval, and reject stale CAS',async()=>{
 reset();rememberCheck();await upload('image',png());let {packet,request}=await checkRequest();const before=h.writes;
 const technical=packet.tasks.find((t:Data)=>t.id==='calibration:image');assert(technical);const nav=await command('review-action',{packetFingerprint:packet.fingerprint,taskId:technical.id,actionId:'calibrate'});assert.equal(nav.reviewAction.kind,'calibrate');assert.equal(h.writes,before);
 await assert.rejects(command('review-action',{...request,actionId:'approve_scope'}),/action|remedy/i);
 const oldRevision=h.job.revision;await command('review-action',request);assert.equal(h.writes,before+1);assert.equal(h.job.state.reviewTaskResolutions.length,1);assert.equal(h.job.state.roofScopeHistory,undefined);assert.equal(h.job.state.agentRoofReview,undefined);assert.equal(h.job.state.roofCostReview,undefined);
 await assert.rejects(command('review-action',{...request,revision:oldRevision}),/Job changed/);await assert.rejects(command('review-action',request),/changed|current/i);
 const saved=(await command('get')).jobReview.tasks.find((t:Data)=>t.id===request.taskId);assert.equal(saved.status,'resolved');assert.equal(saved.resolution.actor,user);
 await command('job-scope',{scope:scopeText(['covering'],'Confirm access constraints at the site')});({packet,request}=await checkRequest());const state=JSON.stringify(h.job.state),writes=h.writes;h.rejectNextCas=true;
 await assert.rejects(command('review-action',request),/Job changed/);assert.equal(h.writes,writes);assert.equal(JSON.stringify(h.job.state),state);
});

test('private provider continuations are removed from current and inactive files in both get and list results without mutating saved evidence',async()=>{
 reset();const first=await upload('image',png(1),1),second=await upload('image',png(2),2);await command('file-select',{fileId:first.id});await command('agent-start',{mode:'native'});
 h.job.state.estimatingAgent.conversation={encrypted:'private-active-token'};
 await command('file-select',{fileId:second.id});await command('agent-start',{mode:'native'});h.job.state.estimatingAgent.conversation={encrypted:'private-current-token'};
 h.job.state.jobSources.files.find((f:Data)=>f.id===second.id).workspace.estimatingAgent.conversation={encrypted:'private-nested-token'};
 const saved=JSON.stringify(h.job),getResult=await command('get'),listResult=await command('list');
 assert(JSON.stringify(getResult).includes('private-'));
 assert(!JSON.stringify(ownerClientResult(getResult)).includes('private-'));
 assert(!JSON.stringify(listResult).includes('private-'));
 assert.equal(listResult.jobs[0].state,undefined);
 const listed=ownerClientResult(listResult).jobs[0];
 assert.equal(listed.summary.sourceCount,2);
 assert.equal(listed.state.jobSources,undefined);
 assert.equal(JSON.stringify(h.job),saved);const visible=ownerClientResult(getResult);assert.equal(visible.job.state.jobSources.files.length,2);assert.equal(visible.job.state.source.hash,second.hash);
});

test('dispatcher binds only new model choices to current memory and refreshes an automated product after approved guidance changes',async()=>{
 const option=await ambiguousImage(),item=option.items[0];
 h.provider=async(request:Data)=>{assert.equal(request.model,'gpt-6.2-sol');assert(request.tools.some((t:Data)=>t.name==='choose_component'));assert.equal(request.tools.some((t:Data)=>t.name==='choose_components'),false);return {id:'response-product-choice',status:'completed',output:[{type:'function_call',call_id:'call-product-choice',name:'choose_component',arguments:JSON.stringify({reason:'Current source specification supports this product.',requirement:'covering',componentId:item.id,componentRevision:item.revision}),status:'completed'}],usage:{input_tokens:100,output_tokens:30}};};
 await command('agent-next');await untilReview();const selected=clone(h.job.state.estimatingAgent.componentSelections[0]);assert.equal(selected.origin,'agent');assert.match(selected.memoryRevision,/^[a-f0-9]{64}$/);assert.equal(h.job.state.estimatingAgent.prepared.estimate.lines[0].componentId,item.id);
 rememberProduct(1);await command('agent-reprice');await untilReview();
 assert.equal(h.job.state.estimatingAgent.prepared.estimate.lines[0].componentId,h.rows[1].id);assert.deepEqual(h.job.state.estimatingAgent.componentSelections[0],selected);
 assert.notEqual(h.job.state.estimatingAgent.prepared.businessMemoryRevision,selected.memoryRevision);assert(h.job.state.estimatingAgent.issues.some((i:Data)=>i.code==='memory-component'));
 assert.equal(h.providerCalls,2);assert.equal(h.claims,2);
});

test('dispatcher preserves explicit owner product intent and requires owner reconfirmation of an unattributed legacy choice',async()=>{
 const option=await ambiguousImage(),item=option.items[0];await command('agent-select-component',{requirement:'covering',libraryId:item.id,libraryRevision:item.revision});await untilReview();
 const ownerChoice=clone(h.job.state.estimatingAgent.componentSelections[0]);assert.equal(ownerChoice.origin,'owner');assert.match(ownerChoice.memoryRevision,/^[a-f0-9]{64}$/);
 rememberProduct(1);await command('agent-reprice');await untilReview();assert.equal(h.job.state.estimatingAgent.prepared.estimate.lines[0].componentId,item.id);assert.equal(h.job.state.estimatingAgent.prepared.componentChoiceNotices[0].code,'owner-choice-differs');
 // Simulate a retained pre-provenance selection under its actual old snapshot.
 const legacy=h.job.state.estimatingAgent;delete legacy.componentSelections[0].origin;delete legacy.componentSelections[0].memoryRevision;legacy.componentSelectionMemoryRevision=ownerChoice.memoryRevision;
 await command('agent-reprice');await untilReview();assert.equal(h.job.state.estimatingAgent.prepared.estimate,null);assert.deepEqual(h.job.state.estimatingAgent.prepared.reconfirmComponentRequirements,['covering']);assert.equal(h.providerCalls,1,'The LLM cannot replace unresolved legacy owner intent');
 await command('agent-select-component',{requirement:'covering',libraryId:item.id,libraryRevision:item.revision});await untilReview();
 assert.equal(h.job.state.estimatingAgent.componentSelections[0].origin,'owner');assert.notEqual(h.job.state.estimatingAgent.componentSelections[0].memoryRevision,ownerChoice.memoryRevision);assert.equal(h.job.state.estimatingAgent.prepared.estimate.lines[0].componentId,item.id);assert.equal(h.claims,1);
});
