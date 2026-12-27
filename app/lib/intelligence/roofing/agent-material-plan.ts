/** Native cut planning for the current Intelligence roof. The existing sheet
 * solver, physical root ledger and material-quantity adapter remain the only
 * quantity authorities. This receipt never approves an order or a quote. */
import type {State} from '../owner-pilot/core';
import {currentSourceHash} from '../owner-pilot/job-sources';
import {hasCurrentImageSplit} from '../owner-pilot/image-junction-decisions';
import {agentGeometryFingerprint} from './agent-review';
import {agentCandidateRoof} from './agent-candidate';
import {buildRoofReview,type RoofReviewView,type RoofReviewGroup} from '../structured-geometry/roof-review-view';
import {analyse,type GeometryDocument} from '../structured-geometry/core';
import {digest} from '../policy/approval';
import {ensure} from '../contracts/validation';
import {flowFromAngle,confirmReviewedFace} from '../../takeoff/offcuts/core/directions';
import {boundaryForPolygon,drawingToleranceMm,refreshFaceBoundary} from '../../takeoff/offcuts/core/reviewGeometry';
import {optimise,optimiseLegacy,validateSolution,type SearchHooks} from '../../takeoff/offcuts/core/solver';
import {validateDraft} from '../../takeoff/offcuts/core/editing';
import {quantitySummary,quoteQuantityProposal,type PurchaseRow} from '../../takeoff/offcuts/core/quantities';
import {buildMaterialBanks} from '../../takeoff/offcuts/core/materialBanks';
import {ridgeDonorCandidates} from '../../takeoff/offcuts/core/ridgeDonorCandidates';
import {eaveLaneCandidates,eaveRecutChains} from '../../takeoff/offcuts/core/eaveLaneCandidates';
import {refineUnconsumedStock} from '../../takeoff/offcuts/core/stockLength';
import {rootSheetLedger} from '../../takeoff/offcuts/core/purchaseLedger';
import {DEFAULT_SETTINGS,type RoofInput,type RoofFace,type RoofEdge,type Draft,type SolveRequest} from '../../takeoff/offcuts/core/types';
import {renderSvg} from '../../takeoff/offcuts/ui/svg';
import {MATERIAL_ADAPTER_VERSION,SPLIT_FACE_SHAPE_VERSION,parseAgentMaterialSettings,type AgentMaterialSettings} from './agent-material-settings';
import {buildMaterialReview} from './material-review';
import type {MaterialReview} from './material-review-types';
export {MATERIAL_ADAPTER_VERSION,parseAgentMaterialSettings,type AgentMaterialSettings,type AgentStockProfile} from './agent-material-settings';

export type MaterialPurchase={receiptFingerprint:string;sourceHash:string;purchasedLinealM:number;suppliedCoverAreaM2:number;suppliedProfileAreaM2:number;netRoofAreaM2:number;newSheets:number;effectiveCoverMm:number;purchaseRows:(PurchaseRow&{groupId:string})[];warnings:string[]};
type MaterialGroup={id:string;label:string;faceIds:string[];/** Legacy saved receipts retain an image fallback. New receipts keep one compact interactive projection. */svg?:string;review?:MaterialReview;reviewUnavailable?:string;newSheets:number;reusedPositions:number;nativeQuantityFingerprint:string;nativeEngineVersion:string};
export type MaterialLayoutComparison={purchasedLinealM:number;newSheets:number;reused:number;distinctLengths:number;oneOffLengths:number;routes:{from:string;to:string;count:number}[]};
export type AgentMaterialPlan={version:1;adapterVersion:typeof MATERIAL_ADAPTER_VERSION|'qc.agent-material.v1'|'qc.agent-material.v2'|'qc.agent-material.v3'|'qc.agent-material.v4'|'qc.agent-material.v5';sourceHash:string;inputFingerprint:string;componentId:string;componentRevision:string;settingsFingerprint:string;status:'prepared'|'held';reason?:string;durationMs:number;provisional:boolean;geometryBasis?:'measured-image-faces'|'measured-pdf-faces';unplannedFaces?:string[];pendingPitchFaces?:string[];newStockAllowances?:{faceId:string;label:string;areaM2:number|null}[];faceShapeVersion?:2|3|4;unclassifiedCuts?:string[];simplerLayout?:MaterialLayoutComparison;purchase?:MaterialPurchase;groups:MaterialGroup[];commercialAuthorized:false;orderReady:false};
const clean=(value:unknown)=>JSON.parse(JSON.stringify(value));
const agrees=(a:number,b:number)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=Math.max(1e-6,Math.max(Math.abs(a),Math.abs(b))*1e-9);

