import {ensure,hash,id,integer,list,record,choice,unique,text} from '../contracts/validation';
import {digest} from '../policy/approval';
import {categories,emptyCosts,add,sum,totalCosts,buildBaseline,parseDocuments,parseVariations,documentIdentity,lineKey,costBasis,money,type QuoteScope,type Category,type CostDocument,type Costs} from './model';

export type Finding={code:string;documentId?:string;lineId?:string;category?:Category};
const addCosts=(a:Costs,b:Costs)=>Object.fromEntries(categories.map(c=>[c,add(a[c],b[c])])) as Costs;
/** Trusted snapshot includes company-wide candidate documents necessary to check
 * identity, split allocations and credit caps. Never return other job details. */
export function reconcileFinancial(raw:unknown,scope:QuoteScope,nowMs:number){
 const r=record(raw,'financial snapshot',['baseline','variations','documents','candidateDocumentIds','coverage','jobCompleted','sourceRevision','policyRevision','cashCollected','cashVerified']);
 const b=buildBaseline(r.baseline,scope,nowMs),variations=parseVariations(r.variations,b,nowMs),docs=parseDocuments(r.documents,scope.companyId,nowMs);
 const candidateIds=list(r.candidateDocumentIds,'candidate documents',id,1000);unique(candidateIds,x=>x,'candidate ids');ensure(candidateIds.every(x=>docs.some(d=>d.id===x)),'missing candidate document');
 const coverage=list(r.coverage,'coverage',(v,f)=>{const c=record(v,f,['category','state','evidenceHash']);return {category:choice(c.category,f,[...categories,'variations','source_register'] as const),state:choice(c.state,f,['complete','not_applicable','incomplete'] as const),evidenceHash:hash(c.evidenceHash,f)};},8);unique(coverage,c=>c.category,'duplicate coverage');
 ensure(typeof r.jobCompleted==='boolean'&&typeof r.cashVerified==='boolean','completion/cash flag');const cashCollected=r.cashCollected===null?null:money(r.cashCollected,'cash collected');ensure((cashCollected!==null)===r.cashVerified,'cash verification');
 const sourceRevision=hash(r.sourceRevision,'source revision'),policyRevision=hash(r.policyRevision,'financial policy revision');
 const findings:Finding[]=[];const finding=(code:string,d?:CostDocument,lineId?:string)=>{findings.push({code,...(d?{documentId:d.id}:{}),...(lineId?{lineId}:{})});};
 const relevant=(d:CostDocument)=>candidateIds.includes(d.id)||d.lines.some(l=>l.allocations.some(a=>a.quoteId===scope.quoteId));
 // Relevance propagates through credit links, not through other unrelated jobs.
 const relevantSet=new Set(docs.filter(relevant).map(d=>d.id));
 let changed=true;while(changed){changed=false;for(const d of docs)for(const l of d.lines)if(l.creditOf&&(relevantSet.has(d.id)||relevantSet.has(l.creditOf.documentId))){for(const x of [d.id,l.creditOf.documentId])if(!relevantSet.has(x)){relevantSet.add(x);changed=true;}}}
 const invalid=new Set<string>(),identity=new Map<string,CostDocument>(),content=new Map<string,CostDocument>();
 for(const d of docs){for(const [map,key] of [[identity,documentIdentity(d)],[content,d.source.contentHash]] as const){const prior=map.get(key);if(prior){invalid.add(prior.id);invalid.add(d.id);}else map.set(key,d);}}
 for(const d of docs)if(invalid.has(d.id)&&relevantSet.has(d.id))finding('possible_duplicate_document',d);
 const amounts={actual:emptyCosts(),accrued:emptyCosts(),committed:emptyCosts()};
 const creditTotals=new Map<string,number>();const creditJobs=new Map<string,number>();
 const credits=docs.filter(d=>d.kind==='supplier_credit');
 // Validate all active credit relationships before counting any implicated credit.
 for(const d of credits)for(const l of d.lines){const ref=l.creditOf!,parent=docs.find(x=>x.id===ref.documentId),pl=parent?.lines.find(x=>x.id===ref.lineId);const basis=costBasis(l);
  if(!parent||!pl||parent.kind==='supplier_credit'||parent.vendorId!==d.vendorId||parent.currency!==d.currency||parent.minorDigits!==d.minorDigits||parent.state!=='verified'||parent.stage!=='actual'||d.issuedAtMs<parent.issuedAtMs||invalid.has(parent.id)||pl.category!==l.category||basis===null||costBasis(pl)===null||sum(pl.allocations.map(a=>a.amount))!==costBasis(pl)){invalid.add(d.id);continue;}
  const k=lineKey(parent,pl);creditTotals.set(k,add(creditTotals.get(k)??0,basis));
  for(const a of l.allocations){const ak=digest([k,a.quoteId]);creditJobs.set(ak,add(creditJobs.get(ak)??0,a.amount));}
 }
 for(const d of credits)for(const l of d.lines){const ref=l.creditOf!,parent=docs.find(x=>x.id===ref.documentId),pl=parent?.lines.find(x=>x.id===ref.lineId);if(!parent||!pl)continue;const k=lineKey(parent,pl);if((creditTotals.get(k)??0)>(costBasis(pl)??-1)||l.allocations.some(a=>(creditJobs.get(digest([k,a.quoteId]))??0)>(pl.allocations.find(p=>p.quoteId===a.quoteId)?.amount??0)))invalid.add(d.id);}
 for(const d of docs.filter(d=>relevantSet.has(d.id))){
  if(invalid.has(d.id)){if(d.kind==='supplier_credit')finding('credit_relationship_or_duplicate',d);continue;}
  if(d.currency!==b.currency||d.minorDigits!==b.minorDigits){finding('currency_conversion_required',d);continue;}
  if(d.state!=='verified')finding('document_review_required',d);
  for(const l of d.lines){const basis=costBasis(l),allocated=sum(l.allocations.map(a=>a.amount)),mine=l.allocations.find(a=>a.quoteId===scope.quoteId)?.amount??0;
   if(basis===null)finding('tax_treatment_required',d,l.id);else if(allocated!==basis)finding('allocation_incomplete',d,l.id);
   if(d.state!=='verified'||basis===null||allocated!==basis)continue;
   if(mine!==0)amounts[d.stage][l.category]=add(amounts[d.stage][l.category],d.kind==='supplier_credit'?-mine:mine);
  }
 }
 const approved=variations.filter(v=>v.state==='approved');if(variations.some(v=>v.state==='pending'))finding('pending_variation');
 const revenue=add(b.netRevenue,sum(approved.map(v=>v.netRevenue))),estimated=approved.reduce((a,v)=>addCosts(a,v.estimated),b.estimated);
 ensure(categories.every(c=>estimated[c]>=0),'negative revised estimate');
 for(const c of [...categories,'variations','source_register'] as const){const row=coverage.find(x=>x.category===c);if(!row||row.state==='incomplete'||(c==='source_register'&&row.state!=='complete'))findings.push({code:'coverage_incomplete',...(categories.includes(c as Category)?{category:c as Category}:{})});if(row?.state==='not_applicable'&&categories.includes(c as Category)){const cat=c as Category;if(estimated[cat]!==0||amounts.actual[cat]!==0||amounts.accrued[cat]!==0||amounts.committed[cat]!==0)findings.push({code:'coverage_contradiction',category:cat});}}
 if(!r.jobCompleted)finding('job_not_completed');
 if(categories.some(c=>amounts.committed[c]!==0||amounts.accrued[c]!==0)||docs.some(d=>relevantSet.has(d.id)&&d.stage!=='actual'))finding('open_commitments_or_accruals');
 const actual=totalCosts(amounts.actual),estimate=totalCosts(estimated),originalEstimate=totalCosts(b.estimated),originalEstimatedGross=add(b.netRevenue,-originalEstimate),actualGross=add(revenue,-actual),estimatedGross=add(revenue,-estimate),variance=Object.fromEntries(categories.map(c=>[c,add(amounts.actual[c],-estimated[c])])) as Costs;
 const previewDigest=digest({baseline:digest(b),variations:variations.map(v=>digest(v)),documents:docs.filter(d=>relevantSet.has(d.id)||invalid.has(d.id)).map(d=>digest(d)),candidateIds:[...candidateIds].sort(),coverage:[...coverage].sort((a,b)=>a.category.localeCompare(b.category)),jobCompleted:r.jobCompleted,sourceRevision,policyRevision,cashCollected,findings});
 return {baseline:b,currency:b.currency,minorDigits:b.minorDigits,revenue,originalRevenue:b.netRevenue,originalEstimate,originalEstimatedGross,revenueChange:add(revenue,-b.netRevenue),estimatedCostChange:add(estimate,-originalEstimate),originalProfitVariance:add(actualGross,-originalEstimatedGross),estimated,estimate,actualCosts:amounts.actual,actual,committed:amounts.committed,accrued:amounts.accrued,estimatedGross,actualGross,margin:revenue>0?actualGross/revenue:null,estimatedMargin:revenue>0?estimatedGross/revenue:null,variance,profitVariance:add(actualGross,-estimatedGross),cashCollected,findings,readyForClose:findings.length===0,previewDigest,sourceRevision,policyRevision,manualAvailable:true as const,postingAuthorized:false as const};
}
export type FinancialProjection=ReturnType<typeof reconcileFinancial>;
/** Single prepared correction. Human sees exact current line, split and financial
 * effect. No raw OCR output, client approval or model instruction is authority. */
