/** Source-preserving projection for unified agent preparation. Each adapter
 * invokes the existing native engine; no candidate grants review authority. */
import type {State} from '../owner-pilot/core';
import {currentPageScan} from '../owner-pilot/page-image-binding';
import {currentAgent} from '../owner-pilot/estimating-agent';
import {cadCandidateRoof,imageCandidateRoof} from '../owner-pilot/source-candidate-roof';
import {currentSourceHash,currentSourceKind} from '../owner-pilot/job-sources';
import {proposalRequirementsRoof,type CandidateRoof} from './proposal-requirements';
export function agentCandidateRoof(s:State,options:{ifcQualified?:boolean}={}):CandidateRoof|null{
 const agent=currentAgent(s);if(!agent||agent.sourceHash!==currentSourceHash(s))return null;
 const kind=currentSourceKind(s);
 if(kind==='dxf'||kind==='ifc'){
  if(!s.structured)return null;
  const roof=cadCandidateRoof(s.structured,s.scope,s.policy,{ifcQualified:options.ifcQualified??process.env.QC_INTELLIGENCE_IFC_QUALIFIED==='true'});
  return roof?{...roof,calibrationStatus:'verified',calibrationVersion:1}:null;
 }
 if(agent.extraction==='image'||kind==='image'){
  if(!s.source||!s.plan)return null;
  const scan=currentPageScan(s);if(!scan)return null;
  const bound=s.scanCalibration;
  const valid=bound?.sourceHash===s.source.hash&&bound.imageHash===s.plan.hash&&bound.page===s.plan.page;
  const status=valid?bound!.status:'missing';
  const roof=imageCandidateRoof({source:s.source,plan:s.plan,scan,pitchCorrection:s.imagePitchCorrection,junctionDecisions:s.imageJunctionDecisions,calibration:valid?s.calibration:null,calibrationStatus:status,scope:s.scope,policy:s.policy});
  return roof?{...roof,calibrationStatus:status,calibrationVersion:bound?.version??0}:null;
 }
 return proposalRequirementsRoof(s);
}