/** Exact native geometry and profile bind every cached plan. Recalibration,
 * pitch edits, source selection and changed supplier rules invalidate it. */
export function materialInputFingerprint(s:State,settings:AgentMaterialSettings){
 ensure(currentSourceHash(s)===settings.sourceHash,'Material settings belong to another source.');
 const image=s.estimatingAgent?.extraction==='image'||s.source?.kind==='image';
 const proposalHasHeldEdges=!!s.pdfEvidence?.document.roofProposal&&agentCandidateRoof(s)?.edges.some(edge=>edge.physical===null);
 const faceShapeMethod=image||proposalHasHeldEdges;
 return digest(clean({adapter:MATERIAL_ADAPTER_VERSION,geometry:agentGeometryFingerprint(s),settings,
  ...(faceShapeMethod?{sheetMethod:`classified-face-shapes-v${hasCurrentImageSplit(s)?SPLIT_FACE_SHAPE_VERSION:2}`}:{})}));
}

/** Invalid geometry can still produce a local held task. The compact sentinel
 * identifies that source/page/settings failure only; it never authorizes
 * quantities and changes to a real geometry fingerprint once evidence is valid. */
function materialInputSnapshot(s:State,settings:AgentMaterialSettings){
 ensure(currentSourceHash(s)===settings.sourceHash,'Material settings belong to another source.');
 try{return {inputFingerprint:materialInputFingerprint(s,settings),reason:undefined};}
 catch(error){
  const reason=error instanceof Error?error.message:'Current native geometry is unavailable.';
  const inputFingerprint=digest(clean({adapter:MATERIAL_ADAPTER_VERSION,unavailable:true,sourceHash:settings.sourceHash,page:s.pdfNativePage??s.plan?.page??null,kind:s.structured?.source.format??s.source?.kind??'pdf',settings,reason}));
  return {inputFingerprint,reason};
 }
}

/** Automatic orchestration can reuse a current held task without repeatedly
 * preparing/persisting it. Explicit retry still invokes preparation normally. */
export function materialPlanMatchesInput(s:State,raw:AgentMaterialSettings,plan:AgentMaterialPlan|undefined):boolean{
 try{
  if(!plan||plan.version!==1||plan.adapterVersion!==MATERIAL_ADAPTER_VERSION||plan.commercialAuthorized!==false||plan.orderReady!==false)return false;
  const settings=parseAgentMaterialSettings(raw),snapshot=materialInputSnapshot(s,settings);
  if(plan.sourceHash!==settings.sourceHash||plan.componentId!==settings.componentId||plan.componentRevision!==settings.componentRevision||plan.settingsFingerprint!==digest(settings)||plan.inputFingerprint!==snapshot.inputFingerprint)return false;
  return snapshot.reason!==undefined?plan.status==='held'&&plan.reason===snapshot.reason:plan.status==='held'||materialReceiptValid(plan);
 }catch{return false;}
}

/** Review can show one complete evidenced scene alongside its component
 * groups. Use it only after proving that those previews are an exact partition
 * of the same native faces in the same frame; never double-count or choose an
 * ambiguous duplicate model. Relative groups remain separate when no evidenced
 * aggregate exists. */
export function materialRoofGroups(view:RoofReviewView):RoofReviewGroup[]{
 const groups=view.groups.filter(g=>g.document),expected=new Set(view.faces.map(f=>f.id));
 ensure(expected.size===view.faces.length&&expected.size>0&&groups.length>0&&groups.length<=9,'Review the disconnected roof groups before sheet planning.');
 for(const group of groups){
  const doc=group.document!,ids=doc.faces.map(f=>f.id);
  ensure(doc.sourceHash===view.sourceHash&&ids.length>0&&new Set(ids).size===ids.length&&ids.every(id=>expected.has(id))&&new Set(group.faceIds).size===group.faceIds.length&&group.faceIds.length===ids.length&&group.faceIds.every(id=>ids.includes(id)),'Material group does not match the current source faces.');
 }
 const whole=groups.filter(g=>g.document!.faces.length===expected.size);
 ensure(whole.length<=1,'More than one complete roof model is available; review the intended geometry.');
 if(whole.length===1&&groups.length>1){
  const combined=whole[0],doc=combined.document!,parts=groups.filter(g=>g!==combined),ids=parts.flatMap(g=>g.document!.faces.map(f=>f.id));
  ensure(combined.datum==='evidenced'&&parts.every(g=>g.datum==='evidenced')&&ids.length===expected.size&&new Set(ids).size===ids.length,'Aggregate and individual roof previews do not describe one complete evidenced scope.');
  const frame=(d:GeometryDocument)=>clean({sourceHash:d.sourceHash,format:d.format,basis:d.basis??null,units:d.units,origin:d.origin});
  for(const part of parts){
   ensure(digest(frame(part.document!))===digest(frame(doc)),'Roof preview coordinate frames differ.');
   for(const face of part.document!.faces)ensure(digest(clean(face))===digest(clean(doc.faces.find(f=>f.id===face.id))),'Aggregate and individual roof faces differ.');
  }
  return [combined];
 }
 const ids=groups.flatMap(g=>g.document!.faces.map(f=>f.id));
 ensure(groups.length<=8&&new Set(ids).size===ids.length&&ids.length===expected.size&&[...expected].every(id=>ids.includes(id)),'The sheet plan must cover each measured roof face exactly once.');
 return groups;
}

