/** Bounded human corrections to a review-only proposal. Never mutates original
 * PDF paths, original fall evidence, or commercial selection/reconstruction. */
import type {PdfPaths,XY} from './pdf-evidence';
import type {FallDirection} from './roof-proposal-planes';
import {area,fromRing,intersect,unionAll} from '../../takeoff/offcuts/core/regions';
import {analyse,type GeometryDocument,type Vec} from './core';
export type ProposalCorrection={sourceHash:string;page:number;moves:{vertex:number;point:XY}[];directions:{face:number;pitch:number;downhill:number}[]};
const key=(p:XY)=>p.join(',');
export function proposalVertices(p:PdfPaths){const q=p.roofProposal;return q?[...new Map([q.outline,...q.faces,...(q.connectivity?.runs.map(g=>[g.a,g.b])??[])].flat().map(v=>[key(v),v])).values()]:[];}
const num=(v:unknown,min:number,max:number)=>{if(typeof v!=='number'||!Number.isFinite(v)||v<min||v>max)throw Error('Invalid roof correction value');return v;};
const integer=(v:unknown,min:number,max:number)=>{const n=num(v,min,max);if(!Number.isInteger(n))throw Error('Invalid correction identity');return n;};
const record=(v:unknown)=>{if(!v||typeof v!=='object'||Array.isArray(v))throw Error('Invalid roof correction');return v as Record<string,unknown>;};
export function parseProposalCorrection(p:PdfPaths,raw:unknown):ProposalCorrection{
 const q=p.roofProposal,r=record(raw),vertices=proposalVertices(p);if(!q||r.sourceHash!==p.sourceHash||r.page!==p.page)throw Error('Correction does not match current roof page');
 if(!Array.isArray(r.moves)||r.moves.length>vertices.length||!Array.isArray(r.directions)||r.directions.length>q.faces.length)throw Error('Invalid correction lists');
 const moves=r.moves.map(v=>{const m=record(v);if(!Array.isArray(m.point)||m.point.length!==2)throw Error('Invalid corrected point');return {vertex:integer(m.vertex,0,vertices.length-1),point:[num(m.point[0],0,p.width),num(m.point[1],0,p.height)] as XY};});
 const directions=r.directions.map(v=>{const d=record(v);return {face:integer(d.face,0,q.faces.length-1),pitch:num(d.pitch,0,75),downhill:num(d.downhill,0,360)%360};});
 if(new Set(moves.map(m=>m.vertex)).size!==moves.length||new Set(directions.map(d=>d.face)).size!==directions.length)throw Error('Duplicate roof correction');
 const correction={sourceHash:p.sourceHash,page:p.page,moves,directions};const effective=applyProposalCorrection(p,correction);
 if(effective.proposal.faces.reduce((n,f)=>n+f.length,0)>1200)throw Error('Corrected roof exceeds native vertex limit');
 const outline=fromRing(effective.proposal.outline.map(([x,y])=>({x,y})));const faces=effective.proposal.faces.map(f=>fromRing(f.map(([x,y])=>({x,y}))));
 const union=unionAll(faces),sum=faces.reduce((n,f)=>n+area(f),0),tol=Math.max(1e-5,area(outline)*1e-8);
 if(sum-area(union)>tol||area(union)-area(intersect(union,outline))>tol)throw Error('Corrected roof faces overlap or extend outside the outline');
 // Keep exact shared-edge incidence in the same native geometry contract.
 const doc:GeometryDocument={schemaVersion:1,format:'pdf',sourceHash:p.sourceHash,basis:'planar-linework',engine:'Owner-corrected proposal',units:'PDF points',origin:[0,0,0],faces:effective.proposal.faces.map((f,i)=>({id:`proposal-${i+1}`,outer:f.map(([x,y]):Vec=>[x,y,0]),holes:[],sourceRefs:q.outlineRefs})),inventory:{},layers:{},issues:[]};
 if(analyse(doc).issues.includes('Non-manifold or ambiguous shared boundary'))throw Error('Corrected roof has ambiguous shared edges');
 return correction;
}
export function applyProposalCorrection(p:PdfPaths,c?:ProposalCorrection){
 const q=p.roofProposal;if(!q)throw Error('No roof proposal');
 if(c&&(c.sourceHash!==p.sourceHash||c.page!==p.page))throw Error('Correction does not match current roof page');
 const vertices=proposalVertices(p),map=new Map(c?.moves.map(m=>[key(vertices[m.vertex]),m.point])??[]),move=(v:XY)=>map.get(key(v))??v;
 // Add any noded perimeter points from the faces before moving shared vertices,
 // otherwise moving a gable ridge endpoint would break the unsplit outline.
 const nodeRing=(r:XY[])=>r.flatMap((a,i)=>{const b=r[(i+1)%r.length],dx=b[0]-a[0],dy=b[1]-a[1],l=dx*dx+dy*dy;return [a,...vertices.map(v=>({v,t:((v[0]-a[0])*dx+(v[1]-a[1])*dy)/l})).filter(({v,t})=>t>1e-8&&t<1-1e-8&&Math.abs((v[0]-a[0])*dy-(v[1]-a[1])*dx)/Math.sqrt(l)<1e-6).sort((a,b)=>a.t-b.t).map(x=>x.v)];});
 const fall=new Map<number,FallDirection>((q.fallEvidence??[]).map(f=>[f.face,f]));for(const d of c?.directions??[])fall.set(d.face,{...d,reference:'Owner-corrected candidate face direction'});
 return {proposal:{...q,outline:nodeRing(q.outline).map(move),faces:q.faces.map(f=>nodeRing(f).map(move))},effectiveRuns:q.connectivity?.runs.map(g=>({...g,a:move(g.a),b:move(g.b)})),fall:[...fall.values()]};
}
