/** Explicit reconstruction from selected planar cells; never an acquired 3D model. */
import { analyse, type GeometryDocument, type Vec } from './core';
export type PlaneEvidence = {
  id: string;
  pitch: number;
  downhill: number;
  anchorVertex: number;
  height: number;
  reference: string;
};
export type Reconstruction = { sourceHash: string; layer: string; planes: PlaneEvidence[] };
const number = (x: unknown, min: number, max: number) => {
  if (typeof x !== 'number' || !Number.isFinite(x) || x < min || x > max)
    throw Error('Invalid reconstruction value');
  return x;
};
export function parseReconstruction(
  d: GeometryDocument,
  layer: string,
  raw: unknown,
): Reconstruction {
  if (
    d.basis !== 'planar-linework' ||
    !Array.isArray(raw) ||
    raw.length < 1 ||
    raw.length > d.faces.length
  )
    throw Error('Select planar cells and supply pitch, direction and elevation evidence');
  const used = new Set<string>();
  const planes = raw.map((v) => {
    if (!v || typeof v !== 'object') throw Error('Invalid plane evidence');
    const r = v as Record<string, unknown>;
    const f = d.faces.find((f) => f.id === r.id);
    if (!f || used.has(f.id) || f.holes.length)
      throw Error('Duplicate, unknown or nested cell; verify opening classification separately');
    used.add(f.id);
    const pitch = number(r.pitch, 0, 75),
      downhill = number(r.downhill, 0, 360),
      anchorVertex = number(r.anchorVertex, 0, f.outer.length - 1),
      height = number(r.height, -10000, 10000);
    if (
      !Number.isInteger(anchorVertex) ||
      typeof r.reference !== 'string' ||
      !r.reference.trim() ||
      r.reference.length > 500 ||
      /[\u0000-\u001f]/.test(r.reference)
    )
      throw Error('Provide an original drawing/elevation reference');
    return {
      id: f.id,
      pitch,
      downhill: downhill % 360,
      anchorVertex,
      height,
      reference: r.reference.trim(),
    };
  });
  return { sourceHash: d.sourceHash, layer, planes };
}
export function reconstruct(d: GeometryDocument, layer: string, r: Reconstruction) {
  if (r.sourceHash !== d.sourceHash || r.layer !== layer)
    throw Error('Reconstruction does not match current source and layer');
  const parsed = parseReconstruction(d, layer, r.planes);
  const faces = parsed.planes.map((p) => {
    const f = d.faces.find((f) => f.id === p.id)!;
    const a = f.outer[p.anchorVertex],
      s = Math.tan((p.pitch * Math.PI) / 180),
      angle = (p.downhill * Math.PI) / 180;
    const lift = (v: Vec): Vec => [
      v[0],
      v[1],
      p.height - s * (Math.cos(angle) * (v[0] - a[0]) + Math.sin(angle) * (v[1] - a[1])),
    ];
    return { ...f, outer: f.outer.map(lift), holes: [] };
  });
  const issues = [
    ...d.issues,
    'Inferred planes from explicit user inputs; no independent 3D acquisition or commercial approval',
  ];
  const inferred: GeometryDocument = { ...d, basis: 'inferred-planes', faces, issues };
  const metrics = analyse(inferred);
  // Shared XY boundary segments with inconsistent elevation remain separate, never snapped.
  const projected = analyse({
    ...inferred,
    faces: faces.map((f) => ({ ...f, outer: f.outer.map(([x, y]) => [x, y, 0]) })),
  });
  const gaps = projected.edges
    .filter((e) => e.faces.length === 2)
    .flatMap((e) => {
      const at = (id: string, v: Vec) => {
        const f = faces.find((f) => f.id === id)!,
          m = metrics.faces.find((f) => f.id === id)!,
          a = f.outer[0];
        return a[2] + m.gx * (v[0] - a[0]) + m.gy * (v[1] - a[1]);
      };
      const maxGap = Math.max(
        ...[e.a, e.b].map((v) => Math.abs(at(e.faces[0], v) - at(e.faces[1], v))),
      );
      return maxGap > 1e-6 ? [{ faces: e.faces, a: e.a, b: e.b, maxGap }] : [];
    });
  return {
    document: inferred,
    metrics,
    gaps,
    selected: faces.length,
    conditionalSurface:
      metrics.overlap > 1e-7 || gaps.length
        ? null
        : metrics.faces.reduce((n, f) => n + f.grossSurface, 0),
    commercialAuthorized: false as const,
  };
}
/** Lightweight orthographic inspection projection; not a full BIM renderer. */
export function projectInspection(p: Vec, azimuth: number, elevation: number): Vec {
  const a = (azimuth * Math.PI) / 180,
    e = (elevation * Math.PI) / 180;
  const u = p[0] * Math.cos(a) - p[1] * Math.sin(a),
    v = p[0] * Math.sin(a) + p[1] * Math.cos(a);
  return [u, v * Math.sin(e) - p[2] * Math.cos(e), v * Math.cos(e) + p[2] * Math.sin(e)];
}
