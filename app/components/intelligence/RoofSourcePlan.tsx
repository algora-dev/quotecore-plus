'use client';
import {useId,type KeyboardEvent} from 'react';
import type {Point} from '@/app/lib/intelligence/owner-pilot/core';
import {QcButton} from '../ui/v2/QcButton';
import {useRoofSvgViewport} from './useRoofSvgViewport';
import {RoofSvgLabels} from './RoofSvgLabels';
import type {RoofReviewView,RoofReviewEdge} from '@/app/lib/intelligence/structured-geometry/roof-review-view';
import type {PerimeterPointFeature,PerimeterSummary} from '@/app/lib/intelligence/structured-geometry/roof-perimeter-features';
import {roofFaceColor,roofMeasurementLabel,roofEdgeCategory,layoutRoofLabels,type RoofViewport,type RoofLabelCandidate} from '@/app/lib/intelligence/structured-geometry/roof-review-display';

export type PerimeterLayerFilter='all'|'fascia'|'spouting'|'corners';

const edgeColor=(e:RoofReviewEdge)=>e.issues.length?'#be185d':e.kind==='ridge'?'#dc2626':e.kind==='valley'?'#9333ea':e.kind==='hip'||e.kind==='broken_hip'?'#b45309':e.kind==='eave-candidate'||e.kind==='gutter'?'#15803d':e.kind==='rake-candidate'||e.kind==='barge'?'#2563eb':'#475569';

