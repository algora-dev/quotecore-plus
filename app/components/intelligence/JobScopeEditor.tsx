'use client';
import {useEffect,useMemo,useState} from 'react';
import {QcButton} from '../ui/v2/QcButton';
import type {State} from '@/app/lib/intelligence/owner-pilot/core';
import type {CanonicalRoof} from '@/app/lib/intelligence/roofing/canonical-review';
import {requirementReview,type ScopeDecision} from '@/app/lib/intelligence/roofing/requirements';
import {parseScopeText,requestedRequirements,roofScopeGroups,scopeText,type RoofScopeGroup} from '@/app/lib/intelligence/roofing/intake-scope';

type Props={state:State;candidate:CanonicalRoof|null;current:boolean;busy:boolean;focusRequirement?:string;saveRequested:(scope:string)=>Promise<unknown>;saveDecision:(decision:{sourceHash:string;fingerprint:string;requirements:string[];applicability:ScopeDecision['applicability'];reason:string;approved:true})=>Promise<unknown>};

/** The existing job scope and native decision history, in one current review.
 * Selecting a category requests work; only the explicit decision button records
 * exclusions. Original observations and all unselected requirements survive. */
export function JobScopeEditor({state:s,candidate,current,busy,focusRequirement,saveRequested,saveDecision}:Props){
 const parsed=useMemo(()=>parseScopeText(s.scope),[s.scope]);
 const [groups,setGroups]=useState<RoofScopeGroup[]>(parsed?.groups??[]),[note,setNote]=useState(parsed?.note??s.scope),[selected,setSelected]=useState<string[]>([]),[applicability,setApplicability]=useState<ScopeDecision['applicability']>('excluded'),[reason,setReason]=useState('');
 const requested=useMemo(()=>requestedRequirements(s.scope),[s.scope]),rows=useMemo(()=>candidate?requirementReview(candidate,s.roofScopeHistory).filter(row=>requested.has(row.id)):[],[candidate,s.roofScopeHistory,requested]);
 useEffect(()=>{setGroups(parsed?.groups??[]);setNote(parsed?.note??s.scope);},[s.scope,parsed]);
 useEffect(()=>{setSelected(focusRequirement&&rows.some(row=>row.id===focusRequirement)?[focusRequirement]:[]);setReason('');},[candidate?.sourceHash,candidate?.inputFingerprint,focusRequirement]);
 const requestedValid=groups.length>0&&note.trim().length<=3000,nextScope=requestedValid?scopeText(groups,note):'';
 const canDecide=current&&!!candidate&&/^[a-f0-9]{64}$/.test(candidate.inputFingerprint)&&selected.length>0&&selected.every(id=>rows.some(row=>row.id===id))&&!!reason.trim();
 return <section className="qc-owner-card" aria-label="Current job scope"><h3>Job scope</h3><p>Keep the work this job needs. Record exclusions with a reason; missing measurements remain visible until the work is measured or explicitly excluded.</p>
  {rows.length>0&&<fieldset disabled={busy} className="qc-owner-form"><legend>Review individual items</legend><div className="qc-owner-scope">{rows.map(row=><label key={row.id} className="qc-owner-scope-choice" data-selected={selected.includes(row.id)}><input type="checkbox" aria-label={`Select ${row.label} for scope decision`} checked={selected.includes(row.id)} onChange={e=>setSelected(previous=>e.target.checked?[...previous,row.id]:previous.filter(id=>id!==row.id))}/><span>{row.label}<small className="block">{row.applicability==='excluded'?'Excluded from this job':row.quantity?.value!=null?'Measured candidate':'Quantity not established'}{row.decision?` · ${row.decision.reason}`:''}</small></span></label>)}</div>
   <label>Decision for selected items<select className="qc-owner-input" value={applicability} onChange={e=>setApplicability(e.target.value as ScopeDecision['applicability'])}><option value="excluded">Exclude from this job</option><option value="applicable">Include in this job</option><option value="unknown">Leave scope unconfirmed</option></select></label>
   <label>Reason or source reference<textarea className="qc-owner-input" rows={2} maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/></label>
   <QcButton variant="primary" disabled={busy||!canDecide} onClick={()=>candidate&&void saveDecision({sourceHash:candidate.sourceHash,fingerprint:candidate.inputFingerprint,requirements:selected,applicability,reason:reason.trim(),approved:true})}>Save selected scope and recalculate</QcButton>
   {!current&&<p>Finish the current preparation before changing individual scope decisions.</p>}
  </fieldset>}
  <details open={!parsed||!rows.length}><summary>Requested work and job instructions</summary><p>Choose the work to prepare. Use individual scope decisions above to exclude a specific item while retaining the rest of its category.</p><fieldset disabled={busy}><legend>Work to prepare</legend><div className="qc-owner-scope">{roofScopeGroups.map(([id,label])=><label key={id} className="qc-owner-scope-choice" data-selected={groups.includes(id)}><input type="checkbox" checked={groups.includes(id)} onChange={e=>setGroups(previous=>e.target.checked?[...previous,id]:previous.filter(value=>value!==id))}/>{label}</label>)}</div></fieldset>
   <label>Additional job instructions<textarea className="qc-owner-input" rows={4} maxLength={3000} value={note} disabled={busy} onChange={e=>setNote(e.target.value)}/></label>
   {!parsed&&<p>The saved instructions are retained here. Choose the work categories before saving a structured request.</p>}
   <QcButton variant="primary" disabled={busy||!requestedValid||nextScope===s.scope} onClick={()=>void saveRequested(nextScope)}>Save scope and recalculate</QcButton>
  </details>
 </section>;
}
