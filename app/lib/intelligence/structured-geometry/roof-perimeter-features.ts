/** Deterministic perimeter component and point-feature derivation from one
 * canonical RoofReviewView geometry. Reuses native cornerCount.ts on joined
 * outer perimeter loops (never individual faces) and derives gable apexes from
 * meeting rake/barge edges with 3D elevation continuity checks. */
import {classifyOutlineCorners} from '../../takeoff/cornerCount';
import type {RoofReviewEdge,RoofReviewView} from './roof-review-view';
import type {XY} from './pdf-evidence';

export type PerimeterPointKind='external-corner'|'internal-corner'|'gable-apex'|'downpipe';
export type PerimeterSystem='fascia'|'spouting'|'barge'|'drainage';

export type PerimeterPointFeature={
 id:string;
 kind:PerimeterPointKind;
 label:string;
 point:XY;
 point3d?:[number,number,number];
 z?:number;
 incidentEdgeIds:string[];
 systems:PerimeterSystem[];
 corroboratedByRidge?:boolean;
 reviewCandidate:boolean;
 evidence:string;
};

export type PerimeterSummary={
 fasciaEdgeIds:string[];
 spoutingEdgeIds:string[];
 bargeEdgeIds:string[];
 fasciaLengthM:number|null;
 spoutingLengthM:number|null;
 bargeLengthM:number|null;
 points:PerimeterPointFeature[];
 externalCorners:PerimeterPointFeature[];
 internalCorners:PerimeterPointFeature[];
 gableApexes:PerimeterPointFeature[];
};

const isEaveKind=(kind:string)=>kind==='eave-candidate'||kind==='gutter';
const isRakeKind=(kind:string)=>kind==='rake-candidate'||kind==='barge';

function pointDist(a:XY,b:XY){return Math.hypot(a[0]-b[0],a[1]-b[1]);}

/** Build ordered closed outer-perimeter loops from boundary edges (faces.length <= 1). */
function extractOuterLoops(edges:readonly RoofReviewEdge[],eps:number):{vertices:XY[];edges:RoofReviewEdge[]}[][]{
 const boundary=edges.filter(e=>e.faces.length<=1&&pointDist(e.a,e.b)>eps);
 if(boundary.length<3)return [];
 // Group by connected component of boundary edges so separate roof levels never merge.
 const used=new Set<number>();
 const loops:{vertices:XY[];edges:RoofReviewEdge[]}[]=[];
 const matchEnd=(p:XY,q:XY)=>pointDist(p,q)<=eps;

 for(let start=0;start<boundary.length;start++){
  if(used.has(start))continue;
  used.add(start);
  const chainEdges:RoofReviewEdge[]=[boundary[start]];
  const verts:XY[]=[boundary[start].a,boundary[start].b];
  let guard=0;
  while(guard++<boundary.length+2){
   const tip=verts[verts.length-1];
   if(verts.length>=4&&matchEnd(tip,verts[0])){
    verts.pop();
    loops.push({vertices:verts,edges:chainEdges});
    break;
   }
   let found=-1;
   let flip=false;
   for(let j=0;j<boundary.length;j++){
    if(used.has(j))continue;
    if(matchEnd(tip,boundary[j].a)){found=j;flip=false;break;}
    if(matchEnd(tip,boundary[j].b)){found=j;flip=true;break;}
   }
   if(found===-1)break;
   used.add(found);
   const nextEdge=boundary[found];
   chainEdges.push(nextEdge);
   verts.push(flip?nextEdge.a:nextEdge.b);
  }
 }
 return loops.length?[loops]:[];
}

function sumEdgeLength(edges:readonly RoofReviewEdge[]):number|null{
 if(!edges.length)return 0;
 const withPhys=edges.filter(e=>e.physical!==null);
 if(withPhys.length===edges.length)return withPhys.reduce((s,e)=>s+e.physical!,0);
 const withProj=edges.filter(e=>e.projected!==null);
 if(withProj.length===edges.length)return withProj.reduce((s,e)=>s+e.projected!,0);
 return null;
}

