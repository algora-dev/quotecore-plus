/** Read-only recovery assessment. No provider loop, approval or storage.
 * All extracted associations are proposals, not human-confirmed references.
 * Endpoint and printed-distance error limits are explicit caller policy; bounds
 * describe the supplied assumptions, not calibrated confidence probabilities. */
import {computeEffectiveCalibration,type CalibrationReferenceInput} from './calibration';
import {convertToWorkingUnit,pairDistance} from './calibrationCandidates';
import {distance} from './calibrationCoordinates';
import type {WorkingUnit} from './calibrationTypes';
import type {PlanExtraction,ReferenceProposal} from './planEvidence';
export type RecoveryPolicy={maxLinearErrorPct:number;maxAreaErrorPct:number;endpointErrorPx:number;distanceErrorPct:number;workingUnit:WorkingUnit};
export type RecoveryAction='inspect_source'|'inspect_ambiguous_labels'|'find_independent_reference'|'investigate_conflicting_references'|'refine_endpoints'|'review_candidate';
export type RecoveryResult={state:'held';reason:string;next:RecoveryAction;writeAuthorized:false}|{state:'candidate';next:'review_candidate';referenceIds:string[];scale:number;unit:WorkingUnit;linearErrorBoundPct:number;areaErrorBoundPct:number;writeAuthorized:false};
const hold=(reason:string,next:RecoveryAction):RecoveryResult=>({state:'held',reason,next,writeAuthorized:false});
/** Shared diagnostics for both recovery and a human review of the actual used scale. */
export function validRecoveryPolicy(policy:RecoveryPolicy):boolean {
 return !!policy&&[policy.maxLinearErrorPct,policy.maxAreaErrorPct,policy.endpointErrorPx,policy.distanceErrorPct].every(Number.isFinite)&&policy.maxLinearErrorPct>0&&policy.maxLinearErrorPct<=100&&policy.maxAreaErrorPct>0&&policy.maxAreaErrorPct<=100&&policy.endpointErrorPx>0&&policy.distanceErrorPct>=0&&policy.distanceErrorPct<100&&['meters','feet'].includes(policy.workingUnit);
}
export function referenceInterval(r:CalibrationReferenceInput,policy:RecoveryPolicy){
 const span=distance(r.sceneP1,r.sceneP2),d=convertToWorkingUnit(r.confirmedDistance,r.confirmedUnit,policy.workingUnit),e=2*policy.endpointErrorPx,f=policy.distanceErrorPct/100;
 const lo=d*(1-f)/(span+e),hi=d*(1+f)/(span-e),scale=d/span;
 return span>e&&[lo,hi,scale].every(x=>Number.isFinite(x)&&x>0)?{span,lo,hi,scale}:null;
}
export function independentReferences(a:CalibrationReferenceInput,b:CalibrationReferenceInput,endpointErrorPx:number):boolean {
 const p=[a.sceneP1,a.sceneP2],q=[b.sceneP1,b.sceneP2];if(p.some(x=>q.some(y=>distance(x,y)<=2*endpointErrorPx))||pairDistance({p1:p[0],p2:p[1]},{p1:q[0],p2:q[1]})<=2*endpointErrorPx)return false;
 const ax=p[1].x-p[0].x,ay=p[1].y-p[0].y,bx=q[1].x-q[0].x,by=q[1].y-q[0].y;return Math.abs(ax*by-ay*bx)/(distance(p[0],p[1])*distance(q[0],q[1]))>=0.5;
}
/** Relative-to-candidate quantity sensitivity, not probability or true-error guarantee. */
export function scaleSensitivity(intervals:readonly {lo:number;hi:number}[],scale:number){
 if(!intervals.length||!Number.isFinite(scale)||scale<=0)return null;
 const low=Math.min(...intervals.map(x=>x.lo))/scale,high=Math.max(...intervals.map(x=>x.hi))/scale;
 const linear=100*Math.max(Math.abs(1-low),Math.abs(high-1)),area=100*Math.max(Math.abs(1-low*low),Math.abs(high*high-1));
 return [linear,area].every(Number.isFinite)?{linear,area}:null;
}
export function assessCalibrationRecovery(extraction:PlanExtraction,policy:RecoveryPolicy):RecoveryResult{
 if(!validRecoveryPolicy(policy))return hold('explicit_accuracy_policy_required','inspect_source');
 if(extraction.state==='held')return hold(extraction.reason,'inspect_source');
 if(extraction.diagnostics.some(x=>x.endsWith(':ambiguous_span')||x.endsWith(':shared_span')))return hold('ambiguous_dimension_associations','inspect_ambiguous_labels');
 const refs=extraction.references;
 if(refs.length<2)return hold('insufficient_references','find_independent_reference');
 if(extraction.diagnostics.length)return hold('unresolved_dimension_associations','inspect_ambiguous_labels');
 if(refs.length>64)return hold('reference_budget_exceeded','inspect_source');
 const rows=refs.map(r=>({r,interval:referenceInterval(r,policy)}));
 if(rows.some(x=>!x.interval))return hold('invalid_reference_interval','refine_endpoints');
 const intervals=rows.map(x=>({r:x.r,...x.interval!}));
 const lo=Math.max(...intervals.map(r=>r.lo)),hi=Math.min(...intervals.map(r=>r.hi));
 if(lo>hi)return hold('inconsistent_scale_intervals','investigate_conflicting_references');
 // Correlated/reversed spans and references sharing endpoints do not establish
 // independence. Require a nonparallel pair in the same selected view.
 const independent=(a:ReferenceProposal,b:ReferenceProposal)=>independentReferences(a,b,policy.endpointErrorPx);
 const ranked=intervals.slice().sort((a,b)=>a.span===b.span?(a.r.id<b.r.id?-1:a.r.id>b.r.id?1:0):b.span-a.span);
 let pair:typeof ranked=[];for(const a of ranked){const b=ranked.find(b=>a!==b&&independent(a.r,b.r));if(b){pair=[a,b];break;}}
 if(pair.length!==2)return hold('no_independent_direction_pair','find_independent_reference');
 const third=ranked.find(c=>!pair.includes(c)&&pair.every(a=>independent(a.r,c.r)));if(third)pair.push(third);
 const effective=computeEffectiveCalibration(pair.map(x=>x.r),policy.workingUnit);
 // Conservative envelope of ALL reference intervals, not intersection only.
 // Do not cherry-pick a good-looking subset or imply agreement proves accuracy.
 const bound=scaleSensitivity(intervals,effective.scale);
 if(!bound||effective.disagreementWarning||bound.linear>policy.maxLinearErrorPct||bound.area>policy.maxAreaErrorPct)return hold('accuracy_budget_exceeded','refine_endpoints');
 return {state:'candidate',next:'review_candidate',referenceIds:pair.map(x=>x.r.id),scale:effective.scale,unit:policy.workingUnit,linearErrorBoundPct:bound.linear,areaErrorBoundPct:bound.area,writeAuthorized:false};
}
