import {ensure,id,integer,unique} from '../contracts/validation';
import {digest} from '../policy/approval';
import {categories,add,emptyCosts,type Category} from './model';
import type {FinancialProjection} from './reconcile';
/** Trusted company analytics adapter must supply only authorized, reconciled
 * historical projections with current close receipts and comparable cohort.
 * Exclude demos and provisional jobs. No activation or pricing writes. */
export type ClosedObservation={projection:FinancialProjection;closedDigest:string;completedAtMs:number};
export function prepareCostLearning(companyId:string,observations:ClosedObservation[],fromMs:number,toMs:number,nowMs:number){
 id(companyId,'company');integer(fromMs,'from',1);integer(toMs,'to',fromMs+1,nowMs);ensure(observations.length<=1000,'cohort size');
 for(const o of observations){const p=o.projection;ensure(p.baseline.scope.companyId===companyId&&p.readyForClose&&o.closedDigest===p.previewDigest,'unreconciled or foreign observation');integer(o.completedAtMs,'completion',p.baseline.acceptedAtMs,nowMs);}
 unique(observations,o=>o.projection.baseline.scope.quoteId,'duplicate cohort job');
 const rows=observations.filter(o=>o.completedAtMs>=fromMs&&o.completedAtMs<toMs).sort((a,b)=>a.projection.baseline.scope.quoteId.localeCompare(b.projection.baseline.scope.quoteId));
 const currency=rows[0]?.projection.currency??null,minorDigits=rows[0]?.projection.minorDigits??null;ensure(rows.every(o=>o.projection.currency===currency&&o.projection.minorDigits===minorDigits),'mixed currency cohort');
 const estimate=emptyCosts(),actual=emptyCosts();for(const {projection:p} of rows)for(const c of categories){estimate[c]=add(estimate[c],p.estimated[c]);actual[c]=add(actual[c],p.actualCosts[c]);}
 const sourceDigest=digest(rows.map(o=>[o.closedDigest,o.completedAtMs]));const recommendations=categories.flatMap(c=>{const over=add(actual[c],-estimate[c]);if(over<=0)return [];const jobs=rows.filter(o=>o.projection.variance[c]>0).length;return [{category:c,variance:over,jobs,question:question(c),sourceDigest,requiresReview:true as const}];});
 return {companyId,fromMs,toMs,asOfMs:nowMs,sampleSize:rows.length,currency,minorDigits,estimate,actual,sourceDigest,smallSample:rows.length<5,recommendations,advisoryOnly:true as const,automaticRateChange:false as const};
}
function question(c:Category){return ({materials:'Review material quantities, waste and supplier rates against source invoices.',labour:'Review labour hours, rates and productivity assumptions against time records.',subcontract:'Review subcontract scope and quotations against verified bills.',equipment:'Review access and equipment allowances against hire evidence.',freight:'Review freight allowances against verified delivery costs.',other_direct:'Review direct cost categorisation and allowances against source evidence.'})[c];}
