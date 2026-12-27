/** Run with node tests/convergence/image-scale-evidence-dom.cjs.
 * Real workbench, evidence parser and image identity checks in JSDOM. Only
 * browser image decoding, storage and the two command ports are substituted.
 */
const assert = require('node:assert/strict');
const {createHash, webcrypto} = require('node:crypto');
const path = require('node:path');
const {readFileSync} = require('node:fs');
const esbuild = require('esbuild');
const sharp = require('sharp');
const {JSDOM, VirtualConsole} = require('jsdom');
const root = path.resolve(__dirname, '../..');
const entry = String.raw`
import React from 'react';
import {createRoot} from 'react-dom/client';
import {DrainageRulePanel} from './app/components/intelligence/DrainageRuleEditor';
import {JobWorkbench} from './app/components/intelligence/JobWorkbench';
import {defaultDrainageRule} from './app/lib/intelligence/owner-pilot/drainage-rule';
import {initialState,measure} from './app/lib/intelligence/owner-pilot/core';
import {bindImageScaleObservations,buildImageScaleEvidence,validateImageScaleGraphics} from './app/lib/intelligence/owner-pilot/image-scale-evidence';
const source = {name:'synthetic.pdf',hash:'a'.repeat(64),bytes:1};
const plan = {width:1200,height:900,page:3,bytes:window.pngSize,hash:window.pngHash,
  renderFrame:{sourceHash:source.hash,page:3,width:1200*72/50.8,height:900*72/50.8,rotation:0}};
const geometry = {faces:[{name:'Main roof',points:[{x:70,y:70},{x:540,y:70},{x:540,y:280},{x:70,y:280}],pitch:null}],edges:[],dimension:null,notes:[]};
const identity = {sourceHash:source.hash,imageHash:plan.hash,page:3};
const scan = {sourceHash:source.hash,imageHash:plan.hash,requestId:'scan-3',geometry,model:'synthetic',usage:null,ruleVersions:[]};
const roof = {id:'roof',kind:'roof',label:'Upper roof',bounds:{x:0,y:0,width:1200,height:430},denominator:75,notToScale:false,
  spans:[{kind:'scale-bar',a:{x:300,y:340},b:{x:380,y:340},label:'3 metres',metres:3}]};
const floor = {id:'floor',kind:'floor',label:'Lower floor',bounds:{x:0,y:440,width:1200,height:460},denominator:30,notToScale:false,
  spans:[{kind:'scale-bar',a:{x:200,y:840},b:{x:400,y:840},label:'3 metres',metres:3},
         {kind:'dimension',a:{x:420,y:602},b:{x:580,y:602},label:'2400',metres:2.4}]};
const ui=createRoot(document.getElementById('app'));
window.calls=[];
window.render=(mode='provisional')=>{
  const observations=bindImageScaleObservations(source,plan,{views:[{...roof,notToScale:mode==='conflict'},floor]});
  const validation=mode==='verified'?validateImageScaleGraphics(source,plan,observations,new Uint8Array(window.pixels),plan.renderFrame):null;
  const proof=buildImageScaleEvidence(source,plan,scan,observations,validation);
  const saved = mode==='legacy'||mode==='offline'?scan:{...scan,scaleEvidence:proof};
  if (mode==='pitch') {
    saved.geometry = {...geometry,faces:[
      geometry.faces[0],
      {name:'Side roof',points:[{x:540,y:70},{x:720,y:70},{x:720,y:280},{x:540,y:280}],pitch:null},
      {name:'Rear roof',points:[{x:720,y:70},{x:870,y:70},{x:870,y:280},{x:720,y:280}],pitch:null},
      {name:'Unresolved roof',points:[{x:870,y:70},{x:990,y:70},{x:990,y:280},{x:870,y:280}],pitch:null},
    ]};
    saved.drawingPitches = [
      {view:'Front elevation',kind:'elevation',a:{x:71,y:70},b:{x:171,y:177},degrees:47,faceMatches:[{faceNumber:1,reason:'The front gable lines up with the plan ridge.'}]},
      {view:'Side elevation',kind:'elevation',a:{x:550,y:100},b:{x:650,y:154},degrees:28.4,faceMatches:[{faceNumber:2,reason:'The section crosses the side roof.'}]},
      {view:'Elevation on A',kind:'elevation',a:{x:720,y:100},b:{x:820,y:156},degrees:29.3,faceMatches:[{faceNumber:3,inferred:true,reason:'The valleys align with the assumed ridge.'}]},
    ];
  }
  const state={...initialState('Synthetic job','Roof covering'),source,plan,
    attempts:[{id:'scan',state:'completed',sourcePage:mode==='stale'?2:3,scan:saved}],
    estimatingAgent:{version:1,revision:1,sourceHash:source.hash,extraction:'image',page:3,stage:'review',mode:'agent',group:null,receipts:[]}};
  if (mode==='pitch') {
    state.savedRoofReview={...identity,scanId:scan.requestId,pitches:[saved.drawingPitches.pop()],checks:['Check the assumed downpipe locations.']};
    saved.geometry.edges=[{kind:'ridge',points:[{x:70,y:70},{x:540,y:70}]},{kind:'valley',points:[{x:540,y:70},{x:720,y:280}]}];
  }
  if (mode==='restricted') {
    const {width,height,rotation}=plan.renderFrame;
    const toPdf=({x,y})=>[x*width/plan.width,height-y*height/plan.height];
    state.pdfEvidence={document:{schemaVersion:1,sourceHash:source.hash,page:plan.page,width,height,
      paths:[],candidateCount:0,omitted:{},engine:'synthetic',truncated:false,
      footprintProposal:{schemaVersion:1,reviewRequired:true,commercialAuthorized:false,sourceRotation:rotation,
        scaleRestriction:'Do not scale except for building control.',pitchEvidence:[],
        scaleBar:{a:toPdf({x:300,y:340}),b:toPdf({x:380,y:340}),metres:3,denominator:75,refs:['bar']},
        existingLabel:[40,40],proposedLabel:[90,40],
        full:{ring:geometry.faces[0].points.map(toPdf),refs:['outline']},
        addition:{ring:geometry.faces[0].points.map(toPdf),refs:['extension']}}}};
  }
  if (mode==='drainage') {
    state.drainageRule={rule:{...defaultDrainageRule,storeyHeightM:4.85},origin:null};
    saved.geometry={...geometry,edges:[{kind:'gutter',points:geometry.faces[0].points.slice(0,2)},
      {kind:'barge',points:geometry.faces[0].points.slice(1,3)}]};
  }
  if (mode==='recover') {
    state.estimatingAgent={...state.estimatingAgent,stage:'image',extraction:'native'};
    state.attempts=[{id:'old-scan',sourceHash:source.hash,imageHash:plan.hash,sourcePage:plan.page,state:'failed',
      receipt:{requestId:'recover-3',model:'synthetic',usage:null,rawOutput:null}}];
    state.pdfEvidence={document:{sourceHash:source.hash,page:plan.page,width:plan.renderFrame.width,height:plan.renderFrame.height,
      schemaVersion:1,paths:[],candidateCount:0,omitted:{},engine:'synthetic',truncated:false},
      agentCalibration:{sourceHash:source.hash,page:3,denominator:60,status:'owner-confirmed',method:'owner-scale',version:1}};
  } else if (mode==='manual'||mode==='pitch'||mode==='drainage') {
    state.calibration={points:[{x:52,y:52},{x:252,y:52}],metres:6};
    state.scanCalibration={...identity,version:2,status:'owner-confirmed',reason:'Saved manual scale'};
  } else if (mode==='verified'||mode==='provisional') {
    if (proof?.status!==mode) throw Error('Unexpected synthetic scale evidence status');
    state.calibration=proof.calibration;
    state.scanCalibration={...identity,version:1,status:proof.status,reason:proof.reason};
  }
  const area=state.calibration?measure(geometry,state.calibration).plan:null;
  const candidate=area===null?null:{source:'scan',sourceHash:source.hash,locator:'Synthetic page',
    faces:[{id:'scan-face-1',projected:area,gross:null,pitch:null}],edges:[],findings:[],
    quantities:[{basis:'projected-area',unit:'m2',value:area,features:['scan-face-1']}]};
  ui.render(<main data-qc-ui="v2"><div className="qc-owner"><JobWorkbench
    state={state} candidate={candidate} review={null} busy={false} revision={1} live={mode!=='offline'}
    initialReviewStage="calibration" openPlan={async()=>'memory:page-3'}
    command={async(action,fields)=>{window.calls.push({action,fields});}}
  /></div></main>);
};
window.renderSaved=(serialized,stage)=>{
  const {state,revision,candidate}=JSON.parse(serialized);
  ui.render(<JobWorkbench key={state.title}
  state={state} revision={revision} candidate={candidate} busy={false} live={true}
  initialReviewStage={stage} command={async(action,fields)=>{
    window.calls.push({action,fields});
    if(action==='library-picker')return {libraryPicker:{activeCollectionName:'Offline library',items:[{
      id:'corrugate',revision:'current',name:'Corrugate .40g',measurementType:'area',family:'corrugated',requirement:'covering',
      collectionName:'Offline library',inActiveCollection:true,soldBy:'lineal',coverWidthMm:760,materialRate:12,labourRate:8,
    }]}};
  }}/>);
};
window.renderTeach=()=>ui.render(<DrainageRulePanel busy={false} run={(_,work)=>work()} command={async(action,fields)=>{
  window.calls.push({action,fields});
  return {drainagePreferences:{companyEditable:false,records:[]}};
}}/>);
window.unmount=()=>ui.unmount();
window.render();
`;

