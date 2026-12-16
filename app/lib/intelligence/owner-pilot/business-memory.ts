/** QC018: current approved business knowledge over the existing owner rule store.
 * This is retrieval and typed preferences, not a second memory database or model
 * training store. Callers still authorize the actor before every read/write.
 */
import type {SupabaseClient} from '@supabase/supabase-js';
import {activeMemory,parseMemory,type MemoryRecord} from '../contracts/memory';
import {ensure,record,choice,id,hash,list,unique,text,integer} from '../contracts/validation';
import {canonicalJson,digest} from '../policy/approval';
import type {RuleRow} from './company-defaults';
import type {State} from './core';
import {parseDrainageRule,type DrainageRule,type JobDrainageRule} from './drainage-rule';
import {ROOF_REQUIREMENTS,type RequirementId} from '../roofing/requirements';
import type {ProfileFamily} from '../roofing/component-vocabulary';
import {parseAgentMaterialSettings,type AgentMaterialSettings,type AgentStockProfile} from '../roofing/agent-material-settings';

export const BUSINESS_PREFERENCE_PREFIX='qc.business.preference.v1.';
export const QUANTITY_COLUMN_SUBJECT=BUSINESS_PREFERENCE_PREFIX+'quantity-column';
export const PROFILE_PRICES_PREFIX=BUSINESS_PREFERENCE_PREFIX+'profile-line-prices.';
export const nativeQuoteStatuses=['draft','confirmed','sent','accepted','declined','expired','archived'] as const;
/** Approved observation from a reviewed native revision. This narrow rule can
 * suppress line prices only. It never authorizes showing confidential prices. */
export type ProfileLinePricesPreference={
 kind:'profile-line-prices';profileFamily:ProfileFamily;trigger:'new-intelligence-quote';consumer:'hide_line_prices';
 beforeHidden:false;hideLinePrices:true;jobId:string;quoteId:string;createdRevision:number;jobRevision:number;
 quoteUpdatedAt:string;status:typeof nativeQuoteStatuses[number];sourceDigest:string;
};
export type ProfileLinePricesReceipt={
 profileFamily:ProfileFamily;ruleId:string;version:number;scope:'user';approvedAtMs:number;sourceDigest:string;
};
/** A narrow user override. Never copy a company template, markup or other
 * presentation flags into the interview answer or this rule. */
export type QuantityColumnPreference={
 kind:'quantity-column';showQuantities:boolean;trigger:'new-intelligence-quote';
 consumer:'show_quantity_column';answerRevision:number;profileRevision:number;sourceDigest:string;
};
export type QuantityColumnReceipt=QuantityColumnPreference&{
 ruleId:string;version:number;scope:'user';ownerId:string;approvedAtMs:number;
};
export const isBusinessPreference=(subject:string)=>subject.trim().normalize('NFKC').toLowerCase().startsWith(BUSINESS_PREFERENCE_PREFIX);
export type MemoryContext={companyId:string;userId:string;nowMs:number;quoteId?:string};
const requirementIds=ROOF_REQUIREMENTS.map(([key])=>key);
const families=['trapezoidal','corrugated','standing-seam','membrane','tile','shingle'] as const;
export type ComponentPreference={kind:'component';requirement:RequirementId;libraryId:string;libraryRevision:string;collectionId:string;collectionRevision:string;currency:string;profileFamily:ProfileFamily|null};
export type QuotePreference={kind:'quote';templateId:string|null;sectionOrder:RequirementId[];templateRevision?:string|null;presentation?:{showQuantities?:boolean;showLinePrices?:boolean;showTotals?:boolean};pricing?:{basis:'markup-on-cost'|'gross-margin';materialPercent:number|null;labourPercent:number|null}};
export const quoteFollowupEvents=['quote_accepted','quote_declined','quote_revision_requested','quote_viewed','quote_sent'] as const;
/** Remembered instructions only. No scheduler or send action consumes these
 * records until the owner separately enables that future execution feature. */
