import {encodeCalibrationMetadata} from '../../takeoff/calibrationCodec';
import {applyAffine,buildSourceToScene} from '../../takeoff/calibrationCoordinates';
import {INTELLIGENCE_CANVAS,type IntelligenceMark} from '../../takeoff/intelligenceCanvas';
import {digest} from '../policy/approval';
import {derivePerimeterFeatures} from '../structured-geometry/roof-perimeter-features';
import {deriveDownpipeRuns,drawingOutletNotes,reviewedDownpipeRuns} from '../structured-geometry/downpipe-review';
import {buildRoofReview} from '../structured-geometry/roof-review-view';
import type {XY} from '../structured-geometry/pdf-evidence';
import {parseCalibration,type State} from './core';
import {currentPageScan} from './page-image-binding';
import {currentRoofPitchReadings} from './saved-roof-review';
import {resolveSelectedPlanSelection} from './native-workspace-helpers';
import {originalPitchFaceIndex,suggestedRoofPitches} from './drawing-pitch-evidence';

type Raster = {hash:string;width:number;height:number;page:number;sourceHash:string};
const importedScaleId='intelligence-source-scale';
type Point = {x:number;y:number};
type Mark = {type:'area'|'line'|'point';points:Point[];value:number;entry:IntelligenceMark};

export function buildTakeoffCanvas(state:State,raster:Raster) {
  const view = buildRoofReview(state,{conditionalPreview:false});
  if (!view || view.sourceHash!==raster.sourceHash || view.page!==raster.page || view.original.kind==='none') return null;
  const original = view.original;
  const imageScan = view.method==='image-scan';
  const scan = imageScan ? currentPageScan(state) : undefined;
  if (original.kind==='image' && (original.hash!==raster.hash || original.width!==raster.width || original.height!==raster.height)) {
    throw Error('The Takeoff image differs from the image measured by Intelligence.');
  }
  const sourceWidth = original.kind==='pdf' ? original.document.width : raster.width;
  const sourceHeight = original.kind==='pdf' ? original.document.height : raster.height;
  if (original.kind==='pdf' && Math.abs(raster.height-raster.width*sourceHeight/sourceWidth)>2) {
    throw Error('The retained PDF frame differs from the measured drawing.');
  }
  const {transform} = buildSourceToScene(raster.width,raster.height);
  const project = (x:number,y:number):Point => applyAffine(transform,{x:x*raster.width/sourceWidth,y:y*raster.height/sourceHeight});
  const point = ([x,y]:XY) => {
    const down = original.kind==='pdf' ? sourceHeight-y : -y;
    if (x < -1e-5 || x > sourceWidth+1e-5 || down < -1e-5 || down > sourceHeight+1e-5)
      throw Error('Intelligence marks fall outside the retained Takeoff page.');
    return project(x,down);
  };
  const marks: Mark[] = [];
  const suggestion = scan ? suggestedRoofPitches(currentRoofPitchReadings(state),scan.geometry.faces.length) : [];
  const confirmed = new Set(state.imagePitchCorrection?.faces.map(face=>face.faceId));
  const entry = (id:string,label:string):IntelligenceMark => ({origin:INTELLIGENCE_CANVAS,
    source_geometry_id:digest([view.sourceHash,raster.hash,raster.page,view.method,id]),intelligence_label:label});
  for (const face of view.faces) {
    // A separate detail on the same sheet may have its own printed scale.
    if (original.kind==='pdf' && face.projected===null) continue;
    if (face.holes.length) continue; // Takeoff has no native polygon with holes.
    const pitch = face.pitch ?? suggestion[originalPitchFaceIndex(face.id)]?.degrees;
    const pitchConfirmed = imageScan ? confirmed.has(face.id) : face.groups.some(id=>view.groups.some(g=>g.id===id&&g.datum==='evidenced'));
    marks.push({type:'area',points:face.ring.map(point),value:view.provisional?0:face.projected??0,
      entry:{...entry(face.id,face.label),intelligence_kind:'roof-face',intelligence_face:face.id,...(pitch!=null?{intelligence_pitch:pitch}:{}),intelligence_pitch_pending:!pitchConfirmed || pitch==null}});
  }
  for (const edge of view.edges) {
    if (imageScan && edge.id.startsWith('native-scan-edge-')) continue;
    if (original.kind==='pdf' && edge.projected===null) continue;
    const points=[point(edge.a),point(edge.b)];
    const adjacent=edge.faces.map(id=>marks.find(mark=>mark.entry.intelligence_face===id)?.entry);
    const pitches=adjacent.map(mark=>mark?.intelligence_pitch);
    const commonPitch=pitches[0];
    marks.push({type:'line',points,value:view.provisional?0:edge.projected??0,
      entry:{...entry(edge.id,`${edge.label} · ${edge.kind.replace(/[-_]/g,' ')}`),
        intelligence_kind:edge.kind.replaceAll('_','-'),intelligence_faces:edge.faces,intelligence_seed_points:points,
        intelligence_seed_pitches:pitches.map(pitch=>pitch??null),
        ...(edge.projected!==null?{intelligence_projection:edge.projected}:{}),
        ...(edge.physical!==null?{intelligence_physical:edge.physical}:{}),
        ...(commonPitch!=null&&pitches.every(pitch=>pitch===commonPitch)?{intelligence_pitch:commonPitch}:{}),
        intelligence_pitch_pending:adjacent.some(mark=>!mark||mark.intelligence_pitch_pending)}});
  }
  if (!marks.length) return null;
  const perimeter=derivePerimeterFeatures(view);
  const rule=state.drainageRule?.rule;
  const runs=rule?.enabled?deriveDownpipeRuns(view,perimeter,rule,drawingOutletNotes(state,view).map(note=>note.excerpt)):[];
  const {markers,total,pendingRuns}=reviewedDownpipeRuns(runs,state.downpipeDrafts);
  for (const marker of [...perimeter.points,...markers]) {
    const source=entry(marker.id,marker.label);
    const points=[point(marker.point)];
    marks.push({type:'point',points,value:1,entry:{...source,intelligence_kind:marker.kind==='downpipe'?'downpipe-outlet':marker.kind,
      ...(marker.kind==='downpipe'?{intelligence_seed_points:points}:{})}});
  }

  let span: {point1:Point;point2:Point;actualDistance:number}|undefined;
  if (!view.provisional && state.calibration && state.plan && original.kind==='image') {
    const binding = state.scanCalibration;
    if ((!binding || binding.sourceHash===view.sourceHash && binding.imageHash===raster.hash && binding.page===raster.page) &&
      (!binding || binding.status==='verified' || binding.status==='owner-confirmed')) {
      const cal = parseCalibration(state.calibration,state.plan);
      span={point1:project(cal.points[0].x,cal.points[0].y),point2:project(cal.points[1].x,cal.points[1].y),actualDistance:cal.metres};
    }
  } else if (!view.provisional && original.kind==='pdf') {
    const edge = view.edges.find(edge=>edge.projected!==null && edge.projected>0 && (edge.a[0]!==edge.b[0] || edge.a[1]!==edge.b[1]));
    if (edge?.projected) span={point1:point(edge.a),point2:point(edge.b),actualDistance:edge.projected};
  }
  const pixelDistance = span ? Math.hypot(span.point1.x-span.point2.x,span.point1.y-span.point2.y) : 0;
  const calibration = span && pixelDistance>0 ? [{...span,id:importedScaleId,unit:'meters',pixelDistance,scale:span.actualDistance/pixelDistance}] : [];
  const calibrationMetadata = span && pixelDistance>0 ? encodeCalibrationMetadata({
    workingUnit:'meters',imageRevision:`sha256-${raster.hash.slice(0,16)}-on1`,
    accepted:[{id:importedScaleId,source:'manual',candidateId:null,referenceId:null,candidateRevision:null,
      sceneP1:span.point1,sceneP2:span.point2,confirmedDistance:span.actualDistance,confirmedUnit:'m',
      originalLabelText:null,valueCorrected:false}],
  }) : null;
  return {method:view.method,marks,calibration,calibration_metadata:calibrationMetadata,
    ...(runs.length?{outlets:{total,pendingRuns}}:{})};
}