export function RoofSourcePlan({view:v,originalOnly,background,hidden,selectedFaces,selectedEdgeId,selectedPointId,perimeter,layerFilter='all',showMarkers=true,showMeasurements,pitchLabels,showOther,componentFilter,select,selectPoint,onRidgePoint,ridgePoints}:{view:RoofReviewView;originalOnly:boolean;background:string;hidden:string[];selectedFaces:string[];selectedEdgeId?:string;selectedPointId?:string;perimeter?:PerimeterSummary;layerFilter?:PerimeterLayerFilter;showMarkers?:boolean;showMeasurements:boolean;pitchLabels?:Record<string,string>;showOther:boolean;componentFilter:string;select:(kind:'face'|'edge',id:string)=>void;selectPoint?:(point:PerimeterPointFeature)=>void;onRidgePoint?:(point:Point)=>void;ridgePoints?:Point[]}){
 const helpId=useId(),original=v.original,size=original.kind==='pdf'?{width:original.document.width,height:original.document.height}:original.kind==='image'?original:null;
 const points=v.faces.flatMap(f=>f.ring),base:RoofViewport=(()=>{
  if(originalOnly&&size)return {x:0,y:original.kind==='image'?0:-size.height,width:size.width,height:size.height};
  if(!points.length)return size?{x:0,y:original.kind==='image'?0:-size.height,width:size.width,height:size.height}:{x:0,y:0,width:100,height:100};
  const minX=Math.min(...points.map(p=>p[0])),maxX=Math.max(...points.map(p=>p[0])),minY=Math.min(...points.map(p=>p[1])),maxY=Math.max(...points.map(p=>p[1])),pad=Math.max(maxX-minX,maxY-minY,1)*.09;
  return {x:minX-pad,y:-maxY-pad,width:maxX-minX+pad*2,height:maxY-minY+pad*2};
 })();
 const viewport=useRoofSvgViewport(base,`${v.sourceHash}:${v.page??''}:${originalOnly}:${JSON.stringify(base)}`);
 const built=new Set(v.groups.flatMap(g=>g.document?.faces.map(f=>f.id)??[])),faces=v.faces.filter(f=>!hidden.includes(f.id));
 const fasciaSet=new Set(perimeter?.fasciaEdgeIds??[]),spoutingSet=new Set(perimeter?.spoutingEdgeIds??[]);
 const activePoint=perimeter?.points.find(p=>p.id===selectedPointId);
 const pointIncidentEdges=new Set(activePoint?.incidentEdgeIds??[]);

 const edges=v.edges.filter(e=>{
  if(e.faces.length&&!e.faces.some(id=>!hidden.includes(id)))return false;
  if(layerFilter==='fascia')return fasciaSet.has(e.id);
  if(layerFilter==='spouting')return spoutingSet.has(e.id);
  if(componentFilter!=='all'&&roofEdgeCategory(e.kind)!==componentFilter)return false;
  return true;
 });

 const candidates:RoofLabelCandidate[]=faces.map(f=>({id:`face:${f.id}`,text:f.excluded?`${f.label} · Excluded`:pitchLabels?.[f.id]?`${f.label} · ${pitchLabels[f.id]}`:f.label,anchor:viewport.toScreen(f.labelPoint[0],-f.labelPoint[1]),selected:selectedFaces.includes(f.id),priority:30}));
 if(showMeasurements)candidates.push(...edges.map(e=>({id:`edge:${e.id}`,text:roofMeasurementLabel(e.physical,e.projected),anchor:viewport.toScreen((e.a[0]+e.b[0])/2,-(e.a[1]+e.b[1])/2),selected:selectedEdgeId===e.id||pointIncidentEdges.has(e.id),priority:10})));
 const layout=layoutRoofLabels(candidates,viewport.size.width,viewport.size.height);
 const description=(key:string)=>{if(key.startsWith('face:'))return `Select ${v.faces.find(f=>f.id===key.slice(5))?.label??key.slice(5)} label on plan`;const e=v.edges.find(x=>x.id===key.slice(5));return e?`${e.label}: ${roofEdgeCategory(e.kind)}, ${roofMeasurementLabel(e.physical,e.projected)}${e.physical===null?'; projected only, physical held':'; original physical length, excluding waste'}`:key;};
 const chooseLabel=(key:string)=>select(key.startsWith('face:')?'face':'edge',key.slice(5));
 const keyboard=(e:KeyboardEvent<SVGElement>,kind:'face'|'edge',id:string)=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();select(kind,id);}};
 const sx=viewport.view.width/Math.max(1,viewport.size.width),sy=viewport.view.height/Math.max(1,viewport.size.height);
 const mr=Math.max(sx,sy)*6.5;

 return <>
  <div className="qc-owner-actions" aria-label="Plan viewport controls" style={{justifyContent:'space-between'}}>
   <div className="qc-intel-icon-group">
    <button type="button" className="qc-intel-icon-btn" title="Zoom in (+)" aria-label="Zoom into roof plan" onClick={()=>viewport.zoom(1.3)}>+</button>
    <button type="button" className="qc-intel-icon-btn" title="Zoom out (−)" aria-label="Zoom out of roof plan" onClick={()=>viewport.zoom(1/1.3)}>−</button>
    <QcButton size="sm" variant="ghost" onClick={viewport.reset}>Fit drawing</QcButton>
   </div>
   {!originalOnly&&showMarkers&&perimeter&&perimeter.points.length>0&&<div className="qc-intel-legend" aria-label="Perimeter marker legend">
    <span className="qc-intel-legend-item"><span className="qc-intel-dot" style={{background:'#0891b2',borderRadius:2,transform:'rotate(45deg)'}}/>External ({perimeter.externalCorners.length})</span>
    <span className="qc-intel-legend-item"><span className="qc-intel-dot" style={{background:'#9333ea'}}/>Internal ({perimeter.internalCorners.length})</span>
    {perimeter.points.some(point=>point.kind==='downpipe')&&<span className="qc-intel-legend-item"><span className="qc-intel-dot" style={{background:'#1d4ed8',borderRadius:2}}/>Possible outlet</span>}
    <span className="qc-intel-legend-item"><span className="qc-intel-dot" style={{background:'#ea580c',borderRadius:0,clipPath:'polygon(50% 0%,0% 100%,100% 100%)'}}/>Gable apex ({perimeter.gableApexes.length})</span>
   </div>}
  </div>
  <svg ref={viewport.ref} {...viewport.handlers} onClickCapture={event=>{
   viewport.handlers.onClickCapture(event);
   if(!onRidgePoint||event.defaultPrevented)return;
   const matrix=event.currentTarget.getScreenCTM();
   if(!matrix)return;
   const point=new DOMPoint(event.clientX,event.clientY).matrixTransform(matrix.inverse());
   event.stopPropagation();onRidgePoint({x:point.x,y:point.y});
  }} role="group" tabIndex={0} aria-describedby={helpId} aria-label={originalOnly?'Original source drawing':'Source plan with selectable roof faces and edges'} className="qc-owner-plan" viewBox={viewport.viewBox} data-hidden-labels={originalOnly?0:layout.hidden.length} style={{height:'min(60vh,520px)',minHeight:320,width:'100%',minWidth:0,touchAction:'none',cursor:'grab'}}>
   {background&&size&&<image href={background} x={0} y={original.kind==='image'?0:-size.height} width={size.width} height={size.height} preserveAspectRatio="none"/>}
   {!originalOnly&&<>
    {ridgePoints?.map((point,i)=><circle key={i} cx={point.x} cy={point.y} r={mr} fill="#b45309" pointerEvents="none"/>)}
    {ridgePoints?.length===2&&<line x1={ridgePoints[0].x} y1={ridgePoints[0].y} x2={ridgePoints[1].x} y2={ridgePoints[1].y} stroke="#b45309" strokeWidth={3} strokeDasharray="7 5" vectorEffect="non-scaling-stroke" pointerEvents="none"/>}
    {showOther&&v.unresolvedLines.map((l,i)=><line key={`source-${i}`} x1={l.a[0]} y1={-l.a[1]} x2={l.b[0]} y2={-l.b[1]} stroke="#be185d" strokeWidth={1} strokeDasharray="4 3" opacity={.6} vectorEffect="non-scaling-stroke"><title>{l.label}</title></line>)}
    {faces.map(f=>{const active=selectedFaces.includes(f.id),path=[f.ring,...f.holes].map(r=>r.map((q,i)=>`${i?'L':'M'}${q[0]},${-q[1]}`).join(' ')+'Z').join(' ');return <path key={f.id} d={path} fill={roofFaceColor(f.id)} fillOpacity={f.excluded ? .12 : active ? .7 : .36} data-face-color={roofFaceColor(f.id)} fillRule="evenodd" stroke={active?'#0284c7':built.has(f.id)?'#475569':'#b45309'} strokeWidth={active?3:1.4} strokeDasharray={built.has(f.id)?undefined:'5 3'} vectorEffect="non-scaling-stroke" role="button" tabIndex={0} aria-label={`Select ${f.label} on plan`} aria-pressed={active} onClick={()=>select('face',f.id)} onKeyDown={e=>keyboard(e,'face',f.id)}/>;})}
    {edges.map(e=>{
     const isSel=selectedEdgeId===e.id||pointIncidentEdges.has(e.id);
     const stroke=isSel?'#0284c7':layerFilter==='fascia'?'#0f766e':layerFilter==='spouting'?'#15803d':edgeColor(e);
     return <line key={e.id} x1={e.a[0]} y1={-e.a[1]} x2={e.b[0]} y2={-e.b[1]} stroke={stroke} strokeWidth={isSel?4.2:layerFilter==='fascia'||layerFilter==='spouting'?3.2:1.9} vectorEffect="non-scaling-stroke" role="button" tabIndex={0} aria-label={`Select ${e.label} on plan: ${roofMeasurementLabel(e.physical,e.projected)} ${e.physical===null?'projected; physical held':'physical candidate'}`} onClick={()=>select('edge',e.id)} onKeyDown={event=>keyboard(event,'edge',e.id)}><title>{`${e.label} · ${e.kind} · ${roofMeasurementLabel(e.physical,e.projected)}${e.physical===null?' · physical held':' · excludes waste'}`}</title></line>;
    })}
    {layerFilter==='all'&&(componentFilter==='all'||componentFilter==='Ridges')&&v.junctions?.filter(j=>!hidden.includes(j.faceId)).map((j,i)=>{
     const label=j.end?'Possible ridge':'Check for a ridge';
     const face=v.faces.find(f=>f.id===j.faceId)?.label??j.faceId;
     return <g key={j.faceId+'-'+i} role="button" tabIndex={0} aria-label={`${label} on ${face}`} onClick={()=>select('face',j.faceId)} onKeyDown={e=>keyboard(e,'face',j.faceId)}>
      <title>{label} · {face}</title>
      {j.end?<line x1={j.point[0]} y1={-j.point[1]} x2={j.end[0]} y2={-j.end[1]} stroke="#b45309" strokeWidth={3} strokeDasharray="7 5" vectorEffect="non-scaling-stroke"/>:
       <circle cx={j.point[0]} cy={-j.point[1]} r={mr} fill="#fef3c7" stroke="#b45309" strokeWidth={2} vectorEffect="non-scaling-stroke"/>}
     </g>;
    })}
    {/* Screen-space offset companion stroke when viewing fascia or spouting alongside eaves */}
    {layerFilter==='fascia'&&edges.map(e=>{
     const dx=e.b[0]-e.a[0],dy=-(e.b[1]-e.a[1]),len=Math.hypot(dx,dy)||1;
     const ox=(-dy/len)*sx*3.2,oy=(dx/len)*sy*3.2;
     return <line key={`fascia-off-${e.id}`} x1={e.a[0]+ox} y1={-e.a[1]+oy} x2={e.b[0]+ox} y2={-e.b[1]+oy} stroke="#14b8a6" strokeWidth={1.6} strokeDasharray="5 3" vectorEffect="non-scaling-stroke" pointerEvents="none"/>;
    })}
    {/* Clickable External Corner, Internal Corner & Gable Apex Markers */}
    {showMarkers&&perimeter&&perimeter.points.map(pt=>{
     const cx=pt.point[0],cy=-pt.point[1],chosen=selectedPointId===pt.id,r=chosen?mr*1.35:mr;
     const onKey=(ev:KeyboardEvent<SVGElement>)=>{if(ev.key==='Enter'||ev.key===' '){ev.preventDefault();selectPoint?.(pt);}};
     if(pt.kind==='external-corner'){
      const d=`M${cx},${cy-r} L${cx+r},${cy} L${cx},${cy+r} L${cx-r},${cy} Z`;
      return <path key={pt.id} data-perimeter-marker={pt.kind} d={d} fill={chosen?'#0284c7':'#0891b2'} stroke="#fff" strokeWidth={chosen?2.4:1.6} vectorEffect="non-scaling-stroke" role="button" tabIndex={0} aria-label={`${pt.label}: ${pt.evidence}`} aria-pressed={chosen} onClick={()=>selectPoint?.(pt)} onKeyDown={onKey}><title>{`${pt.label} · ${pt.evidence}`}</title></path>;
     }
     if(pt.kind==='internal-corner'){
      return <ellipse key={pt.id} data-perimeter-marker={pt.kind} cx={cx} cy={cy} rx={r} ry={r} fill={chosen?'#6d28d9':'#9333ea'} stroke="#fff" strokeWidth={chosen?2.4:1.6} vectorEffect="non-scaling-stroke" role="button" tabIndex={0} aria-label={`${pt.label}: ${pt.evidence}`} aria-pressed={chosen} onClick={()=>selectPoint?.(pt)} onKeyDown={onKey}><title>{`${pt.label} · ${pt.evidence}`}</title></ellipse>;
     }
     if(pt.kind==='downpipe'){
      return <rect key={pt.id} data-perimeter-marker={pt.kind} x={cx+r*.25} y={cy-r*2.15} width={r*1.65} height={r*1.65} rx={r*.25} fill={chosen?'#1e40af':'#1d4ed8'} stroke="#fff" strokeWidth={1.8} vectorEffect="non-scaling-stroke" role="button" tabIndex={0} aria-label={`${pt.label} · ${pt.evidence}`} aria-pressed={chosen} onClick={()=>selectPoint?.(pt)} onKeyDown={onKey}><title>{pt.evidence}</title></rect>;
     }
     // Gable apex upward triangle
     const tri=`M${cx},${cy-r*1.2} L${cx+r*1.1},${cy+r*0.9} L${cx-r*1.1},${cy+r*0.9} Z`;
     return <path key={pt.id} data-perimeter-marker={pt.kind} d={tri} fill={chosen?'#c2410c':'#ea580c'} stroke="#fff" strokeWidth={chosen?2.4:1.6} vectorEffect="non-scaling-stroke" role="button" tabIndex={0} aria-label={`${pt.label}: ${pt.evidence}`} aria-pressed={chosen} onClick={()=>selectPoint?.(pt)} onKeyDown={onKey}><title>{`${pt.label} · ${pt.evidence}`}</title></path>;
    })}
    <RoofSvgLabels labels={layout.placed} view={viewport.view} width={viewport.size.width} height={viewport.size.height} describe={description} select={chooseLabel}/>
   </>}
  </svg>
  <p id={helpId} className="qc-owner-muted" style={{margin:0}}>Drag to pan · scroll or pinch to zoom · click any face, edge, or marker to inspect.{!originalOnly&&layout.hidden.length>0?` (${layout.hidden.length} crowded labels hidden — zoom in to reveal.)`:''}</p>
 </>;
}
