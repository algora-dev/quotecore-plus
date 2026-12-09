/** Optional local DOM qualification. Reuses installed esbuild plus a caller's
 * existing JSDOM/testing-library tools. No server, model or database requests.
 * QC_UI_TEST_DEPS=/path/to/existing/node_modules node tests/convergence/r68-guided-review-dom.cjs
 */
const assert=require('node:assert/strict'),path=require('node:path');
const root=path.resolve(__dirname,'../..'),deps=process.env.QC_UI_TEST_DEPS;
const dependency=name=>require(deps?path.join(deps,name):require.resolve(name,{paths:[root]}));
const {JSDOM,VirtualConsole}=dependency('jsdom'),{within,fireEvent,waitFor}=dependency('@testing-library/dom');
const esbuild=require(require.resolve('esbuild',{paths:[root]}));
const entry=`
import React from 'react';
import {createRoot} from 'react-dom/client';
import {GuidedReview} from './app/components/intelligence/GuidedReview';
import {BusinessPreferences} from './app/components/intelligence/BusinessPreferences';
window.__calls=[];
const task=(id,title,kind,status,actions)=>({id,title,kind,status,priority:status==='held'?'blocker':'review',fingerprint:'c'.repeat(64),sourceId:'source-1',sourceHash:'a'.repeat(64),found:'Native finding for '+title,reason:'Review the current drawing and business practice.',how:['Open the retained plan.','Use the permitted native action.'],evidence:[],actions:actions.map(([kind,label])=>({id:kind,kind,label}))});
const base={version:1,jobId:'job-1',revision:4,actorId:'owner-1',sourceFingerprint:'a'.repeat(64),fingerprint:'b'.repeat(64),commercialAuthorized:false,counts:{held:1,needsReview:1,resolved:0},tasks:[task('calibration:current','Confirm the working scale','calibration','held',[['calibrate','Confirm or edit scale'],['inspect_plan','View plan']]),task('business:check-1','Check delivery access','business','needs-review',[['edit_scope','Review job scope'],['acknowledge_check','I checked this'],['not_applicable','Does not apply to this job']])]};
const saved={preferences:{components:[],quote:null,checklist:[]},conflicts:[],records:[],components:[{id:'product-1',name:'Longrun covering',requirement:'covering'}],templates:[],revision:'m1'};
const command=async(action,fields={})=>{window.__calls.push({action,fields});return {businessPreferences:saved};};
const run=async(label,work)=>{try{await work();}catch(e){window.__calls.push({error:e.message});}};
const app=createRoot(document.getElementById('app'));
window.__render=(mode,options={})=>{const packet=options.packet??base;app.render(mode==='memory'?<BusinessPreferences busy={!!options.busy} run={run} command={command}/>:<GuidedReview packet={packet} busy={!!options.busy} onAction={request=>window.__calls.push(request)}/>);};
window.__render(new URLSearchParams(location.search).get('mode'));
window.__packet=base;
`;
const bundle=esbuild.buildSync({stdin:{contents:entry,resolveDir:root,loader:'tsx'},bundle:true,write:false,format:'iife',platform:'browser',jsx:'automatic',tsconfig:path.join(root,'tsconfig.json'),loader:{'.css':'empty'},logLevel:'silent'}).outputFiles[0].text;
const results=[],errors=[];let dom;
async function open(mode){
 if(dom)dom.window.close();const console=new VirtualConsole();console.on('jsdomError',e=>errors.push(e.message));
 dom=new JSDOM('<!doctype html><html><body><div id="app"></div></body></html>',{url:'http://localhost/?mode='+mode,runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:console});
 dom.window.TextEncoder=global.TextEncoder;dom.window.TextDecoder=global.TextDecoder;
 global.window=dom.window;global.document=dom.window.document;global.MutationObserver=dom.window.MutationObserver;
 dom.window.eval(bundle);const ui=within(dom.window.document.body);
 await waitFor(()=>ui.getByRole('heading',{name:mode==='memory'?'How your business estimates':'Review this job',exact:true}),{container:dom.window.document.body});return ui;
}
const tick=()=>new Promise(r=>setTimeout(r,0));
const calls=()=>dom.window.__calls;
(async()=>{try{
 let ui=await open('review');assert(ui.getByRole('heading',{name:'What we found'}));assert(ui.getByRole('heading',{name:'What to do'}));
 assert.equal(ui.queryByRole('button',{name:'I checked this'}),null);fireEvent.click(ui.getByRole('button',{name:'Confirm or edit scale'}));
 assert.deepEqual(JSON.parse(JSON.stringify(calls()[0])),{packetFingerprint:'b'.repeat(64),taskId:'calibration:current',actionId:'calibrate'});results.push('Native calibration remedy carries exact current packet, task and action IDs; no dismiss override.');
 fireEvent.click(ui.getByRole('button',{name:'Next decision'}));await tick();assert(ui.getByRole('heading',{name:'Check delivery access',exact:true}));
 fireEvent.click(ui.getByRole('button',{name:'Does not apply to this job'}));await tick();assert.equal(ui.getByRole('button',{name:'Record not applicable'}).disabled,true);
 fireEvent.change(ui.getByLabelText('Why does this instruction not apply to this job?'),{target:{value:'Customer arranges delivery.'}});await tick();fireEvent.click(ui.getByRole('button',{name:'Record not applicable'}));
 assert.deepEqual(JSON.parse(JSON.stringify(calls()[1])),{packetFingerprint:'b'.repeat(64),taskId:'business:check-1',actionId:'not_applicable',note:'Customer arranges delivery.'});results.push('Business not-applicable records an explicit job reason and does not change quote scope.');
 dom.window.__render('review',{packet:{...dom.window.__packet,fingerprint:'d'.repeat(64),revision:5}});await tick();assert.equal(ui.queryByRole('textbox'),null);
 fireEvent.click(ui.getByRole('button',{name:'I checked this'}));assert.equal(calls()[2].packetFingerprint,'d'.repeat(64));results.push('Changed packet clears the pending exception form and actions use the new fingerprint.');
 dom.window.__render('review',{busy:true});await tick();assert(ui.getAllByRole('button').every(b=>b.disabled));results.push('Shared busy state prevents duplicate review actions.');
 ui=await open('memory');await waitFor(()=>ui.getByLabelText('Short name'),{container:dom.window.document.body});
 assert.equal(calls().filter(c=>c.action==='business-preferences').length,1);
 fireEvent.change(ui.getByLabelText('What should Intelligence remember?'),{target:{value:'usual-item'}});fireEvent.change(ui.getByLabelText('Short name'),{target:{value:'Check lifting access'}});fireEvent.change(ui.getByLabelText('What to check and how to handle it'),{target:{value:'Inspect access and include the native lifting service when needed.'}});await tick();
 assert.equal(ui.getByRole('button',{name:'Save business practice'}).disabled,true);fireEvent.change(ui.getByLabelText('Related roof item (required)'),{target:{value:'lifting'}});await tick();assert.equal(ui.getByRole('button',{name:'Save business practice'}).disabled,true);
 fireEvent.click(ui.getByLabelText(/Remember this approved practice/));await tick();fireEvent.click(ui.getByRole('button',{name:'Save business practice'}));await tick();
 const save=calls().find(c=>c.action==='business-preference-save');assert(save);assert.deepEqual(JSON.parse(JSON.stringify(save.fields)),{scope:'company',approved:true,preference:{kind:'checklist',category:'usual-item',title:'Check lifting access',guidance:'Inspect access and include the native lifting service when needed.',requirement:'lifting',profileFamily:null}});results.push('Usual-item memory needs a native item identity and explicit future-job approval before sending a structured save.');
 assert.deepEqual(errors,[]);assert.equal(calls().filter(c=>c.error).length,0);
 process.stdout.write(JSON.stringify({passed:results.length,results,uncaughtDOMErrors:errors.length,qualification:'Production React components with synthetic data and mocked command callbacks. No authenticated app, real-browser layout, worker, database or model qualification.'},null,2)+'\n');
}finally{if(dom)dom.window.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
