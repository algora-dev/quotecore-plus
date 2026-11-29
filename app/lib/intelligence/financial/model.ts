import {parseScope,sameScope,MAX_SOURCE_BYTES,type JobScope} from '../contracts/evidence';
import {ensure,choice,id,hash,integer,list,record,text,unique} from '../contracts/validation';
import {digest} from '../policy/approval';
import {parseReleaseDocument,releaseDocumentHash} from '../quotation/lifecycle';

/** All monetary inputs are integer minor units. Currency exponent is explicitly
 * supplied by the canonical adapter and approved financial policy; no FX here. */
export const categories=['materials','labour','subcontract','equipment','freight','other_direct'] as const;
export type Category=typeof categories[number];
export type Costs=Record<Category,number>;
export const emptyCosts=():Costs=>({materials:0,labour:0,subcontract:0,equipment:0,freight:0,other_direct:0});
const LIMIT=1_000_000_000_000;
export const money=(v:unknown,f:string)=>integer(v,f,0,LIMIT);
export const signedMoney=(v:unknown,f:string)=>integer(v,f,-LIMIT,LIMIT);
export const add=(a:number,b:number)=>signedMoney(a+b,'aggregate amount');
export const sum=(a:readonly number[])=>a.reduce(add,0);
export const totalCosts=(v:Costs)=>sum(categories.map(c=>v[c]));
const costs=(v:unknown,f:string,signed=false):Costs=>{const r=record(v,f,categories);return Object.fromEntries(categories.map(c=>[c,(signed?signedMoney:money)(r[c],f+'.'+c)])) as Costs;};
export type QuoteScope=Extract<JobScope,{kind:'quote'}>;
export function quoteScope(v:unknown):QuoteScope{const s=parseScope(v);ensure(s.kind==='quote','canonical quote required');return s;}
const curr=(v:unknown,f:string)=>{const c=text(v,f,3);ensure(/^[A-Z]{3}$/.test(c),f);return c;};
export type Evidence={sourceId:string;revision:string;contentHash:string;locator:string;bytes:number};
function evidence(v:unknown,f:string):Evidence{const r=record(v,f,['sourceId','revision','contentHash','locator','bytes']);return {sourceId:id(r.sourceId,f),revision:hash(r.revision,f),contentHash:hash(r.contentHash,f),locator:text(r.locator,f,500),bytes:integer(r.bytes,f,1,MAX_SOURCE_BYTES)};}
export type Baseline={scope:QuoteScope;version:number;documentHash:string;acceptanceId:string;acceptedAtMs:number;estimateApprovalDigest:string;scopeHash:string;currency:string;minorDigits:number;netRevenue:number;tax:number;estimated:Costs;evidence:Evidence};
/** Adapter must load historical immutable accepted document, event and approved
 * estimate, not reconstruct from current quote. Exact money reconciliation is
 * required; unsupported precision and mismatched totals fail closed. */
