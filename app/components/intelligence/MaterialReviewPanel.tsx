'use client';
import {useMemo,useState} from 'react';
import {QcButton} from '../ui/v2/QcButton';
import {roofFaceColor,layoutRoofLabels,roofMeasurementLabel} from '@/app/lib/intelligence/structured-geometry/roof-review-display';
import {materialLayoutLabels,materialPurchaseSchedule,materialReviewSelection,type MaterialPoint,type MaterialReview,type MaterialReviewGroup,type MaterialReviewPosition} from '@/app/lib/intelligence/roofing/material-review-types';

const fmt=(n:number)=>n.toLocaleString(undefined,{maximumFractionDigits:3});
// Stock schedule lengths preserve the native order increment. Distinct values
// are not displayed as the same rounded length or grouped by cosmetic rounding.
const mm=(n:number)=>n.toLocaleString(undefined,{maximumFractionDigits:9});
const polygonsPath=(polygons:MaterialPoint[][])=>polygons.map(p=>p.length?`M${p.map(v=>`${v[0]},${v[1]}`).join('L')}Z`:'').join('');
const roleLabel={straight:'Straight sheet',cut:'Cutting sheet',filler:'Filler sheet'};
const positionColor=(p:MaterialReviewPosition)=>p.kind==='reuse'?'#7c3aed':p.role==='new-filler'?'#ca8a04':'#0284c7';
import {materialCoveragePaths,materialBandPaths} from '@/app/lib/intelligence/roofing/material-review-paths';
import {useRoofSvgViewport} from './useRoofSvgViewport';
import {RoofSvgLabels} from './RoofSvgLabels';
type View='layout'|'purchase'|'reuse';

