import {canonicalJson,digest} from '../policy/approval';
import {ensure,record} from '../contracts/validation';
import type {BusinessMemoryView,QuotePreference} from './business-memory';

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
export type QuotePreferenceApplication={defaults:NativeQuoteDefaults;issues:string[];memoryRevision:string;templateRevision:string|null;preference:QuotePreference|null};
/** Absence, revocation or a conflicting preference leaves native defaults in
 * place. Preferences are applied once at creation, never over manual edits. */
export function resolveQuotePreferences(memory:BusinessMemoryView,companyId:string,templates:readonly QuoteTemplate[]):QuotePreferenceApplication{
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
 return {defaults,issues,memoryRevision:memory.revision,templateRevision,preference};
}
export function quotePreferenceReceipt(value:QuotePreferenceApplication){return digest({memory:value.memoryRevision,defaults:value.defaults,template:value.templateRevision,preference:value.preference});}
export function sameQuotePreferenceApplication(a:QuotePreferenceApplication,b:QuotePreferenceApplication){return canonicalJson(a)===canonicalJson(b);}
