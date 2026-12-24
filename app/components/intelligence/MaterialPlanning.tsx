'use client';
import {useEffect,useMemo,useRef,useState} from 'react';
import {currentSourceHash} from '@/app/lib/intelligence/owner-pilot/job-sources';
import {QcButton} from '../ui/v2/QcButton';
import type {State} from '@/app/lib/intelligence/owner-pilot/core';
import {hasCurrentImageSplit} from '@/app/lib/intelligence/owner-pilot/image-junction-decisions';
import {MATERIAL_ADAPTER_VERSION,type AgentMaterialSettings,type AgentStockProfile} from '@/app/lib/intelligence/roofing/agent-material-settings';
import type {MaterialReviewGroup} from '@/app/lib/intelligence/roofing/material-review-types';
import {MATERIAL_PALETTE,FILLER_COLOR} from '@/app/lib/takeoff/offcuts/ui/materialColors';
import {MaterialReviewPanel} from './MaterialReviewPanel';
import {allowSheetEndForEnd} from '@/app/lib/intelligence/roofing/sheet-eligibility';

const lengthMode=(stock?:AgentStockProfile):'longest'|'exact'=>stock===undefined?'longest':stock.straightRuns?.version===2?stock.straightRuns.mode:stock.straightRuns?'longest':'exact';
const fmt=(n:number)=>n.toLocaleString(undefined,{maximumFractionDigits:3});
const mm=(n:number)=>n.toLocaleString(undefined,{maximumFractionDigits:4});
type Line={componentId:string;componentRevision:string;name:string;sheetProfile?:{coverMm:number|null}};

type AuthoritativeCutRow={
 key:string;
 lengthMm:number;
 coverMm:number;
 count:number;
 linealM:number;
 straight:number;
 cut:number;
 filler:number;
 faces:Map<string,number>;
};

