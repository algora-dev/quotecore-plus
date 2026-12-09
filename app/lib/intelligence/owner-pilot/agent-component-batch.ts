/** One reasoning decision can resolve several native product choices. This module
 * validates identity and scope only; native preparation still owns every price. */
import type {AgentComponentOption,AgentComponentSelection} from './estimating-agent';
import {ROOF_REQUIREMENTS} from '../roofing/requirements';

export const COMPONENT_BATCH_LIMIT=ROOF_REQUIREMENTS.length;
export type ComponentBatch={reason:string;selections:AgentComponentSelection[]};
const text=(raw:unknown,label:string)=>{
 if(typeof raw!=='string'||!raw.trim()||raw.length>500||/[\u0000-\u001f]/.test(raw))throw Error(`Invalid ${label}`);
 return raw.trim();
};
const object=(raw:unknown)=>{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Invalid component decision');
 return raw as Record<string,unknown>;
};

/** Exact failed/stale attempts are omitted, while a different product or revision
 * for that requirement stays available. Existing choices are never overwritten
 * merely because they were absent from a new batch. */
export function currentComponentBatchOptions(options:readonly AgentComponentOption[],selected:readonly AgentComponentSelection[]=[]):AgentComponentOption[]{
 if(options.length>COMPONENT_BATCH_LIMIT||new Set(options.map(o=>o.requirement)).size!==options.length)throw Error('Native component options exceed their supported scope');
 return options.map(o=>({...o,items:o.items.filter(i=>!selected.some(s=>s.requirement===o.requirement&&s.libraryId===i.id&&s.libraryRevision===i.revision))})).filter(o=>o.items.length>0);
}

export function componentBatchFunction(options:readonly AgentComponentOption[],selected:readonly AgentComponentSelection[]=[]){
 const current=currentComponentBatchOptions(options,selected);
 if(!current.length)return null;
 return {type:'function' as const,name:'choose_components',strict:true,
  description:'Select the current compatible company products supported by source evidence or approved preferences in one batch. Leave unresolved requirements out. Native tools revalidate every selection and calculate all quantities and prices.',
  parameters:{type:'object',additionalProperties:false,required:['reason','selections'],properties:{
   reason:{type:'string',description:'Brief evidence-based explanation of this batch, without private quotations.'},
   selections:{type:'array',minItems:1,maxItems:Math.min(COMPONENT_BATCH_LIMIT,current.length),items:{anyOf:current.map(o=>({type:'object',additionalProperties:false,required:['requirement','libraryId','libraryRevision','reason'],properties:{
    requirement:{type:'string',enum:[o.requirement]},libraryId:{type:'string',enum:[...new Set(o.items.map(i=>i.id))]},libraryRevision:{type:'string',enum:[...new Set(o.items.map(i=>i.revision))]},reason:{type:'string',description:'Why this product matches this requirement and the current source or approved preference.'}
   }}))}}
  }}
 };
}

/** All-or-nothing validation before the caller saves any choice. No partial
 * acceptance of a malformed batch and no invented products, revisions or rates. */
export function validateComponentBatch(options:readonly AgentComponentOption[],selected:readonly AgentComponentSelection[],raw:unknown):ComponentBatch{
 const r=object(raw);
 if(Object.keys(r).some(k=>k!=='reason'&&k!=='selections'))throw Error('Unexpected component batch arguments');
 const reason=text(r.reason,'component batch reason'),current=currentComponentBatchOptions(options,selected);
 if(!Array.isArray(r.selections)||!r.selections.length||r.selections.length>COMPONENT_BATCH_LIMIT||r.selections.length>current.length)throw Error('Invalid component batch size');
 const seen=new Set<string>();
 const selections=r.selections.map(value=>{
  const item=object(value);
  if(Object.keys(item).some(k=>!['requirement','libraryId','libraryRevision','reason'].includes(k)))throw Error('Unexpected component selection arguments');
  const option=current.find(o=>o.requirement===item.requirement);
  const product=option?.items.find(i=>i.id===item.libraryId&&i.revision===item.libraryRevision);
  if(!option||!product||seen.has(option.requirement))throw Error('Component is not a distinct current eligible native option');
  seen.add(option.requirement);
  return {requirement:option.requirement,libraryId:product.id,libraryRevision:product.revision,reason:text(item.reason,'component selection reason')};
 });
 mergeComponentBatch(selected,selections);
 return {reason,selections};
}

/** Called after validation. It also rejects conflicting saved state so a batch
 * cannot duplicate one component under multiple pricing requirements. */
export function mergeComponentBatch(selected:readonly AgentComponentSelection[],batch:readonly AgentComponentSelection[]):AgentComponentSelection[]{
 if(batch.length>COMPONENT_BATCH_LIMIT||new Set(batch.map(s=>s.requirement)).size!==batch.length)throw Error('Duplicate component requirement');
 const replaced=new Set(batch.map(s=>s.requirement));
 const merged=[...selected.filter(s=>!replaced.has(s.requirement)),...batch];
 if(merged.length>COMPONENT_BATCH_LIMIT||new Set(merged.map(s=>s.requirement)).size!==merged.length||new Set(merged.map(s=>s.libraryId)).size!==merged.length)throw Error('Component would be duplicated across requirements');
 return merged.map(s=>({...s}));
}
