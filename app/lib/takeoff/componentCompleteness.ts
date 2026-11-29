/** Read-only independent plan-line verification. No semantic inference, pitch
 * inference, repair, pricing, or write authority. A trusted adapter must bind
 * source segment IDs and physical levels independently of the scan. */
import type {Point} from './calibrationTypes';
import type {PlanEvidence,PlanSource} from './planEvidence';
import type {ReviewFrame,ReviewShape} from './measurementReview';
import {ALL_SEMANTIC_KEYS,type SemanticKey} from './aiComponentRegistry';
export type ComponentKind=Exclude<SemanticKey,'uncertain'>;
export type ComponentIssue='missing'|'extra'|'duplicate'|'classification'|'unclassified';
export type ComponentRegion={issue:ComponentIssue;layerId:string;kind:SemanticKey;sourceId:string;points:[Point,Point];lengthPx:number;otherKinds?:SemanticKey[]};
export type BoundComponentEvidence={frame:ReviewFrame;revision:string;expectedPlan:PlanSource;plan:PlanEvidence;layers:{id:string;completeKinds:ComponentKind[]}[];references:{segmentId:string;layerId:string;kind:ComponentKind}[];scanLayers:{shapeId:string;layerId:string}[]};
export type ComponentMetrics={layerId:string;kind:ComponentKind;complete:boolean;referencePx:number;scanSummedPx:number;matchedReferencePx:number;missingPx:number;extraPx:number|null;duplicateExcessPx:number};
export type ComponentCompleteness={state:'unavailable';reason:string;writeAuthorized:false}|{state:'compared';status:'discrepancies'|'agreement_with_evidence'|'partial_evidence';metrics:ComponentMetrics[];regions:ComponentRegion[];writeAuthorized:false};
const KINDS=ALL_SEMANTIC_KEYS.filter((k):k is ComponentKind=>k!=='uncertain');
const hold=(reason:string):ComponentCompleteness=>({state:'unavailable',reason,writeAuthorized:false});
const id=(x:unknown):x is string=>typeof x==='string'&&x.length>0&&x.length<=256;
const EPS=1e-7; // numerical equality only, not a measurement acceptance tolerance
const MAX_LINES=512,MAX_REGIONS=4096;
type Line={id:string;layerId:string;kind:SemanticKey;a:Point;b:Point;len:number};
type Span=[number,number];
const line=(id:string,layerId:string,kind:SemanticKey,a:Point,b:Point):Line=>({id,layerId,kind,a,b,len:Math.hypot(b.x-a.x,b.y-a.y)});
const on=(l:Line,t:number):Point=>({x:l.a.x+(l.b.x-l.a.x)*t/l.len,y:l.a.y+(l.b.y-l.a.y)*t/l.len});
/** Positive-length intersection of collinear supports. Crossings/touches are
 * not duplicates. Reversed and split segments are represented as intervals. */
