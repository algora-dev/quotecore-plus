'use client';
import {useEffect,useState,type ReactNode} from 'react';
import {useParams} from 'next/navigation';
import type {DraftView,DraftMeasurementView} from '@/app/lib/intelligence/owner-pilot/unassigned-measurements.server';
import {outletSummary,type OutletBalance} from '@/app/lib/takeoff/outletBalance';
import {compatibleMeasurementComponent,measurementComponentSnapshot} from '@/app/lib/intelligence/owner-pilot/measurement-component';
import type {ComponentLibraryRow,QuoteComponentRow,QuoteComponentEntryRow} from '@/app/lib/types';
import {formatCurrency} from '@/app/lib/currency/currencies';
import {QcButton} from '../ui/v2/QcButton';
import {QcInput,QcSelect} from '../ui/v2/QcField';
import {QcStatusBadge} from '../ui/v2/QcSurface';

export type IntelligenceSource={jobId:string;sources:{id:string;name:string}[];sourceReview:ReactNode};
type Builder={
 library:ComponentLibraryRow[];currency:string;disabled:boolean;
 onComponentAttached:(component:QuoteComponentRow,entries:QuoteComponentEntryRow[])=>void;
};
type Props=IntelligenceSource&{quoteId:string;builder?:Builder};
type Attachment={component:QuoteComponentRow;entries:QuoteComponentEntryRow[]};
type MeasurementView=DraftView&{takeoffQuantities?:{label:string;value:number;unit:string;planOnly:boolean}[];takeoffSourceEdited?:boolean;
 takeoffOutlets?:{measurementId?:string;needsSync?:boolean;balance:OutletBalance;incoming?:OutletBalance}[];outletConflict?:boolean};
type Result={measurements?:MeasurementView;attachment?:Attachment;url?:string;error?:string};
type Change={operation:'sync'}|{operation:'edit'|'accept';row:DraftMeasurementView}
 |{operation:'attach';row:DraftMeasurementView;product:ComponentLibraryRow;confirmed:boolean};
const unit=(value:string)=>value==='m2'?'m²':value;
const amount=(value:number,u:string)=>value.toLocaleString(undefined,{maximumFractionDigits:4})+' '+unit(u);
const reviewLabels={confirmed:'Confirmed','projected-only':'Projected only',pending:'Pending review',held:'Held'};

async function request(body:Record<string,unknown>,signal?:AbortSignal){
 const response=await fetch('/api/intelligence-owner',{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},signal,body:JSON.stringify(body)});
 const result=await response.json() as Result;
 if(!response.ok||result.error)throw Error(result.error??'Could not read the saved job. Please retry.');
 return result;
}

const scopeLabels:Record<DraftMeasurementView['scope'],string>={
 applicable:'Included in quote',unknown:'Restored for review (confirm scope)',excluded:'Excluded from quote',
};
const referenceOnly=(row:DraftMeasurementView)=>row.scope==='excluded'&&row.status!=='changed'&&row.status!=='reviewed';

