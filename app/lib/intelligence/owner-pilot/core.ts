/** Isolated owner pilot: candidate geometry, never canonical takeoff or pricing. */
import { signedArea, validateRing } from '../../takeoff/offcuts/core/math';
import { area, fromRing, unionAll, intersect } from '../../takeoff/offcuts/core/regions';
import { calibratedArea, calibratedLength } from '../../takeoff/calibration';
import { decimalPercentAllowance } from '../../pricing/decimal-quantity';
import {
  compareRescanValues,
  parseRescanPolicy,
  type RescanPolicy,
} from '../quantities/rescan-math';
import type { StructuredState } from '../structured-geometry/core';
import { parseMemory, type MemoryRecord } from '../contracts/memory';
export type Point = { x: number; y: number };
export const kinds = ['ridge', 'hip', 'valley', 'barge', 'gutter', 'uncertain'] as const;
export type Kind = (typeof kinds)[number];
export type Geometry = {
  faces: { name: string; points: Point[]; pitch: number | null }[];
  edges: { kind: Kind; points: Point[] }[];
  notes: string[];
  dimension: { points: Point[]; metres: number; label: string } | null;
};
export type Scan = {
  requestId: string;
  model: string;
  at: string;
  sourceHash: string;
  imageHash: string;
  ruleVersions: string[];
  geometry: Geometry;
  usage: { input: number; output: number } | null;
};
export type Attempt = {
  id: string;
  started: string;
  state: 'running' | 'completed' | 'failed' | 'unknown';
  message?: string;
  scan?: Scan;
  receipt?: {
    requestId: string;
    model: string;
    usage: { input: number; output: number } | null;
    rawOutput: string | null;
  };
};
export type Source = { name: string; bytes: number; hash: string; kind?: 'image' }; // Image source is the retained, calibrated PNG (JPEG may be normalized before upload).
export type Plan = { page: number; bytes: number; hash: string; width: number; height: number };
export type Calibration = { points: Point[]; metres: number };
export type State = {
  scanRouting?: import('../structured-geometry/scan-routing').ScanRouting;
  pdfNativePage?: number;
  pdfEvidenceHistory?: import('../structured-geometry/pdf-evidence').PdfEvidence[];
  roofCostReview?: import('../roofing/native-cost-contract').CostReview;
  roofCostReviewHistory?: import('../roofing/native-cost-contract').CostReview[];
  roofDefaultsOrigin?: import('./company-defaults').DefaultsOrigin;
  roofScopeHistory?: import('../roofing/requirements').ScopeDecision[];
  dossier?: import('../structured-geometry/roof-recognition').Dossier;
  pdfEvidence?: import('../structured-geometry/pdf-evidence').PdfEvidence;
  structured?: StructuredState;
  title: string;
  scope: string;
  source: Source | null;
  plan: Plan | null;
  attempts: Attempt[];
  calibration: Calibration | null;
  policy: RescanPolicy;
  waste: number;
  reviewNote: string;
  reviewedAt: string | null;
};
export const MAX_PDF = 50 * 1024 * 1024,
  MAX_PNG = 12 * 1024 * 1024,
  MAX_ATTEMPTS = 4,
  MAX_SCANS = 2;
