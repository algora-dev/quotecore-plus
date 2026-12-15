import {test} from 'node:test';
import assert from 'node:assert/strict';
import {errorCategory,supportTrace} from '../../app/lib/intelligence/owner-pilot/diagnostics';
import {ScanAssistResponseError} from '../../app/lib/intelligence/owner-pilot/scanassist-provider-core';
import {readWorkerResponse,workerTransportError} from '../../app/lib/intelligence/structured-geometry/worker-response';

test('PDF worker failures distinguish an inaccessible gateway from auth, parser, transport and output problems',async()=>{
 const cases:[Response,string][]=[
  [new Response('private proxy page',{status:502}),'worker_bad_gateway'],
  [new Response('private token',{status:403}),'worker_auth'],
  [new Response('private response',{status:429}),'worker_rate_limit'],
  [new Response('private response',{status:503}),'worker_unavailable'],
  [Response.json({error:'private parser error'},{status:422}),'worker_parser_held'],
  [new Response('private page',{status:404}),'worker_rejected'],
  [new Response('private HTML'),'worker_invalid_result'],
  [new Response('private JSON',{headers:{'Content-Type':'application/json'}}),'worker_invalid_result'],
  [new Response(' '.repeat(2*1024*1024+1),{headers:{'Content-Type':'application/json'}}),'worker_result_too_large'],
 ];
 for(const [response,category] of cases){
  await assert.rejects(readWorkerResponse(response),(e:unknown)=>{
   assert(e instanceof Error);assert.doesNotMatch(e.message,/private/);assert.equal(errorCategory(e),category);
   return true;
  });
 }
 assert.equal(errorCategory(workerTransportError(new TypeError('private URL'))),'worker_network');
 assert.equal(errorCategory(workerTransportError(new DOMException('private URL','TimeoutError'))),'worker_timeout');
 assert.deepEqual(await readWorkerResponse(Response.json({ready:true})),{ready:true});
});

test('image recovery diagnostics allow only known categories and keep receipt details private',()=>{
 const company='11111111-1111-4111-8111-111111111111',host='isolated.example.test';
 const env={QC_INTELLIGENCE_DIAGNOSTICS:'true',QC_INTELLIGENCE_DIAGNOSTICS_COMPANY:company,
  QC_INTELLIGENCE_OWNER_PILOT:'true',QC_INTELLIGENCE_ENVIRONMENT:'isolated',
  QC_INTELLIGENCE_OWNER_COMPANY:company,QC_INTELLIGENCE_OWNER_HOST:host};
 const events:string[]=[];
 const trace=supportTrace(company,host,'agent-retry-native',env,event=>events.push(event));
 for(const category of ['scan_invalid_geometry','scan_provider_failure','scan_incomplete','scan_refusal','triage_incomplete','private message']){
  const error=new ScanAssistResponseError('Retained private evidence is unchanged',category,'private receipt',null,'private output');
  trace.log('execute','error',error);
  const event=JSON.parse(events[events.length-1]);
  assert.equal(event.operation,'agent-retry-native');
  assert.equal(event.category,category==='private message'?'operation_failed':category);
 }
 assert.doesNotMatch(events.join(''),/private|receipt|unchanged/);
 assert.equal(errorCategory(Error('Geometry is unchanged')),'source_processing');
 assert.equal(errorCategory(Error('Job changed. Refresh to continue.')),'conflict');
});
