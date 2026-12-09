import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import * as modules from 'node:module';
import sharp from 'sharp';
import {AgentDecisionError} from '../../app/lib/intelligence/owner-pilot/estimating-agent';
import {PDF_CONTACT_SHEET_BYTES,selectContactSheetPages,validatePageTriageContext,type PageTriageContext} from '../../app/lib/intelligence/owner-pilot/pdf-page-selection';
import {pageTriageRequest,parsePageTriageResponse,requestPageTriageWithClient} from '../../app/lib/intelligence/owner-pilot/page-triage-provider';

const ctx:PageTriageContext={sourceHash:'a'.repeat(64),imageHash:'b'.repeat(64),pageCount:20,pages:[2,7,19],width:1152,height:416};
const record={at:'2026-12-04T16:00:00.000Z'},png='data:image/png;base64,iVBORw0KGgo=';
const response=(choice:unknown={selectedPage:7,why:'Page 7 shows the complete roof plan and fall arrows.'},overrides:Record<string,unknown>={})=>({id:'resp_page_1',model:'gpt-6.2-sol',status:'completed',usage:{input_tokens:200,output_tokens:80},output:[{type:'message',role:'assistant',status:'completed',content:[{type:'output_text',text:JSON.stringify(choice)}]}],...overrides});

test('bounded contact sheet retains native-preferred IDs and exposes pages omitted from a large document',()=>{
 assert.deepEqual(selectContactSheetPages(1),[1]);
 assert.deepEqual(selectContactSheetPages(4),[1,2,3,4]);
 const pages=selectContactSheetPages(500,[93,217,93]);
 assert.equal(pages.length,16);assert.equal(new Set(pages).size,16);assert.ok(pages.includes(93));assert.ok(pages.includes(217));assert.ok(pages.includes(1));
 assert.ok(pages.every(page=>Number.isSafeInteger(page)&&page>=1&&page<=500));
 assert.deepEqual(pages,[...pages].sort((a,b)=>a-b));
 assert.throws(()=>selectContactSheetPages(20,[21]),/Invalid PDF/);
 assert.throws(()=>selectContactSheetPages(501),/Invalid PDF/);
});

test('page routing uses one same-Sol medium Responses request with only the provided page enum',()=>{
 const request=pageTriageRequest(ctx,png);
 assert.equal(request.model,'gpt-6.2-sol');assert.equal(request.reasoning.effort,'medium');assert.equal(request.store,false);
 assert.deepEqual(request.text.format.schema.properties.selectedPage.enum,[2,7,19,null]);assert.equal(request.text.format.strict,true);assert.equal(request.text.format.schema.additionalProperties,false);
 assert.equal('tools' in request,false);assert.equal(request.input[0].content[1].type,'input_image');assert.match(request.input[0].content[0].text!,/"omittedPages":17/);
 assert.throws(()=>pageTriageRequest(ctx,'https://example.invalid/roof.png'),/PNG contact/);
});

test('a visual choice records original page ID, coverage and usage without granting measurement or calibration authority',()=>{
 const result=parsePageTriageResponse(ctx,response(),record);
 assert.equal(result.selectedPage,7);assert.deepEqual(result.coverage,{examinedPages:[2,7,19],omittedPages:17});assert.deepEqual(result.receipt.usage,{input:200,output:80});assert.equal(result.receipt.reasoning,'medium');
 assert.equal('calibration' in result,false);assert.equal('geometry' in result,false);assert.equal('approved' in result,false);
 const unknown=parsePageTriageResponse(ctx,response({selectedPage:null,why:'The sheet shows details but no identifiable roof plan.'}),record);
 assert.equal(unknown.selectedPage,null);assert.equal(unknown.coverage.omittedPages,17);
});

test('unlisted page numbers, tile-index guesses and extra instructions cannot change the routing contract',()=>{
 for(const choice of [
  {selectedPage:1,why:'First tile'},
  {selectedPage:8,why:'This page was not supplied'},
  {selectedPage:'7',why:'String page'},
  {selectedPage:7,why:'',approved:true},
  {selectedPage:7,why:'Use this\nnow'},
  {selectedPage:7,why:'x'.repeat(701)}
 ])assert.throws(()=>parsePageTriageResponse(ctx,response(choice),record),(error:unknown)=>error instanceof AgentDecisionError&&error.category==='triage_invalid_choice'&&error.receiptId==='resp_page_1');
});

