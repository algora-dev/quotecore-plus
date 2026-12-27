import type {Point} from './core';

export const JUNCTION_PROMPT_VERSION = 'quotecore-saved-roof-junction-v1';
export const JUNCTION_REASONING = 'high';
export const junctionKinds = ['continuous', 'wall-abutment', 'step', 'separate', 'unknown'] as const;
export const junctionMarkKinds = ['junction', 'profile', 'fall-arrow', 'fall-line'] as const;

type JunctionIdentity = {edgeId: string; faceId: string; adjacentFaceIds: string[]};

/** Derived from the current native review. Diagnostics help locate the question,
 * but a plane fit is never itself evidence of how a roof is built. */
export type JunctionTarget = JunctionIdentity & {
  fits?: {faceIds: string[]; residualMm: number; maxGapMm: number}[];
  toleranceMm?: number;
  effectiveFaces?: {id: string; name: string; pitch: number | null; points: Point[]}[];
  boundary?: {a: Point; b: Point; kind: string};
};

export type JunctionMark = {
  page: number;
  imageHash: string;
  view: string;
  kind: typeof junctionMarkKinds[number];
  a: Point;
  b: Point;
};

/** Review-only. The server binds all identities. A fall is a unit vector in the
 * original plan frame (x right, y down), derived from the marked endpoints. */
export type JunctionEvidence = JunctionIdentity & {
  sourceHash: string;
  imageHash: string;
  page: number;
  scanId: string;
  kind: typeof junctionKinds[number];
  reason: string;
  marks: JunctionMark[];
  fall: Point | null;
};
