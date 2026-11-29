/** Shared read-only display projection; numerical overlay data only, no raw SVG,
 * HTML or model labels injected into the overlay. Browser and report use same map. */
import {AI_COMPONENT_REGISTRY} from './aiComponentRegistry';
import type {MeasurementReview} from './measurementReview';
export type ReviewDocument=Extract<MeasurementReview,{state:'review'}>;
export type ReviewLayer='calibration'|'geometry'|'all'|'discrepancies'|'components';
export const REVIEW_STATUS_COPY={within_assumed_limits:'Meets assumed scale limits — verify source',needs_review:'Needs review',unknown:'Accuracy not established',unavailable:'Calibration unavailable'} as const;
const reasons:Record<string,string>={saved_cache_conflict:'Stored scale caches disagree with the native recomputation. Displayed scale is recomputed from references; confirm before using quantities.',no_calibration_evidence:'No calibration evidence was supplied.',stale_calibration_or_source:'Calibration belongs to another source or revision.',candidate_requires_review:'Candidate references only — not applied to measurements.',saved_scale_meets_assumed_limits:'Saved calibration meets the supplied sensitivity limits.',accuracy_not_established:'No applicable, verified uncertainty assumptions were supplied.',conflicting_saved_references:'Saved references disagree.',inconsistent_scale_intervals:'Reference scales conflict under the supplied assumptions.',independent_direction_not_established:'Independent directional evidence is missing.',accuracy_budget_exceeded:'Scale sensitivity exceeds the required quantity limits.',invalid_reference_interval:'Reference span is too short or uncertainty is invalid.',ambiguous_dimension_associations:'Several dimension associations are plausible.',insufficient_references:'Find additional independent dimension references.',no_independent_direction_pair:'Find a reference in another direction.',unresolved_dimension_associations:'Inspect unresolved written dimensions.'};
export function reviewReason(code:string):string{return reasons[code]??code.replace(/_/g,' ');}
export function renderMeasurementReviewOverlay(review:ReviewDocument,layer:ReviewLayer,selectedId:string|null=null):string{
 const {sourceWidth:w,sourceHeight:h}=review.frame.scene;
 const stroke=Math.max(1.5,Math.max(w,h)/500),radius=stroke*1.8;
 const out=[`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`];
 if(layer!=='calibration')for(const shape of review.scan.shapes){
  if(!shape.points.length)continue;
  const bad=shape.issues.length>0;
  const c=bad?'#dc2626':shape.kind==='outline'?'#2563eb':AI_COMPONENT_REGISTRY[shape.kind].colour;
  const pts=shape.points.map(p=>`${p.x},${p.y}`).join(' '),tag=shape.kind==='outline'?'polygon':'polyline';
  // Dark under-stroke keeps white (spouting) and light component lines visible.
  out.push(`<${tag} points="${pts}" fill="none" stroke="#111827" stroke-opacity=".65" stroke-width="${stroke*2.2}" stroke-linejoin="round"/>`);
  out.push(`<${tag} points="${pts}" fill="none" stroke="${c}" stroke-width="${stroke*1.25}" stroke-linejoin="round"${bad||shape.kind!=='outline'&&AI_COMPONENT_REGISTRY[shape.kind].dashed?` stroke-dasharray="${stroke*4} ${stroke*2}"`:''}/>`);
 }
 if(layer==='all'||layer==='discrepancies'){
  const comparison=review.completeness;
  if(comparison?.state==='compared'){
   const colours={missing:'#f59e0b',extra:'#dc2626',overlap:'#9333ea',opening:'#0891b2'};
   for(const cell of comparison.cells){const pts=cell.points.map(p=>`${p.x},${p.y}`).join(' ');out.push(`<polygon points="${pts}" fill="${colours[cell.kind]}" fill-opacity=".32" stroke="none"/>`);}
   for(const region of comparison.regions){const pts=region.points.map(p=>`${p.x},${p.y}`).join(' ');out.push(`<polygon points="${pts}" fill="${region.role==='opening'?colours.opening:'none'}" fill-opacity=".22" stroke="${region.role==='opening'?colours.opening:'#b45309'}" stroke-width="${stroke}" stroke-dasharray="${stroke*4} ${stroke*2}"/>`);}
  }
 }
 if(layer==='components'||layer==='all'){
  const c=review.components;if(c?.state==='compared')for(const r of c.regions){const [a,b]=r.points,colours={missing:'#f59e0b',extra:'#dc2626',duplicate:'#9333ea',classification:'#0891b2',unclassified:'#ec4899'};out.push(`<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="${colours[r.issue]}" stroke-width="${stroke*3}" stroke-dasharray="${stroke*4} ${stroke*2}" stroke-linecap="round"/>`);}
 }
 if(layer==='calibration'||layer==='all')for(const r of review.calibration.referenceRows){
  const focus=selectedId===r.id,c=r.role==='used'||r.role==='proposed'?'#087f8c':'#b45309',a=r.sourceP1,b=r.sourceP2;
  const sw=stroke*(focus?2.5:1.5),mid={x:(a.x+b.x)/2,y:(a.y+b.y)/2};
  out.push(`<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="white" stroke-width="${sw*2}"/>`,`<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="${c}" stroke-width="${sw}"${r.role==='alternative'||r.role==='unresolved'?` stroke-dasharray="${stroke*4} ${stroke*2}"`:''}/>`);
  for(const p of [a,b])out.push(`<circle cx="${p.x}" cy="${p.y}" r="${radius}" stroke="white" stroke-width="${stroke/2}" fill="${c}"/>`,`<path d="M${p.x-radius*1.6} ${p.y} H${p.x+radius*1.6} M${p.x} ${p.y-radius*1.6} V${p.y+radius*1.6}" stroke="${c}" stroke-width="${stroke/2}"/>`);
  const m=r.sourceLabelCenter??mid, font=stroke*4.5;
  // Place number below the span instead of concealing original dimension text.
  const x=Math.min(w-font,Math.max(font,mid.x)),y=Math.min(h-font,Math.max(font,mid.y+font*1.3));
  if(r.sourceLabelCenter)out.push(`<circle cx="${m.x}" cy="${m.y}" r="${radius*1.3}" stroke="${c}" stroke-width="${stroke/2}" fill="none" stroke-dasharray="${stroke} ${stroke}"/>`);
  out.push(`<circle cx="${x}" cy="${y}" r="${font*.78}" fill="${c}" stroke="white" stroke-width="${stroke/2}"/><text x="${x}" y="${y+font*.32}" font-size="${font}" font-family="sans-serif" text-anchor="middle" fill="white">${r.number}</text>`);
 }
 return out.join('')+'</svg>';
}
/** Source image is supplied by authorized native loader, not from a URL embedded
 * by the model. Compare exact normalized raster bytes before displaying overlays. */
export async function verifyReviewRasterBytes(bytes:ArrayBuffer,expectedSha256:string):Promise<boolean>{
 if(!/^[a-f0-9]{64}$/.test(expectedSha256)||bytes.byteLength===0||bytes.byteLength>40_000_000||!globalThis.crypto?.subtle)return false;
 try{const hash=await crypto.subtle.digest('SHA-256',bytes);return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')===expectedSha256;}catch{return false;}
}
