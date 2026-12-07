/** Shared source-neutral planar geometry contract. All coordinates are local SI metres,
 * Z up. Never a canonical takeoff or an assertion of design completeness. */
import { signedArea, validateRing } from '../../takeoff/offcuts/core/math';
import { area, fromRing, intersect, subtract, unionAll } from '../../takeoff/offcuts/core/regions';
import { decimalPercentAllowance } from '../../pricing/decimal-quantity';
import { compareRescanValues, parseRescanPolicy } from '../quantities/rescan-math';
export type Vec = [number, number, number];
export type Surface = { id: string; sourceRefs: string[]; outer: Vec[]; holes: Vec[][] };
export type ModelFormat = 'ifc' | 'dxf';
export type ModelSource = { name: string; bytes: number; hash: string; format: ModelFormat };
export type IfcElementEvidence = {
  ref: string;
  name: string;
  predefinedType: string;
  materials: string[];
  quantities: { set: string; name: string; rawValue: number; unit: string; propertyId: number }[];
};
export type GeometryDocument = {
  schemaVersion: 1;
  basis?: 'planar-linework' | 'inferred-planes';
  elementEvidence?: IfcElementEvidence[];
  format: ModelFormat | 'pdf' | 'image';
  sourceHash: string;
  engine: string;
  units: string;
  origin: Vec;
  faces: Surface[];
  inventory: Record<string, number>;
  layers: Record<string, number>;
  issues: string[];
};
export type StructuredState = {
  source: ModelSource;
  document?: GeometryDocument;
  selectedLayer?: string;
  note?: string;
  reviewedAt?: string;
  reconstruction?: import('./reconstruct').Reconstruction;
};
export const MAX_MODEL = 50 * 1024 * 1024;
const EPS = 1e-6,
  MAX_VERTICES = 1200;
