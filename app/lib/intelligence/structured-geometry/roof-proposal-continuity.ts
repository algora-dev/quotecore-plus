/** Source-bounded numerical recovery for a native PDF candidate.
 *
 * Minimise source-vertex displacement subject to the original face gradients
 * and exact shared incidence, with independent plane offsets. Original outline
 * corners stay fixed. This does not assume a common eave, infer a missing face,
 * change pitch/fall, widen native tolerances, or approve a measurement/quote.
 */
import type {PdfEvidence,PdfPaths,XY} from './pdf-evidence';
import type {Dossier} from './roof-recognition';
import type {AgentCalibration} from '../owner-pilot/agent-calibration';
import {gradient} from './roof-proposal-planes';
import {parseProposalCorrection,proposalVertices,type ProposalCorrection} from './roof-proposal-correction';
import {roofProposalReview} from './roof-proposal-review';

export const PRECISION_RECOVERY_ALGORITHM='native-source-continuity-v1' as const;
export type PrecisionMovement={vertex:number;before:XY;after:XY;sourceRefs:string[];minimumStrokeWidthPoints:number;maximumDisplacementPoints:number;displacementPoints:number;displacementMetres:number;boundFraction:number};
export type PrecisionRecoveryReceipt={
 version:1;algorithm:typeof PRECISION_RECOVERY_ALGORITHM;sourceHash:string;page:number;inputFingerprint:string;
 status:'applied'|'not-needed'|'held'|'owner-preserved';reason:string;
 code?:'missing-source-precision';
 beforeGapCount:number;afterGapCount:number;maxMovementPoints:number;maxMovementMetres:number;maxBoundFraction:number;
 movements:PrecisionMovement[];correctionFingerprint?:string;constraintCount?:number;constraintRank?:number;
 commercialAuthorized:false;
};
type Review=NonNullable<ReturnType<typeof roofProposalReview>>;
type Equation={row:number[];first:number;second:number;rhs:number};
const key=(p:XY)=>p.join(',');
const dot=(a:number[],b:number[])=>a.reduce((sum,x,i)=>sum+x*b[i],0);
const finite=(x:number)=>Number.isFinite(x);
class PrecisionRecoveryError extends Error{constructor(message:string,readonly code?:PrecisionRecoveryReceipt['code']){super(message);}}
function requireEvidence(condition:unknown,message:string,code?:PrecisionRecoveryReceipt['code']):asserts condition{if(!condition)throw new PrecisionRecoveryError(message,code);}
function onSegment(p:XY,a:XY,b:XY,tolerance=1e-6){
 const dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy);if(!length)return false;
 const t=((p[0]-a[0])*dx+(p[1]-a[1])*dy)/(length*length);
 return t>=-1e-8&&t<=1+1e-8&&Math.abs(dx*(p[1]-a[1])-dy*(p[0]-a[0]))/length<=tolerance;
}
const gaps=(r:Review)=>r.consistency.edges.filter(e=>e.gap>1e-6).length;
async function sha(value:unknown){
 const bytes=new TextEncoder().encode(JSON.stringify(value));
 const output=await globalThis.crypto.subtle.digest('SHA-256',bytes);
 return Array.from(new Uint8Array(output),v=>v.toString(16).padStart(2,'0')).join('');
}
/** Scale is deliberately absent: this correction lives in source space.
 * Revalidation at the current scale remains mandatory before reusing it. */
export async function precisionInputFingerprint(p:PdfPaths){
 const refs=new Set(p.roofProposal?.lines.flatMap(l=>l.refs)??[]);
 return sha([PRECISION_RECOVERY_ALGORITHM,p.sourceHash,p.page,p.width,p.height,p.coordinateFrame??null,p.roofProposal??null,
  p.topology?.lines.filter(l=>refs.has(l.ref)).map(l=>[l.ref,l.a,l.b,l.style,l.precision??null])??[]]);
}
/** Refresh an old saved extraction only when the exact source geometry is
 * unchanged. Optional precision, unconfirmed boundary provenance and printed
 * scale text locations are the only metadata differences allowed. Scale values
 * and measured dimension evidence remain exact; object key order is immaterial.
 * Both documents have already passed parsePdfPaths at the worker boundary. */
