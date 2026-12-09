/** Production RoofMeshViewer + real Three.js geometry/camera/raycaster and real
 * OrbitControls. Only WebGLRenderer is a DOM test adapter: this qualifies camera
 * input, lifecycle and render scheduling, not GPU pixels or browser WebGL.
 * QC_UI_TEST_DEPS=/path/to/node_modules node tests/convergence/r71-roof-webgl-lifecycle-dom.cjs
 */
const assert=require('node:assert/strict'),path=require('node:path');
const root=path.resolve(__dirname,'../..'),deps=process.env.QC_UI_TEST_DEPS;
const dependency=name=>require(deps?path.join(deps,name):require.resolve(name,{paths:[root]}));
const {JSDOM,VirtualConsole}=dependency('jsdom'),{within,fireEvent,waitFor}=dependency('@testing-library/dom'),esbuild=require(require.resolve('esbuild',{paths:[root]}));
const realThree=path.join(root,'node_modules/three/build/three.module.js');
const rendererAdapter=`export * from ${JSON.stringify(realThree)};import {Vector3} from ${JSON.stringify(realThree)};
export class WebGLRenderer {
 constructor(){if(window.__failRenderer){window.__gpu.failed++;throw Error('Deliberate adapter startup failure');}this.domElement=document.createElement('canvas');this.pixelRatio=1;this.seen=new Set();window.__gpu.created++;}
 setPixelRatio(value){this.pixelRatio=value;}
 setClearColor(){}
 setSize(width,height){this.domElement.width=width*this.pixelRatio;this.domElement.height=height*this.pixelRatio;this.domElement.style.width=width+'px';this.domElement.style.height=height+'px';window.__gpu.size=[width,height];}
 render(scene,camera){scene.updateMatrixWorld(true);camera.updateMatrixWorld(true);for(const object of scene.children){for(const [resource,counter] of [[object.geometry,'disposedGeometry'],[object.material,'disposedMaterial']]){if(resource&&!this.seen.has(resource)){this.seen.add(resource);resource.addEventListener('dispose',()=>window.__gpu[counter]++);}}}window.__gpu.hits=scene.children.filter(x=>x.isMesh).map(mesh=>{mesh.geometry.computeBoundingBox();const point=mesh.geometry.boundingBox.getCenter(new Vector3());mesh.localToWorld(point);point.project(camera);return {id:mesh.userData.face,x:(point.x+1)*this.domElement.clientWidth/2,y:(1-point.y)*this.domElement.clientHeight/2};});window.__gpu.frames++;window.__gpu.geometry=JSON.stringify(scene.children.filter(x=>x.isMesh).map(mesh=>({id:mesh.userData.face,positions:Array.from(mesh.geometry.getAttribute('position').array),indices:Array.from(mesh.geometry.index.array)})));window.__gpu.meshCount=scene.children.filter(x=>x.isMesh).length;}
 dispose(){window.__gpu.disposed++;}
}`;
const entry=`import React from 'react';import {createRoot} from 'react-dom/client';import {RoofMeshViewer} from './app/components/intelligence/RoofMeshViewer';
let doc={schemaVersion:1,format:'pdf',basis:'inferred-planes',sourceHash:'a'.repeat(64),units:'m',engine:'Synthetic native planes',origin:[0,0,0],inventory:{},layers:{},issues:[],faces:[{id:'proposal-1',sourceRefs:['left'],outer:[[0,0,0],[5,0,2],[5,10,2],[0,10,0]],holes:[]},{id:'proposal-2',sourceRefs:['right'],outer:[[5,0,2],[10,0,0],[10,10,0],[5,10,2]],holes:[]}]};
let selected='',visible=undefined;const app=createRoot(document.getElementById('app'));
function render(){app.render(<RoofMeshViewer document={doc as any} held reference={id=>'Synthetic '+id} faceLabels={{'proposal-1':'F1','proposal-2':'F2'}} labelMode="measurements" showTables={false} selection={selected} visibleFaceIds={visible} onSelect={key=>{selected=key;window.__picked=key;render();}}/>);}
window.__sameDocument=()=>{doc=JSON.parse(JSON.stringify(doc));render();};window.__select=(key)=>{selected=key;render();};window.__visible=(ids)=>{visible=ids;render();};window.__unmount=()=>app.unmount();window.__sourceSnapshot=()=>JSON.stringify(doc);render();`;
const results=[],errors=[];let dom;
const tick=(ms=30)=>new Promise(resolve=>setTimeout(resolve,ms));
const position=()=>dom.window.document.querySelector('[data-roof-webgl-mount]').dataset.cameraPosition.split(',').map(Number);
const target=()=>dom.window.document.querySelector('[data-roof-webgl-mount]').dataset.cameraTarget.split(',').map(Number);
const distance=()=>Math.hypot(...position().map((n,i)=>n-target()[i]));
const idle=async()=>{await waitFor(()=>assert.equal(dom.window.document.querySelector('[data-roof-webgl-mount]').dataset.renderState,'idle'),{container:dom.window.document.body,timeout:4000});await tick(60);};
const pointer=(element,type,x,y,id=1,touch=false)=>{const event=new dom.window.MouseEvent(type,{bubbles:true,cancelable:true,clientX:x,clientY:y,button:0});Object.defineProperties(event,{pointerId:{value:id},pointerType:{value:touch?'touch':'mouse'}});fireEvent(element,event);};
(async()=>{try{
 const built=await esbuild.build({stdin:{contents:entry,resolveDir:root,loader:'tsx'},bundle:true,write:false,format:'iife',platform:'browser',jsx:'automatic',tsconfig:path.join(root,'tsconfig.json'),loader:{'.css':'empty'},logLevel:'silent',plugins:[{name:'test-only-webgl-renderer-adapter',setup(build){build.onResolve({filter:/^three$/},()=>({path:'three-adapter',namespace:'renderer-adapter'}));build.onLoad({filter:/.*/,namespace:'renderer-adapter'},()=>({contents:rendererAdapter,resolveDir:root,loader:'js'}));}}]});
 const virtualConsole=new VirtualConsole();virtualConsole.on('jsdomError',error=>errors.push(error.message));dom=new JSDOM('<!doctype html><html><body><div id="app"></div></body></html>',{url:'http://localhost/',runScripts:'outside-only',pretendToBeVisual:true,virtualConsole});
 const w=dom.window;w.__gpu={created:0,disposed:0,frames:0,failed:0,disposedGeometry:0,disposedMaterial:0};w.__size={width:720,height:440};w.TextEncoder=global.TextEncoder;w.TextDecoder=global.TextDecoder;
 const observers=new Set();w.ResizeObserver=class{constructor(callback){this.callback=callback;observers.add(this);}observe(target){this.target=target;}disconnect(){observers.delete(this);}};w.__resize=()=>observers.forEach(observer=>observer.callback());
 Object.defineProperty(w.HTMLElement.prototype,'clientWidth',{get(){return this.tagName==='CANVAS'?parseFloat(this.style.width)||w.__size.width:w.__size.width;}});
 Object.defineProperty(w.HTMLElement.prototype,'clientHeight',{get(){return this.tagName==='CANVAS'?parseFloat(this.style.height)||w.__size.height:w.__size.height;}});
 w.Element.prototype.getBoundingClientRect=function(){const width=this.clientWidth||w.__size.width,height=this.clientHeight||w.__size.height;return {x:0,y:0,left:0,top:0,right:width,bottom:height,width,height,toJSON(){return this;}};};
 w.Element.prototype.setPointerCapture=function(id){this.__capture=id;};w.Element.prototype.releasePointerCapture=function(){this.__capture=undefined;};w.Element.prototype.hasPointerCapture=function(id){return this.__capture===id;};
 global.window=w;global.document=w.document;global.MutationObserver=w.MutationObserver;w.eval(built.outputFiles[0].text);
 const ui=within(w.document.body);await waitFor(()=>assert.ok(w.document.querySelector('canvas[data-renderer="native-webgl"]')),{container:w.document.body});await idle();
 let canvas=w.document.querySelector('canvas'),mount=w.document.querySelector('[data-roof-webgl-mount]');const geometry=w.__gpu.geometry,source=w.__sourceSnapshot();assert.equal(w.__gpu.meshCount,2);
 const beforeFrames=w.__gpu.frames;await tick(180);assert.equal(w.__gpu.frames,beforeFrames);
 results.push('Actual native Three.js surfaces are built and the demand renderer produces no frames while idle (renderer adapter, no GPU pixels)');

 const originalDistance=distance();fireEvent.click(ui.getByRole('button',{name:'Zoom into 3D roof'}));await idle();assert.ok(distance()<originalDistance*.9);fireEvent.click(ui.getByRole('button',{name:'Zoom out of 3D roof'}));await idle();assert.ok(Math.abs(distance()-originalDistance)<.001);
 for(const [preset,axis,sign] of [['top',2,1],['front',1,-1],['rear',1,1],['left',0,-1],['right',0,1]]){fireEvent.change(ui.getByLabelText('3D camera view'),{target:{value:preset}});await idle();const delta=position().map((n,i)=>n-target()[i]);assert.ok(delta[axis]*sign>0);assert.ok(Math.abs(delta[axis])>Math.hypot(...delta)*.999);}
 fireEvent.click(ui.getByRole('button',{name:'Reset view'}));await idle();const beforeRotate=position();fireEvent.keyDown(canvas,{key:'ArrowRight'});await idle();assert.notDeepEqual(position(),beforeRotate);const beforePan=target();fireEvent.keyDown(canvas,{key:'ArrowRight',shiftKey:true});await idle();assert.notDeepEqual(target(),beforePan);
 results.push('Real OrbitControls performs safe-direction zoom, five camera presets, keyboard rotation and separate keyboard panning');

 fireEvent.click(ui.getByRole('button',{name:'Reset view'}));await idle();const dragStart=position();pointer(canvas,'pointerdown',200,200);pointer(canvas,'pointermove',310,250);pointer(canvas,'pointerup',310,250);await idle();assert.notDeepEqual(position(),dragStart);assert.equal(w.__picked,undefined);
 const wheelDistance=distance();fireEvent.wheel(canvas,{deltaY:-120,clientX:360,clientY:220});await idle();assert.ok(distance()<wheelDistance);
 const pinchDistance=distance();pointer(canvas,'pointerdown',280,220,11,true);pointer(canvas,'pointerdown',420,220,12,true);pointer(canvas,'pointermove',480,220,12,true);pointer(canvas,'pointerup',280,220,11,true);pointer(canvas,'pointerup',480,220,12,true);await idle();assert.ok(distance()<pinchDistance);
 assert.equal(w.__gpu.geometry,geometry);assert.equal(w.__sourceSnapshot(),source);const settled=w.__gpu.frames;await tick(180);assert.equal(w.__gpu.frames,settled);
 results.push('Continuous pointer orbit, wheel zoom and two-finger pinch use real OrbitControls; gestures do not select or alter native source measurements and settle without idle animation');

 fireEvent.change(ui.getByLabelText('3D camera view'),{target:{value:'top'}});await idle();const hit=w.__gpu.hits.find(hit=>hit.id==='proposal-1');pointer(canvas,'pointerdown',hit.x,hit.y);pointer(canvas,'pointerup',hit.x,hit.y);await tick();assert.equal(w.__picked,'face:proposal-1');fireEvent.click(ui.getByRole('button',{name:'Pan',exact:true}));await tick();const panTarget=target();pointer(canvas,'pointerdown',200,200);pointer(canvas,'pointermove',240,220);pointer(canvas,'pointerup',240,220);await idle();assert.notDeepEqual(target(),panTarget);assert.equal(w.__picked,'face:proposal-1');fireEvent.click(ui.getByRole('button',{name:'Rotate',exact:true}));await tick();
 results.push('Real native mesh raycasting returns the source face identity; explicit pan mode moves the camera without selecting a different face');

 const persistedCamera=position(),persistedRenderers=w.__gpu.created;w.__sameDocument();await tick();await idle();assert.equal(w.__gpu.created,persistedRenderers);assert.ok(Math.hypot(...position().map((n,i)=>n-persistedCamera[i]))<.005,'Equivalent document refresh preserves camera');
 w.__select('face:proposal-2');await tick();const beforeFocus=position();await idle();assert.ok(Math.hypot(...position().map((n,i)=>n-beforeFocus[i]))<.005,'Selection preserves camera within settled damping tolerance');fireEvent.click(ui.getByRole('button',{name:'Frame selection'}));await idle();assert.ok(Math.abs(target()[0]-7.5)<.001);
 const beforeResize=w.__gpu.frames;w.__size={width:500,height:400};w.__resize();await idle();assert.deepEqual(Array.from(w.__gpu.size),[500,400]);assert.ok(w.__gpu.frames>beforeResize);
 const expandedRendererCount=w.__gpu.created;fireEvent.click(ui.getByRole('button',{name:'Expand 3D model'}));await tick();assert.ok(ui.getByRole('dialog',{name:'Interactive 3D roof review'}));assert.equal(w.__gpu.created,expandedRendererCount);fireEvent.keyDown(w.document,{key:'Escape'});await tick();assert.equal(ui.queryByRole('dialog'),null);
 results.push('Equivalent-document refresh and selection do not reset the camera; frame selection, ResizeObserver and expansion reuse the same native renderer');

 const lost=new w.Event('webglcontextlost',{cancelable:true});canvas.dispatchEvent(lost);await tick();assert.equal(lost.defaultPrevented,true);assert.ok(ui.getByRole('group',{name:'Native orthographic roof overview'}));assert.equal(w.document.querySelector('canvas'),null);assert.equal(w.__gpu.disposed,1);assert.equal(w.__gpu.disposedGeometry,3);assert.equal(w.__gpu.disposedMaterial,3);assert.ok([...observers].every(observer=>observer.target.tagName.toLowerCase()==='svg'),'Only the fallback SVG observer remains');
 const stopped=w.__gpu.frames;await tick(150);assert.equal(w.__gpu.frames,stopped);w.__failRenderer=true;fireEvent.click(ui.getByRole('button',{name:'Retry 3D acceleration'}));await tick();const fallback=ui.getByRole('group',{name:'Native orthographic roof overview'}),box=fallback.getAttribute('viewBox');fireEvent.click(ui.getByRole('button',{name:'Zoom into 3D roof'}));await tick();assert.notEqual(fallback.getAttribute('viewBox'),box);
 w.__failRenderer=false;fireEvent.click(ui.getByRole('button',{name:'Retry 3D acceleration'}));await idle();assert.ok(w.document.querySelector('canvas[data-renderer="native-webgl"]'));assert.equal(w.__gpu.created,2);assert.equal(ui.queryByRole('group',{name:'Native orthographic roof overview'}),null);
 results.push('Context loss prevents default, disposes controls/observer/scene resources, cancels rendering, retains working fallback after a failed retry and recreates 3D only on explicit successful retry');

 w.__unmount();await tick();assert.equal(w.__gpu.disposed,2);assert.equal(w.__gpu.disposedGeometry,6);assert.equal(w.__gpu.disposedMaterial,6);assert.equal(observers.size,0);assert.equal(w.document.querySelector('canvas'),null);const finished=w.__gpu.frames;await tick(150);assert.equal(w.__gpu.frames,finished);assert.deepEqual(errors,[]);
 results.push('Unmount releases the last renderer and observer and leaves no scheduled drawing');
 process.stdout.write(JSON.stringify({verification:'Real production RoofMeshViewer with native Three.js geometry, raycast/camera and OrbitControls in JSDOM. WebGLRenderer alone replaced by a test adapter. No GPU, real-browser WebGL, hosted app, external network or AI qualified.',passed:results.length,results,rendererInstances:w.__gpu.created,disposedRenderers:w.__gpu.disposed,uncaughtDOMErrors:errors.length},null,2)+'\n');
}finally{if(dom)dom.window.close();}})().catch(error=>{console.error(error);process.exitCode=1;});
