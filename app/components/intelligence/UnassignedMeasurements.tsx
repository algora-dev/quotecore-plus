'use client';
import {useEffect,useState} from 'react';
import type {DraftView,DraftMeasurementView} from '@/app/lib/intelligence/owner-pilot/unassigned-measurements.server';
import {QcButton} from '../ui/v2/QcButton';

type Props={quoteId:string;jobId:string;sources:{id:string;name:string}[]};
const unit=(value:string)=>value==='m2'?'m²':value;
const amount=(value:number,u:string)=>value.toLocaleString(undefined,{maximumFractionDigits:4})+' '+unit(u);
type Result={measurements?:DraftView;url?:string;error?:string};

async function request(body:Record<string,unknown>,signal?:AbortSignal){
 const response=await fetch('/api/intelligence-owner',{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},signal,body:JSON.stringify(body)});
 const result=await response.json() as Result;
 if(!response.ok||result.error)throw Error(result.error??'Could not read the saved job. Please retry.');
 return result;
}

export function UnassignedMeasurements({quoteId,jobId,sources}:Props){
 const [view,setView]=useState<DraftView>();
 const [message,setMessage]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [drafts,setDrafts]=useState<Record<string,string>>({});
 const [reload,setReload]=useState(0);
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
 async function save(row:DraftMeasurementView,operation:'edit'|'accept'){
  if(!view||busy)return;
  setBusy(true);setError('');setMessage('');
  try{
   const result=await request({action:'native-workspace-measurements',id:jobId,quoteId,operation,revision:view.revision,
    measurementId:row.id,version:row.version,...(operation==='accept'?{fingerprint:row.incoming?.fingerprint}:{value:Number(drafts[row.id])})});
   const updated=result.measurements?.rows.find(item=>item.id===row.id);
   if(!result.measurements||!updated||updated.version!==row.version+1)throw Error('Save was not confirmed. Reload the saved values.');
   setView(result.measurements);
   setDrafts(previous=>Object.fromEntries(Object.entries(previous).filter(([id])=>{
    const current=view.rows.find(item=>item.id===id),fresh=result.measurements?.rows.find(item=>item.id===id);
    return id!==row.id&&fresh?.status==='current'&&fresh.version===current?.version;
   })));
   setMessage(updated.label+' saved at '+amount(updated.value,updated.unit)+'. Quote totals are unchanged.');
  }catch(err){setError(err instanceof Error?err.message:'Save was not confirmed.');}
  finally{setBusy(false);}
 }
 return <div className="mt-3 space-y-3" data-qc-ui="v2">
  {!!sources.length&&<details>
   <summary className="cursor-pointer font-medium">Retained drawings and files ({sources.length})</summary>
   <div className="mt-2 flex flex-wrap gap-2">{sources.map(source=><QcButton key={source.id} size="sm" disabled={busy} onClick={()=>void openSource(source.id)}>{source.name} ↗</QcButton>)}</div>
  </details>}
  <section aria-label="Unassigned measurements" aria-busy={busy} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
   <h3 className="font-semibold">Unassigned measurements</h3>
   <p className="text-sm text-slate-600">Private to this job. These quantities stay out of the customer quote and totals. Choose products in Intelligence when you are ready to review an estimate.</p>
   {!view&&!error&&<p role="status">Checking saved quantities…</p>}
   {view&&!view.rows.length&&<p>No unassigned measurements saved yet. Open the source review to check the drawing or confirm its scale.</p>}
   {!!view?.held&&<p>{view.held} requested items still need source or measurement checks in Intelligence.</p>}
   {view?.rows.map(row=>{
    const value=drafts[row.id]??String(row.value),n=Number(value);
    const valid=Number.isFinite(n)&&n>0&&n<=1e8&&Number(n.toFixed(4))===n&&n!==row.value&&(row.unit!=='each'||Number.isInteger(n));
    return <article key={row.id} className="space-y-2 border-t border-slate-200 pt-3">
     <strong>{row.label} · {amount(row.value,row.unit)}</strong>
     <p className="text-xs text-slate-600">{row.source} · {row.calibration} · {row.basis.replaceAll('-',' ')} · {row.groupCount} measurement groups</p>
     {row.scope==='unknown'&&<p>Scope still needs confirmation.</p>}
     {row.value!==row.original&&<p>Edited in Job Space. Original measurement {amount(row.original,row.unit)}.</p>}
     {row.status==='held'&&<p>Saved from a previous drawing or scope. Check the active source in Intelligence before editing.</p>}
     {row.status==='reviewed'&&<p>Transferred to a product. Edit its quantity in the builder. This is the saved source record.</p>}
     {row.status==='changed'&&row.incoming&&<div className="space-y-2">
      <p>The new drawing or calculation gives {amount(row.incoming.value,row.incoming.unit)} from {row.incoming.source}. Your saved amount is unchanged.</p>
      {view.editable&&<QcButton size="sm" disabled={busy} onClick={()=>void save(row,'accept')}>Replace saved value with {amount(row.incoming.value,row.incoming.unit)}</QcButton>}
     </div>}
     {view.editable&&row.status==='current'&&<div className="flex flex-wrap items-end gap-3">
      <label className="grid gap-1 text-sm font-medium">{row.label} ({unit(row.unit)})
       <input className="w-40 rounded-lg border border-slate-300 px-3 py-2 text-base md:text-sm" type="number" inputMode="decimal" step={row.unit==='each'?1:.0001} min={row.unit==='each'?1:.0001}
        disabled={busy} value={value} onChange={e=>setDrafts({...drafts,[row.id]:e.target.value})}/>
      </label>
      <QcButton disabled={busy||!valid} onClick={()=>void save(row,'edit')}>Save measurement</QcButton>
     </div>}
    </article>;
   })}
   {message&&<p role="status">{message}</p>}
   {error&&<div role="alert"><p>{error}</p><QcButton disabled={busy} onClick={()=>{setDrafts({});setReload(n=>n+1);}}>Reload saved values</QcButton></div>}
  </section>
 </div>;
}
