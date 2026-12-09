/** Production calibration component interaction and preview lifecycle. The
 * renderer is stubbed: this verifies UI/source binding and cancellation, not
 * browser PDF rasterization. Native page extraction is tested separately.
 * QC_UI_TEST_DEPS=/path/to/existing/node_modules node tests/convergence/r72-calibration-dom.cjs
 */
const assert=require('node:assert/strict'),path=require('node:path');
const root=path.resolve(__dirname,'../..'),deps=process.env.QC_UI_TEST_DEPS;
const dependency=name=>require(deps?path.join(deps,name):require.resolve(name,{paths:[root]}));
const {JSDOM,VirtualConsole}=dependency('jsdom'),{within,fireEvent,waitFor}=dependency('@testing-library/dom');
const esbuild=require(require.resolve('esbuild',{paths:[root]}));
const entry=String.raw`import React from 'react';
import {createRoot} from 'react-dom/client';
import {CalibrationEvidence} from './app/components/intelligence/CalibrationEvidence';
import {calibrationFixture} from './tests/convergence/r72-calibration-fixture';
import {autoCalibration} from './app/lib/intelligence/owner-pilot/agent-calibration';
const mode=new URLSearchParams(location.search).get('mode'),calls:any[]=[];(window as any).__calls=calls;
let f=calibrationFixture(),props:any={active:false,...(mode==='embedded'?{background:'data:image/png;base64,fixture'}:{})};
const reactRoot=createRoot(document.getElementById('app')!);
function render(){reactRoot.render(<CalibrationEvidence {...props} document={f.p} state={f.state} openSource={async()=>{calls.push({action:'open',hash:f.p.sourceHash});if(mode==='failure')throw Error('Unavailable source');return 'retained-source';}} onCorrect={()=>calls.push({action:'correct'})}/>);}
(window as any).__set=(next:any)=>{props={...props,...next};render();};
(window as any).__native=()=>JSON.stringify(f.state);
(window as any).__source=()=>{f=calibrationFixture();f.p.sourceHash='b'.repeat(64);f.state.source!.hash=f.p.sourceHash;f.dossier.sourceHash=f.p.sourceHash;f.state.pdfEvidence!.agentCalibration=autoCalibration(f.p,f.dossier)!;render();};
(window as any).__wrongSource=()=>{f.state={...f.state,source:{...f.state.source!,hash:'c'.repeat(64)}};render();};
(window as any).__unmount=()=>reactRoot.unmount();render();
`;
const stub=String.raw`export async function renderNativePlanPreview(link:any,p:any,signal:AbortSignal){
 const w=window as any;w.__calls.push({action:'render',hash:p.sourceHash});signal.addEventListener('abort',()=>w.__calls.push({action:'abort',hash:p.sourceHash}));
 if(new URLSearchParams(location.search).get('mode')==='pending')return await new Promise(resolve=>{(w.__pending??=[]).push(()=>resolve(new Blob(['source'])));});
 return new Blob(['source']);
}`;
let dom;const errors=[],results=[];
const tick=()=>new Promise(resolve=>setTimeout(resolve,25)),calls=()=>Array.from(dom.window.__calls);
async function main(){
 const build=await esbuild.build({stdin:{contents:entry,resolveDir:root,loader:'tsx'},bundle:true,write:false,format:'iife',platform:'browser',jsx:'automatic',tsconfig:path.join(root,'tsconfig.json'),loader:{'.css':'empty'},logLevel:'silent',plugins:[{name:'preview-fixture',setup(build){build.onResolve({filter:/^\.\/native-plan-preview$/},()=>({path:'native-plan-preview',namespace:'fixture'}));build.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:stub,loader:'ts'}));}}]});
 const bundle=build.outputFiles[0].text;
 async function open(mode='normal'){
  if(dom)dom.window.close();const console=new VirtualConsole();console.on('jsdomError',error=>errors.push(error.message));dom=new JSDOM('<!doctype html><html><body><div id="app"></div></body></html>',{url:'http://localhost/?mode='+mode,runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:console});
  dom.window.TextEncoder=global.TextEncoder;dom.window.TextDecoder=global.TextDecoder;let next=0;
  dom.window.URL.createObjectURL=()=>{const url='blob:source-'+(++next);dom.window.__calls.push({action:'blob',url});return url;};dom.window.URL.revokeObjectURL=url=>dom.window.__calls.push({action:'revoke',url});
  global.window=dom.window;global.document=dom.window.document;global.MutationObserver=dom.window.MutationObserver;dom.window.eval(bundle);await tick();return within(dom.window.document.body);
 }
 let ui=await open(),before=dom.window.__native();assert.equal(ui.queryByRole('heading'),null);assert.equal(calls().length,0);dom.window.__set({active:true});
 await waitFor(()=>assert.equal(dom.window.document.querySelector('image')?.getAttribute('href'),'blob:source-1'),{container:dom.window.document.body});
 assert.equal(ui.getByRole('heading',{name:'Scale checked against source dimensions'}).tagName,'H3');assert.equal(calls().filter(c=>c.action==='open').length,1);assert.equal(calls().filter(c=>c.action==='render').length,1);
 const svg=ui.getByRole('group',{name:'Original source page with calibration evidence'}),initial=svg.getAttribute('viewBox');
 assert.equal(svg.querySelector('[data-calibration-endpoint="native:10:0:0:0"]').getAttribute('cx'),'200');assert.equal(svg.querySelector('[data-calibration-endpoint="native:10:0:0:0"]').getAttribute('cy'),'600');assert.equal(svg.querySelectorAll('[data-calibration-span][data-calibration-used="true"]').length,2);
 fireEvent.click(ui.getByRole('button',{name:'Show 600 mm printed dimension on source'}));await tick();assert.notEqual(svg.getAttribute('viewBox'),initial);assert.ok(ui.getByText(/Native distance at 1:100: 600 mm/));
 fireEvent.click(ui.getByRole('button',{name:'Show Scale 1:100 on source'}));await tick();const scale=svg.querySelector('[data-scale-mark]');assert.equal(scale.getAttribute('x'),'780');assert.equal(scale.getAttribute('y'),'748');assert.equal(scale.getAttribute('width'),'70');assert.equal(scale.getAttribute('height'),'12');assert.equal(scale.getAttribute('aria-pressed'),'true');
 fireEvent.keyDown(svg,{key:'Home'});await tick();assert.equal(svg.getAttribute('viewBox'),initial);assert.equal(dom.window.__native(),before);
 results.push('Native accepted endpoints and printed-scale bounds match source coordinates; clicking evidence zooms to it, keyboard restores the page and no source quantity or calibration is changed');
 fireEvent.click(ui.getByRole('button',{name:'Confirm or correct scale'}));await tick();assert.equal(calls().filter(c=>c.action==='correct').length,1);
 dom.window.__set({active:false});await tick();assert.equal(ui.queryByRole('heading'),null);assert.equal(dom.window.document.querySelector('image').getAttribute('href'),'blob:source-1');dom.window.__set({active:true});await tick();assert.equal(calls().filter(c=>c.action==='render').length,1);assert.equal(calls().filter(c=>c.action==='revoke').length,0);
 dom.window.__source();await waitFor(()=>assert.equal(dom.window.document.querySelector('image')?.getAttribute('href'),'blob:source-2'),{container:dom.window.document.body});assert.equal(calls().filter(c=>c.action==='render').length,2);assert.deepEqual(calls().filter(c=>c.action==='revoke').map(c=>c.url),['blob:source-1']);
 dom.window.__unmount();await tick();assert.deepEqual(calls().filter(c=>c.action==='revoke').map(c=>c.url),['blob:source-1','blob:source-2']);
 results.push('Preview is lazy and retained across inactive tools; source replacement and unmount revoke only the corresponding retained blob');

 ui=await open('pending');dom.window.__set({active:true});await waitFor(()=>assert.equal(calls().filter(c=>c.action==='render').length,1),{container:dom.window.document.body});dom.window.__set({active:false});await tick();assert.equal(calls().filter(c=>c.action==='abort').length,0);dom.window.__source();await waitFor(()=>assert.equal(calls().filter(c=>c.action==='abort').length,1,JSON.stringify(calls())),{container:dom.window.document.body});dom.window.__pending[0]();await tick();assert.equal(calls().filter(c=>c.action==='blob').length,0);assert.equal(calls().filter(c=>c.action==='render').length,1);dom.window.__set({active:true});await waitFor(()=>assert.equal(calls().filter(c=>c.action==='render').length,2),{container:dom.window.document.body});dom.window.__unmount();await tick();assert.equal(calls().filter(c=>c.action==='abort').length,2);dom.window.__pending[1]();await tick();assert.equal(calls().filter(c=>c.action==='blob').length,0);
 results.push('In-flight work continues across tools, aborts on source change/unmount, and a late old-source response cannot create or display an image');

 ui=await open('failure');dom.window.__set({active:true});await waitFor(()=>ui.getByRole('button',{name:'Retry preview'}),{container:dom.window.document.body});assert.equal(calls().filter(c=>c.action==='open').length,1);dom.window.__set({active:false});await tick();dom.window.__set({active:true});await tick();assert.equal(calls().filter(c=>c.action==='open').length,1);fireEvent.click(ui.getByRole('button',{name:'Retry preview'}));await waitFor(()=>assert.equal(calls().filter(c=>c.action==='open').length,2),{container:dom.window.document.body});assert.equal(calls().filter(c=>c.action==='render').length,0);assert.equal(dom.window.document.querySelector('svg').getAttribute('data-calibration-original'),'false');
 results.push('Source-preview failure is explicit and retryable; stage changes do not repeat a failed fetch automatically');

 ui=await open('embedded');dom.window.__set({active:true});await waitFor(()=>assert.equal(dom.window.document.querySelector('image')?.getAttribute('href'),'data:image/png;base64,fixture'),{container:dom.window.document.body});assert.equal(calls().filter(c=>c.action==='open'||c.action==='render').length,0);
 const rectangles=[...dom.window.document.querySelectorAll('[data-roof-label] rect')];assert.ok(rectangles.length>0);assert.ok(rectangles.every(rect=>rect.getAttribute('fill-opacity')==='0.4'));
 dom.window.__wrongSource();await tick();assert.equal(dom.window.document.querySelector('svg'),null);assert.ok(ui.getByText(/different source or page/));assert.equal(calls().filter(c=>c.action==='open'||c.action==='render').length,0);
 results.push('Embedded source renders without fetch/render duplication; compact ordinary label backgrounds are 60% transparent (40% opacity); wrong-source state removes all overlays');
 assert.deepEqual(errors,[]);process.stdout.write(JSON.stringify({verification:'Production CalibrationEvidence component in JSDOM with synthetic source-bound evidence and a stubbed native preview renderer. Not a real browser PDF-rendering or deployed-app test.',passed:results.length,results,uncaughtDOMErrors:errors.length},null,2)+'\n');
}
main().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>{if(dom)dom.window.close();});
