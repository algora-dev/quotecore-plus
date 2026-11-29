import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildSourceToScene} from '../../app/lib/takeoff/calibrationCoordinates';
import {buildMeasurementReview,type ReviewFrame} from '../../app/lib/takeoff/measurementReview';
import {confirmReviewedFace} from '../../app/lib/takeoff/offcuts/core/directions';
import {faceQuantityRevision,measureReviewedFaceGeometry,type FaceQuantityBinding} from '../../app/lib/takeoff/faceQuantityReview';
import type {RoofInput,RoofFace} from '../../app/lib/takeoff/offcuts/core/types';
const p=(x:number,y:number)=>({x,y});
const close=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`);
function fixture(polygon=[p(100,100),p(400,100),p(400,500),p(100,500)],pitch=30,flow=p(0,1)){
 const m=buildSourceToScene(1000,800),f:ReviewFrame={quoteId:'q',viewId:'v',rasterSha256:'a'.repeat(64),calibrationRevision:'c',scanRevision:'s',scene:{pageId:'p',imageRevision:'i',frameKey:'f',sourceWidth:1000,sourceHeight:800,sceneWidth:m.sceneWidth,sceneHeight:m.sceneHeight,sourceToScene:m.transform,coordinateFrame:'takeoff-scene-v1',geometryVersion:1}};
 const review=buildMeasurementReview(f,{});if(review.state!=='review')throw Error(review.reason);
 // Here the saved calibration projection is a deliberately independent test
 // fixture. Real source decoding is covered by B1/B22 suites.
 review.calibration={...review.calibration,mode:'saved',status:'within_assumed_limits',unit:'meters',scale:.01,bounds:{linear:1,area:2}};
 const roof:RoofInput={schemaVersion:1,quoteId:'q',pageId:'p',areaScopeId:'roof',imageRevision:'i',sceneWidth:1000,sceneHeight:800,mmPerSceneUnit:10,calibrationConfirmed:true,outlines:[],edges:[],sourceRevision:'current'};
 const face:RoofFace=confirmReviewedFace({id:'face',name:'Face',polygon,boundary:[],flow,pitchDeg:pitch,lap:1,lapLocked:false,laneOffsetMm:0,confirmed:false,provenance:'manual'});
 const binding:FaceQuantityBinding={sourceRevision:'current',faceRevision:faceQuantityRevision(face),pitchEvidenceRevision:'pitch-verified',pitchDeg:pitch,areaScopeId:'roof',calibrationRevision:'c',scanRevision:'s',viewId:'v'};return {review,roof,face,binding};
}
function run(x:ReturnType<typeof fixture>){return measureReviewedFaceGeometry(x.review,x.roof,x.face,x.binding);}
function ok(x:ReturnType<typeof fixture>){const r=run(x);if(r.state!=='candidate')throw Error(r.reason);return r;}
test('flat-across and full-slope edges use actual direction; plan and surface areas remain distinct',()=>{const r=ok(fixture());close(r.planAreaM2,12);close(r.surfaceAreaM2,12/Math.cos(Math.PI/6));close(r.edges[0].surfaceM,3);close(r.edges[1].surfaceM,4/Math.cos(Math.PI/6));assert.equal(r.wholeRoofComplete,false);assert.equal(r.writeAuthorized,false);});
test('non-45-degree diagonal length is correct by independent 3D Pythagoras, not generic hip factor',()=>{const r=ok(fixture([p(100,100),p(400,500),p(100,500)],45));close(r.edges[0].planM,5);close(r.edges[0].surfaceM,Math.sqrt(3**2+4**2+4**2));close(r.planAreaM2,6);close(r.surfaceAreaM2,6*Math.SQRT2);});
test('native face quantities retain imperial calibration conversion and a horizontal roof',()=>{const x=fixture(undefined,0);x.review.calibration.unit='feet';x.review.calibration.scale=1/30.48;const r=ok(x);close(r.surfaceAreaM2,12);close(r.edges[1].surfaceM,4);});
test('pitch change invalidates independently bound face even if old direction approval is unchanged',()=>{const x=fixture();x.face.pitchDeg=40;x.binding.pitchDeg=40;assert.equal(run(x).state,'held');});
test('stale source, unapproved direction, wrong native scale, proposed calibration, missing pitch are held',()=>{const mutations:((x:ReturnType<typeof fixture>)=>void)[]=[x=>{x.roof.sourceRevision='old';},x=>{x.face.flow=p(1,0);x.binding.faceRevision=faceQuantityRevision(x.face);},x=>{x.roof.mmPerSceneUnit=11;},x=>{x.review.calibration.mode='proposal';},x=>{x.binding.pitchEvidenceRevision='';},x=>{x.face.pitchDeg=90;x.binding.pitchDeg=90;x.binding.faceRevision=faceQuantityRevision(x.face);},x=>{x.roof.areaScopeId='other';},x=>{x.binding.calibrationRevision='old';},x=>{x.binding.scanRevision='old';}];for(const change of mutations){const x=fixture();change(x);assert.equal(run(x).state,'held');}});
