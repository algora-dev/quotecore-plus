import type {Attempt,Scan} from './core';
/** Legacy scans already retain source/image hashes. New attempt/page tags add
 * page identity without changing or discarding the complete paid-call ledger. */
export function imageAttemptMatches(attempt:Attempt,sourceHash:string,imageHash:string,page:number){
 const scan=attempt.scan as (Scan&{sourcePage?:number})|undefined;
 return (attempt.sourceHash===undefined||attempt.sourceHash===sourceHash)&&
  (attempt.imageHash===undefined||attempt.imageHash===imageHash)&&
  (attempt.sourcePage===undefined||attempt.sourcePage===page)&&
  (!scan||scan.sourceHash===sourceHash&&scan.imageHash===imageHash&&(scan.sourcePage===undefined||scan.sourcePage===page));
}
