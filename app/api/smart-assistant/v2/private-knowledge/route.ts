import type {NextRequest} from 'next/server';
import {body,exactKeys,reply,failure} from '@/app/lib/smart-assistant/v2/http.server';
import {requestAccess,freshAccess,AssistantV2Error} from '@/app/lib/smart-assistant/v2/runtime.server';
import {authorize,executeAssistantPrivateKnowledge} from '@/app/lib/intelligence/owner-pilot/server';
import {supportTrace} from '@/app/lib/intelligence/owner-pilot/diagnostics';
export const runtime='nodejs';export const dynamic='force-dynamic';
export async function POST(req:NextRequest){
 let trace:ReturnType<typeof supportTrace>|undefined;
 try{
  if(process.env.QC_INTELLIGENCE_BIP_KNOWLEDGE_QUALIFIED!=='true'||process.env.QC_INTELLIGENCE_BIP_INTERVIEW_QUALIFIED!=='true')throw new AssistantV2Error('phase_off','Private BIP lookup is not enabled.',404);
  const input=await body(req,2048);if(!exactKeys(input,['companyId','userId','query'])||typeof input.query!=='string'||!input.query.trim()||input.query.length>300)throw new AssistantV2Error('invalid','Enter a private knowledge topic of up to 300 characters.');
  const {client,access}=await requestAccess('p3');
  if(!access.phases.p1||input.companyId!==access.companyId||input.userId!==access.userId||access.permissions.settings!=='edit')throw new AssistantV2Error('forbidden','Private knowledge requires current workspace settings edit access.',403);
  const host=req.headers.get('host')??'',owner=await authorize(host);
  if(owner.company!==access.companyId||owner.user!==access.userId)throw new AssistantV2Error('forbidden','Private knowledge access unavailable.',403);
  trace=supportTrace(owner.company,host,'private-knowledge');trace.log('request','start');
  const result=await executeAssistantPrivateKnowledge(owner,host,input.query,async()=>{const current=await freshAccess(client,access,'p3');if(!current.phases.p1||current.permissions.settings!=='edit')throw new AssistantV2Error('forbidden','Private knowledge access changed.',403);});
  trace.log('complete','ok');const response=reply({knowledge:result});if(trace.ref)response.headers.set('X-QC-Support-Ref',trace.ref);return response;
 }catch(e){trace?.log('execute','error',e);const response=failure(e);if(trace?.ref)response.headers.set('X-QC-Support-Ref',trace.ref);return response;}
}
