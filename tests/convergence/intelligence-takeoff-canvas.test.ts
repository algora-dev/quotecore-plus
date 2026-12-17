import assert from 'node:assert/strict';
import {test} from 'node:test';
import {initialState,type State,type Scan} from '../../app/lib/intelligence/owner-pilot/core';
import {buildTakeoffCanvas,takeoffScaleNotice} from '../../app/lib/intelligence/owner-pilot/takeoff-canvas';
import {prepareImagePitchCorrection} from '../../app/lib/intelligence/owner-pilot/image-corrections';
import {hydratedComponentId,REVIEW_EDGE_GROUP} from '../../app/lib/takeoff/intelligenceCanvas';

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
