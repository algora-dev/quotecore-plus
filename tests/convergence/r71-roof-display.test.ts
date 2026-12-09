import {test} from 'node:test';
import assert from 'node:assert/strict';
import {roofFaceColor,roofMeasurementLabel,roofEdgeCategory,fitRoofViewport,zoomRoofViewport,roofPointToScreen,layoutRoofLabels,roofCameraPose,roofProjectionPreset,roofCameraKeyboard,ROOF_VIEW_PRESETS,createRoofRenderLoop} from '../../app/lib/intelligence/structured-geometry/roof-review-display';
const near=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-9,`${a} != ${b}`);

test('source-face colour is stable across ordering, isolation and recalibration',()=>{
 const ids=Array.from({length:12},(_,i)=>`proposal-${i+1}`),before=Object.fromEntries(ids.map(id=>[id,roofFaceColor(id)]));
 assert.equal(new Set(Object.values(before)).size,12);
 for(const id of [...ids].reverse())assert.equal(roofFaceColor(id),before[id]);
 assert.equal(roofFaceColor('proposal-7'),before['proposal-7']);
 for(const id of ['roof-elevation:alpha','proposal-99999999999999999999999999999',''])assert.match(roofFaceColor(id),/^#[a-f0-9]{6}$/);
});

test('label basis is original physical length or explicitly held projected length; never waste',()=>{
 assert.equal(roofMeasurementLabel(5.4321,5),'5.43 m');
 assert.equal(roofMeasurementLabel(null,5),'5 m plan');
 assert.equal(roofMeasurementLabel(null,null),'Scale required');
 assert.equal(roofMeasurementLabel(0,12),'0 m');
 assert.equal(roofMeasurementLabel(Number.NaN,12),'Scale required');
 assert.equal(roofEdgeCategory('gutter'),roofEdgeCategory('eave-candidate'));
 assert.equal(roofEdgeCategory('broken_hip'),'Hips');
});

test('screen-space label placement keeps selected evidence and avoids every label collision',()=>{
 const input=Array.from({length:24},(_,i)=>({id:`edge-${i}`,text:'5.123 m',anchor:{x:180,y:100},selected:i===23})),snapshot=JSON.stringify(input);
 const {placed,hidden}=layoutRoofLabels(input,360,200);assert.equal(placed[0].id,'edge-23');assert.ok(placed.length>1);assert.ok(hidden.length>0);
 for(const a of placed){assert.ok(a.x-a.width/2>=0&&a.x+a.width/2<=360);assert.ok(a.y-a.height/2>=0&&a.y+a.height/2<=200);
  for(const b of placed)if(a.id!==b.id)assert.ok(Math.abs(a.x-b.x)>=(a.width+b.width)/2+4||Math.abs(a.y-b.y)>=(a.height+b.height)/2+4);
 }
 assert.equal(JSON.stringify(input),snapshot);
});

test('label placement is deterministic under source order changes; out-of-view anchors remain hidden',()=>{
 const source=[{id:'e1',text:'3 m',anchor:{x:90,y:70}},{id:'f1',text:'F1',anchor:{x:90,y:70},priority:30},{id:'outside',text:'4 m',anchor:{x:-1,y:10}}];
 assert.deepEqual(layoutRoofLabels(source,250,150),layoutRoofLabels([...source].reverse(),250,150));
 assert.ok(layoutRoofLabels(source,250,150).hidden.includes('outside'));
 const large=layoutRoofLabels([{id:'long',text:'A measurement cannot fit this narrow view',anchor:{x:20,y:20}}],40,40);assert.deepEqual(large.hidden,['long']);
});

test('fitted SVG viewport keeps source centre and correct aspect without moving geometry',()=>{
 const source={x:10,y:-150,width:80,height:140},before={...source},fitted=fitRoofViewport(source,720,400);
 near(fitted.width/fitted.height,1.8);near(fitted.x+fitted.width/2,50);near(fitted.y+fitted.height/2,-80);assert.deepEqual(source,before);
 const center=roofPointToScreen({x:50,y:-80},fitted,720,400);near(center.x,360);near(center.y,200);
});

test('zoom preserves the world point under the gesture and reverses precisely',()=>{
 const box={x:-12,y:8,width:140,height:80},anchor={x:.2,y:.7},zoomed=zoomRoofViewport(box,2.5,anchor),restored=zoomRoofViewport(zoomed,1/2.5,anchor);
 near(box.x+box.width*anchor.x,zoomed.x+zoomed.width*anchor.x);near(box.y+box.height*anchor.y,zoomed.y+zoomed.height*anchor.y);
 for(const key of ['x','y','width','height'] as const)near(box[key],restored[key]);
 assert.deepEqual(zoomRoofViewport(box,0),box);assert.deepEqual(zoomRoofViewport(box,Number.NaN),box);
});

test('label CSS-pixel dimensions remain constant while zoom changes only world placement',()=>{
 const point={x:50,y:50},base=fitRoofViewport({x:0,y:0,width:100,height:100},500,500),zoomed=zoomRoofViewport(base,4);
 const a=layoutRoofLabels([{id:'edge',text:'6.215 m',anchor:roofPointToScreen(point,base,500,500)}],500,500).placed[0];
 const b=layoutRoofLabels([{id:'edge',text:'6.215 m',anchor:roofPointToScreen(point,zoomed,500,500)}],500,500).placed[0];
 assert.equal(a.width,b.width);assert.equal(a.height,b.height);near((12*base.width/500)/(12*zoomed.width/500),4);
});

test('all camera presets are finite, source-centred and top avoids a Z-up singularity',()=>{
 const center=[23,-17,4],poses=ROOF_VIEW_PRESETS.map(p=>roofCameraPose(p,center,20));
 for(const pose of poses){assert.deepEqual(pose.target,center);assert.ok(pose.position.every(Number.isFinite));near(Math.hypot(...pose.position.map((n,i)=>n-center[i])),pose.distance);}
 const top=roofCameraPose('top',center,20);assert.ok(top.position[2]>center[2]);assert.ok(top.position[1]<center[1]);assert.ok(Math.abs(top.position[1]-center[1])<.01);
 assert.ok(roofCameraPose('front',center,20).position[1]<center[1]);assert.ok(roofCameraPose('rear',center,20).position[1]>center[1]);assert.ok(roofCameraPose('left',center,20).position[0]<center[0]);assert.ok(roofCameraPose('right',center,20).position[0]>center[0]);
});

test('camera fit scales with source dimensions and makes additional room for narrow screens',()=>{
 const a=roofCameraPose('perspective',[1,2,3],10),b=roofCameraPose('perspective',[2,4,6],20),narrow=roofCameraPose('perspective',[1,2,3],10,.5);
 a.position.forEach((n,i)=>near(b.position[i],n*2));assert.ok(narrow.distance>a.distance);
 for(const p of ROOF_VIEW_PRESETS)assert.ok(Number.isFinite(roofProjectionPreset(p).azimuth)&&Number.isFinite(roofProjectionPreset(p).elevation));
});

test('keyboard controls separate rotation from panning and preserve ordinary typing',()=>{
 assert.deepEqual(roofCameraKeyboard('ArrowLeft'),{kind:'rotate-left'});assert.deepEqual(roofCameraKeyboard('ArrowLeft',true),{kind:'pan-left'});assert.deepEqual(roofCameraKeyboard('+'),{kind:'zoom-in'});assert.deepEqual(roofCameraKeyboard('Home'),{kind:'reset'});assert.equal(roofCameraKeyboard('q'),null);
});

test('demand renderer coalesces invalidation and stops after damping settles',()=>{
 let next=0,draws=0;const queue=new Map<number,()=>void>(),loop=createRoofRenderLoop(callback=>{queue.set(++next,callback);return next;},id=>{queue.delete(id);},()=>++draws<3);
 loop.invalidate();loop.invalidate();loop.invalidate();assert.equal(queue.size,1);
 const frame=()=>{const [id,callback]=[...queue][0];queue.delete(id);callback();};
 frame();assert.equal(queue.size,1);frame();assert.equal(queue.size,1);frame();assert.equal(queue.size,0);assert.equal(draws,3);
 loop.invalidate();frame();assert.equal(draws,4);assert.equal(queue.size,0);
});

test('renderer cleanup cancels queued work, including an invalidation raised during draw',()=>{
 let next=0,draws=0;const queue=new Map<number,()=>void>();let loop:ReturnType<typeof createRoofRenderLoop>;
 loop=createRoofRenderLoop(callback=>{queue.set(++next,callback);return next;},id=>{queue.delete(id);},()=>{draws++;loop.invalidate();return false;});
 loop.invalidate();const [id,callback]=[...queue][0];queue.delete(id);callback();assert.equal(queue.size,1);loop.dispose();assert.equal(queue.size,0);loop.invalidate();assert.equal(queue.size,0);assert.equal(draws,1);
});
