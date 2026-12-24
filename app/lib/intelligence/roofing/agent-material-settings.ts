/** Browser/server-safe stock contract. Business preferences and job settings use
 * the same parser; neither can smuggle quantities or enable unconfirmed rules. */
import {validStraightRunPolicy} from '../../takeoff/offcuts/core/straightRuns';
import type {Profile,StraightRunPolicy} from '../../takeoff/offcuts/core/types';
import {record,ensure,hash,text,finite,choice} from '../contracts/validation';
import {isUuid} from '../../smart-assistant/v2/contracts';

export const MATERIAL_ADAPTER_VERSION='qc.agent-material.v6';
export const SPLIT_FACE_SHAPE_VERSION=4;
export type AgentMaterialSettings={version:1;sourceHash:string;componentId:string;componentRevision:string;profile:Profile;stockMode:'bank-first'|'per-lane';straightRuns?:StraightRunPolicy;confirmed:true};
export type AgentStockProfile=Pick<AgentMaterialSettings,'profile'|'stockMode'|'straightRuns'>;

export function parseAgentMaterialSettings(raw:unknown):AgentMaterialSettings{
 const r=record(raw,'material planning settings',['version','sourceHash','componentId','componentRevision','profile','stockMode','straightRuns','confirmed']);
 ensure(r.version===1&&r.confirmed===true&&isUuid(r.componentId),'Confirm the selected company component and its sheet rules.');
 const p=record(r.profile,'sheet profile',['id','coverMm','leftLapMm','rightLapMm','cutGapMm','endAllowanceMm','maxLengthMm','lengthIncrementMm','allowEndForEnd','rulesConfirmed']);
 ensure(p.rulesConfirmed===true&&typeof p.allowEndForEnd==='boolean','Confirm the product reuse and stock rules.');
 const profile:Profile={id:text(p.id,'profile identity',160),coverMm:finite(p.coverMm,'effective sheet cover',100,3000),leftLapMm:finite(p.leftLapMm,'left side allowance',0,300),rightLapMm:finite(p.rightLapMm,'right side allowance',0,300),cutGapMm:finite(p.cutGapMm,'cut clearance',0,100),endAllowanceMm:finite(p.endAllowanceMm,'end allowance',0,500),maxLengthMm:finite(p.maxLengthMm,'maximum stock length',100,30000),lengthIncrementMm:finite(p.lengthIncrementMm,'stock length increment',1,100),allowEndForEnd:p.allowEndForEnd,rulesConfirmed:true};
 ensure(profile.lengthIncrementMm<=profile.maxLengthMm,'Stock increment exceeds maximum sheet length.');
 let straightRuns:AgentMaterialSettings['straightRuns'];
 if(r.straightRuns!==undefined){ensure(validStraightRunPolicy(r.straightRuns),'Choose longest in each straight section or individual exact lengths.');straightRuns=structuredClone(r.straightRuns);}
 return {version:1,sourceHash:hash(r.sourceHash,'material source'),componentId:String(r.componentId),componentRevision:hash(r.componentRevision,'material component revision'),profile,stockMode:choice(r.stockMode,'stock method',['bank-first','per-lane'] as const),...(straightRuns?{straightRuns}:{}),confirmed:true};
}