/** Estimate exact 3D vertex coordinates from 3D group documents when available, matching 2D plan position. */
function estimateVertex3d(view:RoofReviewView,pt:XY):[number,number,number]|undefined{
 for(const group of view.groups){
  const doc=group.document;
  if(!doc||!doc.faces.length)continue;
  // Pass 1: exact vertex-index match when 2D and 3D face rings share vertex count
  for(const face3d of doc.faces){
   const face2d=view.faces.find(f=>f.id===face3d.id);
   if(!face2d||face2d.ring.length!==face3d.outer.length)continue;
   const span2d=Math.max(...face2d.ring.map(v=>Math.abs(v[0])),...face2d.ring.map(v=>Math.abs(v[1])),1);
   const tol=Math.max(1e-3,span2d*1e-4);
   for(let i=0;i<face2d.ring.length;i++){
    if(pointDist(face2d.ring[i],pt)<=tol)return [face3d.outer[i][0],face3d.outer[i][1],face3d.outer[i][2]];
   }
  }
  // Pass 2: bounding-box affine projection fallback when 2D & 3D rings differ in vertex order/count
  const pts2d:XY[]=[],pts3d:[number,number,number][]=[];
  for(const face3d of doc.faces){
   const face2d=view.faces.find(f=>f.id===face3d.id);
   if(!face2d)continue;
   pts2d.push(...face2d.ring);
   for(const v of face3d.outer)pts3d.push([v[0],v[1],v[2]]);
  }
  if(pts2d.length>=3&&pts3d.length>=3){
   const minX2=Math.min(...pts2d.map(p=>p[0])),maxX2=Math.max(...pts2d.map(p=>p[0]));
   const minY2=Math.min(...pts2d.map(p=>p[1])),maxY2=Math.max(...pts2d.map(p=>p[1]));
   const minX3=Math.min(...pts3d.map(p=>p[0])),maxX3=Math.max(...pts3d.map(p=>p[0]));
   const minY3=Math.min(...pts3d.map(p=>p[1])),maxY3=Math.max(...pts3d.map(p=>p[1]));
   const w2=maxX2-minX2,h2=maxY2-minY2,w3=maxX3-minX3,h3=maxY3-minY3;
   if(w2>1e-6&&h2>1e-6&&w3>1e-6&&h3>1e-6){
    const tx=minX3+((pt[0]-minX2)/w2)*w3;
    const ty=minY3+((pt[1]-minY2)/h2)*h3;
    let best:[number,number,number]|undefined,bestD=Infinity;
    for(const v of pts3d){
     const d=Math.hypot(v[0]-tx,v[1]-ty);
     if(d<bestD){bestD=d;best=v;}
    }
    const maxSnap=Math.max(w3,h3)*0.05;
    if(best&&bestD<=maxSnap)return best;
   }
  }
 }
 return undefined;
}
function estimateVertexElevation(view:RoofReviewView,pt:XY):number|undefined{
 return estimateVertex3d(view,pt)?.[2];
}

