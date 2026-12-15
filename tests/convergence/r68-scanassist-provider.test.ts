import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import * as modules from 'node:module';
import {AgentDecisionError} from '../../app/lib/intelligence/owner-pilot/estimating-agent';
import {parseScanAssistResponse,recoverScanAssistCandidate,requestScanAssistWithClient,scanAssistRequest,ScanAssistResponseError,type ScanAssistContext} from '../../app/lib/intelligence/owner-pilot/scanassist-provider-core';
import type {Attempt} from '../../app/lib/intelligence/owner-pilot/core';

const ctx:ScanAssistContext={source:{name:'private-customer-name.pdf',bytes:100,hash:'a'.repeat(64)},plan:{page:4,bytes:8,hash:'b'.repeat(64),width:1000,height:800},scope:'Roof covering',rules:[{subject:'Approved business guidance',content:'Use the current compatible product.',version:1}]};
const geometry={faces:[{name:'Roof candidate',points:[{x:10,y:10},{x:110,y:10},{x:110,y:110},{x:10,y:110}],pitch:null}],edges:[],notes:['Pitch is not readable.'],dimension:null};
const png='data:image/png;base64,iVBORw0KGgo=';
const record={at:'2026-12-04T12:00:00.000Z',ruleVersions:['rule-1:1']};
const response=(overrides:Record<string,unknown>={})=>({id:'resp_image_1',model:'gpt-6.2-sol',status:'completed',usage:{input_tokens:400,output_tokens:200},output:[{type:'message',role:'assistant',status:'completed',content:[{type:'output_text',text:JSON.stringify(geometry)}]}],...overrides});

test('new image recovery uses the same Sol medium Responses contract and the existing geometry schema',()=>{
 const r=scanAssistRequest(ctx,png);assert.equal(r.model,'gpt-6.2-sol');assert.equal(r.reasoning.effort,'medium');assert.equal(r.store,false);assert.equal(r.text.format.strict,true);assert.equal(r.input[0].content[1].type,'input_image');
 assert.equal(JSON.stringify(r).includes('private-customer-name.pdf'),false);assert.equal('tools' in r,false);assert.deepEqual(r.text.format.schema.required,['faces','edges','notes','dimension','scaleEvidence','roofCoverage']);
 assert.throws(()=>scanAssistRequest(ctx,'https://untrusted.example/image.png'),/PNG/);
});

test('successful image interpretation retains exact source/page/frame, usage and native-validated pixel geometry',()=>{
 const out=parseScanAssistResponse(ctx,response(),record);assert.equal(out.scan.sourceHash,ctx.source.hash);assert.equal(out.scan.imageHash,ctx.plan.hash);assert.equal(out.scan.sourcePage,4);assert.equal(out.scan.imageWidth,1000);assert.equal(out.scan.geometry.faces[0].pitch,null);assert.equal('calibration' in out.scan,false);assert.deepEqual(out.receipt.usage,{input:400,output:200});assert.deepEqual(out.scan.ruleVersions,['rule-1:1']);
 assert.throws(()=>parseScanAssistResponse(ctx,response(),{...record,previousRequestIds:['resp_image_1']}),/Distinct/);
});

test('a straight edge with an intermediate point stays one edge in new and retained scan results',()=>{
 const start={x:10,y:10},middle={x:60,y:10},end={x:110,y:10};
 const rawOutput=JSON.stringify({...geometry,edges:[{kind:'ridge',points:[start,middle,end]}]});
 const output=[{type:'message',content:[{type:'output_text',text:rawOutput}]}];
 const live=parseScanAssistResponse(ctx,response({output}),record);
 const failed:Attempt={id:'saved-attempt',started:record.at,state:'failed',sourceHash:ctx.source.hash,imageHash:ctx.plan.hash,sourcePage:ctx.plan.page,receipt:live.receipt};
 const recovered=recoverScanAssistCandidate(ctx,failed);
 assert.deepEqual(live.scan.geometry.edges,[{kind:'ridge',points:[start,end]}]);
 assert.deepEqual(recovered?.scan.geometry,live.scan.geometry);
 assert.equal(recovered?.receipt,failed.receipt);
 assert.deepEqual(recovered?.scan.ruleVersions,[]);
 assert.equal(recoverScanAssistCandidate(ctx,{...failed,sourcePage:1}),null);
 assert.equal(recoverScanAssistCandidate(ctx,{...failed,imageHash:'c'.repeat(64)}),null);
 for(const point of [{x:60,y:11},{x:5,y:10}]){
  const invalid=JSON.stringify({...geometry,edges:[{kind:'ridge',points:[start,point,end]}]});
  const badOutput=[{type:'message',content:[{type:'output_text',text:invalid}]}];
  assert.throws(()=>parseScanAssistResponse(ctx,response({output:badOutput}),record),/native checks/);
  assert.equal(recoverScanAssistCandidate(ctx,{...failed,receipt:{...live.receipt,rawOutput:invalid}}),null);
 }
});

