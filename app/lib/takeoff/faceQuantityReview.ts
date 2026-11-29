/** Candidate geometry quantities for one reviewed planar face. Reuse the native
 * cut-plan surface transform; never infer pitch or apply a fixed hip factor.
 * These are conditional gross face and per-face boundary quantities, not a
 * whole-roof total, opening deduction, shared-edge total, material schedule,
 * or approved commercial measurement. The authorized loader must supply all
 * revision and pitch evidence, not the assistant. */
import {frameFor,sceneToSurface} from './offcuts/core/material';
import {directionApproved} from './offcuts/core/directions';
import {canonicalFingerprint,validateRing} from './offcuts/core/math';
import type {RoofFace,RoofInput} from './offcuts/core/types';
import {polygonArea,verticesDistinct,findSelfIntersection} from './precision/precisionGeometry';
import {isPointInRaster} from './calibrationCoordinates';
import type {MeasurementReview} from './measurementReview';
export type FaceQuantityBinding={sourceRevision:string;faceRevision:string;pitchEvidenceRevision:string;pitchDeg:number;areaScopeId:string|null;calibrationRevision:string;scanRevision:string;viewId:string};
export function faceQuantityRevision(face:RoofFace):string{
 // Native change detector only, not authentication. Pitch changes must also
 // invalidate this quantity even though directionApproval is unchanged.
 return canonicalFingerprint([face.id,face.polygon,face.flow,face.pitchDeg,face.directionApproval,face.confirmed]);
}
type Result={state:'held';reason:string;writeAuthorized:false}|{state:'candidate';faceId:string;sourceRevision:string;faceRevision:string;pitchEvidenceRevision:string;pitchDeg:number;planAreaM2:number;surfaceAreaM2:number;edges:{index:number;planM:number;surfaceM:number}[];calibrationSensitivityPct:{linear:number;area:number};writeAuthorized:false;wholeRoofComplete:false};
const held=(reason:string):Result=>({state:'held',reason,writeAuthorized:false});
export function measureReviewedFaceGeometry(review:MeasurementReview,roof:RoofInput,face:RoofFace,binding:FaceQuantityBinding):Result{
 if(review.state!=='review')return held('current_measurement_review_required');
 const f=review.frame,c=review.calibration,s=f.scene;
 if(c.mode!=='saved'||c.status!=='within_assumed_limits'||!c.bounds||!c.scale||!['meters','feet'].includes(c.unit??'')||!Number.isFinite(c.scale)||c.scale<=0||![c.bounds.linear,c.bounds.area].every(x=>Number.isFinite(x)&&x>=0))return held('saved_scale_accuracy_not_established');
 if(!roof||!face||!binding||roof.quoteId!==f.quoteId||roof.pageId!==s.pageId||roof.imageRevision!==s.imageRevision||roof.sceneWidth!==s.sceneWidth||roof.sceneHeight!==s.sceneHeight||!binding.sourceRevision||roof.sourceRevision!==binding.sourceRevision||roof.areaScopeId!==binding.areaScopeId||!f.calibrationRevision||!f.scanRevision||binding.calibrationRevision!==f.calibrationRevision||binding.scanRevision!==f.scanRevision||binding.viewId!==f.viewId)return held('stale_face_source');
 const mm=c.scale*(c.unit==='meters'?1000:304.8);
 if(!roof.calibrationConfirmed||!Number.isFinite(roof.mmPerSceneUnit)||Math.abs(roof.mmPerSceneUnit-mm)>Math.max(1e-9,mm*1e-10))return held('native_face_calibration_mismatch');
 if(typeof binding.pitchEvidenceRevision!=='string'||!binding.pitchEvidenceRevision||typeof face.pitchDeg!=='number'||!Number.isFinite(face.pitchDeg)||face.pitchDeg<0||face.pitchDeg>=90||binding.pitchDeg!==face.pitchDeg)return held('current_independent_pitch_evidence_required');
 if(!Array.isArray(face.polygon)||face.polygon.length<3||face.polygon.length>256||!Array.from(face.polygon).every(p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&isPointInRaster(p,s.sceneWidth,s.sceneHeight)))return held('invalid_face_geometry');
 if(binding.faceRevision!==faceQuantityRevision(face))return held('stale_face_geometry_or_pitch');
 const verts=face.polygon.map((point,i)=>({id:String(i),point}));
 if(!verticesDistinct(verts)||findSelfIntersection(verts)||validateRing(face.polygon)||!directionApproved(face))return held('reviewed_face_and_direction_required');
 try{
  const native=frameFor(face,roof),surface=face.polygon.map(p=>sceneToSurface(p,native));
  const planAreaM2=polygonArea(verts)*mm**2/1e6,surfaceAreaM2=polygonArea(surface.map((point,i)=>({id:String(i),point})))/1e6;
  const expected=planAreaM2/native.pitchCos;
  if(!Number.isFinite(planAreaM2)||planAreaM2<=0||!Number.isFinite(surfaceAreaM2)||Math.abs(surfaceAreaM2-expected)>Math.max(1e-9,expected*1e-9))return held('face_area_reconciliation_failed');
  const edges=face.polygon.map((p,i)=>{const j=(i+1)%face.polygon.length,q=face.polygon[j],a=surface[i],b=surface[j];return {index:i,planM:Math.hypot(q.x-p.x,q.y-p.y)*mm/1000,surfaceM:Math.hypot(b.x-a.x,b.y-a.y)/1000};});
  if(edges.some(e=>!Number.isFinite(e.surfaceM)||!Number.isFinite(e.planM)||e.planM<=0||e.surfaceM+1e-9<e.planM))return held('face_length_reconciliation_failed');
  return {state:'candidate',faceId:face.id,sourceRevision:binding.sourceRevision,faceRevision:binding.faceRevision,pitchEvidenceRevision:binding.pitchEvidenceRevision,pitchDeg:face.pitchDeg,planAreaM2,surfaceAreaM2,edges,calibrationSensitivityPct:{...c.bounds},writeAuthorized:false,wholeRoofComplete:false};
 }catch{return held('native_face_projection_failed');}
}