export function buildBaseline(raw:unknown,scope:QuoteScope,nowMs:number):Baseline{
 const r=record(raw,'accepted baseline',['document','event','immutableVerified','estimateVerified','estimateApprovalDigest','scopeHash','currency','minorDigits','netRevenue','tax','estimated','evidence']);
 const d=parseReleaseDocument(r.document,scope), h=releaseDocumentHash(d), e=record(r.event,'acceptance',['id','scope','version','documentHash','kind','atMs','referenceId']);
 ensure(r.immutableVerified===true&&r.estimateVerified===true,'historical acceptance and estimate not verified');
 ensure(sameScope(quoteScope(e.scope),scope)&&e.version===d.version&&e.documentHash===h&&e.kind==='accepted','acceptance binding');id(e.referenceId,'acceptance reference');
 const currency=curr(r.currency,'currency'), minorDigits=integer(r.minorDigits,'minor digits',0,3),netRevenue=money(r.netRevenue,'net revenue'),tax=money(r.tax,'tax');
 const scaled=d.total*10**minorDigits;ensure(currency===d.currency&&Number.isSafeInteger(Math.round(scaled))&&Math.abs(scaled-Math.round(scaled))<0.00001&&Math.round(scaled)===add(netRevenue,tax),'accepted totals mismatch');
 ensure(r.estimateApprovalDigest===d.estimateApprovalDigest,'estimate approval mismatch');
 return {scope,version:d.version,documentHash:h,acceptanceId:id(e.id,'acceptance id'),acceptedAtMs:integer(e.atMs,'accepted at',1,nowMs),estimateApprovalDigest:d.estimateApprovalDigest,scopeHash:hash(r.scopeHash,'scope hash'),currency,minorDigits,netRevenue,tax,estimated:costs(r.estimated,'estimated direct costs'),evidence:evidence(r.evidence,'baseline evidence')};
}
export type Variation={id:string;revision:string;scope:QuoteScope;baselineHash:string;currency:string;kind:'variation'|'customer_credit'|'discount';state:'pending'|'approved'|'rejected';netRevenue:number;estimated:Costs;approvedAtMs:number|null;evidence:Evidence};
export function parseVariations(raw:unknown,b:Baseline,nowMs:number):Variation[]{
 const rows=list(raw,'variations',(v,f):Variation=>{const r=record(v,f,['id','revision','scope','baselineHash','currency','kind','state','netRevenue','estimated','approvedAtMs','evidence']);const kind=choice(r.kind,f,['variation','customer_credit','discount'] as const),state=choice(r.state,f,['pending','approved','rejected'] as const),netRevenue=signedMoney(r.netRevenue,f),estimated=costs(r.estimated,f,true);
 ensure(sameScope(quoteScope(r.scope),b.scope)&&r.baselineHash===digest(b)&&r.currency===b.currency,'variation binding');ensure(kind==='variation'||(netRevenue<=0&&categories.every(c=>estimated[c]===0)),'credit or discount cannot change cost baseline');
 const approvedAtMs=r.approvedAtMs===null?null:integer(r.approvedAtMs,f,b.acceptedAtMs,nowMs);ensure((state==='approved')===(approvedAtMs!==null),'variation approval');
 return {id:id(r.id,f),revision:hash(r.revision,f),scope:b.scope,baselineHash:digest(b),currency:b.currency,kind,state,netRevenue,estimated,approvedAtMs,evidence:evidence(r.evidence,f)};},1000);unique(rows,v=>v.id,'duplicate variation');return rows.sort((a,b)=>a.id.localeCompare(b.id));
}
export type Allocation={quoteId:string;category:Category;amount:number};
export type CostLine={id:string;description:string;net:number;tax:number;recoverableTax:number|null;category:Category;allocations:Allocation[];evidence:Evidence;creditOf:{documentId:string;lineId:string}|null;minutes:number|null;hourlyRate:number|null};
export type CostDocument={companyId:string;id:string;revision:string;vendorId:string;number:string;issuedAtMs:number;currency:string;minorDigits:number;kind:'supplier_bill'|'subcontract_bill'|'supplier_credit'|'labour'|'expense';stage:'committed'|'accrued'|'actual';state:'staged'|'verified';net:number;tax:number;gross:number;source:Evidence;lines:CostLine[]};
export const costBasis=(l:CostLine)=>l.recoverableTax===null?null:add(l.net,l.tax-l.recoverableTax);
const normalized=(v:string)=>v.normalize('NFKC').trim().toLowerCase().replace(/[\s\-_/]+/g,'');
export const documentIdentity=(d:CostDocument)=>digest([d.companyId,d.vendorId,d.kind==='supplier_credit'?'credit':'cost',normalized(d.number)]);
export const lineKey=(d:CostDocument,l:CostLine)=>digest([d.id,l.id]);
export function parseDocuments(raw:unknown,companyId:string,nowMs:number):CostDocument[]{
 const docs=list(raw,'cost documents',(v,f):CostDocument=>{const r=record(v,f,['companyId','id','revision','vendorId','number','issuedAtMs','currency','minorDigits','kind','stage','state','net','tax','gross','source','lines']);ensure(r.companyId===companyId,'cost company');
 const kind=choice(r.kind,f,['supplier_bill','subcontract_bill','supplier_credit','labour','expense'] as const),stage=choice(r.stage,f,['committed','accrued','actual'] as const),state=choice(r.state,f,['staged','verified'] as const),source=evidence(r.source,f);
 ensure(kind!=='supplier_credit'||stage==='actual','supplier credit must reference actual cost');
 const lines=list(r.lines,f,(v,g):CostLine=>{const l=record(v,g,['id','description','net','tax','recoverableTax','category','allocations','evidence','creditOf','minutes','hourlyRate']);const net=money(l.net,g),tax=money(l.tax,g),recoverableTax=l.recoverableTax===null?null:integer(l.recoverableTax,g,0,tax),category=choice(l.category,g,categories);
 const allocations=list(l.allocations,g,(v,h):Allocation=>{const a=record(v,h,['quoteId','category','amount']);const c=choice(a.category,h,categories);ensure(c===category,'allocation category mismatch');return {quoteId:id(a.quoteId,h),category:c,amount:integer(a.amount,h,1,LIMIT)};},100);unique(allocations,a=>a.quoteId,'duplicate job allocation');
 const credit=l.creditOf===null?null:record(l.creditOf,g,['documentId','lineId']);ensure((kind==='supplier_credit')===(credit!==null),'credit reference required');
 const minutes=l.minutes===null?null:integer(l.minutes,g,1,1_000_000),hourlyRate=l.hourlyRate===null?null:money(l.hourlyRate,g);ensure((minutes===null)===(hourlyRate===null),'labour quantity/rate pair');
 if(kind==='labour'){ensure(category==='labour'&&tax===0&&minutes!==null&&hourlyRate!==null,'labour basis');ensure(Number((BigInt(minutes)*BigInt(hourlyRate)+BigInt(30))/BigInt(60))===net,'labour amount mismatch');}else ensure(minutes===null,'unexpected time entry');
 const ev=evidence(l.evidence,g);ensure(ev.sourceId===source.sourceId&&ev.revision===source.revision&&ev.contentHash===source.contentHash,'line evidence mismatch');
 const result={id:id(l.id,g),description:text(l.description,g,500),net,tax,recoverableTax,category,allocations:allocations.sort((a,b)=>a.quoteId.localeCompare(b.quoteId)),evidence:ev,creditOf:credit?{documentId:id(credit.documentId,g),lineId:id(credit.lineId,g)}:null,minutes,hourlyRate};
 const basis=costBasis(result);ensure(basis===null?allocations.length===0:sum(allocations.map(a=>a.amount))<=basis,'overallocated or unknown tax');return result;
 },500);ensure(lines.length>0,'empty document');unique(lines,l=>l.id,'duplicate line');const net=money(r.net,f),tax=money(r.tax,f),gross=money(r.gross,f);ensure(sum(lines.map(l=>l.net))===net&&sum(lines.map(l=>l.tax))===tax&&add(net,tax)===gross,'document totals mismatch');
 const number=text(r.number,f,128);ensure(normalized(number).length>0,'document identity');
 return {companyId,id:id(r.id,f),revision:hash(r.revision,f),vendorId:id(r.vendorId,f),number,issuedAtMs:integer(r.issuedAtMs,f,1,nowMs),currency:curr(r.currency,f),minorDigits:integer(r.minorDigits,f,0,3),kind,stage,state,net,tax,gross,source,lines:lines.sort((a,b)=>a.id.localeCompare(b.id))};
 },1000);unique(docs,d=>d.id,'duplicate current document id');return docs.sort((a,b)=>a.id.localeCompare(b.id));
}