export function samePdfGeometryForPrecisionRefresh(before:PdfPaths,after:PdfPaths){
 const normalize=(p:PdfPaths)=>{
  const c=JSON.parse(JSON.stringify(p)) as PdfPaths;
  for(const line of c.topology?.lines??[])delete line.precision;
  if(c.calibrationObservations)delete c.calibrationObservations.scaleMarks;
  if(c.roofProposal?.boundaryProvenance){
   const q=c.roofProposal,b=q.boundaryProvenance!;
   requireEvidence(b.basis==='adjacent-fill-union'&&b.purpose==='unconfirmed'&&JSON.stringify(b.sourceRefs)===JSON.stringify(q.outlineRefs)&&q.outlineRefs.every(id=>c.paths.some(path=>path.id===id&&path.paint==='fill')),'Boundary provenance does not match the original fill paths.');
   delete q.boundaryProvenance;
  }
  return c;
 };
 const canonical=(value:unknown):unknown=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>[k,canonical(v)])):value;
 try{return JSON.stringify(canonical(normalize(before)))===JSON.stringify(canonical(normalize(after)));}catch{return false;}
}
function allowedContext(p:PdfPaths,r:Review){
 const q=p.roofProposal;
 requireEvidence(q?.connectivity&&q.faces.length>1,'A connected native roof proposal is required for precision recovery.');
 requireEvidence(r.calibrated&&r.connectivity?.metresPerPoint,'Set a working scale before checking roof continuity.');
 requireEvidence(!r.consistency.scopeConflict&&!r.consistency.globalIssues.length&&!r.unrepresented.length&&!r.consistency.edges.some(e=>e.conflicts.length),'Source or roof-scope conflicts need review before a precision correction.');
 requireEvidence(r.placement&&r.placement.known===q.faces.length&&r.fall.length===q.faces.length,'Every affected face needs source-backed pitch and fall direction.');
 requireEvidence(q.faces.length<=80&&proposalVertices(p).length<=240,'This roof exceeds the bounded precision-recovery budget.');
 requireEvidence(q.connectivity.runs.every(g=>g.aConnected&&g.bConnected),'Open roof connections need source evidence before precision recovery.');
}

/** Modified Gram-Schmidt produces the minimum Euclidean displacement satisfying
 * an independent orthonormal row basis. A second orthogonalisation pass limits
 * cancellation; every original equation is checked again after solving. */
function minimumNorm(rows:number[][],rhs:number[],n:number){
 const basis:number[][]=[],values:number[]=[];
 for(let i=0;i<rows.length;i++){
  const row=[...rows[i]];let value=rhs[i];
  for(let pass=0;pass<2;pass++)for(let j=0;j<basis.length;j++){
   const amount=dot(row,basis[j]);
   for(let k=0;k<n;k++)row[k]-=amount*basis[j][k];
   value-=amount*values[j];
  }
  const length=Math.hypot(...row);
  if(length<=1e-10){requireEvidence(Math.abs(value)<1e-7,'Source plane constraints disagree; numerical recovery cannot resolve this roof.');continue;}
  basis.push(row.map(x=>x/length));values.push(value/length);
 }
 const displacement=Array(n).fill(0) as number[];
 for(let i=0;i<basis.length;i++)for(let j=0;j<n;j++)displacement[j]+=basis[i][j]*values[i];
 requireEvidence(displacement.every(finite)&&rows.every((r,i)=>Math.abs(dot(r,displacement)-rhs[i])<1e-7),'Precision constraints could not be reconciled within the source numeric limit.');
 return {displacement,rank:basis.length};
}

