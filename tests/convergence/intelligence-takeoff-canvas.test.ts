import assert from 'node:assert/strict';
import {test} from 'node:test';
import {initialState,type State,type Scan} from '../../app/lib/intelligence/owner-pilot/core';
import {buildTakeoffCanvas,takeoffScaleNotice} from '../../app/lib/intelligence/owner-pilot/takeoff-canvas';
import {prepareImagePitchCorrection} from '../../app/lib/intelligence/owner-pilot/image-corrections';
import {hydratedComponentId,intelligenceLineQuantity,summarizeIntelligenceTakeoff,nativeTakeoffEntryKey,INTELLIGENCE_CANVAS,REVIEW_EDGE_GROUP,type IntelligenceMark} from '../../app/lib/takeoff/intelligenceCanvas';

import {computeCalibrationRecompute} from '../../app/lib/takeoff/calibrationRecompute';
import {computeEffectiveCalibration} from '../../app/lib/takeoff/calibration';

const sourceHash='a'.repeat(64),hash='b'.repeat(64);
const page={sourceHash,hash,page:3,width:3000,height:2100};
const points=[{x:300,y:400},{x:1800,y:400},{x:1800,y:1000},{x:300,y:1000}];

function job():State {
  const state:State={...initialState('Roof','Review'),source:{name:'Roof.pdf',hash:sourceHash,bytes:1},
    plan:{...page,bytes:1},calibration:{points:points.slice(0,2),metres:15},scanCalibration:{
      sourceHash,imageHash:hash,page:3,version:1,status:'owner-confirmed',reason:'Known dimension verified',
    }};
  const scan:Scan={at:'2026-12-16T12:00:00Z',sourceHash,imageHash:hash,requestId:'saved',model:'test',usage:null,ruleVersions:[],
    geometry:{faces:[{name:'Roof',pitch:22,points}],edges:[{kind:'ridge',points:points.slice(0,2)}],notes:[],dimension:null}};
  state.attempts=[{id:'saved',state:'completed',sourcePage:3,scan} as State['attempts'][number]];
  return state;
}

test('retained raster becomes native scene coordinates, scale and stable editable draft marks',()=>{
  const state=job();
  const attempt=state.attempts[0].scan!;
  assert.equal(attempt.imageHash,hash);
  const first=buildTakeoffCanvas(state,page)!;
  assert.equal(first.marks.length,2);
  assert.equal(first.marks[0].type,'area');
  assert.equal(first.marks[0].points[0].x,200);
  assert.ok(Math.abs(first.marks[0].points[0].y-400*2/3)<1e-9);
  assert.equal(first.calibration[0].pixelDistance,1000);
  assert.equal(first.calibration[0].scale,0.015);
  assert.equal(first.calibration_metadata?.imageRevision,'sha256-bbbbbbbbbbbbbbbb-on1');
  assert.equal(first.marks[0].value,90);
  assert.equal(first.marks[0].entry.intelligence_pitch_pending,true);
  assert.equal(first.marks[0].entry.intelligence_pitch,22);
  assert.equal(hydratedComponentId({componentId:null,type:'line',entryInputs:first.marks[1].entry}),REVIEW_EDGE_GROUP);
  const confirmed=prepareImagePitchCorrection(state,{sourceHash,imageHash:hash,page:3,scanId:'saved',confirmed:true,
    evidence:'Confirmed against elevation',faces:[{faceId:'scan-face-1',pitch:23}]},'owner',new Date().toISOString());
  const second=buildTakeoffCanvas({...state,imagePitchCorrection:confirmed},page)!;
  assert.equal(second.marks[0].entry.source_geometry_id,first.marks[0].entry.source_geometry_id);
  assert.equal(second.marks[0].entry.intelligence_pitch_pending,false);
  assert.equal(second.marks[0].entry.intelligence_pitch,23);
});

test('Takeoff scale drift compares the imported scene scale and preserves manual replacements',()=>{
  const state=job(),seed=buildTakeoffCanvas(state,page)!.calibration;
  const receipt={sourceHash,imageHash:hash,page:3,jobRevision:4,width:3000,height:2100,scale:seed[0].scale};
  const before=JSON.stringify(seed);
  assert.equal(takeoffScaleNotice(state,5,receipt,seed),undefined);
  state.calibration!.metres=18;
  state.scanCalibration!.version=2;
  assert.equal(takeoffScaleNotice(state,5,receipt,seed),'changed');
  assert.equal(takeoffScaleNotice(state,5,receipt,[{...seed[0],unit:'feet',scale:seed[0].scale/0.3048}]),'changed');
  assert.equal(takeoffScaleNotice(state,5,{sourceHash,imageHash:hash,page:3,jobRevision:4},seed),'changed');
  assert.equal(takeoffScaleNotice(state,5,{...receipt,imageHash:'c'.repeat(64)},seed),'check');
  assert.equal(takeoffScaleNotice(state,5,receipt,[{...seed[0],id:'manual'}]),undefined);
  assert.equal(takeoffScaleNotice(state,5,receipt,[{...seed[0],scale:0.018}]),undefined);
  assert.equal(JSON.stringify(seed),before);
});

