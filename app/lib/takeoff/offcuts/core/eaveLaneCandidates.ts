import type {Placement,Solution,SolveRequest} from './types';
import {findFit} from './fit';
import {rebuildInventory} from './inventory';
import {recalculateMetrics} from './receiverSafety';
import {planSignature} from './diagnostics';

/** Try a few phase offsets for opposing eaves with an evidenced common
 * ridge. These candidates change sheet registration, never the roof outline. */
export function eaveLaneCandidates(request: SolveRequest) {
  const {faces,profile}=request;
  const byEdge=new Map<string,typeof faces>();
  for(const face of faces)for(const edge of face.boundary){
    if(edge.kind!=='ridge'||!face.flow)continue;
    const group=byEdge.get(edge.id)??[];
    if(!group.some(f=>f.id===face.id))group.push(face);
    byEdge.set(edge.id,group);
  }
  const pairs=[...byEdge].flatMap(([edgeId,group])=>{
    if(group.length!==2)return [];
    const [a,b]=group;
    if(a.flow!.x*b.flow!.x+a.flow!.y*b.flow!.y>-.8)return [];
    const e=a.boundary.find(r=>r.id===edgeId)!;
    const span=Math.hypot(e.b.x-e.a.x,e.b.y-e.a.y);
    return [{a,b,span}];
  }).sort((a,b)=>b.span-a.span||a.a.id.localeCompare(b.a.id));
  const examined=new Set<string>();
  return pairs.flatMap(({a,b})=>[[a,b],[b,a]].flatMap(([donor,receiver])=>{
    const key=donor.id+':'+receiver.id;
    if(receiver.laneOffsetLocked||examined.has(key)||!donor.boundary.some(e=>['valley','hip','broken_hip'].includes(e.kind)))return [];
    examined.add(key);
    return [.4,.25].map(fraction=>Math.round(profile.coverMm*fraction/10)*10)
      .filter(offset=>offset>0&&offset<profile.coverMm&&offset!==receiver.laneOffsetMm)
      .map(offset=>({donorId:donor.id,receiverId:receiver.id,offset}));
  })).slice(0,8);
}

/** Try a donor → receiver → donor return piece while the candidate's
 * original blanks are still available. Each new allocation rebuilds the
 * physical inventory, including the cut gap and parent usage. The caller
 * must independently validate the complete layout before considering it. */
export function eaveRecutChains(solution:Solution,donorId:string,receiverId:string):Solution[]{
 const used=new Set(solution.placements.flatMap(p=>p.offcutId?[p.offcutId]:[]));
 const fresh=new Set(solution.placements.filter(p=>p.kind==='new').map(p=>p.demandId));
 const donors=solution.offcuts.filter(o=>o.sourceFaceId===donorId&&!used.has(o.id)).slice(0,24);
 const receivers=solution.demands.filter(d=>d.faceId===receiverId).slice(0,24);
 const returning=solution.demands.filter(d=>d.faceId===donorId&&fresh.has(d.id)).slice(0,24);
 const replace=(placements:Placement[],placement:Placement)=>placements.map(p=>p.demandId===placement.demandId?placement:p);
 const result:Solution[]=[];
 for(const donor of donors)for(const receiver of receivers){
  const first=findFit(donor,receiver,solution.profile);
  if(!first)continue;
  const firstPlacements=replace(solution.placements,first);
  const afterFirst=rebuildInventory(solution.demands,firstPlacements,solution.profile);
  if(afterFirst.unresolved.length)continue;
  const children=afterFirst.offcuts.filter(o=>o.parentOffcutId===donor.id&&o.sourceDemandId===receiver.id);
  for(const child of children)for(const target of returning){
   if(target.id===donor.sourceDemandId||target.id===donor.rootDemandId)continue;
   const second=findFit(child,target,solution.profile);
   if(!second)continue;
   const placements=replace(firstPlacements,second);
   const inventory=rebuildInventory(solution.demands,placements,solution.profile);
   if(inventory.unresolved.length)continue;
   const next={...structuredClone(solution),placements,offcuts:inventory.offcuts};
   delete next.comparison;
   if(next.decisionTrace)next.decisionTrace.historic=true;
   next.layoutId=planSignature(next);
   recalculateMetrics(next);
   result.push(next);
   if(result.length>=4)return result;
  }
 }
 return result;
}
