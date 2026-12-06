/** Read-only image-scan visualization. Same current first scan and calibration as the
 * canonical scan quantity review. No new scan, persisted geometry or commercial approval. */
import { measure, parseCalibration, parseGeometry, scans, type State } from '../owner-pilot/core';
import { analyse, type GeometryDocument, type Vec } from './core';
import { solveCommonEaves } from './roof-plan-review';
import { reconstruct } from './reconstruct';
export function imageScanReview(s: State) {
  if (
    !s.source ||
    !s.plan ||
    !s.calibration ||
    (s.source.kind === 'image' && s.source.hash !== s.plan.hash)
  )
    return null;
  const scan = scans(s).find(
    (x) => x.sourceHash === s.source!.hash && x.imageHash === s.plan!.hash,
  );
  if (!scan) return null;
  const geometry = parseGeometry(scan.geometry, s.plan.width, s.plan.height),
    calibration = parseCalibration(s.calibration, s.plan),
    m = measure(geometry, calibration);
  if (!Number.isFinite(m.scale) || m.scale <= 0) throw Error('Invalid image calibration');
  const vertices = geometry.faces.reduce((n, f) => n + f.points.length, 0);
  if (vertices > 1200) throw Error('Image roof exceeds native preview limit');
  const layer = `scan:${scan.requestId}:${s.plan.hash}:${JSON.stringify(calibration)}`;
  const plan: GeometryDocument = {
    schemaVersion: 1,
    format: 'image',
    basis: 'planar-linework',
    sourceHash: s.source.hash,
    engine: 'Calibrated image scan / native plane preview',
    units: 'candidate metres from confirmed image scale',
    origin: [0, 0, 0],
    faces: geometry.faces.map((f, i) => ({
      id: `scan-face-${i + 1}`,
      sourceRefs: [`Image scan ${scan.requestId}: face ${i + 1}`],
      outer: f.points.map((p) => [p.x * m.scale, -p.y * m.scale, 0] as Vec),
      holes: [],
    })),
    inventory: { faces: geometry.faces.length },
    layers: {},
    issues: [
      'Image interpretation; unknown openings, concealed surfaces and levels. Relative common eave is an unconfirmed hypothesis.',
    ],
  };
  const base = { plan, scanId: scan.requestId, projected: m.plan, gross: m.surface };
  if (geometry.faces.some((f) => f.pitch === null || f.pitch <= 0))
    return {
      ...base,
      document: null,
      reason: 'One or more roof pitches are missing or flat. No 3D arrangement is assumed.',
    };
  const pitch = geometry.faces[0].pitch!,
    overrides = geometry.faces.map((f, i) => ({ face: plan.faces[i].id, pitch: f.pitch! }));
  const planar = analyse(plan);
  if (planar.overlap > 1e-7 || planar.issues.includes('Non-manifold or ambiguous shared boundary'))
    return {
      ...base,
      document: null,
      reason: 'Roof boundaries overlap or have ambiguous shared edges.',
    };
  // Disconnected groups may be on different levels; the image supplies no common datum.
  const reached = new Set([plan.faces[0].id]);
  for (let i = 0; i < plan.faces.length; i++)
    for (const e of planar.edges)
      if (e.faces.length === 2 && e.faces.some((f) => reached.has(f)))
        e.faces.forEach((f) => reached.add(f));
  if (reached.size !== plan.faces.length)
    return {
      ...base,
      document: null,
      reason:
        'Separate or disconnected roof groups have no established relative height; inspect the original plan.',
    };
  const solved = solveCommonEaves(
    plan,
    layer,
    pitch,
    0,
    'Unconfirmed common relative eave hypothesis from the current calibrated image scan',
    [],
    overrides,
  );
  if (!solved.reconstruction)
    return {
      ...base,
      document: null,
      reason: solved.reason ?? 'Image roof arrangement is ambiguous.',
    };
  const result = reconstruct(plan, layer, solved.reconstruction),
    delta = Math.abs((result.conditionalSurface ?? Infinity) - (m.surface ?? -Infinity));
  if (
    result.selected !== plan.faces.length ||
    result.gaps.length ||
    result.conditionalSurface === null ||
    delta > Math.max(1e-6, (m.surface ?? 0) * 1e-8)
  )
    return {
      ...base,
      document: null,
      reason: 'Native geometry and scan measurements disagree; model withheld.',
    };
  return { ...base, document: result.document, reason: null };
}
