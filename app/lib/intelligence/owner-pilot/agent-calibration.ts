/** One source-coordinate calibration contract for conditional job preparation.
 * Scale is a projection of immutable PDF points, never a repair of the graph. */
import type {Dossier} from '../structured-geometry/roof-recognition';
import type {PdfPaths,XY} from '../structured-geometry/pdf-evidence';
import {planSuggestions} from '../structured-geometry/roof-plan-review';

export type AgentCalibration={
 sourceHash:string;page:number;denominator:number;
 method:'corroborated'|'derived'|'owner-scale'|'owner-points'|'provisional';
 refs:string[];points?:[XY,XY];metres?:number;
 /** Optional only to read R6.6 saved jobs; every newly created value is bound. */
 status?:'verified'|'owner-confirmed'|'provisional';
 sourceFrame?:string;viewId?:string;version?:number;reason?:string;independentEvidence?:string;
};
type Span=NonNullable<PdfPaths['calibrationProposal']>['dimensions'][number];
const groups=(p:PdfPaths)=>planSuggestions(p).filter(x=>x.basis==='shared-edge'&&x.ids.length>1);
export function pdfSourceFrame(p:PdfPaths){
 const f=p.coordinateFrame;
 if(f&&(f.units!=='pdf-points'||f.origin!=='bottom-left'||f.rotation!==0||f.userUnit!==1||f.crop!=='media-box'))throw Error('Unsupported PDF coordinate frame');
 if(!Number.isFinite(p.width)||!Number.isFinite(p.height)||p.width<=0||p.height<=0)throw Error('Invalid PDF coordinate frame');
 return JSON.stringify(['pdf-points','bottom-left',0,1,'media-box',p.width,p.height]);
}
export function calibrationViewId(p:PdfPaths,selectedIds?:string[]){
 if(p.roofProposal)return `page-${p.page}:proposal:${[...p.roofProposal.outlineRefs].sort().join(',')}`;
 const candidates=groups(p),ids=selectedIds??(candidates.length===1?candidates[0].ids:[]);
 if(ids.length){const available=new Set([...(p.topology?.cells??[]),...p.paths].map(x=>x.id));if(new Set(ids).size!==ids.length||ids.some(x=>!available.has(x)))throw Error('Unknown calibration view');}
 return `page-${p.page}:${ids.length?`cells:${[...ids].sort().join(',')}`:'unselected'}`;
}
function distinctDirections(ds:Span[]){return ds.some((a,i)=>ds.slice(i+1).some(b=>{const ax=a.b[0]-a.a[0],ay=a.b[1]-a.a[1],bx=b.b[0]-b.a[0],by=b.b[1]-b.a[1];return ![a.ref,...a.tickRefs].some(r=>[b.ref,...b.tickRefs].includes(r))&&Math.abs(ax*by-ay*bx)/(Math.hypot(ax,ay)*Math.hypot(bx,by))>.2;}));}
export function independentDimensions(p:PdfPaths){return distinctDirections(p.calibrationProposal?.dimensions??[]);}
function regionSpans(p:PdfPaths,ds:Span[],selectedIds?:string[]):Span[]{
 const candidates=groups(p),ids=selectedIds??(candidates.length===1?candidates[0].ids:[]);
 const points=p.roofProposal?.outline??[...(p.topology?.cells??[]),...p.paths].filter(c=>ids.includes(c.id)).flatMap(c=>c.ring);
 if(!points?.length)return [];
 const minX=Math.min(...points.map(v=>v[0])),maxX=Math.max(...points.map(v=>v[0])),minY=Math.min(...points.map(v=>v[1])),maxY=Math.max(...points.map(v=>v[1]));const pad=Math.max(maxX-minX,maxY-minY)*.15;
 return ds.filter(d=>[d.a,d.b].every(v=>v[0]>=minX-pad&&v[0]<=maxX+pad&&v[1]>=minY-pad&&v[1]<=maxY+pad));
}
export function nextCalibration(p:PdfPaths,candidate:AgentCalibration,previous?:AgentCalibration,selectedIds?:string[]):AgentCalibration{
 if(candidate.sourceHash!==p.sourceHash||candidate.page!==p.page||!Number.isFinite(candidate.denominator)||candidate.denominator<1||candidate.denominator>100000)throw Error('Calibration source or scale is invalid');
 const sourceFrame=pdfSourceFrame(p),viewId=calibrationViewId(p,selectedIds);
 const status=candidate.method==='provisional'?'provisional':candidate.method==='corroborated'||candidate.method==='derived'?'verified':'owner-confirmed';
 const current={...candidate,status,sourceFrame,viewId,version:1} as AgentCalibration;
 if(previous?.sourceHash===p.sourceHash&&previous.page===p.page){
  const priorVersion=Number.isSafeInteger(previous.version)&&previous.version!>=1?previous.version!:1;
  const same=previous.denominator===current.denominator&&previous.method===current.method&&previous.sourceFrame===sourceFrame&&previous.viewId===viewId&&JSON.stringify(previous.refs)===JSON.stringify(current.refs)&&JSON.stringify(previous.points)===JSON.stringify(current.points)&&previous.metres===current.metres&&previous.independentEvidence===current.independentEvidence;
  current.version=same?priorVersion:priorVersion+1;
 }
 return current;
}
export function calibrationAssessment(p:PdfPaths,d?:Dossier,selectedIds?:string[]):{calibration:AgentCalibration|null;candidate:number|null;reason:string}{
 const hold=(reason:string,candidate:number|null=null)=>({calibration:null,candidate,reason});
 try{pdfSourceFrame(p);calibrationViewId(p,selectedIds);}catch{return hold('Current drawing coordinates require a supported frame.');}
 if(d?.sourceHash!==p.sourceHash||d.truncated)return hold('Current drawing inventory is incomplete.');
 const page=d.pages.find(x=>x.page===p.page);if(!page||!['text','partial'].includes(page.status)||page.drawingIndex)return hold('No reliable same-page drawing evidence.');
 const o=p.calibrationObservations,c=p.calibrationProposal;
 if(page.hits.some(h=>/not\s+to\s+scale|\bNTS\b/i.test(h.excerpt))||o?.notToScale)return hold('Drawing is marked not to scale.');
 const scales=new Set([...(o?.scales??[]),...page.hits.filter(h=>h.kind==='scale').flatMap(h=>[...h.excerpt.matchAll(/\b1\s*:\s*(\d{1,5})\b/g)].map(m=>Number(m[1])))]);
 if(scales.size>1)return hold('Multiple scale ratios on this page; identify the correct drawing region.');
 if(o?.incomplete)return hold('Some dimension associations are ambiguous or exceed the inspection limit.');
 if(!o&&page.status==='partial')return hold('Complete selected-page calibration evidence is required.',c?.denominator??null);
 const ds=regionSpans(p,o?.dimensions??c?.dimensions??[],selectedIds);
 if(!distinctDirections(ds))return hold('Two independent dimension directions near the roof are required.',c?.denominator??(scales.size===1?[...scales][0]:null));
 const factors=ds.map(x=>x.metres/Math.hypot(x.b[0]-x.a[0],x.b[1]-x.a[1])).sort((a,b)=>a-b);
 const mid=Math.floor(factors.length/2),factor=factors.length%2?factors[mid]:(factors[mid-1]+factors[mid])/2,derived=factor*72/.0254;
 if(!Number.isFinite(derived)||derived<1||derived>100000)return hold('Derived scale outside supported limits.');
 const agrees=(k:number)=>ds.every(x=>Math.abs(Math.hypot(x.b[0]-x.a[0],x.b[1]-x.a[1])*k-x.metres)<=Math.max(.001,x.metres*.005));
 if(!agrees(factor))return hold('Independent dimensions disagree; scale remains provisional.');
 const nominal=scales.size===1?[...scales][0]:c?.denominator??null;
 if(nominal!==null&&!agrees(nominal*.0254/72))return hold('Printed scale disagrees with measured dimensions. Confirm the effective scale (possible resized drawing).',derived);
 const denominator=nominal??derived;
 return {calibration:nextCalibration(p,{sourceHash:p.sourceHash,page:p.page,denominator,method:nominal===null?'derived':'corroborated',refs:ds.map(x=>x.ref)},undefined,selectedIds),candidate:denominator,reason:nominal===null?'Independent source dimensions establish a consistent effective scale.':'Independent source dimensions corroborate the printed scale.'};
}
export function autoCalibration(p:PdfPaths,d?:Dossier,selectedIds?:string[]){return calibrationAssessment(p,d,selectedIds).calibration;}
export function provisionalCalibration(p:PdfPaths,reason='Scale has not been verified.',previous?:AgentCalibration,selectedIds?:string[]):AgentCalibration{
 return nextCalibration(p,{sourceHash:p.sourceHash,page:p.page,denominator:100,method:'provisional',refs:[],reason:reason.slice(0,500)},previous,selectedIds);
}
export function ownerCalibration(p:PdfPaths,raw:unknown,previous?:AgentCalibration,selectedIds?:string[]):AgentCalibration{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Confirm current drawing calibration');const r=raw as Record<string,unknown>;
 if(r.sourceHash!==p.sourceHash||r.page!==p.page||r.confirmed!==true)throw Error('Calibration source changed; inspect the current page');
 const base={sourceHash:p.sourceHash,page:p.page,refs:[]};
 const valid=(v:unknown,min:number,max:number):number=>{if(typeof v!=='number'||!Number.isFinite(v)||v<min||v>max)throw Error('Calibration value outside supported range');return v;};
 if(r.method==='owner-scale')return nextCalibration(p,{...base,method:'owner-scale',denominator:valid(r.denominator,1,100000)},previous,selectedIds);
 if(r.method!=='owner-points'||!Array.isArray(r.points)||r.points.length!==2)throw Error('Select two known dimension endpoints');
 const points=r.points.map(v=>{if(!Array.isArray(v)||v.length!==2)throw Error('Invalid calibration point');return [valid(v[0],0,p.width),valid(v[1],0,p.height)] as XY;}) as [XY,XY];
 const independentEvidence=typeof r.independentEvidence==='string'?r.independentEvidence.trim():'';
 if(independentEvidence.length>500)throw Error('Independent dimension source must be 500 characters or fewer.');
 const distance=Math.hypot(points[0][0]-points[1][0],points[0][1]-points[1][1]);if(distance<8)throw Error('Select a longer known dimension');const metres=valid(r.metres,.001,10000);
 return nextCalibration(p,{...base,method:'owner-points',points,metres,...(independentEvidence?{independentEvidence}:{}),denominator:valid(metres/distance*72/.0254,1,100000)},previous,selectedIds);
}
export function effectiveAgentCalibration(p:PdfPaths,c?:AgentCalibration,selectedIds?:string[]){
 if(!c||c.sourceHash!==p.sourceHash||c.page!==p.page||!Number.isFinite(c.denominator)||c.denominator<1||c.denominator>100000)return null;
 try{if(c.sourceFrame&&c.sourceFrame!==pdfSourceFrame(p)||c.viewId&&c.viewId!==calibrationViewId(p,selectedIds))return null;}catch{return null;}
 return c.denominator*.0254/72;
}
export function calibrationReadyForHandoff(p:PdfPaths,c?:AgentCalibration,selectedIds?:string[]){return effectiveAgentCalibration(p,c,selectedIds)!==null&&c?.method!=='provisional'&&c?.status!=='provisional';}
/** Dependants must be recomputed; purchasing, spacing and money are not scaled. */
export function calibrationChange(p:PdfPaths,before:AgentCalibration,after:AgentCalibration,selectedIds?:string[]){
 const a=effectiveAgentCalibration(p,before,selectedIds),b=effectiveAgentCalibration(p,after,selectedIds);
 if(a===null||b===null)throw Error('Recalibration requires the same source frame and view');
 const k=b/a;
 return {linearFactor:k,areaFactor:k*k,preserveSourceGeometry:true as const,preserveConnections:true as const,recompute:['quantities','purchase-quantities','pricing','review'] as const};
}
/** Connectivity is a source-drawing inference, not a fixed construction limit.
 * Both the recorded movement and its acceptance band use the current factor. */
export function scaledProposalConnectivity(p:PdfPaths,c?:AgentCalibration){
 const source=p.roofProposal?.connectivity,factor=effectiveAgentCalibration(p,c);
 if(!source||factor===null)return null;
 const referenceFactor=source.referenceMetresPerPoint??(source.toleranceMetres===null?null:source.toleranceMetres/source.tolerancePoints);
 return {basis:'source-relative' as const,metresPerPoint:factor,referenceMetresPerPoint:referenceFactor,linearFactor:referenceFactor===null?null:factor/referenceFactor,tolerancePoints:source.tolerancePoints,axisTolerancePoints:source.axisTolerancePoints,toleranceMetres:source.tolerancePoints*factor,axisToleranceMetres:source.axisTolerancePoints*factor,joins:source.joins.map(j=>{const from=p.roofProposal!.lines[j.run][j.end],points=Math.hypot(j.point[0]-from[0],j.point[1]-from[1]),band=j.method==='supported-axis-extension'?source.axisTolerancePoints:source.tolerancePoints;return {...j,from,sourceMovementPoints:points,movementMetres:points*factor,bandMetres:band*factor,withinSourceBand:points<=band+1e-7};})};
}