function AttachmentControls({row,builder,busy,onAttach}:{
 row:DraftMeasurementView;builder:Builder;busy:boolean;
 onAttach:(product:ComponentLibraryRow,confirmed:boolean)=>void;
}){
 const [libraryId,setLibraryId]=useState('');
 const [confirmation,setConfirmation]=useState('');
 if(row.scope==='excluded')return null;
 const options=builder.library.filter(product=>compatibleMeasurementComponent(row.unit,product));
 const product=options.find(item=>item.id===libraryId);
 const snapshot=product?measurementComponentSnapshot(product):'';
 const needsConfirmation=row.reviewStatus!=='confirmed'||row.scope==='unknown';
 const confirmed=!!snapshot&&confirmation===snapshot;
 if(!options.length)return <p>No active {unit(row.unit)} component is available. Check the component library or use the product review in Intelligence.</p>;
 return <div className="space-y-2">
  <label className="grid max-w-lg gap-1 font-medium">Component for {row.label}
   <QcSelect value={libraryId} disabled={busy} className="min-w-0 text-base md:text-sm"
    onChange={event=>{setLibraryId(event.target.value);setConfirmation('');}}>
    <option value="">Choose a matching component…</option>
    {options.map(item=><option key={item.id} value={item.id}>{item.name}{item.sku?' · '+item.sku:''}</option>)}
   </QcSelect>
  </label>
  {product&&<>
   <p className="text-sm text-slate-700">
    {product.pricing_strategy&&product.pricing_strategy!=='per_unit'
     ?'Material '+(product.pack_price==null?'price missing':formatCurrency(product.pack_price,builder.currency)+' per pack')
     :'Material '+formatCurrency(product.default_material_rate,builder.currency)+' per '+unit(row.unit)}
    {' · Labour '+formatCurrency(product.default_labour_rate,builder.currency)+' per '+unit(row.unit)}
    {product.default_waste_type==='percent'?' · '+product.default_waste_percent+'% waste'
     :product.default_waste_type&&product.default_waste_type!=='none'?' · '+amount(product.default_waste_fixed,row.unit)+' waste':' · No waste'}
   </p>
   {needsConfirmation&&<label className="flex min-h-11 items-center gap-2 rounded-lg bg-orange-50 px-3 py-2">
    <input type="checkbox" className="size-5 shrink-0" disabled={busy} checked={confirmed}
     onChange={event=>setConfirmation(event.target.checked?snapshot:'')}/>
    I checked {amount(row.value,row.unit)} for {row.label} and confirm this quantity for pricing with {product.name}.
   </label>}
   <QcButton variant="primary" disabled={busy||(needsConfirmation&&!confirmed)}
    onClick={()=>onAttach(product,confirmed)}>Attach {amount(row.value,row.unit)} to quote</QcButton>
  </>}
 </div>;
}