export type FollowupPreference={kind:'followup';key:string;title:string;event:typeof quoteFollowupEvents[number];afterDays:number;requireNoResponse:boolean;guidance:string;mode:'remember-only'};
export const checklistCategories=['usual-item','work-method','watch-out','missed-scope'] as const;
export type ChecklistPreference={kind:'checklist';key:string;category:typeof checklistCategories[number];title:string;guidance:string;requirement:RequirementId|null;profileFamily:ProfileFamily|null};
export type StockPreference=AgentStockProfile&{kind:'stock';libraryId:string;libraryRevision:string};
export type BusinessPreference=DrainageRule|ComponentPreference|QuotePreference|ChecklistPreference|StockPreference|FollowupPreference|QuantityColumnPreference|ProfileLinePricesPreference;
const uuid=(value:unknown,field:string)=>{const parsed=id(value,field);ensure(/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(parsed),field);return parsed;};

export function parseBusinessPreference(raw:unknown):BusinessPreference{
 if(raw&&typeof raw==='object'&&'kind' in raw&&raw.kind==='drainage')return parseDrainageRule(raw);
 if(raw&&typeof raw==='object'&&'kind' in raw&&raw.kind==='profile-line-prices'){
  const q=record(raw,'reviewed line prices',['kind','profileFamily','trigger','consumer','beforeHidden','hideLinePrices',
   'jobId','quoteId','createdRevision','jobRevision','quoteUpdatedAt','status','sourceDigest']);
  ensure(q.beforeHidden===false&&q.hideLinePrices===true&&q.trigger==='new-intelligence-quote'&&q.consumer==='hide_line_prices','reviewed line price change');
  const jobRevision=integer(q.jobRevision,'reviewed job revision',1),quoteUpdatedAt=text(q.quoteUpdatedAt,'native quote revision',40);
  ensure(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/.test(quoteUpdatedAt)&&Number.isFinite(Date.parse(quoteUpdatedAt)),'native quote timestamp');
  return {kind:'profile-line-prices',profileFamily:choice(q.profileFamily,'roof profile',families),trigger:q.trigger,consumer:q.consumer,
   beforeHidden:false,hideLinePrices:true,jobId:uuid(q.jobId,'source job'),quoteId:uuid(q.quoteId,'source quote'),
   createdRevision:integer(q.createdRevision,'original job revision',1,jobRevision),jobRevision,quoteUpdatedAt,
   status:choice(q.status,'saved quote status',nativeQuoteStatuses),sourceDigest:hash(q.sourceDigest,'reviewed quote digest')};
 }
 if(raw&&typeof raw==='object'&&'kind' in raw&&raw.kind==='quantity-column'){
  const q=record(raw,'quantity column preference',['kind','showQuantities','trigger','consumer','answerRevision','profileRevision','sourceDigest']);
  ensure(typeof q.showQuantities==='boolean'&&q.trigger==='new-intelligence-quote'&&q.consumer==='show_quantity_column','quantity column settings');
  const profileRevision=integer(q.profileRevision,'interview revision',1);
  return {kind:'quantity-column',showQuantities:q.showQuantities,trigger:q.trigger,consumer:q.consumer,
   answerRevision:integer(q.answerRevision,'answer revision',1,profileRevision),profileRevision,
   sourceDigest:hash(q.sourceDigest,'interview source digest')};
 }
 const r=record(raw,'business preference',['kind','requirement','libraryId','libraryRevision','collectionId','collectionRevision','currency','profileFamily','templateId','templateRevision','sectionOrder','presentation','pricing','key','category','title','guidance','profile','stockMode','straightRuns','event','afterDays','requireNoResponse','mode']);
 if(r.kind==='followup'){
  ensure(Object.keys(r).every(k=>['kind','key','title','event','afterDays','requireNoResponse','guidance','mode'].includes(k)),'follow-up preference fields');
  const title=text(r.title,'follow-up title',120).trim(),guidance=text(r.guidance,'follow-up instruction',1000).trim();
  const key=r.key===undefined?'followup-'+digest({title:title.normalize('NFKC').toLowerCase()}).slice(0,24):text(r.key,'follow-up key',64);
  ensure(/^[a-z0-9][a-z0-9-]{0,63}$/.test(key)&&Number.isInteger(r.afterDays)&&Number(r.afterDays)>=0&&Number(r.afterDays)<=365&&typeof r.requireNoResponse==='boolean'&&r.mode==='remember-only','remembered follow-up settings');
  return {kind:'followup',key,title,event:choice(r.event,'native quote follow-up event',quoteFollowupEvents),afterDays:r.afterDays as number,requireNoResponse:r.requireNoResponse,guidance,mode:'remember-only'};
 }
 if(r.kind==='stock'){
  ensure(Object.keys(r).every(k=>['kind','libraryId','libraryRevision','profile','stockMode','straightRuns'].includes(k)),'stock preference fields');
  const libraryId=uuid(r.libraryId,'stock component'),libraryRevision=hash(r.libraryRevision,'stock component revision');
  const settings=parseAgentMaterialSettings({version:1,sourceHash:'0'.repeat(64),componentId:libraryId,componentRevision:libraryRevision,profile:r.profile,stockMode:r.stockMode,...(r.straightRuns===undefined?{}:{straightRuns:r.straightRuns}),confirmed:true});
  return {kind:'stock',libraryId,libraryRevision,profile:settings.profile,stockMode:settings.stockMode,...(settings.straightRuns?{straightRuns:settings.straightRuns}:{})};
 }
 if(r.kind==='checklist'){
  ensure(Object.keys(r).every(k=>['kind','key','category','title','guidance','requirement','profileFamily'].includes(k)),'business checklist fields');
  const title=text(r.title,'business checklist title',120).trim(),guidance=text(r.guidance,'business checklist guidance',1000).trim();
  const key=r.key===undefined?'check-'+digest({title:title.normalize('NFKC').toLowerCase()}).slice(0,24):text(r.key,'business checklist key',64);
  ensure(/^[a-z0-9][a-z0-9-]{0,63}$/.test(key),'business checklist key');
  const category=choice(r.category,'business checklist category',checklistCategories),requirement=r.requirement===null?null:choice(r.requirement,'business checklist requirement',requirementIds);
  ensure(!['usual-item','missed-scope'].includes(category)||requirement!==null,'usual or missed item requires a native roof requirement');
  return {kind:'checklist',key,category,title,guidance,requirement,profileFamily:r.profileFamily===null?null:choice(r.profileFamily,'business checklist profile',families)};
 }
 if(r.kind==='component'){
  ensure(Object.keys(r).every(k=>['kind','requirement','libraryId','libraryRevision','collectionId','collectionRevision','currency','profileFamily'].includes(k)),'component preference fields');
  ensure(typeof r.currency==='string'&&/^[A-Z]{3}$/.test(r.currency),'preference currency');
  return {kind:'component',requirement:choice(r.requirement,'preference requirement',requirementIds),libraryId:uuid(r.libraryId,'preference component'),libraryRevision:hash(r.libraryRevision,'preference component revision'),collectionId:uuid(r.collectionId,'preference collection'),collectionRevision:hash(r.collectionRevision,'preference collection revision'),currency:r.currency,profileFamily:r.profileFamily===null?null:choice(r.profileFamily,'preference profile',families)};
 }
 ensure(r.kind==='quote'&&Object.keys(r).every(k=>['kind','templateId','templateRevision','sectionOrder','presentation','pricing'].includes(k)),'quote preference fields');
 const sectionOrder=list(r.sectionOrder,'quote section order',v=>choice(v,'quote section',requirementIds),requirementIds.length);unique(sectionOrder,v=>v,'unique quote sections');
 const result:QuotePreference={kind:'quote',templateId:r.templateId===null?null:uuid(r.templateId,'quote template'),sectionOrder};
 if(r.templateRevision!==undefined){result.templateRevision=r.templateRevision===null?null:hash(r.templateRevision,'quote template revision');ensure(!!result.templateId||result.templateRevision===null,'quote template revision identity');}
 if(r.presentation!==undefined){const p=record(r.presentation,'native quote presentation',['showQuantities','showLinePrices','showTotals']);ensure(Object.values(p).every(v=>typeof v==='boolean'),'native quote presentation choices');result.presentation=p as NonNullable<QuotePreference['presentation']>;}
 if(r.pricing!==undefined){const p=record(r.pricing,'native quote price adjustment',['basis','materialPercent','labourPercent']);const basis=choice(p.basis,'quote adjustment basis',['markup-on-cost','gross-margin'] as const);for(const key of ['materialPercent','labourPercent'])ensure(p[key]===null||typeof p[key]==='number'&&Number.isFinite(p[key])&&Number(p[key])>=0&&(basis==='gross-margin'?Number(p[key])<=50:Number(p[key])<=100),'quote adjustment percent');result.pricing={basis,materialPercent:p.materialPercent as number|null,labourPercent:p.labourPercent as number|null};}
 return result;
}
export function businessPreferenceSubject(p:BusinessPreference){
 if(p.kind==='profile-line-prices')return PROFILE_PRICES_PREFIX+p.profileFamily;
 return BUSINESS_PREFERENCE_PREFIX+(p.kind==='quote'||p.kind==='quantity-column'||p.kind==='drainage'?p.kind:p.kind==='followup'?`followup.${p.key}`:p.kind==='checklist'?`checklist.${p.key}`:p.kind==='stock'?`stock.${p.libraryId}`:`component.${p.requirement}.${p.profileFamily??'any'}`);
}
/** Existing primary-key uniqueness supplies the approval slot, just as native
 * defaults/methods do. Two actors saving the same empty company slot race on
 * one ID; they cannot silently create two active conflicting preferences.
 */
