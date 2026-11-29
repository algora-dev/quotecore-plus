import {test} from 'node:test';
import assert from 'node:assert/strict';
import {encodeCalibrationMetadata} from '../../app/lib/takeoff/calibrationCodec';
import {measureCurrentGeometry,type MeasurementRequest} from '../../app/lib/takeoff/headlessMeasurement';
import {computeCalibrationRecompute,MAX_RECOMPUTE_POINTS,type RecomputeMeasurementRecord} from '../../app/lib/takeoff/calibrationRecompute';
import {computeEffectiveCalibration} from '../../app/lib/takeoff/calibration';
import {polygonArea,findSelfIntersection,windingSign} from '../../app/lib/takeoff/precision/precisionGeometry';
import type {AcceptedReferenceDraft,Point} from '../../app/lib/takeoff/calibrationTypes';
const p=(x:number,y:number)=>({x,y});
const rect=(x=0,y=0,w=100,h=50)=>[p(x,y),p(x+w,y),p(x+w,y+h),p(x,y+h)];
const ref=(id='r1',distance=10,offset=0):AcceptedReferenceDraft=>({id,source:'manual',candidateId:null,referenceId:null,candidateRevision:null,sceneP1:p(0,offset),sceneP2:p(100,offset),confirmedDistance:distance,confirmedUnit:'m',originalLabelText:null,valueCorrected:false});
const meta=(refs=[ref()],workingUnit:'meters'|'feet'='meters')=>encodeCalibrationMetadata({accepted:refs,workingUnit,imageRevision:'img'});
const measure=(patch:Partial<MeasurementRequest>={})=>measureCurrentGeometry({imageRevision:'img',calibrationMetadata:meta(),type:'area',points:rect(),scene:{width:200,height:200},...patch});
const result=(patch:Partial<MeasurementRequest>={})=>{const r=measure(patch);if(r.state!=='candidate')throw Error(r.reason);return r;};
const hold=(patch:Partial<MeasurementRequest>,reason:string)=>assert.deepEqual(measure(patch),{state:'held',reason,writeAuthorized:false});
const cal=computeEffectiveCalibration([ref()],'meters');
const recompute=(measurements:RecomputeMeasurementRecord[])=>computeCalibrationRecompute({measurements,roofAreas:[],oldScale:cal.scale,newCalibration:cal});
const area=(id:string,points:Point[]):RecomputeMeasurementRecord=>({id,type:'area',value:1,points});
const vertices=(points:Point[])=>points.map((point,i)=>({point,id:String(i)}));
const near=(actual:number,expected:number)=>assert.ok(Math.abs(actual-expected)<=1e-9*Math.max(1,Math.abs(expected)),`${actual} != ${expected}`);

