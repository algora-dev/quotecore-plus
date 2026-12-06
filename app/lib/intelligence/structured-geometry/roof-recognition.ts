/** Literal native evidence and conservative geometry suggestions. No inferred scope,
 * automatic selection, source alteration, AI dispatch or commercial authorization. */
import { area, fromRing, intersect, unionAll, subtract } from '../../takeoff/offcuts/core/regions';
import { decimalPercentAllowance } from '../../pricing/decimal-quantity';
import { compareRescanValues, parseRescanPolicy } from '../quantities/rescan-math';
import { analyse, type GeometryDocument, type Vec } from './core';
import {
  parseSelection,
  selectedPdf,
  pdfCandidates,
  type PdfPaths,
  type PdfSelection,
} from './pdf-evidence';
import { reconstruct, parseReconstruction, type Reconstruction } from './reconstruct';
import type { Scan, Plan, Calibration } from '../owner-pilot/core';
const kinds = [
  'roof-plan',
  'drainage',
  'elevation',
  'pitch',
  'scale',
  'covering',
  'components',
  'revision',
  'reference',
] as const;
type EvidenceKind = (typeof kinds)[number];
export type EvidenceHit = { kind: EvidenceKind; line: number; excerpt: string; degrees: number[] };
export type Dossier = {
  schemaVersion: 1;
  sourceHash: string;
  pageCount: number;
  pages: {
    page: number;
    status: 'text' | 'no-text' | 'partial' | 'unreadable';
    roles: EvidenceKind[];
    hits: EvidenceHit[];
  }[];
  truncated: boolean;
  engine: string;
};
const object = (v: unknown) => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw Error('Invalid document evidence');
  return v as Record<string, unknown>;
};
const list = (v: unknown, max: number) => {
  if (!Array.isArray(v) || v.length > max) throw Error('Document evidence exceeds limit');
  return v as unknown[];
};
const integer = (v: unknown, min: number, max: number) => {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < min || v > max)
    throw Error('Invalid evidence index');
  return v;
};
const kind = (v: unknown): EvidenceKind => {
  if (!kinds.includes(v as EvidenceKind)) throw Error('Unknown evidence category');
  return v as EvidenceKind;
};
export function parseDossier(raw: unknown, hash: string): Dossier {
  const d = object(raw);
  if (d.schemaVersion !== 1 || d.sourceHash !== hash || !/^[0-9a-f]{64}$/.test(hash))
    throw Error('Document evidence not bound to original PDF');
  const pageCount = integer(d.pageCount, 1, 100000);
  const pages = list(d.pages, 60).map((v, i) => {
    const p = object(v),
      page = integer(p.page, 1, pageCount);
    if (
      page !== i + 1 ||
      !['text', 'no-text', 'partial', 'unreadable'].includes(p.status as string)
    )
      throw Error('Invalid page evidence coverage');
    const roles = list(p.roles, 9).map(kind);
    if (new Set(roles).size !== roles.length) throw Error('Duplicate page category');
    const hits = list(p.hits, 24).map((h) => {
      const x = object(h),
        k = kind(x.kind),
        line = integer(x.line, 1, 4000);
      if (
        !roles.includes(k) ||
        typeof x.excerpt !== 'string' ||
        !x.excerpt.trim() ||
        x.excerpt.length > 240 ||
        /[\u0000-\u001f]/.test(x.excerpt)
      )
        throw Error('Invalid literal evidence');
      const degrees = list(x.degrees, 20).map((v) => {
        if (k !== 'pitch' || typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 75)
          throw Error('Invalid pitch candidate');
        return v;
      });
      return { kind: k, line, excerpt: x.excerpt, degrees };
    });
    if ((p.status === 'no-text' || p.status === 'unreadable') && (roles.length || hits.length))
      throw Error('Invalid unavailable page evidence');
    return { page, status: p.status as Dossier['pages'][number]['status'], roles, hits };
  });
  if (pages.length !== Math.min(pageCount, 60) || d.truncated !== pageCount > 60)
    throw Error('Incomplete evidence inventory');
  return {
    schemaVersion: 1,
    sourceHash: hash,
    pageCount,
    pages,
    truncated: pageCount > 60,
    engine: 'pypdf literal text evidence',
  };
}
export function investigate(d: Dossier, page: number) {
  if (!Number.isSafeInteger(page) || page < 1 || page > d.pageCount)
    throw Error('Invalid selected page');
  const pitch = d.pages.flatMap((p) =>
    p.hits
      .filter((h) => h.kind === 'pitch' && h.degrees.length)
      .map((h) => ({ ...h, page: p.page })),
  );
  const distinct = [...new Set(pitch.flatMap((h) => h.degrees))].sort((a, b) => a - b);
  const selected = d.pages.find((p) => p.page === page);
  const pageSuggestions = d.pages
    .filter((p) => p.roles.includes('roof-plan'))
    .map((p) => {
      const title = p.hits.some(
          (h) =>
            h.kind === 'roof-plan' &&
            /^roof(?: (?:covering|framing|drainage))? plan$/i.test(h.excerpt.trim()),
        ),
        explicitPitch = p.hits.some((h) => h.kind === 'pitch' && h.degrees.length > 0),
        covering = p.roles.includes('covering'),
        scale = p.roles.includes('scale');
      return {
        page: p.page,
        score: (title ? 4 : 2) + (explicitPitch ? 2 : 0) + (covering ? 1 : 0) + (scale ? 1 : 0),
        title,
        explicitPitch,
        covering,
        scale,
        drainage: p.roles.includes('drainage'),
      };
    })
    .sort((a, b) => b.score - a.score || a.page - b.page);
  return {
    pitch,
    distinct,
    pageSuggestions,
    roofPages: d.pages.filter((p) => p.roles.includes('roof-plan')).map((p) => p.page),
    elevationPages: d.pages.filter((p) => p.roles.includes('elevation')).map((p) => p.page),
    drainagePages: d.pages.filter((p) => p.roles.includes('drainage')).map((p) => p.page),
    selectedDrainage: !!selected?.roles.includes('drainage'),
    incomplete: d.truncated || d.pages.some((p) => p.status !== 'text'),
    tasks: [
      ...(distinct.length !== 1
        ? ['Resolve missing or conflicting roof pitch labels']
        : ['Confirm which roof faces the printed pitch applies to']),
      'Confirm roof-cover boundaries separately from drainage/structure',
      'Confirm scale and common datum from original dimensions and elevations',
      'Check gutter, flashing, penetration, fixing and labour scope; absence of text does not establish absence',
    ],
    commercialAuthorized: false as const,
  };
}
const point = (p: number[]) => ({ x: p[0], y: p[1] });
// Discard floating representation noise (1e-8 PDF point) in the candidate index only.
// Original coordinates are never changed or snapped.
const edgeKey = (a: number[], b: number[]) =>
  [a.map((x) => Math.round(x * 1e8)).join(','), b.map((x) => Math.round(x * 1e8)).join(',')]
    .sort()
    .join('|');
