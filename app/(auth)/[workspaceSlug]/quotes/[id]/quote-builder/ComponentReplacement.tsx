'use client';
import { useId, useState } from 'react';
import { QcDialog } from '@/app/components/ui/v2/QcDialog';
import { QcButton } from '@/app/components/ui/v2/QcButton';
import { QcField, QcSelect } from '@/app/components/ui/v2/QcField';
import { formatCurrency } from '@/app/lib/currency/currencies';
import type { ComponentLibraryRow, QuoteComponentRow, QuoteComponentEntryRow, QuoteRoofAreaRow } from '@/app/lib/types';
import { compatibleReplacementType } from '@/app/lib/quotes/component-replacement';
import { previewComponentReplacement,confirmComponentReplacement } from './component-replacement-actions';
type Preview=Extract<Awaited<ReturnType<typeof previewComponentReplacement>>,{kind:'preview'}>;
export function ComponentReplacement({quoteId,collectionId,components,library,areas,initialId,onClose,onSaved}:{quoteId:string;collectionId?:string|null;components:QuoteComponentRow[];library:ComponentLibraryRow[];areas:QuoteRoofAreaRow[];initialId:string;onClose:()=>void;onSaved:(component:QuoteComponentRow,entries:QuoteComponentEntryRow[])=>void}){
 const id=useId(),[source,setSource]=useState(initialId),[target,setTarget]=useState(''),[preview,setPreview]=useState<Preview|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[zero,setZero]=useState(false),[uncertain,setUncertain]=useState(false);
 const c=components.find(x=>x.id===source);
 const choices=library.filter(x=>c&&x.id!==c.component_library_id&&(!collectionId||x.collection_id===collectionId)&&x.is_active===true&&x.is_system===false&&x.pricing_setup_practice===false&&x.component_type===c.component_type&&compatibleReplacementType(c.measurement_type,x.measurement_type));
 const reset=()=>{setPreview(null);setError('');setZero(false);};
 async function prepare(){setBusy(true);reset();try{const result=await previewComponentReplacement(quoteId,source,target);if(result.kind==='held')setError(result.message);else setPreview(result);}catch(e){setError(e instanceof Error?e.message:'Could not preview replacement.');}finally{setBusy(false);}}
 async function apply(){if(!preview||uncertain)return;setBusy(true);setError('');try{const result=await confirmComponentReplacement(quoteId,source,target,preview.fingerprint,zero);onSaved(result.component,result.entries);onClose();}catch(e){setPreview(null);setUncertain(true);setError(e instanceof Error?e.message:'Could not verify replacement. Reopen the draft before retrying.');}finally{setBusy(false);}}
 const money=(n:number)=>formatCurrency(n,preview?.summary.currency??'NZD');const p=preview?.summary;
 return <QcDialog open onRequestClose={onClose} pending={busy} size="md" title="Change Smart Component" description="Keep the measurement and drawing. Replace the component that supplies the native pricing and purchasing rules." footer={<><QcButton onClick={onClose} disabled={busy}>Close</QcButton>{p?<QcButton variant="primary" disabled={busy||uncertain||p.zeroRate&&!zero} onClick={apply}>Confirm replacement</QcButton>:<QcButton variant="primary" disabled={busy||uncertain||!source||!target} onClick={prepare}>Preview replacement</QcButton>}</>}>
  <div className="space-y-3">
   <QcField label="Measured component" htmlFor={`${id}-source`}><QcSelect id={`${id}-source`} value={source} disabled={busy||uncertain} onChange={e=>{setSource(e.target.value);setTarget('');reset();}}><option value="">Choose a measured component</option>{components.filter(x=>x.component_library_id).map(x=><option key={x.id} value={x.id}>{x.name} · {areas.find(a=>a.id===x.quote_roof_area_id)?.label??'Whole job'}</option>)}</QcSelect></QcField>
   <QcField label="Replacement Smart Component" htmlFor={`${id}-target`} help="Only compatible measurement types and component roles appear. The server also checks the saved pitch, geometry, rates and purchasing basis."><QcSelect id={`${id}-target`} value={target} disabled={busy||!c||uncertain} onChange={e=>{setTarget(e.target.value);reset();}}><option value="">Choose replacement</option>{choices.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</QcSelect></QcField>
   {c&&!choices.length&&<p className="qc-help">No compatible verified component in the loaded library. Add one to the draft collection through the existing library tools.</p>}
   {p&&<div className="qc-surface space-y-2 p-3"><strong>{p.oldName} → {p.newName}</strong><p>{p.entryCount} source measurement(s), {p.drawingCount} drawing record(s) retained. Raw quantity {p.rawQuantity.toLocaleString()} ({p.measurementType}, {p.measurementBasis}, canonical metric where applicable).</p><p>Adjusted quantity: {p.oldQuantity.toLocaleString()} → {p.newQuantity.toLocaleString()}{p.pricedQuantity!==null?` · ${p.pricedQuantity} purchasing units/packs`:''}</p><p>Material: {money(p.oldMaterial)} → {money(p.newMaterial)}</p><p>Labour: {money(p.oldLabour)} → {money(p.newLabour)}</p><p>Direct cost: {money(p.oldMaterial+p.oldLabour)} → <strong>{money(p.newMaterial+p.newLabour)}</strong></p><p className="qc-help">No redraw or remeasurement. Waste and purchasing settings are recalculated from the replacement library component. Existing quote margins and taxes are not changed.</p>{p.zeroRate&&<label className="flex gap-2 items-start"><input type="checkbox" checked={zero} onChange={e=>setZero(e.target.checked)} disabled={busy}/> I reviewed the zero material/pack or labour rate and confirm it is intentional.</label>}</div>}
   {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}{uncertain&&<p className="qc-help">Close and reopen the draft to check its current state before trying again.</p>}
  </div>
 </QcDialog>;
}
