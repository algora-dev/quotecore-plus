/** Client-safe source/page identity shared by orchestration and native review. */
import {MAX_PNG,type Attempt,type PageImage,type State} from './core';
import {imageAttemptMatches} from './image-attempt-identity';
export const PAGE_IMAGE_LIMIT=10;
export const pageImageHash=(value:unknown):string=>{if(typeof value!=='string'||!/^[a-f0-9]{64}$/.test(value))throw Error('Invalid retained page hash');return value;};
export const pageImageNumber=(value:unknown):number=>{if(!Number.isSafeInteger(value)||(value as number)<1||(value as number)>500)throw Error('Choose a current PDF page');return value as number;};
export const pageImageAsset=(page:number,hash:string)=>`pages/${pageImageNumber(page)}-${pageImageHash(hash)}.png`;
const key=(value:{page:number;hash:string})=>`${value.page}:${value.hash}`;

export function retainedPageImages(s:State):PageImage[]{
 const images=s.pageImages??[];
 if(!Array.isArray(images)||images.length>PAGE_IMAGE_LIMIT||new Set(images.map(key)).size!==images.length)throw Error('Saved page-image inventory is invalid');
 for(const item of images){
  if(!s.source||item.sourceHash!==s.source.hash||!Number.isSafeInteger(item.bytes)||item.bytes<1||item.bytes>MAX_PNG||!['uploading','ready'].includes(item.status)||item.asset!=='source.png'&&item.asset!==pageImageAsset(item.page,item.hash))throw Error('Saved page image belongs to another source or frame');
  pageImageNumber(item.page);pageImageHash(item.hash);
  if(item.asset==='source.png'&&(item.status!=='ready'||item.plan?.asset!==undefined))throw Error('Invalid legacy page-image asset');
  if(item.status==='ready'&&(!item.plan||item.plan.hash!==item.hash||item.plan.page!==item.page||item.plan.bytes!==item.bytes||(item.plan.asset??'source.png')!==item.asset))throw Error('Saved ready page image has no matching native frame');
 }
 return images;
}

/** This value is a server-derived suffix beneath the current source prefix.
 * Legacy jobs keep source.png; new assets must match a ready retained record. */
export function currentPlanAsset(s:State):string{
 const plan=s.plan;if(!plan||plan.asset===undefined)return 'source.png';
 const asset=pageImageAsset(plan.page,plan.hash);
 if(plan.asset!==asset||!retainedPageImages(s).some(item=>item.status==='ready'&&item.asset===asset&&item.plan?.width===plan.width&&item.plan.height===plan.height&&item.bytes===plan.bytes))throw Error('Current retained page-image asset changed');
 return asset;
}

/** A failed/unknown legacy unbound attempt counts against its current image.
 * archiveCurrent binds it before any page switch, so a new page does not erase
 * that attempt or turn it into permission to repeat the old request. */
export function currentPageAttempts(s:State):Attempt[]{
 const source=s.source,plan=s.plan;if(!source||!plan)return [];
 return s.attempts.filter(attempt=>imageAttemptMatches(attempt,source.hash,plan.hash,plan.page));
}
export const currentPageAttempt=(s:State)=>currentPageAttempts(s)[0];
export const currentPageScan=(s:State)=>currentPageAttempts(s).find(attempt=>attempt.state==='completed'&&attempt.scan)?.scan;

export function imageScaleTargetId(s:State){
 if(!s.source||s.source.kind==='image'||!s.plan)return null;
 return currentPageScan(s)?.requestId??currentPageAttempts(s).find(attempt=>attempt.state==='failed'
  &&attempt.sourceHash===s.source!.hash&&attempt.imageHash===s.plan!.hash&&attempt.sourcePage===s.plan!.page
  &&attempt.receipt?.requestId)?.receipt?.requestId??null;
}

