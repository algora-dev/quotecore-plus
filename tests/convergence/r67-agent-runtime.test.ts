import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {initialState,type State} from '../../app/lib/intelligence/owner-pilot/core';
import {parseDossier,type Dossier} from '../../app/lib/intelligence/structured-geometry/roof-recognition';
import {parsePdfPaths} from '../../app/lib/intelligence/structured-geometry/pdf-evidence';
import {scopeText} from '../../app/lib/intelligence/roofing/intake-scope';
import {AGENT_MODEL,AGENT_REASONING,AgentDecisionError,agentRequest,agentResponse,agentEvidence,agentFunctions,deterministicChoice,nativeChoice,nextTools,validateChoice,applyChoice,provisionalCalibration,ownerCalibration,type EstimatingAgent,type AgentChoice,type AgentComponentOption} from '../../app/lib/intelligence/owner-pilot/estimating-agent';
import {requestAgentWithClient} from '../../app/lib/intelligence/owner-pilot/agent-provider-core';
const dir=process.env.QC_PLAN_REVIEW_FIXTURES!;
function fixture(){
 const raw=JSON.parse(readFileSync(join(dir,'hip-paths.json'),'utf8')),dr=JSON.parse(readFileSync(join(dir,'hip-dossier.json'),'utf8'));
 const p=parsePdfPaths(raw,raw.sourceHash,1),d=parseDossier(dr,raw.sourceHash);
 const a:EstimatingAgent={version:1,sourceHash:p.sourceHash,mode:'agent',stage:'assess',page:1,tried:[1],group:null,receipts:[],message:'test',revision:1};
 const s:State={...initialState('Synthetic hip',scopeText(['covering'],'')),source:{hash:p.sourceHash,name:'private-customer.pdf',bytes:1},dossier:d,pdfNativePage:1,pdfEvidence:{document:p,agentCalibration:ownerCalibration(p,{sourceHash:p.sourceHash,page:1,confirmed:true,method:'owner-scale',denominator:72/.0254/100})},estimatingAgent:a};
 return {s,a,p,d};
}
function response(name:string,args:unknown){return {id:'resp_test',status:'completed',output:[{type:'function_call',id:'fc_test',call_id:'call_test',name,arguments:JSON.stringify(args),status:'completed'}],usage:{input_tokens:111,output_tokens:37}};}
function ambiguousPages(d:Dossier):Dossier{return {...d,pageCount:2,pages:[1,2].map(page=>({...d.pages[0],page,status:'text',drawingIndex:false,roles:['roof-plan'],hits:[{kind:'roof-plan',line:1,excerpt:'Roof plan',degrees:[]}]}))};}
const option:AgentComponentOption={requirement:'covering',label:'Roof covering',items:[{id:'11111111-1111-4111-8111-111111111111',name:'Longrun steel A',revision:'a'.repeat(64)},{id:'22222222-2222-4222-8222-222222222222',name:'Longrun steel B',revision:'b'.repeat(64)}]};

