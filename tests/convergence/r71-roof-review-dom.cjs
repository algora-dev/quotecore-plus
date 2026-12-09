/** R7.1 local inspection interaction qualification of UnifiedRoofReview and
 * RoofMeshViewer. Uses synthetic drawings and the native orthographic fallback.
 * QC_UI_TEST_DEPS=/path/to/existing/node_modules node tests/convergence/r71-roof-review-dom.cjs
 * No real browser/GPU, authenticated app, PDF rendering or external requests.
 */
const assert=require('node:assert/strict'),path=require('node:path');
const root=path.resolve(__dirname,'../..'),deps=process.env.QC_UI_TEST_DEPS;
const dependency=name=>require(deps?path.join(deps,name):require.resolve(name,{paths:[root]}));
const {JSDOM,VirtualConsole}=dependency('jsdom'),{within,fireEvent,waitFor}=dependency('@testing-library/dom');
const esbuild=require(require.resolve('esbuild',{paths:[root]}));
const entry=String.raw`import React from 'react';
import {createRoot} from 'react-dom/client';
import {UnifiedRoofReview} from './app/components/intelligence/UnifiedRoofReview';
import {initialState,type State} from './app/lib/intelligence/owner-pilot/core';
import type {PdfPaths} from './app/lib/intelligence/structured-geometry/pdf-evidence';
import {ownerCalibration,provisionalCalibration} from './app/lib/intelligence/owner-pilot/agent-calibration';
import {buildRoofReview} from './app/lib/intelligence/structured-geometry/roof-review-view';
import './app/components/intelligence/owner-intelligence.css';
const mode=new URLSearchParams(location.search).get('mode')??'default',hash='a'.repeat(64),rectangle=(x:number,y:number,w:number,h:number):[number,number][]=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h]];
const p:PdfPaths={schemaVersion:1,sourceHash:hash,page:1,width:500,height:300,paths:[],candidateCount:0,omitted:{},engine:'Synthetic source graph',truncated:false,roofProposal:{reviewRequired:true,outline:rectangle(0,0,100,100),outlineRefs:['outline-a','outline-b'],lines:[{a:[50,0],b:[50,100],refs:['synthetic-ridge'],connected:true,preferred:true}],faces:[rectangle(0,0,50,100),rectangle(50,0,50,100)],fallEvidence:[{face:0,pitch:25,downhill:180,shaftRef:'left-shaft',headRef:'left-head',labelPoint:[25,50]},{face:1,pitch:25,downhill:mode==='held'?.1:0,shaftRef:'right-shaft',headRef:'right-head',labelPoint:[75,50]}]}};
if(mode==='groups'){p.roofProposal!.outline=rectangle(0,0,300,180);p.roofProposal!.faces.push(rectangle(200,0,50,100),rectangle(250,0,50,100),rectangle(20,130,40,30));p.roofProposal!.lines.push({a:[250,0],b:[250,100],refs:['second-ridge'],connected:true,preferred:true});p.roofProposal!.fallEvidence!.push({face:2,pitch:25,downhill:180,shaftRef:'a',headRef:'b',labelPoint:[220,50]},{face:3,pitch:25,downhill:0,shaftRef:'c',headRef:'d',labelPoint:[270,50]});}
let state:State={...initialState('Synthetic UI review','Roof covering'),source:{name:'synthetic.pdf',hash,bytes:1},pdfNativePage:1,pdfEvidence:{document:p,agentCalibration:mode==='provisional'?provisionalCalibration(p,'Test scale required'):ownerCalibration(p,{sourceHash:hash,page:1,method:'owner-scale',denominator:100,confirmed:true})}};
if(mode==='image'){state={...initialState('Synthetic image','Roof covering'),source:{name:'roof.png',kind:'image',hash,bytes:1},plan:{page:1,hash,bytes:1,width:500,height:300},attempts:[{id:'scan',state:'completed',started:'2026-12-04T00:00:00Z',scan:{requestId:'scan',sourceHash:hash,imageHash:hash,model:'test',at:'2026-12-04T00:00:00Z',ruleVersions:[],usage:null,geometry:{faces:[{name:'Roof',points:rectangle(20,20,100,100).map(([x,y])=>({x,y})),pitch:25}],edges:[],notes:[],dimension:null}}}]};}
const calls:any[]=[];(window as any).__calls=calls;let identity='source-1',overrides:any={};const root=createRoot(document.getElementById('app')!);
function render(){(window as any).__view=buildRoofReview(state);root.render(<main data-qc-ui="v2"><div className="qc-owner"><UnifiedRoofReview {...overrides} state={state} sourceIdentity={identity} onSelect={selection=>calls.push({action:'select',selection})} onEdit={()=>calls.push({action:'edit'})} openSource={async()=>{calls.push({action:'preview'});throw Error('Original preview is deliberately unavailable in this DOM fixture');}}/></div></main>);}
(window as any).__props=(next:any)=>{overrides={...overrides,...next};render();};(window as any).__nativeSnapshot=()=>JSON.stringify(buildRoofReview(state));(window as any).__scale=(denominator:number)=>{state={...state,pdfEvidence:{...state.pdfEvidence!,agentCalibration:ownerCalibration(p,{sourceHash:hash,page:1,method:'owner-scale',denominator,confirmed:true},state.pdfEvidence!.agentCalibration)}};render();};
(window as any).__source=()=>{identity='source-2';state={...state};render();};render();
`;
const bundle=esbuild.buildSync({stdin:{contents:entry,resolveDir:root,loader:'tsx'},bundle:true,write:false,format:'iife',platform:'browser',jsx:'automatic',tsconfig:path.join(root,'tsconfig.json'),loader:{'.css':'empty'},logLevel:'silent'}).outputFiles[0].text;
const results=[],errors=[];let dom;
async function open(mode){if(dom)dom.window.close();const console=new VirtualConsole();console.on('jsdomError',e=>errors.push(e.message));dom=new JSDOM('<!doctype html><html><body><div id="app"></div></body></html>',{url:'http://localhost/?mode='+mode,runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:console});dom.window.TextEncoder=global.TextEncoder;dom.window.TextDecoder=global.TextDecoder;dom.window.HTMLCanvasElement.prototype.getContext=()=>null;global.window=dom.window;global.document=dom.window.document;global.MutationObserver=dom.window.MutationObserver;dom.window.eval(bundle);const ui=within(dom.window.document.body);await waitFor(()=>ui.getByRole('heading',{name:'Roof review',exact:true}),{container:dom.window.document.body});await tick();return ui;}
const tick=()=>new Promise(r=>setTimeout(r,20)),calls=()=>dom.window.__calls,latest=()=>calls().filter(c=>c.action==='select').at(-1)?.selection;
const viewBox=element=>element.getAttribute('viewBox').split(' ').map(Number);
const pointer=(element,type,x,y,id=1,touch=false)=>{const e=new dom.window.MouseEvent(type,{bubbles:true,cancelable:true,clientX:x,clientY:y,button:0});Object.defineProperties(e,{pointerId:{value:id},pointerType:{value:touch?'touch':'mouse'}});fireEvent(element,e);};
(async()=>{try{
 let ui=await open('default'),plan=ui.getByRole('group',{name:'Source plan with selectable roof faces and edges'}),model=ui.getByRole('group',{name:'Native orthographic roof overview'}),native=dom.window.__nativeSnapshot();
 assert.equal(ui.getByLabelText('Show edge measurements').checked,true);
 assert.ok([...plan.querySelectorAll('[data-roof-label^="edge:"] text')].every(t=>/^\d[\d,.]* m(?: plan)?$/.test(t.textContent)));
 assert.ok(plan.querySelectorAll('[data-roof-label^="edge:"]').length>0);
 const face=ui.getByRole('button',{name:'Select F1 on plan',exact:true}),mesh=ui.getByRole('button',{name:'Select F1 in 3D',exact:true});
 assert.equal(face.getAttribute('data-face-color'),mesh.getAttribute('data-face-color'));
 assert.notEqual(face.getAttribute('data-face-color'),ui.getByRole('button',{name:'Select F2 on plan',exact:true}).getAttribute('data-face-color'));
 results.push('Original physical metre labels are enabled by default; source E IDs remain in accessible details and matching source-face colours remain stable');

 const initial=viewBox(plan),font=Number(plan.querySelector('text').getAttribute('font-size'));
 fireEvent.click(ui.getByRole('button',{name:'Zoom into roof plan'}));await tick();const zoomed=viewBox(plan);assert.ok(zoomed[2]<initial[2]);
 assert.ok(Math.abs(Number(plan.querySelector('text').getAttribute('font-size'))/zoomed[2]-font/initial[2])<1e-9);
 fireEvent.keyDown(plan,{key:'ArrowRight'});await tick();assert.notEqual(viewBox(plan)[0],zoomed[0]);fireEvent.keyDown(plan,{key:'Home'});await tick();assert.deepEqual(viewBox(plan),initial);
 fireEvent.wheel(plan,{deltaY:-150,clientX:360,clientY:200});await tick();assert.ok(viewBox(plan)[2]<initial[2]);fireEvent.click(ui.getByRole('button',{name:'Fit drawing'}));await tick();
 results.push('Source plan supports button, wheel and keyboard pan/zoom, and label screen size remains constant');

 pointer(plan,'pointerdown',100,100);pointer(plan,'pointermove',145,125);pointer(plan,'pointerup',145,125);await tick();assert.notEqual(viewBox(plan)[0],initial[0]);
 const beforePick=latest();fireEvent.click(face,{detail:1});await tick();assert.equal(latest(),beforePick);
 pointer(face,'pointerdown',140,120);pointer(face,'pointerup',140,120);fireEvent.click(face,{detail:1});await tick();assert.equal(latest().id,'proposal-1');
 const prePinch=viewBox(plan);pointer(plan,'pointerdown',100,100,11,true);pointer(plan,'pointerdown',200,100,12,true);pointer(plan,'pointermove',250,100,12,true);pointer(plan,'pointerup',100,100,11,true);pointer(plan,'pointerup',250,100,12,true);await tick();assert.ok(viewBox(plan)[2]<prePinch[2]);
 results.push('Plan continuous drag and two-finger pinch work; dragging does not accidentally select a roof feature');

 fireEvent.change(ui.getByLabelText('Filter roof components'),{target:{value:'Ridges'}});await tick();
 const planEdges=()=>plan.querySelectorAll('line[role="button"]');assert.equal(planEdges().length,1);assert.equal(model.querySelectorAll('line[role="button"]').length,1);assert.equal(plan.querySelectorAll('path[role="button"]').length,2);
 fireEvent.click(planEdges()[0]);await tick();assert.equal(ui.getByLabelText('Filter roof components').value,'Ridges');
 fireEvent.change(ui.getByLabelText('Filter roof components'),{target:{value:'all'}});await tick();assert.ok(planEdges().length>1);
 assert.equal(dom.window.__nativeSnapshot(),native);
 results.push('Component filter is linked across plan and 3D, retains its selected category and never edits native geometry or measured quantities');

 const beforeAngle=model.getAttribute('data-azimuth');pointer(model,'pointerdown',100,100);pointer(model,'pointermove',160,130);pointer(model,'pointerup',160,130);await tick();assert.notEqual(model.getAttribute('data-azimuth'),beforeAngle);
 const oldBox=viewBox(model);fireEvent.keyDown(model,{key:'ArrowRight',shiftKey:true});await tick();assert.notEqual(viewBox(model)[0],oldBox[0]);fireEvent.keyDown(model,{key:'+'});await tick();assert.ok(viewBox(model)[2]<oldBox[2]);
 fireEvent.click(ui.getByRole('button',{name:'Pan',exact:true}));await tick();const panBox=viewBox(model),angle=model.getAttribute('data-azimuth');pointer(model,'pointerdown',80,80);pointer(model,'pointermove',120,100);pointer(model,'pointerup',120,100);await tick();assert.notEqual(viewBox(model)[0],panBox[0]);assert.equal(model.getAttribute('data-azimuth'),angle);
 for(const [preset,azimuth,elevation] of [['top',0,90],['front',0,0],['rear',180,0],['left',90,0],['right',-90,0]]){fireEvent.change(ui.getByLabelText('3D camera view'),{target:{value:preset}});await tick();assert.equal(Number(model.getAttribute('data-azimuth')),azimuth);assert.equal(Number(model.getAttribute('data-elevation')),elevation);}
 fireEvent.click(ui.getByRole('button',{name:'Reset view'}));await tick();assert.equal(Number(model.getAttribute('data-azimuth')),-45);assert.equal(Number(model.getAttribute('data-elevation')),30);
 results.push('Native SVG fallback has continuous rotation, explicit pan mode, zoom, keyboard controls and all five orthographic presets');

 fireEvent.click(ui.getByRole('button',{name:'Expand 3D model'}));await tick();assert.ok(ui.getByRole('dialog',{name:'Interactive 3D roof review'}));assert.equal(dom.window.document.body.style.overflow,'hidden');fireEvent.keyDown(dom.window.document,{key:'Escape'});await tick();assert.equal(ui.queryByRole('dialog'),null);assert.equal(dom.window.document.body.style.overflow,'');
 results.push('Expanded inspection opens a labelled modal and restores scrolling on Escape');

 dom.window.__props({reviewMode:'plan',focusSelection:{kind:'face',id:'proposal-2',sourceHash:'a'.repeat(64),page:1},focusRequest:1});await tick();assert.equal(ui.getByRole('button',{name:'Select F2 on plan',exact:true}).getAttribute('aria-pressed'),'true');assert.equal(ui.queryByRole('group',{name:'Native orthographic roof overview'}),null);
 dom.window.__props({reviewMode:'3d'});await tick();model=ui.getByRole('group',{name:'Native orthographic roof overview'});assert.equal(ui.getByRole('button',{name:'Select F2 in 3D',exact:true}).getAttribute('aria-pressed'),'true');
 fireEvent.change(ui.getByLabelText('3D camera view'),{target:{value:'left'}});await waitFor(()=>assert.equal(Number(model.getAttribute('data-azimuth')),90),{container:dom.window.document.body});dom.window.__props({focusSelection:{kind:'face',id:'proposal-1',sourceHash:'a'.repeat(64),page:1},focusRequest:2});await tick();assert.equal(Number(model.getAttribute('data-azimuth')),90);
 assert.equal(ui.getByRole('button',{name:'Select F1 in 3D',exact:true}).getAttribute('aria-pressed'),'true');
 dom.window.__props({focusSelection:{kind:'face',id:'proposal-2',sourceHash:'b'.repeat(64),page:1},focusRequest:3});await tick();assert.equal(ui.getByRole('button',{name:'Select F1 in 3D',exact:true}).getAttribute('aria-pressed'),'true');
 dom.window.__props({focusSelection:{kind:'face',id:'proposal-2',sourceHash:'a'.repeat(64),page:2},focusRequest:4});await tick();assert.equal(ui.getByRole('button',{name:'Select F1 in 3D',exact:true}).getAttribute('aria-pressed'),'true');
 assert.equal(dom.window.__nativeSnapshot(),native);
 assert.equal(calls().filter(c=>c.action==='preview').length,1,'Source preview is retained across plan/3D stage changes');
 results.push('Stage review mode preserves source-bound focus, rejects stale file/page selection, and changing selection does not reset the camera');

 ui=await open('held');plan=ui.getByRole('group',{name:'Source plan with selectable roof faces and edges'});const held=dom.window.__view.edges.find(e=>e.faces.length===2);assert.equal(held.physical,null);
 fireEvent.click(ui.getByRole('button',{name:new RegExp('^Select '+held.label+' on plan:')}));await tick();assert.ok([...plan.querySelectorAll('[data-roof-label^="edge:"] text')].some(t=>t.textContent.endsWith(' m plan')));assert.ok(ui.getAllByText(/projected; physical held/).some(e=>e.tagName==='P'));
 results.push('Held physical edge is explicitly projected in the plan label and selected detail, including its unreconciled native model sides');

 assert.deepEqual(errors,[]);process.stdout.write(JSON.stringify({verification:'Production review components, source-bound native geometry, continuous SVG fallback and DOM interactions in JSDOM. WebGL intentionally unavailable; no real GPU, hosted app, external requests or paid AI.',passed:results.length,results,uncaughtDOMErrors:errors.length},null,2)+'\n');
}finally{if(dom)dom.window.close();}})().catch(error=>{console.error(error);process.exitCode=1;});
