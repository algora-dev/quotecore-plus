/** Compact, read-only views of the native sheet receipt. These types contain no
 * solver or pricing authority. Coordinates retain the native engine's precision. */
export type MaterialPoint = [number, number];
export type MaterialBand = [number, number, number, number, number, number];
export type MaterialRole = 'new-bank'|'new-filler'|'offcut'|'self-fill'|'bank-continuation';
export type MaterialRootKind = 'straight'|'cut'|'filler';
export type MaterialReviewPosition = {
 id:string; label:string; faceId:string; laneIndex:number;
 polygons:MaterialPoint[][]; requiredBands:MaterialBand[];
 /** Actual intact stock supplied at this position, before site trimming. */
 suppliedBands?:MaterialBand[]; trimRequired?:boolean; installedWidthMm?:number; suppliedWidthMm?:number;
 requiredLengthMm:number; coverLengthMm:number; originalBlankLengthMm:number;
 rootId:string; kind:'new'|'reuse'; role:MaterialRole; sectionIds:string[];
 donorId?:string; sourceOffcutId?:string; cutKind?:string;
 rotation:0|180; translateY:number; generation:number;
 toRoot:{sign:1|-1;x:number;y:number}; originalLeftEdgeAt:'left'|'right';
 straightRunId?:string;
};
export type MaterialReviewRoot = {
 id:string; faceId:string; sectionId:string|null; kind:MaterialRootKind;
 lengthMm:number; coverMm:number; widthMm:number;
 stock:[number,number,number,number];
 installedPhysicalAreaM2:number; terminalReusableAreaM2:number; otherRemainderAreaM2:number;
 originalLengthMm:number; addedLengthMm:number;
 lengthBasis:'unchanged-bank-stock'|'square-end-refined'|'unconsumed-stock-refined'|'straight-run-longest';
 removedEnd?:'upstream'|'downstream'|'both';preservedCutCount?:number;
};
export type MaterialReviewSection = {
 id:string; label:string; faceId:string; role:MaterialRole;
 positionIds:string[]; purchasedRootIds:string[]; sharedPurchasedRootIds:string[];
};
export type MaterialStraightRun = {
 id:string; faceId:string; positionIds:string[]; minRequiredLengthMm:number; maxRequiredLengthMm:number;
 minOriginalLengthMm:number; maxOriginalLengthMm:number; orderLengthMm:number;
 addedPurchasedLengthMm:number; purchasedSheets:number; ridgeEdgeId:string; eaveEdgeId:string;
};
export type MaterialReview = {
 version:1; sourceRevision:string; profileId:string; stockIncrementMm:number;
 bounds:[number,number,number,number];
 faces:{id:string;name:string;polygon:MaterialPoint[];pitchDeg:number|null}[];
 positions:MaterialReviewPosition[]; roots:MaterialReviewRoot[]; sections:MaterialReviewSection[];
 straightRuns:MaterialStraightRun[];
 stockPolicy?:'full-width-profile-no-strips-v1'|'full-width-end-cuts-no-returns-v2';
 lengthPolicy:{version?:1|2;mode:'exact'|'straight-run-longest';maxSpreadMm?:number;maxAngleDeg?:number;maxRelativeSpread?:number};
 totals:{positions:number;newSheets:number;reusedPositions:number;straightRoots:number;cutRoots:number;fillerRoots:number;
  purchasedLinealM:number;suppliedCoverAreaM2:number;suppliedProfileAreaM2:number;netRoofAreaM2:number;
  addedPurchasedLengthMm:number;balanceErrorM2:number};
};
export type MaterialReviewGroup = {id:string;label:string;review:MaterialReview};
export type MaterialScheduleRow = {
 key:string;profileId:string;lengthMm:number;coverMm:number;widthMm:number;count:number;linealM:number;
 roots:{groupId:string;rootId:string}[]; straight:number;cut:number;filler:number;
 sections:{groupId:string;groupLabel:string;sectionId:string|null;sectionLabel:string;faceId:string;count:number}[];
};
// Match purchaseLedger.stockSchedule's 1e-9 m numerical key. This suppresses
// floating subtraction noise only (one millionth of a millimetre), never a
// supplier increment. Exact source lengths and their sum remain on the roots.
const nativeStockLengthKey=(lengthMm:number)=>(lengthMm/1000).toFixed(9);
const nativeStockLengthMm=(key:string)=>Number((Number(key)*1000).toFixed(6));