function deriveCorrection(p:PdfPaths,r:Review){
 allowedContext(p,r);
 const q=p.roofProposal!,vertices=proposalVertices(p),outline=new Set(q.outline.map(key));
 const incident=vertices.map(v=>r.proposal.faces.flatMap((f,i)=>f.some(point=>key(point)===key(v))?[i]:[]));
 const free=vertices.flatMap((v,i)=>!outline.has(key(v))&&incident[i].length?[i]:[]),positions=new Map(free.map((v,i)=>[v,i]));
 const n=free.length*2;requireEvidence(n>0,'This discrepancy cannot be corrected without changing the original roof outline.');
 const slopes=q.faces.map((_,i)=>gradient(r.fall.find(f=>f.face===i)!));
 const equations:Equation[]=[],boundaryRows:number[][]=[];
 for(let vi=0;vi<vertices.length;vi++){
  const v=vertices[vi],faces=incident[vi];
  for(const second of faces.slice(1)){
   const first=faces[0],g:XY=[slopes[first][0]-slopes[second][0],slopes[first][1]-slopes[second][1]],row=Array(n).fill(0);
   const pos=positions.get(vi);if(pos!==undefined){row[2*pos]=g[0];row[2*pos+1]=g[1];}
   equations.push({first,second,row,rhs:-g[0]*v[0]-g[1]*v[1]});
  }
  const pos=positions.get(vi);
  if(pos!==undefined)for(let k=0;k<q.outline.length;k++){
   const a=q.outline[k],b=q.outline[(k+1)%q.outline.length];if(!onSegment(v,a,b))continue;
   const dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy),row=Array(n).fill(0);
   row[2*pos]=-dy/length;row[2*pos+1]=dx/length;boundaryRows.push(row);
  }
 }
 requireEvidence(equations.length+boundaryRows.length<=1500,'This roof exceeds the precision constraint budget.');
 // Eliminate independent plane offsets through a spanning forest. Each root
 // has an arbitrary local datum; no equality between eave heights is imposed.
 const offsets:(number[]|undefined)[]=Array(slopes.length),constants=Array(slopes.length).fill(0);
 for(let root=0;root<slopes.length;root++){
  if(offsets[root])continue;offsets[root]=Array(n).fill(0);const queue=[root];
  for(let at=0;at<queue.length;at++)for(const e of equations){
   const from=queue[at];if(e.first!==from&&e.second!==from)continue;
   const forward=e.first===from,to=forward?e.second:e.first;if(offsets[to])continue;
   const sign=forward?1:-1;offsets[to]=offsets[from]!.map((x,k)=>x+sign*e.row[k]);constants[to]=constants[from]-sign*e.rhs;queue.push(to);
  }
 }
 const rows=equations.map(e=>e.row.map((x,k)=>x+offsets[e.first]![k]-offsets[e.second]![k]));
 const rhs=equations.map(e=>e.rhs-constants[e.first]+constants[e.second]);
 rows.push(...boundaryRows);rhs.push(...boundaryRows.map(()=>0));
 const solved=minimumNorm(rows,rhs,n),displacement=solved.displacement;
 const heights=offsets.map((v,i)=>dot(v!,displacement)+constants[i]);
 requireEvidence(equations.every(e=>Math.abs(dot(e.row,displacement)+heights[e.first]-heights[e.second]-e.rhs)<1e-7),'Source continuity residual remains too large.');
 const moves=free.flatMap((vi,i)=>Math.hypot(displacement[2*i],displacement[2*i+1])>1e-10?[{vertex:vi,point:[vertices[vi][0]+displacement[2*i],vertices[vi][1]+displacement[2*i+1]] as XY}]:[]);
 const correction=parseProposalCorrection(p,{sourceHash:p.sourceHash,page:p.page,moves,directions:[]});
 const movements=validatePrecisionMoves(p,r,correction);
 return {correction,movements,constraintCount:rows.length,constraintRank:solved.rank};
}

/** This source bound is checked independently of the linear solver. Passing it
 * alone is insufficient: the unchanged native graph/plane validators follow. */
