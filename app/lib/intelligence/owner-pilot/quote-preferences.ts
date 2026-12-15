import {canonicalJson,digest} from '../policy/approval';
import {ensure,record} from '../contracts/validation';
import {BUSINESS_PREFERENCE_PREFIX,QUANTITY_COLUMN_SUBJECT,PROFILE_PRICES_PREFIX,type BusinessMemoryView,type QuotePreference,type QuantityColumnReceipt,type ProfileLinePricesReceipt} from './business-memory';
import {coveringProfileEvidence,type ProfileFamily} from '../roofing/component-vocabulary';
import {requestedRequirements} from '../roofing/intake-scope';
import type {State} from './core';
import type {PlanSelectionBasis} from './native-workspace';

/** These are the fields the existing customer quote editor actually supports.
 * Native fields named “margin” multiply cost by (1 + percent / 100). */
export type NativeQuotePresentation={show_quantity_column?:boolean;hide_line_prices?:boolean;hide_totals?:boolean};
export type NativeQuoteDefaults=NativeQuotePresentation&{
 material_margin_percent?:number;material_margin_enabled?:boolean;
 labor_margin_percent?:number;labor_margin_enabled?:boolean;
 cq_company_name?:string|null;cq_company_address?:string|null;cq_company_phone?:string|null;
 cq_company_email?:string|null;cq_company_logo_url?:string|null;cq_footer_text?:string|null;
};
export const QUOTE_TEMPLATE_COLUMNS='id,company_id,name,company_name,company_address,company_phone,company_email,company_logo_url,footer_text';
export type QuoteTemplate={id:string;company_id:string;name:string;company_name:string|null;company_address:string|null;company_phone:string|null;company_email:string|null;company_logo_url:string|null;footer_text:string|null};
export function quoteTemplateRevision(template:QuoteTemplate){
 return digest(Object.fromEntries(QUOTE_TEMPLATE_COLUMNS.split(',').map(k=>[k,(template as unknown as Record<string,unknown>)[k]??null])));
}
/** Stamp the current native template snapshot at explicit preference approval.
 * Client-provided revision data never becomes the approved snapshot. */
export function bindQuoteTemplatePreference(raw:unknown,templates:readonly QuoteTemplate[]):unknown{
 const value=record(raw,'quote preference',['kind','templateId','templateRevision','sectionOrder','presentation','pricing']);
 if(value.kind!=='quote')return raw;
 if(value.templateId==null)return {...value,templateId:null,templateRevision:null};
 const template=templates.find(t=>t.id===value.templateId);ensure(template,'current company presentation template required');
 return {...value,templateRevision:quoteTemplateRevision(template)};
}
export function nativeMarkupPercent(basis:'markup-on-cost'|'gross-margin',percent:number){
 // The native quote columns have 0..100 constraints. A 50% gross margin is
 // exactly 100% markup; accepting larger values would fail native creation.
 ensure(Number.isFinite(percent)&&percent>=0&&(basis==='gross-margin'?percent<=50:percent<=100),'quote price adjustment');
 const markup=basis==='gross-margin'?percent/(100-percent)*100:percent;
 return Math.round(markup*1e6)/1e6;
}
export type QuoteProfileScope={profileFamily:ProfileFamily;sourceDigest:string};
export type QuotePreferenceApplication={defaults:NativeQuoteDefaults;issues:string[];memoryRevision:string;templateRevision:string|null;preference:QuotePreference|null;quantityColumn?:QuantityColumnReceipt;profile?:QuoteProfileScope;linePriceRule?:ProfileLinePricesReceipt};

/** Only the selected primary PDF and its own covering evidence can identify
 * the job. Never infer a profile from a customer name, title or other page. */
export function quoteProfileScope(state:State,selection?:PlanSelectionBasis):QuoteProfileScope|null{
 const source=state.source,files=state.jobSources,page=state.pdfNativePage??state.plan?.page;
 if(!source||source.kind==='image'||state.structured||state.archivedAt||!page||selection?.sourceKind!=='pdf'||
  selection.sourceHash!==source.hash||selection.page!==page||!state.scope||!requestedRequirements(state.scope).has('covering'))return null;
 if(files&&(files.activeId!==files.primaryId||!files.files.some(f=>f.id===files.primaryId&&f.status==='ready'&&
  f.kind==='pdf'&&!f.excluded&&f.hash===source.hash)))return null;
 const profileFamily=coveringProfileEvidence(state);
 if(!profileFamily||profileFamily==='ambiguous')return null;
 const agent=state.estimatingAgent,prepared=agent?.prepared,product=prepared?.sheetProduct;
 if(agent&&(agent.sourceHash!==source.hash||agent.page!==null&&agent.page!==page))return null;
 if(prepared?.requirements?.some(r=>r.id==='covering'&&r.applicability==='excluded'))return null;
 if(prepared?.estimate?.lines?.some(l=>l.requirement==='covering'&&
   (product?.componentId!==l.componentId||product?.componentRevision!==l.componentRevision)))return null;
 if(product&&product.family!==profileFamily)return null;
 const sourceDigest=digest({version:1,profileFamily,page,source:source.hash,file:files?.primaryId??null});
 return {profileFamily,sourceDigest};
}

/** A specific learned setting can fill a gap only. Preserve the existing
 * quote preference and its conflict handling, including an explicit Show. */
