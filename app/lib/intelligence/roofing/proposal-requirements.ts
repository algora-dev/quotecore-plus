/** Read-only projection of the existing native roof proposal. Deliberately not
 * a canonicalRoof source, selection, review receipt or quote-import authority. */
import type {State} from '../owner-pilot/core';
import type {CanonicalRoof,RoofEdge} from './canonical-review';
import {candidateGroups,currentAgent} from '../owner-pilot/estimating-agent';
import {effectiveAgentCalibration} from '../owner-pilot/agent-calibration';
import {analyse} from '../structured-geometry/core';
import {reconstruct} from '../structured-geometry/reconstruct';
import {planDefaults,solveCommonEaves} from '../structured-geometry/roof-plan-review';
import {pdfPlanar,pdfPlaneKey} from '../structured-geometry/roof-recognition';
import {roofProposalReview} from '../structured-geometry/roof-proposal-review';
import {roofProposalPhysicalHeld} from '../structured-geometry/roof-proposal-consistency';
import {proposalBoundaryProvenance} from '../structured-geometry/pdf-evidence';
export type CandidateRoof=CanonicalRoof & {calibrationStatus:'verified'|'owner-confirmed'|'provisional'|'missing';calibrationVersion:number;};
export function proposalRequirementsRoof(s:State):CandidateRoof|null{
 const p=s.pdfEvidence;
 if(!p||p.document.sourceHash!==s.source?.hash||p.document.page!==(s.pdfNativePage??s.plan?.page))return null;
 // Exact-cell candidate path: reuse native selection/plane/canonical projection
 // on an ephemeral copy. Never persist a selection or approval in this route.
 if(currentAgent(s)&&!p.agentCalibration)return null;
 if(!p.document.roofProposal){
  const a=currentAgent(s),cal=p.agentCalibration;if(!a||a.group===null||!cal||!s.dossier)return null;
  const g=candidateGroups(p.document)[a.group];if(!g||!effectiveAgentCalibration(p.document,cal,g.ids))return null;
  const selection={ids:g.ids,denominator:cal.denominator,reference:'Conditional agent calibration; owner review required'};
  const doc=pdfPlanar(p.document,selection),pitch=planDefaults(s.dossier,p.document.page).pitch;
  const reconstruction=pitch!==null?solveCommonEaves(doc,pdfPlaneKey(p.document,selection),pitch,0,'Conditional common-eave candidate').reconstruction:null;
  // This is a pure projection of existing native outputs. It cannot import the
  // server-only approval digest or manufacture an authoritative selection.
  const plan=analyse(doc),lift=reconstruction?reconstruct(doc,pdfPlaneKey(p.document,selection),reconstruction):null;
  const metrics=lift?.metrics??plan,completeLift=!!lift&&lift.selected===doc.faces.length&&lift.conditionalSurface!==null&&!metrics.issues.includes('Non-manifold or ambiguous shared boundary');
  const faces=plan.faces.map(f=>{const lifted=lift?.metrics.faces.find(x=>x.id===f.id);return {id:f.id,sourceRefs:doc.faces.find(x=>x.id===f.id)!.sourceRefs,projected:f.grossPlan,gross:lifted?.grossSurface??null,net:null,pitch:lifted?.pitch??null};});
  const held=!!(p.document.truncated||p.document.topology?.held||p.document.topology?.unclosed);
  const edges:RoofEdge[]=metrics.edges.map((e,i)=>({id:`edge-${i+1}`,kind:lift?e.kind:'uncertain',faces:e.faces,projected:e.projected,physical:held||!completeLift?null:e.physical}));
  const projected=held||plan.overlap>1e-7?null:faces.reduce((n,f)=>n+f.projected,0),gross=held||!completeLift?null:lift!.conditionalSurface;
  return {schemaVersion:1,source:'pdf',sourceHash:p.document.sourceHash,locator:`PDF page ${p.document.page}, selected candidate group`,frame:'Review-only agent cell candidate; not a canonical measurement source',inputFingerprint:`agent-candidate:${p.document.sourceHash}:${p.document.page}:${cal.denominator}:${cal.version??1}:${cal.method}:${g.ids.join(',')}`,faces,edges,quantities:[{basis:'projected-area',unit:'m2',value:projected,features:faces.map(f=>f.id)},{basis:'gross-surface',unit:'m2',value:gross,features:faces.map(f=>f.id)},{basis:'modelled-net-surface',unit:'m2',value:null,features:faces.map(f=>f.id)}],edgeGroupHeld:held?['ridge','hip','valley','rake-candidate','eave-candidate']:[],findings:[...metrics.issues,'Selected candidate cells and common-eave assumption require scope review. Only the selected group is measured. Review whether other groups represent details, alternatives or additional roof scope.',...(held?['Incomplete linework: aggregate quantities held.']:[]),...(cal.method==='provisional'?['Provisional 1:100 working scale; confirm a known dimension before native draft handoff.']:[])],calibrationStatus:cal.method==='provisional'?'provisional':cal.status??(cal.method==='derived'||cal.method==='corroborated'?'verified':'owner-confirmed'),calibrationVersion:cal.version??1,repeatabilityTolerance:s.policy.limitPercent,absoluteAccuracyVerified:false,quantityApproved:false,commercialAuthorized:false};
 }
 const r=roofProposalReview(p.document,s.dossier,p.proposalCorrection,p.agentCalibration);if(!r)return null;
 const faces=r.faceMeasurements.filter(f=>f.projected!==null).map(f=>({id:`proposal-${f.face+1}`,sourceRefs:p.document.roofProposal!.outlineRefs,projected:f.projected!,gross:f.surface,net:null,pitch:f.pitch}));
 // A partial sum must not masquerade as the complete roof. Keep individual
 // faces and measured edge candidates available even when aggregate is held.
 const complete=r.calibrated&&faces.length>0&&faces.length===r.proposal.faces.length&&faces.every(f=>f.gross!==null)&&!r.consistency.scopeConflict&&!r.consistency.globalIssues.length&&!r.consistency.edges.some(e=>e.conflicts.length)&&!r.unrepresented.length;
 const edges:RoofEdge[]=r.calibrated?r.edges.map((e,i)=>({id:`proposal-edge-${i+1}`,kind:e.kind==='broken_hip'?'hip':e.kind,faces:e.faces.map(f=>`proposal-${f+1}`),projected:e.projected??0,physical:roofProposalPhysicalHeld(r.consistency,i)?null:e.physical})):[];
 // A face area needs its own pitch and footprint. A shared physical edge also
 // needs the existing native elevation-continuity check; never average away a gap.
 const held=[...new Set(edges.filter(e=>e.physical===null).map(e=>e.kind))];
 // Unrepresented or unidentified runs can change component totals. Keep
 // all known lines visible, but hold aggregate named groups in that case.
 if(r.unrepresented.length||edges.some(e=>e.kind==='uncertain'||e.kind==='slope-break'))held.push('ridge','hip','valley','rake-candidate','eave-candidate');
 return {schemaVersion:1,source:'pdf',sourceHash:p.document.sourceHash,locator:`PDF page ${p.document.page} (derived proposal)`,frame:'Review-only native proposal; not a canonical measurement source',inputFingerprint:`proposal-only:${p.document.sourceHash}:${p.document.page}:${p.agentCalibration?.denominator??p.document.calibrationProposal?.denominator}:${p.agentCalibration?.version??1}:${p.agentCalibration?.method??"source"}`,faces,edges,quantities:[{basis:'projected-area',unit:'m2',value:r.projected,features:faces.map(f=>f.id)},{basis:'gross-surface',unit:'m2',value:complete?faces.reduce((n,f)=>n+f.gross!,0):null,features:faces.map(f=>f.id)},{basis:'modelled-net-surface',unit:'m2',value:null,features:faces.map(f=>f.id)}],edgeGroupHeld:[...new Set(held)],findings:[r.reason,...r.consistency.globalIssues,proposalBoundaryProvenance(p.document)!.description,'Candidate geometry only. Review source, outline, scale, connections and product suitability. No commercial authorization.',...(r.connectivity?['Recorded source connections are preserved. Inferred connector lengths and drawing-relative bands follow the current scale; fixed physical construction rules are separate.']:[])],calibrationStatus:r.calibrationStatus,calibrationVersion:p.agentCalibration?.version??1,repeatabilityTolerance:s.policy.limitPercent,absoluteAccuracyVerified:false,quantityApproved:false,commercialAuthorized:false};
}
