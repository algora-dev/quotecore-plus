import 'server-only';
import type {SupabaseClient} from '@supabase/supabase-js';
import {createSupabaseServerClient} from '../../supabase/server';
import {batchClient} from '../../smart-assistant/v2/database';
import {parseAccess, type Access, type Phase} from '../../smart-assistant/v2/contracts';
import {rpcError} from '../../smart-assistant/v2/runtime.server';

/** Intelligence reuses the native permission authority, including its explicit
 * rollout/entitlement decisions. The unrelated Smart Assistant UI switch is
 * deliberately not a prerequisite for an already-authorized Intelligence job.
 * This does not synthesize phases or grant permissions. */
async function readNativeAccess(client:SupabaseClient):Promise<Access>{
  const {data,error}=await batchClient(client).rpc('sa_v2_runtime',{});
  if(error)throw rpcError(error);
  const access=parseAccess(data);
  if(!access)throw Error('Native estimating permissions could not be read.');
  return access;
}
export async function requestIntelligenceNativeAccess(phase:Phase='p3'){
  const client=await createSupabaseServerClient();
  const {data:{user},error}=await client.auth.getUser();
  if(error||!user||user.is_anonymous)throw Error('Sign in again to continue estimating.');
  const access=await readNativeAccess(client);
  if(access.userId!==user.id||!access.phases[phase])throw Error('Native estimating permission is not enabled for this account.');
  return {client,access};
}
export async function freshIntelligenceNativeAccess(client:SupabaseClient,previous:Access,phase:Phase='p3'){
  const next=await readNativeAccess(client);
  if(next.userId!==previous.userId||next.companyId!==previous.companyId||next.permissionRevision!==previous.permissionRevision||!next.phases[phase])throw Error('Estimating access changed. Reload the current review.');
  return next;
}