export function MaterialReviewPanel({groups,componentId,componentRevision,initialView='layout',hidePurchaseTab=false}:{groups:MaterialReviewGroup[];componentId:string;componentRevision:string;initialView?:View;hidePurchaseTab?:boolean}){
 const [view,setView]=useState<View>(initialView),[groupId,setGroup]=useState(groups[0]?.id??''),[selectedId,setSelected]=useState('');
 const group=groups.find(g=>g.id===groupId)??groups[0],review=group?.review;
 const schedule=useMemo(()=>materialPurchaseSchedule(groups,componentId,componentRevision),[groups,componentId,componentRevision]);
 if(!group||!review)return null;
 const selection=materialReviewSelection(review,selectedId),selected=selection?.receiver;
 const pick=(id:string)=>setSelected(id);
 const reuse=review.positions.filter(p=>p.kind==='reuse');
 const setTab=(next:View)=>{setView(next);if(next==='reuse'&&selected?.kind!=='reuse')setSelected(reuse[0]?.id??'');};
 const tabs=hidePurchaseTab?([['reuse','Offcuts & reuse map'],['layout','All sheets layout']] as const):([['layout','Sheet layout'],['purchase','Purchase schedule'],['reuse','Reuse']] as const);
 return <section aria-label="Sheet and offcut review" className="qc-owner-card">
  <div className="qc-owner-head" style={{alignItems:'center'}}>
   <div role="tablist" aria-label="Material review views" className="qc-intel-subtabs">{tabs.map(([id,label])=><button key={id} type="button" role="tab" aria-selected={view===id} className={`qc-intel-subtab${view===id?' is-active':''}`} onClick={()=>setTab(id)}>{label}</button>)}</div>
   <div className="qc-intel-legend" aria-label="Offcuts colour legend">
    <span className="qc-intel-legend-item"><span className="qc-intel-dot" style={{background:'#0284c7'}}/>Purchased parent</span>
    <span className="qc-intel-legend-item"><span className="qc-intel-dot" style={{background:'#d97706'}}/>Immediate donor</span>
    <span className="qc-intel-legend-item"><span className="qc-intel-dot" style={{background:'#9333ea'}}/>Installed offcut</span>
    <span className="qc-intel-legend-item"><span className="qc-intel-dot" style={{background:'#ca8a04'}}/>Filler sheet</span>
   </div>
  </div>
  {view!=='purchase'&&<>
   {groups.length>1&&<label>Roof group<select className="qc-owner-input" value={group.id} onChange={e=>{setGroup(e.target.value);setSelected('');}}>{groups.map(g=><option key={g.id} value={g.id}>{g.label}</option>)}</select></label>}
   <p style={{margin:0}}><strong>{review.totals.positions} installed positions</strong> covered by <strong>{review.totals.newSheets} purchased sheets</strong> and <strong>{review.totals.reusedPositions} reused offcuts</strong> ({review.totals.straightRoots} straight · {review.totals.cutRoots} cutting · {review.totals.fillerRoots} filler). Click any sheet or offcut to highlight its parent sheet and cut diagram.</p>
   {view==='reuse'&&reuse.length>0&&<label>Jump to reused offcut ({reuse.length})<select className="qc-owner-input" value={selected?.kind==='reuse'?selected.id:''} onChange={e=>pick(e.target.value)}><option value="">Show all reused offcuts</option>{reuse.map(p=><option key={p.id} value={p.id}>{p.label} · {p.faceId} · {fmt(p.coverLengthMm/1000)} m installed</option>)}</select></label>}
   {view==='reuse'&&!reuse.length&&<p>This layout uses fresh sheets at every position; no offcuts are reused.</p>}
   <MaterialSheetCanvas key={group.id} review={review} selectedId={selectedId} onSelect={pick} showReuse={view==='reuse'}/>
   {view==='reuse'&&reuse.length>0&&<details><summary>Installer offcut placement schedule ({reuse.length} reused pieces)</summary>
    <div className="qc-owner-table"><table><thead><tr><th>Installed offcut</th><th>Destination face</th><th>Installed length</th><th>From donor</th><th>Purchased parent</th><th>Orientation</th></tr></thead><tbody>
     {reuse.map(p=>{const info=materialReviewSelection(review,p.id);return <tr key={p.id}><td><QcButton size="sm" variant={selectedId===p.id?'primary':'ghost'} onClick={()=>pick(p.id)}>{p.label}</QcButton></td><td>{p.faceId}</td><td>{fmt(p.coverLengthMm/1000)} m</td><td>{info?.donor?`${info.donor.label} (${info.donor.faceId})`:'Parent'}</td><td>{info?`${info.chain[0].label} (${mm(info.root.lengthMm)} mm)`:'—'}</td><td>{p.rotation===180?'Turned 180°':'Same direction'}</td></tr>;})}
    </tbody></table></div>
   </details>}
   {selection&&<section aria-label="Selected sheet details" className="qc-owner-card">
    <h4>{selected!.label} · {selected!.faceId}</h4>
    <p><strong>{fmt(selected!.coverLengthMm/1000)} m measured cover length</strong> · {fmt(selected!.requiredLengthMm/1000)} m required including configured end allowances · purchased parent <strong>{mm(selection.root.lengthMm)} mm</strong>.</p>
    {selected!.kind==='new'?<p>{roleLabel[selection.root.kind]} · this is one purchased sheet. {review.positions.filter(p=>p.rootId===selection.root.id&&p.kind==='reuse').length} later reused positions come from this parent.</p>:<p>Reused piece · no additional sheet purchase. Immediate donor: <strong>{selection.donor?.label}</strong> ({selection.donor?.faceId}); purchased parent: <strong>{selection.chain[0].label}</strong> ({selection.root.faceId}).</p>}
    <p><strong>{mm(selected!.suppliedWidthMm??selection.root.widthMm)} mm full-profile supply</strong>{selected!.installedWidthMm!==undefined&&selected!.installedWidthMm<selection.root.widthMm-.01?` · ${mm(Math.round(selected!.installedWidthMm))} mm visible installed width at this roof edge. The side trim is waste, not another reusable sheet.`:'.'}</p>
    <p>Section {selected!.sectionIds.map(id=>review.sections.find(s=>s.id===id)?.label??id).join(', ')}{selected!.straightRunId?' · shared straight-run stock length':''}.</p>
    {selection.root.lengthBasis==='square-end-refined'&&<p>The native engine removed an unused square stock end: {mm(selection.root.originalLengthMm)} mm original blank → {mm(selection.root.lengthMm)} mm purchased, preserving {selection.root.preservedCutCount??0} existing cuts.</p>}
    {selected!.kind==='reuse'&&<><p aria-label="Cut chain">{selection.chain.map(p=>`${p.label} (${p.faceId})`).join(' → ')}</p><p>Native fit: {selected!.rotation===180?'turned end-for-end 180°':'original orientation'} · reuse generation {selected!.generation} · original left sheet edge is on the {selected!.originalLeftEdgeAt}. No mirroring or scale change is introduced by this review.</p></>}
    <PhysicalRootView review={review} selectedId={selected!.id}/>
    <details><summary>Original position and physical source</summary><dl><dt>Position</dt><dd>{selected!.id}</dd><dt>Immediate offcut</dt><dd>{selected!.sourceOffcutId??'Fresh stock'}</dd><dt>Purchased parent</dt><dd>{selection.root.id}</dd><dt>Native shift</dt><dd>{mm(selected!.translateY)} mm</dd><dt>Original individual blank</dt><dd>{mm(selected!.originalBlankLengthMm)} mm</dd><dt>Purchased stock width</dt><dd>{mm(selection.root.widthMm)} mm physical / {mm(selection.root.coverMm)} mm effective cover</dd></dl></details>
   </section>}
  </>}
  {view==='purchase'&&<>
   <p><strong>{schedule.reduce((n,r)=>n+r.count,0)} new sheets in {schedule.length} exact order-length groups</strong>. Reused pieces are shown in their destination positions and are never purchased again. Section counts allocate each parent sheet once.</p>
   <div className="qc-owner-table"><table><thead><tr><th>Order length</th><th>Sheets</th><th>Stock type</th><th>Sections</th><th>Purchased length</th></tr></thead><tbody>{schedule.map(row=><tr key={row.key}><td><strong>{mm(row.lengthMm)} mm</strong><br/>{mm(row.coverMm)} mm cover{row.widthMm!==row.coverMm?` / ${mm(row.widthMm)} mm physical`:''}</td><td>{row.count}</td><td>{row.straight>0?`${row.straight} straight `:''}{row.cut>0?`${row.cut} cutting `:''}{row.filler>0?`${row.filler} filler`:''}</td><td>{row.sections.map(s=><div key={`${s.groupId}:${s.sectionId}:${s.faceId}`}><QcButton onClick={()=>{setGroup(s.groupId);setView('layout');setSelected(row.roots.find(r=>r.groupId===s.groupId&&groups.find(g=>g.id===s.groupId)?.review.roots.find(root=>root.id===r.rootId)?.sectionId===s.sectionId)?.rootId??'');}}>{groups.length>1?`${s.groupLabel} · `:''}{s.sectionLabel} ({s.faceId}) × {s.count}</QcButton></div>)}</td><td>{fmt(row.linealM)} lm</td></tr>)}</tbody><tfoot><tr><th>Total</th><td>{schedule.reduce((n,r)=>n+r.count,0)}</td><td colSpan={2}>Unique purchased parents</td><td>{fmt(schedule.reduce((n,r)=>n+r.linealM,0))} lm</td></tr></tfoot></table></div>
  </>}
  <details><summary>Length policy and added material</summary>{groups.map(g=><div key={g.id}><h4>{g.label}</h4>{g.review.lengthPolicy.mode==='exact'?<p>Exact native lengths retained. Straight-run standardization is off for these saved settings.</p>:<><p>Eligible adjacent straight runs use the longest existing blank, rounded upward to the {mm(g.review.stockIncrementMm)} mm supplier increment. {g.review.lengthPolicy.version===1?'This is a historical capped policy; recalculate using the current straight-section rule.':'The section is defined by its actual ridge, spouting and face; no 50 mm cap or extra allowance is added.'} Original required geometry and all individual lengths remain intact.</p><p><strong>{g.review.straightRuns.length} standardized runs</strong> · {fmt(g.review.totals.addedPurchasedLengthMm/1000)} lm added to their purchased blanks. This is the change in those blanks, not a claim of savings against a separate optimized plan.</p>{g.review.straightRuns.length>0&&<div className="qc-owner-table"><table><thead><tr><th>Run</th><th>Positions</th><th>Original required lengths</th><th>Original blanks</th><th>Shared order length</th><th>Added purchased length</th></tr></thead><tbody>{g.review.straightRuns.map((run,i)=><tr key={run.id}><td>{run.faceId} · R{i+1}</td><td>{run.positionIds.length}</td><td>{mm(run.minRequiredLengthMm)}–{mm(run.maxRequiredLengthMm)} mm</td><td>{mm(run.minOriginalLengthMm)}–{mm(run.maxOriginalLengthMm)} mm</td><td>{mm(run.orderLengthMm)} mm</td><td>{mm(run.addedPurchasedLengthMm)} mm / {run.purchasedSheets} new sheets</td></tr>)}</tbody></table></div>}</>}</div>)}</details>
 </section>;
}

