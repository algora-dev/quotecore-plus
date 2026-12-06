/** Explicitly hypothetical native solver bridge. Source geometry remains immutable. */
import { num, scans, measure, type State } from './core';
import {
  DEFAULT_PROFILE,
  DEFAULT_SETTINGS,
  type RoofInput,
  type RoofFace,
  type RoofEdge,
  type SolveRequest,
  type Profile,
} from '../../takeoff/offcuts/core/types';
import { flowFromAngle, confirmReviewedFace } from '../../takeoff/offcuts/core/directions';
import { refreshFaceBoundary } from '../../takeoff/offcuts/core/reviewGeometry';
import { optimise } from '../../takeoff/offcuts/core/solver';
import { validateInputs } from '../../takeoff/offcuts/core/material';
import { validateDraft } from '../../takeoff/offcuts/core/editing';
import { quantitySummary } from '../../takeoff/offcuts/core/quantities';
import { rootSheetLedger } from '../../takeoff/offcuts/core/purchaseLedger';
export type OffcutInput = {
  coverMm: number;
  maxLengthMm: number;
  incrementMm: number;
  sideLapMm: number;
  endAllowanceMm: number;
  cutGapMm: number;
  allowEndForEnd: boolean;
  directions: { pitch: number; angle: number }[];
  confirmed: boolean;
};
export function trialOffcuts(s: State, raw: unknown) {
  if (!s.calibration || !s.plan || scans(s).length !== 2 || !raw || typeof raw !== 'object')
    throw Error('Two scans, plan and reviewed calibration required.');
  const input = raw as OffcutInput,
    g = scans(s)[0].geometry;
  if (
    input.confirmed !== true ||
    !Array.isArray(input.directions) ||
    input.directions.length !== g.faces.length ||
    typeof input.allowEndForEnd !== 'boolean'
  )
    throw Error('Confirm every face direction and product assumption.');
  const profile = conditionalProfile(input);
  const edges: RoofEdge[] = g.edges.map((e, i) => ({
    id: `edge-${i}`,
    a: e.points[0],
    b: e.points[1],
    kind: e.kind === 'gutter' ? 'spouting' : e.kind === 'uncertain' ? 'unknown' : e.kind,
  }));
  const outlines = g.faces.map((f, i) => ({ id: `outline-${i}`, name: f.name, polygon: f.points }));
  const roof: RoofInput = {
    schemaVersion: 1,
    quoteId: 'owner-simulation',
    pageId: String(s.plan.page),
    areaScopeId: null,
    imageRevision: s.plan.hash,
    sceneWidth: s.plan.width,
    sceneHeight: s.plan.height,
    mmPerSceneUnit: measure(g, s.calibration).scale * 1000,
    calibrationConfirmed: true,
    outlines,
    edges,
    sourceRevision: scans(s)[0].requestId,
    draftingTolerance: 'tight',
  };
  const faces: RoofFace[] = g.faces.map((f, i) => {
    const d = input.directions[i];
    const face: RoofFace = {
      id: `face-${i}`,
      name: f.name,
      polygon: f.points,
      boundary: [],
      flow: flowFromAngle(num(d.angle, 0, 360)),
      pitchDeg: num(d.pitch, 0, 75),
      lap: 1,
      lapLocked: false,
      laneOffsetMm: 0,
      confirmed: false,
      provenance: 'manual',
      flowSource: 'manual',
    };
    return confirmReviewedFace(refreshFaceBoundary(face, roof));
  });
  const rows = solveConditionalOffcuts(
    roof,
    faces,
    profile,
    measure(
      { ...g, faces: g.faces.map((f, i) => ({ ...f, pitch: faces[i].pitchDeg })) },
      s.calibration!,
    ).surface!,
  );
  return {
    rows,
    orderReady: false as const,
    sourceRequestId: scans(s)[0].requestId,
    assumption:
      'Gross geometry only; openings, face completeness, material product approval and absolute accuracy remain unverified.',
  };
}

/** Shared conditional native solver for reviewed planar inputs, not commercial approval. */
export function conditionalProfile(
  input: Pick<
    OffcutInput,
    | 'coverMm'
    | 'maxLengthMm'
    | 'incrementMm'
    | 'sideLapMm'
    | 'endAllowanceMm'
    | 'cutGapMm'
    | 'allowEndForEnd'
  >,
): Profile {
  if (typeof input.allowEndForEnd !== 'boolean') throw Error('Confirm product reuse rule');
  return {
    ...DEFAULT_PROFILE,
    coverMm: num(input.coverMm, 100, 3000),
    maxLengthMm: num(input.maxLengthMm, 100, 30000),
    lengthIncrementMm: num(input.incrementMm, 1, 100),
    leftLapMm: num(input.sideLapMm, 0, 300),
    rightLapMm: num(input.sideLapMm, 0, 300),
    endAllowanceMm: num(input.endAllowanceMm, 0, 500),
    cutGapMm: num(input.cutGapMm, 0, 100),
    allowEndForEnd: input.allowEndForEnd,
    rulesConfirmed: false,
  };
}
export function solveConditionalOffcuts(
  roof: RoofInput,
  faces: RoofFace[],
  profile: Profile,
  expectedSurface: number,
) {
  return (['per-lane', 'bank-first'] as const).map((mode) => {
    const request: SolveRequest = {
      roof,
      faces,
      profile,
      settings: {
        ...DEFAULT_SETTINGS,
        stockMode: mode,
        maxTrials: 8,
        maxMilliseconds: 1500,
        maxSheets: 400,
        globalBankSearch: false,
        provisionalReuse: false,
      },
    };
    try {
      const issues = validateInputs(roof, faces, profile, request.settings);
      if (issues.some((i) => i.severity === 'error'))
        return { mode, held: issues.filter((i) => i.severity === 'error').map((i) => i.message) };
      const solution = optimise(request);
      if (
        !solution ||
        solution.status === 'invalid' ||
        validateDraft({ schemaVersion: 1, ...request, solution }).some(
          (i) => i.severity === 'error',
        ) ||
        !rootSheetLedger(solution).valid
      )
        return { mode, held: ['Native solver did not produce a reconciled layout.'] };
      const q = quantitySummary(solution),
        expected = expectedSurface;
      if (Math.abs(q.netRoofAreaM2 - expected) > 1e-5 || q.suppliedCoverAreaM2 + 1e-6 < expected)
        return { mode, held: ['Material coverage does not reconcile to candidate geometry.'] };
      return {
        mode,
        held: null,
        projectedGross: expected,
        suppliedCover: q.suppliedCoverAreaM2,
        lineal: q.purchasedLinealM,
        sheets: q.newSheetCount,
        warnings: solution.issues.filter((i) => i.severity === 'warning').map((i) => i.message),
      };
    } catch {
      return {
        mode,
        held: [
          'Native solver could not complete the candidate. Review face directions and stock settings.',
        ],
      };
    }
  });
}