const obj = (x: unknown) => {
  if (!x || typeof x !== 'object' || Array.isArray(x)) throw Error('Invalid geometry object');
  return x as Record<string, unknown>;
};
const text = (x: unknown, n: number) => {
  if (typeof x !== 'string' || !x.trim() || x.length > n || /[\u0000-\u001f]/.test(x))
    throw Error('Invalid geometry text');
  return x;
};
const array = (x: unknown, max: number, min = 0) => {
  if (!Array.isArray(x) || x.length > max || x.length < min) throw Error('Invalid geometry list');
  return x as unknown[];
};
const vec = (x: unknown): Vec => {
  const a = array(x, 3, 3);
  if (!a.every((v) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 1e8))
    throw Error('Invalid model coordinates');
  return a as Vec;
};
const xy = (p: Vec) => ({ x: p[0], y: p[1] });
const minus = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: Vec) => Math.hypot(...a);
const cross = (a: Vec, b: Vec): Vec => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
function ring(x: unknown): Vec[] {
  const r = array(x, MAX_VERTICES, 3).map(vec);
  if (validateRing(r.map(xy))) throw Error('Invalid projected ring');
  return r;
}
function inventory(x: unknown) {
  const r = obj(x),
    out: Record<string, number> = Object.create(null);
  if (Object.keys(r).length > 300) throw Error('Inventory too large');
  for (const [k, v] of Object.entries(r)) {
    if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0 || v > 1000000)
      throw Error('Invalid inventory count');
    out[text(k, 250)] = v;
  }
  return out;
}
function parseElementEvidence(raw: unknown, source: ModelSource): IfcElementEvidence[] {
  if (source.format !== 'ifc') throw Error('IFC element evidence requires IFC source');
  const optional = (x: unknown) => (x === '' ? '' : text(x, 250));
  const refs = new Set<string>();
  const rows = array(raw, 200).map((v) => {
    const e = obj(v),
      ref = text(e.ref, 500);
    if (!ref.startsWith('IFC:') || refs.has(ref)) throw Error('Invalid element evidence identity');
    refs.add(ref);
    return {
      ref,
      name: optional(e.name),
      predefinedType: optional(e.predefinedType),
      materials: array(e.materials, 30).map((v) => text(v, 250)),
      quantities: array(e.quantities, 100).map((v) => {
        const q = obj(v);
        if (
          typeof q.rawValue !== 'number' ||
          !Number.isFinite(q.rawValue) ||
          Math.abs(q.rawValue) > 1e15 ||
          typeof q.propertyId !== 'number' ||
          !Number.isSafeInteger(q.propertyId) ||
          q.propertyId <= 0
        )
          throw Error('Invalid declared IFC quantity');
        return {
          set: text(q.set, 250),
          name: text(q.name, 250),
          rawValue: q.rawValue,
          unit: text(q.unit, 250),
          propertyId: q.propertyId,
        };
      }),
    };
  });
  if (rows.reduce((n, e) => n + e.quantities.length, 0) > 1000)
    throw Error('Declared quantity inventory too large');
  return rows;
}
export function parseDocument(raw: unknown, source: ModelSource): GeometryDocument {
  const r = obj(raw);
  if (
    r.schemaVersion !== 1 ||
    r.format !== source.format ||
    r.sourceHash !== source.hash ||
    !/^[a-f0-9]{64}$/.test(source.hash)
  )
    throw Error('Geometry result does not match original source');
  const faces = array(r.faces, 80).map((v) => {
    const f = obj(v);
    return {
      id: text(f.id, 100),
      sourceRefs: array(f.sourceRefs, 300, 1).map((x) => text(x, 500)),
      outer: ring(f.outer),
      holes: array(f.holes, 80).map(ring),
    };
  });
  if (
    new Set(faces.map((f) => f.id)).size !== faces.length ||
    faces.reduce((n, f) => n + f.outer.length + f.holes.reduce((s, r) => s + r.length, 0), 0) >
      MAX_VERTICES
  )
    throw Error('Duplicate face or vertex limit');
  if (
    r.basis !== undefined &&
    (r.basis !== 'planar-linework' ||
      source.format !== 'dxf' ||
      faces.some((f) => [f.outer, ...f.holes].flat().some((p) => p[2] !== 0)))
  )
    throw Error('Invalid planar basis');
  const d: GeometryDocument = {
    schemaVersion: 1,
    ...(r.basis === 'planar-linework' ? { basis: r.basis } : {}),
    ...(r.elementEvidence !== undefined
      ? { elementEvidence: parseElementEvidence(r.elementEvidence, source) }
      : {}),
    format: source.format,
    sourceHash: source.hash,
    engine: text(r.engine, 150),
    units: text(r.units, 250),
    origin: vec(r.origin),
    faces,
    inventory: inventory(r.inventory),
    layers: inventory(r.layers),
    issues: array(r.issues, 100).map((x) => text(x, 500)),
  };
  analyse(d);
  return d;
}
function faceMeasure(f: Surface) {
  const a = f.outer[0];
  let n: Vec = [0, 0, 0];
  for (let i = 1; i < f.outer.length - 1; i++) {
    n = cross(minus(f.outer[i], a), minus(f.outer[i + 1], a));
    if (norm(n) > 1e-12) break;
  }
  if (norm(n) < 1e-12 || Math.abs(n[2] / norm(n)) < 0.05)
    throw Error('Non-roof or degenerate plane');
  if (n[2] < 0) n = n.map((x) => -x) as Vec;
  const magnitude = norm(n);
  n = n.map((x) => x / magnitude) as Vec;
  const gx = -n[0] / n[2],
    gy = -n[1] / n[2];
  for (const p of [f.outer, ...f.holes].flat())
    if (Math.abs(p[2] - a[2] - gx * (p[0] - a[0]) - gy * (p[1] - a[1])) > EPS)
      throw Error('Nonplanar model face');
  const outer = fromRing(f.outer.map(xy)),
    holes = f.holes.map((h) => fromRing(h.map(xy)));
  const gross = area(outer),
    removed = holes.reduce((s, h) => s + area(h), 0);
  if (
    gross <= 0 ||
    removed >= gross ||
    holes.some((h) => Math.abs(area(intersect(h, outer)) - area(h)) > 1e-8) ||
    Math.abs(area(unionAll(holes)) - removed) > 1e-8
  )
    throw Error('Invalid model openings');
  const net = subtract(outer, unionAll(holes));
  const factor = Math.hypot(1, gx, gy),
    pitch = (Math.atan(Math.hypot(gx, gy)) * 180) / Math.PI;
  return {
    id: f.id,
    gx,
    gy,
    pitch,
    downhill: pitch < 1e-6 ? null : ((Math.atan2(-gy, -gx) * 180) / Math.PI + 360) % 360,
    grossPlan: gross,
    openingPlan: removed,
    netPlan: area(net),
    grossSurface: gross * factor,
    openingSurface: removed * factor,
    netSurface: area(net) * factor,
    region: net,
  };
}
export type EdgeKind =
  | 'ridge'
  | 'hip'
  | 'valley'
  | 'slope-break'
  | 'coplanar-seam'
  | 'eave-candidate'
  | 'high-edge-candidate'
  | 'rake-candidate'
  | 'opening-boundary'
  | 'uncertain';