export function MaterialPlanning({state,component,busy,current,save,clear,expanded,viewMode='all',stockPreset,onSaveProfile,onSelectCovering,onOpenCutList,loadPreview}:{state:State;component?:Line;busy:boolean;current:boolean;save:(settings:AgentMaterialSettings)=>Promise<unknown>;clear:()=>Promise<unknown>;expanded?:boolean;viewMode?:'all'|'cutlist'|'offcuts'|'pricing';onOpenCutList?:()=>void;stockPreset?:AgentStockProfile;onSaveProfile?:(stock:AgentStockProfile)=>Promise<unknown>;onSelectCovering?:()=>void;loadPreview?:(coverMm:number,maxLengthMm:number,useSaved?:boolean)=>Promise<{plan?:State['agentMaterialPlan'];nativeSvgs?:Record<string,string>;previewStock?:AgentStockProfile}|undefined>}){
 const saved=state.agentMaterialSettings,plan=state.agentMaterialPlan;
 const staleBusinessRules=state.agentMaterialPreferenceOrigin?state.estimatingAgent?.issues?.find(issue=>issue.code==='memory-stock'):undefined;
 const sourceHash=currentSourceHash(state);
 const bound=component&&saved?.sourceHash===sourceHash&&saved?.componentId===component.componentId&&saved.componentRevision===component.componentRevision?saved:undefined;
 const knownWidth=component?.sheetProfile?.coverMm;
 const initial=bound??stockPreset;
 const binding=state.estimatingAgent?.prepared?.sheetProduct;
 const currentProduct=binding?.componentId===component?.componentId&&binding?.componentRevision===component?.componentRevision?binding:undefined;
 const fields=(stock?:AgentStockProfile)=>({coverMm:String(knownWidth??stock?.profile.coverMm??''),maxLengthMm:String(stock?.profile.maxLengthMm??25000),lengthIncrementMm:String(stock?.profile.lengthIncrementMm??1),leftLapMm:String(stock?.profile.leftLapMm??0),rightLapMm:String(stock?.profile.rightLapMm??0),endAllowanceMm:String(stock?.profile.endAllowanceMm??0),cutGapMm:String(stock?.profile.cutGapMm??5)});
 const [values,setValues]=useState(()=>fields(initial)),[reuse,setReuse]=useState(allowSheetEndForEnd(currentProduct,initial?.profile.allowEndForEnd)),[rememberForProduct,setRememberForProduct]=useState(false),[stockMode,setStockMode]=useState<AgentMaterialSettings['stockMode']>(initial?.stockMode??'bank-first'),[straightMode,setStraightMode]=useState<'longest'|'exact'>(()=>lengthMode(initial)),[profileStatus,setProfileStatus]=useState(''),[savingProfile,setSavingProfile]=useState(false);
 const [previewPlan,setPreviewPlan]=useState<State['agentMaterialPlan']|undefined>(undefined),[nativeSvgs,setNativeSvgs]=useState<Record<string,string>>({}),[previewBusy,setPreviewBusy]=useState(false),[previewError,setPreviewError]=useState('');
 const edited=useRef(false),touch=()=>{edited.current=true;setProfileStatus('');};
 useEffect(()=>{const chosen=bound??stockPreset;if(!chosen||edited.current)return;setValues(fields(chosen));setReuse(chosen.profile.allowEndForEnd);setStockMode(chosen.stockMode);setStraightMode(lengthMode(chosen));},[stockPreset,bound]);
 const labels:Record<keyof typeof values,string>={coverMm:'Effective cover (mm)',maxLengthMm:'Maximum stock length (mm)',lengthIncrementMm:'Stock length increment (mm)',leftLapMm:'Left side allowance (mm)',rightLapMm:'Right side allowance (mm)',endAllowanceMm:'End allowance (mm)',cutGapMm:'Cut clearance (mm)'};
 const valid=Object.values(values).every(v=>v.trim()!==''&&Number.isFinite(Number(v))&&Number(v)>=0)&&Number(values.coverMm)>=100&&Number(values.coverMm)<=3000&&Number(values.maxLengthMm)>=100&&Number(values.maxLengthMm)<=30000&&Number(values.lengthIncrementMm)>=1&&Number(values.lengthIncrementMm)<=100&&Number(values.leftLapMm)<=300&&Number(values.rightLapMm)<=300&&Number(values.endAllowanceMm)<=500&&Number(values.cutGapMm)<=100;
 const matching=current&&!staleBusinessRules&&plan?.sourceHash===currentSourceHash(state)&&plan?.sourceHash===saved?.sourceHash&&plan?.componentId===component?.componentId&&plan?.componentRevision===component?.componentRevision?plan:undefined;
 const fromImage=state.estimatingAgent?.extraction==='image'||state.source?.kind==='image';
 const currentMethod=matching?.adapterVersion===MATERIAL_ADAPTER_VERSION&&
  (!fromImage||matching.geometryBasis==='measured-image-faces')&&(!matching.geometryBasis||matching.faceShapeVersion===(hasCurrentImageSplit(state)?3:2))&&
  !(matching.status==='held'&&!matching.geometryBasis&&state.pdfEvidence?.document.roofProposal);
 const legacy=!currentMethod?matching:undefined,savedVisible=currentMethod?matching:undefined;
 const previewCover=knownWidth;
 const loadPreviewRef=useRef(loadPreview);loadPreviewRef.current=loadPreview;
 useEffect(()=>{
  if(!loadPreviewRef.current||!current||!sourceHash||!component||!previewCover||savedVisible||staleBusinessRules)return;
  let cancelled=false;
  setPreviewBusy(true);
  setPreviewError('');
  void loadPreviewRef.current(previewCover,25000,!!bound).then(res=>{
   const receipt=res?.plan;
   if(cancelled)return;
   if(!receipt||receipt.sourceHash!==sourceHash||receipt.componentId!==component.componentId||receipt.componentRevision!==component.componentRevision){setPreviewError('The sheet preview could not be loaded. Reopen Materials to retry.');return;}
   setPreviewPlan(receipt);
   setNativeSvgs(res.nativeSvgs??{});
   const stock=res.previewStock;
   if(stock&&!edited.current&&!bound&&!stockPreset){setValues(fields(stock));setReuse(stock.profile.allowEndForEnd);setStockMode(stock.stockMode);setStraightMode(lengthMode(stock));}
  }).catch(error=>{if(!cancelled)setPreviewError(error instanceof Error?error.message:'The sheet preview could not be loaded.');})
   .finally(()=>{if(!cancelled)setPreviewBusy(false);});
  return()=>{cancelled=true;};
 },[current,sourceHash,previewCover,component?.componentId,component?.componentRevision,savedVisible,staleBusinessRules,bound,stockPreset]);
 const visible=savedVisible??(previewPlan?.sourceHash===sourceHash?previewPlan:undefined);
 const isPreviewOnly=!savedVisible&&!!visible;
 const purchase=visible?.status==='prepared'?visible.purchase:undefined;
 const partial=visible?.unplannedFaces?.length?visible.unplannedFaces:undefined;
 const pendingPitches=visible?.pendingPitchFaces;
 const requiresReview=!!(partial||pendingPitches?.length);
 const extraCover=purchase?purchase.suppliedCoverAreaM2-purchase.netRoofAreaM2:0;
 const excessPercent=purchase&&extraCover>=2?100*extraCover/purchase.netRoofAreaM2:0;
 const usageNotice=purchase&&excessPercent>=15?<p className="qc-owner-warning">Review material allowance. The cut list uses <strong>{Math.round(excessPercent)}% extra cover</strong> ({fmt(purchase.suppliedCoverAreaM2)} m² of sheet cover for {fmt(purchase.netRoofAreaM2)} m² of measured sloped roof). Check the layout before pricing.</p>:null;
 const previewProblem=previewError||(visible?.status==='held'?visible.reason:undefined);
 const allowances=visible?.newStockAllowances;
 const unavailable=<>
  {pendingPitches?.length ? <p className="qc-owner-warning">Sheet lengths and offcuts include the new ridge. Confirm the pitches for {pendingPitches.join(', ')} before applying the cut list to pricing.</p> : null}
  {partial?<p className="qc-owner-warning">Cut lengths are ready for the checked faces. Review the roof shape, pitch or fall for {partial.join(', ')} to complete the order. Quote pricing can continue from measured quantities.</p>:previewProblem?<p className="qc-owner-warning">{previewProblem}</p>:null}
 </>;
 const reviewGroups:MaterialReviewGroup[]=useMemo(()=>visible?.groups.flatMap(group=>group.review?[{id:group.id,label:group.label,review:group.review}]:[])??[],[visible]);

 // Build the authoritative Cut List directly from purchase.purchaseRows so large
 // roofs whose interactive review omits sections NEVER undercount ordered sheets.
 const authoritativeCutList=useMemo(()=>{
  if(!purchase)return [] as AuthoritativeCutRow[];
  const rootMeta=new Map<string,{kind:'straight'|'cut'|'filler';sectionLabel:string}>();
  for(const g of reviewGroups){
   for(const root of g.review.roots){
    const section=g.review.sections.find(s=>s.id===root.sectionId)?.label??root.faceId;
    rootMeta.set(`${g.id}:${root.id}`,{kind:root.kind,sectionLabel:section});
   }
  }
  const byKey=new Map<string,AuthoritativeCutRow>();
  for(const row of purchase.purchaseRows){
   const lengthMm=Math.round(row.lengthM*1000*1000)/1000;
   const coverMm=Math.round(row.effectiveCoverM*1000*1000)/1000;
   const key=`${lengthMm}:${coverMm}`;
   let entry=byKey.get(key);
   if(!entry){
    entry={key,lengthMm,coverMm,count:0,linealM:0,straight:0,cut:0,filler:0,faces:new Map()};
    byKey.set(key,entry);
   }
   entry.count+=1;
   entry.linealM+=row.lengthM;
   const meta=rootMeta.get(`${row.groupId}:${row.rootDemandId}`);
   if(meta?.kind==='straight')entry.straight+=1;
   else if(meta?.kind==='cut')entry.cut+=1;
   else if(meta?.kind==='filler')entry.filler+=1;
   const faceKey=meta?.sectionLabel?`${meta.sectionLabel} (${row.faceId})`:row.faceId;
   entry.faces.set(faceKey,(entry.faces.get(faceKey)??0)+1);
  }
  return [...byKey.values()].sort((a,b)=>b.lengthMm-a.lengthMm||b.count-a.count);
 },[purchase,reviewGroups]);

 const totalReusedPositions=useMemo(()=>visible?visible.groups.reduce((sum,g)=>sum+(g.reusedPositions??0),0):0,[visible]);
 const stock=():AgentStockProfile=>({profile:{id:`component:${component!.componentId}`,...Object.fromEntries(Object.entries(values).map(([key,value])=>[key,Number(value)])) as Omit<AgentMaterialSettings['profile'],'id'|'allowEndForEnd'|'rulesConfirmed'>,allowEndForEnd:reuse,rulesConfirmed:true},stockMode,straightRuns:{version:2 as const,mode:straightMode}});

 const applySettings=async()=>{
  if(!component||busy||!current||!valid||requiresReview||Number(values.coverMm)!==knownWidth)return;
  const profile=stock();
  const savedPlan=await save({version:1,sourceHash:currentSourceHash(state)!,componentId:component.componentId,componentRevision:component.componentRevision,...profile,confirmed:true});
  if(savedPlan!==false&&rememberForProduct&&onSaveProfile){
   setSavingProfile(true);
   try{
    const res=await onSaveProfile(profile);
    setProfileStatus(res===false?'Cut list generated, but company stock rule was not saved.':'Saved as company default for this product.');
   }catch{setProfileStatus('Cut list generated, but company stock rule could not be saved.');}
   finally{setSavingProfile(false);}
  }
 };

 const systemBadge=bound?`${bound.stockMode==='bank-first'?'Shared cutting stock (bank-first)':'Individual lanes (per-lane)'} · End-for-end reuse: ${bound.profile.allowEndForEnd?'On':'Off'} · Straight runs: ${lengthMode(bound)==='longest'?'Longest':'Exact'} · Cover ${bound.profile.coverMm} mm · Max ${bound.profile.maxLengthMm.toLocaleString()} mm`:null;

 const settingsForm=component?(
  <details open={false} className="qc-owner-card" style={{padding:16}}>
   <summary>{purchase&&!isPreviewOnly?'Adjust offcut & sheet rules':'Adjust offcut & sheet rules (defaults: 25 m max · bank-first)'}</summary>
   <p style={{margin:'6px 0 0'}}>Automatically running the QuoteCore+ Offcuts engine for <strong>{component.name}</strong> ({values.coverMm} mm cover · {Number(values.maxLengthMm).toLocaleString()} mm max · {stockMode==='bank-first'?'shared offcut bank':'per-lane'}). Adjust only if your rollformer has specific constraints.</p>
   {stockPreset&&!bound&&<p style={{margin:'4px 0 0'}}>Pre-filled from your saved company rules for this product.</p>}
   <div className="qc-owner-grid">
    <label>{labels.coverMm}<input className="qc-owner-input" type="number" min="100" max="3000" step="any" value={values.coverMm} readOnly title="Effective cover is set by this library product" onChange={e=>{setValues(v=>({...v,coverMm:e.target.value}));touch();}}/></label>
    <label>{labels.maxLengthMm}<input className="qc-owner-input" type="number" min="100" max="30000" step="any" placeholder="e.g. 12000 or 18000" value={values.maxLengthMm} disabled={busy} onChange={e=>{setValues(v=>({...v,maxLengthMm:e.target.value}));touch();}}/></label>
    <label>Offcut system<select className="qc-owner-input" value={stockMode} disabled={busy} onChange={e=>{setStockMode(e.target.value as typeof stockMode);touch();}}><option value="bank-first">Shared cutting stock (bank-first)</option><option value="per-lane">Individual sheet lanes (per-lane)</option></select></label>
    <label>Straight sheet lengths<select className="qc-owner-input" value={straightMode} disabled={busy} onChange={e=>{setStraightMode(e.target.value as 'longest'|'exact');touch();}}><option value="longest">Longest in each straight section</option><option value="exact">Keep individual exact lengths</option></select></label>
   </div>
   <label className="qc-owner-check"><input type="checkbox" checked={reuse} disabled={busy} onChange={e=>{setReuse(e.target.checked);touch();}}/>This product permits end-for-end offcut reuse.</label>
   <details style={{marginTop:4}}><summary style={{fontSize:13}}>Advanced allowances &amp; rounding</summary>
    <div className="qc-owner-grid">
     {(['lengthIncrementMm','leftLapMm','rightLapMm','endAllowanceMm','cutGapMm'] as const).map(key=><label key={key}>{labels[key]}<input className="qc-owner-input" type="number" min="0" step="any" value={values[key]} disabled={busy} onChange={e=>{setValues(v=>({...v,[key]:e.target.value}));touch();}}/></label>)}
    </div>
   </details>
   {onSaveProfile&&<label className="qc-owner-check"><input type="checkbox" checked={rememberForProduct} disabled={busy||savingProfile} onChange={e=>setRememberForProduct(e.target.checked)}/>Remember these rules for future jobs using this product</label>}
   <div className="qc-owner-actions">
    <QcButton variant="primary" disabled={busy||savingProfile||!current||!valid||requiresReview||Number(values.coverMm)!==knownWidth} onClick={()=>void applySettings()}>{purchase&&!isPreviewOnly?'Recalculate cut list & offcuts':'Apply these sheet lengths to pricing'}</QcButton>
    {saved&&<QcButton variant="ghost" disabled={busy} onClick={()=>void clear()}>Use measured area instead</QcButton>}
   </div>
   {profileStatus&&<p role="status">{profileStatus}</p>}
  </details>
 ):null;

 if(viewMode==='pricing')return <section className="qc-owner-card" aria-label="Sheet quantities for pricing">
  <h3>Sheet quantities</h3>
  {previewBusy&&!purchase&&<p role="status">Calculating sheet lengths…</p>}
  {unavailable}
  {purchase&&<><p><strong>{purchase.newSheets} new sheets · {fmt(purchase.purchasedLinealM)} lm</strong> · {totalReusedPositions?totalReusedPositions+' positions covered by offcuts':'New stock for every position'}{isPreviewOnly&&!requiresReview?' · preview, ready to review':''}</p>{usageNotice}</>}
  {onOpenCutList&&<QcButton size="sm" onClick={onOpenCutList}>Review cut list</QcButton>}
 </section>;

 if(!component){
  return <section className="qc-owner-card"><h3>{viewMode==='offcuts'?'Offcuts map':'Sheet cut list'}</h3><p>No sheet roofing covering is assigned yet. Pick a long-run covering component from your library to calculate the exact cut list and installer offcuts map.</p>{onSelectCovering&&<div className="qc-owner-actions"><QcButton variant="primary" disabled={busy} onClick={onSelectCovering}>+ Choose roof covering component</QcButton></div>}</section>;
 }

 const body=(
  <div className="qc-owner-form">
   <div className="qc-owner-line" style={{alignItems:'center'}}>
    <div>
     <h3 style={{margin:0}}>{viewMode==='offcuts'?'Installer offcuts map':viewMode==='cutlist'?'Sheet cut list':'Sheet layout & offcuts'}</h3>
     <p style={{margin:'4px 0 0'}}><strong>{component.name}</strong>{systemBadge?` · ${systemBadge}`:isPreviewOnly?` · ${previewCover} mm effective cover`:knownWidth?` · ${knownWidth} mm effective cover`:''}</p>
    </div>
    {purchase&&<span className="qc-intel-pill" data-tone={isPreviewOnly?'accent':'success'}>{purchase.newSheets} sheets · {fmt(purchase.purchasedLinealM)} lm{isPreviewOnly?' (preview)':''}</span>}
   </div>

   {previewBusy&&!purchase&&<p role="status" style={{margin:0,fontSize:13}}>Running native Offcuts generator &amp; deriving sheet cut list…</p>}
   {isPreviewOnly&&purchase&&!requiresReview&&<div className="qc-intel-spec-banner">
    <div>
     <strong style={{fontSize:13}}>Sheet layout &amp; cut list ({purchase.effectiveCoverMm} mm effective cover)</strong>
     <p style={{margin:'2px 0 0',fontSize:12,color:'var(--qc-text-secondary)'}}>{component?`Roof coverage (${fmt(purchase.netRoofAreaM2)} m²) → Offcuts engine (${purchase.newSheets} new parent sheets + ${totalReusedPositions} reused offcuts).`:'Choose a covering component to price these sheets.'}</p>
    </div>
    <div className="qc-owner-actions">
     {component?<QcButton size="sm" variant="primary" disabled={busy||savingProfile||!current||!valid||requiresReview} onClick={()=>void applySettings()}>Apply to quote pricing</QcButton>:onSelectCovering&&<QcButton size="sm" variant="primary" disabled={busy} onClick={onSelectCovering}>+ Choose covering component</QcButton>}
    </div>
   </div>}

   {staleBusinessRules&&<p role="alert" className="qc-owner-warning">{staleBusinessRules.message}</p>}
   {unavailable}
   {!!allowances?.length&&<ul aria-label="New material allowances">{allowances.map(face=><li key={face.faceId}>
    <strong>{face.label} · New material allowance</strong>{face.areaM2===null?'':` · ${fmt(face.areaM2)} m² estimated roof surface`}. Review the ridge and fall before ordering sheets for this face.
   </li>)}</ul>}
   {purchase&&visible?.simplerLayout&&<details>
    <summary>Compare a simpler cut list</summary>
    <p>Lowest stock · {fmt(purchase.purchasedLinealM)} lm · {purchase.newSheets} sheets · {totalReusedPositions} reused · {authoritativeCutList.length} lengths · {authoritativeCutList.filter(row=>row.count===1).length} one-offs</p>
    <p>Simpler layout · {fmt(visible.simplerLayout.purchasedLinealM)} lm · {visible.simplerLayout.newSheets} sheets · {visible.simplerLayout.reused} reused · {visible.simplerLayout.distinctLengths} lengths · {visible.simplerLayout.oneOffLengths} one-offs</p>
    {!!visible.simplerLayout.routes.length&&<ul>{visible.simplerLayout.routes.map(route=><li key={route.from+'-'+route.to}>{route.from} to {route.to} · {route.count} reused</li>)}</ul>}
   </details>}
   {usageNotice}
   {!!visible?.unclassifiedCuts?.length&&<p>Some angled edges have no classification. Classify them in Digital Takeoff before checking those edges for additional offcut reuse.</p>}
   {legacy&&<p role="status" className="qc-owner-warning">This saved sheet plan uses an earlier planning method. Review the recalculated quantities before applying them to pricing.</p>}

   {purchase&&<>
    {/* Authoritative 4-KPI Cut & Offcut Summary */}
    <div className="qc-intel-kpi-strip" aria-label="Sheet purchase summary">
     <div className="qc-intel-kpi"><strong>{purchase.newSheets} sheets</strong><span>Purchased parent sheets ({totalReusedPositions} offcuts reused)</span></div>
     <div className="qc-intel-kpi"><strong>{authoritativeCutList.length} lengths</strong><span>Distinct order lengths</span></div>
     <div className="qc-intel-kpi"><strong>{fmt(purchase.purchasedLinealM)} lm</strong><span>Total purchased lineal metres</span></div>
     <div className="qc-intel-kpi"><strong>{fmt(purchase.suppliedCoverAreaM2)} m²</strong><span>Supplied cover ({fmt(purchase.netRoofAreaM2)} m² roof surface)</span></div>
    </div>
    {visible?.provisional&&<p className="qc-owner-warning">Provisional scale. Sheet lengths and prices will recalculate when you confirm the real scale.</p>}

    {/* Cut List View (Derived directly from Offcuts engine purchase.purchaseRows) */}
    {(viewMode==='cutlist'||viewMode==='all')&&<section className="qc-owner-card" aria-label="Authoritative sheet cut list">
     <div className="qc-owner-head" style={{alignItems:'center'}}>
      <div><h4 style={{margin:0}}>{partial?'Cut list for checked faces':requiresReview?'Provisional cut list':'Order cut list'} ({purchase.newSheets} purchased sheets across {authoritativeCutList.length} lengths)</h4><p style={{margin:'2px 0 0'}}>Derived directly from the Offcuts layout — new parent sheets only ({totalReusedPositions} offcut positions reused without double-billing).</p></div>
     </div>
     <div className="qc-owner-table">
      <table>
       <thead><tr><th>Order length</th><th>Qty</th><th>Type</th><th>Roof sections</th><th>Lineal m</th></tr></thead>
       <tbody>
        {authoritativeCutList.map(row=><tr key={row.key}>
         <td><strong>{mm(row.lengthMm)} mm</strong><small className="block">{mm(row.coverMm)} mm cover</small></td>
         <td><strong>{row.count}</strong></td>
         <td>{[row.straight?`${row.straight} straight`:'',row.cut?`${row.cut} cutting`:'',row.filler?`${row.filler} filler`:''].filter(Boolean).join(' · ')||'Parent sheet'}</td>
         <td>{[...row.faces.entries()].map(([f,c])=>`${f} × ${c}`).join(', ')}</td>
         <td>{fmt(row.linealM)} lm</td>
        </tr>)}
       </tbody>
       <tfoot><tr><th>Total</th><td><strong>{purchase.newSheets}</strong></td><td colSpan={2}>{authoritativeCutList.length} distinct order lengths</td><td><strong>{fmt(purchase.purchasedLinealM)} lm</strong></td></tr></tfoot>
      </table>
     </div>
     <details><summary>Every individual purchased sheet ({purchase.purchaseRows.length})</summary><div className="qc-owner-table"><table><thead><tr><th>Roof group</th><th>Source face</th><th>Sheet</th><th>Length</th><th>Cover width</th></tr></thead><tbody>{purchase.purchaseRows.map(row=><tr key={`${row.groupId}:${row.rootDemandId}`}><td>{row.groupId}</td><td>{row.faceId}</td><td>{row.rootDemandId}</td><td>{fmt(row.lengthM)} m</td><td>{fmt(row.effectiveCoverM*1000)} mm</td></tr>)}</tbody></table></div></details>
     {purchase.warnings.length>0&&<details><summary>Layout assumptions ({purchase.warnings.length})</summary><ul>{purchase.warnings.map((warning,i)=><li key={i}>{warning}</li>)}</ul></details>}
    </section>}

    {/* Offcuts Map View (Exact main QuoteCore+ Offcuts engine SVG + interactive inspector) */}
    {(viewMode==='offcuts'||viewMode==='all')&&<>
     {visible!.groups.map(group=>{
      const svg=(isPreviewOnly?nativeSvgs[group.id]:undefined)??group.svg;
      if(!svg&&group.review)return null;
      return <section key={group.id} className="qc-owner-card" aria-label={`Offcuts map for ${group.label}`}>
       <div className="qc-owner-head" style={{alignItems:'center'}}>
        <div>
         <h4 style={{margin:0}}>{group.label} · {group.newSheets} new sheets · {group.reusedPositions} reused offcuts</h4>
         <p style={{margin:'2px 0 0',fontSize:13}}>Rendered directly by QuoteCore+’s native Offcuts engine.</p>
        </div>
        <div className="qc-intel-legend" aria-label="Offcuts colour legend">
         <span className="qc-intel-legend-item"><span className="qc-intel-dot" style={{background:MATERIAL_PALETTE[0],borderRadius:2,width:12,height:12}}/>Solid = New sheets</span>
         <span className="qc-intel-legend-item"><span className="qc-intel-dot" style={{width:12,height:12,borderRadius:2,border:`1.5px dashed ${MATERIAL_PALETTE[0]}`,background:`repeating-linear-gradient(45deg, transparent, transparent 2px, ${MATERIAL_PALETTE[0]} 2px, ${MATERIAL_PALETTE[0]} 3px), repeating-linear-gradient(-45deg, transparent, transparent 2px, ${MATERIAL_PALETTE[0]} 2px, ${MATERIAL_PALETTE[0]} 3px)`}}/>Cross-hatch = Reused offcuts</span>
         <span className="qc-intel-legend-item"><span className="qc-intel-dot" style={{background:FILLER_COLOR,borderRadius:2,width:12,height:12,border:'1px dotted #46505E'}}/>Grey = Fillers</span>
        </div>
       </div>
       {svg?<NativeSheetImage svg={svg} label={`Native QuoteCore+ Offcuts map for ${group.label}`}/>:previewBusy?<p role="status" style={{margin:0,fontSize:13}}>Rendering native Offcuts map…</p>:<p>{group.reviewUnavailable??'A detailed layout is unavailable for this group. The reconciled purchase schedule remains in the cut list.'}</p>}
      </section>;
     })}
     {reviewGroups.length>0&&<details open={!isPreviewOnly||!Object.keys(nativeSvgs).length} className="qc-owner-card" style={{padding:14}}>
      <summary style={{fontSize:13}}>Interactive sheet-by-sheet inspector &amp; cut diagrams ({purchase.newSheets} parents · {totalReusedPositions} reused offcuts)</summary>
      <div style={{marginTop:10}}>
       {reviewGroups.length!==visible!.groups.length&&<p className="qc-owner-warning">The interactive inspector shows {reviewGroups.length} of {visible!.groups.length} roof groups; the Cut List includes every purchased sheet across all groups.</p>}
       <MaterialReviewPanel key={`${purchase.receiptFingerprint}:${viewMode}`} groups={reviewGroups} componentId={visible!.componentId} componentRevision={visible!.componentRevision} initialView={isPreviewOnly&&viewMode==='offcuts'?'reuse':'layout'} hidePurchaseTab={viewMode==='offcuts'}/>
      </div>
     </details>}
    </>}
   </>}

   {settingsForm}
  </div>
 );

 if(viewMode==='cutlist'||viewMode==='offcuts')return body;
 return <details className="qc-owner-card" open={expanded||undefined}><summary><strong>Sheet layout and purchased material</strong>{purchase?` · ${purchase.newSheets} sheets · ${fmt(purchase.purchasedLinealM)} lm`:''}</summary>{body}</details>;
}

