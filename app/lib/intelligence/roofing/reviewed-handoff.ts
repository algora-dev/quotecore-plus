/** Frozen, read-only candidate transfer to the EXISTING native measurement
 * import review. Each original/group quantity stays visible; the trusted native
 * planner retains its allowance and sheet-purchase audit at confirmation.
 * No commercial write/price authority and no new estimator. */
import {ensure} from '../contracts/validation';
import {digest} from '../policy/approval';
import {isUuid} from '../../smart-assistant/v2/contracts';
import type {CostPreview} from './native-cost-review';
export function reviewedHandoffImportId(company:string,quoteId:string){
 const key=digest({namespace:'qc.reviewed-roof-import.v1',company,quoteId});
 return `${key.slice(0,8)}-${key.slice(8,12)}-8${key.slice(13,16)}-a${key.slice(17,20)}-${key.slice(20,32)}`;
}
export function reviewedHandoff(p:CostPreview,quoteId:string){
 ensure(isUuid(quoteId)&&p.lines.length>0&&p.commercialAuthorized===false&&p.quantityApproved===false,'candidate transfer only');
 ensure(p.source!=='scan'||p.agentSourceReview?.version===2&&p.agentSourceReview.source==='scan'&&p.agentSourceReview.geometryFingerprint===p.sourceFingerprint&&p.agentSourceReview.actor===p.user,'image handoff requires the exact explicit owner-reviewed agent source');
 const id=reviewedHandoffImportId(p.company,quoteId);
 const sourceName=`Intelligence candidate ${p.fingerprint} ${p.jobId} ${p.jobRevision+1} ${p.source}`;
 const lines=p.lines.map((l,i)=>{
  const value=l.physical.value;ensure(typeof value==='number'&&Number.isFinite(value)&&value>0&&['m2','m','each'].includes(l.physical.unit)&&isUuid(l.componentId),'physical transfer quantity');
  const unit=l.physical.unit==='m2'?'m²':l.physical.unit==='each'?'each':'m',kind=l.physical.unit==='m2'?'area' as const:l.physical.unit==='each'?'quantity' as const:'lineal' as const;
  const entries=l.measurementEntries.map(g=>({value:g.physical,note:g.label.slice(0,120)}));ensure(entries.length>0&&entries.length<=200,'Retained source entries required for handoff.');
  return {source_index:i+1,source_excerpt:`Candidate ${p.sourceHash}; measurement ${p.sourceFingerprint}; ${l.requirement}; component ${l.componentRevision}; review ${p.fingerprint}`,status:'candidate' as const,line_data:{label:l.name.slice(0,180),unit,unitGuessed:false,kind,entries,matchedComponentId:l.componentId,matchedName:l.name.slice(0,180),matchConfidence:'high' as const,matchOrigin:'user' as const,basisOverride:'actual' as const,combineEntries:false,split:null,warnings:['Conditional source measurements. Review each length/face, grouping, allowance, current cost and missing scope before adding.',...(l.materialPurchase?['Covering material uses the validated sheet purchase plan; labour uses measured roof surface. No additional pitch or waste is added.']:[])]}};
 });
 return {id,sourceName,lines,unresolved:p.unresolved.length,complete:false as const};
}

/** A saved native import is only a pointer to the exact private review, not a price authority. */
export function parseReviewedHandoffName(name:unknown){
 ensure(typeof name==='string','native handoff receipt');
 const m=/^Intelligence candidate ([a-f0-9]{64}) ([a-f0-9-]{36}) ([1-9][0-9]{0,9}) (pdf|model|scan)$/.exec(name);
 ensure(m&&isUuid(m[2])&&Number.isSafeInteger(Number(m[3]))&&Number(m[3])>1&&Number(m[3])<=2147483647,'old or invalid Intelligence import; remove the uncommitted import and prepare it again');
 // Parsing is dispatch only. The trusted confirmation route reloads the saved
 // actor/source/revision and recomputes the native review before any write.
 return {fingerprint:m[1],jobId:m[2],revision:Number(m[3]),source:m[4] as 'pdf'|'model'|'scan'};
}
