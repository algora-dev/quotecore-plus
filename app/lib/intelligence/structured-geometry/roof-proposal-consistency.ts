/** Final review-only audit of the existing native noded face graph.
 * Connectivity is not proof of a roof junction. Never add, move or approve an
 * edge just because adjoining classifications would make a plausible roof. */
import type {XY,RoofProposal,PdfPaths} from './pdf-evidence';
import type {ProposalEdgeKind,FallDirection} from './roof-proposal-planes';
import {area,fromRing,intersect,unionAll} from '../../takeoff/offcuts/core/regions';

export type ReviewEdge={a:XY;b:XY;kind:ProposalEdgeKind;projected:number|null;physical:number|null;faces:number[];incidence:{face:number;rise:number;along:number;actualAlong:number}[]};
type Run={a:XY;b:XY;refs:string[]};
type Gap={a:XY;b:XY;maxGap:number};
/** One physical-eligibility rule for the legacy totals, guided review and cost
 * projection. Observed candidate lengths stay available separately. */
export function roofProposalPhysicalHeld(audit:{scopeConflict:boolean;edges:readonly {conflicts:readonly string[];gap:number}[]},index:number):boolean{
 const edge=audit.edges[index];
 return audit.scopeConflict||!edge||edge.conflicts.length>0||!Number.isFinite(edge.gap)||edge.gap>1e-6;
}
const EPS=1e-4; // PDF points, only to match already-noded edges; not a repair tolerance.
const distance=(a:XY,b:XY)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
function coverage(e:{a:XY;b:XY},runs:Run[]){
 const dx=e.b[0]-e.a[0],dy=e.b[1]-e.a[1],l=Math.hypot(dx,dy);if(l<EPS)return {fraction:0,refs:[] as string[]};
 const intervals:{lo:number;hi:number;refs:string[]}[]=[];
 for(const r of runs){
  if([r.a,r.b].some(p=>Math.abs((p[0]-e.a[0])*dy-(p[1]-e.a[1])*dx)/l>EPS))continue;
  const t=[r.a,r.b].map(p=>((p[0]-e.a[0])*dx+(p[1]-e.a[1])*dy)/l).sort((a,b)=>a-b);
  const lo=Math.max(0,t[0]),hi=Math.min(l,t[1]);if(hi-lo>EPS)intervals.push({lo,hi,refs:r.refs});
 }
 intervals.sort((a,b)=>a.lo-b.lo);let end=0,total=0;for(const i of intervals){total+=Math.max(0,i.hi-Math.max(end,i.lo));end=Math.max(end,i.hi);}
 return {fraction:Math.min(1,total/l),refs:[...new Set(intervals.flatMap(i=>i.refs))]};
}
const full=(e:{a:XY;b:XY},c:{fraction:number})=>(1-c.fraction)*distance(e.a,e.b)<=EPS;
const id=(i:number)=>`E${i+1}`;
/** Numbering is deterministic for a given saved proposal and correction, not a
 * persistent ID across fresh extraction. Both faces reference the same edge. */