/** The native Offcuts engine SVG rendered safely as an image with zoom controls. */
function NativeSheetImage({svg,label}:{svg:string;label:string}){
 const [url,setUrl]=useState(''),[zoom,setZoom]=useState(1);
 useEffect(()=>{const next=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'}));setUrl(next);return()=>URL.revokeObjectURL(next);},[svg]);
 if(!url)return null;
 return <div className="qc-owner-form" style={{gap:8}}>
  <div className="qc-owner-actions" aria-label="Offcuts map zoom controls">
   <QcButton size="sm" onClick={()=>setZoom(z=>Math.min(3,+(z+0.35).toFixed(2)))}>Zoom in</QcButton>
   <QcButton size="sm" onClick={()=>setZoom(z=>Math.max(0.6,+(z-0.35).toFixed(2)))}>Zoom out</QcButton>
   <QcButton size="sm" variant="ghost" onClick={()=>setZoom(1)}>Fit map</QcButton>
   <a href={url} target="_blank" rel="noopener noreferrer" className="qc-button" data-qc-component="C02" data-qc-variant="ghost" data-qc-size="sm">Open full size ↗</a>
  </div>
  <div style={{overflow:'auto',maxHeight:'min(72vh,640px)',border:'1px solid var(--qc-border-divider)',borderRadius:10,background:'#fff'}}>
   <img className="qc-owner-plan" src={url} alt={label} style={{width:`${zoom*100}%`,maxWidth:'none',display:'block',border:0}}/>
  </div>
 </div>;
}
