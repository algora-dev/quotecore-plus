import {encodeCalibrationMetadata} from '../../takeoff/calibrationCodec';
import {applyAffine,buildSourceToScene} from '../../takeoff/calibrationCoordinates';
import {INTELLIGENCE_CANVAS,type IntelligenceMark} from '../../takeoff/intelligenceCanvas';
import {digest} from '../policy/approval';
import {derivePerimeterFeatures} from '../structured-geometry/roof-perimeter-features';
import {deriveDownpipeRuns,drawingOutletNotes} from '../structured-geometry/downpipe-review';
import {buildRoofReview} from '../structured-geometry/roof-review-view';
import type {XY} from '../structured-geometry/pdf-evidence';
import {parseCalibration,type State} from './core';
import {currentPageScan} from './page-image-binding';
import {currentSavedRoofReview} from './saved-roof-review';
import {suggestedRoofPitches} from './drawing-pitch-evidence';

type Raster = {hash:string;width:number;height:number;page:number;sourceHash:string};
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
  const suggestion = scan ? suggestedRoofPitches([...(scan.drawingPitches??[]),...(currentSavedRoofReview(state)?.pitches??[])],view.faces.length) : [];
  const confirmed = new Set(state.imagePitchCorrection?.faces.map(face=>face.faceId));
  const entry = (id:string,label:string):IntelligenceMark => ({origin:INTELLIGENCE_CANVAS,
    source_geometry_id:digest([view.sourceHash,raster.hash,raster.page,view.method,id]),intelligence_label:label});
  for (const [index,face] of view.faces.entries()) {
    // A separate detail on the same sheet may have its own printed scale.
    if (original.kind==='pdf' && face.projected===null) continue;
    if (face.holes.length) continue; // Takeoff has no native polygon with holes.
    const pitch = face.pitch ?? suggestion[index]?.degrees;
    const pitchConfirmed = imageScan ? confirmed.has(face.id) : face.groups.some(id=>view.groups.some(g=>g.id===id&&g.datum==='evidenced'));
    marks.push({type:'area',points:face.ring.map(point),value:view.provisional?0:face.projected??0,
      entry:{...entry(face.id,face.label),...(pitch!=null?{intelligence_pitch:pitch}:{}),intelligence_pitch_pending:!pitchConfirmed || pitch==null}});
  }
  for (const edge of view.edges) {
    if (imageScan && edge.id.startsWith('native-scan-edge-')) continue;
    if (original.kind==='pdf' && edge.projected===null) continue;
    marks.push({type:'line',points:[point(edge.a),point(edge.b)],value:view.provisional?0:edge.projected??0,
      entry:entry(edge.id,`${edge.label} · ${edge.kind.replace(/[-_]/g,' ')}`)});
  }
  if (!marks.length) return null;
  const perimeter=derivePerimeterFeatures(view);
  const rule=state.drainageRule?.rule;
  const markers=rule?.enabled ? deriveDownpipeRuns(view,perimeter,rule,drawingOutletNotes(state,view).map(note=>note.excerpt))
    .flatMap(run=>run.marker&&!state.downpipeDrafts?.some(draft=>draft.binding===run.binding&&draft.count===0)?[run.marker]:[]) : [];
  for (const marker of [...perimeter.points,...markers]) {
    marks.push({type:'point',points:[point(marker.point)],value:1,entry:entry(marker.id,marker.label)});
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
  const calibration = span && pixelDistance>0 ? [{...span,id:'intelligence-source-scale',unit:'meters',pixelDistance,scale:span.actualDistance/pixelDistance}] : [];
  const calibrationMetadata = span && pixelDistance>0 ? encodeCalibrationMetadata({
    workingUnit:'meters',imageRevision:`sha256-${raster.hash.slice(0,16)}-on1`,
    accepted:[{id:'intelligence-source-scale',source:'manual',candidateId:null,referenceId:null,candidateRevision:null,
      sceneP1:span.point1,sceneP2:span.point2,confirmedDistance:span.actualDistance,confirmedUnit:'m',
      originalLabelText:null,valueCorrected:false}],
  }) : null;
  return {marks,calibration,calibration_metadata:calibrationMetadata};
}
