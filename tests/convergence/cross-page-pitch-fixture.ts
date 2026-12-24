/** Synthetic job with a rotated roof sheet, a differently scaled section and
 * no live AI, PDF, customer, database or storage dependencies. */
import {initialState, type PageImage, type Plan, type State} from '../../app/lib/intelligence/owner-pilot/core';
import {pageImageAsset} from '../../app/lib/intelligence/owner-pilot/page-image-binding';
import {scopeText} from '../../app/lib/intelligence/roofing/intake-scope';
import {parseDossier} from '../../app/lib/intelligence/structured-geometry/roof-recognition';

export const sourceHash = 'a'.repeat(64);
export const at = '2026-12-12T09:00:00.000Z';
export const pt = (x: number, y: number) => ({x, y});
const rectangle = (x: number) => [pt(x, 100), pt(x + 200, 100), pt(x + 200, 220), pt(x, 220)];

function retained(plan: Plan): PageImage {
  const {page, hash, bytes, renderFrame} = plan;
  const asset = pageImageAsset(page, hash);
  return {sourceHash, page, hash, bytes, asset, status: 'ready', renderFrame, plan: {...plan, asset}};
}

export function pitchFixture(roofHash = 'b'.repeat(64), sectionHash = 'c'.repeat(64)) {
  const roof = retained({page: 7, hash: roofHash, bytes: 2048, width: 1000, height: 680,
    renderFrame: {sourceHash, page: 7, width: 750, height: 510, rotation: 270}});
  const section = retained({page: 9, hash: sectionHash, bytes: 4096, width: 1800, height: 1101,
    renderFrame: {sourceHash, page: 9, width: 900, height: 550, rotation: 90}});
  const binding = {sourceHash, imageHash: roof.hash, page: roof.page, scanId: 'synthetic-revision-B'};
  const support = {sourceHash, imageHash: section.hash, page: section.page};
  const {scanId, ...primary} = binding;
  const state: State = {
    ...initialState('Three roof faces', scopeText(['covering'], 'Whole roof')),
    source: {name: 'example.pdf', hash: sourceHash, bytes: 8192},
    plan: roof.plan!, pageImages: [roof, section],
    dossier: parseDossier({
      schemaVersion: 1, sourceHash, pageCount: 9, truncated: false,
      pages: Array.from({length: 9}, (_, i) => {
        const page = i + 1;
        const role = page === 7 ? 'roof-plan' : page === 9 ? 'elevation' : null;
        return role ? {page, status: 'text', roles: [role], hits: [
          {kind: role, line: 1, excerpt: page === 7 ? 'Roof plan' : 'Section C and west elevation', degrees: []},
        ]} : {page, status: 'no-text', roles: [], hits: []};
      }),
    }, sourceHash),
    calibration: {points: [pt(100, 100), pt(300, 100)], metres: 10},
    scanCalibration: {...primary, status: 'owner-confirmed', version: 1, reason: 'Checked 10 m roof dimension'},
    attempts: [{
      id: 'scan-attempt', started: at, state: 'completed', sourceHash, imageHash: roof.hash, sourcePage: roof.page,
      scan: {requestId: scanId, model: 'synthetic', at, sourceHash, imageHash: roof.hash,
        usage: null, ruleVersions: [], roofCoverage: 'whole-roof',
        geometry: {
          faces: ['New wing', 'Retained west', 'Retained east'].map((name, i) => ({
            name, points: rectangle(100 + 200 * i), pitch: null,
          })),
          edges: [
            {kind: 'barge', points: [pt(100, 100), pt(300, 100)]},
            {kind: 'barge', points: [pt(100, 220), pt(300, 220)]},
            {kind: 'ridge', points: [pt(500, 100), pt(500, 220)]},
          ],
          notes: [], dimension: null,
        }},
    }],
    estimatingAgent: {version: 1, sourceHash, mode: 'agent', stage: 'review', extraction: 'image',
      page: roof.page, tried: [roof.page], group: null, receipts: [], message: 'Review', revision: 4, reviewPreparedAt: at},
  };
  // The PDF and rendered PNG use slightly different aspect ratios after pixel
  // rounding. A 56% rise is 29.2° in the displayed PDF, 29.3° in raw pixels.
  const elevation = {...support, view: 'West elevation', kind: 'elevation', printedDegrees: null,
    a: pt(1200, 720), b: pt(1600, 720 - 112 * 1101 / 550),
    faceMatches: [
      {faceNumber: 2, reason: 'West eave and ridge cross the retained bay.', inferred: false},
      {faceNumber: 3, reason: 'The opposite run meets the retained ridge at the same height.', inferred: true},
    ]};
  // Identical annotation coordinates on different pages must stay distinct.
  const planNote = {...primary, view: 'Wing plan', kind: 'printed', printedDegrees: 17.5,
    a: pt(145, 120), b: pt(175, 142),
    faceMatches: [{faceNumber: 1, reason: 'Leader points to the new wing.', inferred: false}]};
  const sectionNote = {...planNote, ...support, view: 'Section C', printedDegrees: 26,
    faceMatches: [{faceNumber: 1, reason: 'Section C cuts through the new wing.', inferred: false}]};
  const draft = {...binding, checks: ['Confirm the new wing pitch.'], pitches: [planNote, sectionNote, elevation]};
  return {state, binding, roof, section, elevation, planNote, sectionNote, draft};
}