export function nativeRequest(document:GeometryDocument,groupId:string,settings:AgentMaterialSettings,sourceRevision:string):SolveRequest&{surface:number}{
 const measured=analyse(document);
 ensure(document.faces.length>0&&document.faces.length<=80&&!document.faces.some(f=>f.holes.length)&&measured.overlap<=1e-7&&!measured.issues.includes('Non-manifold or ambiguous shared boundary'),'Native sheet planning requires complete non-overlapping roof faces; review openings or overlapping scope.');
 ensure(measured.faces.every(f=>f.downhill!==null&&f.pitch>0&&f.pitch<=75),'Sheet planning needs a supported pitch and fall direction for each face.');
 ensure(!measured.edges.some(e=>['uncertain','slope-break','coplanar-seam','opening-boundary'].includes(e.kind)),'Review ambiguous roof edges before sheet planning.');
 const vertices=document.faces.flatMap(f=>f.outer),minX=Math.min(...vertices.map(p=>p[0])),maxX=Math.max(...vertices.map(p=>p[0])),minY=Math.min(...vertices.map(p=>p[1])),maxY=Math.max(...vertices.map(p=>p[1]));
 const point=(p:number[])=>({x:(p[0]-minX)*1000,y:(maxY-p[1])*1000});
 const edges:RoofEdge[]=measured.edges.map((e,i)=>({id:`${groupId}:edge-${i+1}`,a:point(e.a),b:point(e.b),kind:e.kind==='ridge'||e.kind==='hip'||e.kind==='valley'?e.kind:e.kind==='eave-candidate'?'spouting':e.kind==='rake-candidate'?'barge':'unknown'}));
 const outlines=document.faces.map(f=>({id:f.id,name:f.id,polygon:f.outer.map(point)}));
 // The native planner receives a completely specified metric candidate. This
 // input acknowledgement is not the owner's commercial or scale approval.
 const roof:RoofInput={schemaVersion:1,quoteId:'intelligence-candidate',pageId:groupId,areaScopeId:null,imageRevision:document.sourceHash,sceneWidth:(maxX-minX)*1000,sceneHeight:(maxY-minY)*1000,mmPerSceneUnit:1,calibrationConfirmed:true,outlines,edges,sourceRevision,draftingTolerance:'tight'};
 const faces:RoofFace[]=outlines.map(f=>{const m=measured.faces.find(m=>m.id===f.id)!;return confirmReviewedFace(refreshFaceBoundary({id:f.id,name:f.name,polygon:f.polygon,boundary:[],flow:flowFromAngle((360-m.downhill!)%360),pitchDeg:m.pitch,lap:1,lapLocked:false,laneOffsetMm:0,confirmed:false,provenance:'derived',flowSource:'inferred'},roof));});
 return {roof,faces,profile:settings.profile,settings:{...DEFAULT_SETTINGS,stockMode:settings.stockMode,straightRuns:settings.straightRuns?.version===1?{version:2,mode:'longest'}:settings.straightRuns??{version:2,mode:'exact'},maxTrials:8,maxMilliseconds:1500,maxSheets:400,globalBankSearch:false,provisionalReuse:false},surface:measured.faces.reduce((sum,f)=>sum+f.netSurface,0)};
}

