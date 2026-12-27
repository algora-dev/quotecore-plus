/** Read-only targeting for a failed roof-plane join. Model results are kept
 * beside the original interpretation and never establish a native plane. */
import type {State} from './core';
import type {JunctionEvidence,JunctionTarget} from './junction-evidence';
import {currentPageScan,currentPageAttempts} from './page-image-binding';
import {retainedPitchPlans} from './pitch-support-pages';
import type {RoofReviewView} from '../structured-geometry/roof-review-view';

export type SavedJunctionEvidence={key:string;requestId:string;at:string;evidence:JunctionEvidence};
export type JunctionReviewTarget={target:JunctionTarget;groupId:string;canIsolate:boolean;key:string};
export const JUNCTION_REVIEW_LIMIT=6;

export function junctionReviewTargets(state:State,view:RoofReviewView):JunctionReviewTarget[]{
 const scan=currentPageScan(state),plan=state.plan;
 if(view.method!=='image-scan'||!scan||!plan||view.sourceHash!==scan.sourceHash||view.page!==plan.page)return [];
 return view.groups.flatMap(group=>{
  if(group.document||group.preview||!group.diagnostics?.toleranceMm)return [];
  const toleranceMm=group.diagnostics.toleranceMm;
  const gaps=group.diagnostics.failedJoins.filter(join=>join.residualMm>toleranceMm);
  const edgeIds=[...new Set(gaps.map(join=>join.edgeId))];
  return edgeIds.flatMap(edgeId=>{
   const edge=view.edges.find(item=>item.id===edgeId&&/^scan-edge-\d+$/.test(item.id));
   if(!edge)return []; // An inferred seam without a source stroke has no mark to send.
   const fits=gaps.filter(join=>join.edgeId===edgeId);
   const ids=[...new Set(fits.flatMap(join=>join.faceIds))].sort();
   const common=ids.filter(id=>fits.every(join=>join.faceIds.includes(id)));
   const canIsolate=gaps.length>1&&common.length===1&&gaps.every(join=>join.faceIds.includes(common[0]));
   const effectiveFaces=ids.flatMap(id=>{
    const face=view.faces.find(item=>item.id===id&&!item.excluded);
    return face?[{id,name:face.label,pitch:face.pitch,points:face.ring.map(([x,y])=>({x,y:-y}))}]:[];
   });
   if(effectiveFaces.length!==ids.length||ids.length<2)return [];
   const faceId=canIsolate?common[0]:ids[0];
   const boundary={a:{x:edge.a[0],y:-edge.a[1]},b:{x:edge.b[0],y:-edge.b[1]},kind:edge.kind};
   const target:JunctionTarget={edgeId,faceId,adjacentFaceIds:ids.filter(id=>id!==faceId),fits,toleranceMm,effectiveFaces,boundary};
   const key=JSON.stringify([scan.requestId,plan.hash,edgeId,faceId,ids,
    effectiveFaces.map(face=>[face.id,face.pitch,face.points.map(p=>[p.x,p.y])]),
    state.imagePitchCorrection?.version??0,state.scanCalibration?.version??0,
    state.calibration?.points.map(p=>[p.x,p.y]),state.calibration?.metres,
    retainedPitchPlans(state).map(frame=>[frame.page,frame.hash]),boundary.kind,boundary.a.x,boundary.a.y,boundary.b.x,boundary.b.y]);
   return [{target,groupId:group.id,canIsolate,key}];
  });
 }).sort((a,b)=>Math.max(...(b.target.fits??[]).map(join=>join.residualMm))-Math.max(...(a.target.fits??[]).map(join=>join.residualMm))).slice(0,JUNCTION_REVIEW_LIMIT);
}

export function savedJunctionEvidence(state:State,review:JunctionReviewTarget){
 const scan=currentPageScan(state),plan=state.plan;
 if(!scan||!plan)return undefined;
 const receipt=currentPageAttempts(state).find(attempt=>attempt.scan?.requestId===scan.requestId)
  ?.junctionReviews?.find(item=>item.key===review.key);
 if(!receipt)return undefined;
 const frames=[plan,...retainedPitchPlans(state)],evidence=receipt.evidence;
 return evidence.sourceHash===scan.sourceHash&&evidence.scanId===scan.requestId&&evidence.imageHash===plan.hash&&evidence.page===plan.page&&
  evidence.marks.every(mark=>frames.some(frame=>frame.page===mark.page&&frame.hash===mark.imageHash))?receipt:undefined;
}
