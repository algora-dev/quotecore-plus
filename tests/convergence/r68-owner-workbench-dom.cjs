/** Optional local integration qualification of the actual OwnerIntelligence +
 * JobWorkbench. API/storage and unused legacy panels are explicit test doubles.
 * QC_UI_TEST_DEPS=/path/to/existing/node_modules node tests/convergence/r68-owner-workbench-dom.cjs
 * No authenticated browser, hosted DB, worker, model or real PDF rendering. */
const assert=require('node:assert/strict'),path=require('node:path');
const {webcrypto,createHash}=require('node:crypto'),{File,Blob}=require('node:buffer');
const root=path.resolve(__dirname,'../..'),deps=process.env.QC_UI_TEST_DEPS;
const dependency=name=>require(deps?path.join(deps,name):require.resolve(name,{paths:[root]}));
const {JSDOM,VirtualConsole}=dependency('jsdom'),{within,fireEvent,waitFor}=dependency('@testing-library/dom');
const esbuild=require(require.resolve('esbuild',{paths:[root]}));
const pageBytes='Synthetic rendered page fourteen; no PDF or PNG decoder is exercised.',pageHash=createHash('sha256').update(pageBytes).digest('hex');
const entry=String.raw`
import React from 'react';
import {createRoot} from 'react-dom/client';
import {OwnerIntelligence} from './app/components/intelligence/OwnerIntelligence';
import {initialState} from './app/lib/intelligence/owner-pilot/core';
import {ensureJobSources,emptySourceWorkspace} from './app/lib/intelligence/owner-pilot/job-sources';
const mode=new URLSearchParams(location.search).get('mode'),hash='a'.repeat(64),jobId='11111111-1111-4111-8111-111111111111';
const clone=value=>JSON.parse(JSON.stringify(value));
const base=()=>initialState('Synthetic owner flow','Requested roofing scope: Roof covering.');
const existing=()=>ensureJobSources({...base(),source:{name:'Retained plan.pdf',hash,bytes:100}});
let job=mode==='upload'?null:{id:jobId,revision:4,updated_at:'2026-12-04T00:00:00Z',state:existing()};
const pageFlow=['render-page','pending-page'].includes(mode),pageBytes=${JSON.stringify(pageBytes)},pageHash=${JSON.stringify(pageHash)};
const h=window.__ownerHarness={calls:[],uploads:[],stored:[],renders:[],legacy:[],errors:[],steps:0,hold:mode==='pause',release:null,pageBytes};
if(job&&['resume','pause','render-page','pending-page'].includes(mode))job.state.jobSources.processing={status:'running',mode:pageFlow?'agent':'native',consent:pageFlow,startedAt:'2026-12-04T00:00:00Z',message:'Saved preparation waiting for this session'};
if(pageFlow){
 const oldHash='c'.repeat(64),asset='pages/4-'+oldHash+'.png',plan={page:4,hash:oldHash,bytes:100,width:1000,height:800,asset},calibration={points:[{x:20,y:20},{x:120,y:20}],metres:10};
 const previous={sourceHash:hash,page:4,hash:oldHash,bytes:100,asset,status:'ready',plan,calibration,scanCalibration:{sourceHash:hash,imageHash:oldHash,page:4,status:'owner-confirmed',version:1,reason:'Retained source dimension'}};
 job.state.pageImages=[previous];h.previousPage=clone(previous);
 job.state.attempts=[{id:'old-page-scan',state:'completed',started:'2026-12-04T00:00:00Z',sourceHash:hash,imageHash:oldHash,sourcePage:4,scan:{requestId:'retained-page-four',sourceHash:hash,imageHash:oldHash,sourcePage:4,model:'synthetic',at:'2026-12-04T00:00:00Z',ruleVersions:[],usage:null,geometry:{faces:[],edges:[],notes:[],dimension:null}}}];
 job.state.estimatingAgent={version:1,sourceHash:hash,mode:'agent',stage:'image',extraction:'image',page:14,tried:[4,14],group:null,receipts:[],message:'Known page fourteen is ready for image preparation',revision:4};
 if(mode==='pending-page'){const asset='pages/14-'+pageHash+'.png';job.state.pageImages.push({sourceHash:hash,page:14,hash:pageHash,bytes:new Blob([pageBytes]).size,asset,status:'uploading',renderFrame:{sourceHash:hash,page:14,width:500,height:400,rotation:0}});h.stored.push('files/legacy/'+asset);}
}
const flags={agentEnabled:true,agentLive:pageFlow,live:false,geometryEnabled:true,scanRoutingEnabled:true,ifcEnabled:false,handoffEnabled:false,budget:{used:0,cap:8}};
const result=()=>({...flags,job:clone(job),report:null,candidate:null,jobReview:{version:1,jobId:job.id,revision:job.revision,actorId:'owner',sourceFingerprint:hash,fingerprint:'b'.repeat(64),tasks:[],counts:{held:0,needsReview:0,resolved:0},commercialAuthorized:false}});
function save(state){job={...job,revision:job.revision+1,state,updated_at:'2026-12-04T00:00:00Z'};return clone(job);}
const copy=()=>clone(job.state);
async function dispatch(body){
 h.calls.push(clone(body));
 if(body.action==='list')return {...flags,jobs:job?[clone(job)]:[]};
 if(body.action==='create'){if(job)throw Error('Synthetic duplicate job');job={id:body.id,revision:1,state:initialState(body.title,body.scope),updated_at:'2026-12-04T00:00:00Z'};return {job:clone(job)};}
 if(!job||body.id!==job.id)throw Error('Synthetic wrong job identity');
 if(body.action==='get')return result();
 if(body.action==='file-open'){if(body.fileId!==job.state.jobSources.activeId)throw Error('Synthetic wrong source file');return {url:'https://retained.invalid/original.pdf'};}
 if(body.revision!==job.revision)throw Error('Synthetic stale revision: '+body.action+' sent '+body.revision+' expected '+job.revision);
 if(body.action==='agent-plan-mint'){
  if(!pageFlow||body.page!==14||body.hash!==pageHash||body.renderFrame.sourceHash!==hash||body.renderFrame.page!==14)throw Error('Synthetic rendered page identity changed');
  const s=copy(),asset='pages/14-'+body.hash+'.png';if(s.pageImages.some(image=>image.page===14))throw Error('Unexpected second image mint');
  s.pageImages.push({sourceHash:hash,page:14,hash:body.hash,bytes:body.size,asset,status:'uploading',renderFrame:body.renderFrame});
  return {job:save(s),upload:{bucket:'synthetic-private',path:'files/legacy/'+asset,token:'page-upload-token'}};
 }
 if(body.action==='agent-plan-register'){
  const s=copy(),image=s.pageImages.find(image=>image.page===body.page&&image.hash===body.hash);if(!image||!h.stored.includes('files/legacy/'+image.asset))throw Error('Synthetic saved page upload unavailable');
  image.status='ready';image.plan={page:image.page,hash:image.hash,bytes:image.bytes,width:1000,height:800,asset:image.asset,renderFrame:image.renderFrame};s.plan=image.plan;s.calibration=null;delete s.scanCalibration;
  return {job:save(s)};
 }
 if(body.action==='file-mint'){
  if(h.uploads.length===0)await new Promise(resolve=>setTimeout(resolve,30));
  const s=ensureJobSources(copy());s.jobSources.files.push({id:body.fileId,name:body.name,kind:body.kind,bytes:body.size,hash:body.hash,status:'uploading',workspace:emptySourceWorkspace()});
  return {job:save(s),fileId:body.fileId,upload:{bucket:'synthetic-private',path:'files/'+body.fileId,token:'local-test-token'}};
 }
 if(body.action==='file-register'){
  const s=copy(),f=s.jobSources.files.find(f=>f.id===body.fileId);if(!f)throw Error('Synthetic file absent');
  if(!h.uploads.some(u=>u.path==='files/'+f.id))throw Error('Synthetic file was not uploaded before registration');
  f.status='ready';f.workspace.source={name:f.name,hash:f.hash,bytes:f.bytes,...(f.kind==='image'?{kind:'image'}:{})};
  if(!s.jobSources.activeId){s.jobSources.activeId=f.id;s.jobSources.primaryId=f.id;Object.assign(s,f.workspace);}
  return {job:save(s)};
 }
 if(body.action==='job-start'||body.action==='job-resume'){
  const s=ensureJobSources(copy()),prior=s.jobSources.processing;s.jobSources.processing={status:'running',mode:body.mode??prior?.mode??'native',consent:body.consent??prior?.consent??false,startedAt:'2026-12-04T00:00:00Z',message:'Preparing synthetic retained job'};
  return {job:save(s)};
 }
 if(body.action==='job-next'){
  h.steps++;if(h.hold){h.hold=false;await new Promise(resolve=>{h.release=resolve;});h.release=null;}
  if(pageFlow&&h.steps===1)return {job:clone(job),renderRequest:{sourceHash:hash,page:14,needsPage:false}};
  const s=copy(),done=h.steps>=2;s.jobSources.processing={...s.jobSources.processing,status:done?'review':'running',message:done?'Prepared job ready for review':'First native step retained'};
  if(done)s.jobSources.files.forEach(f=>{f.processed=true;});
  s.estimatingAgent={version:1,sourceHash:s.source.hash,mode:'native',stage:done?'review':'cost',page:null,tried:[],group:null,receipts:[],message:done?'Prepared job ready for review':'First native step retained',revision:job.revision+1};
  return {job:save(s)};
 }
 if(body.action==='job-pause'){const s=copy();s.jobSources.processing={...s.jobSources.processing,status:'paused',message:'Paused after the retained step'};return {job:save(s)};}
 throw Error('Unexpected synthetic API action: '+body.action);
}
window.fetch=async(url,options)=>{
 if(url!=='/api/intelligence-owner')throw Error('Unexpected external request: '+url);
 try{const body=JSON.parse(options.body),data=await dispatch(body);return {ok:true,headers:{get:()=>null},json:async()=>clone(data)};}
 catch(error){h.errors.push(error.message);return {ok:false,headers:{get:()=>null},json:async()=>({error:error.message})};}
};
h.snapshot=()=>clone(job);h.releaseStep=()=>h.release?.();
const appRoot=createRoot(document.getElementById('app'));h.unmount=()=>appRoot.unmount();appRoot.render(<OwnerIntelligence workspaceSlug="synthetic-test" startNew={mode==='upload'} roof3dEnabled/>);
`;
const unrelated={
 AgentNativeDraft:['AgentNativeDraft'],BusinessPreferences:['BusinessPreferences'],FileUploader:['FileUploader'],RoofPreparation:['RoofPreparation'],StructuredGeometry:['StructuredGeometry'],RoofEvidence:['DocumentEvidence','RevisionComparison'],BusinessIntelligenceProfile:['BusinessIntelligenceProfile'],CompanyRoofDefaults:['CompanyRoofDefaults'],PlanMeasurementReview:['PlanMeasurementReview'],ImageScanMeasurementReview:['ImageScanMeasurementReview'],DossierRoof3D:['DrawingSetPage','DossierRoof3D'],DataExport:['DataExport'],RoofRequirementsReview:['RoofRequirementsReview'],PdfGeometryEvidence:['PdfGeometryEvidence'],RoofSkeletonReview:['RoofSkeletonReview']
};
const stubs={
 supabase:'export const createClient=()=>({storage:{from:bucket=>({uploadToSignedUrl:async(path,token,file,options)=>{const h=window.__ownerHarness,row=h.snapshot(),pending=row?.state.pageImages?.find(image=>path.endsWith(image.asset)&&image.status==="uploading");h.uploads.push({bucket,path,token,name:file.name,size:file.size,contentType:options.contentType,savedRevision:row?.revision,pendingMetadataSaved:!!pending});h.stored.push(path);return {error:null};}})}});',
 picker:'export const usePdfPagePicker=()=>({modal:null,convertIfNeeded:async()=>{throw Error("Unexpected manual page picker");}});',
 dialog:'export const QcHostedDialogScope=({children})=>children;',
 render:'export const renderJobPdfPage=async(url,sourceHash,page,signal)=>{const h=window.__ownerHarness;if(signal.aborted)throw Error("Unexpected cancellation");h.renders.push({url,sourceHash,page});return {blob:new Blob([h.pageBytes],{type:"image/png"}),frame:{sourceHash,page,width:500,height:400,rotation:0},pageCount:20};};export const buildJobPdfContactSheet=async()=>{throw Error("Unexpected contact sheet for a known page");};'
};
const plugin={name:'owner-integration-boundaries',setup(build){
 build.onResolve({filter:/.*/},args=>{
  if(args.path==='@/app/lib/supabase/client')return {path:'supabase',namespace:'owner-test'};
  if(!args.importer.replace(/\\/g,'/').endsWith('/OwnerIntelligence.tsx'))return;
  if(args.path==='../PdfPagePicker')return {path:'picker',namespace:'owner-test'};
  if(args.path==='../ui/v2/QcHostedDialog')return {path:'dialog',namespace:'owner-test'};
  if(args.path==='./job-pdf-render')return {path:'render',namespace:'owner-test'};
  const name=path.basename(args.path);if(unrelated[name])return {path:name,namespace:'owner-test'};
 });
 build.onLoad({filter:/.*/,namespace:'owner-test'},args=>({loader:'tsx',resolveDir:root,contents:stubs[args.path]??unrelated[args.path].map(name=>'export function '+name+'(){window.__ownerHarness.legacy.push("'+name+'");return <div data-owner-legacy="'+name+'">Legacy '+name+'</div>;}').join('\n')}));
}};
let dom,bundle;const results=[],errors=[];
const tick=()=>new Promise(resolve=>setTimeout(resolve,20));
const h=()=>dom.window.__ownerHarness,plain=value=>JSON.parse(JSON.stringify(value));
async function open(mode){
 if(dom){h().unmount();await tick();dom.window.close();}const virtual=new VirtualConsole();virtual.on('jsdomError',error=>errors.push(error.message));
 dom=new JSDOM('<!doctype html><html><body><div id="app"></div></body></html>',{url:'http://localhost/?mode='+mode,runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:virtual});
 Object.defineProperty(dom.window,'crypto',{value:webcrypto});Object.assign(dom.window,{TextEncoder,TextDecoder,File,Blob,AbortSignal,AbortController});dom.window.HTMLCanvasElement.prototype.getContext=()=>null;
 global.window=dom.window;global.document=dom.window.document;global.MutationObserver=dom.window.MutationObserver;
 dom.window.eval(bundle);const ui=within(dom.window.document.body);
 await waitFor(()=>{assert.ok(h().calls.some(c=>c.action==='list'));assert.equal(ui.getByRole('button',{name:'New estimate',exact:true}).disabled,false);if(mode==='upload')assert.equal(ui.getByLabelText('Job files').multiple,true);else assert.equal(ui.getByRole('button',{name:'Open',exact:true}).disabled,false);},{container:dom.window.document.body});return ui;
}
const button=(ui,name)=>ui.getByRole('button',{name,exact:true});
async function click(element){fireEvent.click(element);await tick();}
async function opened(mode){const ui=await open(mode);await click(button(ui,'Open'));await waitFor(()=>ui.getByRole('heading',{name:'Prepare this job',exact:true}),{container:dom.window.document.body});await waitFor(()=>assert.equal(button(ui,'All jobs').disabled,false),{container:dom.window.document.body});return ui;}
function oneWorkbench(ui){assert.equal(ui.getAllByRole('heading',{name:'Prepare this job',exact:true}).length,1);assert.equal(dom.window.document.querySelectorAll('[aria-label="Job workbench"]').length,1);assert.equal(dom.window.document.querySelectorAll('[data-owner-legacy]').length,0);assert.equal(ui.queryByText('ScanAssist · choose the best source'),null);assert.equal(ui.queryByRole('heading',{name:'Quick job verification'}),null);assert.equal(ui.queryByRole('button',{name:'Choose roof plan image'}),null);}
(async()=>{try{
 bundle=(await esbuild.build({stdin:{contents:entry,resolveDir:root,loader:'tsx'},bundle:true,write:false,format:'iife',platform:'browser',jsx:'automatic',tsconfig:path.join(root,'tsconfig.json'),loader:{'.css':'empty'},plugins:[plugin],logLevel:'silent'})).outputFiles[0].text;
 let ui=await opened('existing');oneWorkbench(ui);assert.equal(h().legacy.length,0);assert.equal(h().errors.length,0);results.push('Opening a retained job renders one actual Workbench, with no old ScanAssist, native panel collection or manual page picker.');
 ui=await opened('resume');await click(button(ui,'Resume retained preparation'));await waitFor(()=>assert.equal(h().snapshot().state.jobSources.processing.status,'review'),{container:dom.window.document.body});await waitFor(()=>assert.equal(button(ui,'All jobs').disabled,false),{container:dom.window.document.body});oneWorkbench(ui);assert.equal(h().steps,2);assert.equal(h().calls.filter(c=>c.action==='job-resume').length,1);assert.deepEqual(plain(h().calls.filter(c=>['job-resume','job-next'].includes(c.action)).map(c=>c.revision)),[4,5,6]);assert.equal(h().errors.length,0);results.push('Resume from persisted-running state advances actual Owner orchestration through current revisions until review and releases the busy lock.');
 ui=await opened('pause');await click(button(ui,'Resume retained preparation'));await waitFor(()=>assert.ok(h().release),{container:dom.window.document.body});await waitFor(()=>assert.equal(button(ui,'Pause after current step').disabled,false),{container:dom.window.document.body});await click(button(ui,'Pause after current step'));h().releaseStep();await waitFor(()=>assert.equal(h().snapshot().state.jobSources.processing.status,'paused'),{container:dom.window.document.body});await waitFor(()=>assert.equal(button(ui,'Resume preparation').disabled,false),{container:dom.window.document.body});assert.equal(h().steps,1);assert.deepEqual(plain(h().calls.filter(c=>['job-resume','job-next','job-pause'].includes(c.action)).map(c=>[c.action,c.revision])),[['job-resume',4],['job-next',5],['job-pause',6]]);assert.equal(button(ui,'All jobs').disabled,false);assert.equal(h().errors.length,0);results.push('Pause during a pending operation retains that result, saves one pause at the new revision and leaves the UI available to resume.');
 ui=await open('upload');const first=new File(['%PDF-synthetic roof'],'Roof plan.pdf',{type:'application/pdf'}),second=new File(['%PDF-synthetic elevation'],'Elevation.pdf',{type:'application/pdf'});fireEvent.change(ui.getByLabelText('Job files'),{target:{files:[first,second]}});await tick();assert.equal(button(ui,'Upload and prepare job').disabled,false);await click(button(ui,'Upload and prepare job'));await waitFor(()=>assert.equal(h().snapshot()?.state.jobSources?.processing?.status,'review'),{container:dom.window.document.body,timeout:5000});await waitFor(()=>assert.equal(button(ui,'All jobs').disabled,false),{container:dom.window.document.body});oneWorkbench(ui);
 const actions=h().calls.filter(c=>!['list','get'].includes(c.action));assert.deepEqual(plain(actions.map(c=>c.action)),['create','file-mint','file-register','file-mint','file-register','job-start','job-next','job-next']);assert.deepEqual(plain(actions.slice(1).map(c=>c.revision)),[1,2,3,4,5,6,7]);assert.equal(new Set(actions.map(c=>c.id)).size,1);assert.equal(h().uploads.length,2);assert.deepEqual(plain(h().uploads.map(u=>u.name)),['Roof plan.pdf','Elevation.pdf']);assert.ok(h().snapshot().state.jobSources.files.every(f=>f.status==='ready'&&f.processed));assert.equal(h().errors.length,0);assert.equal(h().legacy.length,0,'Fresh intake must not mount the legacy panel collection while original files are being retained');results.push('Multi-file intake creates one job, hashes/uploads/registers both originals in revision order, and starts one preparation run without mounting legacy panels.');
 const intakeLegacy=[...new Set(h().legacy)];
 ui=await opened('render-page');await click(button(ui,'Resume retained preparation'));await waitFor(()=>assert.equal(h().snapshot().state.jobSources.processing.status,'review'),{container:dom.window.document.body});await waitFor(()=>assert.equal(button(ui,'All jobs').disabled,false),{container:dom.window.document.body});oneWorkbench(ui);
 assert.deepEqual(plain(h().calls.filter(c=>!['list','get','file-open'].includes(c.action)).map(c=>[c.action,c.revision])),[['job-resume',4],['job-next',5],['agent-plan-mint',5],['agent-plan-register',6],['job-next',7]]);assert.equal(h().renders.length,1);assert.deepEqual(plain(h().renders[0]),{url:'https://retained.invalid/original.pdf',sourceHash:'a'.repeat(64),page:14});assert.equal(h().uploads.length,1);assert.equal(h().uploads[0].path,'files/legacy/pages/14-'+pageHash+'.png');assert.equal(h().uploads[0].savedRevision,6);assert.equal(h().uploads[0].pendingMetadataSaved,true);assert.equal(h().snapshot().state.plan.asset,'pages/14-'+pageHash+'.png');assert.deepEqual(plain(h().snapshot().state.pageImages[0]),plain(h().previousPage));assert.equal(h().snapshot().state.attempts[0].scan.requestId,'retained-page-four');assert.equal(h().errors.length,0);results.push('Known-page render request uses the automatic rendering boundary, saves immutable page metadata before upload, then registers at the new revision without legacy mint/register or a manual picker.');
 ui=await opened('pending-page');await click(button(ui,'Resume retained preparation'));await waitFor(()=>assert.equal(h().snapshot().state.jobSources.processing.status,'review'),{container:dom.window.document.body});await waitFor(()=>assert.equal(button(ui,'All jobs').disabled,false),{container:dom.window.document.body});oneWorkbench(ui);
 assert.deepEqual(plain(h().calls.filter(c=>!['list','get'].includes(c.action)).map(c=>[c.action,c.revision])),[['job-resume',4],['job-next',5],['agent-plan-register',5],['job-next',6]]);assert.equal(h().renders.length,0);assert.equal(h().uploads.length,0);assert.equal(h().snapshot().state.plan.asset,'pages/14-'+pageHash+'.png');assert.deepEqual(plain(h().snapshot().state.pageImages[0]),plain(h().previousPage));assert.equal(h().snapshot().state.attempts.length,1);assert.equal(h().errors.length,0);results.push('Saved pending page registration resumes an already uploaded immutable image without another render, mint or upload, retaining earlier page calibration and attempts.');
 assert.deepEqual(errors,[]);process.stdout.write(JSON.stringify({passed:results.length,results,legacyComponentsMountedDuringIntake:intakeLegacy,uncaughtDOMErrors:errors.length,qualification:'Actual OwnerIntelligence, JobWorkbench and client core helpers in React/JSDOM. API/storage, PDF rendering boundary and unrelated legacy panels are test doubles. No real browser layout/GPU, authenticated app, PDF rendering, database, worker or model qualification.'},null,2)+'\n');
}finally{if(dom){h().unmount();await tick();dom.window.close();}}})().catch(error=>{console.error(error);process.exitCode=1;});