function faceShapeRequest(view:RoofReviewView,settings:AgentMaterialSettings,sourceRevision:string){
 ensure(view.sheetFaces&&view.faces.length>0&&view.faces.length<=80,'Check the roof face boundaries and measurement scale to calculate sheets.');
 const directions=new Map(view.sheetFaces.map(face=>[face.id,face]));
 const heldFaces=new Set(view.junctions?.filter(j=>j.holdReuse).map(j=>j.faceId));
 const inScope=view.faces.filter(face=>!face.excluded);
 const available=inScope.filter(face=>!heldFaces.has(face.id)&&directions.has(face.id)&&face.gross!==null&&face.gross>0&&face.pitch!==null&&face.pitch>0&&face.pitch<=75);
 const names=new Map(available.map(face=>[face.id,face.label]));
 const unplannedFaces=inScope.filter(face=>!names.has(face.id)).map(face=>face.label);
 ensure(available.length>0,'Check roof face pitches and fall directions to calculate sheet lengths.');
 const sourceFaces=view.sheetFaces.filter(face=>names.has(face.id));
 const vertices=sourceFaces.flatMap(face=>face.ring);
 const minX=Math.min(...vertices.map(p=>p[0])),maxY=Math.max(...vertices.map(p=>p[1]));
 const point=([x,y]:[number,number])=>({x:(x-minX)*1000,y:(maxY-y)*1000});
 const outlines=sourceFaces.map(face=>({id:face.id,name:names.get(face.id)??face.id,polygon:face.ring.map(point)}));
 const kinds:Record<string,RoofEdge['kind']>={ridge:'ridge',valley:'valley',hip:'hip',broken_hip:'broken_hip',gutter:'spouting',spouting:'spouting',barge:'barge',
  'eave-candidate':'spouting','rake-candidate':'barge'};
 const edges=(view.sheetEdges??[]).map(edge=>({id:edge.id,a:point(edge.a),b:point(edge.b),kind:kinds[edge.kind]??'unknown'}));
 const roof:RoofInput={schemaVersion:1,quoteId:'intelligence-candidate',pageId:view.method==='image-scan'?'image-faces':'pdf-faces',areaScopeId:null,
  imageRevision:view.sourceHash,sceneWidth:(Math.max(...vertices.map(p=>p[0]))-minX)*1000,
  sceneHeight:(maxY-Math.min(...vertices.map(p=>p[1])))*1000,mmPerSceneUnit:1,calibrationConfirmed:true,
  outlines,edges,sourceRevision,draftingTolerance:'tight',classifiedReuseOnly:true};
 const faces=outlines.map(face=>{
  const direction=directions.get(face.id)!;
  return confirmReviewedFace(refreshFaceBoundary({...face,boundary:[],flow:flowFromAngle((360-direction.downhill)%360),pitchDeg:direction.pitch,
   lap:1,lapLocked:false,laneOffsetMm:0,confirmed:false,provenance:'derived',flowSource:'inferred'},roof));
 });
 const request:SolveRequest&{surface:number}={roof,faces,profile:settings.profile,settings:{...DEFAULT_SETTINGS,stockMode:settings.stockMode,
  straightRuns:{version:2,mode:settings.straightRuns?.version===2?settings.straightRuns.mode:'exact'},maxTrials:16,
  maxMilliseconds:1500,maxSheets:400,globalBankSearch:false,provisionalReuse:false},
  surface:available.reduce((sum,face)=>sum+face.gross!,0)};
 const uncertain=edges.filter(edge=>edge.kind==='unknown').map(edge=>({...edge,kind:'valley' as const}));
 const angleThreshold=Math.sin(1.5*Math.PI/180);
 const unclassifiedCuts=[...new Set(faces.flatMap(face=>boundaryForPolygon(face.polygon,uncertain,drawingToleranceMm(roof)+1e-5).filter(edge=>{
  const dx=edge.b.x-edge.a.x,dy=edge.b.y-edge.a.y;
  const alignment=Math.abs(dx*face.flow!.x+dy*face.flow!.y)/Math.hypot(dx,dy);
  return alignment>angleThreshold&&alignment<Math.cos(1.5*Math.PI/180);
 }).map(edge=>edge.id)))];
 return {request,unplannedFaces,unclassifiedCuts,pendingPitchFaces:available.filter(face=>face.pendingPitch).map(face=>face.label)};
}