/** Shared endpoints, ignoring sub-1e-8-point floating noise in the index only. No proximity snapping. Scores are ordering heuristics, not probabilities. */
export function suggestRegions(d: PdfPaths) {
  const ps = d.paths,
    owners = new Map<string, number[]>(),
    adj = ps.map(() => new Set<number>());
  for (const [i, p] of ps.entries())
    for (let j = 0; j < p.ring.length; j++) {
      const k = edgeKey(p.ring[j], p.ring[(j + 1) % p.ring.length]);
      owners.set(k, [...(owners.get(k) ?? []), i]);
    }
  for (const ns of owners.values())
    if (ns.length === 2 && ns[0] !== ns[1]) {
      adj[ns[0]].add(ns[1]);
      adj[ns[1]].add(ns[0]);
    }
  const visited = new Set<number>(),
    groups: { indices: number[]; basis: 'shared-edge' | 'same-paint' | 'single' }[] = [];
  for (let i = 0; i < ps.length; i++) {
    if (visited.has(i)) continue;
    const stack = [i],
      indices: number[] = [];
    visited.add(i);
    while (stack.length) {
      const j = stack.pop()!;
      indices.push(j);
      for (const k of adj[j])
        if (!visited.has(k)) {
          visited.add(k);
          stack.push(k);
        }
    }
    groups.push({ indices, basis: indices.length > 1 ? 'shared-edge' : 'single' });
  }
  const colors = new Map<string, number[]>();
  ps.forEach((p, i) => {
    if (p.paint === 'fill') {
      const key = p.rgb.join(',');
      colors.set(key, [...(colors.get(key) ?? []), i]);
    }
  });
  for (const indices of colors.values())
    if (indices.length > 1 && indices.length <= 40) groups.push({ indices, basis: 'same-paint' });
  const seen = new Set<string>();
  const proposals = groups.flatMap((g) => {
    const ids = g.indices.map((i) => ps[i].id).sort();
    const key = ids.join(',');
    if (
      seen.has(key) ||
      ids.length > 40 ||
      g.indices.reduce((n, i) => n + ps[i].ring.length, 0) > 1200
    )
      return [];
    seen.add(key);
    const paths = g.indices.map((i) => ps[i]),
      sum = paths.reduce((n, p) => n + p.areaPoints2, 0),
      union = area(unionAll(paths.map((p) => fromRing(p.ring.map(point))))),
      overlap = Math.max(0, sum - union);
    const fraction = union / (d.width * d.height);
    const warnings = [
      'Roof semantics unverified',
      ...(paths.some((p) => p.appearanceUnresolved) ? ['Rendered visibility unresolved'] : []),
      ...(g.basis === 'same-paint' ? ['Shared paint is not shared construction scope'] : []),
      ...(overlap > Math.max(1e-6, sum * 1e-8) ? ['Overlapping candidates'] : []),
      ...(fraction > 0.8 ? ['Possible sheet border or background'] : []),
    ];
    const score =
      (g.basis === 'shared-edge' ? 3 : g.basis === 'same-paint' ? 1 : 0) +
      (paths.length > 1 ? 1 : 0) +
      Math.min(1, fraction * 5) -
      (overlap > Math.max(1e-6, sum * 1e-8) ? 5 : 0) -
      (fraction > 0.8 ? 4 : 0);
    return [{ ids, basis: g.basis, score, unionPoints2: union, overlapPoints2: overlap, warnings }];
  });
  return proposals
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.unionPoints2 - a.unionPoints2 ||
        a.ids.join(',').localeCompare(b.ids.join(',')),
    )
    .slice(0, 12);
}
/** Convert only an explicitly selected, nonoverlapping set to source-labelled planar cells. */
export function pdfPlanar(d: PdfPaths, raw: unknown): GeometryDocument {
  const s = parseSelection(d, raw),
    m = selectedPdf(d, s);
  if (m.projected === null) throw Error('Selected PDF paths overlap');
  const paths = s.ids.map((id) => pdfCandidates(d).find((p) => p.id === id)!);
  if (paths.reduce((n, p) => n + p.ring.length, 0) > 1200)
    throw Error('Selected PDF geometry exceeds reconstruction vertex limit');
  const k = m.metresPerPoint;
  const doc: GeometryDocument = {
    schemaVersion: 1,
    format: 'pdf',
    basis: 'planar-linework',
    sourceHash: d.sourceHash,
    engine: 'original PDF selected straight paths',
    units: 'conditional metres from confirmed printed scale',
    origin: [0, 0, 0],
    faces: paths.map((p) => ({
      id: p.id,
      sourceRefs: p.sourceSegments
        ? p.sourceSegments.map((ref) => `PDF:${d.sourceHash}:page-${d.page}:segment-${ref}`)
        : [`PDF:${d.sourceHash}:page-${d.page}:operator-${p.operator}`],
      outer: p.ring.map(([x, y]): Vec => [x * k, y * k, 0]),
      holes: [],
    })),
    inventory: { paths: d.candidateCount },
    layers: {},
    issues: [
      'PDF geometry candidate; visibility, boundary semantics, scale and completeness require review',
    ],
  };
  analyse(doc);
  return doc;
}
export function pdfPlaneKey(d: PdfPaths, s: PdfSelection) {
  const p = parseSelection(d, s);
  return JSON.stringify([d.page, p.denominator, p.ids, p.reference]);
}
export function savePdfPlanes(d: PdfPaths, s: PdfSelection, raw: unknown) {
  const doc = pdfPlanar(d, s),
    key = pdfPlaneKey(d, s);
  const r = parseReconstruction(doc, key, raw);
  reconstruct(doc, key, r);
  return r;
}
export function pdfMaterial(d: PdfPaths, s: PdfSelection, r: Reconstruction, waste: number) {
  if (!Number.isFinite(waste) || waste < 0 || waste > 100)
    throw Error('Invalid material allowance');
  const plan = pdfPlanar(d, s);
  const lifted = reconstruct(plan, pdfPlaneKey(d, s), r);
  const complete =
    lifted.selected === plan.faces.length &&
    lifted.conditionalSurface !== null &&
    !lifted.metrics.issues.includes('Non-manifold or ambiguous shared boundary');
  return {
    ...lifted,
    material: complete
      ? {
          grossSelectedSurface: lifted.conditionalSurface!,
          withAllowance: decimalPercentAllowance(lifted.conditionalSurface!, waste),
          orderReady: false as const,
        }
      : null,
  };
}
/** Unique reciprocal overlap matching. A merged or split face stays unmatched. */
function match(a: ReturnType<typeof fromRing>[], b: ReturnType<typeof fromRing>[]) {
  const scores = a.map((x) =>
    b.map((y) => {
      const i = area(intersect(x, y));
      return i / (area(x) + area(y) - i || 1);
    }),
  );
  return scores.map((row) => {
    const order = row
        .map((score, j) => ({ score, j }))
        .sort((x, y) => y.score - x.score || x.j - y.j),
      top = order[0];
    return top &&
      top.score >= 0.5 &&
      (!order[1] || top.score - order[1].score > 0.1) &&
      scores.filter((r) => r[top.j] >= 0.5).length === 1
      ? top
      : null;
  });
}
/** Same-source, different processing method corroboration. Explicit orientation/scale confirmation. */
export function compareNativeScan(
  d: PdfPaths,
  s: PdfSelection,
  plan: Plan,
  scan: Scan,
  calibration: Calibration,
  policy: unknown,
  confirmed: boolean,
) {
  if (
    !confirmed ||
    scan.sourceHash !== d.sourceHash ||
    scan.imageHash !== plan.hash ||
    plan.page !== d.page
  )
    throw Error('Confirm same original page, full image orientation and roof scope');
  const sel = selectedPdf(d, s);
  if (sel.projected === null) throw Error('Selected paths overlap');
  const x = plan.width / d.width,
    y = plan.height / d.height;
  if (
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    x <= 0 ||
    y <= 0 ||
    Math.abs(x - y) / Math.min(x, y) > 0.005
  )
    throw Error('Rendered page aspect ratio differs from original');
  const c = calibration.points;
  if (
    c.length !== 2 ||
    !c.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)) ||
    !Number.isFinite(calibration.metres) ||
    calibration.metres <= 0
  )
    throw Error('Calibration required');
  const distance = Math.hypot(c[0].x - c[1].x, c[0].y - c[1].y);
  if (distance < 10) throw Error('Calibration span too short');
  const scale = calibration.metres / distance,
    tol = parseRescanPolicy(policy).limitPercent;
  const nativeScale = sel.metresPerPoint / ((x + y) / 2);
  const scaleCheck = compareRescanValues(nativeScale, scale, 'm', tol);
  if (!scaleCheck.within)
    throw Error('Native printed scale and confirmed image calibration disagree');
  const paths = s.ids.map((id) => pdfCandidates(d).find((p) => p.id === id)!);
  const ar = paths.map((p) =>
    fromRing(p.ring.map(([u, v]) => ({ x: u * x, y: (d.height - v) * y }))),
  );
  const br = scan.geometry.faces.map((f) => fromRing(f.points));
  const matches = match(ar, br).map((m, i) => ({
    path: paths[i].id,
    face: m ? m.j + 1 : null,
    iou: m?.score ?? null,
    comparison: m
      ? compareRescanValues(
          paths[i].areaPoints2 * sel.metresPerPoint ** 2,
          area(br[m.j]) * scale ** 2,
          'm2',
          tol,
        )
      : null,
  }));
  return {
    sourceHash: d.sourceHash,
    page: d.page,
    requestId: scan.requestId,
    scaleCheck,
    matches,
    unmatchedScanFaces: br.map((_, i) => i + 1).filter((i) => !matches.some((m) => m.face === i)),
    independentSource: false as const,
    absoluteAccuracyVerified: false as const,
    commercialAuthorized: false as const,
  };
}
/** Compare distinct model revisions in the same explicitly confirmed world frame.
 * Geometric matches only; no claim of IFC identity, semantic completeness or approval. */
