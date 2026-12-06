/** Server-verified original PDF paths are proposals, not visible roof boundaries. */
import { signedArea, validateRing } from '../../takeoff/offcuts/core/math';
import { area, fromRing, intersect, unionAll } from '../../takeoff/offcuts/core/regions';
import { compareRescanValues, parseRescanPolicy } from '../quantities/rescan-math';
import { analyse, type GeometryDocument } from './core';
export type XY = [number, number];
export type PdfPath = {
  id: string;
  operator: number;
  paint: 'fill' | 'stroke';
  rgb: [number, number, number];
  ring: XY[];
  areaPoints2: number;
  appearanceUnresolved: boolean;
  sourceSegments?: string[];
  sourceGroup?: 'all' | 'solid' | 'dashed';
};
export type PdfPaths = {
  schemaVersion: 1;
  sourceHash: string;
  page: number;
  width: number;
  height: number;
  paths: PdfPath[];
  candidateCount: number;
  omitted: Record<string, number>;
  engine: string;
  truncated: boolean;
  topology?: {
    schemaVersion: 1;
    cells: PdfPath[];
    issues: string[];
    held: boolean;
    unclosed: boolean;
    segmentCount: number;
    lines: { ref: string; a: XY; b: XY; style: 'solid' | 'dashed' }[];
  };
};
export type PdfSelection = { ids: string[]; denominator: number; reference: string };
export type PdfEvidence = {
  planReview?: import('./roof-plan-review').PlanReviewReceipt;
  dossier3d?: import('./dossier-reconstruction').DossierRoofReceipt;
  document: PdfPaths;
  selection?: PdfSelection;
  reconstruction?: import('./reconstruct').Reconstruction;
  review?: { note: string; at: string };
};
const obj = (x: unknown) => {
  if (!x || typeof x !== 'object' || Array.isArray(x)) throw Error('Invalid PDF evidence');
  return x as Record<string, unknown>;
};
const n = (x: unknown, min: number, max: number) => {
  if (typeof x !== 'number' || !Number.isFinite(x) || x < min || x > max)
    throw Error('Invalid PDF evidence number');
  return x;
};
const arr = (x: unknown, max: number, min = 0) => {
  if (!Array.isArray(x) || x.length < min || x.length > max)
    throw Error('Invalid PDF evidence list');
  return x as unknown[];
};
const xy = (p: XY) => ({ x: p[0], y: p[1] });
export function parsePdfPaths(raw: unknown, hash: string, page: number): PdfPaths {
  const r = obj(raw);
  if (
    r.schemaVersion !== 1 ||
    r.sourceHash !== hash ||
    !/^[0-9a-f]{64}$/.test(hash) ||
    r.page !== page ||
    !Number.isSafeInteger(page) ||
    page < 1
  )
    throw Error('PDF path result not bound to original selected page');
  const width = n(r.width, 1, 20000),
    height = n(r.height, 1, 20000);
  const used = new Set<string>();
  const paths = arr(r.paths, 100).map((v) => {
    const p = obj(v),
      operator = n(p.operator, 0, 100000);
    if (
      !Number.isInteger(operator) ||
      p.id !== `path-${operator}` ||
      used.has(p.id) ||
      (p.paint !== 'fill' && p.paint !== 'stroke') ||
      typeof p.appearanceUnresolved !== 'boolean'
    )
      throw Error('Invalid path identity');
    used.add(p.id);
    const rgb = arr(p.rgb, 3, 3).map((v) => n(v, 0, 1)) as PdfPath['rgb'];
    const ring = arr(p.ring, 300, 3).map((v) => {
      const a = arr(v, 2, 2);
      return [n(a[0], 0, width), n(a[1], 0, height)] as XY;
    });
    if (validateRing(ring.map(xy))) throw Error('Invalid PDF polygon');
    const a = Math.abs(signedArea(ring.map(xy)));
    if (Math.abs(a - n(p.areaPoints2, 0, width * height)) > Math.max(1e-6, a * 1e-8))
      throw Error('PDF path area mismatch');
    return {
      id: p.id,
      operator,
      paint: p.paint,
      rgb,
      ring,
      areaPoints2: a,
      appearanceUnresolved: p.appearanceUnresolved,
    } as PdfPath;
  });
  if (paths.reduce((s, p) => s + p.ring.length, 0) > 12000) throw Error('PDF path vertex limit');
  const candidateCount = n(r.candidateCount, paths.length, 5000);
  if (!Number.isInteger(candidateCount) || r.truncated !== candidateCount > paths.length)
    throw Error('Invalid path inventory');
  const omitted: Record<string, number> = {};
  for (const [k, v] of Object.entries(obj(r.omitted))) {
    if (
      ![
        'clipping',
        'externalGraphicsState',
        'formOrImageOmitted',
        'unsupportedOrOpenPaint',
      ].includes(k) ||
      !Number.isInteger(v)
    )
      throw Error('Invalid omission inventory');
    omitted[k] = n(v, 0, 100000);
  }
  let topology: PdfPaths['topology'];
  if (r.topology !== undefined) {
    const t = obj(r.topology);
    if (t.schemaVersion !== 1 || typeof t.held !== 'boolean' || typeof t.unclosed !== 'boolean')
      throw Error('Invalid topology result');
    const cellIds = new Set<string>();
    const cells = arr(t.cells, 80).map((v): PdfPath => {
      const c = obj(v);
      if (typeof c.id !== 'string' || !/^cell-[1-9][0-9]*$/.test(c.id) || cellIds.has(c.id))
        throw Error('Invalid cell identity');
      cellIds.add(c.id);
      const ring = arr(c.ring, 300, 3).map((v) => {
        const a = arr(v, 2, 2);
        return [n(a[0], 0, width), n(a[1], 0, height)] as XY;
      });
      if (validateRing(ring.map(xy))) throw Error('Invalid cell polygon');
      const a = Math.abs(signedArea(ring.map(xy)));
      if (Math.abs(a - n(c.areaPoints2, 0, width * height)) > Math.max(1e-6, a * 1e-8))
        throw Error('Cell area mismatch');
      if (c.sourceGroup !== 'all' && c.sourceGroup !== 'solid' && c.sourceGroup !== 'dashed')
        throw Error('Invalid cell source group');
      const sourceGroup = c.sourceGroup;
      const sourceSegments = arr(c.sourceSegments, 300, 1).map((v) => {
        if (typeof v !== 'string' || !/^\d{1,6}:\d{1,6}:\d{1,6}$/.test(v))
          throw Error('Invalid source segment');
        return v;
      });
      return {
        id: c.id,
        operator: Number(sourceSegments[0].split(':')[0]),
        paint: 'stroke' as const,
        rgb: [0, 0, 0] as PdfPath['rgb'],
        ring,
        areaPoints2: a,
        appearanceUnresolved: t.held as boolean,
        sourceSegments,
        sourceGroup,
      };
    });
    if (cells.reduce((sum, c) => sum + c.ring.length, 0) > 1200) throw Error('Cell vertex limit');
    const segmentCount = n(t.segmentCount, 0, 3000);
    if (!Number.isInteger(segmentCount)) throw Error('Invalid segment count');
    const refs = new Set<string>();
    const lines = arr(t.lines, 3000).map(
      (v): NonNullable<PdfPaths['topology']>['lines'][number] => {
        const l = obj(v);
        if (
          typeof l.ref !== 'string' ||
          !/^\d{1,6}:\d{1,6}:\d{1,6}$/.test(l.ref) ||
          refs.has(l.ref)
        )
          throw Error('Invalid line identity');
        refs.add(l.ref);
        const pt = (v: unknown): XY => {
          const a = arr(v, 2, 2);
          return [n(a[0], 0, width), n(a[1], 0, height)];
        };
        const a = pt(l.a),
          b = pt(l.b);
        if (a[0] === b[0] && a[1] === b[1]) throw Error('Degenerate source line');
        if (l.style !== 'solid' && l.style !== 'dashed') throw Error('Invalid line style');
        return { ref: l.ref, a, b, style: l.style };
      },
    );
    if (
      lines.length !== segmentCount ||
      cells.some((c) =>
        c.sourceSegments!.some(
          (r) =>
            !refs.has(r) ||
            (c.sourceGroup !== 'all' && lines.find((l) => l.ref === r)?.style !== c.sourceGroup),
        ),
      )
    )
      throw Error('Incomplete cell source inventory');
    topology = {
      schemaVersion: 1,
      cells,
      segmentCount,
      lines,
      held: t.held,
      unclosed: t.unclosed,
      issues: arr(t.issues, 100).map((v) => {
        if (typeof v !== 'string' || v.length > 500) throw Error('Invalid topology issue');
        return v;
      }),
    };
  }
  return {
    schemaVersion: 1,
    sourceHash: hash,
    page,
    width,
    height,
    paths,
    candidateCount,
    omitted,
    ...(topology ? { topology } : {}),
    engine: 'pypdf top-level straight paint paths',
    truncated: r.truncated as boolean,
  };
}
export const pdfCandidates = (d: PdfPaths) => [...d.paths, ...(d.topology?.cells ?? [])];
export function parseSelection(d: PdfPaths, raw: unknown): PdfSelection {
  const r = obj(raw);
  const ids = arr(r.ids, 40, 1).map((id) => {
    if (typeof id !== 'string' || !pdfCandidates(d).some((p) => p.id === id))
      throw Error('Unknown path');
    return id;
  });
  if (
    new Set(ids).size !== ids.length ||
    typeof r.reference !== 'string' ||
    !r.reference.trim() ||
    r.reference.length > 500 ||
    /[\u0000-\u001f]/.test(r.reference)
  )
    throw Error('Provide a scale and selection reference');
  return { ids, denominator: n(r.denominator, 1, 100000), reference: r.reference.trim() };
}
export function selectedPdf(d: PdfPaths, raw: unknown) {
  const s = parseSelection(d, raw),
    factor = (s.denominator * 0.0254) / 72;
  const paths = s.ids.map((id) => pdfCandidates(d).find((p) => p.id === id)!);
  const regions = paths.map((p) => fromRing(p.ring.map(xy)));
  const sum = paths.reduce((a, p) => a + p.areaPoints2, 0),
    union = area(unionAll(regions));
  return {
    rows: paths.map((p) => ({
      id: p.id,
      projected: p.areaPoints2 * factor * factor,
      appearanceUnresolved: p.appearanceUnresolved,
    })),
    projected: Math.max(0, sum - union) > Math.max(1e-6, sum * 1e-8) ? null : sum * factor * factor,
    unionProjected: union * factor * factor,
    overlapProjected: Math.max(0, sum - union) * factor * factor,
    metresPerPoint: factor,
    absoluteAccuracyVerified: false as const,
    commercialAuthorized: false as const,
  };
}
/** Rigid XY registration: user gives two corresponding points in source PDF points and model local metres.
 * No scale fitting, reflection or best-fit automation; mismatched baseline held. */
