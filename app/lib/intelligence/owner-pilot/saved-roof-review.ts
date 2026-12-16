import type {State} from './core';
import {readDrawingPitchObservations, type DrawingPitchObservation} from './drawing-pitch-evidence';
import {currentPageScan} from './page-image-binding';

export type SavedRoofReview = {
  sourceHash: string;
  imageHash: string;
  page: number;
  scanId: string;
  pitches: DrawingPitchObservation[];
  checks: string[];
};

export function currentSavedRoofReview(state: State): SavedRoofReview | undefined {
  const review = state.savedRoofReview;
  const scan = currentPageScan(state);
  if (review && scan && state.plan && review.sourceHash === state.source?.hash && review.imageHash === state.plan.hash &&
      review.page === state.plan.page && review.scanId === scan.requestId) return review;
}

export function prepareSavedRoofReview(state: State, value: unknown): SavedRoofReview {
  const scan = currentPageScan(state);
  if (!scan || !state.source || !state.plan || !value || typeof value !== 'object' || Array.isArray(value)) {
    throw Error('Open the current saved roof scan before saving draft evidence.');
  }
  const fields = value as Record<string, unknown>;
  const {sourceHash, imageHash, page, scanId, pitches, checks} = fields;
  if (Object.keys(fields).some(key => !['sourceHash', 'imageHash', 'page', 'scanId', 'pitches', 'checks'].includes(key)) ||
      sourceHash !== state.source.hash || imageHash !== state.plan.hash || page !== state.plan.page || scanId !== scan.requestId) {
    throw Error('Draft evidence must match the current saved roof scan.');
  }
  if (!Array.isArray(pitches) || !Array.isArray(checks) || checks.length > 12 ||
      checks.some(check => typeof check !== 'string' || !check.trim() || check.length > 350)) {
    throw Error('Invalid roof review evidence.');
  }
  const observations = readDrawingPitchObservations(pitches, state.plan, scan.geometry.faces.length);
  if (observations.length !== pitches.length || observations.some(pitch => !pitch.faceMatches?.length)) {
    throw Error('Each draft pitch needs a visible source mark and a matching roof face.');
  }
  return {sourceHash, imageHash, page, scanId, pitches:observations, checks:checks.map(check => check.trim())};
}