export function businessPreferenceSlot(rows:readonly RuleRow[],company:string,user:string,raw:unknown,scope:'company'|'user'){
 const subject=businessPreferenceSubject(parseBusinessPreference(raw));
 const history=rows.filter(r=>r.record.scope.companyId===company&&r.record.subject===subject&&r.record.scope.kind===scope&&(scope==='company'||r.record.scope.kind==='user'&&r.record.scope.userId===user)).sort((a,b)=>a.record.id.localeCompare(b.record.id));
 const h=digest({namespace:BUSINESS_PREFERENCE_PREFIX,company,scope,user:scope==='user'?user:null,subject,history});
 return `${h.slice(0,8)}-${h.slice(8,12)}-4${h.slice(13,16)}-a${h.slice(17,20)}-${h.slice(20,32)}`;
}
/** Explicit owner save. Never called as a side effect of processing a document. */
export function makeBusinessPreference(company:string,user:string,ruleId:string,raw:unknown,scope:'company'|'user',now:number):MemoryRecord{
 const value=parseBusinessPreference(raw);
 ensure(value.kind!=='quantity-column'||scope==='user','personal quantity column scope');
 ensure(value.kind!=='profile-line-prices'||scope==='user','personal line price scope');
 const sourceIds=value.kind==='component'?[value.libraryId,value.collectionId]:value.kind==='stock'?[value.libraryId]:value.kind==='quote'&&value.templateId?[value.templateId]:[ruleId];
 if(value.kind==='quantity-column')sourceIds.push(value.sourceDigest);
 if(value.kind==='profile-line-prices')sourceIds.push(value.jobId,value.quoteId,value.sourceDigest);
 return parseMemory({id:ruleId,scope:scope==='company'?{kind:'company',companyId:company}:{kind:'user',companyId:company,userId:user},kind:'preference',subject:businessPreferenceSubject(value),content:canonicalJson(value),sourceIds,version:1,state:'active',approval:{actorId:user,version:1,atMs:now}});
}