export function compareRevisions(
  before: GeometryDocument,
  after: GeometryDocument,
  policy: unknown,
  confirmed: boolean,
) {
  const a = analyse(before),
    b = analyse(after);
  if (
    !confirmed ||
    before.format !== after.format ||
    before.sourceHash === after.sourceHash ||
    !a.totals ||
    !b.totals
  )
    throw Error('Select distinct non-held revisions in the same coordinate frame and scope');
  const tol = parseRescanPolicy(policy).limitPercent;
  const delta = after.origin.map((v, i) => v - before.origin[i]) as Vec;
  const shape = (f: GeometryDocument['faces'][number], offset: Vec) =>
    fromRing(f.outer.map((v) => ({ x: v[0] + offset[0], y: v[1] + offset[1] })));
  const offset: Vec = [0, 0, 0];
  const ar = before.faces.map((f) => shape(f, offset)),
    br = after.faces.map((f) => shape(f, delta));
  const net = (f: GeometryDocument['faces'][number], off: Vec) =>
    subtract(
      shape(f, off),
      unionAll(
        f.holes.map((r) => fromRing(r.map((v) => ({ x: v[0] + off[0], y: v[1] + off[1] })))),
      ),
    );
  const matches = match(ar, br).map((m, i) => {
    const old = before.faces[i];
    if (!m) return { before: old.id, after: null, status: 'unmatched' as const, iou: null };
    const j = m.j,
      next = after.faces[j],
      am = a.faces[i],
      bm = b.faces[j];
    const surface = compareRescanValues(am.grossSurface, bm.grossSurface, 'm2', tol),
      netSurface = compareRescanValues(am.netSurface, bm.netSurface, 'm2', tol);
    const z = (f: typeof old, g: typeof am, v: Vec, off: Vec) =>
      f.outer[0][2] +
      off[2] +
      g.gx * (v[0] - f.outer[0][0] - off[0]) +
      g.gy * (v[1] - f.outer[0][1] - off[1]);
    const elevationDelta = Math.max(
      ...old.outer.map((v) => Math.abs(z(old, am, v, offset) - z(next, bm, v, delta))),
    );
    const n1 = net(old, offset),
      n2 = net(next, delta),
      nInt = area(intersect(n1, n2)),
      netIou = nInt / (area(n1) + area(n2) - nInt || 1);
    const changed =
      m.score < 1 - 1e-8 ||
      netIou < 1 - 1e-8 ||
      elevationDelta > 1e-6 ||
      Math.hypot(am.gx - bm.gx, am.gy - bm.gy) > 1e-8 ||
      !surface.within ||
      !netSurface.within;
    return {
      before: old.id,
      after: next.id,
      status: changed ? ('investigate' as const) : ('geometrically-matched' as const),
      iou: m.score,
      netIou,
      elevationDelta,
      surface,
      netSurface,
    };
  });
  return {
    beforeHash: before.sourceHash,
    afterHash: after.sourceHash,
    matches,
    unmatchedAfter: after.faces
      .filter((f) => !matches.some((m) => m.after === f.id))
      .map((f) => f.id),
    commercialAuthorized: false as const,
    absoluteAccuracyVerified: false as const,
  };
}
