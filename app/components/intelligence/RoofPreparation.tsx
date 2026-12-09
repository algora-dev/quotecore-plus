'use client';
import {useEffect,useRef,useState,useMemo} from 'react';
import {QcButton} from '../ui/v2/QcButton';
import {ROOF_REQUIREMENTS,requirementReview} from '@/app/lib/intelligence/roofing/requirements';
import {requestedRequirements,specialRoofReferences} from '@/app/lib/intelligence/roofing/intake-scope';
import {proposalRequirementsRoof} from '@/app/lib/intelligence/roofing/proposal-requirements';
import {coveringProfileEvidence} from '@/app/lib/intelligence/roofing/component-vocabulary';
import type {prepareProposalCosts} from '@/app/lib/intelligence/roofing/native-cost-review';
import type {State} from '@/app/lib/intelligence/owner-pilot/core';
type Match={label:string;items:{name:string;library:string;type:string;family?:string|null;evidence?:string}[]};
type Discovery={matches:Match[];vocabularyAvailable:boolean;proposalCostEnabled:boolean};
type Prepared=ReturnType<typeof prepareProposalCosts>;
const fmt=(v:number)=>v.toLocaleString(undefined,{maximumFractionDigits:2});
export function RoofPreparation({state,busy,read,readProposal}:{state:State;busy:boolean;read:()=>Promise<Discovery>;readProposal:()=>Promise<Prepared>}){
 const [discovery,setDiscovery]=useState<Discovery|null>(null),[error,setError]=useState(''),[prepared,setPrepared]=useState<Prepared|null>(null),[costError,setCostError]=useState(''),[retry,setRetry]=useState(0);
 const readRef=useRef(read);readRef.current=read;const costRef=useRef(readProposal);costRef.current=readProposal;const source=state.source?.hash;
 useEffect(()=>{if(!source||busy||discovery||error)return;let cancelled=false;void readRef.current().then(r=>{if(!cancelled)setDiscovery(r);},e=>{if(!cancelled)setError(e instanceof Error?e.message:'Library lookup unavailable');});return()=>{cancelled=true;};},[source,busy,discovery,error,retry]);
 const p=state.pdfEvidence;const proposal=useMemo(()=>proposalRequirementsRoof(state),[state]);
 // The canonical cost review handles already selected measurement sources.
 const canPrepare=!!proposal&&!p?.selection&&discovery?.proposalCostEnabled===true;
 useEffect(()=>{if(!canPrepare||busy||prepared||costError)return;let cancelled=false;void costRef.current().then(r=>{if(!cancelled)setPrepared(r);},e=>{if(!cancelled)setCostError(e instanceof Error?e.message:'Candidate costs unavailable');});return()=>{cancelled=true;};},[canPrepare,busy,prepared,costError,retry]);
 const requested=requestedRequirements(state.scope),refs=specialRoofReferences(state.dossier,source),family=coveringProfileEvidence(state);
 const concepts=ROOF_REQUIREMENTS.map(([id,label])=>({id,label})).filter(r=>requested.size===0||requested.has(r.id));
 const rows=proposal?requirementReview(proposal).filter(r=>requested.size===0||requested.has(r.id)):[];
 const matches=discovery?.matches;const missing=concepts.filter(c=>matches&&!matches.find(m=>m.label===c.label)?.items.length);
 const measured=rows.filter(r=>r.observedQuantity?.value!=null),flats=proposal?.faces.filter(f=>f.pitch===0)??[];
 return <section className="qc-owner-card" id="qc-prepared-estimate" aria-label="Estimate preparation"><h2>Prepared requirements</h2><p>Measured items are retained independently of pricing. Product suggestions use existing component names, call names, native slots and available company concepts.</p>
 {family&&<p>Roof covering family evidence: <strong>{family}</strong>. Confirm actual profile, gauge, finish and suitability.</p>}
 {error?<><p role="status">{error}</p><QcButton disabled={busy} onClick={()=>{setError('');setRetry(x=>x+1);}}>Retry library search</QcButton></>:matches?<p>{concepts.length-missing.length} of {concepts.length} requested requirement groups have possible library matches.</p>:<p role="status">{busy?'Waiting for the current operation…':'Finding possible company components…'}</p>}
 {discovery&&!discovery.vocabularyAvailable&&<p>Company concept settings could not be read. Discovery is using native names, call names and slots only.</p>}
 {proposal&&!p?.selection&&<><p className="qc-owner-warning">Derived roof proposal: measurements and any costs below require review. This route does not yet support transfer to a native quote.</p>{discovery&&!discovery.proposalCostEnabled&&<p className="qc-owner-warning">Conditional proposal pricing is not enabled in this environment. Measurements are retained below.</p>}{requested.size===0&&<p className="qc-owner-warning">This job has no structured intake scope. For automatic cost preparation, start a new estimate and select the requested work. Existing measurements are retained.</p>}{canPrepare&&!prepared&&!costError&&<p role="status">{busy?'Waiting for the current operation…':'Preparing conditional native costs…'}</p>}{costError&&<><p role="status">{costError}</p><QcButton disabled={busy} onClick={()=>{setCostError('');setRetry(x=>x+1);}}>Retry cost preparation</QcButton></>}{prepared?.estimate&&<p><strong>Conditional direct costs: {prepared.estimate.currency} {fmt(prepared.estimate.costs.direct)}</strong> · partial, before margins/tax</p>}
 <div className="qc-owner-table"><table><thead><tr><th>Measured item</th><th>Candidate quantity</th><th>Product / review</th></tr></thead><tbody>{measured.map(r=>{const line=prepared?.estimate?.lines.find(l=>l.requirement===r.id),m=matches?.find(m=>m.label===r.label);return <tr key={r.id}><td>{r.label}</td><td>{fmt(r.observedQuantity!.value!)} {r.observedQuantity!.unit==='m2'?'m²':r.observedQuantity!.unit}{!r.quantity&&<p>Partial only</p>}</td><td>{line?<>{line.name} · {prepared!.estimate!.currency} {fmt(line.materialCost+line.labourCost)}<p>Check product and measurement</p></>:<>{m?.items.length?'Unpriced — possible products':'Unpriced — component selection or custom estimate still required'}<p>{prepared?.held.find(h=>h.requirement===r.id)?.reason??r.reason}</p></>}</td></tr>;})}</tbody></table></div>
 {!measured.length&&<p>No usable aggregate physical measurement established yet. Review the proposed roof and calibration.</p>}
 <details><summary>Requirements still needing evidence ({rows.length-measured.length})</summary>{rows.filter(r=>r.observedQuantity?.value==null).map(r=><p key={r.id}>{r.label}: {r.reason}</p>)}</details></>}
 {matches&&<details><summary>Possible products and libraries</summary>{concepts.map(c=><div key={c.id}><strong>{c.label}</strong><p>{matches.find(m=>m.label===c.label)?.items.map(i=>`${i.name} (${i.library}${i.family?', '+i.family:''})`).join(' · ')||'No reliable name/category match; retain requirement for review'}</p></div>)}</details>}
 <h3>Additional roof features</h3>{flats.map(f=><p key={f.id}>{f.id}: flat candidate · {fmt(f.projected)} m² projected. Confirm covering, level, drainage and separate pricing.</p>)}
 {refs.length?<details open><summary>Drawing references to check ({refs.length})</summary>{refs.map(r=><p key={`${r.page}:${r.excerpt}`}>Page {r.page}: {r.excerpt}</p>)}<p>Text references are not confirmed installed features or measured quantities.</p></details>:<p>Check flat/lower roofs, dormers, Dutch gables, chimneys, openings and special flashings visually; absence of text is not absence of a feature.</p>}
 </section>;
}
