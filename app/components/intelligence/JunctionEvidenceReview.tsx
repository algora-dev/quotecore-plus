'use client';

import {useEffect,useRef,useState} from 'react';
import type {Plan,State} from '@/app/lib/intelligence/owner-pilot/core';
import {junctionEvidenceIssues,type JunctionMark} from '@/app/lib/intelligence/owner-pilot/junction-evidence';
import {savedJunctionEvidence,type JunctionReviewTarget} from '@/app/lib/intelligence/owner-pilot/image-junction-review';
import {imageFaceLabel} from '@/app/lib/intelligence/owner-pilot/image-junction-decisions';
import {retainedPitchPlans} from '@/app/lib/intelligence/owner-pilot/pitch-support-pages';
import {QcButton} from '../ui/v2/QcButton';
import {DrawingEvidenceDetail} from './DrawingEvidenceDetail';
import {readRetainedPlanImage} from './native-plan-preview';
import {renderJobPdfPage} from './job-pdf-render';

const junctionLabels={
 continuous:'Connected roof planes', 'wall-abutment':'Roof meets a wall', step:'Different roof levels',
 separate:'Separate roof planes', unknown:'Connection unclear',
};

export function JunctionEvidenceReview({state,targets,edges,busy,openPlan,openSource,onLocate,onReview}:{
 state:State;targets:JunctionReviewTarget[];edges:readonly {id:string;label:string}[];busy:boolean;openPlan?:()=>Promise<string>;openSource?:()=>Promise<string>;
 onLocate:(edgeId:string)=>void;onReview?:(edgeId:string)=>Promise<unknown>;
}){
 const frames=[state.plan!,...retainedPitchPlans(state)],sourceHash=state.source!.hash;
 return <section className="qc-owner-card" aria-label="Roof junction review">
  <h4>Roof junctions to check</h4>
  {targets.map(review=>{
   const saved=savedJunctionEvidence(state,review)?.evidence;
   const {edgeId,faceId,adjacentFaceIds,fits}=review.target;
   const edgeLabel=edges.find(edge=>edge.id===edgeId)?.label;
   const residual=Math.round(Math.max(...(fits??[]).map(fit=>fit.residualMm)));
   return <div key={review.key} className="qc-owner-form">
    <p><strong>{edgeLabel&&`${edgeLabel} · `}{[faceId,...adjacentFaceIds].map(imageFaceLabel).join(' / ')}</strong> · Join gap around {residual.toLocaleString()} mm</p>
    {saved ? <>
     <p><strong>{saved.kind==='unknown'?'Join still needs review':`AI suggestion · ${junctionLabels[saved.kind]}`}</strong></p>
     <p>{saved.reason}</p>
     {saved.issues?.length?<ul>{saved.issues.map(issue=>junctionEvidenceIssues[issue]?<li key={issue}>{junctionEvidenceIssues[issue]}</li>:null)}</ul>:null}
     {!!saved.marks.length&&<EvidenceDetails marks={saved.marks} frames={frames} sourceHash={sourceHash} openPlan={openPlan} openSource={openSource}/>}
    </> : <p>Check whether these faces meet at the same height, at a wall, or at different roof levels.</p>}
    <div className="qc-owner-actions">
     <QcButton size="sm" onClick={()=>onLocate(edgeId)}>Show join on plan</QcButton>
     {!saved&&onReview&&<QcButton size="sm" disabled={busy} onClick={()=>void onReview(edgeId)}>
      Check this join with AI (1 request)
     </QcButton>}
    </div>
   </div>;
  })}
 </section>;
}

function EvidenceDetails(props:Parameters<typeof JunctionMarks>[0]){
 const [expanded,setExpanded]=useState(false);
 return <details onToggle={event=>setExpanded(event.currentTarget.open)}>
  <summary>See marked drawing evidence</summary>
  {expanded&&<JunctionMarks {...props}/>}
 </details>;
}

function JunctionMarks({marks,frames,sourceHash,openPlan,openSource}:{
 marks:JunctionMark[];frames:Plan[];sourceHash:string;openPlan?:()=>Promise<string>;openSource?:()=>Promise<string>;
}){
 const [selected,setSelected]=useState(0);
 const mark=marks[selected]??marks[0],frame=frames.find(item=>item.page===mark.page&&item.hash===mark.imageHash);
 return <>
  <label>Evidence mark
   <select className="qc-owner-input" value={selected} onChange={event=>setSelected(Number(event.target.value))}>
    {marks.map((item,index)=><option key={index} value={index}>Page {item.page} · {item.view} · {item.kind.replace('-',' ')}</option>)}
   </select>
  </label>
  {frame&&<JunctionMarkImage key={`${frame.page}:${frame.hash}`} mark={mark} frame={frame} sourceHash={sourceHash}
   openPlan={frame.page===frames[0].page&&frame.hash===frames[0].hash?openPlan:undefined} openSource={openSource}/>}
 </>;
}

function JunctionMarkImage({mark,frame,sourceHash,openPlan,openSource}:{
 mark:JunctionMark;frame:Plan;sourceHash:string;openPlan?:()=>Promise<string>;openSource?:()=>Promise<string>;
}){
 const open=useRef({openPlan,openSource});open.current={openPlan,openSource};
 const [preview,setPreview]=useState(''),[failed,setFailed]=useState(false);
 useEffect(()=>{
  const controller=new AbortController();
  let url='';
  void (async()=>{
   try{
    let blob:Blob;
    if(open.current.openPlan)blob=await readRetainedPlanImage(await open.current.openPlan(),frame,controller.signal);
    else {
     if(!open.current.openSource||!frame.renderFrame)throw Error('Supporting drawing unavailable');
     const page=await renderJobPdfPage(await open.current.openSource(),sourceHash,frame.page,controller.signal);
     const expected=frame.renderFrame;
     if(page.frame.rotation!==expected.rotation||Math.abs(page.frame.width-expected.width)>1e-3||
        Math.abs(page.frame.height-expected.height)>1e-3)throw Error('Supporting drawing frame changed');
     blob=page.blob;
    }
    if(!controller.signal.aborted){url=URL.createObjectURL(blob);setPreview(url);}
   }catch{if(!controller.signal.aborted)setFailed(true);}
  })();
  return ()=>{controller.abort();if(url)URL.revokeObjectURL(url);};
 },[frame,sourceHash]);
 return preview ? <DrawingEvidenceDetail plan={frame} background={preview} a={mark.a} b={mark.b}
  label={`${mark.view} · page ${mark.page} junction evidence`}/> : <p role="status">{failed?'Drawing mark preview unavailable.':'Loading drawing mark…'}</p>;
}
