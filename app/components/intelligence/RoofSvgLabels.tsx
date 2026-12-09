'use client';
import type {RoofLabelPlacement,RoofViewport} from '@/app/lib/intelligence/structured-geometry/roof-review-display';

/** Screen-layout labels drawn in source SVG coordinates. The inverse viewport
 * scale keeps their text at a readable CSS-pixel size when the plan zooms. */
export function RoofSvgLabels({labels,view,width,height,describe,select}:{labels:RoofLabelPlacement[];view:RoofViewport;width:number;height:number;describe:(id:string)=>string;select:(id:string)=>void}){
 const sx=view.width/width,sy=view.height/height;
 return <g data-roof-label-layer="true">{labels.map(label=>{
  const x=view.x+label.x*sx,y=view.y+label.y*sy,w=label.width*sx,h=label.height*sy;
  return <g key={label.id} data-roof-label={label.id} role="button" tabIndex={0} aria-label={describe(label.id)} aria-pressed={!!label.selected} onClick={()=>select(label.id)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();select(label.id);}}} style={{cursor:'pointer'}}>
   <title>{describe(label.id)}</title>
   {label.leader&&<line x1={view.x+label.anchor.x*sx} y1={view.y+label.anchor.y*sy} x2={x} y2={y} stroke="#64748b" strokeWidth={1} vectorEffect="non-scaling-stroke" pointerEvents="none"/>}
   <rect x={x-w/2} y={y-h/2} width={w} height={h} rx={3*sx} fill={label.selected?'#bae6fd':'#ffffff'} fillOpacity={label.selected ? .94 : .4} stroke={label.selected?'#0284c7':'#cbd5e1'} strokeOpacity={label.selected?1:.6} strokeWidth={label.selected?1.5:1} vectorEffect="non-scaling-stroke"/>
   <text x={x} y={y} textAnchor="middle" dominantBaseline="central" fontSize={11*sx} fontWeight={label.id.startsWith('face:')?700:600} fill="#0f172a" pointerEvents="none">{label.text}</text>
  </g>;
 })}</g>;
}