/** Server-side scope filtering precedes parsing and prompt construction. Keyset
 * pages avoid Supabase's default response cap and revoked-history ceilings.
 * Full history is used for existing native defaults/method revision checks;
 * decisions use activeOnly so revoked records never crowd out current rules.
 */
export async function readVisibleBusinessRules(db:SupabaseClient,context:MemoryContext,options:{activeOnly?:boolean;subject?:string}={}):Promise<RuleRow[]>{
 uuid(context.companyId,'memory company');uuid(context.userId,'memory actor');
 const pageSize=200;
 const readScope=async(kind:'company'|'user')=>{
  const out:RuleRow[]=[];let cursor:string|undefined;
  for(;;){
   let q=db.from('intelligence_owner_rules').select('id,company_id,user_id,record,revoked_at').eq('company_id',context.companyId).eq('record->scope->>kind',kind).order('id',{ascending:true}).limit(pageSize);
   if(kind==='user')q=q.eq('record->scope->>userId',context.userId);
   if(options.activeOnly)q=q.is('revoked_at',null).eq('record->>state','active');
   if(options.subject!==undefined)q=q.eq('record->>subject',options.subject);
   if(cursor)q=q.gt('id',cursor);
   const {data,error}=await q;ensure(!error&&Array.isArray(data),'business memory read');
   if(!data.length)break;
   for(const row of data){
    const m=parseMemory(row.record);
    ensure(row.id===m.id&&row.company_id===context.companyId&&m.scope.companyId===context.companyId&&m.scope.kind===kind&&(kind==='company'||m.scope.kind==='user'&&m.scope.userId===context.userId&&row.user_id===context.userId),'business memory row scope');
    ensure(!options.activeOnly||row.revoked_at===null&&m.state==='active','business memory active query');
    ensure(options.subject===undefined||m.subject===options.subject,'business memory subject query');
    ensure(typeof row.id==='string'&&(!cursor||row.id>cursor),'business memory page order');
    out.push({record:m,revokedAt:row.revoked_at??null});cursor=row.id;
   }
   if(data.length<pageSize)break;
  }
  return out;
 };
 const pages=await Promise.all([readScope('company'),readScope('user')]);
 const all=pages.flat();unique(all,x=>x.record.id,'business memory identity');return all.sort((a,b)=>a.record.id.localeCompare(b.record.id));
}
export const readCurrentBusinessRules=(db:SupabaseClient,context:MemoryContext)=>readVisibleBusinessRules(db,context,{activeOnly:true});

