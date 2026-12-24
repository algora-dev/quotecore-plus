import {parseGeometry,points,type Geometry,type Plan,type Point,type Scan,type Source,type State} from './core';
import {currentPageScan} from './page-image-binding';
import {signedArea,validateRing} from '../../takeoff/offcuts/core/math';

type Binding={sourceHash:string;imageHash:string;page:number;scanId:string};
export type ImageJunctionDecision=Binding&{faceId:string;edgeIds:[string,string];actor:string;at:string}&(
 {kind:'dismiss'|'exclude-face'}|
 {kind:'split-ridge';pointPx:Point;endPx:Point;childIds:[string,string]}
);
export const imageFaceId=(index:number)=>'scan-face-'+(index+1);
export const imageFaceLabel=(id:string)=>id.replace('scan-face-','F');
export const imageBinding=(source:Source,plan:Plan,scan:Scan):Binding=>({sourceHash:source.hash,imageHash:plan.hash,page:plan.page,scanId:scan.requestId});
export function scopedJunctionDecisions(binding:Binding,decisions:ImageJunctionDecision[]=[]){
 return decisions.filter(d=>d.sourceHash===binding.sourceHash&&d.imageHash===binding.imageHash&&d.page===binding.page&&d.scanId===binding.scanId);
}
export function hasCurrentImageSplit(s:State){
 const scan=currentPageScan(s);
 return !!(s.source&&s.plan&&scan&&scopedJunctionDecisions(imageBinding(s.source,s.plan,scan),s.imageJunctionDecisions).some(d=>d.kind==='split-ridge'));
}
export const sameJunction=(a:{faceId:string;edgeIds:readonly string[]},b:{faceId:string;edgeIds:readonly string[]})=>
 a.faceId===b.faceId&&a.edgeIds.length===2&&b.edgeIds.length===2&&a.edgeIds.every(id=>b.edgeIds.includes(id));

function nearestOnRing(point:Point,ring:Point[]){
 return ring.map((a,index)=>{
  const b=ring[(index+1)%ring.length],dx=b.x-a.x,dy=b.y-a.y;
  const t=Math.max(0,Math.min(1,((point.x-a.x)*dx+(point.y-a.y)*dy)/(dx*dx+dy*dy)));
  const snapped=t<1e-7?a:t>1-1e-7?b:{x:a.x+t*dx,y:a.y+t*dy};
  return {index:(t>1-1e-7?index+1:index)%ring.length,t:t<1e-7||t>1-1e-7?0:t,point:snapped,distance:Math.hypot(point.x-snapped.x,point.y-snapped.y)};
 }).sort((a,b)=>a.distance-b.distance)[0];
}
const near=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y)<1e-5;
function splitRing(ring:Point[],first:Point,last:Point){
 const a=nearestOnRing(first,ring),b=nearestOnRing(last,ring);
 if(a.distance>6||b.distance>6||Math.hypot(a.point.x-b.point.x,a.point.y-b.point.y)<2)throw Error('Pick two points on different sides of the face boundary.');
 const expanded=ring.flatMap((p,index)=>[p,...[a,b].filter(e=>e.index===index&&e.t>0).sort((x,y)=>x.t-y.t).map(e=>e.point)]);
 const start=expanded.findIndex(p=>near(p,a.point)),end=expanded.findIndex(p=>near(p,b.point));
 const path=(from:number,to:number)=>from<=to?expanded.slice(from,to+1):[...expanded.slice(from),...expanded.slice(0,to+1)];
 const parts=[path(start,end),path(end,start)];
 const before=Math.abs(signedArea(ring)),areas=parts.map(p=>Math.abs(signedArea(p)));
 if(parts.some((p,i)=>p.length<3||validateRing(p)||areas[i]<Math.max(1,before*.001))||Math.abs(areas[0]+areas[1]-before)>Math.max(1e-5,before*1e-8))
  throw Error('The ridge must divide this face into two non-overlapping roof areas.');
 return {parts,pointPx:a.point,endPx:b.point};
}

export function prepareJunctionSplit(geometry:Geometry,plan:Plan,faceId:string,rawPoint:unknown,rawEnd:unknown){
 const face=geometry.faces.find((_,i)=>imageFaceId(i)===faceId);
 if(!face)throw Error('The original face is unavailable.');
 const [point,end]=points([rawPoint,rawEnd],plan.width,plan.height,2,2);
 const split=splitRing(face.points,point,end);
 return {pointPx:split.pointPx,endPx:split.endPx,childIds:[faceId+'a',faceId+'b'] as [string,string]};
}

function edgeBelongs(edge:Geometry['edges'][number],ring:Point[]){
 const distance=(p:Point,a:Point,b:Point)=>{const dx=b.x-a.x,dy=b.y-a.y,t=((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy);return t<-.001||t>1.001?Infinity:Math.abs(dx*(p.y-a.y)-dy*(p.x-a.x))/Math.hypot(dx,dy);};
 return ring.some((p,i)=>edge.points.every(q=>distance(q,p,ring[(i+1)%ring.length])<1.5));
}

/** Decisions are applied to a derived result. Provider evidence and indexes
 * are never rewritten; unchanged faces keep their original identities. */
export function applyImageJunctionDecisions(geometry:Geometry,plan:Plan,decisions:ImageJunctionDecision[],pitches:ReadonlyMap<string,number>){
 const faceIds:string[]=[],pendingFaceIds:string[]=[],excludedFaceIds:string[]=[],ridges:Geometry['edges']=[];
 const faces=geometry.faces.flatMap((face,index)=>{
  const id=imageFaceId(index),d=decisions.find(row=>row.faceId===id&&row.kind!=='dismiss');
  if(d?.kind==='exclude-face')excludedFaceIds.push(id);
  if(d?.kind!=='split-ridge'){faceIds.push(id);return [face];}
  const split=splitRing(face.points,d.pointPx,d.endPx);
  ridges.push({kind:'ridge',points:[split.pointPx,split.endPx]});
  return split.parts.map((ring,i)=>{
   const child=d.childIds[i];if(child!==id+(i===0?'a':'b'))throw Error('Split face identity changed.');
   faceIds.push(child);if(!pitches.has(child))pendingFaceIds.push(child);
   return {...face,name:imageFaceLabel(child),points:ring,pitch:pitches.get(child)??face.pitch};
  });
 });
 const shown=parseGeometry({...geometry,faces,edges:[...geometry.edges,...ridges]},plan.width,plan.height);
 const selected=shown.faces.filter((_,i)=>!excludedFaceIds.includes(faceIds[i]));
 if(!selected.length)throw Error('Keep at least one face in the quote scope.');
 const excluded=shown.faces.filter((_,i)=>excludedFaceIds.includes(faceIds[i]));
 const pricingGeometry={...shown,faces:selected,edges:shown.edges.filter(e=>!excluded.some(f=>edgeBelongs(e,f.points))||selected.some(f=>edgeBelongs(e,f.points)))};
 return {geometry:shown,faceIds,pricingGeometry,pricingFaceIds:faceIds.filter(id=>!excludedFaceIds.includes(id)),
  pricingEdgeIds:pricingGeometry.edges.map(e=>'scan-edge-'+(shown.edges.indexOf(e)+1)),excludedFaceIds,pendingFaceIds,decisions};
}
