/** Model-specific adapter into the existing native solver. No synthetic AI scan,
 * no image calibration claim, no ordering approval. Holes/overlap/flat or
 * steep faces are held rather than silently filling them. */
import { analyse, type GeometryDocument } from './core';
import { pdfMaterial } from './roof-recognition';
import type { PdfPaths, PdfSelection } from './pdf-evidence';
import type { Reconstruction } from './reconstruct';
import {
  conditionalProfile,
  solveConditionalOffcuts,
  type OffcutInput,
} from '../owner-pilot/offcuts';
import { flowFromAngle, confirmReviewedFace } from '../../takeoff/offcuts/core/directions';
import { refreshFaceBoundary } from '../../takeoff/offcuts/core/reviewGeometry';
import type { RoofInput, RoofFace, RoofEdge } from '../../takeoff/offcuts/core/types';
export type ModelOffcutInput = Omit<OffcutInput, 'directions'>;
export function trialModelOffcuts(d: GeometryDocument, raw: unknown) {
  if (!raw || typeof raw !== 'object' || (raw as ModelOffcutInput).confirmed !== true)
    throw Error('Review roof face, material and product assumptions first');
  const input = raw as ModelOffcutInput,
    r = analyse(d);
  if (!r.totals)
    throw Error(
      'Native offcuts held: model overlap, missing geometry, holes, flat or steep faces require a qualified layout.',
    );
  return solveGeometry(
    d,
    r,
    r.totals.netSurface,
    input,
    'Explicitly confirmed model candidates and product assumptions; no independent absolute accuracy or purchase approval.',
  );
}
export function trialPdfOffcuts(
  p: PdfPaths,
  s: PdfSelection,
  reconstruction: Reconstruction,
  raw: unknown,
) {
  if (!raw || typeof raw !== 'object' || (raw as ModelOffcutInput).confirmed !== true)
    throw Error('Review roof face, material and product assumptions first');
  const r = pdfMaterial(p, s, reconstruction, 0);
  if (!r.material)
    throw Error('Native PDF offcuts held: complete consistent plane evidence required');
  return solveGeometry(
    r.document,
    r.metrics,
    r.material.grossSelectedSurface,
    raw as ModelOffcutInput,
    'Conditional PDF reconstruction from user-confirmed scale, plane and product evidence; no independent absolute accuracy or purchase approval.',
  );
}
function solveGeometry(
  d: GeometryDocument,
  r: ReturnType<typeof analyse>,
  surface: number,
  input: ModelOffcutInput,
  assumption: string,
) {
  if (
    d.faces.some((f) => f.holes.length) ||
    r.faces.some((f) => f.downhill === null || f.pitch > 75)
  )
    throw Error(
      'Native offcuts held: model overlap, missing geometry, holes, flat or steep faces require a qualified layout.',
    );
  if (
    r.edges.some(
      (e) => e.kind === 'slope-break' || e.kind === 'uncertain' || e.kind === 'coplanar-seam',
    )
  )
    throw Error('Native offcuts held: unresolved shared edges or ambiguous boundary semantics.');
  const vertices = d.faces.flatMap((f) => f.outer),
    minX = Math.min(...vertices.map((p) => p[0])),
    maxX = Math.max(...vertices.map((p) => p[0])),
    minY = Math.min(...vertices.map((p) => p[1])),
    maxY = Math.max(...vertices.map((p) => p[1]));
  // Model metres => scene millimetres, preserving exact slope and using y down.
  const pt = (p: number[]) => ({ x: (p[0] - minX) * 1000, y: (maxY - p[1]) * 1000 });
  const edges: RoofEdge[] = r.edges.map((e, i) => ({
    id: `model-edge-${i}`,
    a: pt(e.a),
    b: pt(e.b),
    kind:
      e.kind === 'ridge' || e.kind === 'hip' || e.kind === 'valley'
        ? e.kind
        : e.kind === 'eave-candidate'
          ? 'spouting'
          : e.kind === 'rake-candidate'
            ? 'barge'
            : 'unknown',
  }));
  const outlines = d.faces.map((f) => ({ id: f.id, name: f.id, polygon: f.outer.map(pt) }));
  const roof: RoofInput = {
    schemaVersion: 1,
    quoteId: 'structured-model-simulation',
    pageId: 'native-model',
    areaScopeId: null,
    imageRevision: d.sourceHash,
    sceneWidth: (maxX - minX) * 1000,
    sceneHeight: (maxY - minY) * 1000,
    mmPerSceneUnit: 1,
    calibrationConfirmed: true,
    outlines,
    edges,
    sourceRevision: d.sourceHash,
    draftingTolerance: 'tight',
  };
  const faces: RoofFace[] = outlines.map((f, i) =>
    confirmReviewedFace(
      refreshFaceBoundary(
        {
          id: f.id,
          name: f.name,
          polygon: f.polygon,
          boundary: [],
          flow: flowFromAngle((360 - r.faces[i].downhill!) % 360),
          pitchDeg: r.faces[i].pitch,
          lap: 1,
          lapLocked: false,
          laneOffsetMm: 0,
          confirmed: false,
          provenance: 'manual',
          flowSource: 'manual',
        },
        roof,
      ),
    ),
  );
  return {
    rows: solveConditionalOffcuts(roof, faces, conditionalProfile(input), surface),
    orderReady: false as const,
    sourceHash: d.sourceHash,
    assumption,
  };
}