export function compareRegistered(
  d: GeometryDocument,
  p: PdfPaths,
  s: PdfSelection,
  anchors: { pdf: [XY, XY]; model: [XY, XY] },
  policy: unknown,
  sameScope: boolean,
) {
  if (!sameScope || d.basis || !analyse(d).totals)
    throw Error('Confirm matching source revision and roof-face scope on a non-held model first');
  const selection = selectedPdf(p, s);
  if (selection.projected === null) throw Error('Selected PDF paths overlap');
  const factor = selection.metresPerPoint;
  const valid = (v: XY) => Array.isArray(v) && v.length === 2 && v.every(Number.isFinite);
  if (
    !anchors ||
    !Array.isArray(anchors.pdf) ||
    anchors.pdf.length !== 2 ||
    !Array.isArray(anchors.model) ||
    anchors.model.length !== 2 ||
    ![...anchors.pdf, ...anchors.model].every(valid)
  )
    throw Error('Provide two corresponding control points');
  const [a, b] = anchors.pdf,
    [c, e] = anchors.model;
  if ([a, b].some((v) => v[0] < 0 || v[0] > p.width || v[1] < 0 || v[1] > p.height))
    throw Error('PDF control point outside source page');
  const pl = Math.hypot(b[0] - a[0], b[1] - a[1]) * factor,
    ml = Math.hypot(e[0] - c[0], e[1] - c[1]);
  const tol = parseRescanPolicy(policy);
  if (pl < 0.1 || ml < 0.1 || !compareRescanValues(pl, ml, 'm', tol.limitPercent).within)
    throw Error('Control span disagrees with stated scale');
  const angle = Math.atan2(e[1] - c[1], e[0] - c[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]);
  const map = (v: XY) => {
    const x = (v[0] - a[0]) * factor,
      y = (v[1] - a[1]) * factor;
    return {
      x: c[0] + x * Math.cos(angle) - y * Math.sin(angle),
      y: c[1] + x * Math.sin(angle) + y * Math.cos(angle),
    };
  };
  const paths = s.ids.map((id) => pdfCandidates(p).find((v) => v.id === id)!);
  const pr = paths.map((v) => fromRing(v.ring.map(map))),
    mr = d.faces.map((f) => fromRing(f.outer.map((v) => ({ x: v[0], y: v[1] }))));
  const scores = mr.map((m) =>
    pr.map((r) => {
      const i = area(intersect(m, r));
      return i / (area(m) + area(r) - i || 1);
    }),
  );
  const matches = d.faces.map((f, i) => {
    const ranked = scores[i].map((score, j) => ({ score, j })).sort((x, y) => y.score - x.score);
    const top = ranked[0];
    const unique =
      top &&
      top.score >= 0.5 &&
      (!ranked[1] || top.score - ranked[1].score > 0.1) &&
      scores.filter((row) => row[top.j] >= 0.5).length === 1;
    return {
      face: f.id,
      path: unique ? paths[top.j].id : null,
      iou: unique ? top.score : null,
      areaComparison: unique
        ? compareRescanValues(area(mr[i]), area(pr[top.j]), 'm2', tol.limitPercent)
        : null,
    };
  });
  return {
    matches,
    unmatchedPaths: paths.filter((v) => !matches.some((m) => m.path === v.id)).map((v) => v.id),
    controlSpan: { pdfMetres: pl, modelMetres: ml },
    absoluteAccuracyVerified: false as const,
    commercialAuthorized: false as const,
  };
}