function solveCoveredLayout(request:SolveRequest&{surface:number},preferLowerStock:boolean):{
 draft:Draft;ledger:ReturnType<typeof rootSheetLedger>;quantity:ReturnType<typeof quantitySummary>;simpler?:MaterialLayoutComparison;
}{
 function checked(input:SolveRequest, newStockOnly=false, bankVariant?:SearchHooks['bankVariant']){
  const solution=newStockOnly?optimiseLegacy(input,{}, {newStockOnly:true}):optimise(input,{trimUnconsumedStock:input.roof.classifiedReuseOnly,bankVariant});
  return checkLayout(input,solution,bankVariant?.receiverSourceFaceIds);
 }
 function checkLayout(input:SolveRequest,solution:NonNullable<Draft['solution']>,donorSequence?:Record<string,string[]>){
  const draft:Draft={schemaVersion:1,roof:input.roof,faces:input.faces,profile:input.profile,settings:input.settings,solution};
  const ledger=rootSheetLedger(solution),errors=validateDraft(draft).filter(issue=>issue.severity==='error');
  ensure(solution.status!=='invalid'&&!errors.length&&ledger.valid,errors[0]?.message??'Sheet coverage failed validation.');
  const quantity=quantitySummary(solution);
  ensure(agrees(quantity.netRoofAreaM2,request.surface)&&quantity.suppliedCoverAreaM2+1e-6>=request.surface,'Sheet coverage does not reconcile with the measured sloped area.');
  return {draft,ledger,quantity,donorSequence};
 }
 const lanes={...request,settings:{...request.settings,stockMode:'per-lane' as const}};
 type Checked=ReturnType<typeof checked>;
 const candidates:Checked[]=[];
 const track=(result:Checked)=>{candidates.push(result);return result;};
 const cheaper=(a:Checked,b?:Checked)=>!b||a.quantity.purchasedLinealM<b.quantity.purchasedLinealM-1e-7||
  (a.quantity.purchasedLinealM<=b.quantity.purchasedLinealM+1e-7&&a.quantity.newSheetCount<b.quantity.newSheetCount);
 let preferred:Checked|undefined;
 if(request.settings.stockMode==='bank-first'){
  try{preferred=track(checked(request));}catch{/* Exact-length stock remains available when a bank cannot be cut or validated. */}
  if(preferred&&!preferLowerStock)return preferred;
  if(request.roof.classifiedReuseOnly){
   const donors=new Set(request.faces.filter(face=>face.boundary.some(edge=>['hip','valley','broken_hip'].includes(edge.kind))).map(face=>face.id));
   const materialBanks=buildMaterialBanks(request);
   const banks=materialBanks.filter(bank=>bank.faceIds.some(id=>donors.has(id))).slice(0,4);
   for(const {input,variant} of ridgeDonorCandidates(request,materialBanks)){
    try{
     const candidate=track(checked(input,false,variant));
     if(cheaper(candidate,preferred))preferred=candidate;
    }catch{/* Keep a checked layout if this cutting sequence cannot be validated. */}
   }
   for(const bank of banks){
    try{
     const seedFaceId=bank.faceIds.find(id=>donors.has(id))!;
     // Start one additional native search at each evidenced donor bank. Rank
     // actual validated stock after trimming, rather than counting reused sheets.
     for(const registrationVariant of [0,1]){
      const candidate=track(checked(request,false,{id:'classified-donor:'+bank.id,primaryBankIds:[bank.id],
       seedFaceId,registrationVariant,memberAxisContinuation:false}));
      if(cheaper(candidate,preferred))preferred=candidate;
     }
    }catch{/* Another checked bank or individual sheet lengths remain available. */}
   }
   for(const {donorId,receiverId,offset} of eaveLaneCandidates(request)){
    const bank=materialBanks.find(b=>b.faceIds.includes(donorId));
    if(!bank)continue;
    try{
     const adjusted={...request,faces:request.faces.map(face=>face.id===receiverId?
      confirmReviewedFace({...face,laneOffsetMm:offset,laneOffsetLocked:true}):face)};
     const bankVariant={id:'eave-phase:'+receiverId+':'+offset,primaryBankIds:[bank.id],
      seedFaceId:donorId,preferredReceiverFaceId:receiverId,registrationVariant:0,memberAxisContinuation:true};
     const base=optimise(adjusted,{bankVariant,trimUnconsumedStock:false});
     const candidate=track(checkLayout(adjusted,refineUnconsumedStock(adjusted,base,validateSolution)));
     if(cheaper(candidate,preferred))preferred=candidate;
     for(const chain of eaveRecutChains(base,donorId,receiverId)){
      try{
       // The recut changed the inventory after the search. Its historical trace cannot guide stock trimming.
       const checkedChain=track(checkLayout(adjusted,chain));
       if(cheaper(checkedChain,preferred))preferred=checkedChain;
      }catch{/* Reject unverified coverage, order or inventory changes. */}
     }
    }catch{/* Keep existing checked candidates if a phase cannot be cut. */}
   }
  }
 }
 try{
  const result=track(checked(lanes));
  return compareLayouts(preferred&&cheaper(preferred,result)?preferred:result);
 }catch(error){
  if(preferred)return compareLayouts(preferred);
  try{return checked(lanes,true);}catch{throw error;}
 }
 function compareLayouts(selected:Checked){
  const summarize=({draft,quantity}:Checked):MaterialLayoutComparison=>{
   const counts=new Map<number,number>();
   for(const row of quantity.purchaseRows)counts.set(row.lengthM,(counts.get(row.lengthM)??0)+1);
   const solution=draft.solution!,demands=new Map(solution.demands.map(d=>[d.id,d.faceId]));
   const offcuts=new Map(solution.offcuts.map(d=>[d.id,d.sourceFaceId]));
   const names=new Map(draft.faces.map(f=>[f.id,f.name]));
   const routes=new Map<string,{from:string;to:string;count:number}>();
   for(const placement of solution.placements){
    if(placement.kind!=='reuse'||!placement.offcutId)continue;
    const from=offcuts.get(placement.offcutId),to=demands.get(placement.demandId);
    if(!from||!to)continue;
    const key=from+':'+to,value=routes.get(key)??{from:names.get(from)??from,to:names.get(to)??to,count:0};
    value.count++;routes.set(key,value);
   }
   return {purchasedLinealM:quantity.purchasedLinealM,newSheets:quantity.newSheetCount,reused:quantity.reusedPositions,
    distinctLengths:counts.size,oneOffLengths:[...counts.values()].filter(n=>n===1).length,routes:[...routes.values()]};
  };
  const picked=summarize(selected);
  const compatible=selected.donorSequence?candidates.filter(candidate=>candidate.donorSequence&&
   JSON.stringify(candidate.donorSequence)===JSON.stringify(selected.donorSequence)):candidates;
  const simpler=compatible.map(summarize).filter(p=>p.oneOffLengths<picked.oneOffLengths&&p.purchasedLinealM<=picked.purchasedLinealM*1.1)
    .sort((a,b)=>a.oneOffLengths-b.oneOffLengths||a.newSheets-b.newSheets||a.purchasedLinealM-b.purchasedLinealM)[0];
  return {...selected,simpler};
 }
}

