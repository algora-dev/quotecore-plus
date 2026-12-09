'use client';
import {useId,type KeyboardEvent} from 'react';
import {QcButton} from '../ui/v2/QcButton';
import {useRoofSvgViewport} from './useRoofSvgViewport';
import {RoofSvgLabels} from './RoofSvgLabels';
import type {RoofReviewView,RoofReviewEdge} from '@/app/lib/intelligence/structured-geometry/roof-review-view';
import {roofFaceColor,roofMeasurementLabel,roofEdgeCategory,layoutRoofLabels,type RoofViewport,type RoofLabelCandidate} from '@/app/lib/intelligence/structured-geometry/roof-review-display';

const edgeColor=(e:RoofReviewEdge)=>e.issues.length?'#be185d':e.kind==='ridge'?'#dc2626':e.kind==='valley'?'#9333ea':e.kind==='hip'||e.kind==='broken_hip'?'#b45309':e.kind==='eave-candidate'||e.kind==='gutter'?'#15803d':e.kind==='rake-candidate'||e.kind==='barge'?'#2563eb':'#475569';
export function RoofSourcePlan({view:v,originalOnly,background,hidden,selectedFaces,selectedEdgeId,showMeasurements,showOther,componentFilter,select}:{view:RoofReviewView;originalOnly:boolean;background:string;hidden:string[];selectedFaces:string[];selectedEdgeId?:string;showMeasurements:boolean;showOther:boolean;componentFilter:string;select:(kind:'face'|'edge',id:string)=>void}){
 const helpId=useId(),original=v.original,size=original.kind==='pdf'?{width:original.document.width,height:original.document.height}:original.kind==='image'?original:null;
 const points=v.faces.flatMap(f=>f.ring),base:RoofViewport=(()=>{
  if(originalOnly&&size)return {x:0,y:original.kind==='image'?0:-size.height,width:size.width,height:size.height};
  if(!points.length)return size?{x:0,y:original.kind==='image'?0:-size.height,width:size.width,height:size.height}:{x:0,y:0,width:100,height:100};
  const minX=Math.min(...points.map(p=>p[0])),maxX=Math.max(...points.map(p=>p[0])),minY=Math.min(...points.map(p=>p[1])),maxY=Math.max(...points.map(p=>p[1])),pad=Math.max(maxX-minX,maxY-minY,1)*.09;
  return {x:minX-pad,y:-maxY-pad,width:maxX-minX+pad*2,height:maxY-minY+pad*2};
 })();
 const viewport=useRoofSvgViewport(base,`${v.sourceHash}:${v.page??''}:${originalOnly}:${JSON.stringify(base)}`);
 const built=new Set(v.groups.flatMap(g=>g.document?.faces.map(f=>f.id)??[])),faces=v.faces.filter(f=>!hidden.includes(f.id)),edges=v.edges.filter(e=>(!e.faces.length||e.faces.some(id=>!hidden.includes(id)))&&(componentFilter==='all'||roofEdgeCategory(e.kind)===componentFilter));
 const candidates:RoofLabelCandidate[]=faces.map(f=>({id:`face:${f.id}`,text:f.label,anchor:viewport.toScreen(f.labelPoint[0],-f.labelPoint[1]),selected:selectedFaces.includes(f.id),priority:30}));
 if(showMeasurements)candidates.push(...edges.map(e=>({id:`edge:${e.id}`,text:roofMeasurementLabel(e.physical,e.projected),anchor:viewport.toScreen((e.a[0]+e.b[0])/2,-(e.a[1]+e.b[1])/2),selected:selectedEdgeId===e.id,priority:10})));
 const layout=layoutRoofLabels(candidates,viewport.size.width,viewport.size.height);
 const description=(key:string)=>{if(key.startsWith('face:'))return `Select ${v.faces.find(f=>f.id===key.slice(5))?.label??key.slice(5)} label on plan`;const e=v.edges.find(x=>x.id===key.slice(5));return e?`${e.label}: ${roofEdgeCategory(e.kind)}, ${roofMeasurementLabel(e.physical,e.projected)}${e.physical===null?'; projected only, physical held':'; original physical length, excluding waste'}`:key;};
 const chooseLabel=(key:string)=>select(key.startsWith('face:')?'face':'edge',key.slice(5));
 const keyboard=(e:KeyboardEvent<SVGElement>,kind:'face'|'edge',id:string)=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();select(kind,id);}};
 return <>
  <div className="qc-owner-actions" aria-label="Plan viewport controls"><QcButton aria-label="Zoom into roof plan" onClick={()=>viewport.zoom(1.3)}>Zoom in</QcButton><QcButton aria-label="Zoom out of roof plan" onClick={()=>viewport.zoom(1/1.3)}>Zoom out</QcButton><QcButton onClick={viewport.reset}>Fit drawing</QcButton></div>
  <svg ref={viewport.ref} {...viewport.handlers} role="group" tabIndex={0} aria-describedby={helpId} aria-label={originalOnly?'Original source drawing':'Source plan with selectable roof faces and edges'} className="qc-owner-plan" viewBox={viewport.viewBox} data-hidden-labels={originalOnly?0:layout.hidden.length} style={{height:440,width:'100%',minWidth:0,touchAction:'none',cursor:'grab'}}>
   {background&&size&&<image href={background} x={0} y={original.kind==='image'?0:-size.height} width={size.width} height={size.height} preserveAspectRatio="none"/>}
   {!originalOnly&&<>
    {showOther&&v.unresolvedLines.map((l,i)=><line key={`source-${i}`} x1={l.a[0]} y1={-l.a[1]} x2={l.b[0]} y2={-l.b[1]} stroke="#be185d" strokeWidth={1} strokeDasharray="4 3" opacity={.6} vectorEffect="non-scaling-stroke"><title>{l.label}</title></line>)}
    {faces.map(f=>{const active=selectedFaces.includes(f.id),path=[f.ring,...f.holes].map(r=>r.map((q,i)=>`${i?'L':'M'}${q[0]},${-q[1]}`).join(' ')+'Z').join(' ');return <path key={f.id} d={path} fill={roofFaceColor(f.id)} fillOpacity={active ? .7 : .38} data-face-color={roofFaceColor(f.id)} fillRule="evenodd" stroke={active?'#0284c7':built.has(f.id)?'#475569':'#b45309'} strokeWidth={active?3:1.5} strokeDasharray={built.has(f.id)?undefined:'5 3'} vectorEffect="non-scaling-stroke" role="button" tabIndex={0} aria-label={`Select ${f.label} on plan`} aria-pressed={active} onClick={()=>select('face',f.id)} onKeyDown={e=>keyboard(e,'face',f.id)}/>;})}
    {edges.map(e=><line key={e.id} x1={e.a[0]} y1={-e.a[1]} x2={e.b[0]} y2={-e.b[1]} stroke={selectedEdgeId===e.id?'#0284c7':edgeColor(e)} strokeWidth={selectedEdgeId===e.id?4:1.8} vectorEffect="non-scaling-stroke" role="button" tabIndex={0} aria-label={`Select ${e.label} on plan: ${roofMeasurementLabel(e.physical,e.projected)} ${e.physical===null?'projected; physical held':'physical candidate'}`} onClick={()=>select('edge',e.id)} onKeyDown={event=>keyboard(event,'edge',e.id)}><title>{`${e.label} · ${e.kind} · ${roofMeasurementLabel(e.physical,e.projected)}${e.physical===null?' · physical held':' · excludes waste'}`}</title></line>)}
    <RoofSvgLabels labels={layout.placed} view={viewport.view} width={viewport.size.width} height={viewport.size.height} describe={description} select={chooseLabel}/>
   </>}
  </svg>
  <p id={helpId}>Drag to pan; scroll or pinch to zoom. Keyboard: arrows to pan, + / − to zoom, Home to fit.</p>
  {!originalOnly&&<p>Lengths show the original measured roof edges, excluding waste. “Plan” marks a projected value whose physical length is held. Face colours match 3D and materials. Dashed boundaries need 3D evidence; pink edges have findings.{layout.hidden.length>0&&` ${layout.hidden.length} labels are outside this view or crowded; zoom in, filter components or use the measurement list.`}</p>}
 </>;
}