async function main() {
  const pixels = Buffer.alloc(1200 * 900, 255);
  for (let x = 300; x < 380; x++) {
    const row = (Math.floor((x - 300) / 10) % 2) ? 341 : 336;
    for (let y = row; y < row + 4; y++) pixels[y * 1200 + x] = 0;
  }
  for (const x of [300, 380]) for (let y = 328; y <= 333; y++) pixels[y * 1200 + x] = 0;
  const png = await sharp(pixels, {raw:{width:1200,height:900,channels:1}}).png().toBuffer();
  const bundle = esbuild.buildSync({
    stdin:{contents:entry,resolveDir:root,loader:'tsx'},bundle:true,write:false,format:'iife',platform:'browser',
    jsx:'automatic',tsconfig:path.join(root,'tsconfig.json'),loader:{'.css':'empty'},logLevel:'silent',
  }).outputFiles[0].text;
  const errors = [], virtual = new VirtualConsole();
  virtual.on('jsdomError', error => errors.push(error.message));
  const {window} = new JSDOM('<main id="app"></main>', {url:'http://localhost/', runScripts:'outside-only', pretendToBeVisual:true, virtualConsole:virtual});
  const {document} = window;
  const query = selector => document.querySelector(selector);
  const button = name => [...document.querySelectorAll('button')].find(element => name.test(element.textContent.trim()));
  const wait = async fn => {
    for (let i = 0; i < 150; i++) {
      if (errors.length) assert.fail(errors.join('\n'));
      if (fn()) return;
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    assert.fail('Missing ' + String(fn) + '\n' + document.body.textContent.slice(-1500));
  };
  let changed = false;
  const revoked = [];
  try {
    Object.assign(window, {TextEncoder,TextDecoder,Blob,pixels,pngSize:png.length,pngHash:createHash('sha256').update(png).digest('hex')});
    Object.defineProperty(window.crypto,'subtle',{value:webcrypto.subtle});
    window.fetch = async url => {
      assert.equal(url,'memory:page-3');
      return new Response(changed ? Buffer.from('wrong image') : png);
    };
    window.createImageBitmap = async blob => ({...await sharp(Buffer.from(await blob.arrayBuffer())).metadata(),close(){}});
    window.URL.createObjectURL = () => 'blob:retained-page';
    window.URL.revokeObjectURL = url => revoked.push(url);
    window.eval(bundle);
    await wait(() => query('[data-scale-roof]'));
    // Let the shared viewport finish its initial SVG measurement and fit.
    await new Promise(resolve => window.requestAnimationFrame(() => window.requestAnimationFrame(resolve)));
    const svg = query('svg[aria-label="Original page with roof and scale evidence"]');
    const initial = svg.getAttribute('viewBox');
    assert.equal(svg.querySelector('image').getAttribute('href'),'blob:retained-page');
    assert.equal(query('[data-scale-roof]').getAttribute('points'),'70,70 540,70 540,280 70,280');
    assert.equal(query('[data-scale-endpoint="roof:0:0"]').getAttribute('cx'),'300');
    assert.equal(query('[data-scale-endpoint="roof:0:1"]').getAttribute('cy'),'340');
    assert.equal(query('[data-scale-endpoint="floor:1:1"]').getAttribute('cx'),'580');
    assert.deepEqual(Array.from(svg.querySelectorAll('[data-scale-kind]'),x=>x.dataset.scaleKind),['roof','other','dimension']);
    assert.match(query('[data-scale-view="floor"]').textContent,/2,?400 mm dimension agrees.*1:30/);
    assert.match(query('[data-scale-area]').textContent,/138\.797 m².*Provisional roof plan area before pitch/);
    query('button[aria-label^="Inspect Lower floor"][aria-label$="dimension"]').click();
    await wait(() => svg.getAttribute('viewBox') !== initial);
    assert.match(document.body.textContent,/A \(420, 602\), B \(580, 602\)/);
    assert.ok(button(/^Confirm roof scale/));
    const roofDetail = query('svg[aria-label="Roof scale evidence · 3 m bar"]');
    assert.equal(roofDetail.querySelector('line').getAttribute('x1'),'300');
    assert.equal(roofDetail.querySelector('line').getAttribute('x2'),'380');
    button(/^Fit page$/).click();
    await wait(() => svg.getAttribute('viewBox') === initial);
    button(/^Hide highlights$/).click();
    await wait(() => !query('[data-scale-span]'));
    assert.ok(svg.querySelector('image'));
    assert.ok(button(/^Confirm roof scale/));
    button(/^Show highlights$/).click();
    await wait(() => query('[data-scale-span]'));
    assert.equal(window.calls.length,0);
    const binding = {sourceHash:'a'.repeat(64),imageHash:window.pngHash,page:3,scanId:'scan-3'};
    button(/^Confirm roof scale/).click();
    await wait(() => window.calls.length === 1);
    assert.deepEqual(JSON.parse(JSON.stringify(window.calls[0])),{action:'agent-image-scale-confirm',fields:{...binding,viewId:'roof',confirmed:true}});

    window.render('verified');
    await wait(() => button(/^Confirm roof scale/));
    assert.ok(query('svg[aria-label="Roof scale evidence · 3 m bar"]'));
    assert.equal(button(/^Find scale evidence/),undefined);
    window.render('manual');
    await wait(() => query('[data-scale-kind="manual"]'));
    assert.equal(query('[data-scale-endpoint="manual:1"]').getAttribute('cx'),'252');
    assert.equal(button(/^Confirm roof scale/),undefined);
    assert.equal(button(/^Find scale evidence/),undefined);
    window.render('conflict');
    await wait(() => document.body.textContent.includes('marked as not to scale'));
    assert.equal(button(/^Confirm roof scale/),undefined);
    assert.ok(button(/^Set scale manually/));
    window.render('stale');
    await wait(() => !query('[data-scale-roof]'));
    assert.equal(query('[data-scale-span]'),null);
    assert.equal(button(/^Find scale evidence/),undefined);
    window.render('offline');
    await wait(() => button(/^Find scale evidence/)?.disabled);
    window.render('legacy');
    await wait(() => button(/^Find scale evidence/)?.disabled === false);
    assert.match(document.body.textContent,/one AI request/);
    assert.equal(window.calls.length,1);
    button(/^Find scale evidence/).click();
    await wait(() => window.calls.length === 2);
    assert.deepEqual(JSON.parse(JSON.stringify(window.calls[1])),{action:'agent-image-scale-evidence',fields:{...binding,consent:true}});
    changed = true;
    await wait(() => button(/^Set scale manually/)?.disabled === false);
    button(/^Set scale manually/).click();
    await wait(() => document.body.textContent.includes('Set the image scale'));
    assert.deepEqual(revoked,['blob:retained-page']);
    button(/Return to review/).click();
    await wait(() => button(/^Retry preview/));
    assert.equal(query('[data-scale-roof]'),null);
    changed = false;
    button(/^Retry preview/).click();
    await wait(() => query('[data-scale-roof]'));
    assert.equal(window.calls.length,2);
    button(/^Results$/).click();
    await wait(() => !query('[data-scale-roof]'));
    window.render('recover');
    await wait(() => document.body.textContent.includes('saved scan will be checked'));
    assert.equal(window.calls.length,2);
    button(/^Find scale evidence/).click();
    await wait(() => window.calls.length===3);
    assert.deepEqual(JSON.parse(JSON.stringify(window.calls[2])),{action:'agent-image-scale-evidence',fields:{...binding,scanId:'recover-3',consent:true}});
    await wait(() => query('[aria-label="Job review views"] [aria-current="page"]')?.textContent.includes('Calibration'));
    assert.equal(revoked.length,2);
    window.render('pitch');
    button(/Measurements$/).click();
    const sourcePlan = () => query('svg[aria-label="Source plan with selectable roof faces and edges"]');
    await wait(() => sourcePlan()?.textContent.includes('F3 · ≈29°'));
    assert.ok(sourcePlan().textContent.includes('F4 · ?'));
    const reviewPass = query('[aria-label="Roof review pass"]');
    assert.match(reviewPass.textContent,/Ridge.*on plan.*Valley.*on plan/);
    assert.match(reviewPass.textContent,/Check the assumed downpipe locations/);
    assert.match(document.body.textContent,/estimated sloping area\s+across 3 of 4 faces including pending pitches/);
    const toggle = [...document.querySelectorAll('label')].find(label => label.textContent.trim()==='Pitch labels').querySelector('input');
    toggle.click();
    await wait(() => !sourcePlan().textContent.includes('≈29°'));
    assert.ok(sourcePlan().textContent.includes('F3'));
    toggle.click();
    await wait(() => sourcePlan().textContent.includes('F3 · ≈29°'));
    const sourceFace = sourcePlan().querySelector('path[aria-label="Select F3 on plan"]');
    sourceFace.dispatchEvent(new window.MouseEvent('click',{bubbles:true}));
    await wait(() => document.body.textContent.includes('Pending pitch confirmation'));
    assert.match(document.body.textContent,/Elevation on A · ≈29\.3° · Inferred/);
    assert.equal(window.calls.length,3);
    button(/^Results$/).click();
    await wait(() => button(/^Review pitches$/));
    button(/^Review pitches$/).click();
    const pitchChoice = () => query('select[aria-label="Choose a drawing pitch for face 1"]');
    await wait(() => pitchChoice() && query('svg[aria-label="Top-down roof plan by pitch"]'));
    const map = query('svg[aria-label="Top-down roof plan by pitch"]');
    const legend = query('[aria-label="Pitch legend"]');
    assert.deepEqual([...legend.querySelectorAll('li')].map(item => item.textContent.trim()),['29°','47°','Needs checking']);
    assert.deepEqual([...map.querySelectorAll('text')].map(item => item.textContent.trim()),['1 · 47°','2 · 29°','3 · 29°','4 · ?']);
    assert.deepEqual([...map.querySelectorAll('polygon')].map(item => item.dataset.pitchStatus),['pending','pending','pending','needs-checking']);
    assert.equal(new Set([...map.querySelectorAll('polygon')].map(item => item.getAttribute('fill'))).size,3);
    assert.match(map.closest('figure').textContent,/pending confirmation/);
    assert.match(document.body.textContent,/Inferred from Elevation on A/);
    const inferredMarker = map.querySelector('[data-pitch-face="3"]');
    inferredMarker.dispatchEvent(new window.MouseEvent('click',{bubbles:true}));
    const detail = () => query('[aria-label="Selected face pitch evidence"]');
    await wait(detail);
    assert.equal(inferredMarker.getAttribute('aria-pressed'),'true');
    assert.match(detail().textContent,/Face 3 · Rear roof/);
    assert.match(detail().textContent,/29° · Pending confirmation/);
    assert.match(detail().textContent,/Elevation on A · ≈29\.3° · Inferred/);
    assert.match(detail().textContent,/The valleys align with the assumed ridge/);
    const unknownMarker = map.querySelector('[data-pitch-face="4"]');
    unknownMarker.dispatchEvent(new window.KeyboardEvent('keydown',{key:' ',bubbles:true,cancelable:true}));
    await wait(() => detail().textContent.includes('Face 4'));
    assert.equal(inferredMarker.getAttribute('aria-pressed'),'false');
    assert.equal(unknownMarker.getAttribute('aria-pressed'),'true');
    assert.match(detail().textContent,/Needs checking.*No drawing reading is linked/);

    assert.ok(query('svg[aria-label="Front elevation pitch evidence on page 3"]'));
    assert.equal(pitchChoice().value,'');
    assert.match(document.body.textContent,/front gable lines up with the plan ridge/);
    assert.equal(window.calls.length,3);
    const inferredChoice = query('select[aria-label="Choose a drawing pitch for face 3"]');
    assert.equal(button(/^Confirm pitches/).disabled,true);
    assert.deepEqual([...map.querySelectorAll('polygon')].map(item => item.dataset.pitchStatus),['pending','pending','pending','needs-checking']);
    assert.equal(window.calls.length,3);
    inferredChoice.value = '29';
    inferredChoice.dispatchEvent(new window.Event('change',{bubbles:true}));
    await wait(() => button(/^Confirm pitches/)?.disabled === false);
    button(/^Confirm pitches/).click();
    await wait(() => window.calls.length === 4);
    const pitchCall = JSON.parse(JSON.stringify(window.calls[3]));
    assert.equal(pitchCall.action,'agent-image-pitches');
    const {evidence,faces,...pitchBinding} = pitchCall.fields.correction;
    assert.deepEqual(pitchBinding,{...binding,confirmed:true});
    assert.deepEqual(faces,[{faceId:'scan-face-3',pitch:29}]);
    assert.match(evidence,/Page 3, Elevation on A: approx. 29\.3°.*Face 3 inferred: The valleys align with the assumed ridge\./);
    window.render('drainage');
    await wait(()=>button(/Measurements$/));
    button(/Measurements$/).click();
    const outlet=()=>query('[data-perimeter-marker="downpipe"]');
    await wait(outlet);
    assert.equal(outlet().tagName,'rect');
    assert.match(outlet().getAttribute('aria-label'),/Pending position.*F1/);
    const drainage=[...document.querySelectorAll('summary')].find(summary=>/Downpipes · 1 pending/.test(summary.textContent));
    assert.ok(drainage);
    drainage.parentElement.open=true;
    const count=drainage.parentElement.querySelector('input[type="number"]');
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set.call(count,'2');
    count.dispatchEvent(new window.Event('input',{bubbles:true}));
    await wait(()=>button(/^Save pending quantities$/)?.disabled===false);
    button(/^Save pending quantities$/).click();
    await wait(()=>window.calls.length===5);
    assert.equal(window.calls[4].action,'job-save-downpipe-draft');
    assert.equal(window.calls[4].fields.draft.count,2);
    assert.equal(window.calls[4].fields.draft.dropM,4.85);
    window.renderTeach();
    await wait(()=>button(/^Load downpipe rule$/));
    button(/^Load downpipe rule$/).click();
    await wait(()=>button(/^Save downpipe rule$/));
    assert.equal(window.calls[5].action,'drainage-preferences');
    assert.match(document.body.textContent,/Applies to new jobs you create/);
    assert.equal(query('select[aria-label="Apply downpipe rule to"]'),null);
    assert.equal(button(/^Save downpipe rule$/).disabled,true);
    const approveRule=[...document.querySelectorAll('label')].find(label=>/Apply these settings to new jobs/.test(label.textContent));
    approveRule.querySelector('input').click();
    await wait(()=>!button(/^Save downpipe rule$/).disabled);
    button(/^Save downpipe rule$/).click();
    await wait(()=>window.calls.length===7);
    assert.equal(window.calls[6].action,'drainage-preference-save');
    assert.equal(window.calls[6].fields.scope,'user');
    assert.equal(window.calls[6].fields.approved,true);
    window.render('restricted');
    await wait(()=>button(/^Use printed scale/));
    const useScale=button(/^Use printed scale/);
    assert.match(useScale.textContent,/1:75/);
    assert.equal(useScale.disabled,true);
    assert.equal(button(/^Confirm roof scale/),undefined);
    const acknowledge=[...document.querySelectorAll('label')].find(label=>label.textContent.includes('I understand the drawing restriction'));
    acknowledge.querySelector('input').click();
    await wait(()=>!useScale.disabled);
    useScale.click();
    await wait(()=>window.calls.length===8);
    assert.deepEqual(JSON.parse(JSON.stringify(window.calls[7])),{action:'agent-image-scale-override',
      fields:{...binding,confirmed:true}});
    if(process.env.QC_INTELLIGENCE_HYBRID_REPLAY){
      require('tsx/cjs');
      const {agentCandidateRoof}=require('../../app/lib/intelligence/roofing/agent-candidate.ts');
      const saved=JSON.parse(readFileSync(process.env.QC_INTELLIGENCE_HYBRID_REPLAY,'utf8'));
      const fixture=title=>{
        const job=saved.find(row=>row.state.title===title);
        return JSON.stringify({...job,candidate:agentCandidateRoof(job.state)});
      };
      window.HTMLCanvasElement.prototype.getContext=()=>null;
      const activeTab=()=>query('.qc-intel-hub-tab[aria-current="page"]')?.textContent;
      window.renderSaved(fixture('Test 444'),'model');
      await wait(()=>button(/^Show join on plan$/)&&query('button[aria-label="Frame selection"]')===null&&/3D Roof/.test(activeTab()));
      assert.match(query('section[aria-label="Roof junction review"]').textContent,/E13 · F5 \/ F3 \/ F4/);
      const mappedEdge=()=>query('svg[aria-label="Native orthographic roof overview"] line[aria-label^="Select E"]');
      await wait(mappedEdge);
      mappedEdge().dispatchEvent(new window.MouseEvent('click',{bubbles:true}));
      await wait(()=>query('button[aria-label="Frame selection"]'));
      button(/^Show join on plan$/).click();
      await wait(()=>/Measurements/.test(activeTab())&&query('[aria-label="Select F5 on plan"][aria-pressed="true"]'));

      const {buildRoofReview}=require('../../app/lib/intelligence/structured-geometry/roof-review-view.ts');
      const {junctionReviewTargets}=require('../../app/lib/intelligence/owner-pilot/image-junction-review.ts');
      const unresolved=JSON.parse(fixture('Test 444'));
      const {state}=unresolved, review=junctionReviewTargets(state,buildRoofReview(state))[0];
      const attempt=state.attempts.find(attempt=>attempt.scan),{scan}=attempt;
      const {edgeId,faceId,adjacentFaceIds}=review.target;
      attempt.junctionReviews=[{key:review.key,requestId:'mock-unresolved',at:'2026-12-27T15:00:00Z',evidence:{
        edgeId,faceId,adjacentFaceIds,sourceHash:scan.sourceHash,imageHash:state.plan.hash,page:state.plan.page,
        scanId:scan.requestId,kind:'unknown',reason:'Compare the plan and elevation.',marks:[],fall:null,issues:['profile-missing'],
      }}];
      window.renderSaved(JSON.stringify(unresolved),'plan');
      await wait(()=>query('section[aria-label="Roof junction review"]')?.textContent.includes('The AI did not identify a matching elevation or section.'));
      assert.match(query('section[aria-label="Roof junction review"]').textContent,/Join still needs review/);
      assert.equal(button(/^Check this join with AI/),undefined);

      window.renderSaved(fixture('Test 333'),'materials');
      const coveringPicker=()=>[...document.querySelectorAll('tr')].filter(row=>/^Roof covering/.test(row.textContent))
        .flatMap(row=>[...row.querySelectorAll('button')]).find(button=>/^(\+ Add component|Change)$/.test(button.textContent.trim()));
      await wait(()=>/Materials/.test(activeTab())&&coveringPicker());
      await new Promise(resolve=>window.requestAnimationFrame(()=>window.requestAnimationFrame(resolve)));
      coveringPicker().click();
      await wait(()=>button(/^Confirm substitution$/));
      assert.match(document.body.textContent,/Substitutions apply to this job only/);
      assert.ok(![...document.querySelectorAll('label')].some(label=>/Save this company match/.test(label.textContent)));
      console.log('PASS: saved Test 444 3D edge selection and plan tab sync, and Test 333 substitution-only picker.');
    }
    window.unmount();
    assert.deepEqual(errors,[]);
    console.log('PASS: rendered workbench, retained PNG, source-bound scale marks, zoom, original-page comparison, review states, command consent, preview recovery, scoped pitch confirmation, pending downpipe edits and cleanup.');
  } finally {
    window.close();
  }
}
main().catch(error => {console.error(error);process.exitCode=1;});
