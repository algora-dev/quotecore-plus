/** Real React material renderer: native band seams, full-stock evidence and
 * shared plan controls. Synthetic native accounting; no hosted/AI requests. */
const assert=require('node:assert/strict'),path=require('node:path');
const root=path.resolve(__dirname,'../..'),deps=process.env.QC_UI_TEST_DEPS;
const dependency=name=>require(deps?path.join(deps,name):require.resolve(name,{paths:[root]}));
const {JSDOM,VirtualConsole}=dependency('jsdom'),{within,fireEvent,waitFor}=dependency('@testing-library/dom');
const esbuild=require(require.resolve('esbuild',{paths:[root]}));
const entry=String.raw`import React from 'react';import {createRoot} from 'react-dom/client';
import {MaterialReviewPanel} from './app/components/intelligence/MaterialReviewPanel';
import {buildMaterialReview} from './app/lib/intelligence/roofing/material-review';
import {chainDraft,componentId,componentRevision} from './tests/convergence/r71-material-review-support';
const draft=chainDraft();draft.solution!.demands[0].cover=[{x0:0,x1:720,top0:0,top1:0,bottom0:1000,bottom1:1000},{x0:720,x1:750,top0:0,top1:0,bottom0:1000,bottom1:1000}];
const review=buildMaterialReview(draft);(window as any).__review=review;
createRoot(document.getElementById('app')!).render(<MaterialReviewPanel groups={[{id:'main',label:'Main roof',review}]} componentId={componentId} componentRevision={componentRevision}/>);`;
const bundle=esbuild.buildSync({stdin:{contents:entry,resolveDir:root,loader:'tsx'},bundle:true,write:false,format:'iife',platform:'browser',jsx:'automatic',tsconfig:path.join(root,'tsconfig.json'),loader:{'.css':'empty'},logLevel:'silent'}).outputFiles[0].text;
const errors=[],virtualConsole=new VirtualConsole();virtualConsole.on('jsdomError',e=>errors.push(e.message));
const dom=new JSDOM('<!doctype html><div id="app"></div>',{url:'https://local.test/',runScripts:'dangerously',pretendToBeVisual:true,virtualConsole});dom.window.PointerEvent=dom.window.MouseEvent;dom.window.eval(bundle);
const ui=within(dom.window.document.body),tick=()=>new Promise(resolve=>setTimeout(resolve,15)),click=async element=>{fireEvent.click(element);await tick();};
(async()=>{const passed=[];try{
 await waitFor(()=>assert.ok(ui.getByRole('tab',{name:'Sheet layout'})),{container:dom.window.document.body});
 const original=JSON.stringify(dom.window.__review),svg=ui.getByRole('group',{name:'Interactive native sheet layout'}),parent=svg.querySelector('[data-position-id="parent"]'),fill=parent.querySelector('[data-sheet-coverage]'),outline=parent.querySelector('[data-sheet-outline]');
 assert.equal(fill.getAttribute('stroke'),'none');assert.equal((fill.getAttribute('d').match(/Z/g)||[]).length,2);assert.ok(fill.getAttribute('d').includes('720'));assert.ok(!/M720[ ,]0L720[ ,]1000|M720[ ,]1000L720[ ,]0/.test(outline.getAttribute('d')));assert.equal(svg.querySelectorAll('[data-position-id]').length,3);
 passed.push('One native position retains both exact coverage bands but strokes only the outside boundary; the 30 mm calculation band is not drawn as a split sheet');
 await click(fill);assert.equal(ui.getByText('Full-width supplied sheet and fitted pieces').parentElement.open,true);assert.ok(ui.getByText(/750 mm full-profile supply/));assert.ok(ui.getByText('Intact full-profile supply before trimming',{selector:'title'}));
 passed.push('Selecting a fresh sheet immediately opens its full-width physical source, with supplied-stock outline and exact order dimensions');
 const initial=svg.getAttribute('viewBox');await click(ui.getByRole('button',{name:'Zoom in on sheet layout'}));assert.notEqual(svg.getAttribute('viewBox'),initial);fireEvent.keyDown(svg,{key:'Home'});await tick();assert.equal(svg.getAttribute('viewBox'),initial);fireEvent.keyDown(svg,{key:'ArrowRight'});await tick();assert.notEqual(svg.getAttribute('viewBox'),initial);await click(ui.getByRole('button',{name:'Fit sheets'}));assert.equal(svg.getAttribute('viewBox'),initial);
 assert.ok(svg.querySelector('[data-roof-label]'));await click(ui.getByLabelText('Sheet lengths'));assert.equal(svg.querySelectorAll('[data-roof-label]').length,0);await click(ui.getByLabelText('Sheet lengths'));
 passed.push('Sheet canvas reuses native plan zoom, keyboard pan and Home/fit controls; labels can be hidden without hiding any selectable sheet');
 const labels=[...svg.querySelectorAll('[data-roof-label]')];assert.ok(labels.length);for(const label of labels){assert.ok(!/\d\.\d{3}/.test(label.querySelector('text').textContent));}
 await click(ui.getByRole('tab',{name:'Purchase schedule'}));assert.ok(ui.getByText('6,000 mm'));assert.equal(JSON.stringify(dom.window.__review),original);assert.deepEqual(errors,[]);
 passed.push('Compact display labels leave the complete source receipt and exact purchase schedule unchanged; no DOM errors');
 console.log(JSON.stringify({passed:passed.length,checks:passed,uncaughtDOMErrors:errors.length,qualification:'Actual React interaction and SVG attributes in JSDOM; not browser layout or hosted integration.'},null,2));
}finally{dom.window.close();}})().catch(error=>{console.error(error);process.exitCode=1;});