test('incomplete, refused, unexpected-model and tool outputs retain receipt usage and cannot execute actions',()=>{
 const cases=[
  response({status:'incomplete'}),
  response({output:[{type:'message',content:[{type:'refusal',refusal:'Unable'}]}]}),
  response({model:'gpt-6.2-astra'}),
  response({output:[{type:'function_call',name:'confirm_quote',arguments:'{}'}]})
 ];
 for(const raw of cases)assert.throws(()=>parseScanAssistResponse(ctx,raw,record),(e:unknown)=>e instanceof AgentDecisionError&&e.receiptId==='resp_image_1'&&e.usage?.input===400);
 assert.throws(()=>parseScanAssistResponse(ctx,response({status:'incomplete'}),record),(e:unknown)=>e instanceof ScanAssistResponseError&&e.rawOutput===JSON.stringify(geometry));
});

test('the original native validator rejects out-of-frame and overlapping geometry without a paid repair retry',async()=>{
 let calls=0;
 const invalid={...geometry,faces:[geometry.faces[0],{...geometry.faces[0],name:'Duplicate roof'}]};
 await assert.rejects(()=>requestScanAssistWithClient(ctx,png,record,{create:async()=>{calls++;return response({output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(invalid)}]}]});}}),/native checks/);
 assert.equal(calls,1);
 assert.throws(()=>parseScanAssistResponse(ctx,response({output:[{type:'message',content:[{type:'output_text',text:JSON.stringify({...geometry,faces:[{...geometry.faces[0],points:[{x:-1,y:0},{x:100,y:0},{x:100,y:100}]}]})}]}]}),record),/native checks/);
});

test('missing or mismatched retained image context fails before the injected client is called',async()=>{
 let calls=0;const client={create:async()=>{calls++;return response();}};
 await assert.rejects(()=>requestScanAssistWithClient({...ctx,source:{...ctx.source,kind:'image'}},png,record,client),/retained image/);
 await assert.rejects(()=>requestScanAssistWithClient({...ctx,plan:{...ctx.plan,width:10000,height:10000}},png,record,client),/frame/);
 assert.equal(calls,0);
});

test('server adapter verifies both retained byte hashes before one mocked request and never chooses a different model',async()=>{
 const registerHooks=(modules as unknown as {registerHooks:(hooks:Record<string,unknown>)=>{deregister:()=>void}}).registerHooks;
 const hooks=registerHooks({
  resolve(specifier:string,context:unknown,next:(s:string,c:unknown)=>unknown){return specifier==='server-only'?{url:'data:text/javascript,export%20%7B%7D',shortCircuit:true}:next(specifier,context);},
  load(url:string,context:unknown,next:(u:string,c:unknown)=>unknown){return url.startsWith('data:text/javascript,')?{format:'module',source:decodeURIComponent(url.slice('data:text/javascript,'.length)),shortCircuit:true}:next(url,context);}
 });
 try{
  const server=await import('../../app/lib/intelligence/owner-pilot/scanassist-provider.server');
  const image=Buffer.from([137,80,78,71,13,10,26,10]),original=Buffer.from('%PDF-retained-source');
  const hash=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
  const bound={...ctx,source:{...ctx.source,hash:hash(original),bytes:original.length},plan:{...ctx.plan,hash:hash(image),bytes:image.length}};
  let calls=0;const client={create:async(request:ReturnType<typeof scanAssistRequest>)=>{calls++;assert.equal(request.model,'gpt-6.2-sol');return response();}};
  const result=await server.requestScanAssistCandidate(bound,image,original,record,client);assert.equal(result.scan.imageHash,hash(image));assert.equal(calls,1);
  await assert.rejects(()=>server.requestScanAssistCandidate(bound,Buffer.from([...image,0]),original,record,client),/bytes changed/);
  await assert.rejects(()=>server.requestScanAssistCandidate(bound,image,Buffer.from('different'),record,client),/bytes changed/);assert.equal(calls,1);
 }finally{hooks.deregister();}
});