export type MemoryConflict={subject:string;scope:'company'|'user'|'job';records:{id:string;version:number}[];reason:string};
export type BusinessMemoryView={records:MemoryRecord[];conflicts:MemoryConflict[];companyShowLinePrices?:boolean|'conflict';preferences:{components:ComponentPreference[];quote:QuotePreference|null;quantityColumn?:QuantityColumnReceipt;profileLinePrices?:ProfileLinePricesReceipt[];checklist:ChecklistPreference[];stock?:StockPreference[];followups?:FollowupPreference[];drainage?:JobDrainageRule};versions:string[];revision:string};
const subjectKey=(v:string)=>v.trim().normalize('NFKC').toLowerCase();
const scopePriority={company:0,user:1,job:2} as const;

/** Explicit job > personal > company preference precedence. Conflicting records
 * in the same scope require a choice; timestamps are not permission to override.
 * Measurements, prices and tool permissions are never supplied by these rules.
 */
export function prepareBusinessMemory(rows:readonly RuleRow[],context:MemoryContext):BusinessMemoryView{
 const current=rows.filter(r=>!r.revokedAt&&activeMemory(r.record,context)).map(r=>parseMemory(r.record));
 unique(current,r=>r.id,'current memory identity');
 const groups=new Map<string,MemoryRecord[]>();
 for(const m of current){const key=subjectKey(m.subject);groups.set(key,[...(groups.get(key)??[]),m]);}
 const records:MemoryRecord[]=[],conflicts:MemoryConflict[]=[];
 for(const [subject,group] of groups){
  const priority=Math.max(...group.map(m=>scopePriority[m.scope.kind]));
  const selected=group.filter(m=>scopePriority[m.scope.kind]===priority).sort((a,b)=>a.id.localeCompare(b.id));
  if(new Set(selected.map(m=>canonicalJson({kind:m.kind,content:m.content}))).size>1){conflicts.push({subject,scope:selected[0].scope.kind,records:selected.map(m=>({id:m.id,version:m.version})),reason:'Multiple approved values in the same scope; select one before using this preference.'});continue;}
  records.push(selected[0]);
 }
 records.sort((a,b)=>subjectKey(a.subject).localeCompare(subjectKey(b.subject))||a.id.localeCompare(b.id));conflicts.sort((a,b)=>a.subject.localeCompare(b.subject));
 const preferences:BusinessMemoryView['preferences']={components:[],quote:null,checklist:[]};
 for(const m of records.filter(m=>isBusinessPreference(m.subject))){
  const p=parseBusinessPreference(JSON.parse(m.content));ensure(m.kind==='preference'&&m.subject===businessPreferenceSubject(p),'typed business preference identity');
  if(p.kind==='component'){ensure(m.sourceIds.includes(p.libraryId)&&m.sourceIds.includes(p.collectionId),'component preference provenance');preferences.components.push(p);}
  else if(p.kind==='stock'){ensure(m.sourceIds.includes(p.libraryId),'stock preference provenance');(preferences.stock??=[]).push(p);}
  else if(p.kind==='quote'){ensure(!p.templateId||m.sourceIds.includes(p.templateId),'quote preference provenance');preferences.quote=p;}
  else if(p.kind==='profile-line-prices'){
   ensure(m.scope.kind==='user'&&m.scope.userId===context.userId&&m.approval?.actorId===context.userId&&
    [m.id,p.jobId,p.quoteId,p.sourceDigest].every(id=>m.sourceIds.includes(id)),'personal line price provenance');
   (preferences.profileLinePrices??=[]).push({profileFamily:p.profileFamily,ruleId:m.id,version:m.version,scope:'user',
    sourceDigest:p.sourceDigest,approvedAtMs:m.approval.atMs});
  }
  else if(p.kind==='quantity-column'){
   ensure(m.scope.kind==='user'&&m.scope.userId===context.userId&&m.approval?.actorId===context.userId&&
    m.sourceIds.includes(m.id)&&m.sourceIds.includes(p.sourceDigest),'personal quantity column provenance');
   preferences.quantityColumn={...p,ruleId:m.id,version:m.version,scope:'user',ownerId:context.userId,approvedAtMs:m.approval.atMs};
  }
  else if(p.kind==='drainage'){
   ensure(m.sourceIds.includes(m.id)&&(m.scope.kind==='company'||m.scope.kind==='user'),'downpipe rule approval provenance');
   preferences.drainage={rule:p,origin:{id:m.id,version:m.version,scope:m.scope.kind}};
  }
  else if(p.kind==='followup'){ensure(m.sourceIds.includes(m.id),'follow-up preference approval provenance');(preferences.followups??=[]).push(p);}
  else {ensure(m.sourceIds.includes(m.id),'business checklist approval provenance');preferences.checklist.push(p);}
 }
 // A personal template can win the whole quote record without an explicit
 // line price choice. Preserve this one field independently for the resolver.
 const companyPrices=new Set<boolean>();
 if(preferences.quote&&preferences.quote.presentation?.showLinePrices===undefined){
  for(const m of groups.get(BUSINESS_PREFERENCE_PREFIX+'quote')??[]){
   if(m.scope.kind!=='company')continue;
   const p=parseBusinessPreference(JSON.parse(m.content));
   ensure(p.kind==='quote'&&m.kind==='preference','company quote preference');
   if(p.presentation?.showLinePrices!==undefined)companyPrices.add(p.presentation.showLinePrices);
  }
 }
 const companyShowLinePrices=companyPrices.size>1?'conflict' as const:[...companyPrices][0];
 const versions=current.map(m=>`${m.id}:${m.version}:${digest(m)}`).sort();
 return {records,conflicts,preferences,versions,...(companyPrices.size?{companyShowLinePrices}:{}),revision:digest({company:context.companyId,user:context.userId,quote:context.quoteId??null,versions})};
}