export type ModelEdge = {
  a: Vec;
  b: Vec;
  faces: string[];
  kind: EdgeKind;
  projected: number;
  physical: number;
};
function key(p: Vec) {
  return p.map((x) => Math.round(x / EPS)).join(',');
}
export function analyse(d: GeometryDocument) {
  const issues = [...d.issues];
  const metrics = d.faces.map(faceMeasure);
  const vertices = d.faces.flatMap((f) => [f.outer, ...f.holes].flat());
  const map = new Map<
    string,
    { a: Vec; b: Vec; inc: { id: string; hole: boolean; rise: number; parallel: number }[] }
  >();
  for (const f of d.faces) {
    const m = metrics.find((x) => x.id === f.id)!;
    for (const [ri, r] of [f.outer, ...f.holes].entries()) {
      const sign = Math.sign(signedArea(r.map(xy))) * (ri === 0 ? 1 : -1);
      for (let i = 0; i < r.length; i++) {
        const a = r[i],
          b = r[(i + 1) % r.length],
          v = minus(b, a),
          l = norm(v),
          plan = Math.hypot(v[0], v[1]);
        if (plan < EPS) throw Error('Degenerate roof boundary');
        const inward = [(-v[1] * sign) / plan, (v[0] * sign) / plan];
        const rise = m.gx * inward[0] + m.gy * inward[1];
        const ts = [0, 1];
        for (const p of vertices) {
          const ap = minus(p, a),
            t = dot(ap, v) / (l * l);
          if (t > EPS / l && t < 1 - EPS / l && norm(cross(ap, v)) / l < EPS) ts.push(t);
        }
        ts.sort((x, y) => x - y);
        const at = (t: number): Vec => [a[0] + t * v[0], a[1] + t * v[1], a[2] + t * v[2]];
        for (let j = 1; j < ts.length; j++) {
          if ((ts[j] - ts[j - 1]) * l < EPS) continue;
          const p = at(ts[j - 1]),
            q = at(ts[j]);
          const k = [key(p), key(q)].sort().join(':');
          const e = map.get(k) ?? { a: p, b: q, inc: [] };
          e.inc.push({ id: f.id, hole: ri > 0, rise, parallel: Math.abs(v[2] / plan) });
          map.set(k, e);
        }
      }
    }
  }
  const edges: ModelEdge[] = [];
  for (const e of map.values()) {
    let kind: EdgeKind = 'uncertain';
    const i = e.inc;
    const physical = norm(minus(e.b, e.a)),
      projected = Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]);
    if (i.length === 1) {
      if (i[0].hole) kind = 'opening-boundary';
      else if (i[0].parallel < 1e-6 && i[0].rise > 1e-6) kind = 'eave-candidate';
      else if (i[0].parallel < 1e-6 && i[0].rise < -1e-6) kind = 'high-edge-candidate';
      else if (i[0].parallel > 1e-6 && Math.abs(i[0].rise) < 1e-6) kind = 'rake-candidate';
    } else if (i.length === 2 && i[0].id !== i[1].id && !i.some((x) => x.hole)) {
      if (i.every((x) => x.rise < -1e-6)) kind = Math.abs(e.a[2] - e.b[2]) < EPS ? 'ridge' : 'hip';
      else if (i.every((x) => x.rise > 1e-6)) kind = 'valley';
      else {
        const a = metrics.find((m) => m.id === i[0].id)!,
          b = metrics.find((m) => m.id === i[1].id)!;
        kind = Math.hypot(a.gx - b.gx, a.gy - b.gy) < 1e-8 ? 'coplanar-seam' : 'slope-break';
      }
    } else issues.push('Non-manifold or ambiguous shared boundary');
    edges.push({ a: e.a, b: e.b, faces: i.map((x) => x.id), kind, projected, physical });
  }
  const sum = (
    k: 'grossPlan' | 'netPlan' | 'grossSurface' | 'netSurface' | 'openingPlan' | 'openingSurface',
  ) => metrics.reduce((s, m) => s + m[k], 0);
  const overlap = sum('netPlan') - area(unionAll(metrics.map((m) => m.region)));
  if (overlap > 1e-7)
    issues.push(
      'Projected face overlap: possible stacked layers, overlapping scope or multiple roof levels; aggregate quantities held.',
    );
  if (edges.some((e) => e.kind === 'uncertain' || e.kind === 'slope-break'))
    issues.push(
      'Uncertain or slope-break edges require semantic review; gutter and flashing scope is not inferred.',
    );
  const aggregate =
    !d.basis &&
    d.faces.length > 0 &&
    overlap <= 1e-7 &&
    !d.issues.some((i) => !i.startsWith('Upward-facing tessellated roof/slab surfaces only;')) &&
    !issues.includes('Non-manifold or ambiguous shared boundary');
  return {
    faces: metrics.map(({ region, ...m }) => m),
    edges,
    issues: [...new Set(issues)],
    totals: aggregate
      ? {
          grossPlan: sum('grossPlan'),
          netPlan: sum('netPlan'),
          grossSurface: sum('grossSurface'),
          netSurface: sum('netSurface'),
          openingPlan: sum('openingPlan'),
          openingSurface: sum('openingSurface'),
        }
      : null,
    overlap: Math.max(0, overlap),
    absoluteAccuracyVerified: false as const,
    commercialAuthorized: false as const,
  };
}
export function materialCandidate(d: GeometryDocument, waste: number) {
  if (!Number.isFinite(waste) || waste < 0 || waste > 100) throw Error('Invalid allowance');
  const r = analyse(d);
  return r.totals
    ? {
        netModelSurface: r.totals.netSurface,
        withAllowance: decimalPercentAllowance(r.totals.netSurface, waste),
        orderReady: false as const,
      }
    : null;
}
/** Only same-scope explicitly confirmed comparisons; aggregate is not feature-level repeatability. */
export function comparePdf(
  d: GeometryDocument,
  pdf: { plan: number; surface: number | null },
  policy: unknown,
  sameScope: boolean,
) {
  const r = analyse(d);
  if (!sameScope || !r.totals) return null;
  const p = parseRescanPolicy(policy);
  return [
    { label: 'Gross projected surface', model: r.totals.grossPlan, pdf: pdf.plan },
    { label: 'Gross sloping surface', model: r.totals.grossSurface, pdf: pdf.surface },
  ].map((x) => ({
    ...x,
    comparison: x.pdf === null ? null : compareRescanValues(x.model, x.pdf, 'm2', p.limitPercent),
    absoluteAccuracyVerified: false as const,
  }));
}