export function validatePrecisionMoves(p:PdfPaths,r:Review,c:ProposalCorrection):PrecisionMovement[]{
 requireEvidence(c.sourceHash===p.sourceHash&&c.page===p.page&&!c.directions.length,'Precision recovery cannot change source, pitch or fall direction.');
 const q=p.roofProposal!,vertices=proposalVertices(p),widths=new Map(p.topology?.lines.map(l=>[l.ref,l.precision?.widthPoints])??[]),seen=new Set<number>();
 return c.moves.map(m=>{
  requireEvidence(Number.isInteger(m.vertex)&&!seen.has(m.vertex)&&!!vertices[m.vertex],'Precision correction has an invalid vertex identity.');seen.add(m.vertex);
  const v=vertices[m.vertex];requireEvidence(!q.outline.some(x=>key(x)===key(v)),'Original roof outline corners must remain fixed.');
  requireEvidence(m.point.length===2&&m.point.every(finite)&&m.point[0]>=0&&m.point[0]<=p.width&&m.point[1]>=0&&m.point[1]<=p.height,'Precision correction leaves the original drawing frame.');
  for(let i=0;i<q.outline.length;i++){const a=q.outline[i],b=q.outline[(i+1)%q.outline.length];if(onSegment(v,a,b))requireEvidence(onSegment(m.point,a,b,1e-7),'Intermediate boundary vertices must stay on their original boundary.');}
  const refs=[...new Set(r.edges.flatMap((e,i)=>e.faces.length===2&&onSegment(v,e.a,e.b)?r.consistency.edges[i].sourceRefs:[]))].sort();
  requireEvidence(refs.length&&refs.every(ref=>typeof widths.get(ref)==='number'&&widths.get(ref)!>0),'Original stroke-width evidence is missing for a roof junction. Re-extract this page with the current native worker.','missing-source-precision');
  const minimumStrokeWidthPoints=Math.min(...refs.map(ref=>widths.get(ref)!)),maximumDisplacementPoints=Math.min(minimumStrokeWidthPoints/2,q.connectivity!.tolerancePoints);
  const displacementPoints=Math.hypot(m.point[0]-v[0],m.point[1]-v[1]);
  requireEvidence(displacementPoints<=maximumDisplacementPoints+1e-10,'Required roof correction exceeds the original source-stroke precision. Review the drawing geometry.');
  return {vertex:m.vertex,before:[...v] as XY,after:[...m.point] as XY,sourceRefs:refs,minimumStrokeWidthPoints,maximumDisplacementPoints,displacementPoints,displacementMetres:displacementPoints*r.connectivity!.metresPerPoint!,boundFraction:displacementPoints/maximumDisplacementPoints};
 });
}

function validateNative(before:Review,after:Review,p:PdfPaths){
 requireEvidence(!after.consistency.scopeConflict&&!after.consistency.globalIssues.length&&!after.unrepresented.length&&!after.consistency.edges.some(e=>e.conflicts.length||e.gap>1e-6),'Native source or plane validation still requires review after the bounded correction.');
 requireEvidence(after.placement?.known===before.placement?.known&&after.placement?.groups===before.placement?.groups,'Precision recovery cannot change roof-group scope.');
 requireEvidence(after.proposal.faces.length===before.proposal.faces.length&&JSON.stringify(after.edges.map(e=>[e.kind,e.faces]))===JSON.stringify(before.edges.map(e=>[e.kind,e.faces])),'Precision recovery changed face/edge identity or classification.');
 requireEvidence(p.roofProposal!.outline.every(a=>after.proposal.outline.some(b=>key(a)===key(b))),'Precision recovery changed an original outline corner.');
 requireEvidence(before.projected!==null&&after.projected!==null&&Math.abs(before.projected-after.projected)<=Math.max(1e-8,before.projected*1e-10),'Precision recovery changed the total projected roof area.');
 requireEvidence(JSON.stringify(before.fall)===JSON.stringify(after.fall),'Precision recovery changed source pitch or fall direction.');
}

