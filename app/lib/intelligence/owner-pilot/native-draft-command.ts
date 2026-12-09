/** Browser-safe command adapter shared by both retained AgentNativeDraft
 * entry points. Only source-bound operations carry a source field. */
import {choice,ensure,hash,integer,record} from '../contracts/validation';

export type NativeDraftAction='roof-cost-agent-preview'|'roof-cost-read-reviewed'|'roof-cost-complete'|'native-workspace-open';
export type NativeDraftFields={fingerprint?:string;approved?:true};
type Context={id:string;revision:number;source:unknown};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function nativeDraftCommand(context:Context,action:NativeDraftAction,fields:NativeDraftFields={}):Record<string,unknown>{
 ensure(uuid.test(context.id),'Current native draft job identity required');
 const revision=integer(context.revision,'native draft revision',1);
 const type=choice(action,'native draft operation',['roof-cost-agent-preview','roof-cost-read-reviewed','roof-cost-complete','native-workspace-open'] as const);
 const extra=record(fields,'native draft command fields',type==='roof-cost-complete'?['fingerprint','approved']:[]);
 const base={action:type,id:context.id,revision};
 if(type==='roof-cost-agent-preview'||type==='native-workspace-open')return base;
 const source=choice(context.source,'native draft source',['pdf','model','scan'] as const);
 if(type==='roof-cost-read-reviewed')return {...base,source};
 ensure(Object.keys(extra).length===2&&extra.approved===true,'Explicit current quotation confirmation required');
 return {...base,source,fingerprint:hash(extra.fingerprint,'native quotation fingerprint'),approved:true};
}
