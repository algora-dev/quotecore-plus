/** Read-only, same-layer plan coverage comparison. All coordinates are ORIGINAL
 * raster pixels. Source roles and scope must be independently established by
 * the authorized loader, not inferred from arbitrary PDF linework or the scan.
 * No automatic clipping, snapping, deductions, or quantity approval. */
import {findSelfIntersection,polygonArea,verticesDistinct,windingSign} from './precision/precisionGeometry';
import type {Point} from './calibrationTypes';
import type {PlanSegment} from './planEvidence';
import type {ReviewFrame,ReviewShape} from './measurementReview';
export type BoundaryGroup={id:string;role:'roof'|'opening';segments:PlanSegment[]};
export type BoundGeometryEvidence={frame:ReviewFrame;revision:string;scope:'single_nonoverlapping_layer';coverage:'complete'|'partial';origin:'independent_vector'|'independent_raster'|'manual_reference';groups:BoundaryGroup[]};
export type CoverageKind='missing'|'extra'|'overlap'|'opening';
export type CoverageCell={kind:CoverageKind;points:Point[];areaPx2:number};
export type CoverageRegion={id:string;role:BoundaryGroup['role'];points:Point[];segmentIds:string[];areaPx2:number};
export type CoverageMetrics={referenceGrossPx2:number;scanGrossPx2:number;scanSummedPx2:number;matchedPx2:number;missingPx2:number;extraOutsideEvidencePx2:number;overlapExcessPx2:number;openingPx2:number};
export type GeometryCompleteness={state:'unavailable';reason:string;writeAuthorized:false}|{state:'compared';status:'discrepancies'|'agreement_with_evidence'|'partial_evidence';coverage:BoundGeometryEvidence['coverage'];origin:BoundGeometryEvidence['origin'];revision:string;metrics:CoverageMetrics;regions:CoverageRegion[];cells:CoverageCell[];diagnostics:string[];writeAuthorized:false};
const unavailable=(reason:string):GeometryCompleteness=>({state:'unavailable',reason,writeAuthorized:false});
const id=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=256;
const pointKey=(p:Point)=>`${p.x},${p.y}`;
const validPoint=(p:Point,w:number,h:number)=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.x>=0&&p.y>=0&&p.x<=w&&p.y<=h;
const vertices=(p:Point[])=>p.map((point,i)=>({id:String(i),point}));
const validRing=(p:Point[])=>p.length>=3&&verticesDistinct(vertices(p))&&polygonArea(vertices(p))>1e-6&&!findSelfIntersection(vertices(p));
/** Exact endpoint adjacency only: two edges per vertex, one closed cycle.
 * Keep original vertices and segment identities; do not fabricate a bridge. */
function reconstruct(g:BoundaryGroup,w:number,h:number):CoverageRegion|null{
 if(!g||!id(g.id)||!['roof','opening'].includes(g.role)||!Array.isArray(g.segments)||g.segments.length<3||g.segments.length>256)return null;
 const links=new Map<string,{p:Point;edges:{id:string;next:string}[]}>(),usedIds=new Set<string>();
 for(const s of g.segments){
  if(!s||!id(s.id)||usedIds.has(s.id)||!validPoint(s.p1,w,h)||!validPoint(s.p2,w,h)||Math.hypot(s.p1.x-s.p2.x,s.p1.y-s.p2.y)<=1e-6)return null;
  usedIds.add(s.id);const a=pointKey(s.p1),b=pointKey(s.p2);
  for(const [k,p,next] of [[a,s.p1,b],[b,s.p2,a]] as const){const e=links.get(k)??{p:{...p},edges:[]};e.edges.push({id:s.id,next});links.set(k,e);}
 }
 if([...links.values()].some(v=>v.edges.length!==2))return null;
 const start=[...links.keys()].sort()[0];let current=start;const used=new Set<string>(),points:Point[]=[],segmentIds:string[]=[];
 do{const v=links.get(current)!;points.push(v.p);const next=v.edges.filter(e=>!used.has(e.id)).sort((a,b)=>a.id.localeCompare(b.id))[0];if(!next)return null;used.add(next.id);segmentIds.push(next.id);current=next.next;}while(current!==start&&used.size<=g.segments.length);
 if(current!==start||used.size!==g.segments.length||!validRing(points))return null;
 return {id:g.id,role:g.role,points,segmentIds,areaPx2:polygonArea(vertices(points))};
}
type Edge={a:Point;b:Point;group:0|1|2}; // reference, scan, opening
const MAX_EDGES=512,MAX_EVENTS=4096,MAX_WORK=2_000_000,MAX_CELLS=4000;
const yAt=(e:Edge,x:number)=>e.a.y+(e.b.y-e.a.y)*(x-e.a.x)/(e.b.x-e.a.x);
/** Decompose into vertical slabs at every vertex and proper edge crossing.
 * Inside a slab the ordering of straight edges cannot change. Parity per
 * ring is unnecessary here: directed edge events count each simple polygon
 * via winding, preserving multiplicity instead of double-counting union.
 * For bounded raster geometry this also handles concave, disjoint and nested
 * shapes without triangulating or approximating them by a sampling grid. */
