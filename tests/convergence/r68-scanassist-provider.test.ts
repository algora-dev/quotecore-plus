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
 assert.equal(JSON.stringify(r).includes('private-customer-name.pdf'),false);assert.equal('tools' in r,false);assert.deepEqual(r.text.format.schema.required,['faces','edges','notes','dimension','scaleEvidence','roofCoverage','drawingPitches']);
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

test('pitch-only review requires an unchecked frame and cannot substitute geometry, an unlabelled page or a reused receipt',async()=>{
 const {pitchEvidenceRequest,parsePitchEvidenceResponse}=await import('../../app/lib/intelligence/owner-pilot/scanassist-provider-core');
 const {scan}=parseScanAssistResponse(ctx,response(),record);
 const frame={...ctx.plan,page:2,hash:'d'.repeat(64),renderFrame:{sourceHash:ctx.source.hash,page:2,width:1000,height:800,rotation:90}};
 const bound={...ctx,pitchPlans:[frame]};
 const read=(drawingPitches:unknown[],extra:Record<string,unknown>={},id='review-only')=>parsePitchEvidenceResponse(bound,scan,response({
  id,output:[{type:'message',content:[{type:'output_text',text:JSON.stringify({drawingPitches,...extra})}]}],
 }));
 const mark={kind:'elevation',view:'Section A',a:{x:200,y:150},b:{x:300,y:100},printedDegrees:null,faceMatches:[]};
 assert.throws(()=>pitchEvidenceRequest(ctx,scan,png,[]),/unchecked/);
 assert.throws(()=>pitchEvidenceRequest(bound,scan,png,[]),/retained image/);
 assert.throws(()=>pitchEvidenceRequest({...bound,pitchPlans:[frame,frame]},scan,png,[png,png]),/frame/);
 assert.throws(()=>pitchEvidenceRequest({...bound,pitchPlans:[{...frame,renderFrame:{...frame.renderFrame,page:3}}]},scan,png,[png]),/frame/);
 assert.throws(()=>read([mark]),/matched/);
 assert.throws(()=>read([{...mark,page:3}]),/matched/);
 assert.throws(()=>read([{...mark,page:2}],geometry),/only bounded pitch/);
 assert.throws(()=>read([{...mark,page:2}],{},scan.requestId),/Distinct/);
 const result=read([{...mark,page:2}]);
 assert.equal(result.scan.drawingPitches?.[0].degrees,26.6);
 assert.equal(result.scan.drawingPitches?.[0].imageHash,frame.hash);
 assert.equal(result.scan.geometry,scan.geometry);
 assert.equal(scan.drawingPitches,undefined);
 assert.throws(()=>pitchEvidenceRequest(bound,result.scan,png,[png]),/unchecked/);
});

test('takes pitch readings from the drawing, without supplying pitches to native quantities', async () => {
 const {applyImagePitchCorrection, prepareImagePitchCorrection} = await import('../../app/lib/intelligence/owner-pilot/image-corrections');
 const {suggestedDrawingPitch} = await import('../../app/lib/intelligence/owner-pilot/drawing-pitch-evidence');
 const {initialState,measure} = await import('../../app/lib/intelligence/owner-pilot/core');
 const context = {...ctx, plan:{...ctx.plan,width:2384,height:1684}};
 // Vector endpoints from the front elevation and elevation B of the verified PDF.
 const elevation = (view:string,a:{x:number;y:number},b:{x:number;y:number}) => ({view,kind:'elevation',a,b,printedDegrees:null});
 const front = elevation('Front elevation',{x:109.94,y:173.74},{x:187.1,y:112.06});
 const side = elevation('Elevation B',{x:1208.78,y:172.96},{x:1305.08,y:119.5});
 const output = [{type:'message',content:[{type:'output_text',text:JSON.stringify({
  ...geometry,faces:[{...geometry.faces[0],pitch:40},{name:'Side roof',pitch:34,points:[{x:110,y:10},{x:210,y:10},{x:210,y:110},{x:110,y:110}]}],
  drawingPitches:[
   {...front,faceMatches:[{faceNumber:1,reason:'Front gable ridge and eave align with the first plan face.'},{faceNumber:3,reason:'Outside the scanned face list.'}]},
   {...side,faceMatches:[{faceNumber:2,reason:'Section B crosses the second face from eave to ridge.'}]},
   {...front,a:front.b,b:front.a},
   elevation('Outside frame',{x:-1,y:30},{x:90,y:70}),
   elevation('Vertical',{x:20,y:100},{x:20,y:200}),
   elevation('Too short',{x:10,y:40},{x:12,y:42}),
   {view:'Printed pitch',kind:'printed',a:{x:10,y:10},b:{x:40,y:20},printedDegrees:32}],
 })}]}];
 const {scan} = parseScanAssistResponse(context,response({output}),record);
 const readings=scan.drawingPitches!;
 assert.deepEqual(readings.map(item=>item.degrees),[38.6,29,32]);
 assert.deepEqual(readings[0].faceMatches?.map(match=>match.faceNumber),[1]);
 assert.equal(suggestedDrawingPitch(readings,1).preferred?.degrees,38.6);
 assert.equal(suggestedDrawingPitch(readings,2).preferred?.degrees,29);
 assert.equal(suggestedDrawingPitch(readings,3).preferred,undefined);
 const conflict={...readings[2],faceMatches:[{faceNumber:1,reason:'Different single-angle note aimed at this face.'}]};
 assert.deepEqual(suggestedDrawingPitch([...readings,conflict],1),{preferred:undefined,conflicts:true});
 assert.equal(applyImagePitchCorrection(context.source,context.plan,scan).geometry.faces[0].pitch,null);
 const job = {...initialState('Drawing pitch review','Roof covering'),source:context.source,plan:context.plan,attempts:[{
  id:'scan-1',started:record.at,state:'completed' as const,sourceHash:context.source.hash,imageHash:context.plan.hash,sourcePage:context.plan.page,scan,
 }]};
 const request = {sourceHash:context.source.hash,imageHash:context.plan.hash,page:context.plan.page,scanId:scan.requestId,
  confirmed:true,evidence:'Front elevation and Elevation B, page 4, checked slopes',faces:[{faceId:'scan-face-1',pitch:38.6},{faceId:'scan-face-2',pitch:29}]};
 assert.throws(()=>prepareImagePitchCorrection(job,{...request,confirmed:false},'actor',record.at),/confirm the current/);
 assert.throws(()=>prepareImagePitchCorrection(job,{...request,page:3},'actor',record.at),/confirm the current/);
 const confirmation=prepareImagePitchCorrection(job,request,'actor',record.at);
 const corrected=applyImagePitchCorrection(context.source,context.plan,scan,confirmation).geometry;
 assert.deepEqual(corrected.faces.map(face=>face.pitch),[38.6,29]);
 assert.deepEqual(scan.geometry.faces.map(face=>face.pitch),[null,null]);
 const calibration={points:[{x:10,y:10},{x:110,y:10}],metres:10};
 assert.equal(measure(scan.geometry,calibration).surface,null);
 const area=measure(corrected,calibration);
 assert.equal(area.plan,200);
 assert.ok(Math.abs(area.surface!-(100/Math.cos(38.6*Math.PI/180)+100/Math.cos(29*Math.PI/180)))<1e-6);
});

