/** Review-only plane placement using original fall arrows. The native solver
 * still reports every inconsistent shared elevation; no tolerance is widened. */
import {analyse,type GeometryDocument,type Vec,type EdgeKind} from './core';
import {reconstruct,type PlaneEvidence} from './reconstruct';
import type {XY} from './pdf-evidence';
export type FallDirection={face:number;pitch:number;downhill:number;reference?:string;labelPoint?:XY};
export type ProposalEdgeKind=EdgeKind|'broken_hip';
export const gradient=(f:FallDirection):XY=>{const a=f.downhill*Math.PI/180,s=Math.tan(f.pitch*Math.PI/180);return [-s*Math.cos(a),-s*Math.sin(a)];};
/** ScanAssist's broken hip is a high diagonal joining internal junctions, not a
 * second flashing. The gradient determines high/low, never angle alone. */
export function proposalHipKind(kind:EdgeKind,a:XY,b:XY,outline:XY[],corners:{x:number;y:number;cornerType:string}[]):ProposalEdgeKind{
 if(kind!=='hip')return kind;
 const distance=(p:XY,q:XY,r:XY)=>{const dx=r[0]-q[0],dy=r[1]-q[1],l=dx*dx+dy*dy,t=l?Math.max(0,Math.min(1,((p[0]-q[0])*dx+(p[1]-q[1])*dy)/l)):0;return Math.hypot(p[0]-q[0]-t*dx,p[1]-q[1]-t*dy);};
 const onBoundary=(p:XY)=>outline.some((q,i)=>distance(p,q,outline[(i+1)%outline.length])<.01);
 if([a,b].some(p=>corners.some(c=>c.cornerType==='concave'&&Math.hypot(p[0]-c.x,p[1]-c.y)<.01)))return 'uncertain';
 if(!onBoundary(a)&&!onBoundary(b))return 'broken_hip';
 return [a,b].some(p=>corners.some(c=>c.cornerType==='convex'&&Math.hypot(p[0]-c.x,p[1]-c.y)<.01))?'hip':'uncertain';
}
export function reconstructFromFallEvidence(doc:GeometryDocument,layer:string,fall:FallDirection[]){
 const planar=analyse(doc);
 if(planar.overlap>1e-7||planar.issues.includes('Non-manifold or ambiguous shared boundary'))return null;
 const byId=new Map(fall.filter(f=>Number.isInteger(f.face)&&f.face>=0&&f.face<doc.faces.length&&Number.isFinite(f.pitch)&&f.pitch>=0&&f.pitch<=75&&Number.isFinite(f.downhill)&&f.downhill>=0&&f.downhill<360).map(f=>[doc.faces[f.face].id,f]));
 const gs=new Map([...byId].map(([id,f])=>[id,gradient(f)]));
 const shared=planar.edges.filter(e=>e.faces.length===2&&e.faces.every(id=>byId.has(id)));
 // Reconstruct every connected known-direction group independently. Their zero
 // heights are local datums, never evidence that disconnected roofs share a level.
 // Keep the largest result for existing callers; review callers use groupResults.
 const groups:string[][]=[],unseen=new Set(byId.keys());
 while(unseen.size){const seed=unseen.values().next().value!;const group=[seed];unseen.delete(seed);for(let i=0;i<group.length;i++)for(const e of shared.filter(e=>e.faces.includes(group[i])))for(const id of e.faces)if(unseen.delete(id))group.push(id);groups.push(group);}
 groups.sort((a,b)=>b.length-a.length||a[0].localeCompare(b[0]));if(!groups.length)return null;
 const at=(id:string,v:Vec)=>{const a=doc.faces.find(f=>f.id===id)!.outer[0],g=gs.get(id)!;return g[0]*(v[0]-a[0])+g[1]*(v[1]-a[1]);};
 const groupResults=groups.map((group,index)=>{
 const heights=new Map<string,number>([[group[0],0]]);
 // Propagate relative anchor heights from shared endpoints. Use the midpoint of
 // each edge constraint; the native reconstruction checks both ends and cycles.
 while(heights.size<group.length){const count=heights.size;for(const e of shared){let [a,b]=e.faces;if(heights.has(b)&&!heights.has(a))[a,b]=[b,a];if(heights.has(a)&&!heights.has(b))heights.set(b,heights.get(a)!+(at(a,e.a)+at(a,e.b)-at(b,e.a)-at(b,e.b))/2);}if(count===heights.size)break;}
 const minimum=Math.min(...group.flatMap(id=>doc.faces.find(f=>f.id===id)!.outer.map(v=>heights.get(id)!+at(id,v))));
 const planes:PlaneEvidence[]=group.map(id=>{const f=byId.get(id)!;return {id,pitch:f.pitch,downhill:f.downhill,anchorVertex:0,height:heights.get(id)!-minimum,reference:f.reference??'Matched original fall arrow; relative connected-group datum'};});
 const result=reconstruct(doc,layer,{sourceHash:doc.sourceHash,layer,planes});
 const maxGap=Math.max(0,...result.gaps.map(g=>g.maxGap));
 return {id:`connected-${index+1}`,faceIds:group,result,maxGap,datum:'relative' as const};
 });
 const first=groupResults[0];
 return {result:first.result,maxGap:first.maxGap,groupResults,groups:groups.length,known:byId.size,missingFaceIds:doc.faces.filter(f=>!byId.has(f.id)).map(f=>f.id),complete:first.faceIds.length===doc.faces.length,commercialAuthorized:false as const};
}
