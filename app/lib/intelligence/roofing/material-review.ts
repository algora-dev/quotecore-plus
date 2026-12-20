/** Projection only: the native solver, supply sections and physical root ledger
 * decide every placement, purchase, filler and cut relationship. */
import type {Draft,Point,Region} from '../../takeoff/offcuts/core/types';
import {materialAtDestination} from '../../takeoff/offcuts/core/inventory';
import {FULL_WIDTH_STOCK_MODEL} from '../../takeoff/offcuts/core/fullWidthStock';
import {area,bandRing,bounds} from '../../takeoff/offcuts/core/regions';
import {demandPointToScene,isStraightFiller} from '../../takeoff/offcuts/core/material';
import {fingerprint} from '../../takeoff/offcuts/core/math';
import {rootSheetLedger,type PurchaseLedger} from '../../takeoff/offcuts/core/purchaseLedger';
import {quantitySummary,type QuantitySummary} from '../../takeoff/offcuts/core/quantities';
import type {MaterialReview,MaterialReviewPosition,MaterialReviewRoot,MaterialStraightRun,MaterialPoint,MaterialBand} from './material-review-types';
import {materialReviewSelection} from './material-review-types';

const same=(a:number,b:number)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=Math.max(1e-6,Math.max(Math.abs(a),Math.abs(b))*1e-9);
const check=(yes:unknown,message:string):void=>{if(!yes)throw new Error(message);};
const xy=(p:Point):MaterialPoint=>[p.x,p.y];
const bands=(r:Region):MaterialBand[]=>r.map(b=>[b.x0,b.x1,b.top0,b.top1,b.bottom0,b.bottom1]);
const length=(r:Region)=>{const b=bounds(r);return b.maxY-b.minY;};

