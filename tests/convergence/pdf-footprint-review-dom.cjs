/** node tests/convergence/pdf-footprint-review-dom.cjs
 * Optional local verification accepts a worker JSON result and an original
 * page PNG as arguments. Neither source is committed to the test suite. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createHash, webcrypto} = require('node:crypto');
const esbuild = require('esbuild');
const sharp = require('sharp');
const {JSDOM, VirtualConsole} = require('jsdom');
const root = path.resolve(__dirname,'../..');
const entry = String.raw`
import React from 'react';
import {createRoot} from 'react-dom/client';
import {JobWorkbench} from './app/components/intelligence/JobWorkbench';
import {initialState,measure} from './app/lib/intelligence/owner-pilot/core';
import {parsePdfPaths} from './app/lib/intelligence/structured-geometry/pdf-evidence';
import {bindImageScaleObservations,buildImageScaleEvidence} from './app/lib/intelligence/owner-pilot/image-scale-evidence';
const ui = createRoot(document.getElementById('app'));
const p = window.worker ? parsePdfPaths(window.worker,window.worker.sourceHash,window.worker.page) : {
 sourceHash:'d'.repeat(64), page:3, width:1200, height:900, paths:[], candidateCount:0, omitted:{}, truncated:false,
 footprintProposal:{schemaVersion:1,reviewRequired:true,commercialAuthorized:false,sourceRotation:270,
  scaleBar:{a:[700,50],b:[983.5,50],metres:5,denominator:50,refs:['bar']},
  scaleRestriction:'Do not scale from this drawing (other than for Building Control purposes).',
  pitchEvidence:[{page:2,degrees:22,label:'Roof section'},{page:3,degrees:39,label:'Roof plan'}],
  full:{ring:[[120,120],[687,120],[687,573.6],[120,573.6]],refs:[]},
  addition:{ring:[[120,120],[687,120],[687,290.1],[120,290.1]],refs:[]}},
};
const source = {hash:p.sourceHash,name:'roof.pdf',bytes:1};
const plan = {...window.raster,page:p.page,renderFrame:{sourceHash:p.sourceHash,page:p.page,width:p.width,height:p.height,rotation:270}};
const project = ([x,y]) => ({x:x*plan.width/p.width,y:(p.height-y)*plan.height/p.height});
const bar = p.footprintProposal.scaleBar;
const span = {a:project(bar.a),b:project(bar.b),kind:'scale-bar',label:'5 m',metres:5,denominator:50};
const geometry={faces:[{name:'New roof',pitch:null,points:p.footprintProposal.addition.ring.map(project)}],edges:[],dimension:null,notes:[]};
const scan = {geometry,sourceHash:source.hash,imageHash:plan.hash,requestId:'retained-scan',model:'synthetic',ruleVersions:[]};
const observations = bindImageScaleObservations(source,plan,{views:[{kind:'roof',id:'proposed',label:'Proposed roof',
 bounds:{x:0,y:0,width:plan.width,height:plan.height},notToScale:false,denominator:50,spans:[span]}]});
scan.scaleEvidence=buildImageScaleEvidence(source,plan,scan,observations);
if (!scan.scaleEvidence?.calibration) throw Error('Expected supported, source-bound image bar');
window.span=span;
window.calls=[];
window.render=(mode)=>{
 const native=mode==='native';
 const state = {...initialState('Roof review','Roof covering'),source,
  estimatingAgent:{version:1,revision:1,sourceHash:source.hash,extraction:native?'native':'image',page:p.page,stage:'review',mode:'native',group:null,receipts:[]}};
 let candidate=null;
 if (!native) {
  state.plan=mode==='rotated-wrong'?{...plan,renderFrame:{...plan.renderFrame,rotation:0}}:plan;
  state.attempts=[{id:'scan',state:'completed',sourcePage:p.page,scan}];
  state.calibration=scan.scaleEvidence.calibration;
  state.scanCalibration={sourceHash:source.hash,imageHash:plan.hash,page:plan.page,version:2,
    status:mode==='manual'?'owner-confirmed':'provisional',reason:'Synthetic scale'};
  if(mode==='manual')state.calibration={points:[{x:75,y:75},{x:275,y:75}],metres:4};
  const area=measure(geometry,state.calibration).plan;
  candidate={source:'scan',sourceHash:source.hash,locator:'Scanned faces',faces:[{id:'scan-face-1',projected:area,gross:null,pitch:null}],
   edges:[],findings:[],quantities:[{basis:'projected-area',unit:'m2',value:area,features:['scan-face-1']}]};
 }
 if (mode!=='before') {
   state.pdfNativePage=p.page;
   state.pdfEvidence={document:mode==='other-page'?{...p,page:p.page+1}:native?{...p,topology:{...p.topology,held:true,cells:[]}}:p};
 }
 ui.render(<JobWorkbench state={state} review={null} revision={1} live={native} candidate={candidate} busy={false}
  openPlan={async()=>'memory:page'} openSource={async()=>{throw Error('PDF unavailable in harness')}}
  openTakeoff={name=>window.calls.push({action:'takeoff',name})}
  command={async(action,fields)=>{window.calls.push({action,fields});if (action==='agent-pdf-footprint') window.render('after');}}/>);
};
window.unmount=()=>ui.unmount();
window.render('before');
`;
async function main(){
 const worker=process.argv[2]?JSON.parse(fs.readFileSync(process.argv[2],'utf8')):null;
 const png=worker?fs.readFileSync(process.argv[3]):await sharp({create:{width:1200,height:900,channels:3,background:'white'}}).png().toBuffer();
 const {width,height}=await sharp(png).metadata();
 const bundle=esbuild.buildSync({stdin:{contents:entry,resolveDir:root,loader:'tsx'},bundle:true,write:false,
  format:'iife',platform:'browser',jsx:'automatic',tsconfig:path.join(root,'tsconfig.json'),loader:{'.css':'empty'},logLevel:'silent'}).outputFiles[0].text;
 const virtual=new VirtualConsole(),errors=[];
 virtual.on('jsdomError',e=>errors.push(e.message));
 const {window}=new JSDOM('<div id="app"></div>',{url:'http://localhost/',runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:virtual});
 const {document}=window,q=selector=>document.querySelector(selector);
 const button=name=>[...document.querySelectorAll('button')].find(el=>name.test(el.textContent.trim()));
 const wait=async fn=>{for(let i=0;i<150;i++){
  if(errors.length)assert.fail(errors.join('\n'));
  if(fn())return;
  await new Promise(r=>setTimeout(r,20));
 }assert.fail('Missing '+fn+'\n'+document.body.textContent.slice(-1600));};
 const input=(label,value)=>{
  const field=[...document.querySelectorAll('label')].find(el=>el.textContent.includes(label)).querySelector('input');
  Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set.call(field,String(value));
  field.dispatchEvent(new window.Event('input',{bubbles:true}));
 };
 const footprint='[aria-label="Conditional PDF roof footprint"]';
 const inspect='[aria-label="Image scale evidence"]';
 const values=()=>Array.from(document.querySelectorAll('[data-footprint-area] strong'),el=>el.textContent);
 try{
  Object.assign(window,{TextEncoder,TextDecoder,Blob,worker,raster:{width,height,hash:createHash('sha256').update(png).digest('hex'),bytes:png.length}});
  Object.defineProperty(window.crypto,'subtle',{value:webcrypto.subtle});
  window.fetch=async url=>{assert.equal(url,'memory:page');return new Response(png);};
  window.createImageBitmap=async()=>({width,height,close(){}});
  window.URL.createObjectURL=()=> 'blob:page';
  window.URL.revokeObjectURL=()=>{};
  window.eval(bundle);
  await wait(()=>button(/^Check full roof footprint$/));
  assert.equal(q(footprint),null);
  assert.match(q('[aria-label="Check the saved PDF footprint"]').textContent,/no AI request/);
  button(/^Check full roof footprint$/).click();
  await wait(()=>q(inspect+' [data-footprint-outline="full"]'));
  assert.deepEqual(JSON.parse(JSON.stringify(window.calls)),[{action:'agent-pdf-footprint',fields:{sourceHash:worker?.sourceHash??'d'.repeat(64),page:3}}]);
  assert.deepEqual(values(),worker?['82.25 m²','52.21 m²','30.04 m²']:['80 m²','50 m²','30 m²']);
  assert.match(q(footprint).textContent,/Conditional.*5 m bar at 1:50.*Building Control.*22° and 39°/);
  assert.match(q('[data-scale-area]').textContent,/Partial scan area/);
  assert.doesNotMatch(document.body.textContent,/Use highlighted roof scale|Review and use detected scale|Roof scale confirmed|Ready for Job Space|Measurements ready|Match covering/);
  assert.equal(q('[data-scale-endpoint="pdf-bar:0"]').getAttribute('cx')*1,window.span.a.x);
  assert.ok(Math.abs(Number(q('[data-scale-endpoint="pdf-bar:1"]').getAttribute('cy'))-window.span.b.y)<1e-6);
  assert.ok(q('[data-scale-roof]'));
  const svg=q(inspect+' svg[aria-label="Original page with roof and scale evidence"]');
  if (worker && process.argv[4]) {
   const shapes=[...svg.querySelectorAll('[data-footprint-outline],[data-scale-kind="pdf"]')].map(el=>el.outerHTML).join('');
   const vector=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+'">'+shapes+'</svg>');
   await sharp(png).composite([{input:vector}]).png().toFile(process.argv[4]);
  }
  // Wait for the same initial fit as the retained-image calibration test.
  await new Promise(resolve=>window.requestAnimationFrame(()=>window.requestAnimationFrame(resolve)));
  const start=svg.getAttribute('viewBox');
  button(/^PDF bar/).click();
  await wait(()=>svg.getAttribute('viewBox')!==start);
  assert.equal(window.calls.length,1);
  button(/^Edit in Digital Takeoff/).click();
  await wait(()=>window.calls[1]?.action==='takeoff');
  assert.ok(window.calls[1].name);
  button(/^Enter an independent dimension/).click();
  await wait(()=>button(/^Apply image scale/));
  input('Real length',5);input('Point 1 X',window.span.b.x);input('Point 1 Y',window.span.b.y);
  input('Point 2 X',window.span.a.x);input('Point 2 Y',window.span.a.y);
  await wait(()=>document.body.textContent.includes('endpoints are on the printed bar'));
  assert.equal(button(/^Apply image scale/).disabled,true);
  input('Point 1 X',150);input('Point 1 Y',600);input('Point 2 X',450);input('Point 2 Y',600);
  input('Independent dimension source','On-site eave measurement');
  const attestation=()=>[...document.querySelectorAll('label')].find(el=>el.textContent.includes('independently of the printed scale bar')).querySelector('input');
  await wait(()=>!attestation().disabled);
  assert.equal(button(/^Apply image scale/).disabled,true);
  attestation().click();
  await wait(()=>!button(/^Apply image scale/).disabled);
  button(/^Apply image scale/).click();
  await wait(()=>window.calls[2]?.action==='agent-image-calibrate'&&q(inspect));
  assert.equal(window.calls[2].fields.calibration.metres,5);
  assert.equal(window.calls[2].fields.calibration.independentEvidence,'On-site eave measurement');
  assert.equal(window.calls[2].fields.calibration.scanId,'retained-scan');
  window.render('manual');
  await wait(()=>q('[data-scale-kind="manual"]'));
  assert.match(document.body.textContent,/Your saved 4 m span/);
  assert.equal(button(/^Use highlighted/),undefined);
  window.render('rotated-wrong');
  await wait(()=>!q(inspect+' [data-footprint-outline]')&&q(footprint+' [data-footprint-outline]'));
  assert.equal(q(inspect+' [data-scale-kind="pdf"]'),null);
  window.render('other-page');
  await wait(()=>!q(footprint));
  assert.equal(q('[data-footprint-outline]'),null);
  window.render('native');
  await wait(()=>q(footprint+' [data-footprint-outline]')&&!q(inspect));
  assert.equal(q('[data-scale-roof]'),null);
  assert.equal(button(/^Set or confirm scale/),undefined);
  assert.equal(q('[aria-label="Measured roof summary"]'),null);
  assert.ok(button(/^Edit in Digital Takeoff/));
  assert.equal(window.calls.length,3);
  const scanButton=[...q(footprint).querySelectorAll('button')].find(el=>el.textContent.includes('Scan roof faces'));
  assert.match(scanButton.textContent,/Scan roof faces \(1 AI request\)/);
  assert.equal(scanButton.disabled,false);
  assert.match(q(footprint).textContent,/Scan or trace the individual faces first/);
  scanButton.click();
  await wait(()=>window.calls[3]?.action==='agent-saved-roof-fallback');
  assert.equal(window.calls[3].fields.consent,true);
  window.render('manual');
  await wait(()=>q(inspect+' [data-scale-kind="manual"]'));
  assert.equal(button(/^Scan roof faces/),undefined);
  assert.deepEqual(errors,[]);
  console.log('PASS: native-only recovery, conditional footprint, scale and pitch restrictions, independent dimension, manual takeoff, frame isolation and standalone native result.',values());
  window.unmount();
 }finally{window.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