export function UnassignedMeasurements({quoteId,jobId,sources,sourceReview,builder}:Props){
 const workspaceSlug=useParams<{workspaceSlug:string}>()?.workspaceSlug;
 const [view,setView]=useState<MeasurementView>();
 const [message,setMessage]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [drafts,setDrafts]=useState<Record<string,string>>({});
 const [reload,setReload]=useState(0);
 const [activeId,setActiveId]=useState('');
 const editable=builder&&view?.editable&&!builder.disabled;
 useEffect(()=>{
  const controller=new AbortController();
  setBusy(true);setError('');setMessage('');
  void request({action:'native-workspace-measurements',id:jobId,quoteId,operation:'read'},controller.signal)
   .then(result=>{if(!result.measurements)throw Error('Saved measurements unavailable.');if(!controller.signal.aborted)setView(result.measurements);})
   .catch(err=>{if(!controller.signal.aborted)setError(err instanceof Error?err.message:'Saved measurements unavailable.');})
   .finally(()=>{if(!controller.signal.aborted)setBusy(false);});
  return ()=>controller.abort();
 },[quoteId,jobId,reload]);
 async function openSource(fileId:string){
  setBusy(true);setError('');
  try{
   const result=await request({action:'file-open',id:jobId,fileId});
   if(!result.url||!result.url.startsWith('https://'))throw Error('This source is temporarily unavailable.');
   const a=document.createElement('a');a.href=result.url;a.target='_blank';a.rel='noopener noreferrer';a.click();
  }catch(err){setError(err instanceof Error?err.message:'Could not open the retained file.');}
  finally{setBusy(false);}
 }
 async function save(change:Change){
  if(!builder||!view||!editable||busy)return;
  setBusy(true);setError('');setMessage('');
  try{
   const {operation}=change;
   const result=await request({action:'native-workspace-measurements',id:jobId,quoteId,operation,revision:view.revision,
    ...(operation==='sync'?{}:{measurementId:change.row.id,version:change.row.version}),
    ...(operation==='attach'?{libraryId:change.product.id,confirmed:change.confirmed,value:change.row.value,fingerprint:measurementComponentSnapshot(change.product)}
     :operation==='accept'?{fingerprint:change.row.incoming?.fingerprint}:operation==='edit'?{value:Number(drafts[change.row.id])}:{})});
   const fresh=result.measurements;
   if(!fresh)throw Error('Save was not confirmed. Reload the saved values.');
   if(operation==='sync'){
    const added=fresh.rows.filter(r=>!view.rows.some(old=>old.id===r.id)).length;
    setMessage(added?'Added '+added+' missing measurement'+(added===1?'':'s')+'. Saved edits and quote totals are unchanged.'
     :'No missing measurements. Saved edits and quote totals are unchanged.');
    setActiveId('');
   }else{
    const updated=fresh.rows.find(item=>item.id===change.row.id);
    if(!updated||updated.version!==change.row.version+1)throw Error('Save was not confirmed. Reload the saved values.');
    if(operation==='attach'){
     const saved=result.attachment;
     if(updated.status!=='reviewed'||!saved||saved.component.id!==updated.id||saved.component.quote_id!==quoteId
       ||!Array.isArray(saved.entries)||saved.entries.some(entry=>entry.quote_component_id!==saved.component.id)){
      throw Error('Attachment was not confirmed. Reload Quote Builder to check the saved items.');
     }
     builder.onComponentAttached(saved.component,saved.entries);
     setActiveId('');
     setMessage(saved.component.name+' added to '+(saved.component.component_type==='extra'?'Extras':'Whole job')+'. Quote totals updated.');
    }else setMessage(updated.label+' saved at '+amount(updated.value,updated.unit)+'. Quote totals are unchanged.');
   }
   setView(fresh);
   setDrafts(previous=>Object.fromEntries(Object.entries(previous).filter(([id])=>{
    const current=view.rows.find(item=>item.id===id),next=fresh.rows.find(item=>item.id===id);
    return next?.status==='current'&&next.version===current?.version;
   })));
  }catch(err){setError(err instanceof Error?err.message:'Save was not confirmed.');}
  finally{setBusy(false);}
 }
 const references=view?.rows.filter(referenceOnly)??[];
 const measurements=view?.rows.filter(row=>!referenceOnly(row))??[];
 const outletPages=view?.takeoffOutlets??[];
 const savedTakeoff=!!view?.takeoffQuantities?.length||!!outletPages.length;
 return <div className="mb-4 space-y-3 text-sm text-slate-800" data-qc-ui="v2">
  {sourceReview}
  {!!view?.staleImports?.length&&<p role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900">
   Intelligence source measurements need comparison with these priced items: {view.staleImports.join(', ')}. Review the saved quantities before using the quote.
  </p>}
  {view?.olderImportsNeedReview&&<p role="status" className="text-slate-600">Some older Intelligence items could not be verified against the current drawing. Compare their saved quantities before using the quote.</p>}
  {!!sources.length&&<details>
   <summary className="cursor-pointer py-2 font-medium">Retained drawings and files ({sources.length})</summary>
   <div className="mt-2 flex flex-wrap gap-2">{sources.map(source=><QcButton key={source.id} size="sm" disabled={busy} onClick={()=>void openSource(source.id)}>{source.name} ↗</QcButton>)}</div>
  </details>}
  <details open={!!builder} className="rounded-xl border border-slate-200 bg-white px-4">
   <summary className="cursor-pointer py-4 font-semibold">Measurements from Intelligence{view?' ('+view.rows.length+(references.length?' · '+references.length+' excluded':'')+')':''}</summary>
   <section aria-label="Measurements from Intelligence" aria-busy={busy} className="space-y-3 pb-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
     <p className="max-w-2xl text-slate-600">{editable
      ?'Sync missing measurements from the saved job. Only attaching a component changes the quote.'
      :'These are private source records. Review and attach measurements in an editable Quote Builder draft.'}</p>
     {editable&&<QcButton disabled={busy} onClick={()=>void save({operation:'sync'})}>Sync measurements</QcButton>}
    </div>
    {savedTakeoff&&<div className="space-y-2">
      <h4 className="font-semibold">Saved in Digital Takeoff</h4>
      <ul>{view?.takeoffQuantities?.map(item=><li key={item.label}>{item.label} · {amount(item.value,item.unit)}{item.planOnly?' · includes plan references':''}</li>)}
       {outletPages.filter(page=>!page.measurementId).map(({balance,needsSync},i)=><li key={i}>
        Downpipe outlets · {outletSummary(balance)}{needsSync&&' · Sync measurements to save the Intelligence count.'}
       </li>)}
      </ul>
      {view?.outletConflict&&<p className="text-amber-900">Some outlet markers have a product assigned. Remove those assignments in Digital Takeoff before pricing the full outlet count here.</p>}
      {workspaceSlug&&<a href={'/'+workspaceSlug+'/quotes/'+quoteId+'/takeoff'} className="underline">Edit in Digital Takeoff</a>}
    </div>}
    {view?.takeoffSourceEdited&&<p role="status" className="text-amber-900">Takeoff measurements have changed. Compare them with any previously priced items before sending the quote.</p>}
    {!view&&!error&&<p role="status">Checking saved quantities…</p>}
    {view&&!view.rows.length&&!savedTakeoff&&!view.pricedImports&&!view.olderImportsNeedReview&&<p>No measurements saved yet. Check the drawing and its scale in Intelligence.</p>}
    {message&&<p role="status" className="font-medium">{message}</p>}
    {[{title:'',rows:measurements},{title:'Reference only (excluded from quote)',rows:references}].map(({title,rows})=>rows.length>0&&
     <div key={title} className="space-y-3">
      {title&&<h4 className="font-semibold">{title}</h4>}
      {rows.map(row=>{
     const value=drafts[row.id]??String(row.value),n=Number(value),changed=n!==row.value;
     const valid=Number.isFinite(n)&&n>0&&n<=1e8&&Number(n.toFixed(4))===n&&(row.unit!=='each'||Number.isInteger(n));
     const expanded=row.id===activeId,reviewed=row.status==='reviewed',excluded=referenceOnly(row);
     const incoming=row.incoming;
     const outletPage=outletPages.find(page=>page.measurementId===row.id),outlet=outletPage?.balance;
     const preventDoublePricing=view?.outletConflict&&row.requirement==='downpipe:outlets';
     const scopeUpdate=incoming?.scopeOnly&&incoming.scope!==row.scope;
     return <article key={row.id} className="space-y-2 border-t border-slate-200 pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
       <strong>{row.label} · {amount(row.value,row.unit)}</strong>
       <div className="flex flex-wrap items-center gap-2">
        <QcStatusBadge tone={row.sourceNeedsReview?'warning':reviewed?'success':excluded?'neutral':row.status==='current'&&row.reviewStatus==='confirmed'?'info':'warning'}>
         {row.sourceNeedsReview?'Check source':reviewed?'Reviewed':row.status==='changed'?(scopeUpdate?'Scope changed':'Source changed'):excluded?'Excluded from quote':row.status==='held'?'Source held':reviewLabels[row.reviewStatus]}
        </QcStatusBadge>
        {editable&&row.status==='current'&&!excluded&&<QcButton size="sm" aria-expanded={expanded} disabled={busy}
         onClick={()=>setActiveId(expanded?'':row.id)}>{expanded?'Close':row.reviewStatus==='held'||preventDoublePricing?'Edit measurement':'Review and attach'}</QcButton>}
       </div>
      </div>
      <p className="break-words text-xs text-slate-600">{row.source} · {row.calibration} · {row.basis.replaceAll('-',' ')} · {row.groupCount} measurement group{row.groupCount===1?'':'s'}</p>
      {outlet&&<p>Digital Takeoff · {outletSummary(outlet)}{outlet.priced>0&&` · ${outlet.priced} priced through Takeoff`}. Markers are part of the count.{outlet.candidates>0&&' Check candidate locations on the plan.'}</p>}
      {incoming&&outletPage?.incoming&&<p className="text-amber-900">Current Intelligence count against saved markers · {outletSummary(outletPage.incoming)}</p>}
      {row.value!==row.original&&<p>Edited in Job Space. Original measurement {amount(row.original,row.unit)}.</p>}
      {reviewed&&<p>Attached to a product. Edit the priced quantity in Quote Builder.</p>}
      {row.sourceNeedsReview&&<p className="text-amber-900">{incoming?.scope==='excluded'?'The current Intelligence scope excludes this item.':incoming?`The current drawing records ${amount(incoming.value,incoming.unit)} (${incoming.basis.replaceAll('-',' ')}) from ${incoming.source}.`:'This quantity has no current verified source in Intelligence.'} Compare it with the priced item in Quote Builder.</p>}
      {excluded&&<p>Reference only. Restore this item to the quote scope in Intelligence to review and attach it. The quantity stays private and out of pricing.</p>}
      {row.status==='held'&&!excluded&&<p>Check the current drawing and scope in Intelligence before editing.</p>}
      {row.status==='changed'&&incoming&&<div className="space-y-2">
       {incoming.scopeOnly
        ?<p>{scopeUpdate?'Scope changed to '+scopeLabels[incoming.scope]+'.':'Source details changed.'} Your saved {amount(row.value,row.unit)} is kept.</p>
        :<p>The current source gives {amount(incoming.value,incoming.unit)} from {incoming.source}. Your saved amount is unchanged.</p>}
       {editable&&<QcButton size="sm" disabled={busy} onClick={()=>void save({operation:'accept',row})}>
        {incoming.scopeOnly?(scopeUpdate?'Apply current scope':'Apply source details'):'Replace saved value with '+amount(incoming.value,incoming.unit)}
       </QcButton>}
      </div>}
      {builder&&editable&&row.status==='current'&&!excluded&&expanded&&<>
       {row.reviewStatus==='projected-only'&&<p>Plan projection only. Check the installed length, including the effect of pitch.</p>}
       {row.reviewStatus==='pending'&&<p>Check the measured scope and any missing runs before pricing.</p>}
       {row.reviewStatus==='held'&&<p>This reference stays out of pricing. Review the product and its calculation in Intelligence.</p>}
       {row.scope==='unknown'&&<p>Confirm that this work belongs in the quote.</p>}
       <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 font-medium">{row.label} ({unit(row.unit)})
         <QcInput className="w-40 text-base md:text-sm" type="number" inputMode={row.unit==='each'?'numeric':'decimal'}
          step={row.unit==='each'?1:.0001} min={row.unit==='each'?1:.0001} max={1e8}
          disabled={busy} value={value} onChange={e=>setDrafts({...drafts,[row.id]:e.target.value})}/>
        </label>
        <QcButton disabled={busy||!valid||!changed} onClick={()=>void save({operation:'edit',row})}>Save measurement</QcButton>
       </div>
       {!valid?<p>Enter a positive {row.unit==='each'?'whole count':'quantity with up to four decimal places'}.</p>
        :changed?<p>Save your edited quantity before attaching a component.</p>
        :row.reviewStatus!=='held'&&!preventDoublePricing&&<AttachmentControls key={row.version} row={row} builder={builder} busy={busy}
          onAttach={(product,confirmed)=>void save({operation:'attach',row,product,confirmed})}/>}
      </>}
     </article>;
      })}
     </div>)}
    {view?.heldItems?.map(item=><p key={item.key} className="border-t border-slate-200 pt-3">
     <strong>{item.label} · {item.value===0?amount(0,item.unit):unit(item.unit)} · Held</strong> — {item.reason}
    </p>)}
    {!!view?.held&&<p>{view.held} requested items still need source or measurement checks in Intelligence.</p>}
   </section>
  </details>
  {error&&<div role="alert" className="space-y-2"><p>{error}</p>
   <QcButton disabled={busy} onClick={()=>{setDrafts({});setActiveId('');setReload(n=>n+1);}}>Reload saved values</QcButton>
   {builder&&<QcButton disabled={busy} onClick={()=>window.location.reload()}>Reload Quote Builder</QcButton>}
  </div>}
 </div>;
}