export async function recoverRoofProposal(p:PdfPaths,d?:Dossier,cal?:AgentCalibration,ownerCorrection?:ProposalCorrection):Promise<{correction?:ProposalCorrection;receipt:PrecisionRecoveryReceipt}>{
 const inputFingerprint=await precisionInputFingerprint(p);
 const receipt:PrecisionRecoveryReceipt={version:1,algorithm:PRECISION_RECOVERY_ALGORITHM,sourceHash:p.sourceHash,page:p.page,inputFingerprint,status:'held',reason:'Precision recovery has not completed.',beforeGapCount:0,afterGapCount:0,maxMovementPoints:0,maxMovementMetres:0,maxBoundFraction:0,movements:[],commercialAuthorized:false};
 if(ownerCorrection)return {correction:ownerCorrection,receipt:{...receipt,status:'owner-preserved',reason:'Existing owner geometry corrections are preserved. Automatic precision recovery does not replace them.'}};
 try{
  const before=roofProposalReview(p,d,undefined,cal);requireEvidence(before,'No source roof proposal is available for precision recovery.');
  receipt.beforeGapCount=gaps(before);receipt.afterGapCount=receipt.beforeGapCount;
  if(!receipt.beforeGapCount)return {receipt:{...receipt,status:'not-needed',reason:'No shared-plane precision discrepancy requires correction.'}};
  const result=deriveCorrection(p,before),after=roofProposalReview(p,d,result.correction,cal);requireEvidence(after,'Corrected native roof could not be reconstructed.');
  validateNative(before,after,p);
  return {correction:result.correction,receipt:{...receipt,status:'applied',reason:'Source-bounded junction precision recovered; original outline, pitch, face and edge identities preserved. Native geometry validation passed.',afterGapCount:gaps(after),movements:result.movements,
   maxMovementPoints:Math.max(0,...result.movements.map(m=>m.displacementPoints)),maxMovementMetres:Math.max(0,...result.movements.map(m=>m.displacementMetres)),maxBoundFraction:Math.max(0,...result.movements.map(m=>m.boundFraction)),
   constraintCount:result.constraintCount,constraintRank:result.constraintRank,correctionFingerprint:await sha(result.correction)}};
 }catch(error){return {receipt:{...receipt,status:'held',reason:error instanceof Error?error.message:'Precision recovery is unavailable; retain the original source geometry for review.',...(error instanceof PrecisionRecoveryError&&error.code?{code:error.code}:{})}};}
}

/** Call after extraction/calibration and before native agent review. A persisted
 * result stays review-only. Owner edits are never mistaken for automatic ones;
 * stale automatic corrections are recomputed from the unchanged source. */
export async function preparePdfPrecision(evidence:PdfEvidence,d?:Dossier):Promise<PdfEvidence>{
 if(!evidence.document.roofProposal)return evidence;
 const current=evidence.precisionRecovery,correction=evidence.proposalCorrection;
 const owned=!!(correction&&current?.status==='applied'&&current.algorithm===PRECISION_RECOVERY_ALGORITHM&&current.correctionFingerprint===await sha(correction));
 if(correction&&!owned){
  if(current?.status==='owner-preserved')return evidence;
  const result=await recoverRoofProposal(evidence.document,d,evidence.agentCalibration,correction);
  return {...evidence,precisionRecovery:result.receipt};
 }
 // Source-space recovery is deterministic. Recompute/validate against current
 // calibration, including after reopening or a scale change. This also avoids
 // trusting a cached receipt as an authority to bypass native checks.
 const result=await recoverRoofProposal(evidence.document,d,evidence.agentCalibration);
 const {proposalCorrection:oldCorrection,precisionRecovery:oldReceipt,...rest}=evidence;
 if(owned&&JSON.stringify(current)===JSON.stringify(result.receipt)&&JSON.stringify(correction)===JSON.stringify(result.correction))return evidence;
 return {...rest,...(result.correction?{proposalCorrection:result.correction}:{}),precisionRecovery:result.receipt};
}
