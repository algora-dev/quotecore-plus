import {ensure,id,list,record,text,unique} from '../contracts/validation';
import {parseDocuments,documentIdentity,costBasis,type CostDocument} from './model';
import {digest} from '../policy/approval';
/** Provider-neutral staging only. Extraction may not supply allocations, verified
 * state or authority. Job matching uses exact authorized canonical references;
 * fuzzy names, addresses and model guesses never become allocations. */
export function prepareCostIntake(raw:unknown,companyId:string,nowMs:number,existingRaw:unknown,authorizedJobsRaw:unknown,jobReferencesRaw:unknown){
 const docs=parseDocuments([raw],companyId,nowMs),d=docs[0];ensure(d.state==='staged'&&d.lines.every(l=>l.allocations.length===0),'extraction cannot verify or allocate costs');
 const existing=parseDocuments(existingRaw,companyId,nowMs);
 const jobs=list(authorizedJobsRaw,'authorized jobs',(v,f)=>{const r=record(v,f,['quoteId','reference']);return {quoteId:id(r.quoteId,f),reference:text(r.reference,f,128)};},1000);unique(jobs,j=>j.quoteId,'job ids');
 const hints=list(jobReferencesRaw,'job reference hints',(v,f)=>{const r=record(v,f,['lineId','reference']);const lineId=id(r.lineId,f);ensure(d.lines.some(l=>l.id===lineId),'unknown line reference');return {lineId,reference:text(r.reference,f,128)};},500);
 const normalize=(s:string)=>s.normalize('NFKC').trim().toLowerCase();
 const duplicates=existing.filter(x=>x.id===d.id||documentIdentity(x)===documentIdentity(d)||x.source.contentHash===d.source.contentHash);
 const decisions=d.lines.map(l=>{const refs=hints.filter(h=>h.lineId===l.id);const matched=jobs.filter(j=>refs.some(h=>normalize(h.reference)===normalize(j.reference)));const allResolved=refs.length>0&&refs.every(h=>jobs.filter(j=>normalize(j.reference)===normalize(h.reference)).length===1);const basis=costBasis(l);
  const suggested=duplicates.length===0&&allResolved&&matched.length===1&&basis!==null&&basis>0?[{quoteId:matched[0].quoteId,amount:basis}]:[];
  return {lineId:l.id,costBasis:basis,matchedQuoteIds:matched.map(j=>j.quoteId),suggested,reason:duplicates.length?'possible_duplicate':basis===null?'tax_review':suggested.length?'confirm_exact_reference':matched.length>1?'split_or_conflicting_reference':'job_match_required',requiresHumanReview:true as const};});
 const sourceDigest=digest({document:d,existing:duplicates.map(x=>digest(x)),jobs,hints});
 return {document:d as CostDocument,duplicateDocumentIds:duplicates.map(x=>x.id),decisions,sourceDigest,postingAuthorized:false as const};
}
