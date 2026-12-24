import type {BankSearchVariant} from './banks';
import {confirmReviewedFace} from './directions';
import {dot, signedArea} from './math';
import {frameFor, sceneToSurface} from './material';
import {bankOffsets} from './materialBanks';
import type {MaterialBank, RoofEdge, RoofFace, SolveRequest} from './types';

const isAngledCut=(edge:RoofEdge)=>edge.kind==='valley'||edge.kind==='hip'||edge.kind==='broken_hip';
const hasEave=(face:RoofFace)=>face.boundary.some(edge=>edge.kind==='spouting');
const area=(face:RoofFace)=>Math.abs(signedArea(face.polygon));
const shorter=(donor:RoofFace,receiver:RoofFace)=>area(donor)>area(receiver);
const opposite=(a:RoofFace,b:RoofFace)=>!!(a.flow&&b.flow&&dot(a.flow,b.flow)<-.8);

/** The valley meeting itself is a useful cover-grid station on a wide donor. */
function valleyPhase(face:RoofFace,bank:MaterialBank,request:SolveRequest){
 const offsets=bankOffsets(face,bank,request);
 const frame=frameFor(face,request.roof);
 const min=Math.min(...face.polygon.map(point=>sceneToSurface(point,frame).x));
 const valleys=face.boundary.filter(edge=>edge.kind==='valley');
 const junction=face.polygon.find(point=>valleys.filter(edge=>[edge.a,edge.b]
  .some(end=>Math.hypot(end.x-point.x,end.y-point.y)<1e-5)).length>=2);
 if(!junction)return offsets[0];
 const width=request.profile.coverMm;
 const cross=sceneToSurface(junction,frame).x;
 const phase=((min-cross)%width+width)%width;
 return offsets.find(value=>Math.abs(value-phase)<1e-5)??offsets[0];
}

/** Propose installation orders from a roof's classified ridges, falls and eaves.
 * A candidate only reserves donor banks. The optimiser still decides which
 * full-width pieces physically fit and fills every remaining position with stock. */
export function ridgeDonorCandidates<T extends SolveRequest>(request:T,banks:MaterialBank[]){
 const faces=request.faces.filter(face=>face.flow&&face.boundary.some(isAngledCut));
 const bankByFace=new Map(banks.flatMap(bank=>bank.faceIds.map(id=>[id,bank] as const)));
 const ridgeNeighbors=new Map(faces.map(face=>[face.id,faces.filter(other=>opposite(face,other)&&face.boundary.some(edge=>
  edge.kind==='ridge'&&other.boundary.some(candidate=>candidate.kind==='ridge'&&candidate.id===edge.id)))]));
 const fans=faces.filter(hasEave).flatMap(donor=>{
  const receivers=(ridgeNeighbors.get(donor.id)??[]).filter(receiver=>!hasEave(receiver)&&shorter(donor,receiver));
  return receivers.length>=2?[{donor,receivers}]:[];
 }).sort((a,b)=>b.receivers.length-a.receivers.length||area(b.donor)-area(a.donor));
 const candidates:{input:T;variant:BankSearchVariant}[]=[];
 for(const {donor,receivers} of fans.slice(0,2)){
  const fanIds=new Set([donor.id,...receivers.map(face=>face.id)]);
  const remaining=faces.filter(face=>!fanIds.has(face.id));
  const pairs=remaining.flatMap((a,i)=>remaining.slice(i+1).filter(b=>ridgeNeighbors.get(a.id)?.includes(b)).map(b=>[a,b] as const));
  const donorPairs=pairs.filter(pair=>pair.every(hasEave)).sort((a,b)=>area(b[0])+area(b[1])-area(a[0])-area(a[1]));
  const receiverPairs=pairs.filter(pair=>pair.every(face=>!hasEave(face)));
  for(const sources of donorPairs)for(const targets of receiverPairs){
   const chosen=targets.map(target=>sources.find(source=>opposite(source,target)&&shorter(source,target)));
   if(!chosen[0]||!chosen[1]||chosen[0]===chosen[1])continue;
   const roots=[donor,...sources],rootBanks=roots.map(face=>bankByFace.get(face.id));
   const targetBanks=targets.map(face=>bankByFace.get(face.id));
   if(!rootBanks.every(bank=>bank?.faceIds.length===1)||!targetBanks.every(Boolean))continue;
   if(receivers.some(face=>rootBanks.some(bank=>bank!.faceIds.includes(face.id))))continue;
   const receiverSourceFaceIds=Object.fromEntries([
    ...receivers.map<[string,string[]]>(face=>[face.id,[donor.id]]),
    ...targets.map<[string,string[]]>((face,index)=>[face.id,[chosen[index]!.id]]),
   ]);
   const apex=valleyPhase(donor,rootBanks[0]!,request);
   for(const source of sources)for(const target of targets){
    const sourceOffsets=bankOffsets(source,bankByFace.get(source.id)!,request);
    const targetOffsets=bankOffsets(target,bankByFace.get(target.id)!,request);
    const locks=new Map([[donor.id,apex],[source.id,sourceOffsets[1]??sourceOffsets[0]],[target.id,targetOffsets[1]??targetOffsets[0]]]);
    const adjusted=request.faces.map(face=>{
     const phase=locks.get(face.id);
     return phase===undefined||face.laneOffsetLocked?face:confirmReviewedFace({...face,laneOffsetMm:phase,laneOffsetLocked:true});
    });
    candidates.push({input:{...request,faces:adjusted},variant:{id:`opposed-ridge-donors:${source.id}:${target.id}`,
     primaryBankIds:rootBanks.map(bank=>bank!.id),seedFaceId:donor.id,registrationVariant:0,memberAxisContinuation:false,
     deferReceiversUntilDonorsReady:true,receiverSourceFaceIds}});
   }
   // Spend the search budget on independent registrations for the strongest
   // geometric match instead of the first banks in face ID order.
   return candidates;
  }
 }
 return candidates;
}
