import 'server-only';
import OpenAI from 'openai';
import {AGENT_MODEL,type AgentRule,type EstimatingAgent} from './estimating-agent';
import {requestAgentWithClient} from './agent-provider-core';
import type {State} from './core';
/** Dedicated Intelligence key, server-only. No automatic Astra escalation or
 * fallback to a shared product key. Native preparation remains available. */
export function agentProviderReady(){return process.env.QC_INTELLIGENCE_OWNER_OPENAI==='true'&&!!process.env.QC_INTELLIGENCE_OPENAI_API_KEY?.trim()&&(!process.env.QC_INTELLIGENCE_AGENT_MODEL||process.env.QC_INTELLIGENCE_AGENT_MODEL===AGENT_MODEL);}
export async function requestAgentDecision(model:string,state:State,agent:EstimatingAgent,rules:AgentRule[],client?:OpenAI,jobLimit?:number|null){
 if(!client&&!agentProviderReady())throw Error('Dedicated Intelligence API configuration is unavailable');
 const sdk=client??new OpenAI({apiKey:process.env.QC_INTELLIGENCE_OPENAI_API_KEY!,baseURL:'https://api.openai.com/v1',maxRetries:0,timeout:70000});
 return requestAgentWithClient(model,state,agent,rules,{create:request=>sdk.responses.create(request)},jobLimit);
}
