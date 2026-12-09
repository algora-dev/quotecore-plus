/** Review-only native roof candidate. Reuse existing corner and plane solvers;
 * never feed derived centreline geometry to the commercial selection contract. */
import {classifyOutlineVertices} from '../../takeoff/outlineGeometry';
import {analyse,classifyEdgeIncidence,type GeometryDocument,type Vec} from './core';
import {solveCommonEaves} from './roof-plan-review';
import {reconstruct} from './reconstruct';
import {proposalHipKind,reconstructFromFallEvidence} from './roof-proposal-planes';
import type {PdfPaths,XY} from './pdf-evidence';
import {signedArea} from '../../takeoff/offcuts/core/math';
import {area,fromRing,subtract,unionAll} from '../../takeoff/offcuts/core/regions';
import type {Dossier} from './roof-recognition';
import {applyProposalCorrection,type ProposalCorrection} from './roof-proposal-correction';
import {effectiveAgentCalibration,scaledProposalConnectivity,calibrationReadyForHandoff,type AgentCalibration} from '../owner-pilot/agent-calibration';
import {auditRoofProposal,roofProposalPhysicalHeld,type ReviewEdge} from './roof-proposal-consistency';
export function roofProposalReview(p:PdfPaths,d?:Dossier,correction?:ProposalCorrection,calibrationOverride?:AgentCalibration){
 if(!p.roofProposal)return null;
 const {proposal,fall,effectiveRuns}=applyProposalCorrection(p,correction);
 const corners=classifyOutlineVertices(proposal.outline.map(([x,y])=>({x,y})));
 const preferred=effectiveRuns?effectiveRuns.map(g=>({...proposal.lines[g.run],a:g.a,b:g.b})):proposal.lines.filter(l=>l.preferred);
 const nearest=(a:XY)=>corners.filter(v=>v.cornerType!=='collinear'&&Math.hypot(v.x-a[0],v.y-a[1])<=5);
 // A corner is evidence, not a mandate: mono-pitch and stepped roofs need no invented valley.
 const runs=preferred.map(l=>{const matches=[...nearest(l.a),...nearest(l.b)];const corner=matches.length===1?matches[0]:undefined;return {...l,hint:corner?.cornerType==='concave'?'possible valley':corner?.cornerType==='convex'?'possible hip':'junction to classify'};});
 const page=d?.sourceHash===p.sourceHash?d.pages.find(x=>x.page===p.page):undefined;
 const pitches=[...new Set(page?.hits.filter(h=>h.kind==='pitch').flatMap(h=>h.degrees)??[])];
 const pitch=pitches.length===1?pitches[0]:null;
 const calibration=p.calibrationProposal;
 // Two independent directionally distinct exact labelled spans corroborate scale;
 // no use of a lone printed ratio as approved calibration.
 const independent=!!calibration?.dimensions.some((a,i)=>calibration.dimensions.slice(i+1).some(b=>{
  const ax=a.b[0]-a.a[0],ay=a.b[1]-a.a[1],bx=b.b[0]-b.a[0],by=b.b[1]-b.a[1];return Math.abs(ax*by-ay*bx)/(Math.hypot(ax,ay)*Math.hypot(bx,by))>.2;
 }));
 // A user-confirmed scale is a conditional measurement, not independent proof.
 const factor=calibrationOverride?effectiveAgentCalibration(p,calibrationOverride):independent?calibration!.denominator*.0254/72:null;
 const calibrated=factor!==null;
 const calibrationStatus:'verified'|'owner-confirmed'|'provisional'|'missing'=calibrationOverride?.method==='provisional'?'provisional':calibrationOverride?.status??(calibrationOverride?(calibrationOverride.method==='corroborated'||calibrationOverride.method==='derived'?'verified':'owner-confirmed'):independent?'verified':'missing');
 const calibrationVerified=calibrationOverride?calibrationReadyForHandoff(p,calibrationOverride):independent;
 const connectivity=scaledProposalConnectivity(p,calibrationOverride??(independent?{sourceHash:p.sourceHash,page:p.page,denominator:calibration!.denominator,method:'corroborated',refs:calibration!.dimensions.map(x=>x.ref)}:undefined));
 let uncovered:number|null=null;
 let faceMeasurements:{face:number;projected:number|null;pitch:number|null;downhill:number|null;surface:number|null}[]=[];
 let edges:ReviewEdge[]=[];let projected:number|null=null,model:ReturnType<typeof reconstruct>|null=null,placement:ReturnType<typeof reconstructFromFallEvidence>=null,reason='Verify the roof outline, face pitch and fall direction.';
 if(proposal.faces.length){try{
  const scale=factor??1;
  const doc:GeometryDocument={schemaVersion:1,format:'pdf',sourceHash:p.sourceHash,basis:'planar-linework',engine:'review-only derived PDF roof proposal',units:'conditional metres',origin:[0,0,0],faces:proposal.faces.map((f,i)=>({id:`proposal-${i+1}`,sourceRefs:proposal.outlineRefs,outer:f.map(([x,y]):Vec=>[x*scale,y*scale,0]),holes:[]})),inventory:{},layers:{},issues:['Derived roof proposal; scope and coordinates require review']};
  const plan=analyse(doc);
  // Surface area of an individual known-pitch face does not require its
  // absolute elevation or every adjoining face to be classified.
  faceMeasurements=plan.faces.map((f,i)=>{const dir=fall.find(v=>v.face===i),projected=factor===null?null:f.grossPlan;return {face:i,projected,pitch:dir?.pitch??null,downhill:dir?.downhill??null,surface:projected!==null&&dir?projected/Math.cos(dir.pitch*Math.PI/180):null};});
  if(factor!==null&&plan.overlap<=1e-7){projected=plan.faces.reduce((s,f)=>s+f.grossPlan,0);uncovered=area(subtract(fromRing(proposal.outline.map(([x,y])=>({x:x*factor,y:y*factor}))),unionAll(doc.faces.map(f=>fromRing(f.outer.map(([x,y])=>({x,y})))))));}
  // Match each projected shared boundary to its independently read fall direction.
  // This is semantic preview only; a small angular tolerance accommodates derived
  // centreline rounding, never the native physical continuity/length checks.
  const gradients=new Map(fall.map(f=>{const angle=f.downhill*Math.PI/180,slope=Math.tan(f.pitch*Math.PI/180);return [`proposal-${f.face+1}`,[-slope*Math.cos(angle),-slope*Math.sin(angle)]];}));
  edges=plan.edges.map(e=>{const dx=e.b[0]-e.a[0],dy=e.b[1]-e.a[1],length=Math.hypot(dx,dy);const incidence=e.faces.flatMap(id=>{const face=doc.faces.find(f=>f.id===id)!,g=gradients.get(id);if(!g)return [];const sign=Math.sign(signedArea(face.outer.map(([x,y])=>({x,y}))));const side=face.outer.findIndex((a,i)=>{const b=face.outer[(i+1)%face.outer.length],sx=b[0]-a[0],sy=b[1]-a[1],l=Math.hypot(sx,sy);return l>0&&[e.a,e.b].every(p=>Math.abs((p[0]-a[0])*sy-(p[1]-a[1])*sx)/l<1e-6&&((p[0]-a[0])*sx+(p[1]-a[1])*sy)/l>=-1e-6&&((p[0]-a[0])*sx+(p[1]-a[1])*sy)/l<=l+1e-6);});if(side<0)return [];const a=face.outer[side],b=face.outer[(side+1)%face.outer.length],sx=b[0]-a[0],sy=b[1]-a[1],l=Math.hypot(sx,sy);const zero=(v:number)=>Math.abs(v)<Math.hypot(...g)*Math.sin(2*Math.PI/180)?0:v;return [{id,hole:false,rise:zero(sign*(-sy*g[0]+sx*g[1])/l),parallel:Math.abs(zero((dx*g[0]+dy*g[1])/length)),along:zero((dx*g[0]+dy*g[1])/length),actualAlong:(dx*g[0]+dy*g[1])/length}];});const sameSlope=incidence.length===2&&Math.abs(incidence[0].along-incidence[1].along)<.02;const ga=gradients.get(e.faces[0]),gb=gradients.get(e.faces[1]);const kind=incidence.length===e.faces.length&&(e.faces.length===1||sameSlope)?classifyEdgeIncidence(incidence,incidence.every(i=>i.parallel===0),!!ga&&!!gb&&Math.hypot(ga[0]-gb[0],ga[1]-gb[1])<1e-8):'uncertain';const a:XY=[e.a[0]/scale,e.a[1]/scale],b:XY=[e.b[0]/scale,e.b[1]/scale];const classified=proposalHipKind(kind,a,b,proposal.outline,corners);return {a,b,faces:e.faces.map(id=>doc.faces.findIndex(f=>f.id===id)),incidence:incidence.map(i=>({face:doc.faces.findIndex(f=>f.id===i.id),rise:i.rise,along:i.along,actualAlong:i.actualAlong})),kind:classified,projected:factor===null?null:length,physical:factor!==null&&classified!=='uncertain'&&classified!=='slope-break'&&classified!=='coplanar-seam'&&incidence.length===e.faces.length&&(e.faces.length===1||sameSlope)?length*Math.hypot(1,incidence.reduce((n,i)=>n+i.actualAlong,0)/incidence.length):null};});
  if(factor!==null&&fall.length){
   placement=reconstructFromFallEvidence(doc,'roof-proposal',fall);
   if(placement){model=placement.result;const placed=placement.groupResults.reduce((n,g)=>n+g.result.selected,0),maxGap=Math.max(...placement.groupResults.map(g=>g.maxGap));reason=placement.complete?`Review inferred roof planes and original drawing scope. Maximum shared-edge elevation discrepancy ${(maxGap*1000).toFixed(2)} mm.`:`${placed}/${proposal.faces.length} faces reconstructed in ${placement.groups} separate connected group(s). Relative heights between groups and any missing directions need review.`;}
  }else if(factor!==null&&pitch!==null){const solved=solveCommonEaves(doc,'roof-proposal',pitch,0,'Printed pitch; relative candidate datum');if(solved.reconstruction){model=reconstruct(doc,'roof-proposal',solved.reconstruction);reason='Review inferred roof planes and original drawing scope.';}else reason=solved.reason??reason;}
  else if(factor===null)reason='Calibration needs review. Outline, junctions and directions are still available.';
 }catch{reason='Candidate planes could not be validated. Review the original outline and junctions.';}}
 // Keep source runs which failed to form a face visible as unresolved. Use original
 // centres to compare; never treat an unmatched line as measured length.
 const dist=(p:XY,e:{a:XY;b:XY})=>{const dx=e.b[0]-e.a[0],dy=e.b[1]-e.a[1],l=dx*dx+dy*dy,t=l?Math.max(0,Math.min(1,((p[0]-e.a[0])*dx+(p[1]-e.a[1])*dy)/l)):0;return Math.hypot(p[0]-e.a[0]-t*dx,p[1]-e.a[1]-t*dy);};
 const unrepresented=runs.filter(r=>![r.a,[(r.a[0]+r.b[0])/2,(r.a[1]+r.b[1])/2] as XY,r.b].every(p=>edges.some(e=>dist(p,e)<=(effectiveRuns?1e-5:5))));
 // Final graph audit uses both incident faces, complete run coverage and
 // connections at both ends. Keep unsupported lines in the overlay, not in
 // the named physical component totals. No topology is invented by this pass.
 const continuityGaps=placement?placement.groupResults.flatMap(g=>g.result.gaps):model?.gaps??[];
 const consistency=auditRoofProposal(proposal,edges,runs,fall,factor!==null?continuityGaps.map(g=>({a:[g.a[0]/factor,g.a[1]/factor],b:[g.b[0]/factor,g.b[1]/factor],maxGap:g.maxGap})):[],p);
 // A broken hip is a hip for the physical ledger, not another product.
 const componentTotals=Object.entries(edges.reduce<Record<string,{segments:number;projected:number;physical:number;projectedKnown:number;physicalKnown:number}>>((totals,e,i)=>{const held=consistency.scopeConflict||consistency.edges[i].conflicts.length>0,physicalHeld=roofProposalPhysicalHeld(consistency,i);if(e.kind==='coplanar-seam'&&!held)return totals;const key=held?'unresolved-geometry':e.kind==='broken_hip'?'hip':e.kind,t=totals[key]??={segments:0,projected:0,physical:0,projectedKnown:0,physicalKnown:0};t.segments++;if(e.projected!==null){t.projected+=e.projected;t.projectedKnown++;}if(!physicalHeld&&e.physical!==null){t.physical+=e.physical;t.physicalKnown++;}return totals;},{})).map(([kind,t])=>({kind,...t}));
 if(calibrationStatus==='provisional')reason='Provisional 1:100 working scale. Confirm a source dimension before native draft handoff. '+reason;
 return {proposal,fall,corners,runs,edges,unrepresented,independent,calibrated,calibrationVerified,calibrationStatus,connectivity,projected,uncovered,pitch,model,placement,reason,faceMeasurements,componentTotals,consistency,commercialAuthorized:false as const};
}
