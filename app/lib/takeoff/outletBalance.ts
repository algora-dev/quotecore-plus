export type OutletCount={total:number;pendingRuns:number};
export type OutletPositions={placed:number;candidates:number;assigned:number;priced:number};
export type OutletBalance=OutletPositions&{
  total?:number;pendingRuns?:number;unlocated?:number;excess?:number;
};
export type OutletPage={sourceHash?:string;page?:number;balance:OutletBalance};

export function outletCount(value:unknown):OutletCount|undefined{
  if(!value||typeof value!=='object')return;
  const {total,pendingRuns}=value as OutletCount;
  if(Number.isSafeInteger(total)&&total>=0&&Number.isSafeInteger(pendingRuns)&&pendingRuns>=0)
    return {total,pendingRuns};
}

/** Markers describe positions within one source count, never additional units
 * to buy. A candidate is a review target, not a confirmed discharge point. */
export function outletBalance(count:OutletCount|undefined,positions:OutletPositions):OutletBalance{
  const {placed,candidates,assigned,priced}=positions;
  const markers={placed,candidates,assigned,priced};
  if(!count)return markers;
  const missing=count.total-placed-candidates;
  return {...count,...markers,unlocated:Math.max(0,missing),excess:Math.max(0,-missing)};
}

export function outletSummary(balance:OutletBalance){
  const {total,pendingRuns,placed,candidates,unlocated,excess}=balance;
  return [
    total===undefined||!!pendingRuns&&total===0?'Count to check':pendingRuns?`${total} counted so far`:`${total} total`,
    `${placed} placed`,`${candidates} candidate ${candidates===1?'marker':'markers'}`,
    unlocated!==undefined&&(!pendingRuns||total!==0)&&`${unlocated} unlocated`,
    !!excess&&`${excess} more markers than counted outlets`,
    !!pendingRuns&&`${pendingRuns} ${pendingRuns===1?'run':'runs'} to check`,
  ].filter(Boolean).join(' · ');
}