export function prepareAllocation(raw:unknown,companyId:string,nowMs:number,documentId:string,lineId:string,allocationRaw:unknown){
 const docs=parseDocuments(raw,companyId,nowMs),d=docs.find(x=>x.id===id(documentId,'document'));ensure(d,'document missing');const l=d.lines.find(x=>x.id===id(lineId,'line'));ensure(l,'line missing');
 const basis=costBasis(l);ensure(basis!==null,'tax treatment required');
 const proposed=list(allocationRaw,'proposed allocation',(v,f)=>{const a=record(v,f,['quoteId','amount']);return {quoteId:id(a.quoteId,f),category:l.category,amount:integer(a.amount,f,1,basis)};},100).sort((a,b)=>a.quoteId.localeCompare(b.quoteId));unique(proposed,a=>a.quoteId,'duplicate allocation');ensure(sum(proposed.map(a=>a.amount))===basis,'allocation must balance');
 ensure(!docs.some(x=>x.id!==d.id&&(documentIdentity(x)===documentIdentity(d)||x.source.contentHash===d.source.contentHash)),'duplicate document review first');
 const payload={companyId,documentId:d.id,lineId:l.id,documentDigest:digest(d),basis,proposed,previous:l.allocations,currency:d.currency,minorDigits:d.minorDigits};return {...payload,previewDigest:digest(payload),requiresHumanReview:true as const,postingAuthorized:false as const};
}
