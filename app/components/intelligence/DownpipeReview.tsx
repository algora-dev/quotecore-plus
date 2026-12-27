'use client';

import {useState} from 'react';
import {QcButton} from '../ui/v2/QcButton';
import {drainageJurisdictions,type JobDrainageRule} from '@/app/lib/intelligence/owner-pilot/drainage-rule';
import {reviewedDownpipeRuns,type DownpipeDraft,type DownpipeRun} from '@/app/lib/intelligence/structured-geometry/downpipe-review';

type Props = {
  settings: JobDrainageRule;
  runs: DownpipeRun[];
  drafts: DownpipeDraft[];
  notes: {page:number;excerpt:string}[];
  busy: boolean;
  save?: (draft:DownpipeDraft & {reset?:boolean})=>Promise<unknown>;
};

const area = (value: number | null) => value===null ? 'to check' : `${value.toLocaleString(undefined,{maximumFractionDigits:2})} m²`;

export function DownpipeReview({settings,runs,drafts,notes,busy,save}: Props) {
  if (!settings.rule.enabled || !runs.length && !notes.length) return null;
  const {items,markers,total,pendingRuns}=reviewedDownpipeRuns(runs,drafts);
  return <details className="qc-owner-form">
    <summary>Downpipes · {total} pending{total>0&&<> · {markers.length} candidate {markers.length===1?'marker':'markers'} · {total-markers.length} unlocated</>}
      {pendingRuns>0?` · ${pendingRuns} gutter ${pendingRuns===1?'run':'runs'} to check`:''}</summary>
    {!!markers.length&&<p>Candidate markers show possible outlet locations. Check the positions and falls on the drawing.</p>}
    <p>Review outlet positions, drops and discharge in one pass. Capacity unchecked for {drainageJurisdictions[settings.rule.jurisdiction]}. You can continue measuring or save the job while these quantities are pending.</p>
    {notes.length>0&&<details><summary>Drawing outlet notes ({notes.length})</summary><ul>
      {notes.map((note,index)=><li key={index}>Page {note.page} · {note.excerpt}</li>)}
    </ul></details>}
    {items.map(({run,draft},index)=>{
      return <DownpipeRunReview key={JSON.stringify([run.binding,draft,run.count,run.dropM])} run={run} index={index}
        draft={draft} busy={busy} save={save}/>;
    })}
  </details>;
}

function DownpipeRunReview({run,index,draft,busy,save}: {
  run:DownpipeRun;index:number;draft?:DownpipeDraft;busy:boolean;save:Props['save'];
}) {
  const initialCount = draft ? draft.count : run.count;
  const initialDrop = draft ? draft.dropM : run.dropM;
  const [count,setCount] = useState(initialCount===null?'':String(initialCount));
  const [drop,setDrop] = useState(initialDrop===null?'':String(initialDrop));
  const [status,setStatus] = useState('');
  const countValue = count===''?null:Number(count), dropValue = drop===''?null:Number(drop);
  const valid = (countValue===null || Number.isInteger(countValue)&&countValue>=0&&countValue<=1000) &&
    (dropValue===null || countValue!==0&&Number.isFinite(dropValue)&&dropValue>0&&dropValue<=100);
  const changed = countValue!==initialCount || dropValue!==initialDrop;
  async function persist(reset = false) {
    setStatus('');
    const result = await save?.({runId:run.id,binding:run.binding,count:reset?null:countValue,dropM:reset?null:dropValue,reset});
    if (result===false) setStatus('Draft could not be saved. Refresh the job before retrying.');
  }
  return <article className="qc-owner-card">
    <strong>Gutter run {index+1} · {initialCount===null?'Count to check':`${initialCount} pending`}</strong>
    {initialCount!==null&&initialCount>0&&<p>{run.marker?'1 candidate marker':'No candidate marker'} · {initialCount-(run.marker?1:0)} unlocated</p>}
    <p>{run.edges.map(edge=>edge.label).join(' + ')}{run.faces.length>0?` · Adjacent faces ${run.faces.map(face=>face.label).join(', ')}`:''}</p>
    <p>{run.reason}</p>
    <p>Projected area {area(run.projectedM2)} · Sloping area {area(run.slopingM2)}</p>
    <p>{initialDrop===null?'Vertical drop to check':`${initialDrop} m per pipe · ${draft?'Job draft':'One-storey allowance'}`}. Check from the outlet to the actual receiver in the elevation. Allow for offsets and fittings separately.</p>
    {save&&<form onSubmit={event=>{event.preventDefault();if(valid&&changed&&!busy)void persist();}}>
      <fieldset className="qc-owner-form m-0 min-w-0 border-0 p-0" disabled={busy}>
        <legend>Edit pending quantities</legend>
        <div className="qc-owner-grid">
          <label>Downpipe count (each)<input className="qc-owner-input" type="number" min="0" max="1000" step="1" value={count} onChange={event=>setCount(event.target.value)}/></label>
          <label>Vertical drop per pipe (m)<input className="qc-owner-input" type="number" min="0" max="100" step="any" value={drop} onChange={event=>setDrop(event.target.value)}/></label>
        </div>
        <div className="qc-owner-actions">
          <QcButton type="submit" disabled={!valid||!changed}>Save pending quantities</QcButton>
          {draft&&<QcButton type="button" variant="ghost" onClick={()=>void persist(true)}>Use rule suggestion</QcButton>}
        </div>
        {status&&<p role="status">{status}</p>}
      </fieldset>
    </form>}
  </article>;
}
