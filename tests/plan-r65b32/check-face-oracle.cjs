// Independent Cartesian elevation calculation, not the native surface matrix.
const assert=require('node:assert/strict'),path=require('node:path');
const dir=path.resolve(process.argv[2]);
const {measureReviewedFaceGeometry,faceQuantityRevision}=require(path.join(dir,'faceQuantityReview.js'));
const {confirmReviewedFace}=require(path.join(dir,'offcuts/core/directions.js'));
const {buildSourceToScene}=require(path.join(dir,'calibrationCoordinates.js'));
const {buildMeasurementReview}=require(path.join(dir,'measurementReview.js'));
const map=buildSourceToScene(1000,800),frame={quoteId:'q',viewId:'v',rasterSha256:'a'.repeat(64),calibrationRevision:'c',scanRevision:'s',scene:{pageId:'p',imageRevision:'i',frameKey:'f',sourceWidth:1000,sourceHeight:800,sceneWidth:map.sceneWidth,sceneHeight:map.sceneHeight,sourceToScene:map.transform,coordinateFrame:'takeoff-scene-v1',geometryVersion:1}};
const review=buildMeasurementReview(frame,{});assert.equal(review.state,'review');review.calibration={...review.calibration,mode:'saved',status:'within_assumed_limits',unit:'meters',scale:.01,bounds:{linear:1,area:2}};
const roof={schemaVersion:1,quoteId:'q',pageId:'p',areaScopeId:'roof',imageRevision:'i',sceneWidth:1000,sceneHeight:800,mmPerSceneUnit:10,calibrationConfirmed:true,outlines:[],edges:[],sourceRevision:'current'};
let checks=0,max=0;const start=performance.now();
function check(a,b){const e=Math.abs(a-b);assert.ok(e<1e-8,`${a} != ${b}`);max=Math.max(max,e);checks++;}
for(let i=0;i<1000;i++){
 const w=20+(i*37)%400,h=20+(i*71)%500,pitch=(i*17)%85,theta=(i*31%360)*Math.PI/180,flow={x:Math.cos(theta),y:Math.sin(theta)};
 const polygon=[{x:100,y:100},{x:100+w,y:100},{x:100+w,y:100+h}];if(i%2)polygon.reverse();
 const face=confirmReviewedFace({id:'face',name:'Face',polygon,boundary:[],flow,pitchDeg:pitch,lap:1,lapLocked:false,laneOffsetMm:0,confirmed:false,provenance:'manual'});
 const binding={sourceRevision:'current',faceRevision:faceQuantityRevision(face),pitchEvidenceRevision:'verified',pitchDeg:pitch,areaScopeId:'roof',calibrationRevision:'c',scanRevision:'s',viewId:'v'};
 const r=measureReviewedFaceGeometry(review,roof,face,binding);assert.equal(r.state,'candidate',r.reason);
 // Lift each vertex using independently computed Cartesian height, and use a
 // cross product of 3D edge vectors for triangle area.
 const xyz=polygon.map(p=>[p.x/100,p.y/100,(p.x*flow.x+p.y*flow.y)/100*Math.tan(pitch*Math.PI/180)]);
 const sub=(a,b)=>a.map((x,i)=>x-b[i]);const u=sub(xyz[1],xyz[0]),v=sub(xyz[2],xyz[0]);
 const cross=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];
 check(r.planAreaM2,w*h/20000);check(r.surfaceAreaM2,Math.hypot(...cross)/2);
 for(let j=0;j<3;j++){const k=(j+1)%3;check(r.edges[j].surfaceM,Math.hypot(...sub(xyz[k],xyz[j])));}
}
console.log(`Independent Cartesian face oracle: 1000 cases, ${checks} scalar checks passed; max absolute discrepancy ${max.toExponential(4)} (m or m²); candidate + oracle evaluation ${(performance.now()-start).toFixed(1)} ms`);