export const initialState = (title: string, scope: string): State => ({
  title: boundedText(title, 120),
  scope: boundedText(scope, 4000),
  source: null,
  plan: null,
  attempts: [],
  calibration: null,
  policy: parseRescanPolicy(),
  waste: 0,
  reviewNote: '',
  reviewedAt: null,
});
export function boundedText(x: unknown, max: number, empty = false): string {
  if (typeof x !== 'string' || x.length > max || (!empty && !x.trim()) || /\u0000/.test(x))
    throw Error('Check the text length.');
  return x.trim();
}
export function num(x: unknown, min: number, max: number): number {
  if (typeof x !== 'number' || !Number.isFinite(x) || x < min || x > max)
    throw Error('Number outside supported range.');
  return x;
}
const obj = (x: unknown) => {
  if (!x || typeof x !== 'object' || Array.isArray(x)) throw Error('Invalid object');
  return x as Record<string, unknown>;
};
const list = (x: unknown, max: number) => {
  if (!Array.isArray(x) || x.length > max) throw Error('Invalid list');
  return x as unknown[];
};
export function points(x: unknown, w: number, h: number, min: number, max: number): Point[] {
  const p = list(x, max).map((v) => {
    const r = obj(v);
    return { x: num(r.x, 0, w), y: num(r.y, 0, h) };
  });
  if (p.length < min) throw Error('Too few points');
  return p;
}
export function parseGeometry(raw: unknown, w: number, h: number): Geometry {
  const r = obj(raw);
  const faces = list(r.faces, 24).map((v) => {
    const f = obj(v),
      p = points(f.points, w, h, 3, 80);
    if (validateRing(p)) throw Error('Invalid roof polygon');
    return {
      name: boundedText(f.name, 100),
      points: p,
      pitch: f.pitch === null ? null : num(f.pitch, 0, 75),
    };
  });
  if (!faces.length) throw Error('No roof faces identified');
  // Native Boolean geometry rejects overlapping faces; no double-counting.
  const regions = faces.map((f) => fromRing(f.points));
  const sum = faces.reduce((n, f) => n + Math.abs(signedArea(f.points)), 0);
  if (Math.abs(sum - area(unionAll(regions))) > Math.max(1e-5, sum * 1e-8))
    throw Error('Roof face polygons overlap');
  const edges = list(r.edges, 160).map((v) => {
    const e = obj(v);
    if (!kinds.includes(e.kind as Kind)) throw Error('Unknown edge category');
    const p = points(e.points, w, h, 2, 2);
    if (Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) < 1) throw Error('Degenerate edge');
    return { kind: e.kind as Kind, points: p };
  });
  const keys = new Set<string>();
  for (const e of edges) {
    const k = e.points
      .map((p) => `${p.x},${p.y}`)
      .sort()
      .join(':');
    if (keys.has(k)) throw Error('Duplicate edge');
    keys.add(k);
  }
  let dimension: Geometry['dimension'] = null;
  if (r.dimension !== null) {
    const d = obj(r.dimension);
    const p = points(d.points, w, h, 2, 2);
    if (Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) < 10) throw Error('Dimension span too short');
    dimension = {
      points: p,
      metres: num(d.metres, 0.001, 10000),
      label: boundedText(d.label, 120),
    };
  }
  return { faces, edges, dimension, notes: list(r.notes, 20).map((n) => boundedText(n, 500)) };
}
export function parseCalibration(raw: unknown, plan: Plan): Calibration {
  const r = obj(raw),
    p = points(r.points, plan.width, plan.height, 2, 2);
  if (Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) < 10)
    throw Error('Select two well separated endpoints.');
  return { points: p, metres: num(r.metres, 0.001, 10000) };
}
export function scans(s: State): Scan[] {
  return s.attempts.flatMap((a) => (a.state === 'completed' && a.scan ? [a.scan] : []));
}
export function canStart(s: State) {
  return (
    !!s.source &&
    !!s.plan &&
    !s.attempts.some((a) => a.state === 'running') &&
    s.attempts.length < MAX_ATTEMPTS &&
    scans(s).length < MAX_SCANS
  );
}
export function measure(g: Geometry, c: Calibration) {
  const scale = c.metres / Math.hypot(c.points[0].x - c.points[1].x, c.points[0].y - c.points[1].y);
  const faces = g.faces.map((f) => {
    const plan = calibratedArea(Math.abs(signedArea(f.points)), scale);
    return {
      name: f.name,
      plan,
      surface: f.pitch === null ? null : plan / Math.cos((f.pitch * Math.PI) / 180),
    };
  });
  const surface = faces.every((f) => f.surface !== null)
    ? faces.reduce((s, f) => s + f.surface!, 0)
    : null;
  const lengths = kinds.map((kind) => {
    const rows = g.edges.filter((e) => e.kind === kind);
    return {
      kind,
      count: rows.length,
      projected: rows.length
        ? rows.reduce(
            (s, e) =>
              s +
              calibratedLength(
                Math.hypot(e.points[0].x - e.points[1].x, e.points[0].y - e.points[1].y),
                scale,
              ),
            0,
          )
        : null,
    };
  });
  return { scale, faces, plan: faces.reduce((s, f) => s + f.plan, 0), surface, lengths };
}
export function report(s: State) {
  const ss = scans(s);
  if (!s.calibration || !ss.length) return null;
  const a = measure(ss[0].geometry, s.calibration),
    b = ss[1] ? measure(ss[1].geometry, s.calibration) : null;
  const rows: {
    label: string;
    a: number | null;
    b: number | null;
    difference: number | null;
    within: boolean | null;
  }[] = [];
  function add(label: string, x: number | null, y: number | null, unit: 'm' | 'm2' | 'each') {
    const d =
      x !== null && y !== null ? compareRescanValues(x, y, unit, s.policy.limitPercent) : null;
    rows.push({ label, a: x, b: y, difference: d?.percent ?? null, within: d?.within ?? null });
  }
  add('Projected roof area (m²)', a.plan, b?.plan ?? null, 'm2');
  add('Conditional gross pitched area (m²)', a.surface, b?.surface ?? null, 'm2');
  add('Roof face count', a.faces.length, b?.faces.length ?? null, 'each');
  if (b) {
    const other = ss[1].geometry.faces.map((f) => fromRing(f.points));
    const taken = new Set<number>();
    ss[0].geometry.faces.forEach((f, i) => {
      const region = fromRing(f.points),
        scores = other
          .map((r, j) => ({
            j,
            score: area(intersect(region, r)) / Math.max(area(region), area(r)),
          }))
          .filter((x) => !taken.has(x.j))
          .sort((x, y) => y.score - x.score);
      const match = scores[0];
      const j = match && match.score >= 0.5 ? match.j : -1;
      if (j >= 0) taken.add(j);
      add(
        `Face ${i + 1} projected area (m²)`,
        a.faces[i].plan,
        j >= 0 ? b.faces[j].plan : null,
        'm2',
      );
    });
  }
  for (const e of a.lengths) {
    const other = b?.lengths.find((v) => v.kind === e.kind);
    add(`${e.kind} count`, e.count, other?.count ?? null, 'each');
    add(`${e.kind} projected length (m)`, e.projected, other?.projected ?? null, 'm');
  }
  return {
    a,
    b,
    rows,
    material: a.surface === null ? null : decimalPercentAllowance(a.surface, s.waste),
    absoluteAccuracyVerified: false,
    commercialAuthorized: false,
  };
}
export function effectiveRules(records: MemoryRecord[]): MemoryRecord[] {
  const bySubject = new Map<string, MemoryRecord>();
  for (const r of [...records].sort((a, b) =>
    a.scope.kind === b.scope.kind
      ? a.approval!.atMs - b.approval!.atMs || a.id.localeCompare(b.id)
      : a.scope.kind === 'company'
        ? -1
        : 1,
  )) {
    bySubject.set(r.subject.trim().normalize('NFKC').toLowerCase(), r);
  }
  return [...bySubject.values()].sort((a, b) => a.id.localeCompare(b.id));
}
/** Relevance-ranked rule selector so companies can accumulate 100+ rules without hitting prompt walls. */
export function selectRelevantRules(
  records: MemoryRecord[],
  contextText: string,
  maxChars = 14000,
  maxCount = 30,
): MemoryRecord[] {
  const active = effectiveRules(records);
  if (
    active.length <= maxCount &&
    active.reduce((sum, r) => sum + r.content.length, 0) <= maxChars
  ) {
    return active;
  }
  const tokenize = (s: string) =>
    new Set(
      s
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .split(' ')
        .filter((w) => w.length >= 3),
    );
  const ctxTokens = tokenize(contextText);
  const scored = active.map((r) => {
    const tagMatch = r.subject.match(/\[([^\]]+)\]/);
    const explicitTags = tagMatch
      ? tagMatch[1]
          .split(/[,|/]/)
          .map((t) => t.trim().toLowerCase())
          .filter(Boolean)
      : [];
    const ruleTokens = tokenize(`${r.subject} ${r.content}`);
    let overlap = 0;
    for (const w of ruleTokens) {
      if (ctxTokens.has(w)) overlap += 1;
    }
    const tagHits = explicitTags.filter((t) =>
      [...tokenize(t)].some((w) => ctxTokens.has(w)),
    ).length;
    const isGeneral = explicitTags.length === 0;
    const score =
      tagHits * 10 + overlap * 2 + (isGeneral ? 3 : 0) + (r.scope.kind === 'company' ? 1 : 0);
    return { record: r, score, at: r.approval?.atMs ?? 0 };
  });
  scored.sort((a, b) => b.score - a.score || b.at - a.at || a.record.id.localeCompare(b.record.id));
  const chosen: MemoryRecord[] = [];
  let chars = 0;
  for (const item of scored) {
    if (chosen.length >= maxCount) break;
    if (chars + item.record.content.length > maxChars && chosen.length > 0) continue;
    chosen.push(item.record);
    chars += item.record.content.length;
  }
  return chosen.sort((a, b) => a.id.localeCompare(b.id));
}
export function makeRule(
  companyId: string,
  actorId: string,
  ruleId: string,
  subject: string,
  content: string,
  scope: 'company' | 'user',
  now: number,
): MemoryRecord {
  return parseMemory({
    id: ruleId,
    scope:
      scope === 'company'
        ? { kind: 'company', companyId }
        : { kind: 'user', companyId, userId: actorId },
    kind: 'rule',
    subject: boundedText(subject, 200),
    content: boundedText(content, 4000),
    sourceIds: [ruleId],
    version: 1,
    state: 'active',
    approval: { actorId, version: 1, atMs: now },
  });
}
export const geometrySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['faces', 'edges', 'notes', 'dimension'],
  properties: {
    faces: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'points', 'pitch'],
        properties: {
          name: { type: 'string' },
          points: { type: 'array', items: { $ref: '#/$defs/point' } },
          pitch: { type: ['number', 'null'] },
        },
      },
    },
    edges: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['kind', 'points'],
        properties: {
          kind: { type: 'string', enum: [...kinds] },
          points: { type: 'array', items: { $ref: '#/$defs/point' } },
        },
      },
    },
    notes: { type: 'array', items: { type: 'string' } },
    dimension: {
      anyOf: [
        { type: 'null' },
        {
          type: 'object',
          additionalProperties: false,
          required: ['points', 'metres', 'label'],
          properties: {
            points: { type: 'array', items: { $ref: '#/$defs/point' } },
            metres: { type: 'number' },
            label: { type: 'string' },
          },
        },
      ],
    },
  },
  $defs: {
    point: {
      type: 'object',
      additionalProperties: false,
      required: ['x', 'y'],
      properties: { x: { type: 'number' }, y: { type: 'number' } },
    },
  },
};
