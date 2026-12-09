import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {parsePdfPaths,type PdfEvidence} from '../../app/lib/intelligence/structured-geometry/pdf-evidence';
import {nativePrecisionRefreshRequest,recordNativePrecisionRefresh} from '../../app/lib/intelligence/owner-pilot/agent-native-refresh';

function fixture():PdfEvidence{
 const raw=JSON.parse(readFileSync(join(process.env.QC_PLAN_REVIEW_FIXTURES!,'hip-paths.json'),'utf8'));
 const document=parsePdfPaths(raw,raw.sourceHash,1);
 return {document,precisionRecovery:{version:1,algorithm:'native-source-continuity-v1',sourceHash:document.sourceHash,page:document.page,inputFingerprint:'a'.repeat(64),status:'held',code:'missing-source-precision',reason:'Original stroke-width evidence is missing.',beforeGapCount:1,afterGapCount:1,maxMovementPoints:0,maxMovementMetres:0,maxBoundFraction:0,movements:[],commercialAuthorized:false}};
}

test('only the matching current-page missing-precision hold can request a native metadata refresh',()=>{
 const e=fixture(),hash=e.document.sourceHash;
 assert.deepEqual(nativePrecisionRefreshRequest(e,hash),{sourceHash:hash,page:1,algorithm:'native-source-continuity-v1'});
 assert.equal(nativePrecisionRefreshRequest(e,'f'.repeat(64)),null);
 assert.equal(nativePrecisionRefreshRequest({...e,precisionRecovery:undefined},hash),null);
 assert.equal(nativePrecisionRefreshRequest({...e,precisionRecovery:{...e.precisionRecovery!,code:undefined}},hash),null);
 assert.equal(nativePrecisionRefreshRequest({...e,precisionRecovery:{...e.precisionRecovery!,page:2}},hash),null);
 assert.equal(nativePrecisionRefreshRequest({...e,precisionRecovery:{...e.precisionRecovery!,status:'owner-preserved'}},hash),null);
 assert.equal(nativePrecisionRefreshRequest({...e,proposalCorrection:{} as PdfEvidence['proposalCorrection']},hash),null);
});

test('saving an attempted or terminal native refresh prevents another worker request on resume',()=>{
 const e=fixture(),hash=e.document.sourceHash,request=nativePrecisionRefreshRequest(e,hash)!;
 const attempted=recordNativePrecisionRefresh(e,request,'attempted');
 assert.equal(e.precisionRefresh,undefined);
 assert.equal(nativePrecisionRefreshRequest(JSON.parse(JSON.stringify(attempted)),hash),null);
 assert.equal(recordNativePrecisionRefresh(attempted,request,'attempted'),attempted);
 for(const status of ['refreshed','unavailable','geometry-changed'] as const){
  const final=recordNativePrecisionRefresh(attempted,request,status,'native worker');
  assert.equal(final.document,e.document);
  assert.equal(final.precisionRecovery,e.precisionRecovery);
  assert.equal(nativePrecisionRefreshRequest(JSON.parse(JSON.stringify(final)),hash),null);
  assert.equal(recordNativePrecisionRefresh(final,request,status),final);
  assert.throws(()=>recordNativePrecisionRefresh(final,request,'attempted'),/already completed/);
  assert.throws(()=>recordNativePrecisionRefresh(final,request,status==='refreshed'?'unavailable':'refreshed'),/already retained/);
 }
});

test('a refresh receipt cannot be borrowed by a different source page or record an outcome before an attempt',()=>{
 const e=fixture(),request=nativePrecisionRefreshRequest(e,e.document.sourceHash)!;
 assert.throws(()=>recordNativePrecisionRefresh(e,request,'refreshed'),/before its outcome/);
 assert.throws(()=>recordNativePrecisionRefresh(e,{...request,page:2},'attempted'),/active source page/);
 assert.throws(()=>recordNativePrecisionRefresh(e,{...request,sourceHash:'e'.repeat(64)},'attempted'),/active source page/);
 assert.throws(()=>recordNativePrecisionRefresh({...e,precisionRecovery:{...e.precisionRecovery!,code:undefined}},request,'attempted'),/does not require/);
 const second:PdfEvidence={...e,document:{...e.document,page:2},precisionRecovery:{...e.precisionRecovery!,page:2},precisionRefresh:{...request,status:'unavailable'}};
 assert.equal(nativePrecisionRefreshRequest(second,e.document.sourceHash)?.page,2);
});