export function derivePerimeterFeatures(view:RoofReviewView):PerimeterSummary{
 const allPts=view.edges.flatMap(e=>[e.a,e.b]);
 const minX=allPts.length?Math.min(...allPts.map(p=>p[0])):0;
 const maxX=allPts.length?Math.max(...allPts.map(p=>p[0])):1;
 const minY=allPts.length?Math.min(...allPts.map(p=>p[1])):0;
 const maxY=allPts.length?Math.max(...allPts.map(p=>p[1])):1;
 const span=Math.max(maxX-minX,maxY-minY,1);
 const eps=Math.max(1e-3,span*1e-4);

 const eaveEdges=view.edges.filter(e=>isEaveKind(e.kind));
 const rakeEdges=view.edges.filter(e=>isRakeKind(e.kind));
 const ridgeEdges=view.edges.filter(e=>e.kind==='ridge');

 // Fascia includes horizontal eaves + rakes/barges (full perimeter fascia);
 // Spouting / Gutter = horizontal eaves only (Fascia minus rakes/barges).
 const fasciaEdges=[...eaveEdges,...rakeEdges];
 const fasciaEdgeIds=fasciaEdges.map(e=>e.id);
 const spoutingEdgeIds=eaveEdges.map(e=>e.id);
 const bargeEdgeIds=rakeEdges.map(e=>e.id);

 const points:PerimeterPointFeature[]=[];
 const seenCorners:XY[]=[];
 let extIdx=0,intIdx=0,apexIdx=0;

 const incidentAt=(pt:XY,list:readonly RoofReviewEdge[])=>list.filter(e=>pointDist(e.a,pt)<=eps||pointDist(e.b,pt)<=eps);

 // 1. Outer perimeter loops -> native classifyOutlineCorners (winding-independent, 10° min turn)
 const loopSets=extractOuterLoops(view.edges,eps);
 for(const loops of loopSets){
  for(const loop of loops){
   const classified=classifyOutlineCorners(loop.vertices.map(([x,y])=>({x,y})),{minTurnDegrees:10});
   const addCorner=(pt:{x:number;y:number},kind:'external-corner'|'internal-corner')=>{
    const xy:XY=[pt.x,pt.y];
    if(seenCorners.some(p=>pointDist(p,xy)<=eps))return;
    const inc=incidentAt(xy,loop.edges);
    // Exclude gable-end rake-to-rake high vertices from fascia/spouting corner counts
    // (those are classified explicitly as gable apexes below).
    const allRakes=inc.length>=2&&inc.every(e=>isRakeKind(e.kind));
    if(allRakes)return;
    seenCorners.push(xy);
    const hasTwoEaves=inc.filter(e=>isEaveKind(e.kind)).length>=2;
    const hasEaveAndRake=inc.some(e=>isEaveKind(e.kind))&&inc.some(e=>isRakeKind(e.kind));
    const systems:PerimeterSystem[]=hasTwoEaves?['fascia','spouting']:hasEaveAndRake?['fascia','barge']:inc.some(e=>isEaveKind(e.kind))?['fascia']:[];
    const num=kind==='external-corner'?++extIdx:++intIdx;
    const label=kind==='external-corner'?`External corner ${num}`:`Internal corner ${num}`;
    const edgeText=inc.map(e=>`${e.label} (${e.kind})`).join(' & ');
    const p3=estimateVertex3d(view,xy);
    points.push({
     id:kind==='external-corner'?`ext-corner-${num}`:`int-corner-${num}`,
     kind,
     label,
     point:xy,
     ...(p3?{point3d:p3,z:p3[2]}:{}),
     incidentEdgeIds:inc.map(e=>e.id),
     systems,
     reviewCandidate:false,
     evidence:hasTwoEaves
      ?`Outer perimeter ${kind==='external-corner'?'convex':'concave'} corner joining ${edgeText}. Candidate fascia & spouting corner.`
      :hasEaveAndRake
      ?`Gable eave-to-barge corner joining ${edgeText}. Fascia/barge transition (not an automatic spouting corner).`
      :`Outer perimeter ${kind==='external-corner'?'convex':'concave'} corner at ${edgeText}.`,
    });
   };
   for(const p of classified.externalPoints)addCorner(p,'external-corner');
   for(const p of classified.internalPoints)addCorner(p,'internal-corner');
  }
 }

 // 2. Deterministic Gable Apex detection:
 // Two confirmed rake/barge segments meeting at a high point on the same gable end,
 // verified with 3D elevation continuity when available; ridge termination corroborates.
 const seenApex:XY[]=[];
 for(let i=0;i<rakeEdges.length;i++){
  for(let j=i+1;j<rakeEdges.length;j++){
   const e1=rakeEdges[i],e2=rakeEdges[j];
   const pairs:[XY,XY,XY,XY][]=[
    [e1.a,e2.a,e1.b,e2.b],
    [e1.a,e2.b,e1.b,e2.a],
    [e1.b,e2.a,e1.a,e2.b],
    [e1.b,e2.b,e1.a,e2.a],
   ];
   for(const [p1,p2,other1,other2] of pairs){
    if(pointDist(p1,p2)>eps)continue;
    const apex:XY=[(p1[0]+p2[0])/2,(p1[1]+p2[1])/2];
    if(seenApex.some(p=>pointDist(p,apex)<=eps))continue;
    // Reject near-collinear split segments along a single mono-pitch rake.
    const v1x=other1[0]-apex[0],v1y=other1[1]-apex[1];
    const v2x=other2[0]-apex[0],v2y=other2[1]-apex[1];
    const l1=Math.hypot(v1x,v1y),l2=Math.hypot(v2x,v2y);
    if(l1<=eps||l2<=eps)continue;
    const dot=(v1x*v2x+v1y*v2y)/(l1*l2);
    // In a genuine 2D plan view of a straight gable end, the two rake segments run
    // roughly opposite (collinear in 2D plan, dot ~ -1) while climbing in 3D Z to the apex!
    // Check 3D elevation when available: apex MUST be strictly higher than BOTH other ends.
    const zApex=estimateVertexElevation(view,apex);
    const z1=estimateVertexElevation(view,other1);
    const z2=estimateVertexElevation(view,other2);
    const hasRidge=incidentAt(apex,ridgeEdges).length>0;
    const has3dCheck=zApex!==undefined&&z1!==undefined&&z2!==undefined;
    if(has3dCheck){
     // Must be a genuine high point strictly above both rake lower ends (> 20 mm rise).
     if(!(zApex>z1+0.02&&zApex>z2+0.02))continue;
    }else{
     // Without 3D elevations, require ridge termination corroboration AND non-spike geometry
     // so mono-pitch ends or arbitrary collinear splits never become false apexes.
     if(!hasRidge)continue;
    }
    // Check if rakes belong to different faces meeting at this gable (conventional gable)
    // or flag as reviewCandidate if complex/stepped (no ridge corroboration or same face).
    const sameFace=e1.faces.length>0&&e2.faces.length>0&&e1.faces.every(f=>e2.faces.includes(f));
    if(sameFace&&!hasRidge)continue;
    seenApex.push(apex);
    apexIdx+=1;
    const inc=[e1.id,e2.id,...incidentAt(apex,ridgeEdges).map(r=>r.id)];
    const reviewCandidate=!hasRidge||dot>0.5;
    const p3Apex=estimateVertex3d(view,apex);
    points.push({
     id:`gable-apex-${apexIdx}`,
     kind:'gable-apex',
     label:`Gable apex ${apexIdx}`,
     point:apex,
     ...(p3Apex?{point3d:p3Apex,z:p3Apex[2]}:zApex!==undefined?{z:zApex}:{}),
     incidentEdgeIds:inc,
     systems:['barge','fascia'],
     corroboratedByRidge:hasRidge,
     reviewCandidate,
     evidence:hasRidge
      ?`Gable apex where barge edges ${e1.label} & ${e2.label} meet at the ridge high point.`
      :`Candidate gable apex where barge edges ${e1.label} & ${e2.label} meet at an elevated high point (verify stepped/gable detail).`,
    });
   }
  }
 }

 return {
  fasciaEdgeIds,
  spoutingEdgeIds,
  bargeEdgeIds,
  fasciaLengthM:sumEdgeLength(fasciaEdges),
  spoutingLengthM:sumEdgeLength(eaveEdges),
  bargeLengthM:sumEdgeLength(rakeEdges),
  points,
  externalCorners:points.filter(p=>p.kind==='external-corner'),
  internalCorners:points.filter(p=>p.kind==='internal-corner'),
  gableApexes:points.filter(p=>p.kind==='gable-apex'),
 };
}