/** Group exact *purchased* lengths, never visual rounding or installed pieces.
 * One component/revision is supplied by the enclosing receipt. Each physical
 * root appears once even when it supplies many sections or later offcuts. */
export function materialPurchaseSchedule(groups:MaterialReviewGroup[],componentId:string,componentRevision:string):MaterialScheduleRow[]{
 const rows=new Map<string,MaterialScheduleRow>(),seen=new Set<string>();
 for(const group of groups)for(const root of group.review.roots){
  const identity=JSON.stringify([group.id,root.id]);
  if(seen.has(identity))throw new Error('A purchased sheet is duplicated in the material review.');seen.add(identity);
  const lengthKey=nativeStockLengthKey(root.lengthMm),key=JSON.stringify([componentId,componentRevision,group.review.profileId,lengthKey,root.coverMm,root.widthMm]);
  let row=rows.get(key);
  if(!row){row={key,profileId:group.review.profileId,lengthMm:nativeStockLengthMm(lengthKey),coverMm:root.coverMm,widthMm:root.widthMm,count:0,linealM:0,roots:[],straight:0,cut:0,filler:0,sections:[]};rows.set(key,row);}
  row.count++;row.linealM+=root.lengthMm/1000;row[root.kind]++;row.roots.push({groupId:group.id,rootId:root.id});
  const nativeSection=group.review.sections.find(s=>s.id===root.sectionId);
  let section=row.sections.find(s=>s.groupId===group.id&&s.sectionId===root.sectionId&&s.faceId===root.faceId);
  if(!section){section={groupId:group.id,groupLabel:group.label,sectionId:root.sectionId,sectionLabel:nativeSection?.label??'Unsectioned stock',faceId:root.faceId,count:0};row.sections.push(section);}
  section.count++;
 }
 return [...rows.values()].sort((a,b)=>b.lengthMm-a.lengthMm||a.coverMm-b.coverMm||a.widthMm-b.widthMm||a.key.localeCompare(b.key));
}

/** A receiver's immediate donor can itself be reused material. Keep that donor
 * separate from the original purchased root, including intermediate cuts. */
export function materialReviewSelection(review:MaterialReview,selectedId:string){
 const positions=new Map(review.positions.map(p=>[p.id,p])),receiver=positions.get(selectedId);
 if(!receiver)return null;
 const chain:MaterialReviewPosition[]=[],seen=new Set<string>();let next:MaterialReviewPosition|undefined=receiver;
 while(next){
  if(seen.has(next.id))return null;seen.add(next.id);chain.unshift(next);
  if(next.kind==='new')break;next=positions.get(next.donorId??'');
 }
 const root=review.roots.find(r=>r.id===receiver.rootId);
 if(!root||chain[0]?.id!==root.id||chain.some(p=>p.rootId!==root.id))return null;
 return {receiver,donor:receiver.donorId?positions.get(receiver.donorId)??null:null,root,chain};
}

export function materialBandPoints(b:MaterialBand):MaterialPoint[]{return [[b[0],b[2]],[b[1],b[3]],[b[1],b[5]],[b[0],b[4]]];}

/** Label repeated purchases once per native section and exact stock length.
 * Positions remain individually selectable, and reused pieces keep their own
 * installed length. This view grouping never changes physical allocation. */
export function materialLayoutLabels(review:MaterialReview,individualReuse=false){
 const groups=new Map<string,{positionIds:string[];polygons:MaterialPoint[][];kind:'new'|'reuse';lengthMm:number;sectionId:string}>();
 for(const position of review.positions){
  const root=review.roots.find(r=>r.id===position.rootId);if(!root)continue;
  const sectionId=position.sectionIds[0]??'',lengthMm=position.kind==='new'?nativeStockLengthMm(nativeStockLengthKey(root.lengthMm)):position.coverLengthMm;
  const key=position.kind==='reuse'||individualReuse?position.id:JSON.stringify([position.faceId,sectionId,lengthMm]);
  let group=groups.get(key);if(!group){group={positionIds:[],polygons:[],kind:position.kind,lengthMm,sectionId};groups.set(key,group);}
  group.positionIds.push(position.id);group.polygons.push(...position.polygons);
 }
 return [...groups.values()].map(group=>{
  const vertices=group.polygons.flat(),centre:MaterialPoint=[vertices.reduce((n,p)=>n+p[0],0)/Math.max(1,vertices.length),vertices.reduce((n,p)=>n+p[1],0)/Math.max(1,vertices.length)];
  const {polygons:_,...label}=group;return {...label,centre};
 });
}
