'use client';
import {useEffect,useRef,useState} from 'react';
import {QcButton} from '../ui/v2/QcButton';
import {ROOF_REQUIREMENTS,type RequirementId} from '@/app/lib/intelligence/roofing/requirements';
import {DrainageRuleEditor} from './DrainageRuleEditor';
import type {BusinessMemoryView,BusinessPreference,ChecklistPreference,FollowupPreference,MemoryConflict,QuotePreference} from '@/app/lib/intelligence/owner-pilot/business-memory';

export type BusinessPreferencesView={
 preferences:BusinessMemoryView['preferences'];
 conflicts:MemoryConflict[];
 records:{id:string;version:number;subject:string;scope:'company'|'user';preference:BusinessPreference}[];
 components:{id:string;name:string;requirement:RequirementId|null}[];
 templates:{id:string;name:string}[];
 revision:string;
};
export type BusinessPreferencesResult={businessPreferences?:BusinessPreferencesView;rules?:unknown[]};
type Props={busy:boolean;run:(label:string,work:()=>Promise<void>)=>unknown;command:(action:string,fields?:Record<string,unknown>)=>Promise<BusinessPreferencesResult>};
const labels=new Map<RequirementId,string>(ROOF_REQUIREMENTS.map(([id,label])=>[id,label]));
const defaultOrder:RequirementId[]=['covering','underlay','insulation','ridge','hip','valley','barge','gutter','labour'];
const quoteFollowupEvents:FollowupPreference['event'][]=['quote_accepted','quote_declined','quote_revision_requested','quote_viewed','quote_sent'];
const requirementLabel=(value:RequirementId)=>labels.get(value)??value;

