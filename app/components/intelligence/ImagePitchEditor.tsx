'use client';
import {useState} from 'react';
import {QcButton} from '../ui/v2/QcButton';
import type {State} from '@/app/lib/intelligence/owner-pilot/core';
import {currentPageScan} from '@/app/lib/intelligence/owner-pilot/page-image-binding';
import {applyImagePitchCorrection} from '@/app/lib/intelligence/owner-pilot/image-corrections';
import {imageRoofReview} from '@/app/lib/intelligence/owner-pilot/image-scale-evidence';

/** Owner evidence changes the native derived candidate. The original model
 * response remains immutable and can be restored with blank overrides. */
export function ImagePitchEditor({state,busy,save}:{state:State;busy:boolean;save:(correction:Record<string,unknown>)=>Promise<unknown>}){
 const source=state.source!,plan=state.plan!,scan=currentPageScan(state);
 if(!source||!plan||!scan)return <p>A retained image interpretation is required before editing its roof pitches.</p>;
 return <PitchFields key={`${source.hash}:${plan.hash}:${plan.page}:${scan.requestId}:${state.imagePitchCorrection?.version??0}`} state={state} busy={busy} save={save}/>;
}
function PitchFields({state,busy,save}:{state:State;busy:boolean;save:(correction:Record<string,unknown>)=>Promise<unknown>}){
 const source=state.source!,plan=state.plan!,scan=currentPageScan(state)!,effective=applyImagePitchCorrection(source,plan,scan,state.imagePitchCorrection);
 const [values,setValues]=useState(effective.geometry.faces.map(f=>f.pitch===null?'':String(f.pitch))),[evidence,setEvidence]=useState(''),[confirmed,setConfirmed]=useState(false);
 const {pitchIssue,coverageIssue,pitchEvidence}=imageRoofReview(state);
 const confirmAll=new Set(pitchEvidence.map(item=>item.degrees)).size>1;
 const valid=values.every(value=>value.trim()?Number.isFinite(Number(value))&&Number(value)>=0&&Number(value)<=75:!confirmAll);
 const faces=values.flatMap((value,index)=>value.trim()&&(confirmAll||Number(value)!==scan.geometry.faces[index].pitch)?[{faceId:`scan-face-${index+1}`,pitch:Number(value)}]:[]);
 return <section className="qc-owner-card"><h3>Review image roof pitches</h3>
  {pitchIssue&&<p className="qc-owner-warning">{pitchIssue}</p>}
  <p>Use the labelled pitch from the original drawing or another verified job document. Face numbers match the plan and 3D review. {coverageIssue?'Changes apply only to the scanned faces. Use Digital Takeoff to trace missing areas.':'Saving recalculates the native roof areas and prices.'}</p>
  <p>{confirmAll?'Confirm the pitch of every face against the source.':'Leave a field blank to use its original scan value.'} The original interpretation remains saved.</p>
  <div className="qc-owner-grid">{scan.geometry.faces.map((face,index)=><label key={index}>Face {index+1} · {face.name} · pitch (degrees)<input className="qc-owner-input" type="number" min="0" max="75" step="any" disabled={busy} value={values[index]} placeholder={face.pitch===null?'Unknown':String(face.pitch)} onChange={e=>{const value=e.target.value;setValues(old=>old.map((v,i)=>i===index?value:v));setConfirmed(false);}}/></label>)}</div>
  {!valid&&<p role="alert" className="qc-owner-warning">{confirmAll?'Enter a supported pitch from 0 to 75 degrees for every face.':'Enter a supported pitch from 0 to 75 degrees, or leave the field blank.'}</p>}
  <label>Where the pitch is shown<input className="qc-owner-input" maxLength={1000} disabled={busy} value={evidence} placeholder="For example: roof plan page 4, pitch note beside Face 2" onChange={e=>{setEvidence(e.target.value);setConfirmed(false);}}/></label>
  <label className="qc-owner-check"><input type="checkbox" checked={confirmed} disabled={busy||!valid||!evidence.trim()} onChange={e=>setConfirmed(e.target.checked)}/>I checked these pitches against the job's source information.</label>
  <div className="qc-owner-actions"><QcButton disabled={busy} onClick={()=>{setValues(scan.geometry.faces.map(f=>f.pitch===null?'':String(f.pitch)));setConfirmed(false);}}>Restore original scan pitches</QcButton><QcButton variant="primary" disabled={busy||!valid||!confirmed||!evidence.trim()} onClick={()=>void save({sourceHash:source.hash,imageHash:plan.hash,page:plan.page,scanId:scan.requestId,confirmed:true,evidence:evidence.trim(),faces})}>Apply pitches and recalculate</QcButton></div>
 </section>;
}