export function auditRoofProposal(proposal:RoofProposal,edges:ReviewEdge[],runs:Run[],fall:FallDirection[],gaps:Gap[]=[],source?:Pick<PdfPaths,'width'|'height'|'topology'>){
 // Verify that the original consolidated axis is actually supported by a
 // referenced original stroke, before trusting the adjusted graph. This uses
 // the worker's existing consolidation envelope, not a new snapping limit.
 const raw=source?.topology?new Map(source.topology.lines.map(l=>[l.ref,l])):null;
 const tolerance=source?Math.min(9,Math.max(source.width,source.height)*.0075):0;
 const unsupported=new Set<string>();
 if(raw)for(const run of proposal.lines.filter(l=>l.preferred)){
  const dx=run.b[0]-run.a[0],dy=run.b[1]-run.a[1],length=Math.hypot(dx,dy);
  const matched=length>EPS&&run.refs.some(ref=>{const l=raw.get(ref);if(!l||l.style!=='solid')return false;const n=distance(l.a,l.b);if(n<EPS||Math.abs(dx*(l.b[1]-l.a[1])-dy*(l.b[0]-l.a[0]))/(n*length)>=.035)return false;
   const [a,b]=distance(run.a,l.a)+distance(run.b,l.b)<=distance(run.a,l.b)+distance(run.b,l.a)?[l.a,l.b]:[l.b,l.a];
   const along=(p:XY,q:XY)=>Math.abs((p[0]-q[0])*dx+(p[1]-q[1])*dy)/length,across=(p:XY,q:XY)=>Math.abs((p[0]-q[0])*dy-(p[1]-q[1])*dx)/length;
   return Math.max(along(a,run.a),along(b,run.b))<=Math.min(tolerance*1.2,Math.min(length,n)*.23)+EPS&&Math.max(across(a,run.a),across(b,run.b))<=Math.min(tolerance*.68,Math.min(length,n)*.18)+EPS;
  });
  if(!matched)for(const ref of run.refs)unsupported.add(ref);
 }
 const outline=proposal.outline.map((a,i)=>({a,b:proposal.outline[(i+1)%proposal.outline.length],refs:proposal.outlineRefs}));
 const hasDirection=new Set(fall.map(f=>f.face));
 const details=edges.map((e,i)=>{
  const perimeter=full(e,coverage(e,outline)),support=coverage(e,runs),supported=full(e,support);
  const issues:string[]=[],conflicts:string[]=[];
  if(e.faces.length!==new Set(e.faces).size||e.faces.length<1||e.faces.length>2)conflicts.push('Invalid shared-face incidence');
  if(e.faces.length===1&&!perimeter)conflicts.push('Interior boundary has no neighbouring face');
  if(e.faces.length===2&&perimeter)conflicts.push('Two faces claim an external boundary');
  if(!perimeter&&!supported)conflicts.push('No complete preferred source-run support for this edge');
  if(!perimeter&&support.refs.some(ref=>unsupported.has(ref)))conflicts.push('Preferred run does not align with its referenced original strokes');
  if(e.incidence.length!==e.faces.length)issues.push('Pitch or fall direction missing on an adjoining face');
  if(e.incidence.length===2&&Math.abs(e.incidence[0].actualAlong-e.incidence[1].actualAlong)>.02)issues.push('Adjoining faces disagree on the slope along this line; verify its endpoints or directions');
  if(e.kind==='uncertain'||e.kind==='slope-break'||e.kind==='high-edge-candidate')issues.push('Component classification requires review');
  if(e.kind==='coplanar-seam')issues.push('Same-plane division; check whether the line is only drawing detail');
  const gap=Math.max(0,...gaps.filter(g=>((distance(g.a,e.a)<EPS&&distance(g.b,e.b)<EPS)||(distance(g.b,e.a)<EPS&&distance(g.a,e.b)<EPS))).map(g=>g.maxGap));
  if(gap>1e-6)issues.push(`Shared elevation mismatch ${(gap*1000).toFixed(2)} mm`);
  // Constraints from a known face, not a guess from the name of its neighbour.
  const possibleKinds=e.faces.length===2&&e.incidence.length===1?e.incidence[0].rise>0?['valley','slope-break','coplanar-seam']:e.incidence[0].rise<0?[e.incidence[0].along===0?'ridge':'hip (including broken hip)','slope-break','coplanar-seam']:['coplanar-seam','slope-break']:[];
  const faceFlow=e.faces.map(face=>{const inc=e.incidence.find(i=>i.face===face);return {face,flow:!inc?'unknown':inc.rise>0?'towards':inc.rise<0?'away':'along or flat'};});
  const inferredJoins=(proposal.connectivity?.joins??[]).filter(j=>proposal.lines[j.run]?.refs.some(ref=>support.refs.includes(ref)));
  const connections=[e.a,e.b].map(p=>edges.flatMap((other,j)=>i!==j&&(distance(p,other.a)<EPS||distance(p,other.b)<EPS)?[{edge:id(j),kind:other.kind,faces:other.faces}]:[]));
  if(connections.some(c=>!c.length))conflicts.push('Unconnected component endpoint');
  return {id:id(i),faces:e.faces,kind:e.kind,perimeter,sourceRefs:perimeter?proposal.outlineRefs:support.refs,sourceCoverage:perimeter?1:support.fraction,inferredJoins,connections,faceFlow,possibleKinds,gap,conflicts,issues:[...conflicts,...issues]};
 });
 const globalIssues:string[]=[];let scopeConflict=false;
 try{const scope=fromRing(proposal.outline.map(([x,y])=>({x,y}))),regions=proposal.faces.map(f=>fromRing(f.map(([x,y])=>({x,y}))));
 const combined=unionAll(regions),inside=area(intersect(combined,scope)),total=area(combined),sum=regions.reduce((s,r)=>s+area(r),0),tol=Math.max(1e-5,area(scope)*1e-8);
 if(sum-total>tol){scopeConflict=true;globalIssues.push('Roof faces overlap in plan; verify roof levels or duplicated scope');}if(total-inside>tol){scopeConflict=true;globalIssues.push('Roof face extends outside the proposed outline');}if(area(scope)-inside>tol)globalIssues.push('Roof outline contains an uncovered region');}catch{scopeConflict=true;globalIssues.push('Could not validate complete outline coverage');}
 if(!edges.length)globalIssues.push('No validated face-edge graph available');
 const faces=proposal.faces.map((shape,face)=>{const adjacent=details.filter(e=>e.faces.includes(face));return {face,number:face+1,shape,downhill:fall.find(f=>f.face===face)?.downhill??null,pitch:fall.find(f=>f.face===face)?.pitch??null,edges:adjacent.map(e=>e.id),neighbours:[...new Set(adjacent.flatMap(e=>e.faces).filter(n=>n!==face))].sort((a,b)=>a-b),reviewEdges:adjacent.filter(e=>e.issues.length).map(e=>e.id),needsReview:!hasDirection.has(face)||!adjacent.length||adjacent.some(e=>e.issues.length>0)||globalIssues.length>0};});
 return {edges:details,faces,globalIssues,scopeConflict,commercialAuthorized:false as const};
}
/** Place face numbers inside even a concave polygon. Use the widest interior
 * interval at candidate scanlines rather than a vertex average outside it. */
export function faceLabelPoint(ring:XY[]):XY{
 const ys=[...new Set(ring.map(p=>p[1]))].sort((a,b)=>a-b);let best:XY=ring[0],width=0;
 for(let i=1;i<ys.length;i++){const y=(ys[i-1]+ys[i])/2;const xs=ring.flatMap((a,j)=>{const b=ring[(j+1)%ring.length];return (a[1]>y)!==(b[1]>y)?[a[0]+(b[0]-a[0])*(y-a[1])/(b[1]-a[1])]:[];}).sort((a,b)=>a-b);for(let k=0;k+1<xs.length;k+=2){if(xs[k+1]-xs[k]>width){width=xs[k+1]-xs[k];best=[(xs[k]+xs[k+1])/2,y];}}}
 return best;
}