function MaterialSheetCanvas({review,selectedId,onSelect,showReuse}:{review:MaterialReview;selectedId:string;onSelect:(id:string)=>void;showReuse:boolean}){
 const [lengths,setLengths]=useState(true);
 const selection=materialReviewSelection(review,selectedId),chainIds=new Set(selection?.chain.map(p=>p.id)??[]);
 const [x,y,w0,h0]=review.bounds,w=Math.max(1,w0),h=Math.max(1,h0),pad=Math.max(w,h)*.04;
 const viewport=useRoofSvgViewport({x:x-pad,y:y-pad,width:w+2*pad,height:h+2*pad},`${review.sourceRevision}:${JSON.stringify(review.bounds)}`);
 const paths=useMemo(()=>new Map(review.positions.map(position=>[position.id,materialCoveragePaths(position.polygons)])),[review]);
 const labels=materialLayoutLabels(review,showReuse).filter(label=>!selection||label.positionIds.some(id=>chainIds.has(id)));
 const labelById=new Map(labels.map(label=>[`sheet:${label.positionIds[0]}`,label]));
 const layout=layoutRoofLabels(labels.map(label=>({
  id:`sheet:${label.positionIds[0]}`,text:`${label.positionIds.length>1?`${label.positionIds.length} × `:''}${roofMeasurementLabel(label.lengthMm/1000,null)}${label.kind==='reuse'?' reuse':''}`,
  anchor:viewport.toScreen(label.centre[0],label.centre[1]),selected:label.positionIds.includes(selectedId),priority:label.positionIds.length,
 })),viewport.size.width,viewport.size.height);
 const describe=(id:string)=>{const label=labelById.get(id);return label?`${label.positionIds.length} ${label.kind==='new'?'purchased sheet positions':'reused sheet positions'}, ${mm(label.lengthMm)} millimetres; select for exact details`:id;};
 return <>
  <div className="qc-owner-actions" aria-label="Sheet viewport controls"><QcButton aria-label="Zoom in on sheet layout" onClick={()=>viewport.zoom(1.3)}>Zoom in</QcButton><QcButton aria-label="Zoom out of sheet layout" onClick={()=>viewport.zoom(1/1.3)}>Zoom out</QcButton><QcButton onClick={viewport.reset}>Fit sheets</QcButton><label className="qc-owner-check"><input type="checkbox" checked={lengths} onChange={e=>setLengths(e.target.checked)}/> Sheet lengths</label></div>
  <svg ref={viewport.ref} {...viewport.handlers} role="group" tabIndex={0} aria-label="Interactive native sheet layout" viewBox={viewport.viewBox} data-hidden-labels={lengths?layout.hidden.length:0} style={{width:'100%',height:'min(65vh,560px)',minHeight:280,background:'#fafaf9',border:'1px solid #d6d3d1',borderRadius:8,touchAction:'none',cursor:'grab'}}>
    {review.faces.map(face=><path key={face.id} d={polygonsPath([face.polygon])} fill={roofFaceColor(face.id)} fillOpacity=".16" stroke={roofFaceColor(face.id)} strokeWidth={1.5} vectorEffect="non-scaling-stroke"/>)}
    {review.positions.map(p=>{const receiver=p.id===selection?.receiver.id,donor=p.id===selection?.donor?.id,root=p.id===selection?.root.id,chain=chainIds.has(p.id),role=receiver?'receiver':donor?'donor':root?'root':chain?'chain':'none';const fill=receiver?'#9333ea':donor?'#d97706':root?'#0284c7':showReuse?positionColor(p):roofFaceColor(p.faceId);const opacity=selection?(chain ? .75:.14):(showReuse?(p.kind==='reuse' ? .65:.18):.38),path=paths.get(p.id)!;
     return <g key={p.id} data-position-id={p.id} data-highlight={role} data-purchased-root={root} data-immediate-donor={donor}>
      <path data-sheet-coverage="true" d={path.fill} fill={fill} fillOpacity={opacity} stroke="none" role="button" tabIndex={0} aria-pressed={receiver} aria-label={`Sheet ${p.label}, ${p.faceId}, ${fmt(p.coverLengthMm/1000)} metres${p.kind==='reuse'?', reused':''}`} onClick={()=>onSelect(p.id)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();onSelect(p.id);}}}><title>{p.label} · {p.faceId} · {fmt(p.coverLengthMm/1000)} m measured · {p.kind==='reuse'?'reused':'new sheet'}</title></path>
      <path data-sheet-outline="true" d={path.outline} fill="none" stroke={chain?fill:'#57534e'} strokeWidth={chain?2.7:.65} vectorEffect="non-scaling-stroke" pointerEvents="none"/>
     </g>;
    })}
    {lengths&&<RoofSvgLabels labels={layout.placed} view={viewport.view} width={viewport.size.width} height={viewport.size.height} describe={describe} select={id=>{const label=labelById.get(id);if(label)onSelect(label.positionIds.includes(selectedId)?selectedId:label.positionIds[0]);}}/>}
  </svg>
  <p>Drag to pan; scroll or pinch to zoom. Keyboard: arrows to pan, + / − to zoom, Home to fit.{lengths&&layout.hidden.length>0?` ${layout.hidden.length} crowded or off-screen labels are hidden; zoom in or select a sheet for its exact length.`:''}</p>
 </>;
}

