/** Bridge original PDF segment identities to the existing completeness engine.
 * Geometry comes only from the bound original, never from semantic/model
 * coordinates. A semantic assignment is a hypothesis until independently
 * verified; no closed rectangle is automatically a roof or opening. */
import {bindPdfCapture,type PdfCapture} from './pdfPlanVectors';
import type {PlanSource} from './planEvidence';
import type {BoundGeometryEvidence,BoundaryGroup} from './geometryCompleteness';
import type {ReviewFrame} from './measurementReview';
import {findSelfIntersection,polygonArea,verticesDistinct} from './precision/precisionGeometry';
import type {Point} from './calibrationTypes';
export type PdfBoundarySelection={id:string;role:BoundaryGroup['role'];segmentIds:readonly string[]};
export function bindPdfBoundaryEvidence(frame:ReviewFrame,expected:PlanSource,capture:PdfCapture,selections:readonly PdfBoundarySelection[]):{state:'candidate';evidence:BoundGeometryEvidence;writeAuthorized:false}|{state:'held';reason:string;writeAuthorized:false}{
 const hold=(reason:string)=>({state:'held' as const,reason,writeAuthorized:false as const});
 const s=frame?.scene,i=expected?.identity,v=expected?.view;
 if(!s||!i||!v||!frame.geometryEvidenceRevision||i.pageId!==s.pageId||i.imageRevision!==s.imageRevision||i.viewId!==frame.viewId||expected.sourceWidth!==s.sourceWidth||expected.sourceHeight!==s.sourceHeight)return hold('boundary_source_frame_mismatch');
 const bound=bindPdfCapture(capture,expected,frame.rasterSha256);if(bound.state==='held')return bound;
 if(!Array.isArray(selections)||!selections.length||selections.length>128||!bound.evidence.complete)return hold('boundary_selection_budget_or_missing');
 const source=new Map(bound.evidence.segments.map(x=>[x.id,x]));if(source.size!==bound.evidence.segments.length)return hold('duplicate_source_segment_identity');
 const groups:BoundaryGroup[]=[],ids=new Set<string>();let edges=0;
 const inside=(p:Point)=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.x>=v.x&&p.y>=v.y&&p.x<=v.x+v.width&&p.y<=v.y+v.height;
 for(const selection of selections as readonly PdfBoundarySelection[]){
  if(!selection||typeof selection.id!=='string'||!selection.id||selection.id.length>256||ids.has(selection.id)||!['roof','opening'].includes(selection.role)||!Array.isArray(selection.segmentIds)||selection.segmentIds.length<3||selection.segmentIds.length>256||new Set(selection.segmentIds).size!==selection.segmentIds.length||(edges+=selection.segmentIds.length)>512)return hold('invalid_boundary_selection');
  const segments=(selection.segmentIds as readonly string[]).map(id=>source.get(id));if(segments.some(x=>!x||!inside(x.p1)||!inside(x.p2)))return hold('unknown_or_out_of_view_source_segment');
  // Reuse native ring validation. A selection must be a single ordered closed
  // path; unordered source selections can use the existing reconstruction UI.
  const rows=segments.map(x=>x!);const equal=(a:Point,b:Point)=>a.x===b.x&&a.y===b.y;
  const points=[rows[0].p1];let end=rows[0].p2;points.push(end);
  for(const row of rows.slice(1)){if(equal(end,row.p1))end=row.p2;else if(equal(end,row.p2))end=row.p1;else return hold('boundary_selection_not_connected');points.push(end);}
  if(!equal(points[0],end))return hold('boundary_selection_not_closed');points.pop();
  const vertices=points.map((point,i)=>({id:String(i),point}));if(!verticesDistinct(vertices)||polygonArea(vertices)<=1e-6||findSelfIntersection(vertices))return hold('invalid_boundary_selection_geometry');
  ids.add(selection.id);groups.push({id:selection.id,role:selection.role,segments:rows.map(x=>({id:x.id,p1:{...x.p1},p2:{...x.p2}}))});
 }
 if(!groups.some(x=>x.role==='roof'))return hold('no_independent_roof_boundary');
 // Only partial: vector extraction alone cannot establish semantic completeness
 // or physical layer identity. Trusted caller supplies one physical scope.
 return {state:'candidate',evidence:{frame,revision:frame.geometryEvidenceRevision,scope:'single_nonoverlapping_layer',coverage:'partial',origin:'independent_vector',groups},writeAuthorized:false};
}