export function prepareAgentMaterialPlan(s:State,raw:AgentMaterialSettings,now:()=>number=Date.now,onDraft?:(id:string,draft:Draft)=>void):AgentMaterialPlan{
 const started=now(),settings=parseAgentMaterialSettings(raw),snapshot=materialInputSnapshot(s,settings),inputFingerprint=snapshot.inputFingerprint,base:Omit<AgentMaterialPlan,'status'|'durationMs'|'groups'>={version:1 as const,adapterVersion:MATERIAL_ADAPTER_VERSION as typeof MATERIAL_ADAPTER_VERSION,sourceHash:settings.sourceHash,inputFingerprint,componentId:settings.componentId,componentRevision:settings.componentRevision,settingsFingerprint:digest(settings),provisional:false,commercialAuthorized:false,orderReady:false};
 if(snapshot.reason!==undefined)return {...base,status:'held',reason:snapshot.reason,durationMs:Math.max(0,now()-started),groups:[]};
 const current=s.agentMaterialPlan;
 if(current?.inputFingerprint===inputFingerprint&&current.settingsFingerprint===base.settingsFingerprint&&current.adapterVersion===MATERIAL_ADAPTER_VERSION&&current.status==='prepared'&&materialReceiptValid(current))return current;
 try{
  const roof=agentCandidateRoof(s),view=buildRoofReview(s);
  ensure(roof&&view&&view.sourceHash===settings.sourceHash&&roof.sourceHash===settings.sourceHash,'Current native roof required for sheet planning.');
  base.provisional=view.provisional;
  const useFaceShapes=view.method==='image-scan'||!!view.sheetFaces&&view.edges.some(edge=>edge.physical===null);
  if(useFaceShapes){
   base.geometryBasis=view.method==='image-scan'?'measured-image-faces':'measured-pdf-faces';
   base.faceShapeVersion=hasCurrentImageSplit(s)?SPLIT_FACE_SHAPE_VERSION:2;
   const heldFaces=new Set(view.junctions?.filter(j=>j.holdReuse).map(j=>j.faceId));
   const allowances=view.faces.filter(face=>!face.excluded&&(heldFaces.has(face.id)||face.pendingPitch));
   if(allowances.length)base.newStockAllowances=allowances.map(face=>({faceId:face.id,label:face.label,areaM2:face.gross}));
  }
  const shaped=useFaceShapes?faceShapeRequest(view,settings,inputFingerprint):null;
  const groups=shaped?[{id:shaped.request.roof.pageId,label:'Measured roof faces',faceIds:shaped.request.faces.map(face=>face.id),document:null}]:materialRoofGroups(view);
  if(!shaped)ensure(view.faces.length>0&&view.faces.every(f=>f.gross!==null&&f.pitch!==null)&&view.edges.every(e=>e.physical!==null),'Some faces or physical roof edges still need geometry evidence. Existing measurements remain available.');
  const resultGroups:MaterialGroup[]=[],rows:MaterialPurchase['purchaseRows']=[],warnings:string[]=view.boundaryProvenance?[view.boundaryProvenance.description]:[];
  if(shaped)warnings.push('Sheet lengths use individual traced shapes and inferred fall directions. Check directions and dimensions against the drawing before ordering.');
  let netRoofAreaM2=0,purchasedLinealM=0,suppliedCoverAreaM2=0,suppliedProfileAreaM2=0,newSheets=0;
  for(const group of groups){
   ensure(now()-started<18000,'The bounded sheet search reached its time limit. Retained geometry can be reviewed or planned in smaller roof groups.');
   const request=shaped?.request??nativeRequest(group.document!,group.id,settings,inputFingerprint);
   const layout=solveCoveredLayout(request,Boolean(shaped)),{draft,ledger,quantity}=layout;
   if(shaped&&layout.simpler)base.simplerLayout=layout.simpler;
   const proposal=quoteQuantityProposal(draft,'lineal-metres');
   netRoofAreaM2+=quantity.netRoofAreaM2;purchasedLinealM+=quantity.purchasedLinealM;suppliedCoverAreaM2+=quantity.suppliedCoverAreaM2;suppliedProfileAreaM2+=quantity.suppliedProfileAreaM2;newSheets+=quantity.newSheetCount;
   rows.push(...quantity.purchaseRows.map(row=>({...row,groupId:group.id})));warnings.push(...proposal.warnings);
   // Keep one exact view instead of a full native draft plus a redundant SVG.
   // Legacy receipts still render their native SVG in the client. A bounded
   // preview failure must not discard the reconciled purchase or roof evidence.
   let review:MaterialReview|undefined,reviewUnavailable:string|undefined;
   try{review=buildMaterialReview(draft,quantity,ledger);if(JSON.stringify(review).length>850000){review=undefined;reviewUnavailable='This detailed layout exceeds the retained interactive preview limit. The reconciled purchase schedule remains available; use the native offcut workspace for this larger layout.';}}
   catch(error){reviewUnavailable=error instanceof Error?error.message:'The interactive sheet review needs to be regenerated.';}
   onDraft?.(group.id,draft);
   resultGroups.push({id:group.id,label:group.label,faceIds:group.faceIds,...(review?{review}:{}),...(reviewUnavailable?{reviewUnavailable}:{}),newSheets:quantity.newSheetCount,reusedPositions:quantity.reusedPositions,nativeQuantityFingerprint:proposal.quantityFingerprint,nativeEngineVersion:proposal.engineVersion});
  }
  const expected=roof.quantities.find(q=>q.basis==='modelled-net-surface'&&q.value!==null)??roof.quantities.find(q=>q.basis==='gross-surface'&&q.value!==null);
  if(!shaped?.unplannedFaces.length)ensure(expected?.value!==null&&expected?.value!==undefined&&agrees(netRoofAreaM2,expected.value),'The sheet plan covers a different measured roof scope. Review the source selection.');
  const plannedFaceIds=new Set(resultGroups.flatMap(group=>group.faceIds));
  const remainingAllowances=base.newStockAllowances?.filter(face=>!plannedFaceIds.has(face.faceId));
  if(remainingAllowances?.length)base.newStockAllowances=remainingAllowances;
  else delete base.newStockAllowances;
  const purchase:MaterialPurchase={receiptFingerprint:'',sourceHash:settings.sourceHash,purchasedLinealM,suppliedCoverAreaM2,suppliedProfileAreaM2,netRoofAreaM2,newSheets,effectiveCoverMm:settings.profile.coverMm,purchaseRows:rows,warnings:[...new Set(warnings)]};
  const plan:AgentMaterialPlan={...base,status:'prepared',durationMs:Math.max(0,now()-started),purchase,groups:resultGroups,
   ...(shaped?.unplannedFaces.length?{unplannedFaces:shaped.unplannedFaces}:{}),
   ...(shaped?.pendingPitchFaces.length?{pendingPitchFaces:shaped.pendingPitchFaces}:{}),
   ...(shaped?.unclassifiedCuts.length?{unclassifiedCuts:shaped.unclassifiedCuts}:{})};
  // Multiple independent roof groups share one storage budget. Retain complete
  // purchase authority and an explicit per-group preview notice when necessary.
  for(const group of [...plan.groups].sort((a,b)=>JSON.stringify(b.review??{}).length-JSON.stringify(a.review??{}).length)){
   if(JSON.stringify(plan).length<=1150000)break;
   if(group.review){delete group.review;group.reviewUnavailable='The complete interactive layout exceeds this job’s preview storage budget. Its reconciled purchase schedule is retained; review this group in the native offcut workspace.';}
  }
  purchase.receiptFingerprint=receiptFingerprint(plan);
  ensure(JSON.stringify(plan).length<=1200000,'The native purchase receipt exceeds this job’s retained-plan limit. Use the existing offcut workspace for this larger roof.');
  return plan;
 }catch(error){return {...base,status:'held',reason:error instanceof Error?error.message:'Native sheet planning needs review.',durationMs:Math.max(0,now()-started),groups:[]};}
}