function PhysicalRootView({review,selectedId}:{review:MaterialReview;selectedId:string}){
 const selection=materialReviewSelection(review,selectedId);if(!selection)return null;
 const {root}=selection,[x,y,maxX,maxY]=root.stock,w=maxX-x,h=maxY-y,pad=Math.max(w,h)*.025;
 const members=review.positions.filter(p=>p.rootId===root.id),receiver=selection.receiver,t=receiver.toRoot;
 const supplied=receiver.suppliedBands&&materialBandPaths(receiver.suppliedBands,([px,py]):MaterialPoint=>[t.sign*px+t.x,t.sign*py+t.y]);
 return <details open><summary>Full-width supplied sheet and fitted pieces</summary><p>The dashed purple outline is the intact full-profile stock allocated to this position. Coloured areas are fitted coverage. All pieces shown come from this one purchased parent; side trims remain waste.</p><svg role="img" aria-label="Physical purchased parent and fitted reused pieces" viewBox={`${x-pad} ${y-pad} ${w+2*pad} ${h+2*pad}`} style={{width:'100%',height:320,background:'#f5f5f4'}}><rect x={x} y={y} width={w} height={h} fill="#e7e5e4" stroke="#44403c" strokeWidth="2" vectorEffect="non-scaling-stroke"/>{members.map(p=>{const t=p.toRoot,paths=materialBandPaths(p.requiredBands,([px,py]):MaterialPoint=>[t.sign*px+t.x,t.sign*py+t.y]);return <g key={p.id}><path d={paths.fill} fill={p.id===selectedId?'#9333ea':p.id===selection.donor?.id?'#d97706':p.id===root.id?'#0284c7':'#86efac'} fillOpacity=".65" stroke="none"><title>{p.label} · {p.faceId} · generation {p.generation}</title></path><path d={paths.outline} fill="none" stroke="#44403c" strokeWidth=".7" vectorEffect="non-scaling-stroke"/></g>;})}{supplied&&<path d={supplied.outline} fill="none" stroke="#9333ea" strokeWidth="2" strokeDasharray="5 3" vectorEffect="non-scaling-stroke"><title>Intact full-profile supply before trimming</title></path>}</svg><p>Ordered {mm(root.lengthMm)} × {mm(root.widthMm)} mm · {fmt(root.installedPhysicalAreaM2)} m² installed physical material · {fmt(root.terminalReusableAreaM2)} m² unused reusable stock · {fmt(root.otherRemainderAreaM2)} m² other remainder.</p></details>;
}
