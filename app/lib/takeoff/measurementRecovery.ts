/** R6.5B3.6: experimental, read-only native recovery. A trusted loader supplies
 * the independently reviewed document census and any review records. Model
 * suggestions are never review records. Original captures are never modified. */
import {associatePhysicalDimensions,type AssociationBinding,type AssociationInput,type AssociationResult} from './dimensionSourceAssociation';
import {bindPdfCapture} from './pdfPlanVectors';
import {extractPlanReferences,type PlanLabel,type ReferenceProposal} from './planEvidence';
import {parseDistanceSuggestion,normaliseUnitWord} from './calibrationCandidates';
import type {DistanceUnit} from './calibrationTypes';
export type Census={revision:string;documents:{hash:string;pageCount:number}[];pages:{hash:string;pageIndex:number;disposition:'drawing'|'excluded';sourceIds:string[];reviewRef:string}[]};
export type RecoveryOption={id:string;sourceId:string;zoneId:string;fragments:{id:string;text:string;center:{x:number;y:number}}[];joined:string;label:PlanLabel;span:ReferenceProposal;revision:string;documentHash:string;rasterSha256:string};
export type RecoveryReview={optionId:string;reviewRef:string;revision:string;documentHash:string;rasterSha256:string;fragmentIds:string[];joined:string;evidenceKey:string};
const hex=(s:unknown)=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
export const recoveryEvidenceKey=(o:RecoveryOption)=>JSON.stringify([o.sourceId,o.zoneId,o.fragments,o.joined,o.span.segmentIds,o.span.assemblyWitnessIds,o.span.sceneP1,o.span.sceneP2]);
const ref=(s:unknown)=>typeof s==='string'&&s.trim().length>0&&s.length<=128;
const pageKey=(hash:string,page:number)=>`${hash}:${page}`;
export function checkPageCensus(binding:AssociationBinding,census:Census):string[]{
 try{
 const errors:string[]=[];if(census.revision!==binding.geometry.revision||!Array.isArray(census.documents)||!census.documents.length||census.documents.length>100||!Array.isArray(census.pages)||census.pages.length>2000)return ['invalid_or_stale_census'];
 const docs=new Map<string,number>();let total=0;
 for(const d of census.documents){if(!hex(d.hash)||docs.has(d.hash)||!Number.isSafeInteger(d.pageCount)||d.pageCount<1||(total+=d.pageCount)>2000)return ['invalid_document_inventory'];docs.set(d.hash,d.pageCount);}
 const seen=new Set<string>(),sources=new Set<string>();
 for(const p of census.pages){const key=pageKey(p.hash,p.pageIndex);if(!docs.has(p.hash)||!Number.isSafeInteger(p.pageIndex)||p.pageIndex<0||p.pageIndex>=docs.get(p.hash)!||seen.has(key)||!ref(p.reviewRef)||!Array.isArray(p.sourceIds)||!['drawing','excluded'].includes(p.disposition))return ['invalid_page_disposition'];seen.add(key);
 if(p.disposition==='drawing'?!p.sourceIds.length:p.sourceIds.length!==0)return ['invalid_page_disposition'];
 for(const id of p.sourceIds){const s=binding.geometry.sources.find(s=>s.id===id);if(!s||sources.has(id)||s.documentHash!==p.hash||s.pageIndex!==p.pageIndex)return ['census_source_binding_mismatch'];sources.add(id);}}
 for(const [hash,n] of docs)for(let i=0;i<n;i++)if(!seen.has(pageKey(hash,i)))errors.push(`unaccounted_page:${pageKey(hash,i)}`);
 for(const s of binding.geometry.sources)if(!sources.has(s.id))errors.push(`unaccounted_source:${s.id}`);
 return errors;
 }catch{return ['invalid_census'];}
}
const inside=(l:PlanLabel,z:{x:number;y:number;width:number;height:number})=>l.center.x>=z.x&&l.center.x<=z.x+z.width&&l.center.y>=z.y&&l.center.y<=z.y+z.height;
const unitNote=(s:string):DistanceUnit|null=>{const m=s.trim().match(/^(?:all\s+)?dimensions\s+(?:are\s+)?in\s+(mm|cm|m|millimetres|millimeters|centimetres|centimeters|metres|meters|feet|inches|ft|in)(?:\s+unless\s+(?:otherwise\s+)?(?:noted|stated|specified))?\.?$/i);return m?normaliseUnitWord(m[1]):null;};
/** Bounded two-piece numeric or number+unit re-read, using source positions and
 * strict native span/endpoint extraction. No invented OCR, character widths,
 * numerical values or source registration. Competing interpretations survive. */
