/** Read-only native measurement evidence projection. Trusted caller resolves all
 * scope/revision fields, normalized raster bytes and geometry from canonical records.
 * Never accept an assistant assertion as authority. No approval or write operation. */
import {applyAffine,buildSourceToScene,distance,invertAffine,isPointInRaster} from './calibrationCoordinates';
import {decodeCalibrationMetadata} from './calibrationCodec';
import {convertToWorkingUnit} from './calibrationCandidates';
import {assessCalibrationRecovery,independentReferences,referenceInterval,scaleSensitivity,validRecoveryPolicy,type RecoveryPolicy} from './calibrationRecovery';
import {extractPlanReferences,type Box,type PlanEvidence,type PlanSource} from './planEvidence';
import {findSelfIntersection,polygonArea,verticesDistinct} from './precision/precisionGeometry';
import {ALL_SEMANTIC_KEYS,AI_COMPONENT_REGISTRY,type SemanticKey} from './aiComponentRegistry';
import {compareGeometryCoverage,type BoundGeometryEvidence,type GeometryCompleteness} from './geometryCompleteness';
import {compareComponentLines,type BoundComponentEvidence,type ComponentCompleteness,type ComponentIssue} from './componentCompleteness';
import type {AiScanData} from './applyAiResults';
import type {CalibrationImageDescriptor,Point,WorkingUnit} from './calibrationTypes';
export type ReviewFrame={quoteId:string;viewId:string;scene:CalibrationImageDescriptor;rasterSha256:string;calibrationRevision:string|null;scanRevision:string|null;geometryEvidenceRevision?:string|null;componentEvidenceRevision?:string|null};
export type BoundCalibration={frame:ReviewFrame;kind:'saved';metadata:unknown;policy?:RecoveryPolicy}|{frame:ReviewFrame;kind:'proposal';expectedPlan:PlanSource;evidence:PlanEvidence;policy:RecoveryPolicy};
export type BoundScan={frame:ReviewFrame;stage:'scan_outline'|'scan_classified'|'current_geometry';coordinateSpace:'native_scene'|'scan_canvas';canvas?:{width:number;height:number};data:Pick<AiScanData,'roof_areas'|'components'>};
export type ReviewReference={id:string;number:number;role:'used'|'proposed'|'alternative'|'unresolved';origin:string;label:string|null;distance:number;unit:string;sceneSpan:number;scale:number|null;sourceP1:Point;sourceP2:Point;sourceLabelCenter?:Point;scaleInterval?:{lo:number;hi:number};endpointWitnessIds?:readonly [string,string];segmentIds?:readonly string[];};
export type ReviewShape={id:string;label:string;kind:'outline'|SemanticKey;points:Point[];issues:string[]};
export type ReviewCalibration={status:'within_assumed_limits'|'needs_review'|'unknown'|'unavailable';mode:'saved'|'proposal'|null;reason:string;scale:number|null;unit:WorkingUnit|null;spreadPct:number|null;referenceRows:ReviewReference[];bounds:{linear:number;area:number}|null;policy:RecoveryPolicy|null;diagnostics:string[]};
export type MeasurementReview={state:'review';frame:ReviewFrame;calibration:ReviewCalibration;scan:{stage:BoundScan['stage']|null;shapes:ReviewShape[];issues:string[]};completeness:GeometryCompleteness;components?:ComponentCompleteness;writeAuthorized:false}|{state:'held';reason:string;writeAuthorized:false};
const validId=(x:unknown):x is string=>typeof x==='string'&&x.length>0&&x.length<=256;
const digest=(x:unknown)=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const eqNum=(a:number,b:number)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-6;
function validFrame(f:ReviewFrame):boolean{
 if(!f||!validId(f.quoteId)||!validId(f.viewId)||!digest(f.rasterSha256)||![f.calibrationRevision,f.scanRevision,f.geometryEvidenceRevision??null,f.componentEvidenceRevision??null].every(x=>x===null||validId(x)))return false;
 const s=f.scene;if(!s||!validId(s.pageId)||!validId(s.imageRevision)||!validId(s.frameKey)||s.coordinateFrame!=='takeoff-scene-v1'||s.geometryVersion!==1||![s.sourceWidth,s.sourceHeight].every(x=>Number.isSafeInteger(x)&&x>0&&x<=20000)||s.sourceWidth*s.sourceHeight>100_000_000)return false;
 const native=buildSourceToScene(s.sourceWidth,s.sourceHeight);
 return eqNum(s.sceneWidth,native.sceneWidth)&&eqNum(s.sceneHeight,native.sceneHeight)&&Array.isArray(s.sourceToScene)&&s.sourceToScene.length===6&&s.sourceToScene.every((v,i)=>eqNum(v,native.transform[i]));
}
function sameFrame(a:ReviewFrame,b:ReviewFrame):boolean{
 return validFrame(b)&&a.quoteId===b.quoteId&&a.viewId===b.viewId&&a.rasterSha256===b.rasterSha256&&a.scene.pageId===b.scene.pageId&&a.scene.imageRevision===b.scene.imageRevision&&a.scene.frameKey===b.scene.frameKey&&a.scene.sourceWidth===b.scene.sourceWidth&&a.scene.sourceHeight===b.scene.sourceHeight;
}
const blank=(reason:string):ReviewCalibration=>({status:'unavailable',mode:null,reason,scale:null,unit:null,spreadPct:null,referenceRows:[],bounds:null,policy:null,diagnostics:[]});
function calibration(frame:ReviewFrame,input:BoundCalibration|undefined):ReviewCalibration{
 if(!input)return blank('no_calibration_evidence');
 if(!sameFrame(frame,input.frame)||!frame.calibrationRevision||frame.calibrationRevision!==input.frame.calibrationRevision)return blank('stale_calibration_or_source');
 const s=frame.scene,inv=invertAffine(s.sourceToScene);
 const inScene=(p:Point)=>!!p&&isPointInRaster(p,s.sceneWidth,s.sceneHeight);
 const policy=input.policy&&validRecoveryPolicy(input.policy)?{...input.policy}:null;
 let refs: {id:string;sceneP1:Point;sceneP2:Point;confirmedDistance:number;confirmedUnit:import('./calibrationTypes').DistanceUnit;label?:string|null;origin:string;sourceLabelCenter?:Point;endpointWitnessIds?:readonly [string,string];segmentIds?:readonly string[]}[]=[];
 let selected:string[]=[],scale:number|null=null,unit:WorkingUnit|null=null,spread:number|null=null,bounds:ReviewCalibration['bounds']=null,status:ReviewCalibration['status']='unknown',reason='accuracy_not_established',diagnostics:string[]=[];
 if(input.kind==='proposal'){
  const p=input.expectedPlan;
  if(!p||!p.identity||p.identity.pageId!==s.pageId||p.identity.imageRevision!==s.imageRevision||p.identity.viewId!==frame.viewId||p.sourceWidth!==s.sourceWidth||p.sourceHeight!==s.sourceHeight)return blank('plan_binding_mismatch');
  const e=extractPlanReferences(p,input.evidence);if(e.state==='held')return blank(e.reason);
  refs=e.references.map(r=>({...r,origin:'vector_dimension_proposal'}));diagnostics=e.diagnostics.slice();unit=policy?.workingUnit??null;
  const r=assessCalibrationRecovery(e,input.policy);
  if(r.state==='candidate'){selected=r.referenceIds;scale=r.scale;unit=r.unit;bounds={linear:r.linearErrorBoundPct,area:r.areaErrorBoundPct};status='within_assumed_limits';reason='candidate_requires_review';}
  else {status='needs_review';reason=r.reason;}
 } else {
  const raw=input.metadata;
  if(!raw||typeof raw!=='object'||!('references' in raw)||!Array.isArray(raw.references)||raw.references.length<1||raw.references.length>3)return blank('current_versioned_calibration_required');
  const decoded=decodeCalibrationMetadata(raw);if(decoded.kind!=='v1'||decoded.metadata.imageRevision!==s.imageRevision)return blank('invalid_or_stale_saved_calibration');
  const cacheConflict=decoded.status==='needs_review';
  // A review may display the recomputed scale when ONLY caches disagree,
  // never when primitives were quarantined or the envelope is incomplete.
  if(decoded.metadata.references.length!==raw.references.length||cacheConflict&&(!decoded.diagnostics.length||decoded.diagnostics.some(d=>!d.endsWith(' - recomputed value used'))))return blank('invalid_or_stale_saved_calibration');
  diagnostics=decoded.diagnostics.slice();
  const stored=decoded.metadata.references;
  if(new Set(stored.filter(r=>r.referenceId!==null).map(r=>r.referenceId)).size!==stored.filter(r=>r.referenceId!==null).length)return blank('duplicate_calibration_reference');
  refs=stored.map(r=>({...r,label:r.originalLabelText,origin:r.source}));
  if(new Set(refs.map(r=>r.id)).size!==refs.length||new Set(refs.map(r=>[JSON.stringify(r.sceneP1),JSON.stringify(r.sceneP2)].sort().join(':'))).size!==refs.length)return blank('duplicate_calibration_reference');
  selected=refs.map(r=>r.id);scale=decoded.effective.scale;unit=decoded.effective.unit;spread=decoded.effective.scaleRangePct;
  if(cacheConflict){status='needs_review';reason='saved_cache_conflict';}
  else if(decoded.effective.disagreementWarning){status='needs_review';reason='conflicting_saved_references';}
  else if(policy&&policy.workingUnit===unit){
   const intervals=refs.map(r=>referenceInterval(r,policy));
   if(intervals.every(x=>x!==null)){
    const valid=intervals.filter(x=>x!==null);
    bounds=scaleSensitivity(valid,scale);
    const independent=refs.some((a,i)=>refs.slice(i+1).some(b=>independentReferences(a,b,policy.endpointErrorPx)));
    if(Math.max(...valid.map(x=>x.lo))>Math.min(...valid.map(x=>x.hi))){status='needs_review';reason='inconsistent_scale_intervals';}
    else if(!independent){status='needs_review';reason='independent_direction_not_established';}
    else if(!bounds||bounds.linear>policy.maxLinearErrorPct||bounds.area>policy.maxAreaErrorPct){status='needs_review';reason='accuracy_budget_exceeded';}
    else {status='within_assumed_limits';reason='saved_scale_meets_assumed_limits';}
   }else {status='needs_review';reason='invalid_reference_interval';}
  }
 }
 if(refs.length>64||refs.some(r=>!inScene(r.sceneP1)||!inScene(r.sceneP2)||distance(r.sceneP1,r.sceneP2)<=0))return blank('invalid_reference_geometry');
 const rows=refs.map((r,i):ReviewReference=>{const span=distance(r.sceneP1,r.sceneP2);const interval=policy&&policy.workingUnit===unit?referenceInterval(r,policy):null;return {id:r.id,number:i+1,role:input.kind==='saved'?'used':selected.includes(r.id)?'proposed':selected.length?'alternative':'unresolved',origin:r.origin,label:r.label??null,distance:r.confirmedDistance,unit:r.confirmedUnit,sceneSpan:span,scale:unit?convertToWorkingUnit(r.confirmedDistance,r.confirmedUnit,unit)/span:null,sourceP1:applyAffine(inv,r.sceneP1),sourceP2:applyAffine(inv,r.sceneP2),...(r.sourceLabelCenter?{sourceLabelCenter:{...r.sourceLabelCenter}}:{}),...(r.endpointWitnessIds?{endpointWitnessIds:[...r.endpointWitnessIds] as [string,string]}:{}),...(r.segmentIds?{segmentIds:[...r.segmentIds]}:{}),...(interval?{scaleInterval:{lo:interval.lo,hi:interval.hi}}:{})};});
 if(spread===null&&rows.length&&rows.every(r=>r.scale!==null)){const scales=rows.map(r=>r.scale!);spread=100*(Math.max(...scales)-Math.min(...scales))/(scales.reduce((a,b)=>a+b,0)/scales.length);}
 return {status,mode:input.kind,reason,scale,unit,spreadPct:spread,referenceRows:rows,bounds,policy,diagnostics};
}
function scan(frame:ReviewFrame,input:BoundScan|undefined):Extract<MeasurementReview,{state:'review'}>['scan']{
 const empty=(issue:string)=>({stage:null,shapes:[],issues:[issue]});
 if(!input)return empty('no_scan_evidence');
 if(!sameFrame(frame,input.frame)||!frame.scanRevision||frame.scanRevision!==input.frame.scanRevision)return empty('stale_scan_or_source');
 if(!['scan_outline','scan_classified','current_geometry'].includes(input.stage))return empty('unknown_scan_stage');
 const s=frame.scene;let map=invertAffine(s.sourceToScene),w=s.sceneWidth,h=s.sceneHeight;
 if(input.coordinateSpace==='scan_canvas'){
  // The raw Scan Assist route emits independently scaled rounded canvas pixels.
  // Do not pretend they were already in the uniform native calibration scene.
  w=input.canvas?.width??0;h=input.canvas?.height??0;
  if(w!==Math.round(s.sceneWidth)||h!==Math.round(s.sceneHeight)||w<=0||h<=0||input.stage==='current_geometry')return empty('scan_canvas_mapping_mismatch');
  map=[s.sourceWidth/w,0,0,s.sourceHeight/h,0,0];
 }else if(input.coordinateSpace!=='native_scene')return empty('unknown_scan_coordinate_space');
 const data=input.data;if(!data||!Array.isArray(data.roof_areas)||data.roof_areas.length>128||!data.components||ALL_SEMANTIC_KEYS.some(k=>!Array.isArray(data.components[k]))||Object.keys(data.components).some(k=>!ALL_SEMANTIC_KEYS.includes(k as SemanticKey)))return empty('invalid_scan_payload');
 const count=data.roof_areas.length+ALL_SEMANTIC_KEYS.reduce((n,k)=>n+data.components[k].length,0);if(count>1000)return empty('scan_review_budget_exceeded');
 const shapes:ReviewShape[]=[],issues:string[]=[];let total=0,topologyBudget=0;
 function add(id:string,label:string,kind:ReviewShape['kind'],raw:unknown){
  if(!Array.isArray(raw)||raw.length>2048||!Array.from(raw).every(p=>p&&typeof p==='object'&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&isPointInRaster(p,w,h))){issues.push(`${label}: invalid or out-of-frame points (not drawn)`);return;}
  total+=raw.length;topologyBudget+=kind==='outline'?raw.length**2:0;
  if(total>20000||topologyBudget>5_000_000)return;
  const points=(raw as Point[]).map(p=>applyAffine(map,p)),flags:string[]=[];
  if(kind==='outline'){
   const v=points.map((point,i)=>({id:String(i),point}));if(v.length<3||!verticesDistinct(v)||polygonArea(v)<=1e-6||findSelfIntersection(v))flags.push('invalid outline topology');
  }else if(points.length<2||points.some((p,i)=>i>0&&distance(p,points[i-1])<=1e-6))flags.push('invalid line geometry');
  if(kind==='uncertain')flags.push('unclassified line');
  shapes.push({id,label,kind,points,issues:flags});
 }
 Array.from(data.roof_areas).forEach((a,i)=>add(`outline-${i}`,typeof a?.name==='string'&&a.name.trim()?a.name.slice(0,120):`Roof ${i+1}`,'outline',a?.points));
 for(const k of ALL_SEMANTIC_KEYS)Array.from(data.components[k]).forEach((l,i)=>add(`${k}-${i}`,`${AI_COMPONENT_REGISTRY[k].displayName} ${i+1}`,k,l?.points));
 if(total>20000||topologyBudget>5_000_000)return empty('scan_review_budget_exceeded');
 if(!shapes.some(s=>s.kind==='outline'))issues.push('No reviewable roof outline');
 if(input.stage==='scan_outline'){issues.push('Outline stage only; components have not been verified');if(shapes.some(s=>s.kind!=='outline'))issues.push('Unexpected component data in outline-only stage');}
 return {stage:input.stage,shapes,issues};
}
export function buildMeasurementReview(frame:ReviewFrame,input:{calibration?:BoundCalibration;scan?:BoundScan;geometryEvidence?:BoundGeometryEvidence;componentEvidence?:BoundComponentEvidence}):MeasurementReview{
 if(!validFrame(frame))return {state:'held',reason:'invalid_review_frame',writeAuthorized:false};
 const projected=scan(frame,input.scan);
 const completeness:GeometryCompleteness=!projected.stage||projected.issues.some(x=>x.includes('not drawn'))?{state:'unavailable',reason:'scan_evidence_missing_or_invalid',writeAuthorized:false}:compareGeometryCoverage(frame,projected.shapes.filter(s=>s.kind==='outline'),input.geometryEvidence);
 return {state:'review',frame:{...frame,scene:{...frame.scene,sourceToScene:[...frame.scene.sourceToScene]}},calibration:calibration(frame,input.calibration),scan:projected,completeness,components:!projected.stage||projected.stage==='scan_outline'||projected.issues.some(x=>x.includes('not drawn'))?{state:'unavailable',reason:'classified_scan_required',writeAuthorized:false}:compareComponentLines(frame,projected.shapes,input.componentEvidence),writeAuthorized:false};
}
/** Zoom both original and marked views to precisely the same source extent. */
export function referenceReviewBox(review:Extract<MeasurementReview,{state:'review'}>,id:string|null):Box{
 const {sourceWidth:w,sourceHeight:h}=review.frame.scene;const r=review.calibration.referenceRows.find(r=>r.id===id);if(!r)return {x:0,y:0,width:w,height:h};
 const points=[r.sourceP1,r.sourceP2,...(r.sourceLabelCenter?[r.sourceLabelCenter]:[])];const pad=Math.max(24,distance(r.sourceP1,r.sourceP2)*0.12);
 const x=Math.max(0,Math.min(...points.map(p=>p.x))-pad),y=Math.max(0,Math.min(...points.map(p=>p.y))-pad);return {x,y,width:Math.min(w,Math.max(...points.map(p=>p.x))+pad)-x,height:Math.min(h,Math.max(...points.map(p=>p.y))+pad)-y};
}
/** Both comparison panes use one focus extent, never crop each independently. */
export function coverageReviewBox(review:Extract<MeasurementReview,{state:'review'}>,kind:import('./geometryCompleteness').CoverageKind|null):Box{
 const {sourceWidth:w,sourceHeight:h}=review.frame.scene,coverage=review.completeness;
 if(!kind||coverage.state!=='compared')return {x:0,y:0,width:w,height:h};
 const points=kind==='opening'?coverage.regions.filter(r=>r.role==='opening').flatMap(r=>r.points):coverage.cells.filter(c=>c.kind===kind).flatMap(c=>c.points);
 if(!points.length)return {x:0,y:0,width:w,height:h};
 let minX=w,minY=h,maxX=0,maxY=0;for(const p of points){minX=Math.min(minX,p.x);maxX=Math.max(maxX,p.x);minY=Math.min(minY,p.y);maxY=Math.max(maxY,p.y);}
 const pad=Math.max(24,0.12*Math.max(maxX-minX,maxY-minY)),x=Math.max(0,minX-pad),y=Math.max(0,minY-pad);
 return {x,y,width:Math.min(w,maxX+pad)-x,height:Math.min(h,maxY+pad)-y};
}
/** Conditional plan-view area only, from the SAVED calibration and native
 * source-to-scene scale. Never price a candidate or treat as approved quantity. */