test('headless area, line, polyline and count use native quantities and explicit basis',()=>{
 const a=result();near(a.value,50);assert.equal(a.unit,'m2');assert.equal(a.basis,'plan');assert.equal(a.boundsChecked,true);assert.equal(a.writeAuthorized,false);
 const l=result({type:'line',points:[p(0,0),p(30,40)]});near(l.value,5);assert.equal(l.unit,'m');
 const m=result({type:'multi_lineal',points:[p(0,0),p(30,40),p(30,60)]});near(m.value,7);
 const c=result({type:'point',points:[p(1,2),p(3,4)]});assert.equal(c.value,2);assert.equal(c.unit,'each');assert.equal(c.basis,'count');
});
test('imperial page retains plan units and metric depth and height semantics',()=>{
 const metadata=meta([ref()],'feet');const a=result({calibrationMetadata:metadata});near(a.value,50/(0.3048**2));assert.equal(a.unit,'ft2');
 const v=result({calibrationMetadata:metadata,type:'volume_3d',entryInputs:{depth_m:0.25}});near(v.value,12.5);assert.equal(v.unit,'m3');assert.equal(v.basis,'actual');
 const h=result({calibrationMetadata:metadata,type:'length_x_height_freestyle',points:[p(0,0),p(30,40)],entryInputs:{height_m:2}});near(h.value,10);assert.equal(h.unit,'m2');assert.equal(h.basis,'actual');
});
test('runtime metadata cannot substitute an attached plan or offcut quantity for measured geometry',()=>{
 hold({entryInputs:{value_basis:'plan',plan_value:999} as unknown as MeasurementRequest['entryInputs']},'unsupported_entry_inputs');
 hold({type:'volume_3d',entryInputs:{depth_m:2,value_basis:'offcuts'} as unknown as MeasurementRequest['entryInputs']},'invalid_geometry_or_dimensions');
});
test('stale and contradictory calibration do not produce a quantity',()=>{
 hold({imageRevision:'other'},'stale_image_revision');hold({calibrationMetadata:meta([ref(),ref('r2',13,10)])},'conflicting_calibration');hold({calibrationMetadata:null},'current_calibration_required');
});
test('duplicate IDs, physical reference IDs and reversed spans are not independent calibration evidence',()=>{
 hold({calibrationMetadata:meta([ref(),ref('r1',10,10)])},'duplicate_calibration_reference');
 const r=ref('r2');hold({calibrationMetadata:meta([ref(),{...r,sceneP1:r.sceneP2,sceneP2:r.sceneP1}])},'duplicate_calibration_reference');
 hold({calibrationMetadata:meta([{...ref(),referenceId:'same'},{...ref('r2',10,10),referenceId:'same'}])},'duplicate_calibration_reference');
});
test('bounds check includes calibration endpoints; absence of bounds is reported not invented',()=>{
 hold({points:rect(150,0)},'geometry_outside_scene');hold({scene:{width:50,height:200},points:rect(0,0,20,20)},'geometry_outside_scene');hold({scene:{width:0,height:200}},'invalid_scene_bounds');assert.equal(result({scene:undefined}).boundsChecked,false);
});
test('malformed and excessive geometry is bounded; marker counts cannot reuse one position',()=>{
 hold({points:[null]},'invalid_geometry');hold({points:new Array(3)},'invalid_geometry');hold({points:Array.from({length:MAX_RECOMPUTE_POINTS+1},(_,i)=>p(i,0))},'invalid_geometry');hold({type:'point',points:[p(1,1),p(1,1)]},'duplicate_point');
});
test('asymmetric crossing, nonadjacent touch and adjacent retrace are invalid closed boundaries',()=>{
 const invalid=[[p(0,0),p(100,80),p(100,0),p(0,100)],[p(0,0),p(100,0),p(100,100),p(50,0),p(0,100)],[p(0,0),p(100,0),p(50,0),p(100,100),p(0,100)]];
 for(const points of invalid){assert.ok(findSelfIntersection(vertices(points)));hold({points},'invalid_geometry_or_dimensions');}
});
test('native recompute is all-or-nothing when a valid row precedes an invalid row',()=>{
 const r=recompute([area('ok',rect()),area('bad',[p(0,0),p(100,80),p(100,0),p(0,100)])]);assert.equal(r.ok,false);assert.deepEqual(r.measurementUpdates,[]);assert.deepEqual(r.provenance,[]);
});
test('native recompute rejects duplicate ids and ambiguous line vertices',()=>{
 assert.equal(recompute([area('a',rect()),area('a',rect())]).ok,false);assert.equal(recompute([{id:'l',type:'line',value:1,points:[p(0,0),p(1,0),p(1,1)]}]).ok,false);
});
test('nonfinite results and absent source pitch cannot become successful updates',()=>{
 const depth=recompute([{id:'v',type:'volume_3d',value:1,points:rect(),entryInputs:{depth_m:Infinity}}]);assert.equal(depth.ok,false);
 const pitched=recompute([{id:'a',type:'area',value:100,points:[],entryInputs:{value_basis:'pitched',plan_value:50}}]);assert.equal(pitched.ok,false);assert.deepEqual(pitched.measurementUpdates,[]);
 const overflow=computeCalibrationRecompute({measurements:[area('a',rect())],roofAreas:[],oldScale:1,newCalibration:{...cal,scale:1e200}});assert.equal(overflow.ok,false);assert.deepEqual(overflow.measurementUpdates,[]);
});
test('independent geometry oracle: translated/reversed rectangular and concave outlines',()=>{
 let previousErrors=0;const start=performance.now();
 const old=(points:Point[])=>Math.abs(points.reduce((sum,a,i)=>{const b=points[(i+1)%points.length];return sum+a.x*b.y-b.x*a.y;},0))/2;
 for(let i=1;i<=1000;i++){
  const x=1e8+i*8,y=1e8-i*4,w=1+i%19,h=1+i%13;
  const points=rect(x,y,w,h);const expected=w*h;
  if(old(points)!==expected)previousErrors++;
  assert.equal(polygonArea(vertices(points)),expected);assert.equal(polygonArea(vertices([...points].reverse())),expected);assert.equal(windingSign(vertices(points)),1);
  const concave=[p(x,y),p(x+2*w,y),p(x+2*w,y+h),p(x+w,y+h),p(x+w,y+2*h),p(x,y+2*h)];assert.equal(polygonArea(vertices(concave)),3*w*h);assert.equal(findSelfIntersection(vertices(concave)),null);
 }
 assert.ok(previousErrors>0);console.log(`R6.5B translated-coordinate stress oracle: 1000 rectangle + 1000 concave cases; legacy rectangle mismatches ${previousErrors}; candidate 0; ${(performance.now()-start).toFixed(1)} ms`);
});