test('refusal, truncation, wrong model and unsolicited tool calls retain receipts without a repair request',async()=>{
 const cases=[
  response(undefined,{status:'incomplete'}),
  response(undefined,{output:[{type:'message',content:[{type:'refusal',refusal:'Cannot read'}]}]}),
  response(undefined,{model:'gpt-6.2-astra'}),
  response(undefined,{output:[{type:'function_call',name:'approve_calibration',arguments:'{}'}]})
 ];
 for(const raw of cases){let calls=0;await assert.rejects(()=>requestPageTriageWithClient(ctx,png,record,{create:async()=>{calls++;return raw;}}),(error:unknown)=>error instanceof AgentDecisionError&&error.receiptId==='resp_page_1'&&error.usage?.input===200);assert.equal(calls,1);}
 assert.throws(()=>parsePageTriageResponse(ctx,response(),{...record,previousRequestIds:['resp_page_1']}),/distinct/);
});

test('invalid or oversized sheet identity fails before any provider request',async()=>{
 let calls=0;const client={create:async()=>{calls++;return response();}};
 for(const bad of [{...ctx,pages:[7,7]},{...ctx,pages:[]},{...ctx,pages:[21]},{...ctx,pages:Array.from({length:17},(_,n)=>n+1)},{...ctx,width:5000},{...ctx,imageHash:'bad'}]){
  assert.throws(()=>validatePageTriageContext(bad));await assert.rejects(()=>requestPageTriageWithClient(bad,png,record,client));
 }
 await assert.rejects(()=>requestPageTriageWithClient(ctx,'data:image/png;base64,'+'A'.repeat(Math.ceil(PDF_CONTACT_SHEET_BYTES/3)*4+100),record,client));assert.equal(calls,0);
});

test('server boundary checks real PNG metadata, original bytes and current dossier page count before one injected call',async()=>{
 const registerHooks=(modules as unknown as {registerHooks:(hooks:Record<string,unknown>)=>{deregister:()=>void}}).registerHooks;
 const hooks=registerHooks({
  resolve(specifier:string,context:unknown,next:(s:string,c:unknown)=>unknown){return specifier==='server-only'?{url:'data:text/javascript,export%20%7B%7D',shortCircuit:true}:next(specifier,context);},
  load(url:string,context:unknown,next:(u:string,c:unknown)=>unknown){return url.startsWith('data:text/javascript,')?{format:'module',source:decodeURIComponent(url.slice('data:text/javascript,'.length)),shortCircuit:true}:next(url,context);}
 });
 try{
  const server=await import('../../app/lib/intelligence/owner-pilot/page-triage-provider.server');
  const image=await sharp({create:{width:384,height:416,channels:3,background:'#ffffff'}}).png().toBuffer(),original=Buffer.from('%PDF-retained-page-test');
  const hash=(value:Buffer)=>createHash('sha256').update(value).digest('hex'),bound={...ctx,width:384,height:416,imageHash:hash(image),sourceHash:hash(original)},source={hash:hash(original),bytes:original.length,pageCount:20};
  let calls=0;const client={create:async()=>{calls++;return response();}};
  const result=await server.requestPageTriageCandidate(bound,image,original,source,record,client);assert.equal(result.selectedPage,7);assert.equal(calls,1);
  await assert.rejects(()=>server.requestPageTriageCandidate({...bound,width:385},image,original,source,record,client),/frame/);
  await assert.rejects(()=>server.requestPageTriageCandidate(bound,image,original,{...source,pageCount:19},record,client),/page count/);
  await assert.rejects(()=>server.requestPageTriageCandidate(bound,image,Buffer.from('%PDF-wrong-original'),source,record,client),/PDF bytes/);
  await assert.rejects(()=>server.requestPageTriageCandidate(bound,Buffer.from([...image,0]),original,source,record,client),/sheet bytes/);
  const jpeg=await sharp(image).jpeg().toBuffer();await assert.rejects(()=>server.requestPageTriageCandidate({...bound,imageHash:hash(jpeg)},jpeg,original,source,record,client),/frame/);
  assert.equal(calls,1);
 }finally{hooks.deregister();}
});