export type TakeoffScaleNotice='changed'|'check';

/** Compare the canvas scale in its scene coordinate frame, including the
 * exact raster size. Older receipts without that frame can only ask for a check. */
export function takeoffScaleNotice(state:State,revision:number,rawReceipt:unknown,savedCalibration:unknown):TakeoffScaleNotice|undefined{
  if(!rawReceipt||typeof rawReceipt!=='object')return;
  const receipt=rawReceipt as Partial<Raster>&{imageHash?:unknown;jobRevision?:number;scale?:number};
  if(!Number.isSafeInteger(receipt.jobRevision)||receipt.jobRevision!>=revision)return;
  const refs=Array.isArray(savedCalibration)?savedCalibration:[];
  const seed=refs.find(ref=>ref?.id===importedScaleId);
  if(refs.some(ref=>ref?.id!==importedScaleId))return; // A Takeoff calibration is already in use.
  const savedScale=typeof seed?.scale==='number'?seed.scale*(seed.unit==='feet'?0.3048:1):NaN;
  if(typeof receipt.scale==='number'&&receipt.scale>0&&Math.abs(savedScale/receipt.scale-1)>1e-4)return; // User edited the imported reference.
  const selection=resolveSelectedPlanSelection(state);
  if(!selection||selection.sourceHash!==receipt.sourceHash||selection.page!==receipt.page||
    typeof receipt.imageHash!=='string'||!/^[a-f0-9]{64}$/.test(receipt.imageHash)||
    selection.imageHash&&selection.imageHash!==receipt.imageHash)return 'check';
  const basis=selection.imageHash===receipt.imageHash?selection.coordinateBasis:undefined;
  const width=receipt.width??basis?.renderWidth,height=receipt.height??basis?.renderHeight;
  if(!Number.isFinite(savedScale)||savedScale<=0||
    !width||!height||!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width*height>16000000)return 'check';
  try{
    const current=buildTakeoffCanvas(state,{hash:receipt.imageHash,sourceHash:selection.sourceHash,page:selection.page,width,height})?.calibration[0]?.scale;
    if(!current)return 'check';
    return Math.abs(current/savedScale-1)>1e-4?'changed':undefined;
  }catch{return 'check';}
}