/** Reuse only an active, unambiguous, approved profile for the exact current
 * native product revision. A job's explicit stock settings take precedence. */
export function preferredStockProfile(view:BusinessMemoryView,component:{componentId:string;componentRevision:string;sheetProfile?:{coverMm:number|null}}){
 const subject=BUSINESS_PREFERENCE_PREFIX+`stock.${component.componentId}`;
 if(view.conflicts.some(c=>c.subject===subject))return {preference:null,origin:null,reason:'Saved sheet-stock rules disagree. Review this product’s stock settings.'};
 const candidates=(view.preferences.stock??[]).filter(p=>p.libraryId===component.componentId);
 if(candidates.length>1)return {preference:null,origin:null,reason:'Several saved stock profiles apply to this product.'};
 const preference=candidates[0];
 if(!preference)return {preference:null,origin:null,reason:null};
 if(preference.libraryRevision!==component.componentRevision)return {preference:null,origin:null,reason:'The sheet product changed since its stock rules were approved. Review and save its current rules.'};
 if(component.sheetProfile?.coverMm!=null&&Math.abs(component.sheetProfile.coverMm-preference.profile.coverMm)>1e-6)return {preference:null,origin:null,reason:'Saved effective sheet cover differs from the current product. Review its stock rules.'};
 const m=view.records.find(r=>r.subject===subject);
 ensure(m&&m.kind==='preference','approved stock preference record');
 return {preference,origin:{ruleId:m.id,ruleRevision:digest(m),scope:m.scope.kind},reason:null};
}

/** Inherited stock is a decision under an approved rule snapshot, not an
 * independent owner override. Current native costing checks it again so a
 * revoked rule, changed product or tampered profile cannot keep authorizing
 * old purchased quantities. Explicit job settings (no origin) retain priority.
 * Pure validation: it neither writes memory nor refreshes a material plan. */
