/** Testable provider boundary. A reservation authorizes ONE request. SDK/network
 * retries and repair calls are deliberately absent; the caller records failures. */
import {agentRequest,agentResponse,deterministicChoice,AgentDecisionError,type AgentRule,type EstimatingAgent,type AgentTelemetry} from './estimating-agent';
import type {State} from './core';
export type AgentResponsesClient={create:(request:ReturnType<typeof agentRequest>)=>Promise<unknown>;now?:()=>number};
export async function requestAgentWithClient(model:string,state:State,agent:EstimatingAgent,rules:AgentRule[],client:AgentResponsesClient,jobLimit?:number|null){
 if(deterministicChoice(state,agent,jobLimit))throw Error('This operation has a deterministic native decision; no reasoning request is needed');
 const request=agentRequest(model,state,agent,rules,jobLimit);
 const now=client.now??(()=>performance.now()),start=now();let response:unknown;
 const telemetry=():AgentTelemetry=>{
  const r=response&&typeof response==='object'?response as Record<string,unknown>:null;
  const u=r?.usage&&typeof r.usage==='object'?r.usage as Record<string,unknown>:null;
  const input=u?.input_tokens_details&&typeof u.input_tokens_details==='object'?u.input_tokens_details as Record<string,unknown>:null;
  const output=u?.output_tokens_details&&typeof u.output_tokens_details==='object'?u.output_tokens_details as Record<string,unknown>:null;
  const count=(v:unknown,max:unknown)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&typeof max==='number'&&Number.isSafeInteger(max)&&max>=0&&v<=max?v:null;
  return {durationMs:Math.max(0,Math.round(now()-start)),requestCount:1,inputCharacters:JSON.stringify(request.input).length,maxOutputTokens:request.max_output_tokens,cachedInputTokens:count(input?.cached_tokens,u?.input_tokens),reasoningOutputTokens:count(output?.reasoning_tokens,u?.output_tokens)};
 };
 try{response=await client.create(request);return {...agentResponse(state,agent,response,rules,jobLimit),telemetry:telemetry()};}
 catch(error){
  if(error instanceof AgentDecisionError){error.telemetry=telemetry();throw error;}
  throw new AgentDecisionError(error instanceof Error?error.message:'Provider request failed','provider-unavailable',null,null,telemetry());
 }
}
