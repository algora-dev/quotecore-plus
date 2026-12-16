import type {State} from './core';
import {currentSourceHash} from './job-sources';

export type DrainageReviewRevision={revision:number;reviewFingerprint:string};

export function carriedDrainageReview(state:State,revision:number) {
 const receipt=state.roofCostReview,carry=state.drainageReviewRevision;
 if(!receipt||receipt.revokedAt||receipt.sourceHash!==currentSourceHash(state))return undefined;
 return receipt.jobRevision+1===revision||carry?.revision===revision&&carry.reviewFingerprint===receipt.fingerprint
  ? receipt : undefined;
}

/** Draft-only drainage edits must not bless an already stale quote review. */
export function carryReviewAcrossDrainageEdit(state:State,revision:number):DrainageReviewRevision|undefined {
 const review=carriedDrainageReview(state,revision);
 return review?{revision:revision+1,reviewFingerprint:review.fingerprint}:undefined;
}