export function inheritedStockSettingsIssue(settings:AgentMaterialSettings|undefined,
 origin:{ruleId:string;ruleRevision:string;scope:'company'|'user'|'job'}|undefined,
 view:BusinessMemoryView|undefined,component:Parameters<typeof preferredStockProfile>[1]):string|null{
 if(!origin)return null;
 if(!view)return 'Current approved stock rules are unavailable. Refresh business settings before pricing inherited sheet quantities.';
 if(!settings||settings.componentId!==component.componentId||settings.componentRevision!==component.componentRevision)
  return 'The inherited sheet plan belongs to a different product or product revision. Refresh its current stock rules.';
 try{
  const parsed=parseAgentMaterialSettings(settings),current=preferredStockProfile(view,component);
  if(!current.preference||!current.origin)return current.reason??'The inherited sheet stock preference was removed or revoked. Rebuild with current approved rules or confirm job-specific sheet settings.';
  if(origin.ruleId!==current.origin.ruleId||origin.ruleRevision!==current.origin.ruleRevision||origin.scope!==current.origin.scope)
   return 'Saved stock rules changed since this sheet plan was prepared. Rebuild with the current approved rules or confirm job-specific sheet settings.';
  const stock=(value:AgentStockProfile)=>({profile:value.profile,stockMode:value.stockMode,straightRuns:value.straightRuns??null});
  if(canonicalJson(stock(parsed))!==canonicalJson(stock(current.preference)))
   return 'This inherited sheet profile differs from its approved stock rules. Rebuild the sheet plan or confirm job-specific settings.';
  return null;
 }catch{return 'The inherited sheet stock settings could not be verified. Confirm current approved stock rules or job-specific settings.';}
}

/** A dismissal belongs to the measured source and selected product, not to a
 * previously retained product's sheet plan. These pure transitions change no
 * rule or source geometry; the caller retains the existing authorized CAS. */
export function stockPreferenceDismissed(state:Pick<State,'agentMaterialPreferenceDismissal'>,sourceHash:string,componentId:string){
 const dismissal=state.agentMaterialPreferenceDismissal;
 return dismissal?.sourceHash===sourceHash&&(dismissal.componentId===null||dismissal.componentId===componentId);
}
export function dismissJobStockSettings(state:State,sourceHash:string):State{
 const agent=state.estimatingAgent;
 const componentId=agent?.prepared?.sheetComponent?.componentId??agent?.prepared?.selections.find(c=>c.requirement==='covering')?.libraryId??agent?.componentSelections?.find(c=>c.requirement==='covering')?.libraryId??state.agentMaterialSettings?.componentId??null;
 return {...state,agentMaterialSettings:undefined,agentMaterialPlan:undefined,agentMaterialPreferenceOrigin:undefined,agentMaterialPreferenceDismissal:{sourceHash,componentId}};
}
export function dropDismissedInheritedStock(state:State,sourceHash:string,componentId:string):State|null{
 if(!state.agentMaterialPreferenceOrigin||!stockPreferenceDismissed(state,sourceHash,componentId))return null;
 // Returning to a previously dismissed product must not leave another product's
 // inherited plan holding its measured estimate. An explicit job choice has no
 // origin and is never removed here. Clearing the origin makes this one-time.
 return {...state,agentMaterialSettings:undefined,agentMaterialPlan:undefined,agentMaterialPreferenceOrigin:undefined};
}

/** A bounded provider packet with explicit completeness. The caller may use the
 * native path when complete=false, or retrieve subsequent pages; it must not
 * claim an LLM considered rules omitted from this page. Native typed preferences
 * are applied separately and are excluded from generic prompt instructions.
 */