export function proposeFragmentRecovery(binding:AssociationBinding,input:AssociationInput):{options:RecoveryOption[];findings:string[]}{
 const options:RecoveryOption[]=[],findings:string[]=[];let checks=0,zoneChecks=0;
 try{if(!Array.isArray(binding.registrations)||binding.registrations.length>16)return {options:[],findings:['recovery_scope_limit']};for(const r of binding.registrations){const c=input.captures.find(x=>x.sourceId===r.sourceId)?.capture;if(!c||JSON.stringify(c.viewport)!==JSON.stringify(r.viewport))continue;const bound=bindPdfCapture(c,r.source,r.rasterSha256);if(bound.state!=='bound')continue;
 const ev=bound.evidence;const selectedNote=ev.labels.find(l=>l.id===r.unitNoteLabelId);const unit=selectedNote?unitNote(selectedNote.text):null;
 for(const z of r.zones){if(++zoneChecks>128)return {options:[],findings:['recovery_zone_limit']};const labels=ev.labels.filter(l=>inside(l,z.box)&&z.labels.some(k=>k.id===l.id&&k.raw===l.text));const source={...r.source,view:z.box};const scoped={...ev,view:z.box};
 const original=extractPlanReferences(source,{...scoped,labels},new Map(labels.flatMap(l=>unit?[[l.id,unit] as const]:[])),true,true);if(original.state!=='candidate'){findings.push(`native_hold:${r.sourceId}:${z.id}`);continue;}
 const existing=new Set(original.references.map(x=>x.labelId));
 // PDF.js may itself merge separate glyph runs with an inserted space. Treat
 // this as a new interpretation of the original item, not a new source fact.
 for(const a of labels){if(existing.has(a.id)||!/^\d{1,4} +\d{1,4}$/.test(a.text.trim())||!unit)continue;
 const joined=a.text.replace(/ /g,'');if(!parseDistanceSuggestion(joined,unit))continue;
 const label:PlanLabel={...a,id:`recovery-${options.length}`,text:joined};if(ev.labels.some(l=>l.id===label.id))return {options:[],findings:['derived_label_collision']};
 const rr=extractPlanReferences(source,{...scoped,labels:[label]},new Map([[label.id,unit]]),true,true);if(rr.state!=='candidate'||rr.references.length!==1)continue;const span=rr.references[0];if(original.references.some(x=>(x.segmentIds??[x.segmentId]).some(s=>(span.segmentIds??[span.segmentId]).includes(s))))continue;
 options.push({id:`${r.sourceId}:${z.id}:${a.id}:space`,sourceId:r.sourceId,zoneId:z.id,fragments:[{id:a.id,text:a.text,center:{...a.center}}],joined,label,span,revision:binding.geometry.revision,documentHash:c.documentHash,rasterSha256:c.rasterSha256});if(options.length>100)return {options:[],findings:['recovery_option_limit']};
 }

 for(const a of labels)for(const b of labels){if(++checks>50000)return {options:[],findings:['recovery_budget_exceeded']};if(a.id===b.id||existing.has(b.id)||!/^\d{1,7}(?:[.,]\d{0,4})?$/.test(a.text.trim())||! /^(?:\d{1,7}(?:[.,]\d{1,4})?(?:\s*(?:mm|cm|m|ft|in))?|mm|cm|m|ft|in)$/i.test(b.text.trim()))continue;

 const n=Math.hypot(a.direction.x,a.direction.y),m=Math.hypot(b.direction.x,b.direction.y);if(!n||!m)continue;const ux=a.direction.x/n,uy=a.direction.y/n,dx=b.center.x-a.center.x,dy=b.center.y-a.center.y;
 const scale=original.scene.sourceToScene[0],along=(dx*ux+dy*uy)*scale,off=Math.abs(dx*uy-dy*ux)*scale;if(along<1||along>24||off>1.5||(ux*b.direction.x+uy*b.direction.y)/m<0.995)continue;
 const joined=a.text.trim()+(/^\d/.test(b.text.trim())?'':' ')+b.text.trim();if(!parseDistanceSuggestion(joined,unit))continue;
 const label:PlanLabel={id:`recovery-${options.length}`,text:joined,center:{x:(a.center.x+b.center.x)/2,y:(a.center.y+b.center.y)/2},direction:{...a.direction}};
 if(ev.labels.some(l=>l.id===label.id))return {options:[],findings:['derived_label_collision']};
 const rr=extractPlanReferences(source,{...scoped,labels:[label]},unit?new Map([[label.id,unit]]):undefined,true,true);if(rr.state!=='candidate'||rr.references.length!==1)continue;const span=rr.references[0];if(original.references.some(x=>x.labelId!==a.id&&x.labelId!==b.id&&(x.segmentIds??[x.segmentId]).some(s=>(span.segmentIds??[span.segmentId]).includes(s))))continue;
 options.push({id:`${r.sourceId}:${z.id}:${a.id}:${b.id}`,sourceId:r.sourceId,zoneId:z.id,fragments:[a,b].map(l=>({id:l.id,text:l.text,center:{...l.center}})),joined,label,span,revision:binding.geometry.revision,documentHash:c.documentHash,rasterSha256:c.rasterSha256});if(options.length>100)return {options:[],findings:['recovery_option_limit']};
 }
 }}return {options,findings};}catch{return {options:[],findings:['invalid_recovery_input']};}
}
export function recoverMeasurement(binding:AssociationBinding,input:AssociationInput,census:Census,reviews:readonly RecoveryReview[]=[]){
 const original=associatePhysicalDimensions(binding,input);const censusFindings=checkPageCensus(binding,census);const recovery=proposeFragmentRecovery(binding,input);const findings=[...censusFindings,...recovery.findings];let replay:AssociationResult|null=null;
 if(!Array.isArray(reviews)||reviews.length>100){findings.push('invalid_recovery_reviews');}else if(reviews.length){try{
 const b=structuredClone(binding),i=structuredClone(input);const claimed=new Set<string>(),claimedSpans=new Set<string>();
 for(const review of reviews){const o=recovery.options.find(x=>x.id===review.optionId);if(!o||!ref(review.reviewRef)||review.revision!==o.revision||review.documentHash!==o.documentHash||review.rasterSha256!==o.rasterSha256||review.joined!==o.joined||review.evidenceKey!==recoveryEvidenceKey(o)||JSON.stringify(review.fragmentIds)!==JSON.stringify(o.fragments.map(f=>f.id)))throw Error('stale_or_invalid_recovery_review');
 const fids=o.fragments.map(f=>f.id);const spans=o.span.segmentIds??[o.span.segmentId];const competing=recovery.options.some(x=>x.id!==o.id&&x.sourceId===o.sourceId&&(x.fragments.some(f=>fids.includes(f.id))||(x.span.segmentIds??[x.span.segmentId]).some(s=>spans.includes(s))));if(competing)throw Error('competing_recovery_options');
 if(fids.some(f=>claimed.has(o.sourceId+':'+f))||spans.some(s=>claimedSpans.has(o.sourceId+':'+s)))throw Error('duplicate_recovery_review');fids.forEach(f=>claimed.add(o.sourceId+':'+f));spans.forEach(s=>claimedSpans.add(o.sourceId+':'+s));
 const reg=b.registrations.find(r=>r.sourceId===o.sourceId)!,zone=reg.zones.find(z=>z.id===o.zoneId)!,capture=i.captures.find(c=>c.sourceId===o.sourceId)!.capture;if(capture.vectors.state!=='extracted')throw Error('unavailable_original');
 capture.vectors.labels=capture.vectors.labels.filter(l=>!fids.includes(l.id));capture.vectors.labels.push(o.label);zone.labels=zone.labels.filter(l=>!fids.includes(l.id));zone.labels.push({id:o.label.id,raw:o.joined});
 }
 if(recovery.options.some(o=>!reviews.some(r=>r.optionId===o.id)))throw Error('unreviewed_recovery_options');
 if(!findings.length)replay=associatePhysicalDimensions(b,i);
 }catch(e){findings.push(e instanceof Error?e.message:'invalid_recovery_review');}}
 if(!reviews.length&&recovery.options.length)findings.push('unreviewed_recovery_options');
 const effective=replay??original;const state=findings.length||effective.state!=='reconstructed'?'held':'candidate';
 return {state,original,replay,options:recovery.options,findings,reviewHistory:structuredClone(reviews),totals:state==='candidate'?effective.geometry?.totals??null:null,quantityApproved:false as const,writeAuthorized:false as const};
}
