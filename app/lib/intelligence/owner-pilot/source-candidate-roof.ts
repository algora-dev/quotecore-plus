/** Server-side candidate views. Reuse canonical source projections; none of these
 * adapters create a review receipt, change the source kind or approve pricing. */
import {canonicalRoof,localImageProjection,type CanonicalRoof} from '../roofing/canonical-review';
import {digest} from '../policy/approval';
import {parseRescanPolicy,type RescanPolicy} from '../quantities/rescan-math';
import {initialState,parseCalibration,type Calibration,type Plan,type Scan,type Source} from './core';
import type {StructuredState} from '../structured-geometry/core';
import {cadAssessment,currentImageCandidate} from './source-engine-adapters';
import type {ImagePitchCorrection} from './image-corrections';
import type {ImageJunctionDecision} from './image-junction-decisions';
export {currentImageCandidate} from './source-engine-adapters';

export const SOURCE_CANDIDATE_ADAPTER_VERSION='source-candidate-v1';
export type ImageCalibrationStatus='missing'|'provisional'|'verified'|'owner-confirmed';
export type ImageCandidateInput={source:Source;plan:Plan;scan:Scan;pitchCorrection?:ImagePitchCorrection;junctionDecisions?:ImageJunctionDecision[];calibration:Calibration|null;calibrationStatus:ImageCalibrationStatus;scope:string;policy:RescanPolicy};

/** Unknown scale retains validated pixel geometry upstream. A single model-read
 * dimension is a suggestion; this adapter never turns it into verified scale. */
export function imageCandidateRoof(input:ImageCandidateInput):(CanonicalRoof&{calibrationStatus:ImageCalibrationStatus})|null{
 const scan=currentImageCandidate(input.source,input.plan,input.scan,input.pitchCorrection,input.junctionDecisions);
 if(!['missing','provisional','verified','owner-confirmed'].includes(input.calibrationStatus))throw Error('Unsupported image calibration status');
 if(!input.calibration||input.calibrationStatus==='missing')return null;
 const calibration=parseCalibration(input.calibration,input.plan),policy=parseRescanPolicy(input.policy);
 const state={...initialState('Retained image candidate',input.scope),policy,source:input.source,plan:input.plan,calibration,
  ...(scan.decisions.length?{imageJunctionDecisions:scan.decisions,imagePitchCorrection:input.pitchCorrection}:{}),
  attempts:[{id:scan.requestId,started:scan.at,state:'completed' as const,scan:scan.decisions.length?input.scan:{...input.scan,geometry:scan.geometry}}]};
 const roof=localImageProjection(state);
 return {...roof,calibrationStatus:input.calibrationStatus,
  inputFingerprint:digest({projectionVersion:SOURCE_CANDIDATE_ADAPTER_VERSION,sourceFingerprint:roof.inputFingerprint,calibrationStatus:input.calibrationStatus,...(input.pitchCorrection?{pitchCorrection:input.pitchCorrection}:{})}),
  findings:[...roof.findings,...(input.pitchCorrection?['Owner-supplied pitch evidence is applied to this candidate; original image interpretation is retained.']:[]),...(input.calibrationStatus==='provisional'?['Provisional image working scale; confirm a known dimension before final review or native draft handoff.']:[])]};
}

export function cadCandidateRoof(m:StructuredState,scope:string,policy:RescanPolicy,options:{ifcQualified?:boolean}={}):CanonicalRoof|null{
 const assessment=cadAssessment(m,options);
 if(!assessment.document||!assessment.document.faces.length||assessment.next==='unavailable')return null;
 const validated={...m,document:assessment.document};
 const roof=canonicalRoof({...initialState('Retained CAD candidate',scope),policy:parseRescanPolicy(policy),structured:validated},'model');
 // Exact native projected-cell measurements are useful even when a planar CAD
 // source has no pitch. They remain projected observations, never sloping area.
 const projected=assessment.availableQuantities.find(q=>q.basis==='projected-area');
 return {...roof,inputFingerprint:digest({projectionVersion:SOURCE_CANDIDATE_ADAPTER_VERSION,sourceFingerprint:roof.inputFingerprint,format:m.source.format,projectedObservation:projected??null}),quantities:roof.quantities.map(q=>q.basis==='projected-area'&&q.value===null&&projected?projected:q),findings:[...new Set([...roof.findings,...assessment.issues])]};
}