/** Render the very same validated draft that supplied each purchase row.
 * Cached receipts use their retained interactive projection. A view switch
 * must never solve again just to draw a different layout. */
export function prepareAgentMaterialPreviewWithSvgs(s:State,raw:AgentMaterialSettings,now:()=>number=Date.now):{plan:AgentMaterialPlan;nativeSvgs:Record<string,string>}{
 const nativeSvgs:Record<string,string>={};
 const plan=prepareAgentMaterialPlan(s,raw,now,(id,draft)=>{
  try{
   const px=Math.max(draft.roof.sceneWidth,draft.roof.sceneHeight,1)/960;
   nativeSvgs[id]=renderSvg(draft,{phase:'solution',installedOnly:true,sceneUnitsPerPixel:px});
  }catch{/* Keep the reconciled receipt and its interactive inspector. */}
 });
 return {plan,nativeSvgs:plan.status==='prepared'?nativeSvgs:{}};
}

function receiptFingerprint(plan:AgentMaterialPlan){return digest(clean({adapter:plan.adapterVersion,sourceHash:plan.sourceHash,inputFingerprint:plan.inputFingerprint,componentId:plan.componentId,componentRevision:plan.componentRevision,settingsFingerprint:plan.settingsFingerprint,provisional:plan.provisional,geometryBasis:plan.geometryBasis,unplannedFaces:plan.unplannedFaces,pendingPitchFaces:plan.pendingPitchFaces,newStockAllowances:plan.newStockAllowances,simplerLayout:plan.simplerLayout,faceShapeVersion:plan.faceShapeVersion,unclassifiedCuts:plan.unclassifiedCuts,groups:plan.groups,purchase:plan.purchase?{...plan.purchase,receiptFingerprint:undefined}:null}));}
function materialReceiptValid(plan:AgentMaterialPlan){
 try{
  const p=plan.purchase;if(plan.version!==1||plan.status!=='prepared'||plan.commercialAuthorized!==false||plan.orderReady!==false||!p||p.receiptFingerprint!==receiptFingerprint(plan)||p.sourceHash!==plan.sourceHash||!p.purchaseRows.length||p.newSheets!==p.purchaseRows.length||!Number.isSafeInteger(p.newSheets))return false;
  const keys=p.purchaseRows.map(row=>row.groupId+':'+row.rootDemandId);if(new Set(keys).size!==keys.length||p.purchaseRows.some(row=>!Number.isFinite(row.lengthM)||row.lengthM<=0||!Number.isFinite(row.effectiveCoverM)||row.effectiveCoverM<=0||!Number.isFinite(row.profileWidthM)||row.profileWidthM<row.effectiveCoverM))return false;
  return agrees(p.purchasedLinealM,p.purchaseRows.reduce((n,row)=>n+row.lengthM,0))&&agrees(p.suppliedCoverAreaM2,p.purchaseRows.reduce((n,row)=>n+row.lengthM*row.effectiveCoverM,0))&&agrees(p.suppliedProfileAreaM2,p.purchaseRows.reduce((n,row)=>n+row.lengthM*row.profileWidthM,0))&&p.netRoofAreaM2>0&&p.suppliedCoverAreaM2+1e-6>=p.netRoofAreaM2;
 }catch{return false;}
}

/** Read only server-produced, current, reconciled receipts. No client-supplied
 * quantity, SVG, model output or purchase row is accepted as pricing input. */
export function currentMaterialPurchase(s:State,componentId:string,componentRevision:string):MaterialPurchase|null{
 try{
  const plan=s.agentMaterialPlan,settings=s.agentMaterialSettings&&parseAgentMaterialSettings(s.agentMaterialSettings);
  // A provisional layout remains available for review, but cannot set purchase quantities.
  if(!plan||plan.provisional!==false||!settings||plan.unplannedFaces?.length||plan.pendingPitchFaces?.length||plan.adapterVersion!==MATERIAL_ADAPTER_VERSION||settings.componentId!==componentId||settings.componentRevision!==componentRevision||plan.componentId!==componentId||plan.componentRevision!==componentRevision||plan.settingsFingerprint!==digest(settings)||plan.inputFingerprint!==materialInputFingerprint(s,settings)||!materialReceiptValid(plan))return null;
  return plan.purchase!;
 }catch{return null;}
}
