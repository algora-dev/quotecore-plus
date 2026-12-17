import {ownerPilotEnabled} from './access';

export type IntelligenceRequestBudget={used:number;cap:number|null};

export function intelligenceRequestCap(company:string,host:string,env:Record<string,string|undefined>=process.env){
 if(env.QC_INTELLIGENCE_UNCAPPED_TESTING==='true'&&host.toLowerCase()==='quotecore-plus-intelligence.vercel.app'
  &&ownerPilotEnabled(company,host,env))return null;
 const cap=Number(env.QC_INTELLIGENCE_OWNER_MAX_CALLS??'8');
 if(!Number.isInteger(cap)||cap<1||cap>20)throw Error('Pilot request limit must be 1–20');
 return cap;
}

export function intelligenceAllowanceExhausted({used,cap}:IntelligenceRequestBudget){
 return cap!==null&&used>=cap;
}