export function profilePriceStatus(memory:BusinessMemoryView,family:ProfileFamily){
 const current=memory.preferences.profileLinePrices?.find(p=>p.profileFamily===family);
 const conflict=memory.companyShowLinePrices==='conflict'||memory.conflicts.some(c=>c.subject===PROFILE_PRICES_PREFIX+family||c.subject===BUSINESS_PREFERENCE_PREFIX+'quote');
 const explicit=memory.preferences.quote?.presentation?.showLinePrices!==undefined||typeof memory.companyShowLinePrices==='boolean';
 return {current,conflict,explicit,active:conflict||explicit?undefined:current};
}

/** Same rule resolution for interview readback and new native workspaces. */
export function quantityColumnStatus(memory:BusinessMemoryView){
 const quoteSubject=BUSINESS_PREFERENCE_PREFIX+'quote';
 const own=memory.records.find(m=>m.subject===quoteSubject)?.scope.kind==='user';
 const prior=own?memory.preferences.quote?.presentation?.showQuantities:undefined;
 const rule=memory.preferences.quantityColumn;
 const conflict=memory.conflicts.some(c=>c.subject===QUANTITY_COLUMN_SUBJECT||c.subject===quoteSubject)
  ||!!rule&&prior!==undefined&&prior!==rule.showQuantities;
 return {active:conflict?null:rule??null,conflict,personalQuoteSetting:prior!==undefined};
}
/** Absence, revocation or a conflicting preference leaves native defaults in
 * place. Preferences are applied once at creation, never over manual edits. */
export function resolveQuotePreferences(memory:BusinessMemoryView,companyId:string,templates:readonly QuoteTemplate[],profile?:QuoteProfileScope|null):QuotePreferenceApplication{
 const preference=memory.preferences.quote,defaults:NativeQuoteDefaults={},issues:string[]=[];
 if(memory.conflicts.some(c=>c.subject==='qc.business.preference.v1.quote'))issues.push('Saved quote preferences disagree. Native defaults are used; choose the intended presentation in the quote editor.');
 let templateRevision:string|null=null;
 if(preference){
  const p=preference.presentation;
  if(p?.showQuantities!==undefined)defaults.show_quantity_column=p.showQuantities;
  if(p?.showLinePrices!==undefined)defaults.hide_line_prices=!p.showLinePrices;
  if(p?.showTotals!==undefined)defaults.hide_totals=!p.showTotals;
  const pricing=preference.pricing;
  if(pricing){
   if(pricing.materialPercent!==null){defaults.material_margin_percent=nativeMarkupPercent(pricing.basis,pricing.materialPercent);defaults.material_margin_enabled=pricing.materialPercent>0;}
   if(pricing.labourPercent!==null){defaults.labor_margin_percent=nativeMarkupPercent(pricing.basis,pricing.labourPercent);defaults.labor_margin_enabled=pricing.labourPercent>0;}
  }
  if(preference.templateId){
   const template=templates.find(t=>t.id===preference.templateId&&t.company_id===companyId);
   if(!template||!preference.templateRevision||quoteTemplateRevision(template)!==preference.templateRevision){
    issues.push('The remembered presentation template is missing or changed. Native branding is retained; choose and remember the current template in business preferences.');
   }else{
    templateRevision=preference.templateRevision;
    Object.assign(defaults,{cq_company_name:template.company_name,cq_company_address:template.company_address,cq_company_phone:template.company_phone,cq_company_email:template.company_email,cq_company_logo_url:template.company_logo_url,cq_footer_text:template.footer_text});
   }
  }
 }
 const {active,conflict}=quantityColumnStatus(memory);
 if(active)defaults.show_quantity_column=active.showQuantities;
 if(conflict&&(memory.preferences.quantityColumn||memory.conflicts.some(c=>c.subject===QUANTITY_COLUMN_SUBJECT))){
  delete defaults.show_quantity_column;
  issues.push('Quantity column preferences disagree. Check the customer quote and resolve your saved preferences.');
 }
 const result:QuotePreferenceApplication={defaults,issues,memoryRevision:memory.revision,templateRevision,preference,...(active?{quantityColumn:active}:{})};
 if(profile){
  const prices=profilePriceStatus(memory,profile.profileFamily);
  if(typeof memory.companyShowLinePrices==='boolean')defaults.hide_line_prices??=!memory.companyShowLinePrices;
  if(memory.companyShowLinePrices==='conflict'||memory.conflicts.some(c=>c.subject===PROFILE_PRICES_PREFIX+profile.profileFamily))
   issues.push('Saved line price preferences disagree. Check line prices in the customer quote.');
  if(!prices.conflict){
   // Stamp the native FALSE default explicitly in this creation transaction.
   // Never interpret a missing field on an older workspace as a known value.
   result.profile=profile;
   defaults.hide_line_prices??=!!prices.active;
   if(prices.active)result.linePriceRule=prices.active;
  }
 }
 return result;
}
export function quotePreferenceReceipt(value:QuotePreferenceApplication){return digest({memory:value.memoryRevision,defaults:value.defaults,template:value.templateRevision,preference:value.preference,...(value.quantityColumn?{quantityColumn:value.quantityColumn}:{}),...(value.profile?{profile:value.profile}:{}),...(value.linePriceRule?{linePriceRule:value.linePriceRule}:{})});}
export function sameQuotePreferenceApplication(a:QuotePreferenceApplication,b:QuotePreferenceApplication){return canonicalJson(a)===canonicalJson(b);}