export function buildMaterialReview(draft:Draft,quantity?:QuantitySummary,ledger?:PurchaseLedger):MaterialReview{
 const solution=draft.solution;check(solution&&solution.status!=='invalid','A native sheet solution is required for review.');
 const s=solution!,q=quantity??quantitySummary(s),l=ledger??rootSheetLedger(s);
 check(s.sourceRevision===draft.roof.sourceRevision&&fingerprint(s.profile)===fingerprint(draft.profile)&&fingerprint(s.settings)===fingerprint(draft.settings),'The native material source or stock settings are stale.');
 check(l.valid,'The physical sheet receipt must reconcile before it can be displayed.');
 check(q.newSheetCount===l.totals.newSheets&&same(q.purchasedLinealM,l.totals.purchasedLinealM)&&same(q.suppliedCoverAreaM2,l.totals.suppliedCoverAreaM2)&&same(q.suppliedProfileAreaM2,l.totals.suppliedPhysicalAreaM2),'The material review disagrees with the native purchase receipt.');
 const demands=new Map(s.demands.map(d=>[d.id,d])),offcuts=new Map(s.offcuts.map(o=>[o.id,o]));
 const pieces=new Map(l.roots.flatMap(root=>root.pieces.map(piece=>[piece.demandId,{root,piece}] as const)));
 check(pieces.size===s.demands.length&&s.placements.length===s.demands.length&&new Set(s.placements.map(p=>p.demandId)).size===s.demands.length,'Every native sheet position must appear once in review.');
 const sections=q.sections.map((section,i)=>({id:section.id,label:`S${i+1}`,faceId:section.faceId,role:section.role,positionIds:[...section.demandIds],purchasedRootIds:[...section.purchasedDemandIds],sharedPurchasedRootIds:[...section.sharedPurchasedDemandIds]}));
 const positions:MaterialReviewPosition[]=s.placements.map((placement,i)=>{
  const d=demands.get(placement.demandId),location=pieces.get(placement.demandId);check(d&&location,'A native sheet position lost its source or physical parent.');
  const ownSections=sections.filter(section=>section.positionIds.includes(d!.id));check(ownSections.length,'Every sheet position requires a native material section.');
  check(ownSections.every(section=>section.role===ownSections[0].role),'A physical sheet has conflicting supply roles.');
  const offcut=placement.kind==='reuse'?offcuts.get(placement.offcutId??''):undefined;
  check(placement.kind==='new'||offcut&&demands.has(offcut.sourceDemandId),'The source of a reused sheet is missing.');
  const proof=d!.straightRunProof;
  const supplied=offcut?materialAtDestination(offcut,placement):d!.blank;
  const trimRequired=!!offcut&&area(supplied)-area(d!.required)>1;
  return {id:d!.id,label:`P${i+1}`,faceId:d!.faceId,laneIndex:d!.laneIndex,polygons:d!.cover.map(b=>bandRing(b).map(p=>xy(demandPointToScene(p,d!)))),requiredBands:bands(d!.required),suppliedBands:bands(supplied),...(trimRequired?{trimRequired}:{}),installedWidthMm:bounds(d!.required).maxX-bounds(d!.required).minX,suppliedWidthMm:d!.widthMm,requiredLengthMm:length(d!.required),coverLengthMm:length(d!.cover),originalBlankLengthMm:proof?.originalLengthMm??length(d!.stockEndProof?.originalBlank??d!.blank),rootId:location!.root.rootDemandId,kind:placement.kind,role:ownSections[0].role,sectionIds:ownSections.map(section=>section.id),
   ...(offcut?{donorId:offcut.sourceDemandId,sourceOffcutId:offcut.id,...(offcut.cutKind?{cutKind:offcut.cutKind}:{})}:{}),rotation:placement.rotation,translateY:placement.translateY,generation:location!.piece.generation,toRoot:{...location!.piece.toRoot},originalLeftEdgeAt:location!.piece.originalLeftEdgeAt,...(proof?{straightRunId:proof.groupId}:{})};
 });
 const roots:MaterialReviewRoot[]=q.purchaseRows.map(row=>{
  const root=l.roots.find(r=>r.rootDemandId===row.rootDemandId),d=demands.get(row.rootDemandId);check(root&&d&&row.faceId===root.faceId&&same(row.lengthM,root.lengthM)&&same(row.effectiveCoverM,root.coverM)&&same(row.profileWidthM,root.widthM),'A purchased root differs from the native stock ledger.');
  const b=bounds(d!.blank),proof=d!.straightRunProof;
  // Filler is the native planning role; straight/cut is the native physical
  // rectangle predicate. A straight-looking ridge filler stays a filler.
  return {id:row.rootDemandId,faceId:row.faceId,sectionId:row.sectionId,kind:row.role==='filler'?'filler':proof||isStraightFiller(d!.required)?'straight':'cut',lengthMm:row.lengthM*1000,coverMm:row.effectiveCoverM*1000,widthMm:row.profileWidthM*1000,stock:[b.minX,b.minY,b.maxX,b.maxY],installedPhysicalAreaM2:root!.installedPhysicalAreaM2,terminalReusableAreaM2:root!.terminalReusableAreaM2,otherRemainderAreaM2:root!.otherRemainderAreaM2,originalLengthMm:proof?.originalLengthMm??(root!.originalLengthM??row.lengthM)*1000,addedLengthMm:proof?.addedLengthMm??0,lengthBasis:root!.lengthBasis??'unchanged-bank-stock',...(root!.removedEnd?{removedEnd:root!.removedEnd,preservedCutCount:root!.preservedCutCount}:{})};
 });
 check(new Set(roots.map(r=>r.id)).size===l.roots.length&&roots.length===l.roots.length,'Every purchased physical root must appear exactly once.');
 const runMap=new Map<string,MaterialStraightRun>();
 for(const d of s.demands){const proof=d.straightRunProof;if(!proof)continue;
  let run=runMap.get(proof.groupId);
  if(!run){run={id:proof.groupId,faceId:d.faceId,positionIds:[],minRequiredLengthMm:proof.minRequiredLengthMm,maxRequiredLengthMm:proof.maxRequiredLengthMm,minOriginalLengthMm:proof.originalLengthMm,maxOriginalLengthMm:proof.originalLengthMm,orderLengthMm:proof.orderLengthMm,addedPurchasedLengthMm:0,purchasedSheets:0,ridgeEdgeId:proof.ridgeEdgeId,eaveEdgeId:proof.eaveEdgeId};runMap.set(run.id,run);}
  check(run.faceId===d.faceId&&same(run.orderLengthMm,proof.orderLengthMm),'A standardized run has inconsistent native order lengths.');
  run.positionIds.push(d.id);run.minOriginalLengthMm=Math.min(run.minOriginalLengthMm,proof.originalLengthMm);run.maxOriginalLengthMm=Math.max(run.maxOriginalLengthMm,proof.originalLengthMm);
  const root=roots.find(r=>r.id===d.id);if(root){run.purchasedSheets++;run.addedPurchasedLengthMm+=root.addedLengthMm;}
 }
 const points=draft.faces.flatMap(f=>f.polygon),minX=Math.min(...points.map(p=>p.x)),minY=Math.min(...points.map(p=>p.y)),maxX=Math.max(...points.map(p=>p.x)),maxY=Math.max(...points.map(p=>p.y));
 const policy=s.settings.straightRuns;
 const review:MaterialReview={version:1,sourceRevision:s.sourceRevision,profileId:s.profile.id,stockIncrementMm:s.profile.lengthIncrementMm,bounds:[minX,minY,maxX-minX,maxY-minY],faces:draft.faces.map(f=>({id:f.id,name:f.name,polygon:f.polygon.map(xy),pitchDeg:f.pitchDeg})),positions,roots,sections,straightRuns:[...runMap.values()],stockPolicy:FULL_WIDTH_STOCK_MODEL,lengthPolicy:policy?.version===1?{version:1,mode:'straight-run-longest',maxSpreadMm:policy.maxSpreadMm,maxAngleDeg:.5,maxRelativeSpread:.01}:policy?.version===2&&policy.mode==='longest'?{version:2,mode:'straight-run-longest'}:{version:2,mode:'exact'},totals:{positions:positions.length,newSheets:roots.length,reusedPositions:positions.filter(p=>p.kind==='reuse').length,straightRoots:roots.filter(r=>r.kind==='straight').length,cutRoots:roots.filter(r=>r.kind==='cut').length,fillerRoots:roots.filter(r=>r.kind==='filler').length,purchasedLinealM:q.purchasedLinealM,suppliedCoverAreaM2:q.suppliedCoverAreaM2,suppliedProfileAreaM2:q.suppliedProfileAreaM2,netRoofAreaM2:q.netRoofAreaM2,addedPurchasedLengthMm:roots.reduce((n,r)=>n+r.addedLengthMm,0),balanceErrorM2:l.totals.balanceErrorM2}};
 for(const position of positions)check(materialReviewSelection(review,position.id),'A reused sheet chain lost its immediate donor or purchased root.');
 check(review.totals.newSheets===q.newSheetCount&&review.totals.reusedPositions===q.reusedPositions,'The sheet positions and purchased root counts do not reconcile.');
 // Match persisted JSON semantics (notably -0 -> 0), so reopening a receipt
 // reproduces the exact same view without an unnecessary solve.
 return JSON.parse(JSON.stringify(review)) as MaterialReview;
}
