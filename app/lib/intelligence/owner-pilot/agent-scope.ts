/** Explicit owner scope decisions over the existing native candidate.
 * No measurement, product, company preference or quotation approval is inferred.
 * The dispatcher supplies the authenticated actor and current job CAS. */
import type {State} from './core';
import {currentAgent} from './estimating-agent';
import {currentSourceHash,sourceHasRunningOperation} from './job-sources';
import {agentCandidateRoof} from '../roofing/agent-candidate';
import {agentGeometryFingerprint} from '../roofing/agent-review';
import {appendScopeDecision,ROOF_REQUIREMENTS,type ScopeDecision} from '../roofing/requirements';
import {requestedRequirements} from '../roofing/intake-scope';
import {choice,ensure,hash,id,integer,list,record,text,unique} from '../contracts/validation';

/** Prices and scope history use the native geometry binding, not the coarse
 * display-only proposal identity. Incomplete source evidence remains visible;
 * it cannot use the strict scope mutation below until its binding is available. */
export function agentScopeCandidateRoof(s:State){
 const roof=agentCandidateRoof(s);if(!roof)return null;
 try{return {...roof,inputFingerprint:agentGeometryFingerprint(s)};}
 catch{return roof;}
}

export function prepareAgentScopeDecisions(s:State,revision:number,raw:unknown,actor:string,at:string):ScopeDecision[]{
 const a=currentAgent(s);integer(revision,'current scope job revision',1);
 ensure(a&&a.revision===revision&&!sourceHasRunningOperation(s),'current idle agent scope revision');
 ensure(!s.pdfEvidence?.selection&&!s.pdfEvidence?.planReview&&!s.pdfEvidence?.reconstruction&&(!s.roofCostReview||!!s.agentRoofReview),'scope uses the current Intelligence candidate');
 ensure(!s.jobSources||s.jobSources.activeId!==null&&s.jobSources.activeId===s.jobSources.primaryId,'scope uses the selected measurement source');
 const r=record(raw,'owner scope decision',['sourceHash','fingerprint','requirements','applicability','reason','approved']);
 ensure(r.approved===true,'explicit owner scope confirmation');
 const sourceHash=hash(r.sourceHash,'scope source hash'),fingerprint=hash(r.fingerprint,'scope geometry fingerprint');
 ensure(sourceHash===currentSourceHash(s)&&sourceHash===a.sourceHash,'current scope source');
 const candidate=agentCandidateRoof(s);ensure(candidate&&candidate.sourceHash===sourceHash,'current native scope candidate');
 ensure(fingerprint===agentGeometryFingerprint(s),'scope measurements changed; review the current candidate');
 const requirements=list(r.requirements,'scope requirements',value=>id(value,'scope requirement'),ROOF_REQUIREMENTS.length);
 unique(requirements,value=>value,'unique scope requirements');ensure(requirements.length>0,'select scope items');
 const requested=requestedRequirements(s.scope);
 ensure(requirements.every(value=>requested.has(value)&&ROOF_REQUIREMENTS.some(item=>item[0]===value)),'scope decisions must use current requested requirements');
 const applicability=choice(r.applicability,'scope applicability',['applicable','excluded','unknown'] as const),reason=text(r.reason,'scope reason',500).trim();
 id(actor,'authenticated scope actor');text(at,'scope decision time',40);ensure(Number.isFinite(Date.parse(at)),'scope decision time');
 const roof={...candidate,inputFingerprint:fingerprint};let history=[...(s.roofScopeHistory??[])];
 for(const requirement of requirements)history=appendScopeDecision(roof,history,{requirement,applicability,reason,fingerprint,approved:true},actor,revision,at);
 return history;
}