function sweep(regions:CoverageRegion[],scan:ReviewShape[],w:number,h:number){
 const edges:(Edge&{delta:number})[]=[],xs=new Set<number>();let edgeCount=0;
 const add=(p:Point[],group:Edge['group'])=>{edgeCount+=p.length; // normalize orientation independently of input winding
  const sign=windingSign(vertices(p));
  for(let i=0;i<p.length;i++){const a=p[i],b=p[(i+1)%p.length];xs.add(a.x);if(a.x!==b.x)edges.push(a.x<b.x?{a,b,group,delta:sign}:{a:b,b:a,group,delta:-sign});}
 };
 for(const r of regions)add(r.points,r.role==='roof'?0:2);for(const s of scan)add(s.points,1);
 if(edgeCount>MAX_EDGES)return null;
 for(let i=0;i<edges.length;i++)for(let j=i+1;j<edges.length;j++){
  const a=edges[i],b=edges[j],lo=Math.max(a.a.x,b.a.x),hi=Math.min(a.b.x,b.b.x);if(lo>=hi)continue;
  const d0=yAt(a,lo)-yAt(b,lo),d1=yAt(a,hi)-yAt(b,hi);
  if(d0<0&&d1>0||d0>0&&d1<0){const x=lo+(hi-lo)*Math.abs(d0)/(Math.abs(d0)+Math.abs(d1));if(x>lo&&x<hi)xs.add(x);}
  if(xs.size>MAX_EVENTS)return null;
 }
 const xValues=[...xs].sort((a,b)=>a-b);if(xValues.length*edges.length>MAX_WORK)return null;
 const m:CoverageMetrics={referenceGrossPx2:0,scanGrossPx2:0,scanSummedPx2:0,matchedPx2:0,missingPx2:0,extraOutsideEvidencePx2:0,overlapExcessPx2:0,openingPx2:0};
 const cells:CoverageCell[]=[];let invalidEvidence=0;
 const numericArea=Math.max(1e-7,128*Number.EPSILON*w*h);
 for(let i=0;i+1<xValues.length;i++){
  const l=xValues[i],r=xValues[i+1],mid=l+(r-l)/2;if(mid===l||mid===r)continue;
  const active=edges.filter(e=>e.a.x<mid&&e.b.x>mid).map(e=>({e,y:yAt(e,mid)})).sort((a,b)=>a.y-b.y);
  const counts=[0,0,0];
  for(let j=0;j<active.length;j++){
   const low=active[j];counts[low.e.group]+=low.e.delta;if(counts.some(n=>n<0)&& (j+1===active.length||active[j+1].y>low.y))return null;
   const high=active[j+1];if(!high||high.y===low.y)continue;
   const [ref,actual,opening]=counts;
   if(!ref&&!actual&&!opening)continue;
   const yl=yAt(low.e,l),yr=yAt(low.e,r),hl=yAt(high.e,l),hr=yAt(high.e,r);
   // Crossing event rounding can leave a tiny inverted endpoint; a larger
   // inversion means the subdivision cannot be trusted.
   if(hl<yl-1e-7||hr<yr-1e-7)return null;
   const area=(r-l)*(Math.max(0,hl-yl)+Math.max(0,hr-yr))/2;
   if(!Number.isFinite(area))return null;
   if(ref)m.referenceGrossPx2+=area;if(actual){m.scanGrossPx2+=area;m.scanSummedPx2+=area*actual;}
   if(ref&&actual)m.matchedPx2+=area;if(ref&&!actual)m.missingPx2+=area;if(!ref&&actual)m.extraOutsideEvidencePx2+=area;if(actual>1)m.overlapExcessPx2+=area*(actual-1);if(opening)m.openingPx2+=area;
   if(ref>1||opening>1||opening&&!ref)invalidEvidence+=area;
   const kinds:CoverageKind[]=[];if(ref&&!actual)kinds.push('missing');if(!ref&&actual)kinds.push('extra');if(actual>1)kinds.push('overlap');
   // Opening regions are separately displayed as original closed rings.
   if(area>0)for(const kind of kinds){cells.push({kind,areaPx2:area,points:[{x:l,y:yl},{x:r,y:yr},{x:r,y:Math.max(yr,hr)},{x:l,y:Math.max(yl,hl)}]});if(cells.length>MAX_CELLS)return null;}
  }
  if(counts.some(n=>n!==0))return null;
 }
 if(invalidEvidence>numericArea)return {invalid:true as const};
 // Independent identities: verify area conservation with the shared shoelace
 // calculation, not just the sweep's own totals.
 const refSum=regions.filter(x=>x.role==='roof').reduce((n,x)=>n+x.areaPx2,0),openingSum=regions.filter(x=>x.role==='opening').reduce((n,x)=>n+x.areaPx2,0),scanSum=scan.reduce((n,x)=>n+polygonArea(vertices(x.points)),0);
 const close=(a:number,b:number)=>Math.abs(a-b)<=Math.max(numericArea,1e-10*Math.max(a,b));
 if(!close(refSum,m.referenceGrossPx2)||!close(openingSum,m.openingPx2)||!close(scanSum,m.scanSummedPx2)||!close(m.referenceGrossPx2,m.matchedPx2+m.missingPx2)||!close(m.scanGrossPx2,m.matchedPx2+m.extraOutsideEvidencePx2)||!close(m.scanSummedPx2,m.scanGrossPx2+m.overlapExcessPx2))return null;
 return {invalid:false as const,m,cells,numericArea};
}
export function compareGeometryCoverage(frame:ReviewFrame,scan:ReviewShape[],evidence:BoundGeometryEvidence|undefined):GeometryCompleteness{
 if(!evidence)return unavailable('independent_boundary_evidence_unavailable');
 const f=evidence.frame,s=frame.scene;
 if(!f||!f.scene||!id(frame.geometryEvidenceRevision)||frame.geometryEvidenceRevision!==evidence.revision||f.geometryEvidenceRevision!==evidence.revision||f.quoteId!==frame.quoteId||f.viewId!==frame.viewId||f.rasterSha256!==frame.rasterSha256||f.scene.pageId!==s.pageId||f.scene.imageRevision!==s.imageRevision||f.scene.frameKey!==s.frameKey||f.scene.sourceWidth!==s.sourceWidth||f.scene.sourceHeight!==s.sourceHeight||f.scanRevision!==frame.scanRevision||f.calibrationRevision!==frame.calibrationRevision)return unavailable('stale_geometry_evidence');
 if(evidence.scope!=='single_nonoverlapping_layer'||!['complete','partial'].includes(evidence.coverage)||!['independent_vector','independent_raster','manual_reference'].includes(evidence.origin))return unavailable('independent_single_layer_scope_required');
 const {sourceWidth:w,sourceHeight:h}=s;
 if(!Array.isArray(evidence.groups)||evidence.groups.length>128||!evidence.groups.length||!Array.isArray(scan)||scan.length>128)return unavailable('geometry_evidence_budget_or_missing');
 let edges=0;const ids=new Set<string>(),segmentIds=new Map<string,{key:string;role:BoundaryGroup['role'];uses:number}>(),regions:CoverageRegion[]=[];
 for(const g of evidence.groups){if(!g||!Array.isArray(g.segments)||(edges+=g.segments.length)>MAX_EDGES||ids.has(g.id))return unavailable('invalid_or_excessive_boundary_groups');const r=reconstruct(g,w,h);if(!r)return unavailable('unclosed_ambiguous_or_invalid_boundary');ids.add(r.id);for(const seg of g.segments){const key=[pointKey(seg.p1),pointKey(seg.p2)].sort().join(';'),old=segmentIds.get(seg.id);if(old&&(old.key!==key||old.role!=='roof'||g.role!=='roof'||old.uses>=2))return unavailable('conflicting_boundary_segment_identity');segmentIds.set(seg.id,{key,role:g.role,uses:(old?.uses??0)+1});}regions.push(r);}
 if(!regions.some(r=>r.role==='roof'))return unavailable('no_independent_roof_boundary');
 for(const a of scan){if(!a||a.kind!=='outline'||!Array.isArray(a.points)||(edges+=a.points.length)>MAX_EDGES||a.issues.length||!Array.from(a.points).every(p=>validPoint(p,w,h))||!validRing(a.points))return unavailable('invalid_or_excessive_scan_outline');}
 const result=sweep(regions,scan,w,h);if(!result)return unavailable('coverage_comparison_budget_or_numerical_failure');if(result.invalid)return unavailable('overlapping_reference_roofs_or_invalid_openings');
 const {m,cells,numericArea}=result,diagnostics:string[]=[];
 if(m.missingPx2>numericArea)diagnostics.push('missing_reference_coverage');
 if(m.extraOutsideEvidencePx2>numericArea&&evidence.coverage==='complete')diagnostics.push('scan_coverage_outside_reference');
 if(m.overlapExcessPx2>numericArea)diagnostics.push('overlapping_scan_outlines');
 if(m.openingPx2>numericArea)diagnostics.push('opening_evidence_requires_deduction_review');
 if(evidence.coverage==='partial')diagnostics.push('partial_reference_coverage_no_excess_conclusion');
 return {state:'compared',status:diagnostics.some(x=>x!=='partial_reference_coverage_no_excess_conclusion')?'discrepancies':evidence.coverage==='complete'?'agreement_with_evidence':'partial_evidence',coverage:evidence.coverage,origin:evidence.origin,revision:evidence.revision,metrics:m,regions,cells:cells.filter(c=>c.kind!=='extra'||evidence.coverage==='complete'),diagnostics,writeAuthorized:false};
}