export function conditionalCoverageArea(review:Extract<MeasurementReview,{state:'review'}>,areaPx2:number):{area:number;unit:'m²'|'ft²';sensitivityPct:number}|null{
 const c=review.calibration;
 if(c.mode!=='saved'||c.status!=='within_assumed_limits'||!c.bounds||!c.unit||!c.scale||!Number.isFinite(areaPx2)||areaPx2<0)return null;
 const area=areaPx2*(review.frame.scene.sourceToScene[0]*c.scale)**2;
 return Number.isFinite(area)?{area,unit:c.unit==='meters'?'m²':'ft²',sensitivityPct:c.bounds.area}:null;
}

/** Focus on component discrepancy in the original source coordinate system. */
export function componentReviewBox(review:Extract<MeasurementReview,{state:'review'}>,issue:ComponentIssue|null):Box{
 const {sourceWidth:w,sourceHeight:h}=review.frame.scene;const c=review.components;
 if(!issue||c?.state!=='compared')return {x:0,y:0,width:w,height:h};
 const points=c.regions.filter(r=>r.issue===issue).flatMap(r=>r.points);if(!points.length)return {x:0,y:0,width:w,height:h};
 const x0=Math.min(...points.map(p=>p.x)),y0=Math.min(...points.map(p=>p.y)),x1=Math.max(...points.map(p=>p.x)),y1=Math.max(...points.map(p=>p.y));const pad=Math.max(24,.12*Math.max(x1-x0,y1-y0)),x=Math.max(0,x0-pad),y=Math.max(0,y0-pad);return {x,y,width:Math.min(w,x1+pad)-x,height:Math.min(h,y1+pad)-y};
}
/** Projected plan length only. A hip/valley/roof-slope actual length requires separate 3D evidence. */
export function conditionalComponentLength(review:Extract<MeasurementReview,{state:'review'}>,px:number):{length:number;unit:'m'|'ft';sensitivityPct:number}|null{
 const c=review.calibration;if(c.mode!=='saved'||c.status!=='within_assumed_limits'||!c.bounds||!c.unit||!c.scale||!Number.isFinite(px)||px<0)return null;
 const length=px*review.frame.scene.sourceToScene[0]*c.scale;return Number.isFinite(length)?{length,unit:c.unit==='meters'?'m':'ft',sensitivityPct:c.bounds.linear}:null;
}
