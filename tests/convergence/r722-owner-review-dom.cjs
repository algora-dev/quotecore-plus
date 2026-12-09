/** R7.2.2 quick review choices and quotation routing regression.
 * Actual OwnerIntelligence + JobWorkbench; API/storage and unrelated legacy
 * panels are explicit boundaries. No hosted service, model or PDF decoder.
 * QC_UI_TEST_DEPS=/path/to/existing/node_modules node tests/convergence/r722-owner-review-dom.cjs */
const assert=require('node:assert/strict'),path=require('node:path');
const {webcrypto}=require('node:crypto'),{File,Blob}=require('node:buffer');
const root=path.resolve(__dirname,'../..'),deps=process.env.QC_UI_TEST_DEPS;
const dependency=name=>require(deps?path.join(deps,name):require.resolve(name,{paths:[root]}));
const {JSDOM,VirtualConsole}=dependency('jsdom'),{within,fireEvent,waitFor}=dependency('@testing-library/dom');
const esbuild=require(require.resolve('esbuild',{paths:[root]}));
const unrelated={EstimatingAgent:['EstimatingAgent'],AgentNativeDraft:['AgentNativeDraft'],BusinessPreferences:['BusinessPreferences'],FileUploader:['FileUploader'],RoofPreparation:['RoofPreparation'],StructuredGeometry:['StructuredGeometry'],RoofEvidence:['DocumentEvidence','RevisionComparison'],BusinessIntelligenceProfile:['BusinessIntelligenceProfile'],CompanyRoofDefaults:['CompanyRoofDefaults'],PlanMeasurementReview:['PlanMeasurementReview'],ImageScanMeasurementReview:['ImageScanMeasurementReview'],DossierRoof3D:['DrawingSetPage','DossierRoof3D'],DataExport:['DataExport'],RoofRequirementsReview:['RoofRequirementsReview'],PdfGeometryEvidence:['PdfGeometryEvidence'],RoofSkeletonReview:['RoofSkeletonReview']};
const stubs={
 supabase:'export const createClient=()=>{throw Error("Unexpected storage write");};',
 picker:'export const usePdfPagePicker=()=>({modal:null,convertIfNeeded:async()=>{throw Error("Unexpected manual page picker");}});',
 dialog:'export const QcHostedDialogScope=({children})=>children;',
 native:'export const renderNativePlanPreview=async(url,p,signal)=>{window.__ownerHarness.rendered.push({url,hash:p.sourceHash,page:p.page});return new Blob(["synthetic source image"],{type:"image/png"});};export const readRetainedPlanImage=async()=>{throw Error("Image decoding is outside this routing test");};'
};
const plugin={name:'retained-owner-boundaries',setup(build){
 build.onResolve({filter:/.*/},args=>{
  if(args.path==='@/app/lib/supabase/client')return {path:'supabase',namespace:'owner-test'};
  if(args.path==='./native-plan-preview')return {path:'native',namespace:'owner-test'};
  if(!args.importer.replace(/\\/g,'/').endsWith('/OwnerIntelligence.tsx'))return;
  if(args.path==='../PdfPagePicker')return {path:'picker',namespace:'owner-test'};
  if(args.path==='../ui/v2/QcHostedDialog')return {path:'dialog',namespace:'owner-test'};
  const name=path.basename(args.path);if(unrelated[name])return {path:name,namespace:'owner-test'};
 });
 build.onLoad({filter:/.*/,namespace:'owner-test'},args=>({loader:'tsx',resolveDir:root,contents:stubs[args.path]??unrelated[args.path].map(name=>'export function '+name+'(){window.__ownerHarness.legacy.push("'+name+'");return <div data-owner-legacy="'+name+'">Legacy '+name+'</div>;}').join('\n')}));
}};
require('../../tools/billing-p2/ts-runtime.cjs');
const {initialState}=require('../../app/lib/intelligence/owner-pilot/core.ts');
const {prepareProposalCosts,executeCostReview}=require('../../app/lib/intelligence/roofing/native-cost-review.ts');
const {agentScopeCandidateRoof}=require('../../app/lib/intelligence/owner-pilot/agent-scope.ts');
const {buildReviewTasks,prepareReviewScopeAction,recordReviewTaskResolution}=require('../../app/lib/intelligence/owner-pilot/review-tasks.ts');
const {scopeText}=require('../../app/lib/intelligence/roofing/intake-scope.ts');
const company='11111111-1111-4111-8111-111111111111',actor='22222222-2222-4222-8222-222222222222',jobId='33333333-3333-4333-8333-333333333333',collection='44444444-4444-4444-8444-444444444444',quoteId='77777777-7777-4777-8777-777777777777',at='2026-12-05T12:00:00.000Z',hash='a'.repeat(64);
const clone=x=>JSON.parse(JSON.stringify(x));
const lib={currency:'NZD',collection:{id:collection,company_id:company,name:'Default',is_bootstrap:true,currency:'NZD'},rows:['Roof covering','Underlay'].map((name,i)=>({id:`55555555-5555-4555-8555-55555555555${i}`,company_id:company,collection_id:collection,name,component_type:'main',measurement_type:'area',is_active:true,is_system:false,pricing_setup_practice:false,sold_by:'area',default_material_rate:12,default_labour_rate:8,default_waste_type:'none',default_waste_percent:0,default_waste_fixed:0,default_pitch_type:'rafter',pricing_strategy:'per_unit'}))};
let job,mode,calls,failures,quoted,waiting;
function state(){return {...initialState('Quick review test',scopeText(['covering','underlay'],'')),structured:{source:{name:'synthetic.dxf',hash,bytes:1,format:'dxf'},selectedLayer:'ROOF',document:{schemaVersion:1,sourceHash:hash,format:'dxf',units:'metres',engine:'Synthetic CAD',origin:[0,0,0],faces:[{id:'face-1',sourceRefs:['DXF:ROOF'],outer:[[0,0,0],[10,0,0],[10,5,2],[0,5,2]],holes:[]}],inventory:{faces:1},layers:{ROOF:1},issues:[]}},estimatingAgent:{version:1,sourceHash:hash,mode:'native',extraction:'cad',stage:'review',page:null,tried:[],group:null,receipts:[],message:'Prepared',revision:4,reviewPreparedAt:at}};}
function reprice(){const prepared=prepareProposalCosts(company,actor,job,lib);job.state.estimatingAgent={...job.state.estimatingAgent,stage:'review',revision:job.revision,prepared,componentOptions:prepared.componentOptions,reviewPreparedAt:at};}
function packet(){return buildReviewTasks({state:job.state,jobId,revision:job.revision,actorId:actor});}
function reset(nextMode){mode=nextMode;calls=[];failures=[];quoted=0;waiting=null;job={id:jobId,revision:4,state:state(),updated_at:at};if(mode.startsWith('quote'))job.state.scope=scopeText(['covering'],'');if(mode==='advice')job.state.estimatingAgent.issues=[{code:'page-coverage',message:'Check supporting pages if needed.'}];reprice();}
const flags=()=>({agentEnabled:true,agentLive:false,live:false,geometryEnabled:true,scanRoutingEnabled:true,ifcEnabled:false,handoffEnabled:mode!=='quote-disabled',budget:{used:0,cap:8}});
const current=()=>({...flags(),job:clone(job),jobReview:packet(),candidate:agentScopeCandidateRoof(job.state),report:null});
const save=(extra,stage)=>{job={...job,revision:job.revision+1,state:{...job.state,...extra,estimatingAgent:{...job.state.estimatingAgent,stage,revision:job.revision+1}}};};
async function dispatch(body){
 calls.push(clone(body));if(body.action==='list')return {...flags(),jobs:[clone(job)]};assert.equal(body.id,job.id);
 if(body.action==='get')return current();assert.equal(body.revision,job.revision);
 if(body.action==='review-action'){
  const p=packet(),request={packetFingerprint:body.packetFingerprint,taskId:body.taskId,actionId:body.actionId};assert.equal(body.note,undefined,'Quick choice needs no reason entry');
  if(mode==='conflict')throw Error('Job changed. Refresh to continue.');
  if(['ignore_scope','restore_scope'].includes(body.actionId)){const roofScopeHistory=prepareReviewScopeAction(job.state,job.revision,p,request,actor,at);save({roofScopeHistory},'cost');job.state.estimatingAgent.prepared=undefined;return {job:clone(job),reviewAction:{kind:body.actionId},reviewReprice:true};}
  if(['ignore_check','restore_check'].includes(body.actionId)){const reviewTaskResolutions=recordReviewTaskResolution(p,request,actor,at,job.state.reviewTaskResolutions);save({reviewTaskResolutions},'review');return current();}
  return {job:clone(job),reviewAction:p.tasks.find(t=>t.id===body.taskId).actions.find(a=>a.id===body.actionId)};
 }
 if(body.action==='job-scope'){save({scope:body.scope},'cost');job.state.estimatingAgent.prepared=undefined;return {job:clone(job)};}
 if(body.action==='agent-next'){assert.equal(job.state.estimatingAgent.stage,'cost');save({},'review');reprice();return {job:clone(job)};}
 if(body.action==='roof-cost-agent-preview'){
  return executeCostReview(company,actor,{action:body.action,revision:job.revision},{authorize:async()=>{},read:async()=>clone(job),readLibrary:async()=>lib,cas:async()=>{throw Error('A preview cannot write');}});
 }
 if(body.action==='roof-cost-complete'){
  assert.equal(body.approved,true);assert.equal(body.source,'model');const preview=await executeCostReview(company,actor,{action:'roof-cost-agent-preview',revision:job.revision},{authorize:async()=>{},read:async()=>clone(job),readLibrary:async()=>lib,cas:async()=>{throw Error('Unexpected write');}});assert.equal(body.fingerprint,preview.agentReviewPreview.fingerprint);quoted++;
  if(mode==='quote-error')throw Error('Synthetic native draft creation failed. Current estimate retained.');
  if(mode==='quote-wait')await new Promise(resolve=>{waiting=resolve;});
  return {job:clone(job),nativeWorkspace:{quoteId,href:mode==='quote-mismatch'?'/wrong-workspace/quotes/'+quoteId+'/customer-edit':'/synthetic-test/quotes/'+quoteId+'/customer-edit',completion:'draft-ready',reused:false,reviewRequired:true}};
 }
 if(body.action==='native-workspace-open')return {job:clone(job),nativeWorkspace:{quoteId,href:'/synthetic-test/quotes/'+quoteId,completion:'editable-workspace',reused:false,reviewRequired:true}};
 throw Error('Unexpected request '+body.action);
}
const entry=`import React from 'react';import {createRoot} from 'react-dom/client';import {OwnerIntelligence} from './app/components/intelligence/OwnerIntelligence';
window.__ownerHarness={legacy:[],rendered:[]};
window.fetch=async(url,options)=>{if(url!=='/api/intelligence-owner')throw Error('Unexpected external request');try{const result=await window.__dispatch(JSON.parse(options.body));return {ok:true,headers:{get:()=>null},json:async()=>JSON.parse(JSON.stringify(result))};}catch(error){return {ok:false,headers:{get:()=>null},json:async()=>({error:error.message})};}};
const appRoot=createRoot(document.getElementById('app'));window.__unmount=()=>appRoot.unmount();appRoot.render(<OwnerIntelligence workspaceSlug="synthetic-test" startNew={false} startJobId="${jobId}" roof3dEnabled/>);`;
let dom,bundle;const results=[],uncaught=[],navigation=[];const tick=()=>new Promise(resolve=>setTimeout(resolve,20));
async function open(nextMode,reopen=false){
 if(dom){dom.window.__unmount();await tick();dom.window.close();}if(!reopen)reset(nextMode);
 const console=new VirtualConsole();console.on('jsdomError',error=>{if(/navigation \(except hash changes\)/.test(error.message))navigation.push(error.message);else uncaught.push(error.message);});
 dom=new JSDOM('<!doctype html><html><body><div id="app"></div></body></html>',{url:'http://localhost/',runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:console});
 Object.defineProperty(dom.window,'crypto',{value:webcrypto});Object.assign(dom.window,{TextEncoder,TextDecoder,File,Blob,AbortSignal,AbortController,__dispatch:dispatch});dom.window.HTMLCanvasElement.prototype.getContext=()=>null;dom.window.URL.createObjectURL=()=> 'blob:synthetic';dom.window.URL.revokeObjectURL=()=>{};dom.window.HTMLElement.prototype.scrollIntoView=function(){this.dataset.scrolled='true';};
 global.window=dom.window;global.document=dom.window.document;global.MutationObserver=dom.window.MutationObserver;dom.window.eval(bundle);
 const ui=within(dom.window.document.body);await waitFor(()=>assert.equal(ui.getByRole('button',{name:'All jobs',exact:true}).disabled,false),{container:dom.window.document.body});await tick();await tick();return ui;
}
const btn=(ui,name)=>ui.getByRole('button',{name,exact:true});
async function click(button){assert.notEqual(button.disabled,true);fireEvent.click(button);await tick();}
async function idle(ui){await waitFor(()=>assert.equal(btn(ui,'All jobs').disabled,false),{container:dom.window.document.body});await tick();}
async function recorded(ui){const summary=Array.from(dom.window.document.querySelectorAll('summary')).find(el=>/recorded checks and ignored items/.test(el.textContent));assert(summary);if(!summary.parentElement.open)await click(summary);}
(async()=>{try{
 bundle=(await esbuild.build({stdin:{contents:entry,resolveDir:root,loader:'tsx'},bundle:true,write:false,format:'iife',platform:'browser',jsx:'automatic',tsconfig:path.join(root,'tsconfig.json'),loader:{'.css':'empty'},plugins:[plugin],logLevel:'silent'})).outputFiles[0].text;
 let ui=await open('ignore');assert.equal(ui.queryByLabelText('Reason or source reference'),null);const geometry=JSON.stringify(job.state.structured);await click(btn(ui,'Ignore for this quote: Check insulation coverage and layers'));await idle(ui);await waitFor(()=>assert.equal(btn(ui,'Confirm and create quotation').disabled,false),{container:dom.window.document.body});assert.equal(job.state.roofScopeHistory.length,1);assert.equal(job.state.roofScopeHistory[0].applicability,'excluded');assert.deepEqual(calls.filter(c=>['review-action','agent-next'].includes(c.action)).map(c=>[c.action,c.revision]),[['review-action',4],['agent-next',5]]);assert.equal(JSON.stringify(job.state.structured),geometry);results.push('Actual owner quick Ignore submits one bound decision, advances native cost once, keeps both measured/priced items, and enables direct quotation without visiting review tabs.');
 ui=await open('ignore',true);await recorded(ui);await click(btn(ui,'Restore to review: Insulation'));await idle(ui);assert.equal(btn(ui,'Ignore for this quote: Check insulation coverage and layers').disabled,false);assert.equal(job.state.roofScopeHistory.at(-1).applicability,'unknown');assert.equal(job.state.estimatingAgent.prepared.held[0].requirement,'insulation');assert.equal(JSON.stringify(job.state.structured),geometry);results.push('Reopening retains the quick exclusion; Restore returns its measurement hold, reprices the current job, and changes no original geometry.');
 ui=await open('advice');await click(btn(ui,'Ignore: Review the native finding'));await idle(ui);assert.equal(job.state.reviewTaskResolutions[0].decision,'ignored');assert.equal(calls.filter(c=>c.action==='agent-next').length,0);await recorded(ui);await click(btn(ui,'Restore to review: Review the native finding'));await idle(ui);assert.equal(btn(ui,'Ignore: Review the native finding').disabled,false);assert.deepEqual(job.state.reviewTaskResolutions,[]);results.push('Advisory Ignore and Restore use saved current-packet receipts with no re-extraction, repricing, scope edit or reason text.');
 ui=await open('conflict');await click(btn(ui,'Ignore for this quote: Check insulation coverage and layers'));await idle(ui);const alert=ui.getByRole('alert');assert.match(alert.textContent,/Job changed/);assert.equal(alert.closest('details'),null);assert.equal(alert.parentElement.dataset.scrolled,'true');assert.equal(job.state.roofScopeHistory,undefined);assert.equal(calls.filter(c=>c.action==='agent-next').length,0);results.push('A stale scope response stays visible outside collapsed preparation, scrolls into view and never triggers repricing or an automatic retry.');
 ui=await open('quote');await waitFor(()=>assert.equal(btn(ui,'Confirm and create quotation').disabled,false),{container:dom.window.document.body});await click(btn(ui,'Confirm and create quotation'));await idle(ui);assert.equal(quoted,1);assert.equal(ui.getByRole('link',{name:'Open saved quotation'}).getAttribute('href'),'/synthetic-test/quotes/'+quoteId+'/customer-edit');assert.equal(calls.filter(c=>c.action==='roof-cost-complete').length,1);results.push('Actual owner confirmation sends the current native preview fingerprint once, validates the returned native route, requests navigation and retains an explicit Open saved quotation link.');
 await click(btn(ui,'Edit job scope'));const detail=Array.from(dom.window.document.querySelectorAll('summary')).find(e=>e.textContent==='Requested work and job instructions');if(detail&&!detail.parentElement.open)await click(detail);await click(ui.getByLabelText('Underlay / insulation'));await click(btn(ui,'Save scope and recalculate'));await idle(ui);assert.equal(ui.queryByRole('link',{name:'Open saved quotation'}),null);assert.equal(job.state.estimatingAgent.prepared.held[0].requirement,'insulation');results.push('A native quotation fallback link is bound to its saved job revision and disappears when scope changes; the old quote is not advertised as the current result.');
 ui=await open('quote-wait');await waitFor(()=>assert.equal(btn(ui,'Confirm and create quotation').disabled,false),{container:dom.window.document.body});await click(btn(ui,'Confirm and create quotation'));assert.equal(btn(ui,'Confirm and create quotation').disabled,true);assert.ok(ui.getAllByRole('status').some(e=>/Saving your review/.test(e.textContent)));fireEvent.click(btn(ui,'Confirm and create quotation'));assert.equal(quoted,1);waiting();await idle(ui);results.push('Quotation preparation shows visible progress and rejects a duplicate click while the native completion request is pending.');
 for(const testMode of ['quote-error','quote-mismatch']){ui=await open(testMode);await waitFor(()=>assert.equal(btn(ui,'Confirm and create quotation').disabled,false),{container:dom.window.document.body});await click(btn(ui,'Confirm and create quotation'));await idle(ui);const error=ui.getByRole('alert');assert.equal(error.closest('details'),null);assert.equal(error.parentElement.dataset.scrolled,'true');assert.equal(ui.queryByRole('link',{name:'Open saved quotation'}),null);assert.equal(quoted,1);assert.equal(calls.filter(c=>c.action==='roof-cost-complete').length,1);results.push(testMode+': native failure or mismatched route produces visible retained-job feedback and no success link, duplicate confirmation or external navigation.');}
 ui=await open('quote-disabled');await waitFor(()=>assert.ok(ui.queryByRole('button',{name:'Confirm and create quotation',exact:true})),{container:dom.window.document.body});assert.equal(btn(ui,'Confirm and create quotation').disabled,true);assert.match(ui.getByText(/Native quotation transfer is not enabled/).textContent,/editable job workspace/);await click(btn(ui,'Open job workspace'));await idle(ui);assert.equal(ui.getByRole('link',{name:'Open saved job workspace'}).getAttribute('href'),'/synthetic-test/quotes/'+quoteId);assert.equal(quoted,0);results.push('Unavailable native quotation transfer explains the condition and still opens the existing editable workspace without fabricating an approved import.');
 ui=await open('quote');const nav=ui.getByRole('navigation',{name:'Job review views'});await click(within(nav).getByRole('button',{name:'Roof plan',exact:true}));await click(btn(ui,'Continue to quotation'));assert.equal(ui.getByRole('region',{name:'Optional job review'}).dataset.scrolled,'true');assert.equal(nav.querySelector('[aria-current="page"]').textContent,'Quotation');assert.equal(quoted,0);results.push('Continue to quotation visibly focuses the quotation review view; changing a review view never submits a quote or records an approval.');
 assert.deepEqual(uncaught,[]);process.stdout.write(JSON.stringify({passed:results.length,results,navigationRequests:navigation.length,uncaughtDOMErrors:uncaught,qualification:'Actual OwnerIntelligence + JobWorkbench + native scope/pricing helpers in React/JSDOM. API transport/native DB writes and route navigation are explicit boundaries; no authenticated hosted app, worker, GPU or model qualification.'},null,2)+'\n');
}finally{if(dom){dom.window.__unmount();await tick();dom.window.close();}}})().catch(error=>{console.error(error);process.exitCode=1;});