test('other pages and unbound images cannot receive marks, provisional scale stays unset',()=>{
  const state=job();
  assert.equal(buildTakeoffCanvas(state,{...page,page:4}),null);
  assert.throws(()=>buildTakeoffCanvas(state,{...page,hash:'c'.repeat(64)}),/differs/);
  const draft=buildTakeoffCanvas({...state,scanCalibration:{...state.scanCalibration!,status:'provisional'}},page)!;
  assert.deepEqual(draft.calibration,[]);
  assert.equal(draft.marks[1].value,0);
  assert.equal(hydratedComponentId({componentId:null,type:'line',entryInputs:{origin:'intelligence-draft-v1'}}),null);
});

test('recalibration and confirmed slope update carried measurements without scaling point counts',()=>{
 const vertices=[{x:0,y:0},{x:10,y:0}];
 const edge:IntelligenceMark={origin:INTELLIGENCE_CANVAS,source_geometry_id:'c'.repeat(64),intelligence_label:'Valley',
  intelligence_kind:'valley',intelligence_faces:['F1','F2'],intelligence_seed_pitches:[30,40],
  intelligence_projection:10,intelligence_physical:Math.sqrt(125),intelligence_seed_points:vertices};
 assert.equal(intelligenceLineQuantity(edge,10,vertices,[30,40]).planOnly,false);
 assert.equal(intelligenceLineQuantity(edge,10,vertices,[28,40]).planOnly,true);
 assert.equal(intelligenceLineQuantity(edge,10,vertices.slice().reverse(),[30,40]).planOnly,false);
 const ref={id:'reference',sceneP1:vertices[0],sceneP2:vertices[1],confirmedDistance:20,confirmedUnit:'m' as const};
 const result=computeCalibrationRecompute({oldScale:1,newCalibration:computeEffectiveCalibration([ref],'meters'),
  measurements:[{id:'valley',type:'line',points:vertices,value:10},{id:'apex',type:'point',points:[vertices[0]],value:3}],
  roofAreas:[{id:'F1',points:[...vertices,{x:10,y:10},{x:0,y:10}],area:100,pitch:30}]});
 assert.equal(result.ok,true);
 assert.deepEqual(result.measurementUpdates.map(({id,value})=>({id,value})),[{id:'valley',value:20}]);
 assert.equal(result.roofAreaUpdates[0].area,400);
 const faces=[30,40].map((pitch,i)=>({page_id:'page',measurement_type:'area',measurement_unit:'meters',
  measurement_value:400,canvas_points:[],is_visible:true,entry_inputs:{...edge,intelligence_kind:'roof-face',
   intelligence_face:'F'+(i+1),intelligence_pitch:pitch}}));
 const rows=[...faces,{page_id:'page',measurement_type:'line',measurement_unit:'meters',measurement_value:20,
  canvas_points:vertices,is_visible:true,entry_inputs:edge}];
 const saved=summarizeIntelligenceTakeoff(rows,[{representedKinds:['gutter','gable-apex'],sourceEdited:true}]);
 assert.equal(saved.quantities.find(q=>q.label==='Valley')?.value,Math.sqrt(500));
 assert.equal(saved.quantities.find(q=>q.label==='Valley')?.planOnly,false);
 assert.ok(saved.requirements.has('gutter'));
 assert.equal(saved.sourceEdited,true);
});

test('Quote Builder counts manual system lines and suppresses only marks with exact native entries',()=>{
 const point=(kind:string,id:string)=>({origin:INTELLIGENCE_CANVAS,intelligence_label:kind,intelligence_kind:kind,source_geometry_id:id});
 const row={page_id:'p1',component_library_id:'product',measurement_type:'line',measurement_unit:'meters',
   measurement_value:8,canvas_points:[{x:0,y:0},{x:8,y:0}],is_visible:true,entry_inputs:point('valley','a')};
 const covered={...row,entry_inputs:point('uncertain','b')};
 const manual={...row,component_library_id:'system-valley',measurement_value:3,entry_inputs:null};
 const wrongPage={...row,page_id:'p2',measurement_value:4};
 const privateLine={...row,entry_inputs:point('valley','c'),measurement_value:2};
 const saved=summarizeIntelligenceTakeoff([row,covered,manual,wrongPage,privateLine],[{sourceEdited:true}],{
  systemNames:new Map([['system-valley','Valley']]),
  nativeEntries:new Set([nativeTakeoffEntryKey('p1','product','a'),nativeTakeoffEntryKey('p1','product','b')]),
 });
 assert.deepEqual(saved.quantities,[{label:'Valley',value:9,unit:'m',planOnly:true}]);
 assert.deepEqual([...saved.requirements],['valley']);
 assert.equal(saved.sourceEdited,true);
});