export function decisionBusinessMemory(view:BusinessMemoryView,maxChars=24000,offset=0){
 ensure(Number.isInteger(maxChars)&&maxChars>=1000&&maxChars<=100000&&Number.isInteger(offset)&&offset>=0,'memory context window');
 const all=view.records.filter(m=>(!isBusinessPreference(m.subject)||m.subject.startsWith(BUSINESS_PREFERENCE_PREFIX+'checklist.'))&&!m.subject.startsWith('qc.native.'));
 ensure(offset<=all.length,'memory context cursor');
 const records:MemoryRecord[]=[],conflicts:MemoryConflict[]=[],oversized:string[]=[];let chars=0;
 // Conflicts themselves can exceed a context window. Report coverage explicitly
 // rather than returning an unbounded packet or silently losing an objection.
 for(const conflict of view.conflicts){const size=canonicalJson(conflict).length;if(chars+size>maxChars)break;conflicts.push(conflict);chars+=size;}
 let nextOffset=offset;
 for(const m of all.slice(offset)){
  const size=canonicalJson(m).length;if(chars+size>maxChars){if(!records.length){oversized.push(`${m.id}:${m.version}`);nextOffset++;}break;}
  records.push(m);chars+=size;nextOffset++;
 }
 const conflictsComplete=conflicts.length===view.conflicts.length;
 const complete=offset===0&&nextOffset===all.length&&oversized.length===0&&conflictsComplete;
 return {records,conflicts,revision:view.revision,coverage:{total:all.length,included:records.length,offset,nextOffset:nextOffset<all.length?nextOffset:null,oversized,conflictsTotal:view.conflicts.length,conflictsIncluded:conflicts.length,complete},complete};
}

export type ApplicableBusinessCheck={preference:ChecklistPreference;ruleId:string;ruleVersion:number;ruleRevision:string;scope:MemoryRecord['scope']['kind'];applicability:'matches'|'check-profile';instructionAuthority:false};
/** Current approved practice guides a review; it is never evidence that a
 * feature exists, a measurement was taken, or a scope change was authorized. */
export function applicableBusinessChecklist(view:BusinessMemoryView,context:{profileFamily:ProfileFamily|'ambiguous'|null;requestedRequirements:ReadonlySet<string>;observedRequirements?:ReadonlySet<string>}):ApplicableBusinessCheck[]{
 const checks:ApplicableBusinessCheck[]=[];
 for(const m of view.records){
  if(!m.subject.startsWith(BUSINESS_PREFERENCE_PREFIX+'checklist.'))continue;
  const p=parseBusinessPreference(JSON.parse(m.content));ensure(p.kind==='checklist','business checklist record');
  if(p.profileFamily&&context.profileFamily&&context.profileFamily!=='ambiguous'&&p.profileFamily!==context.profileFamily)continue;
  if(p.requirement&&!['usual-item','missed-scope'].includes(p.category)&&!context.requestedRequirements.has(p.requirement)&&!context.observedRequirements?.has(p.requirement))continue;
  checks.push({preference:p,ruleId:m.id,ruleVersion:m.version,ruleRevision:digest(m),scope:m.scope.kind,applicability:p.profileFamily&&(context.profileFamily===null||context.profileFamily==='ambiguous')?'check-profile':'matches',instructionAuthority:false});
 }
 return checks;
}

/** Current native IDs and revisions remain the authority. A stale preference
 * returns a local review reason instead of silently selecting another product.
 */
export function preferredComponent(view:BusinessMemoryView,requirement:RequirementId,family:ProfileFamily|'ambiguous'|null,library:{collectionId:string;collectionRevision:string;currency:string;items:readonly {id:string;revision:string}[]}){
 const conflicts=view.conflicts.filter(c=>c.subject.startsWith(BUSINESS_PREFERENCE_PREFIX+`component.${requirement}.`));
 if(conflicts.length)return {preference:null,reason:'Conflicting saved product preferences need review.'};
 const all=view.preferences.components.filter(p=>p.requirement===requirement);
 const applicable=all.filter(p=>p.profileFamily===null||family!==null&&family!=='ambiguous'&&p.profileFamily===family);
 const specific=applicable.filter(p=>p.profileFamily!==null);const choices=specific.length?specific:applicable;
 if(choices.length>1)return {preference:null,reason:'Several saved product preferences apply to this roof.'};
 const p=choices[0];if(!p)return {preference:null,reason:all.length?'Saved product preference needs a matching roof specification.':null};
 const item=library.items.find(i=>i.id===p.libraryId);
 if(!item||item.revision!==p.libraryRevision||library.collectionId!==p.collectionId||library.collectionRevision!==p.collectionRevision||library.currency!==p.currency)return {preference:null,reason:'Saved product preference changed in the native library; review the current product.'};
 return {preference:p,reason:null};
}
