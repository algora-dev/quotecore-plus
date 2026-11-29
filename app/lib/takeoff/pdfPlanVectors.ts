/** PDF.js 6.3.289 straight-stroke evidence adapter. Read-only, not semantic
 * classification. Version-pinned because constructPath is a renderer IR, not
 * a stable PDF syntax API. Unknown visibility/geometry is a hold, not absence.
 * Use the exact viewport used to render the original PNG, not canvas ratios. */
import {applyAffine,composeAffine,isAffineInvertible,isPointInRaster,distance} from './calibrationCoordinates';
import type {Affine2D,Point} from './calibrationTypes';
import {projectPdfTextItem,type PlanEvidence,type PlanLabel,type PlanSegment,type PlanSource} from './planEvidence';
export const PDF_VECTOR_VERSION='6.3.289';
export type PdfViewport={width:number;height:number;transform:readonly number[]};
export type PdfOperators={fnArray:readonly number[];argsArray:readonly unknown[]};
export type PdfVectorPage={pageNumber:number;getOperatorList(options:{annotationMode:1}):Promise<PdfOperators>;getTextContent(options:{includeMarkedContent:true}):Promise<{items:readonly unknown[]}>};
export type ClosedStroke={id:string;segmentIds:string[]};
export type VectorResult={state:'extracted';segments:PlanSegment[];labels:PlanLabel[];closedStrokes:ClosedStroke[];writeAuthorized:false}|{state:'held';reason:string;writeAuthorized:false};
const hold=(reason:string):VectorResult=>({state:'held',reason,writeAuthorized:false});
const identity:Affine2D=[1,0,0,1,0,0];
const MAX_OPS=100_000,MAX_SEGMENTS=5000,MAX_LABELS=500,MAX_PATH_VALUES=100_000;
const numbers=(x:unknown):number[]|null=>Array.isArray(x)||x instanceof Float32Array||x instanceof Float64Array?Array.from(x as ArrayLike<number>):null;
const matrix=(x:unknown):Affine2D|null=>{const a=numbers(x);return a&&a.length===6&&a.every(Number.isFinite)&&isAffineInvertible(a as unknown as Affine2D)?a as unknown as Affine2D:null;};
const same=(a:Point,b:Point)=>distance(a,b)<=1e-7;
// Non-geometric, non-visibility operators in this exact worker version.
// Text modes, colours, dash, clipping, images, fills, forms, optional content,
// transparency and unknown operators are handled explicitly or held.
const benign=new Set([1,2,3,4,5,7,8,31,32,33,34,35,36,37,39,40,41,42,43,44,45,46,47,71]);
export function projectPdfVectors(version:string,viewport:PdfViewport,ops:PdfOperators,textItems:readonly unknown[]):VectorResult{
 if(version!==PDF_VECTOR_VERSION)return hold('unsupported_pdfjs_version');
 const v=matrix(viewport?.transform),w=viewport?.width,h=viewport?.height;
 if(!v||![w,h].every(Number.isFinite)||w<=0||h<=0||Math.ceil(w)>20000||Math.ceil(h)>20000||Math.ceil(w)*Math.ceil(h)>100_000_000)return hold('invalid_render_viewport');
 if(!Array.isArray(ops?.fnArray)||!Array.isArray(ops?.argsArray)||ops.fnArray.length!==ops.argsArray.length||ops.fnArray.length>MAX_OPS||!Array.isArray(textItems)||textItems.length>MAX_OPS)return hold('parser_budget_or_invalid_operator_list');
 let ctm=identity,pathValues=0;const stack:Affine2D[]=[],segments:PlanSegment[]=[],closedStrokes:ClosedStroke[]=[],labels:PlanLabel[]=[];
 const inPage=(p:Point)=>isPointInRaster(p,w,h);
 for(let i=0;i<ops.fnArray.length;i++){
  const op=ops.fnArray[i],args=ops.argsArray[i];
  if(op===10){if(stack.length>=64)return hold('graphics_state_budget');stack.push(ctm);continue;}
  if(op===11){const prior=stack.pop();if(!prior)return hold('unbalanced_graphics_state');ctm=prior;continue;}
  if(op===12){const m=matrix(args);if(!m)return hold('invalid_graphics_transform');ctm=composeAffine(ctm,m);if(!matrix(ctm))return hold('invalid_graphics_transform');continue;}
  if(op===38){if(!Array.isArray(args)||args.length!==1||args[0]!==0)return hold('unsupported_text_visibility');continue;}
  if(op===6){if(!Array.isArray(args)||!Array.isArray(args[0])||args[0].length!==0)return hold('unsupported_dashed_geometry');continue;}
  if(op===58||op===59){if(!Array.isArray(args)||typeof args[0]!=='string'||!/^#[0-9a-f]{6}$/i.test(args[0])||args[0].toLowerCase()==='#ffffff')return hold('unsupported_colour_or_visibility');continue;}
  if(op===70){if(!Array.isArray(args)||args[0]==='OC')return hold('optional_content_visibility_unresolved');continue;}
  if(benign.has(op))continue;
  if(op!==91)return hold(`unsupported_graphics_operator:${op}`);
  // Worker IR: [paint operation, [Float32Array path], bounding box].
  // 20 stroke / 21 closeStroke; 0 move, 1 line, 2 cubic, 4 close.
  if(!Array.isArray(args)||args.length!==3||!Array.isArray(args[1])||args[1].length!==1)return hold('invalid_path_ir');
  if(args[0]!==20&&args[0]!==21)return hold('unsupported_nonstroke_path');
  const raw=args[1][0];if(raw===null)continue;
  const path=numbers(raw);if(!path||!path.length||(pathValues+=path.length)>MAX_PATH_VALUES||!path.every(Number.isFinite))return hold('invalid_or_excessive_path_ir');
  const transform=composeAffine(v,ctm);if(!matrix(transform))return hold('invalid_graphics_transform');
  let start:Point|null=null,last:Point|null=null,ids:string[]=[],closed=false,sub=0;
  const add=(a:Point,b:Point)=>{if(same(a,b))return true;if(segments.length>=MAX_SEGMENTS)return false;const id=`pdf-op${i}-s${sub}-e${ids.length}`;segments.push({id,p1:a,p2:b});ids.push(id);return true;};
  const finish=()=>{if((closed||start&&last&&same(start,last))&&ids.length>=3)closedStrokes.push({id:`pdf-op${i}-s${sub}`,segmentIds:ids.slice()});};
  for(let j=0;j<path.length;){const cmd=path[j++];
   if(cmd===0||cmd===1){if(j+2>path.length)return hold('invalid_path_ir');const p=applyAffine(transform,{x:path[j++],y:path[j++]});if(!inPage(p))return hold('path_outside_render_viewport');
    if(cmd===0){finish();sub++;start=p;last=p;ids=[];closed=false;}
    else{if(!last||closed)return hold('unsupported_path_continuation');if(!add(last,p))return hold('segment_budget_exceeded');last=p;}
   }else if(cmd===4){if(!start||!last)return hold('invalid_path_ir');if(!closed&&!add(last,start))return hold('segment_budget_exceeded');last=start;closed=true;}
   else return hold('unsupported_curved_or_unknown_path');
  }
  if(args[0]===21&&!closed&&start&&last){if(!add(last,start))return hold('segment_budget_exceeded');closed=true;}
  finish();
 }
 if(stack.length)return hold('unbalanced_graphics_state');
 for(let i=0;i<textItems.length;i++){
  const item=textItems[i] as {str?:unknown;type?:unknown;tag?:unknown;transform?:unknown;width?:unknown;height?:unknown;dir?:unknown};
  if(!item||typeof item!=='object')return hold('invalid_text_item');
  if(typeof item.str!=='string'){if(['beginMarkedContent','beginMarkedContentProps','endMarkedContent'].includes(String(item.type))&&item.tag!=='OC')continue;return hold('unsupported_text_item');}
  if(!item.str.trim())continue;
  const t=matrix(item.transform);if(!t||typeof item.width!=='number'||typeof item.height!=='number'||item.str.length>128||item.dir!=='ltr')return hold('unsupported_text_geometry');
  const label=projectPdfTextItem({str:item.str,transform:t,width:item.width,height:item.height,dir:item.dir},v,`pdf-text${i}`);
  if(!label||!inPage(label.center))return hold('text_outside_or_invalid_viewport');
  if(labels.length>=MAX_LABELS)return hold('label_budget_exceeded');labels.push(label);
 }
 if(!segments.length)return hold('no_straight_vector_evidence');
 if(labels.length*segments.length>500_000)return hold('extraction_budget_exceeded');
 return {state:'extracted',segments,labels,closedStrokes,writeAuthorized:false};
}
/** Actual PDFPageProxy API seam, not a new parser. SDK errors are explicit holds. */
export async function readPdfPageVectors(version:string,page:PdfVectorPage,viewport:PdfViewport):Promise<VectorResult>{
 if(version!==PDF_VECTOR_VERSION)return hold('unsupported_pdfjs_version');
 try{const [ops,text]=await Promise.all([page.getOperatorList({annotationMode:1}),page.getTextContent({includeMarkedContent:true})]);return projectPdfVectors(version,viewport,ops,text.items);}catch{return hold('pdf_parser_failed');}
}
export type PdfCapture={documentHash:string;rasterSha256:string;pageIndex:number;viewport:PdfViewport;vectors:VectorResult};
/** Trusted loader must supply both independently established hashes. A browser
 * capture is a proposal, not authentication; never accept a model-supplied
 * capture or promote it to canonical evidence without trusted re-extraction. */
export function bindPdfCapture(capture:PdfCapture,expected:PlanSource,expectedRasterSha256:string):{state:'bound';evidence:PlanEvidence;closedStrokes:ClosedStroke[];writeAuthorized:false}|{state:'held';reason:string;writeAuthorized:false}{
 const hex=(x:unknown)=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
 if(!capture||!expected?.identity||!expected.view||!capture.vectors||!hex(expectedRasterSha256)||!hex(capture.documentHash)||capture.documentHash!==expected.identity.documentHash||capture.rasterSha256!==expectedRasterSha256||!Number.isSafeInteger(capture.pageIndex)||capture.pageIndex<0||capture.pageIndex!==expected.identity.pageIndex||Math.ceil(capture.viewport?.width)!==expected.sourceWidth||Math.ceil(capture.viewport?.height)!==expected.sourceHeight)return {state:'held',reason:'pdf_capture_binding_mismatch',writeAuthorized:false};
 if(capture.vectors.state==='held')return capture.vectors;
 if(capture.vectors.state!=='extracted'||!Array.isArray(capture.vectors.segments)||!Array.isArray(capture.vectors.labels)||!Array.isArray(capture.vectors.closedStrokes)||capture.vectors.segments.length>MAX_SEGMENTS||capture.vectors.labels.length>MAX_LABELS)return {state:'held',reason:'invalid_capture_vectors',writeAuthorized:false};
 return {state:'bound',evidence:{...expected,identity:{...expected.identity},view:{...expected.view},complete:true,labels:capture.vectors.labels,segments:capture.vectors.segments},closedStrokes:capture.vectors.closedStrokes,writeAuthorized:false};
}
