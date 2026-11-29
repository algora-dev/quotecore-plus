import 'server-only';
import type {SupabaseClient} from '@supabase/supabase-js';
import type {Access} from '../v2/contracts';
import {freshAccess} from '../v2/runtime.server';
import {requireEdits} from '../v2/actions.server';
import {WORKFLOW_SECTIONS} from './contracts';
import {readAssistantLibraryCatalog} from './service.server';
import {readWorkflowEpoch} from '../workflow-controller/configuration.server';
import {parseScope,sameScope,type JobScope} from '../../intelligence/contracts/evidence';
import {ensure,hash} from '../../intelligence/contracts/validation';
import {digest} from '../../intelligence/policy/approval';
import {type ReviewHost,type ReviewInputs} from '../../intelligence/quantities/unified-review';
/** Server-only integration seam. The authenticated request supplies `client` and
 * `access`, NEVER a browser payload. The installer must supply an independent
 * job authorization check and a complete authorized setup inventory (including
 * unmapped rows). No admin client, database migration or fallback. The external
 * revision covers every reviewed sidecar, setup, rule, source, ledger and alias.
 * Native epoch covers the existing workflow rows only; installer must confirm
 * that all relevant catalogue changes advance it before enabling this seam. */
export function createUnifiedNativeHost(client:SupabaseClient,access:Access,scope:JobScope,dependencies:{
 assertJobAuthorized:(client:SupabaseClient,access:Access,scope:JobScope)=>Promise<void>;
 readReviewedStamp:(scope:JobScope)=>Promise<string>;
 readReviewedInputs:(scope:JobScope)=>Promise<Omit<ReviewInputs,'packet'>>;
}):ReviewHost{
 const bound=parseScope(scope);ensure(bound.companyId===access.companyId,'company scope');
 const guard=async(s:JobScope)=>{ensure(sameScope(bound,parseScope(s)),'job scope');const a=await freshAccess(client,access,'p4');requireEdits(a,WORKFLOW_SECTIONS);await dependencies.assertJobAuthorized(client,a,s);return a;};
 return {
  assertAuthorized:async s=>{await guard(s);},
  readStamp:async s=>{const a=await guard(s);const nativeEpoch=await readWorkflowEpoch(client,a.companyId);const reviewed=hash(await dependencies.readReviewedStamp(s),'reviewed revision stamp');return digest({scope:bound,user:a.userId,permissionRevision:a.permissionRevision,nativeEpoch,reviewed});},
  readInputs:async s=>{const a=await guard(s);const before=await readWorkflowEpoch(client,a.companyId);const rows=await readAssistantLibraryCatalog(client,a);const inputs=await dependencies.readReviewedInputs(s);ensure(await readWorkflowEpoch(client,a.companyId)===before,'native catalogue changed during read');await guard(s);return {...inputs,packet:{scope:bound,epoch:String(before),complete:true,rows}};},
 };
}
