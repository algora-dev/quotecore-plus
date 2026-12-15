import type {NextRequest} from 'next/server';
import {body,reply,failure} from '@/app/lib/smart-assistant/v2/http.server';
import {requestAccess,freshAccess,AssistantV2Error} from '@/app/lib/smart-assistant/v2/runtime.server';
import {authorize,executeAssistantInterview} from '@/app/lib/intelligence/owner-pilot/server';
import {supportTrace} from '@/app/lib/intelligence/owner-pilot/diagnostics';
export const runtime='nodejs';export const dynamic='force-dynamic';
export async function POST(req:NextRequest){
 let trace:ReturnType<typeof supportTrace>|undefined;
 try{
  if(process.env.QC_INTELLIGENCE_BIP_INTERVIEW_QUALIFIED!=='true')throw new AssistantV2Error('phase_off','The isolated interview is not enabled.',404);
  const input=await body(req),{client,access}=await requestAccess('p3');
  if(!access.phases.p1||input.companyId!==access.companyId||input.userId!==access.userId||access.permissions.settings!=='edit')throw new AssistantV2Error('forbidden','Interview requires current workspace settings edit access.',403);
  const host=req.headers.get('host')??'',owner=await authorize(host);
  if(owner.company!==access.companyId||owner.user!==access.userId)throw new AssistantV2Error('forbidden','Interview access unavailable.',403);
  const {companyId,userId,...command}=input;
  trace=supportTrace(owner.company,host,typeof command.action==='string'?'interview-'+command.action:'invalid');trace.log('request','start');
  const mayReviewQuantity=(a:typeof access)=>a.permissions.components!=='hidden'&&a.permissions.draft_quotes!=='hidden';
  const quantity=mayReviewQuantity(access);
  const result=await executeAssistantInterview(owner,host,command,async()=>{
   const current=await freshAccess(client,access,'p3');
   if(!current.phases.p1||current.permissions.settings!=='edit'||quantity&&!mayReviewQuantity(current))
    throw new AssistantV2Error('forbidden','Interview settings access changed.',403);
  },quantity);
  trace.log('complete','ok');const response=reply(result);if(trace.ref)response.headers.set('X-QC-Support-Ref',trace.ref);return response;
 }catch(e){trace?.log('execute','error',e);const response=e instanceof AssistantV2Error?failure(e):reply({error:e instanceof Error&&e.name==='ContractError'?e.message:'Interview unavailable or changed. Refresh saved progress before retrying.'},409);if(trace?.ref)response.headers.set('X-QC-Support-Ref',trace.ref);return response;}
}
