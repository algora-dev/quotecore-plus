/** A single native metadata refresh for a saved page from an older worker.
 * This changes no geometry itself and never retries an unavailable worker.
 * A legacy geometry-changed comparison may be rechecked once after the optional
 * scale-location compatibility fix; its versioned attempt is saved first. */
import type {PdfEvidence} from '../structured-geometry/pdf-evidence';
import {PRECISION_RECOVERY_ALGORITHM as algorithm} from '../structured-geometry/roof-proposal-continuity';

type RefreshReceipt=NonNullable<PdfEvidence['precisionRefresh']>;
export type NativePrecisionRefreshRequest=Pick<RefreshReceipt,'sourceHash'|'page'|'algorithm'>;
type RefreshStatus=RefreshReceipt['status'];
const comparisonVersion=2 as const;
const legacyComparison=(receipt:RefreshReceipt)=>receipt.status==='geometry-changed'&&receipt.comparisonVersion===undefined;
const sameRequest=(a:NativePrecisionRefreshRequest,b:NativePrecisionRefreshRequest)=>a.sourceHash===b.sourceHash&&a.page===b.page&&a.algorithm===b.algorithm;

/** DB state predates the current comparison version. Validate its receipt at
 * the native refresh boundary without treating absent legacy metadata as new. */
export function parseNativePrecisionRefresh(raw:unknown):RefreshReceipt|undefined{
 if(raw===undefined)return undefined;
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Invalid native precision refresh receipt');
 const r=raw as Record<string,unknown>;
 if(Object.keys(r).some(k=>!['sourceHash','page','algorithm','comparisonVersion','status','workerEngine'].includes(k))||typeof r.sourceHash!=='string'||!/^[0-9a-f]{64}$/.test(r.sourceHash)||typeof r.page!=='number'||!Number.isSafeInteger(r.page)||r.page<1||r.algorithm!==algorithm||typeof r.status!=='string'||!['attempted','refreshed','unavailable','geometry-changed'].includes(r.status)||r.comparisonVersion!==undefined&&r.comparisonVersion!==comparisonVersion||r.workerEngine!==undefined&&(typeof r.workerEngine!=='string'||r.workerEngine.length>160))throw Error('Invalid native precision refresh receipt');
 return {sourceHash:r.sourceHash,page:r.page,algorithm,status:r.status as RefreshStatus,...(r.comparisonVersion===comparisonVersion?{comparisonVersion}:{}),...(typeof r.workerEngine==='string'?{workerEngine:r.workerEngine}:{})};
}

export function nativePrecisionRefreshRequest(evidence:PdfEvidence,activeSourceHash:string):NativePrecisionRefreshRequest|null{
 const document=evidence.document,recovery=evidence.precisionRecovery;
 if(document.sourceHash!==activeSourceHash||evidence.proposalCorrection||recovery?.status!=='held'||recovery.code!=='missing-source-precision'||recovery.algorithm!==algorithm||recovery.sourceHash!==document.sourceHash||recovery.page!==document.page)return null;
 const request:NativePrecisionRefreshRequest={sourceHash:document.sourceHash,page:document.page,algorithm};
 let prior:RefreshReceipt|undefined;try{prior=parseNativePrecisionRefresh(evidence.precisionRefresh);}catch{return null;}
 if(prior&&sameRequest(prior,request)&&!legacyComparison(prior))return null;
 return request;
}

/** The caller records attempted before the existing native extraction, compares
 * old/new geometry using samePdfGeometryForPrecisionRefresh, and records exactly
 * one result. Receipt persistence makes resume and reload non-repeating. */
export function recordNativePrecisionRefresh(evidence:PdfEvidence,request:NativePrecisionRefreshRequest,status:RefreshStatus,workerEngine?:string):PdfEvidence{
 if(request.algorithm!==algorithm||request.sourceHash!==evidence.document.sourceHash||request.page!==evidence.document.page)throw Error('Native refresh receipt does not match the active source page');
 const prior=parseNativePrecisionRefresh(evidence.precisionRefresh);
 if(status==='attempted'){
  if(prior&&sameRequest(prior,request)){if(prior.status==='attempted')return evidence;if(!legacyComparison(prior))throw Error('Native metadata refresh was already completed for this page');}
  if(!nativePrecisionRefreshRequest(evidence,request.sourceHash))throw Error('This page does not require a native precision metadata refresh');
 }else{
  if(!prior||!sameRequest(prior,request))throw Error('Record the native precision refresh attempt before its outcome');
  if(prior.status!=='attempted'){
   if(prior.status===status)return evidence;
   throw Error('Native metadata refresh outcome is already retained');
  }
 }
 return {...evidence,precisionRefresh:parseNativePrecisionRefresh({...request,comparisonVersion,status,...(workerEngine?{workerEngine:workerEngine.slice(0,160)}:{})})!};
}
