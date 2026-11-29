import {ensure,id,hash,integer,list,record,unique,text} from '../contracts/validation';
import {parseDocuments,documentIdentity,type CostDocument} from './model';
import {digest} from '../policy/approval';
/** Proposed replacement of one current economic document only. Original bytes,
 * revision, prior allocations and prior close history must remain recoverable.
 * This function deliberately does not change the active register. */
export function prepareCostRevision(currentRaw:unknown,replacementRaw:unknown,companyId:string,nowMs:number,documentId:string,reason:string){
 const current=parseDocuments(currentRaw,companyId,nowMs),old=current.find(d=>d.id===id(documentId,'document'));ensure(old,'current document unavailable');const next=parseDocuments([replacementRaw],companyId,nowMs)[0];
 ensure(next.id===old.id&&documentIdentity(next)===documentIdentity(old)&&next.kind===old.kind&&next.currency===old.currency&&next.minorDigits===old.minorDigits,'economic identity changed; separate correction review required');
 ensure(next.revision!==old.revision&&next.state==='staged'&&next.lines.every(l=>l.allocations.length===0),'replacement must be a new staged revision');
 ensure(!current.some(d=>d.id!==old.id&&(documentIdentity(d)===documentIdentity(next)||d.source.contentHash===next.source.contentHash)),'replacement collides with another document');
 // Linked credits may depend on old line IDs or amounts. Do not silently rebind.
 const linkedCredits=current.filter(d=>d.lines.some(l=>l.creditOf?.documentId===old.id)).map(d=>d.id);
 const affectedQuoteIds=[...new Set(old.lines.flatMap(l=>l.allocations.map(a=>a.quoteId)))].sort();
 const payload={companyId,documentId:old.id,previousDigest:digest(old),previousRevision:old.revision,nextDigest:digest(next),nextRevision:next.revision,affectedQuoteIds,linkedCredits,reason:text(reason,'revision reason',1000)};
 return {...payload,previewDigest:digest(payload),requiresHumanReview:true as const,requiresCreditReconciliation:linkedCredits.length>0,applied:false as const,postingAuthorized:false as const};
}
/** Validate the adapter's immutable revision index against its current projection.
 * The adapter must verify original source bytes, ACL and actual canonical record
 * linkage; this detects broken ancestry/branching, not forged trusted evidence. */
export function verifyCostRevisionHistory(current:CostDocument,raw:unknown){
 const rows=list(raw,'revision history',(v,f)=>{const r=record(v,f,['documentId','revision','previousRevision','documentDigest','recordedAtMs']);ensure(r.documentId===current.id,'history document');return {documentId:current.id,revision:hash(r.revision,f),previousRevision:r.previousRevision===null?null:hash(r.previousRevision,f),documentDigest:hash(r.documentDigest,f),recordedAtMs:integer(r.recordedAtMs,f,1)};},1000);
 ensure(rows.length>0,'history unavailable');unique(rows,r=>r.revision,'duplicate revision');const byRevision=new Map(rows.map(r=>[r.revision,r]));let cursor=byRevision.get(current.revision);ensure(cursor&&cursor.documentDigest===digest(current),'current history mismatch');const seen=new Set<string>();while(cursor){ensure(!seen.has(cursor.revision),'revision cycle');seen.add(cursor.revision);if(cursor.previousRevision===null)break;const parent=byRevision.get(cursor.previousRevision);ensure(parent&&parent.recordedAtMs<=cursor.recordedAtMs,'missing or out of order parent');cursor=parent;}ensure(seen.size===rows.length,'branched or unrelated revision history');return {documentId:current.id,currentRevision:current.revision,historyDigest:digest(rows.sort((a,b)=>a.revision.localeCompare(b.revision))),verified:true as const};
}
