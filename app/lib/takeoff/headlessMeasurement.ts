/** Read-only native takeoff measurement candidate. Scene geometry and calibration
 * must come from an authorized current page, not model-supplied authority.
 * Uses the same recompute path as desktop/mobile recalibration. No persistence. */
import {decodeCalibrationMetadata} from './calibrationCodec';
import {computeCalibrationRecompute, MAX_RECOMPUTE_POINTS} from './calibrationRecompute';
import {isPointInRaster} from './calibrationCoordinates';
import {verticesDistinct} from './precision/precisionGeometry';
import type {Point} from './calibrationTypes';
export type MeasurementRequest={imageRevision:string;calibrationMetadata:unknown;type:'area'|'line'|'point'|'multi_lineal'|'volume_3d'|'length_x_height_freestyle'|'multi_lineal_lxh_freestyle';points:unknown;entryInputs?:{depth_m?:number;height_m?:number};scene?:{width:number;height:number}};
export type MeasurementCandidate={state:'candidate';value:number;unit:'m'|'ft'|'m2'|'ft2'|'m3'|'each';basis:'plan'|'actual'|'count';referenceIds:string[];scaleRangePct:number;boundsChecked:boolean;writeAuthorized:false}|{state:'held';reason:string;writeAuthorized:false};
const held=(reason:string):MeasurementCandidate=>({state:'held',reason,writeAuthorized:false});
export function measureCurrentGeometry(req:MeasurementRequest):MeasurementCandidate {
  if (!req.imageRevision) return held('image_revision_required');
  const raw=req.calibrationMetadata;
  // Reject over-cap input before the codec scans arbitrary collections.
  if (!raw || typeof raw!=='object' || !('references' in raw) || !Array.isArray(raw.references) || raw.references.length<1 || raw.references.length>3) return held('current_calibration_required');
  const cal=decodeCalibrationMetadata(raw);
  if(cal.kind!=='v1'||cal.status!=='valid') return held('current_calibration_required');
  if(cal.metadata.imageRevision!==req.imageRevision) return held('stale_image_revision');
  if(cal.effective.disagreementWarning) return held('conflicting_calibration');
  const refs=cal.metadata.references;
  const spanKey=(a:Point,b:Point)=>[JSON.stringify([a.x,a.y]),JSON.stringify([b.x,b.y])].sort().join(':');
  if(new Set(refs.map(r=>r.id)).size!==refs.length || new Set(refs.map(r=>spanKey(r.sceneP1,r.sceneP2))).size!==refs.length || new Set(refs.filter(r=>r.referenceId!==null).map(r=>r.referenceId)).size!==refs.filter(r=>r.referenceId!==null).length) return held('duplicate_calibration_reference');
  if(!Array.isArray(req.points)||!req.points.length||req.points.length>MAX_RECOMPUTE_POINTS||!Array.from(req.points).every(p=>p!==null&&typeof p==='object'&&Number.isFinite(p.x)&&Number.isFinite(p.y))) return held('invalid_geometry');
  const points=req.points as Point[];
  if(req.scene){const {width,height}=req.scene;
    if(!Number.isFinite(width)||!Number.isFinite(height)||width<=0||height<=0) return held('invalid_scene_bounds');
    if([...points,...refs.flatMap(r=>[r.sceneP1,r.sceneP2])].some(p=>!isPointInRaster(p,width,height))) return held('geometry_outside_scene');
  }
  // Runtime boundary: do not pass arbitrary model/row metadata into the
  // native derived/offcut branches. Only the dimension for the selected tool.
  const supplied=req.entryInputs;
  let dimensions:{depth_m?:number;height_m?:number}|undefined;
  if(req.type==='volume_3d'){
    if(!supplied||Object.keys(supplied).some(k=>k!=='depth_m')||typeof supplied.depth_m!=='number'||!Number.isFinite(supplied.depth_m)||supplied.depth_m<=0) return held('invalid_geometry_or_dimensions');
    dimensions={depth_m:supplied.depth_m};
  } else if(req.type==='length_x_height_freestyle'||req.type==='multi_lineal_lxh_freestyle'){
    if(!supplied||Object.keys(supplied).some(k=>k!=='height_m')||typeof supplied.height_m!=='number'||!Number.isFinite(supplied.height_m)||supplied.height_m<=0) return held('invalid_geometry_or_dimensions');
    dimensions={height_m:supplied.height_m};
  } else if(supplied!==undefined) return held('unsupported_entry_inputs');
  let value:number;let unit:Extract<MeasurementCandidate,{state:'candidate'}>['unit'];let basis:Extract<MeasurementCandidate,{state:'candidate'}>['basis'];
  if(req.type==='point'){
    if(!verticesDistinct(points.map((point,i)=>({point,id:String(i)})))) return held('duplicate_point');
    value=points.length;unit='each';basis='count';
  } else {
    const result=computeCalibrationRecompute({measurements:[{id:'candidate',type:req.type,value:1,points,entryInputs:dimensions}],roofAreas:[],oldScale:cal.effective.scale,newCalibration:cal.effective});
    const computed=result.measurementUpdates[0]?.value;
    if(!result.ok||computed===undefined||!Number.isFinite(computed)||computed<=0) return held('invalid_geometry_or_dimensions');
    value=computed;
    const imperial=cal.effective.unit==='feet';
    if(req.type==='area'){unit=imperial?'ft2':'m2';basis='plan';}
    else if(req.type==='line'||req.type==='multi_lineal'){unit=imperial?'ft':'m';basis='plan';}
    else if(req.type==='volume_3d'){unit='m3';basis='actual';}
    else if(req.type==='length_x_height_freestyle'||req.type==='multi_lineal_lxh_freestyle'){unit='m2';basis='actual';}
    else return held('unsupported_measurement');
  }
  return {state:'candidate',value,unit,basis,referenceIds:refs.map(r=>r.id),scaleRangePct:cal.effective.scaleRangePct,boundsChecked:!!req.scene,writeAuthorized:false};
}