test('deterministic native stages do not need a reasoning reservation',()=>{
 const {s,a}=fixture();
 assert.equal(deterministicChoice(s,{...a,stage:'page',tried:[],page:null})?.tool,'extract_page');
 const group=deterministicChoice(s,a)!;assert.equal(group.tool,'choose_group');
 const selected={...applyChoice(a,group),stage:'assess' as const};
 assert.equal(deterministicChoice({...s,estimatingAgent:selected},selected)?.tool,'measure_native');
 assert.equal(deterministicChoice(s,{...a,stage:'audit'})?.tool,'finish_review');
 assert.equal(a.receipts.length,0);
});
test('native fallback examines remaining supported pages before image review',()=>{
 const {s,a,p,d}=fixture(),dossier=ambiguousPages(d),noGeometry={...p,paths:[],topology:undefined,roofProposal:undefined};
 const state={...s,dossier,pdfEvidence:{document:noGeometry}};
 assert.equal(nativeChoice(state,a).tool,'inspect_other_page');assert.equal(nativeChoice(state,a).page,2);
 assert.equal(deterministicChoice(state,a)?.tool,'inspect_other_page');
 const exhausted={...a,tried:[1,2]};assert.equal(nativeChoice(state,exhausted).tool,'image_alternative');
 assert.equal(nextTools(state,{...a,tried:[1,3,4]}).includes('inspect_other_page'),false);
});
test('ambiguous page choices need real reasoning; invented, repeated and stale pages are rejected',()=>{
 const {s,a,d}=fixture(),state={...s,dossier:ambiguousPages(d)},agent={...a,stage:'page' as const,tried:[],page:null};
 assert.equal(deterministicChoice(state,agent),null);
 assert.equal(validateChoice(state,agent,{tool:'extract_page',page:2,group:null,reason:'Supported second roof plan.'}).page,2);
 for(const page of [0,3,1.5,NaN])assert.throws(()=>validateChoice(state,agent,{tool:'extract_page',page,group:null,reason:'unsupported'}));
 assert.throws(()=>validateChoice(state,{...agent,tried:[2]},{tool:'extract_page',page:2,group:null,reason:'repeat'}));
 assert.throws(()=>validateChoice({...state,source:{...state.source!,hash:'f'.repeat(64)}},agent,{tool:'extract_page',page:1,group:null,reason:'stale'}));
});
test('choose region before scale, then provisional calibration permits conditional measurement only',()=>{
 const {s,a,p}=fixture(),state={...s,pdfEvidence:{document:p}};
 const group=deterministicChoice(state,a)!;assert.equal(group.tool,'choose_group');
 const selected={...applyChoice(a,group),stage:'assess' as const};
 assert.equal(nativeChoice({...state,estimatingAgent:selected},selected).tool,'review_calibration');
 const provisional=provisionalCalibration(p);
 const continued={...state,pdfEvidence:{document:p,agentCalibration:provisional},estimatingAgent:selected};
 assert.equal(nativeChoice(continued,selected).tool,'measure_native');assert.equal(provisional.method,'provisional');
 assert.equal(provisional.status,'provisional');
});
test('Responses request uses Sol medium, strict bounded functions and no automatic model escalation',()=>{
 const {s,a}=fixture(),request=agentRequest(AGENT_MODEL,s,a,[{subject:'Preference',content:'Use company steel A where specified.',version:2}]);
 assert.equal(request.reasoning.effort,AGENT_REASONING);assert.equal(request.store,false);assert.equal(request.parallel_tool_calls,false);assert.equal(request.max_output_tokens,8192);
 assert.equal(request.tool_choice,'required');assert.equal(request.tools[0].name,'choose_group');assert.ok(request.tools.every(t=>t.strict&&t.parameters.additionalProperties===false));
 for(const t of request.tools)assert.deepEqual(Object.keys(t.parameters.properties).sort(),[...t.parameters.required].sort());
 assert.ok(!JSON.stringify(request).includes('private-customer.pdf'));assert.ok(JSON.stringify(request).includes('Use company steel A where specified.'));
 assert.throws(()=>agentRequest('gpt-6.2-astra',s,a,[]));
});
test('Responses function call crosses the provider once and dispatches a validated native operation',async()=>{
 const {s,a:initial}=fixture(),a={...initial,stage:'audit' as const,componentOptions:[option]};let calls=0;
 const result=await requestAgentWithClient(AGENT_MODEL,s,a,[],{create:async request=>{calls++;assert.equal(request.model,AGENT_MODEL);return response('choose_component',{requirement:'covering',componentId:option.items[0].id,componentRevision:option.items[0].revision,reason:'Approved specification and company preference match.'});}});
 assert.equal(calls,1);assert.equal(result.choice.tool,'choose_component');assert.equal(applyChoice(a,result.choice).stage,'cost');assert.deepEqual(result.usage,{input:111,output:37});assert.equal(result.callId,'call_test');
});
test('network and incomplete provider responses are never automatically retried and retain known usage',async()=>{
 const {s,a:initial}=fixture(),a={...initial,stage:'audit' as const,componentOptions:[option]};let calls=0;
 await assert.rejects(requestAgentWithClient(AGENT_MODEL,s,a,[],{create:async()=>{calls++;throw Error('timeout');}}),/timeout/);assert.equal(calls,1);
 const incomplete={...response('choose_group',{group:0,reason:'partial'}),status:'incomplete',incomplete_details:{reason:'max_output_tokens'}};
 await assert.rejects(requestAgentWithClient(AGENT_MODEL,s,a,[],{create:async()=>{calls++;return incomplete;}}),(e:unknown)=>e instanceof AgentDecisionError&&e.category==='incomplete'&&e.receiptId==='resp_test'&&e.usage?.output===37);assert.equal(calls,2);
});
test('refusal, parallel calls, unsupported tools and extra arguments cannot execute',()=>{
 const {s,a}=fixture(),good=response('choose_group',{group:0,reason:'supported'});
 const cases=[{...good,output:[null]},{...good,output:[]},{...good,output:[...good.output,...good.output]},response('approve_quote',{reason:'do it'}),response('choose_group',{group:0,reason:'do it',approved:true}),response('choose_group',{group:999,reason:'invented'}),{...good,output:[{type:'message',content:[{type:'refusal',refusal:'No'}]}]}];
 for(const r of cases)assert.throws(()=>agentResponse(s,a,r),e=>e instanceof AgentDecisionError&&e.usage?.input===111);
 assert.throws(()=>agentResponse(s,a,{...good,output:[{...good.output[0],arguments:'{'}]}),/arguments/);
 assert.throws(()=>validateChoice(s,a,{tool:'choose_group',page:null,group:0,reason:'x',scope:'all'}));
});
test('eligible native company product alternatives are genuine model choices, with rates outside the model contract',()=>{
 const {s,a}=fixture(),audit={...a,stage:'audit' as const,componentOptions:[option]};
 assert.equal(deterministicChoice(s,audit),null);assert.deepEqual(nextTools(s,audit),['choose_component','finish_review','search_drawing_notes','inspect_supporting_page','inspect_native_region']);
 const c=validateChoice(s,audit,{tool:'choose_component',page:null,group:null,requirement:'covering',componentId:option.items[0].id,componentRevision:option.items[0].revision,reason:'Approved company preference and current eligible product match.'});
 const next=applyChoice(audit,c);assert.equal(next.stage,'cost');assert.equal(next.componentSelections?.[0].libraryId,option.items[0].id);
 assert.equal('rate' in next.componentSelections![0],false);assert.equal(nextTools(s,{...next,stage:'audit'}).includes('choose_component'),true);assert.throws(()=>validateChoice(s,{...next,stage:'audit'},c));
 for(const patch of [{componentId:'invented'},{componentRevision:'stale'},{requirement:'valley'},{materialRate:1},{zeroMaterialApproved:true}])assert.throws(()=>validateChoice(s,audit,{...c,...patch}));
 assert.equal(agentFunctions(s,audit)[0].name,'choose_component');
});
test('finish review preserves unresolved products without fabricating a choice or a zero rate',()=>{
 const {s,a}=fixture(),audit={...a,stage:'audit' as const,componentOptions:[option]};
 const answer=agentResponse(s,audit,response('finish_review',{reason:'Current specifications do not distinguish the two eligible products.'}));
 const result=applyChoice(audit,answer.choice);assert.equal(result.stage,'review');assert.equal(result.componentSelections,undefined);assert.equal(result.componentOptions?.[0].items.length,2);
});
test('stateless continuation replays encrypted reasoning and actual native tool result, scoped to source',()=>{
 const {s,a}=fixture(),r=response('choose_group',{group:0,reason:'Supported roof group.'});
 const first=agentResponse(s,a,{...r,output:[{type:'reasoning',id:'rs_test',encrypted_content:'opaque-encrypted',summary:[]},...r.output]});
 const audit={...applyChoice(a,first.choice),stage:'audit' as const,conversation:first.conversation,componentOptions:[option]};
 const request=agentRequest(AGENT_MODEL,{...s,estimatingAgent:audit},audit,[]);
 assert.ok(request.input.some(x=>'type'in x&&x.type==='reasoning'&&x.encrypted_content==='opaque-encrypted'));
 const toolResults=request.input.filter(x=>'type'in x&&x.type==='function_call_output');assert.equal(toolResults.length,1);
 assert.equal(JSON.parse((toolResults[0] as {output:string}).output).status,'completed');
 const other={...audit,conversation:{...first.conversation,sourceHash:'f'.repeat(64)}};
 assert.equal(agentRequest(AGENT_MODEL,s,other,[]).input.some(x=>'type'in x&&x.type==='reasoning'),false);
});
test('prior tool result records incomplete native execution instead of falsely reporting success',()=>{
 const {s,a}=fixture(),first=agentResponse(s,a,response('choose_group',{group:0,reason:'Supported roof group.'}));
 const notExecuted={...a,stage:'audit' as const,conversation:first.conversation,componentOptions:[option]};
 const request=agentRequest(AGENT_MODEL,s,notExecuted,[]),tool=request.input.find(x=>'type'in x&&x.type==='function_call_output') as {output:string};
 assert.equal(JSON.parse(tool.output).status,'not_completed');
 assert.equal(agentEvidence(s,notExecuted).previousDecisions.length,0);
});

test('provider refuses a needless singleton call before contacting the SDK',async()=>{const {s,a}=fixture();let calls=0;await assert.rejects(requestAgentWithClient(AGENT_MODEL,s,a,[],{create:async()=>{calls++;return {};}}),/deterministic native decision/);assert.equal(calls,0);});