test('groups close elevation estimates without chaining and keeps exact printed pitches', async () => {
 const {suggestedRoofPitches} = await import('../../app/lib/intelligence/owner-pilot/drawing-pitch-evidence');
 const reading = (degrees:number,faceNumber:number,kind:'printed'|'elevation'='elevation') =>
  ({view:'Drawing evidence',a:{x:10,y:20},b:{x:50,y:45},degrees,kind,faceMatches:[{faceNumber,reason:'Linked to the plan.'}]});
 const source=[reading(39.1,1),reading(38.9,3),reading(39.1,4),reading(28.7,5),reading(29.3,6)];
 assert.deepEqual(suggestedRoofPitches(source,6).map(f=>f.degrees),[39,undefined,39,39,29,29]);
 assert.deepEqual(suggestedRoofPitches([reading(24,1),reading(26,2),reading(28,3),reading(26,4,'printed')],4)
  .map(f=>f.degrees),[25,25,28,26]);
 assert.deepEqual(suggestedRoofPitches([reading(31.1,1),reading(33.1,2)],2).map(f=>f.degrees),[32,32]);
 assert.deepEqual(suggestedRoofPitches([reading(26.7,1),reading(28.7,2),reading(29.3,3)],3).map(f=>f.degrees),[26.7,29,29]);
 const conflictingPrinted=suggestedRoofPitches([reading(29,1,'printed'),reading(30,1,'printed')],1);
 assert.equal(conflictingPrinted[0].conflicts,true);
});

test('retains an inferred section match as a draft and prefers direct evidence when available', async () => {
 const {readDrawingPitchObservations,suggestedRoofPitches} = await import('../../app/lib/intelligence/owner-pilot/drawing-pitch-evidence');
 const context={...ctx.plan,width:2384,height:1684};
 const inferred={view:'Elevation on A',kind:'elevation',a:{x:468.26,y:172.96},b:{x:586.94,y:110.8},printedDegrees:null,
  faceMatches:[{faceNumber:2,inferred:true,reason:'The section supports a ridge above the two diagonal junctions.'}]};
 const direct={...inferred,view:'Direct elevation',b:{x:586.94,y:82},
  faceMatches:[{faceNumber:2,inferred:false,reason:'Elevation shows this face directly.'}]};
 const readings=readDrawingPitchObservations([inferred,direct],context,3);
 const [assumption]=readings;
 assert.equal(assumption.degrees,27.6);
 assert.equal(suggestedRoofPitches([assumption],3)[1].match?.inferred,true);
 assert.equal(suggestedRoofPitches(readings,3)[1].preferred?.view,'Direct elevation');
 assert.equal(suggestedRoofPitches([assumption],3)[0].degrees,undefined);
 assert.deepEqual(readDrawingPitchObservations([{...inferred,faceMatches:[{faceNumber:2,inferred:'unknown',reason:'Invalid flag.'}]}],context,3)[0].faceMatches,undefined);
});
