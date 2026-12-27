import {digest} from '../policy/approval';
import {agentScopeCandidateRoof} from './agent-scope';
import type {State} from './core';
import {imageBinding,scopedJunctionDecisions} from './image-junction-decisions';
import {resolveSelectedPlanSelection} from './native-workspace-helpers';
import {currentPageScan} from './page-image-binding';
import {buildTakeoffCanvas,takeoffScaleNotice} from './takeoff-canvas';

type Canvas = NonNullable<ReturnType<typeof buildTakeoffCanvas>>;
type Frame = {sourceHash:string;imageHash:string;page:number;jobRevision:number;width:number;height:number};
const hashPattern=/^[a-f0-9]{64}$/;

/** Only decisions for the current source count. Actor, timestamps, review notes
 * and prices may change without changing the measurements on the drawing. */
function measurementScope(state:State,method:Canvas['method']){
  const scan=method==='image-scan'?currentPageScan(state):undefined;
  const decisions=scan&&state.source&&state.plan
    ? scopedJunctionDecisions(imageBinding(state.source,state.plan,scan),state.imageJunctionDecisions) : [];
  const junctions=decisions.filter(d=>d.kind!=='dismiss').map(d=>digest([
    d.kind,d.faceId,[...d.edgeIds].sort(),d.kind==='split-ridge'?[d.pointPx,d.endPx,d.childIds]:null,
  ])).sort();
  const history=state.roofScopeHistory??[];
  const exclusions=new Set<string>();
  if(history.some(d=>d.applicability==='excluded')){
    const roof=agentScopeCandidateRoof(state);
    for(const item of history){
      if(item.fingerprint!==roof?.inputFingerprint)continue;
      if(item.applicability==='excluded')exclusions.add(item.requirement);
      else exclusions.delete(item.requirement);
    }
  }
  return {junctions,excluded:[...exclusions].sort()};
}

/** Bind the receipt to the effective Takeoff projection. Stable geometry IDs
 * deliberately survive pitch changes. Hash each mark separately to stay within
 * the bounded JSON digest even for a full 1,500-mark sheet. */
export function takeoffReceipt(state:State,frame:Frame,canvas:Canvas){
  const {method,marks,calibration,outlets}=canvas;
  const binding=method==='image-scan'?state.scanCalibration:state.pdfEvidence?.agentCalibration;
  const bound=binding?.sourceHash===frame.sourceHash&&binding.page===frame.page&&
    (!('imageHash' in binding)||binding.imageHash===frame.imageHash)?binding:undefined;
  const calibrationVersion=bound?.version??(calibration.length?1:0);
  const calibrationFingerprint=digest([method,calibration,bound?.status??null]);
  const geometryFingerprint=digest({
    method,marks:marks.map(mark=>digest(mark)).sort(),scope:measurementScope(state,method),outlets:outlets??null,
  });
  return {...frame,geometryFingerprint,calibrationVersion,calibrationFingerprint,
    scale:calibration[0]?.scale??null,...(outlets?{outlets}:{})};
}

type Receipt=ReturnType<typeof takeoffReceipt>;
type SavedReceipt=Partial<Receipt>&{sourceEdited?:boolean};
const messages={
  current:'Intelligence measurements are current.',
  edited:'Showing your saved Takeoff edits. The Intelligence source is unchanged.',
  source:'Intelligence now uses a different drawing or page. Check the saved Takeoff plan before quoting.',
  geometry:'Intelligence measurements changed. Check the saved marks, pitches and counts before quoting.',
  calibration:'Calibration changed in Intelligence. Check the saved Takeoff scale and measurements before quoting.',
  legacy:'This earlier import has no measurement history to compare. Check the saved marks, pitches and scale against Intelligence before quoting.',
  newer:'Takeoff has a newer import. Refresh Intelligence before comparing measurements.',
  check:'The Intelligence measurements could not be verified. Check the saved Takeoff plan before quoting.',
};
export type TakeoffRevisionStatus=keyof typeof messages;
export function takeoffRevisionNotice(status:TakeoffRevisionStatus){
  return {status,message:messages[status]};
}

function savedReceipt(raw:unknown):SavedReceipt{
  return raw&&typeof raw==='object'&&!Array.isArray(raw)?raw as SavedReceipt:{};
}

/** Never infer that a legacy page matches solely from its PNG or job revision.
 * The stored receipt describes the original import, even after native edits. */
export function compareTakeoffReceipt(raw:unknown,current:Receipt,savedCalibration:unknown):TakeoffRevisionStatus{
  const saved=savedReceipt(raw);
  if(!Number.isSafeInteger(saved.jobRevision)||saved.jobRevision!<1)return 'check';
  if(saved.jobRevision!>current.jobRevision)return 'newer';
  if(saved.sourceHash!==current.sourceHash||saved.imageHash!==current.imageHash||saved.page!==current.page)return 'source';
  if(!saved.geometryFingerprint||!saved.calibrationFingerprint||saved.calibrationVersion==null)return 'legacy';
  if(saved.width!==current.width||saved.height!==current.height)return 'source';
  if(saved.calibrationVersion!==current.calibrationVersion||saved.calibrationFingerprint!==current.calibrationFingerprint||
    saved.scale!==current.scale)return 'calibration';
  if(saved.geometryFingerprint!==current.geometryFingerprint)return 'geometry';
  const refs=Array.isArray(savedCalibration)?savedCalibration:[];
  const seed=refs[0];
  const scale=typeof seed?.scale==='number'?seed.scale*(seed.unit==='feet'?0.3048:1):NaN;
  const localScale=current.scale===null?refs.length>0:
    refs.length!==1||seed?.id!=='intelligence-source-scale'||!Number.isFinite(scale)||Math.abs(scale/current.scale-1)>1e-4;
  return saved.sourceEdited||localScale?'edited':'current';
}

/** Rebuild from the current selected source, never from edited Takeoff rows.
 * Old imports can still report known scale drift even without a fingerprint. */
export function takeoffRevisionStatus(state:State,revision:number,raw:unknown,savedCalibration:unknown):TakeoffRevisionStatus{
  const saved=savedReceipt(raw);
  const {sourceHash,imageHash,page,width,height}=saved;
  if(saved.jobRevision!=null&&saved.jobRevision>revision)return 'newer';
  if(!sourceHash||!hashPattern.test(sourceHash)||!imageHash||!hashPattern.test(imageHash)||!page)return 'check';
  try{
    const selection=resolveSelectedPlanSelection(state);
    if(!selection)return 'check';
    if(selection.sourceHash!==sourceHash||selection.page!==page||
      selection.imageHash&&selection.imageHash!==imageHash)return 'source';
    if(!saved.geometryFingerprint||!saved.calibrationFingerprint||saved.calibrationVersion==null){
      return takeoffScaleNotice(state,revision,raw,savedCalibration)==='changed'?'calibration':'legacy';
    }
    if(!width||!height||!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||
      width<1||height<1||width*height>16000000)return 'check';
    const canvas=buildTakeoffCanvas(state,{hash:imageHash,sourceHash,page,width,height});
    if(!canvas)return 'check';
    const current=takeoffReceipt(state,{sourceHash,imageHash,page,width,height,jobRevision:revision},canvas);
    return compareTakeoffReceipt(raw,current,savedCalibration);
  }catch{return 'check';}
}