export function BusinessPreferences({busy,run,command}:Props){
 const [data,setData]=useState<BusinessPreferencesView|null>(null),[scope,setScope]=useState<'company'|'user'>('company');
 const [requirement,setRequirement]=useState<RequirementId>('covering'),[libraryId,setLibraryId]=useState(''),[productApproved,setProductApproved]=useState(false);
 const [templateId,setTemplateId]=useState(''),[sectionOrder,setSectionOrder]=useState<RequirementId[]>(defaultOrder),[addSection,setAddSection]=useState(''),[quoteApproved,setQuoteApproved]=useState(false);
 const [presentation,setPresentation]=useState<NonNullable<QuotePreference['presentation']>>({}),[priceBasis,setPriceBasis]=useState<'markup-on-cost'|'gross-margin'>('markup-on-cost'),[materialPercent,setMaterialPercent]=useState(''),[labourPercent,setLabourPercent]=useState('');
 const [followTitle,setFollowTitle]=useState(''),[followGuidance,setFollowGuidance]=useState(''),[followEvent,setFollowEvent]=useState<FollowupPreference['event']>('quote_viewed'),[followDays,setFollowDays]=useState('3'),[followNoResponse,setFollowNoResponse]=useState(true),[followApproved,setFollowApproved]=useState(false);
 const [removeId,setRemoveId]=useState<string|null>(null),[status,setStatus]=useState('');
 const [checkCategory,setCheckCategory]=useState<ChecklistPreference['category']>('watch-out'),[checkTitle,setCheckTitle]=useState(''),[checkGuidance,setCheckGuidance]=useState(''),[checkRequirement,setCheckRequirement]=useState<RequirementId|''>(''),[checkProfile,setCheckProfile]=useState<NonNullable<ChecklistPreference['profileFamily']>|''>(''),[checkApproved,setCheckApproved]=useState(false);
 const attempted=useRef(false);
 const refresh=async()=>{
  const response=await command('business-preferences');
  if(!response.businessPreferences)throw Error('Business preferences could not be loaded.');
  setData(response.businessPreferences);
 };
 // Set the attempt inside the accepted work callback. Other Teach panels share
 // the parent's request lock; a refused callback must not consume this load.
 useEffect(()=>{
  if(!data&&!busy&&!attempted.current)run('Loading business preferences…',async()=>{attempted.current=true;await refresh();});
 },[data,busy,run]);
 useEffect(()=>{
  if(!data)return;
  const own=data.records.find(r=>r.scope===scope&&r.preference.kind==='quote')?.preference;
  const quote=own?.kind==='quote'?own:data.preferences.quote;
  setTemplateId(quote?.templateId??'');setSectionOrder(quote?[...quote.sectionOrder]:[...defaultOrder]);setPresentation(quote?.presentation??{});setPriceBasis(quote?.pricing?.basis??'markup-on-cost');setMaterialPercent(quote?.pricing?.materialPercent==null?'':String(quote.pricing.materialPercent));setLabourPercent(quote?.pricing?.labourPercent==null?'':String(quote.pricing.labourPercent));setQuoteApproved(false);setProductApproved(false);setRemoveId(null);
 },[data,scope]);
 const load=()=>run('Refreshing business preferences…',async()=>{attempted.current=true;setStatus('');await refresh();});
 const accept=async(result:BusinessPreferencesResult)=>{if(result.businessPreferences)setData(result.businessPreferences);else await refresh();};
 const scopeLabel=scope==='company'?'everyone in this company':'my account';
 const choices=data?.components.filter(c=>c.requirement===requirement)??[];
 const selected=choices.find(c=>c.id===libraryId);
 const existingProduct=data?.records.filter(r=>r.scope===scope&&r.preference.kind==='component'&&r.preference.requirement===requirement&&r.preference.profileFamily===null)??[];
 const existingQuote=data?.records.filter(r=>r.scope===scope&&r.preference.kind==='quote')??[];
 function changeScope(value:'company'|'user'){setScope(value);setProductApproved(false);setQuoteApproved(false);setCheckApproved(false);setStatus('');}
 function moveSection(index:number,step:number){
  const next=index+step;if(next<0||next>=sectionOrder.length)return;
  const order=[...sectionOrder];[order[index],order[next]]=[order[next],order[index]];setSectionOrder(order);setQuoteApproved(false);
 }
 const saveProduct=()=>run('Saving preferred company product…',async()=>{
  if(!selected||!productApproved||existingProduct.length)throw Error('Choose a current product and confirm this preference.');
  const result=await command('business-preference-save',{scope,approved:true,preference:{kind:'component',requirement,libraryId:selected.id,profileFamily:null}});
  setProductApproved(false);await accept(result);setStatus(`Preferred ${requirementLabel(requirement).toLowerCase()} saved for ${scopeLabel}.`);
 });
 const saveQuote=()=>run('Saving quote preferences…',async()=>{
  if(!quoteApproved||existingQuote.length)throw Error('Confirm the quote preference before saving.');
  const pricing=materialPercent!==''||labourPercent!==''?{basis:priceBasis,materialPercent:materialPercent===''?null:Number(materialPercent),labourPercent:labourPercent===''?null:Number(labourPercent)}:undefined;
  const result=await command('business-preference-save',{scope,approved:true,preference:{kind:'quote',templateId:templateId||null,sectionOrder,...(Object.keys(presentation).length?{presentation}:{}),...(pricing?{pricing}:{})}});
  setQuoteApproved(false);await accept(result);setStatus(`Quote preferences saved for ${scopeLabel}.`);
 });
 const existingCheck=data?.records.some(r=>r.scope===scope&&r.preference.kind==='checklist'&&r.preference.title.trim().normalize('NFKC').toLowerCase()===checkTitle.trim().normalize('NFKC').toLowerCase())??false;
 const needsRequirement=checkCategory==='usual-item'||checkCategory==='missed-scope';
 const saveCheck=()=>run('Saving business practice…',async()=>{
  if(!checkApproved||!checkTitle.trim()||!checkGuidance.trim()||needsRequirement&&!checkRequirement||existingCheck)throw Error('Describe and approve this business practice before saving.');
  const result=await command('business-preference-save',{scope,approved:true,preference:{kind:'checklist',category:checkCategory,title:checkTitle.trim(),guidance:checkGuidance.trim(),requirement:checkRequirement||null,profileFamily:checkProfile||null}});
  setCheckApproved(false);setCheckTitle('');setCheckGuidance('');await accept(result);setStatus(`Business practice saved for future applicable jobs for ${scopeLabel}.`);
 });
 const remove=(ruleId:string)=>run('Removing saved preference…',async()=>{
  if(removeId!==ruleId)throw Error('Choose the preference to remove.');
  const result=await command('revoke',{ruleId});setRemoveId(null);await accept(result);setStatus('Preference removed from future use. Its history has been retained.');
 });
 const saveFollowup=()=>run('Remembering communication preference…',async()=>{
  if(!followApproved||!followTitle.trim()||!followGuidance.trim())throw Error('Describe and confirm this remembered communication rule.');
  const result=await command('business-preference-save',{scope,approved:true,preference:{kind:'followup',title:followTitle.trim(),event:followEvent,afterDays:Number(followDays),requireNoResponse:followNoResponse,guidance:followGuidance.trim(),mode:'remember-only'}});
  setFollowApproved(false);setFollowTitle('');setFollowGuidance('');await accept(result);setStatus('Communication preference remembered. No email has been scheduled or sent.');
 });
 const drainageRecords=data?.records.filter(record=>record.scope===scope&&record.preference.kind==='drainage')??[];
 const savedDrainage=drainageRecords[0];
 function describe(preference:BusinessPreference){
  if(preference.kind==='drainage')return `Downpipe rule · ${preference.enabled?'Suggestions enabled':'Suggestions off'}${preference.enabled&&preference.continuousAreaM2!==null?` · ${preference.continuousAreaM2} m² per continuous-gutter outlet`:''}`;
  if(preference.kind==='profile-line-prices')return `Hide customer line prices on new Intelligence quotes for ${preference.profileFamily.replace('-',' ')} roof coverings · Reviewed quote saved ${new Date(preference.quoteUpdatedAt).toLocaleString()}`;
  if(preference.kind==='quantity-column')return `${preference.showQuantities?'Show':'Hide'} the customer quantity column on my new Intelligence quotes`;
  if(preference.kind==='component'){
   const name=data?.components.find(c=>c.id===preference.libraryId)?.name??'Product no longer available';
   return `${requirementLabel(preference.requirement)}: ${name}${preference.profileFamily?` · ${preference.profileFamily} roofs`:''}`;
  }
  if(preference.kind==='stock'){const name=data?.components.find(c=>c.id===preference.libraryId)?.name??'Saved sheet product';const runs=preference.straightRuns;return `${name}: ${preference.profile.coverMm} mm cover, ${preference.profile.lengthIncrementMm} mm order increments${runs?runs.version===1?', longest length for each straight run on new plans':` · ${runs.mode==='longest'?'longest length for each straight run':'individual exact sheet lengths'}`:''}`;}
  if(preference.kind==='checklist')return `${preference.title}${preference.requirement?` · ${requirementLabel(preference.requirement)}`:''}`;
  if(preference.kind==='followup')return `${preference.title}: ${preference.afterDays} day(s) after ${preference.event.replace('quote_','quote ')} · remembered only`;
  const name=preference.templateId?data?.templates.find(t=>t.id===preference.templateId)?.name??'Template no longer available':'Keep the quote’s selected template';
  return `Quote preferences: ${name}`;
 }
 function conflictLabel(conflict:MemoryConflict){
  const saved=data?.records.find(r=>conflict.records.some(v=>v.id===r.id));
  if(saved?.preference.kind==='drainage')return 'Downpipe rule';
  if(saved?.preference.kind==='stock')return 'Sheet-stock rules';
  if(saved?.preference.kind==='profile-line-prices')return 'Customer line prices for '+saved.preference.profileFamily.replace('-',' ')+' roofs';
  if(saved?.preference.kind==='component')return requirementLabel(saved.preference.requirement);
  return saved?.preference.kind==='quote'?'Quote preferences':saved?.preference.kind==='checklist'||saved?.preference.kind==='followup'?saved.preference.title:conflict.subject;
 }
 return <section className="qc-owner-card" aria-labelledby="qc-business-preferences-title">
  <div className="qc-owner-head"><div><h2 id="qc-business-preferences-title">How your business estimates</h2><p>Save your preferred products, quote order and practical checks. Intelligence applies current preferences and reminds you about relevant work methods or often-missed items on future jobs.</p></div><QcButton disabled={busy} onClick={load}>Refresh preferences</QcButton></div>
  {status&&<p role="status">{status}</p>}
  {!data?<><p>{busy?'Loading your current business preferences…':'Load current products and templates to set up business preferences.'}</p>{!busy&&<QcButton variant="primary" onClick={load}>Load business preferences</QcButton>}</>:<>
   {data.conflicts.length>0&&<div className="qc-owner-warning" role="status"><h3>Some saved instructions disagree</h3><p>Remove the outdated preference below. Intelligence will flag the affected choice while continuing other work.</p><ul>{data.conflicts.map(c=><li key={c.subject}>{conflictLabel(c)} · {c.scope==='user'?'My account':c.scope==='company'?'Company':'This job'}</li>)}</ul></div>}
   <label>Save these preferences for<select className="qc-owner-input" disabled={busy} value={scope} onChange={e=>changeScope(e.target.value as 'company'|'user')}><option value="company">Everyone in this company</option><option value="user">Only my account</option></select></label>
   <p>A personal preference overrides the matching company preference. The job’s drawing and specification still determine what is suitable.</p>
   {drainageRecords.length<=1&&<DrainageRuleEditor key={`${scope}:${savedDrainage?.id??''}:${savedDrainage?.version??0}`} saved={savedDrainage?.preference.kind==='drainage'?savedDrainage.preference:undefined} busy={busy} save={preference=>run('Saving downpipe rule',async()=>{
    await accept(await command('business-preference-save',{scope,approved:true,preference,ruleId:savedDrainage?.id,ruleVersion:savedDrainage?.version}));
    setStatus('Downpipe settings saved for new jobs.');
   })}/>}
   <fieldset className="qc-owner-form m-0 min-w-0 border-0 p-0" disabled={busy}><legend className="font-semibold">Preferred products</legend>
    <div className="qc-owner-grid"><label>Roof item<select className="qc-owner-input" value={requirement} onChange={e=>{setRequirement(e.target.value as RequirementId);setLibraryId('');setProductApproved(false);}}>{ROOF_REQUIREMENTS.map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
     <label>Product from the company library<select className="qc-owner-input" value={libraryId} onChange={e=>{setLibraryId(e.target.value);setProductApproved(false);}}><option value="">{choices.length?'Choose a product':'No matching product available'}</option>{choices.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label></div>
    {!choices.length&&<p>Add or classify the product in your company library, then refresh this list.</p>}
    {existingProduct.length>0?<p className="qc-owner-warning">A preference for this item is already saved for {scopeLabel}. Remove it in Saved preferences before saving a replacement.</p>:<>
     <label className="qc-owner-check"><input type="checkbox" checked={productApproved} onChange={e=>setProductApproved(e.target.checked)}/> Remember {selected?selected.name:'this product'} for future matching jobs for {scopeLabel}.</label>
     <QcButton variant="primary" disabled={!selected||!productApproved||busy} onClick={saveProduct}>Save preferred product</QcButton>
    </>}
   </fieldset>
   <details><summary>Quote order and presentation</summary><div className="qc-owner-form">
    <p>The order below applies to quote items that are present. Other items follow afterward. Removing an item from this order does not exclude it from a job.</p>
    <label>Preferred presentation template<select className="qc-owner-input" value={templateId} disabled={busy} onChange={e=>{setTemplateId(e.target.value);setQuoteApproved(false);}}><option value="">Keep the quote’s selected template</option>{templateId&&!data.templates.some(t=>t.id===templateId)&&<option value={templateId}>Saved template no longer available</option>}{data.templates.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
    <p>New Intelligence quotations use the remembered current template’s branding and footer. Existing quotations keep your edits. A changed or removed template falls back to native defaults and is flagged for review.</p>
    <div className="qc-owner-grid">{([['showLinePrices','Show each line’s price'],['showQuantities','Show quantities / measurements'],['showTotals','Show quote totals']] as const).map(([key,label])=><label key={key}>{label}<select className="qc-owner-input" disabled={busy} value={presentation[key]===undefined?'native':presentation[key]?'yes':'no'} onChange={e=>{const next={...presentation};if(e.target.value==='native')delete next[key];else next[key]=e.target.value==='yes';setPresentation(next);setQuoteApproved(false);}}><option value="native">Use native default</option><option value="yes">Show</option><option value="no">Hide</option></select></label>)}</div>
    <label>Price adjustment method<select className="qc-owner-input" disabled={busy} value={priceBasis} onChange={e=>{setPriceBasis(e.target.value as typeof priceBasis);setQuoteApproved(false);}}><option value="markup-on-cost">Markup on cost</option><option value="gross-margin">Gross margin on selling price</option></select></label>
    <p>{priceBasis==='markup-on-cost'?'A 20% markup adds 20% to cost.':'A 20% gross margin means cost is 80% of the selling price. Intelligence converts this to the native quote markup.'} Leave either field empty to keep its native default.</p>
    <div className="qc-owner-grid"><label>Materials %<input className="qc-owner-input" type="number" min="0" max={priceBasis==='gross-margin'?'50':'100'} step="any" disabled={busy} value={materialPercent} onChange={e=>{setMaterialPercent(e.target.value);setQuoteApproved(false);}}/></label><label>Labour %<input className="qc-owner-input" type="number" min="0" max={priceBasis==='gross-margin'?'50':'100'} step="any" disabled={busy} value={labourPercent} onChange={e=>{setLabourPercent(e.target.value);setQuoteApproved(false);}}/></label></div>
    <ol aria-label="Preferred quote item order">{sectionOrder.map((key,index)=><li className="qc-owner-line" key={key}><div>{index+1}. {requirementLabel(key)}</div><div className="qc-owner-actions"><QcButton size="sm" disabled={busy||index===0} aria-label={`Move ${requirementLabel(key)} earlier`} onClick={()=>moveSection(index,-1)}>Up</QcButton><QcButton size="sm" disabled={busy||index===sectionOrder.length-1} aria-label={`Move ${requirementLabel(key)} later`} onClick={()=>moveSection(index,1)}>Down</QcButton><QcButton size="sm" disabled={busy} aria-label={`Remove ${requirementLabel(key)} from preferred order`} onClick={()=>{setSectionOrder(sectionOrder.filter(x=>x!==key));setQuoteApproved(false);}}>Remove</QcButton></div></li>)}</ol>
    <div className="qc-owner-actions"><label>Add another item<select className="qc-owner-input" disabled={busy} value={addSection} onChange={e=>setAddSection(e.target.value)}><option value="">Choose an item</option>{ROOF_REQUIREMENTS.filter(([key])=>!sectionOrder.includes(key)).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label><QcButton disabled={busy||!addSection} onClick={()=>{const key=addSection as RequirementId;if(labels.has(key)&&!sectionOrder.includes(key))setSectionOrder([...sectionOrder,key]);setAddSection('');setQuoteApproved(false);}}>Add to order</QcButton></div>
    {existingQuote.length>0?<p className="qc-owner-warning">Quote preferences are already saved for {scopeLabel}. Remove them below before saving a replacement.</p>:<><label className="qc-owner-check"><input type="checkbox" disabled={busy} checked={quoteApproved} onChange={e=>setQuoteApproved(e.target.checked)}/> Remember these quote preferences for future jobs for {scopeLabel}.</label><QcButton variant="primary" disabled={busy||!quoteApproved||!!templateId&&!data.templates.some(t=>t.id===templateId)} onClick={saveQuote}>Save quote preferences</QcButton></>}
   </div></details>
   <details><summary>Communication rules to remember</summary><fieldset className="qc-owner-form m-0 min-w-0 border-0 p-0" disabled={busy}>
    <p>Save how you would like future quote communications handled. These instructions are remembered only; they do not activate sending or follow-ups. The existing quote send and follow-up controls remain in charge.</p>
    <label>Rule name<input className="qc-owner-input" value={followTitle} maxLength={120} onChange={e=>{setFollowTitle(e.target.value);setFollowApproved(false);}}/></label>
    <div className="qc-owner-grid"><label>After this event<select className="qc-owner-input" value={followEvent} onChange={e=>{setFollowEvent(e.target.value as FollowupPreference['event']);setFollowApproved(false);}}>{quoteFollowupEvents.map(event=><option key={event} value={event}>{event.replaceAll('_',' ')}</option>)}</select></label><label>Wait days<input className="qc-owner-input" type="number" min="0" max="365" step="1" value={followDays} onChange={e=>{setFollowDays(e.target.value);setFollowApproved(false);}}/></label></div>
    <label className="qc-owner-check"><input type="checkbox" checked={followNoResponse} onChange={e=>{setFollowNoResponse(e.target.checked);setFollowApproved(false);}}/> Only when the customer has not responded.</label>
    <label>What should the communication say or do?<textarea className="qc-owner-input" rows={3} maxLength={1000} value={followGuidance} onChange={e=>{setFollowGuidance(e.target.value);setFollowApproved(false);}}/></label>
    <label className="qc-owner-check"><input type="checkbox" checked={followApproved} onChange={e=>setFollowApproved(e.target.checked)}/> Remember this instruction for {scopeLabel}; do not schedule or send it.</label>
    <QcButton disabled={busy||!followApproved||!followTitle.trim()||!followGuidance.trim()} onClick={saveFollowup}>Remember communication rule</QcButton>
   </fieldset></details>
   <details><summary>Work methods, watch-outs and often-missed items</summary><fieldset className="qc-owner-form m-0 min-w-0 border-0 p-0" disabled={busy}>
    <p>These create relevant checks during preparation and review. A remembered item is not proof that it exists on a drawing, and does not add or remove work from a quote.</p>
    <label>What should Intelligence remember?<select className="qc-owner-input" value={checkCategory} onChange={e=>{setCheckCategory(e.target.value as ChecklistPreference['category']);setCheckApproved(false);}}><option value="watch-out">Something to watch out for</option><option value="work-method">How we like to do the work</option><option value="usual-item">An item we usually price</option><option value="missed-scope">Scope we often miss</option></select></label>
    <label>Short name<input className="qc-owner-input" value={checkTitle} maxLength={120} onChange={e=>{setCheckTitle(e.target.value);setCheckApproved(false);}} placeholder="For example: check lifting and delivery access"/></label>
    <label>What to check and how to handle it<textarea className="qc-owner-input" value={checkGuidance} rows={3} maxLength={1000} onChange={e=>{setCheckGuidance(e.target.value);setCheckApproved(false);}} placeholder="Check the site access notes and sheet lengths. If lifting is needed, include the correct service using the current company rate."/></label>
    <div className="qc-owner-grid"><label>Related roof item{needsRequirement?' (required)':''}<select className="qc-owner-input" value={checkRequirement} onChange={e=>{setCheckRequirement(e.target.value as RequirementId|'');setCheckApproved(false);}}><option value="">{needsRequirement?'Choose the usual or missed item':'General business practice'}</option>{ROOF_REQUIREMENTS.map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label><label>Applies to roof profile<select className="qc-owner-input" value={checkProfile} onChange={e=>{setCheckProfile(e.target.value as NonNullable<ChecklistPreference['profileFamily']>|'');setCheckApproved(false);}}><option value="">Any profile</option><option value="trapezoidal">Trapezoidal</option><option value="corrugated">Corrugated</option><option value="standing-seam">Standing seam</option><option value="membrane">Membrane</option><option value="tile">Tile</option><option value="shingle">Shingle</option></select></label></div>
    {existingCheck?<p className="qc-owner-warning">A practice with this name is already saved for {scopeLabel}. Remove it below before saving a replacement.</p>:<><label className="qc-owner-check"><input type="checkbox" checked={checkApproved} onChange={e=>setCheckApproved(e.target.checked)}/> Remember this approved practice for future applicable jobs for {scopeLabel}.</label><QcButton variant="primary" disabled={busy||!checkApproved||!checkTitle.trim()||!checkGuidance.trim()||needsRequirement&&!checkRequirement} onClick={saveCheck}>Save business practice</QcButton></>}
   </fieldset></details>
   <div className="qc-owner-form"><h3>Saved preferences</h3>{!data.records.length?<p>No product, stock, quote or business practice preferences saved yet.</p>:data.records.map(r=><div className="qc-owner-line" key={r.id}><div><strong>{describe(r.preference)}</strong><p>{r.scope==='company'?'Company preference':'Personal preference'}{r.preference.kind==='quote'&&r.preference.sectionOrder.length?` · ${r.preference.sectionOrder.map(requirementLabel).join(' → ')}`:''}{r.preference.kind==='checklist'?` · ${r.preference.category.replace(/-/g,' ')}${r.preference.profileFamily?` · ${r.preference.profileFamily}`:''}`:''}</p>{r.preference.kind==='checklist'&&<p>{r.preference.guidance}</p>}{removeId===r.id&&<p>Remove this preference from future use? Previous reviews and the preference history remain saved.</p>}</div><div className="qc-owner-actions">{removeId===r.id?<><QcButton variant="danger" disabled={busy} onClick={()=>remove(r.id)}>Remove preference</QcButton><QcButton disabled={busy} onClick={()=>setRemoveId(null)}>Keep</QcButton></>:<QcButton disabled={busy} onClick={()=>setRemoveId(r.id)}>Remove</QcButton>}</div></div>)}</div>
  </>}
 </section>;
}
