/** Read-only image-scan visualization. Same current first scan and calibration as the
 * canonical scan quantity review. No new scan, persisted geometry or commercial approval. */
import {measure,parseCalibration,type State} from '../owner-pilot/core';
import {currentPageScan} from '../owner-pilot/page-image-binding';
import {currentImageCandidate} from '../owner-pilot/source-engine-adapters';
import {analyse,type GeometryDocument,type Vec} from './core';
import {solveCommonEaves} from './roof-plan-review';
import {reconstruct} from './reconstruct';
export type ImageReviewGroup={id:string;faceIds:string[];document:GeometryDocument|null;reason:string|null;datum:'unconfirmed'};
export function imageScanReview(s:State){
 if(!s.source||!s.plan||!s.calibration||s.source.kind==='image'&&s.source.hash!==s.plan.hash)return null;
 if(s.scanCalibration&&(s.scanCalibration.sourceHash!==s.source.hash||s.scanCalibration.imageHash!==s.plan.hash||s.scanCalibration.page!==s.plan.page))return null;
 const scan=currentPageScan(s);
 if(!scan)return null;
 const geometry=currentImageCandidate(s.source,s.plan,scan,s.imagePitchCorrection).geometry,calibration=parseCalibration(s.calibration,s.plan),m=measure(geometry,calibration);
 if(!Number.isFinite(m.scale)||m.scale<=0)throw Error('Invalid image calibration');
 const vertices=geometry.faces.reduce((n,f)=>n+f.points.length,0);if(vertices>1200)throw Error('Image roof exceeds native preview limit');
 const layer=`scan:${scan.requestId}:${s.plan.hash}:${JSON.stringify(calibration)}`;
 const plan:GeometryDocument={schemaVersion:1,format:'image',basis:'planar-linework',sourceHash:s.source.hash,engine:'Calibrated image scan / native plane preview',units:'candidate metres from confirmed image scale',origin:[0,0,0],faces:geometry.faces.map((f,i)=>({id:`scan-face-${i+1}`,sourceRefs:[`Image scan ${scan.requestId}: face ${i+1}`],outer:f.points.map(p=>[p.x*m.scale,-p.y*m.scale,0] as Vec),holes:[]})),inventory:{faces:geometry.faces.length},layers:{},issues:['Image interpretation; unknown openings, concealed surfaces and levels. Relative common eave is an unconfirmed hypothesis.']};
 const base={plan,scanId:scan.requestId,projected:m.plan,gross:m.surface,groupResults:[] as ImageReviewGroup[]};
 const planar=analyse(plan);if(planar.overlap>1e-7||planar.issues.includes('Non-manifold or ambiguous shared boundary'))return {...base,document:null,reason:'Roof boundaries overlap or have ambiguous shared edges.'};
 // Each disconnected group can be inspected using the same native solver, but
 // independently chosen zero eaves never imply a common surveyed height.
 const groups:string[][]=[],unseen=new Set(plan.faces.map(f=>f.id));
 while(unseen.size){const ids=[unseen.values().next().value!];unseen.delete(ids[0]);for(let i=0;i<ids.length;i++)for(const e of planar.edges.filter(e=>e.faces.length===2&&e.faces.includes(ids[i])))for(const id of e.faces)if(unseen.delete(id))ids.push(id);groups.push(ids);}
 const groupResults:ImageReviewGroup[]=groups.map((ids,index)=>{
  const subset={...plan,faces:plan.faces.filter(f=>ids.includes(f.id))},indices=subset.faces.map(f=>plan.faces.findIndex(p=>p.id===f.id)),id=`image-group-${index+1}`;
  const held=(reason:string):ImageReviewGroup=>({id,faceIds:ids,document:null,reason,datum:'unconfirmed'});
  if(indices.some(i=>geometry.faces[i].pitch===null||geometry.faces[i].pitch!<=0))return held('One or more roof pitches are missing or flat. No 3D arrangement is assumed.');
  const pitch=geometry.faces[indices[0]].pitch!,overrides=indices.map(i=>({face:plan.faces[i].id,pitch:geometry.faces[i].pitch!}));
  const solved=solveCommonEaves(subset,layer,pitch,0,'Unconfirmed common relative eave hypothesis from the current calibrated image scan',[],overrides);
  if(!solved.reconstruction)return held(solved.reason??'Image roof arrangement is ambiguous.');
  const result=reconstruct(subset,layer,solved.reconstruction),expected=indices.reduce((n,i)=>n+m.faces[i].surface!,0),delta=Math.abs((result.conditionalSurface??Infinity)-expected);
  if(result.selected!==subset.faces.length||result.gaps.length||result.conditionalSurface===null||delta>Math.max(1e-6,expected*1e-8))return held('Native geometry and scan measurements disagree; model withheld.');
  return {id,faceIds:ids,document:result.document,reason:null,datum:'unconfirmed'};
 });
 return {...base,groupResults,document:groupResults.length===1?groupResults[0].document:null,reason:groupResults.length>1?'Separate or disconnected roof groups have no established relative height; inspect each supported group separately and compare with the original plan.':groupResults.length===1?groupResults[0].reason:'No supported image roof group.'};
}