function overlap(a:Line,b:Line):Span|null{
 if(a.layerId!==b.layerId)return null;
 const ux=(a.b.x-a.a.x)/a.len,uy=(a.b.y-a.a.y)/a.len;
 const rel=(p:Point)=>({along:(p.x-a.a.x)*ux+(p.y-a.a.y)*uy,off:(p.x-a.a.x)*uy-(p.y-a.a.y)*ux});
 const p=rel(b.a),q=rel(b.b);if(Math.abs(p.off)>EPS||Math.abs(q.off)>EPS)return null;
 const lo=Math.max(0,Math.min(p.along,q.along)),hi=Math.min(a.len,Math.max(p.along,q.along));return hi-lo>EPS?[lo,hi]:null;
}
function union(spans:Span[]):Span[]{const out:Span[]=[];for(const [a,b] of spans.sort((a,b)=>a[0]-b[0]||a[1]-b[1])){const last=out.at(-1);if(last&&a<=last[1]+EPS)last[1]=Math.max(last[1],b);else out.push([a,b]);}return out;}
const covered=(a:Line,others:Line[])=>union(others.flatMap(b=>{const x=overlap(a,b);return x?[x]:[];}));
const length=(s:Span[])=>s.reduce((n,[a,b])=>n+b-a,0);
function gaps(len:number,spans:Span[]):Span[]{const result:Span[]=[];let t=0;for(const [a,b] of spans){if(a-t>EPS)result.push([t,a]);t=b;}if(len-t>EPS)result.push([t,len]);return result;}
function sameFrame(a:ReviewFrame,b:ReviewFrame):boolean{if(!b?.scene)return false;const s=a.scene,t=b.scene;return a.quoteId===b.quoteId&&a.viewId===b.viewId&&a.rasterSha256===b.rasterSha256&&a.calibrationRevision===b.calibrationRevision&&a.scanRevision===b.scanRevision&&a.componentEvidenceRevision===b.componentEvidenceRevision&&s.pageId===t.pageId&&s.imageRevision===t.imageRevision&&s.frameKey===t.frameKey&&s.sourceWidth===t.sourceWidth&&s.sourceHeight===t.sourceHeight;}
function sourceMatches(f:ReviewFrame,a:PlanSource,b:PlanEvidence){const s=a?.identity,t=b?.identity,v=a?.view,w=b?.view;return !!s&&!!t&&!!v&&!!w&&/^[a-f0-9]{64}$/.test(s.documentHash)&&Number.isSafeInteger(s.pageIndex)&&s.pageIndex>=0&&s.documentHash===t.documentHash&&s.pageIndex===t.pageIndex&&s.pageId===t.pageId&&s.pageId===f.scene.pageId&&s.imageRevision===t.imageRevision&&s.imageRevision===f.scene.imageRevision&&s.viewId===t.viewId&&s.viewId===f.viewId&&a.sourceWidth===b.sourceWidth&&a.sourceWidth===f.scene.sourceWidth&&a.sourceHeight===b.sourceHeight&&a.sourceHeight===f.scene.sourceHeight&&['x','y','width','height'].every(k=>Number.isFinite(v[k as keyof typeof v])&&v[k as keyof typeof v]===w[k as keyof typeof w])&&v.x>=0&&v.y>=0&&v.width>0&&v.height>0&&v.x+v.width<=a.sourceWidth&&v.y+v.height<=a.sourceHeight;}
export function compareComponentLines(frame:ReviewFrame,shapes:ReviewShape[],e:BoundComponentEvidence|undefined):ComponentCompleteness{
 if(!e)return hold('independent_component_evidence_unavailable');
 if(!id(frame.componentEvidenceRevision)||e.revision!==frame.componentEvidenceRevision||!sameFrame(frame,e.frame)||!sourceMatches(frame,e.expectedPlan,e.plan))return hold('stale_component_evidence');
 if(e.plan.complete!==true||!Array.isArray(e.plan.segments)||e.plan.segments.length>5000||!Array.isArray(e.layers)||!e.layers.length||e.layers.length>32||!Array.isArray(e.references)||e.references.length>MAX_LINES||!Array.isArray(e.scanLayers)||!Array.isArray(shapes)||shapes.length>MAX_LINES)return hold('component_evidence_budget_or_missing');
 const layers=new Map<string,Set<ComponentKind>>();for(const l of e.layers){if(!l||!id(l.id)||layers.has(l.id)||!Array.isArray(l.completeKinds)||l.completeKinds.some(k=>!KINDS.includes(k))||new Set(l.completeKinds).size!==l.completeKinds.length)return hold('invalid_component_layer_scope');layers.set(l.id,new Set(l.completeKinds));}
 const v=e.expectedPlan.view;
 const inside=(p:Point)=>!!p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.x>=v.x-EPS&&p.y>=v.y-EPS&&p.x<=v.x+v.width+EPS&&p.y<=v.y+v.height+EPS;
 const source=new Map<string,PlanEvidence['segments'][number]>();for(const s of e.plan.segments){if(!s||!id(s.id)||source.has(s.id))return hold('invalid_component_source_segments');source.set(s.id,s);}
 const refs:Line[]=[],actual:Line[]=[],used=new Set<string>();
 for(const r of e.references){const s=r&&source.get(r.segmentId);if(!s||used.has(r.segmentId)||!layers.has(r.layerId)||!KINDS.includes(r.kind)||!inside(s.p1)||!inside(s.p2))return hold('invalid_component_reference_binding');const l=line(s.id,r.layerId,r.kind,s.p1,s.p2);if(l.len<=EPS)return hold('invalid_component_reference_geometry');used.add(s.id);refs.push(l);}
 // Same-class independent overlapping evidence is ambiguous, not a quantity.
 for(let i=0;i<refs.length;i++)if(refs.slice(0,i).some(b=>b.kind===refs[i].kind&&overlap(refs[i],b)))return hold('overlapping_component_reference_evidence');
 const assignment=new Map<string,string>();for(const a of e.scanLayers){if(!a||!id(a.shapeId)||assignment.has(a.shapeId)||!layers.has(a.layerId))return hold('invalid_scan_layer_assignment');assignment.set(a.shapeId,a.layerId);}
 const ids=new Set<string>();for(const s of shapes){if(!s)return hold('invalid_scan_component');if(s.kind==='outline')continue;const layer=assignment.get(s.id);if(!id(s.id)||ids.has(s.id)||!layer||!ALL_SEMANTIC_KEYS.includes(s.kind)||(!Array.isArray(s.issues)||s.issues.some(x=>x!=='unclassified line'))||!Array.isArray(s.points)||s.points.length<2||!Array.from(s.points).every(inside))return hold('unbound_or_invalid_scan_component');ids.add(s.id);for(let i=1;i<s.points.length;i++){const l=line(s.id,layer,s.kind,s.points[i-1],s.points[i]);if(l.len<=EPS||refs.length+actual.length>=MAX_LINES)return hold('invalid_or_excessive_scan_components');actual.push(l);}}
 if(ids.size!==assignment.size)return hold('unknown_scan_layer_assignment');
 if(!refs.length&&![...layers.values()].some(s=>s.size))return hold('no_independent_component_reference');
 const regions:ComponentRegion[]=[],metrics:ComponentMetrics[]=[];let budgetExceeded=false;
 const emit=(l:Line,spans:Span[],issue:ComponentIssue,otherKinds?:SemanticKey[])=>{for(const [a,b] of spans){if(regions.length>=MAX_REGIONS){budgetExceeded=true;return;}regions.push({issue,layerId:l.layerId,kind:l.kind,sourceId:l.id,points:[on(l,a),on(l,b)],lengthPx:b-a,...(otherKinds?{otherKinds}:{})});}};
 for(const a of actual.filter(a=>a.kind==='uncertain'))emit(a,[[0,a.len]],'unclassified');
 for(const [layerId,completeKinds] of layers)for(const kind of KINDS){
  const r=refs.filter(x=>x.layerId===layerId&&x.kind===kind),s=actual.filter(x=>x.layerId===layerId&&x.kind===kind),complete=completeKinds.has(kind);
  const m:ComponentMetrics={layerId,kind,complete,referencePx:0,scanSummedPx:0,matchedReferencePx:0,missingPx:0,extraPx:complete?0:null,duplicateExcessPx:0};
  for(const a of r){const spans=covered(a,s),missing=gaps(a.len,spans);m.referencePx+=a.len;m.matchedReferencePx+=length(spans);m.missingPx+=length(missing);emit(a,missing,'missing');}
  for(let i=0;i<s.length;i++){const a=s[i],dupes=covered(a,s.slice(0,i)),outside=gaps(a.len,covered(a,r));m.scanSummedPx+=a.len;m.duplicateExcessPx+=length(dupes);emit(a,dupes,'duplicate');if(complete){const uniqueOutside=gaps(a.len,union([...covered(a,r),...dupes]));m.extraPx!+=length(uniqueOutside);emit(a,uniqueOutside,'extra');}
   // A geometrically coincident wrong class is a review clue, not proof of
   // mutual exclusivity (some installed products legitimately share an edge).
   for(const other of KINDS.filter(k=>k!==kind)){const spans=covered(a,refs.filter(b=>b.kind===other));const unmatched=outside.flatMap(([lo,hi])=>spans.flatMap(([x,y])=>Math.min(hi,y)-Math.max(lo,x)>EPS?[[Math.max(lo,x),Math.min(hi,y)] as Span]:[]));emit(a,unmatched,'classification',[other]);}
  }
  if(Math.abs(m.referencePx-m.matchedReferencePx-m.missingPx)>EPS*Math.max(1,r.length))return hold('component_length_reconciliation_failed');
  if(complete&&Math.abs(m.scanSummedPx-m.duplicateExcessPx-m.matchedReferencePx-m.extraPx!)>EPS*Math.max(1,r.length+s.length))return hold('component_length_reconciliation_failed');
  if(budgetExceeded)return hold('component_comparison_budget_exceeded');
  metrics.push(m);
 }
 return {state:'compared',status:regions.length?'discrepancies':metrics.every(m=>m.complete)?'agreement_with_evidence':'partial_evidence',metrics,regions,writeAuthorized:false};
}
