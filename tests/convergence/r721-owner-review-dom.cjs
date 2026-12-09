/** R7.2.1 saved single-source routing regression.
 * Actual OwnerIntelligence + JobWorkbench; API/storage and unrelated legacy
 * panels are explicit boundaries. No hosted service, model or PDF decoder.
 * QC_UI_TEST_DEPS=/path/to/existing/node_modules node tests/convergence/r721-owner-review-dom.cjs */
const assert=require('node:assert/strict'),path=require('node:path');
const {webcrypto}=require('node:crypto'),{File,Blob}=require('node:buffer');
const root=path.resolve(__dirname,'../..'),deps=process.env.QC_UI_TEST_DEPS;
const dependency=name=>require(deps?path.join(deps,name):require.resolve(name,{paths:[root]}));
const {JSDOM,VirtualConsole}=dependency('jsdom'),{within,fireEvent,waitFor}=dependency('@testing-library/dom');
const esbuild=require(require.resolve('esbuild',{paths:[root]}));
const entry=String.raw`
import React from 'react';
import {createRoot} from 'react-dom/client';
import {OwnerIntelligence} from './app/components/intelligence/OwnerIntelligence';
import {initialState} from './app/lib/intelligence/owner-pilot/core';
import {ownerCalibration} from './app/lib/intelligence/owner-pilot/agent-calibration';
import {proposalRequirementsRoof} from './app/lib/intelligence/roofing/proposal-requirements';
import {scopeText} from './app/lib/intelligence/roofing/intake-scope';
import {appendScopeDecision} from './app/lib/intelligence/roofing/requirements';
const mode=new URLSearchParams(location.search).get('mode'),hash='a'.repeat(64),jobId='11111111-1111-4111-8111-111111111111';
const clone=value=>JSON.parse(JSON.stringify(value));
const document={schemaVersion:1,sourceHash:hash,page:1,width:300,height:300,paths:[],candidateCount:0,omitted:{},engine:'Synthetic retained PDF',truncated:false,
 roofProposal:{reviewRequired:true,outline:[[0,0],[100,0],[100,100],[0,100]],outlineRefs:['a','b'],lines:[{a:[50,0],b:[50,100],refs:['ridge'],connected:true,preferred:true}],faces:[[[0,0],[50,0],[50,100],[0,100]],[[50,0],[100,0],[100,100],[50,100]]],fallEvidence:[{face:0,pitch:25,downhill:180,shaftRef:'a',headRef:'b',labelPoint:[20,20]},{face:1,pitch:25,downhill:0,shaftRef:'c',headRef:'d',labelPoint:[80,20]}]}};
const state={...initialState('Retained single-source job','Requested roofing scope: Roof covering.'),source:{name:'Retained plan.pdf',hash,bytes:100},pdfNativePage:1,pdfEvidence:{document,agentCalibration:ownerCalibration(document,{sourceHash:hash,page:1,method:'owner-scale',denominator:100,confirmed:true})},estimatingAgent:{version:1,sourceHash:hash,mode:'native',extraction:'native',stage:mode==='held'?'held':'review',page:1,tried:[1],group:null,receipts:[],message:'Retained measurements',revision:4}};
const structured={source:{name:'Retained model.dxf',hash,bytes:100,format:'dxf'},selectedLayer:'ROOF',document:{schemaVersion:1,sourceHash:hash,format:'dxf',units:'m',engine:'Synthetic CAD',origin:[0,0,0],faces:[{id:'face',sourceRefs:['DXF:ROOF'],outer:[[0,0,2],[10,0,2],[10,5,3],[0,5,3]],holes:[]}],inventory:{faces:1},layers:{ROOF:1},issues:[]}};
if(mode==='image'){state.source={name:'Retained image.png',hash,bytes:100,kind:'image'};state.pdfEvidence=undefined;state.pdfNativePage=undefined;state.plan={page:1,hash,bytes:100,width:300,height:300};state.calibration={points:[{x:0,y:0},{x:100,y:0}],metres:10};state.scanCalibration={sourceHash:hash,imageHash:hash,page:1,status:'owner-confirmed',version:1,reason:'Verified owner dimension'};state.estimatingAgent.extraction='image';}
if(mode==='model'){state.source=null;state.pdfEvidence=undefined;state.pdfNativePage=undefined;state.structured=structured;state.estimatingAgent.extraction='cad';state.estimatingAgent.page=null;}
if(mode==='dual')state.structured=structured;
if(mode==='selection')state.pdfEvidence.selection={ids:[],metresPerPoint:1};
if(mode==='plan-review')state.pdfEvidence.planReview={};
if(mode==='reconstruction')state.pdfEvidence.reconstruction={};
if(mode==='manual-cost')state.roofCostReview={source:'pdf',sourceHash:hash,fingerprint:'f'.repeat(64),sourceFingerprint:'d'.repeat(64),jobRevision:3,collectionRevision:'c'.repeat(64),selections:[],actor:jobId,at:'2026-12-05T00:00:00Z'};
if(mode==='stale-source')state.estimatingAgent.sourceHash='b'.repeat(64);
if(mode==='stale-revision')state.estimatingAgent.revision=3;
if(['scope-decision','scope-conflict'].includes(mode)){state.scope=scopeText(['covering','underlay'],'');state.estimatingAgent.prepared={requirements:[],held:[{requirement:'insulation',reason:'Coverage not established'}],selections:[],componentOptions:[],estimate:null,quotePreference:null,businessMemoryRevision:null,commercialAuthorized:false};}
let job={id:jobId,revision:4,updated_at:'2026-12-05T00:00:00Z',state};
const h=window.__ownerHarness={calls:[],legacy:[],errors:[],steps:0,rendered:[]};
const flags={agentEnabled:mode!=='disabled',agentLive:false,live:false,geometryEnabled:true,scanRoutingEnabled:true,ifcEnabled:false,handoffEnabled:true,budget:{used:0,cap:8}};
const sourceTask={id:'source:inspect',fingerprint:'e'.repeat(64),kind:'source',status:'needs-review',priority:'review',title:'Compare retained source',found:'Inspect the original.',reason:'Synthetic read-only source action.',how:['Open the original source.'],sourceId:hash,sourceHash:hash,evidence:[],actions:[{id:'inspect_source',kind:'inspect_source',label:'Inspect retained source',sourceId:hash}]};
const packet=()=>({version:1,jobId,revision:job.revision,actorId:jobId,sourceFingerprint:hash,fingerprint:'d'.repeat(64),tasks:mode==='source-action'?[sourceTask]:[],counts:{held:0,needsReview:mode==='source-action'?1:0,resolved:0},commercialAuthorized:false});
const shownCandidate=()=>{const c=job.state.pdfEvidence?.document?.roofProposal&&!['selection','plan-review','reconstruction','manual-cost','stale-source'].includes(mode)?proposalRequirementsRoof(job.state):null;return c&&['scope-decision','scope-conflict'].includes(mode)?{...c,inputFingerprint:'c'.repeat(64)}:c;};
const result=()=>({...flags,job:clone(job),report:null,candidate:shownCandidate(),jobReview:packet()});
const save=(stage,extra={})=>{job={...job,revision:job.revision+1,state:{...job.state,...extra,estimatingAgent:{...job.state.estimatingAgent,stage,revision:job.revision+1}}};return clone(job);};
async function dispatch(body){
 h.calls.push(clone(body));
 if(body.action==='list')return {...flags,jobs:[clone(job)]};
 if(body.id!==job.id)throw Error('Synthetic wrong job identity');
 if(body.action==='get')return result();
 if(body.action==='open'){if(body.kind!==(mode==='image'?'png':'pdf'))throw Error('Synthetic wrong original kind');return {url:'https://retained.invalid/'+(body.kind==='png'?'original.png':'original.pdf')};}
 if(body.action==='file-open'){if(mode!=='model'||body.fileId!=='legacy')throw Error('Unexpected legacy file identity');return {url:'https://retained.invalid/original.dxf'};}
 if(body.revision!==job.revision)throw Error('Synthetic stale revision: '+body.action+' sent '+body.revision+' expected '+job.revision);
 if(body.action==='review-action')return {job:clone(job),reviewAction:{kind:'inspect_source',sourceId:hash}};
 if(body.action==='agent-resume'){assertMode('held');return {job:save('geometry')};}
 if(body.action==='agent-start'){if(body.mode!=='native'||body.consent!==false)throw Error('Unexpected reasoning authorization');return {job:save('geometry')};}
 if(body.action==='agent-calibrate'){
  const c=body.calibration;if(c.sourceHash!==hash||c.page!==1||c.denominator!==200||c.confirmed!==true)throw Error('Current scale binding missing');
  return {job:save('assess',{pdfEvidence:{...job.state.pdfEvidence,agentCalibration:ownerCalibration(document,c,job.state.pdfEvidence.agentCalibration)}})};
 }
 if(body.action==='agent-scope-decision'){const d=body.decision;if(d.sourceHash!==hash||d.fingerprint!=='c'.repeat(64)||d.approved!==true||JSON.stringify(d.requirements)!==JSON.stringify(['insulation'])||d.applicability!=='excluded'||!d.reason.trim())throw Error('Unexpected scope intent');if(mode==='scope-conflict')throw Error('Job changed. Refresh to continue.');const history=appendScopeDecision(shownCandidate(),job.state.roofScopeHistory??[],{...d,requirement:'insulation'},jobId,job.revision,'2026-12-05T00:00:00Z');return {job:save('cost',{roofScopeHistory:history})};}
 if(body.action==='job-scope')return {job:save('cost',{scope:body.scope})};
 if(body.action==='agent-next'){h.steps++;return {job:save(job.state.estimatingAgent.stage==='cost'?'review':'cost')};}
 throw Error('Unexpected synthetic API action: '+body.action);
}
function assertMode(expected){if(mode!==expected)throw Error('Unexpected '+expected+' action');}
window.fetch=async(url,options)=>{if(url!=='/api/intelligence-owner')throw Error('Unexpected external request: '+url);try{const data=await dispatch(JSON.parse(options.body));return {ok:true,headers:{get:()=>null},json:async()=>clone(data)}}catch(error){h.errors.push(error.message);return {ok:false,headers:{get:()=>null},json:async()=>({error:error.message})};}};
h.snapshot=()=>clone(job);
const appRoot=createRoot(window.document.getElementById('app'));h.unmount=()=>appRoot.unmount();appRoot.render(<OwnerIntelligence workspaceSlug="synthetic-test" startNew={false} startJobId={jobId} roof3dEnabled/>);
`;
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
let dom,bundle;const results=[],uncaught=[];
const tick=()=>new Promise(r=>setTimeout(r,20)),h=()=>dom.window.__ownerHarness,plain=value=>JSON.parse(JSON.stringify(value));
async function open(mode){
 if(dom){h().unmount();await tick();dom.window.close();}const virtual=new VirtualConsole();virtual.on('jsdomError',e=>uncaught.push(e.message));
 dom=new JSDOM('<!doctype html><html><body><div id="app"></div></body></html>',{url:'http://localhost/?mode='+mode,runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:virtual});
 Object.defineProperty(dom.window,'crypto',{value:webcrypto});Object.assign(dom.window,{TextEncoder,TextDecoder,File,Blob,AbortSignal,AbortController});dom.window.HTMLCanvasElement.prototype.getContext=()=>null;dom.window.URL.createObjectURL=()=> 'blob:synthetic-source';dom.window.URL.revokeObjectURL=()=>{};
 global.window=dom.window;global.document=dom.window.document;global.MutationObserver=dom.window.MutationObserver;
 dom.window.eval(bundle);const ui=within(dom.window.document.body);
 await waitFor(()=>assert.equal(ui.getByRole('button',{name:'All jobs',exact:true}).disabled,false),{container:dom.window.document.body});await tick();await tick();return ui;
}
const button=(ui,name)=>ui.getByRole('button',{name,exact:true});
async function click(element){assert.notEqual(element.disabled,true);fireEvent.click(element);await tick();}
async function change(element,value){fireEvent.change(element,{target:{value}});await tick();}
async function stage(ui,name){const nav=ui.getByRole('navigation',{name:'Job review views'});await click(within(nav).getByRole('button',{name,exact:true}));}
function workbench(ui){assert.equal(dom.window.document.querySelectorAll('[aria-label="Job workbench"]').length,1);assert.equal(ui.getByRole('navigation',{name:'Job review views'}).querySelector('[aria-current="page"]').textContent,'Overview');assert.equal(h().legacy.length,0);assert.equal(h().snapshot().state.jobSources,undefined);}
async function preparation(ui){const summary=Array.from(dom.window.document.querySelectorAll('summary')).find(e=>/Job preparation|Prepare this job/.test(e.textContent));if(summary&&!summary.parentElement.open){await click(summary);}}
async function idle(ui){await waitFor(()=>assert.equal(button(ui,'All jobs').disabled,false),{container:dom.window.document.body});assert.deepEqual(plain(h().errors),[]);assert.equal(h().snapshot().state.jobSources,undefined);}
(async()=>{try{
 bundle=(await esbuild.build({stdin:{contents:entry,resolveDir:root,loader:'tsx'},bundle:true,write:false,format:'iife',platform:'browser',jsx:'automatic',tsconfig:path.join(root,'tsconfig.json'),loader:{'.css':'empty'},plugins:[plugin],logLevel:'silent'})).outputFiles[0].text;
 for(const mode of ['pdf','image','model']){const ui=await open(mode);workbench(ui);await stage(ui,'Calibration');const summary=Array.from(dom.window.document.querySelectorAll('summary')).find(e=>/Job drawings/.test(e.textContent));if(summary&&!summary.parentElement.open)await click(summary);assert.equal(button(ui,'All jobs').disabled,false);assert.equal(ui.queryByRole('button',{name:'Use for measurements',exact:true}),null);assert.equal(h().calls.some(c=>c.action==='file-select'),false);await idle(ui);results.push(mode+': compatible saved source opens actual Overview and optional review without state migration or invalid file selection.');}
 let ui=await open('held');workbench(ui);await preparation(ui);await click(button(ui,'Resume preparation'));await waitFor(()=>assert.equal(h().snapshot().state.estimatingAgent.stage,'review'),{container:dom.window.document.body});await idle(ui);assert.deepEqual(plain(h().calls.filter(c=>['agent-resume','agent-next'].includes(c.action)).map(c=>[c.action,c.revision])),[['agent-resume',4],['agent-next',5],['agent-next',6]]);results.push('Held legacy preparation resumes the existing agent once and advances current revisions to review.');
 for(const mode of ['prepare','stale-revision']){ui=await open(mode);workbench(ui);await preparation(ui);await click(button(ui,'Prepare remaining drawings'));await waitFor(()=>assert.equal(h().snapshot().revision,7),{container:dom.window.document.body});await idle(ui);assert.deepEqual(plain(h().calls.filter(c=>['agent-start','agent-next'].includes(c.action)).map(c=>[c.action,c.revision])),[['agent-start',4],['agent-next',5],['agent-next',6]]);assert.equal(h().calls.some(c=>c.action==='job-start'),false);results.push(mode+': native preparation uses versioned agent-start and no invented job inventory or AI consent.');}
 ui=await open('correct');workbench(ui);await stage(ui,'Calibration');await click(button(ui,'Confirm or correct scale'));await click(button(ui,'Confirm / override scale'));await change(ui.getByLabelText('Effective scale 1 : N'),'200');assert.equal(button(ui,'Apply scale and recalculate').disabled,true);await click(ui.getByLabelText(/I checked this scale against/));await click(button(ui,'Apply scale and recalculate'));await waitFor(()=>assert.equal(h().snapshot().revision,7),{container:dom.window.document.body});await idle(ui);assert.deepEqual(plain(h().calls.filter(c=>['agent-calibrate','agent-next'].includes(c.action)).map(c=>[c.action,c.revision])),[['agent-calibrate',4],['agent-next',5],['agent-next',6]]);assert.equal(h().snapshot().state.pdfEvidence.agentCalibration.denominator,200);results.push('Scale correction retains explicit owner confirmation, hash/page binding and each current revision before native recomputation.');
 ui=await open('scope');workbench(ui);await click(button(ui,'Edit job scope'));const scopeDetails=Array.from(dom.window.document.querySelectorAll('summary')).find(e=>e.textContent==='Requested work and job instructions');if(scopeDetails&&!scopeDetails.parentElement.open)await click(scopeDetails);await click(ui.getByLabelText('Fixings / sealants'));await change(ui.getByLabelText('Additional job instructions'),'Only the selected work for this job.');await click(button(ui,'Save scope and recalculate'));await waitFor(()=>assert.equal(h().snapshot().revision,6),{container:dom.window.document.body});await idle(ui);assert.deepEqual(plain(h().calls.filter(c=>['job-scope','agent-next'].includes(c.action)).map(c=>[c.action,c.revision])),[['job-scope',4],['agent-next',5]]);assert.equal(h().calls.some(c=>c.action==='job-start'),false);results.push('A supported scope edit recalculates the current single source without replacing it with a multi-source processing record.');
 ui=await open('source-action');workbench(ui);await click(button(ui,'Inspect retained source'));await idle(ui);assert.equal(h().calls.filter(c=>c.action==='review-action').length,1);assert.equal(h().calls.some(c=>c.action==='file-select'),false);assert.match(ui.getByRole('navigation',{name:'Job review views'}).querySelector('[aria-current="page"]').textContent,/^Calibration(?: · 1)?$/);assert.ok(h().calls.some(c=>c.action==='open'&&c.kind==='pdf'));results.push('A legacy source-hash review action opens the retained PDF without treating its hash as an inventory file ID.');
 ui=await open('scope-decision');workbench(ui);const retained=JSON.stringify(h().snapshot().state.pdfEvidence);await click(button(ui,'Edit job scope'));assert.equal(button(ui,'Save selected scope and recalculate').disabled,true);await click(ui.getByLabelText('Select Insulation for scope decision'));assert.equal(button(ui,'Save selected scope and recalculate').disabled,true);await change(ui.getByLabelText('Reason or source reference'),'Owner confirmed insulation is outside this roofing job.');await click(button(ui,'Save selected scope and recalculate'));await waitFor(()=>assert.equal(h().snapshot().revision,6),{container:dom.window.document.body});await idle(ui);assert.deepEqual(plain(h().calls.filter(c=>['agent-scope-decision','agent-next'].includes(c.action)).map(c=>[c.action,c.revision])),[['agent-scope-decision',4],['agent-next',5]]);assert.equal(h().snapshot().state.roofScopeHistory.length,1);assert.equal(h().snapshot().state.roofScopeHistory[0].applicability,'excluded');assert.equal(JSON.stringify(h().snapshot().state.pdfEvidence),retained);results.push('Individual scope review requires selected items and a reason, submits explicit native intent, then recomputes once without changing source measurements.');
 ui=await open('scope-conflict');workbench(ui);await click(button(ui,'Edit job scope'));await click(ui.getByLabelText('Select Insulation for scope decision'));await change(ui.getByLabelText('Reason or source reference'),'Owner confirmed this exclusion.');await click(button(ui,'Save selected scope and recalculate'));await waitFor(()=>assert.equal(button(ui,'All jobs').disabled,false),{container:dom.window.document.body});assert.equal(h().calls.filter(c=>c.action==='agent-scope-decision').length,1);assert.equal(h().calls.filter(c=>c.action==='agent-next').length,0);assert.equal(h().snapshot().state.roofScopeHistory,undefined);assert.ok(ui.getAllByText(/Job changed/).length);results.push('A scope CAS conflict refreshes current saved state and is never automatically retried or priced as if approved.');
 for(const mode of ['selection','plan-review','reconstruction','manual-cost','dual','stale-source','disabled']){ui=await open(mode);assert.equal(dom.window.document.querySelectorAll('[aria-label="Job workbench"]').length,0);assert.ok(h().legacy.length>0);assert.equal(h().snapshot().state.jobSources,undefined);assert.deepEqual(plain(h().errors),[]);results.push(mode+': explicit legacy review, ambiguous source or unavailable feature keeps its existing workflow.');}
 assert.deepEqual(uncaught,[]);process.stdout.write(JSON.stringify({passed:results.length,results,uncaughtDOMErrors:uncaught.length,qualification:'Actual OwnerIntelligence, JobWorkbench and local source/calibration helpers in React/JSDOM; synthetic API/storage and source rendering boundary. No hosted DB, authenticated browser, GPU, worker or model qualification.'},null,2)+'\n');
}finally{if(dom){h().unmount();await tick();dom.window.close();}}})().catch(error=>{console.error(error);process.exitCode=1;});
