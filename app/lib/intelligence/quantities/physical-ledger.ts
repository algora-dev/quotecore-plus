/** B363A: server-side, detached review records only. No database or approval.
 * Trusted host supplies scope, expected drawing binding and previous head.
 * Hashes detect change; they are not authentication or field verification. */
import {
  reconstructDimensionGeometry,
  type Binding,
  type ReconstructionInput,
  type Result,
} from '../../takeoff/dimensionGeometry';
import { parseScope, sameScope, type JobScope } from '../contracts/evidence';
import { ensure, id, text, hash, finite, choice, unique, record } from '../contracts/validation';
import { canonicalJson, digest } from '../policy/approval';

export type Basis =
  | 'projected-area'
  | 'gross-surface'
  | 'net-surface'
  | 'known-opening-surface'
  | 'complete-opening-surface'
  | 'projected-length'
  | 'physical-length'
  | 'pitch'
  | 'opening-count';
export type Unit = 'm2' | 'm' | 'deg' | 'each';
export type QuantityRow = {
  id: string;
  basis: Basis;
  unit: Unit;
  value: number | null;
  state: 'candidate' | 'partial' | 'unknown';
  slope: 'projected' | 'included' | 'not-applicable';
  features: string[];
};
/** Raw external scan/manual observations are retained, never implicitly promoted to constraints. */
export type RawReading = {
  id: string;
  sourceId: string;
  locator: string;
  method: 'digital-scan' | 'manual' | 'ocr' | 'vector';
  original: string;
  value: number | null;
  unit: 'px' | 'mm' | 'm' | 'm2' | 'deg' | 'each';
  basis: 'image' | 'projected' | 'actual' | 'unspecified';
  calibrationRef: string | null;
};
export type MeasurementRevision = {
  schemaVersion: 1;
  scope: JobScope;
  revision: number;
  prior: string | null;
  reason: string;
  binding: Binding;
  input: ReconstructionInput;
  rawReadings: RawReading[];
  geometry: Result;
  rows: QuantityRow[];
  quantityApproved: false;
  writeAuthorized: false;
  fingerprint: string;
};
export type PhysicalLedger = { scope: JobScope; revisions: MeasurementRevision[]; head: string };
// The input boundary accepts JSON only. Native results can have undefined optional
// properties (e.g. finding.detail); omit those exactly as JSON persistence would.
function cloneJson<T>(v: T): T {
  const encoded = canonicalJson(v);
  ensure(encoded.length <= 1_000_000, 'ledger payload size');
  return JSON.parse(encoded) as T;
}
function nativeJson<T>(v: T): T {
  return cloneJson(JSON.parse(JSON.stringify(v)) as T);
}
function freeze<T>(v: T): T {
  if (v && typeof v === 'object') {
    for (const child of Object.values(v)) freeze(child);
    Object.freeze(v);
  }
  return v;
}
function rowsFor(g: Result, input: ReconstructionInput): QuantityRow[] {
  const rows: QuantityRow[] = [];
  const add = (
    id: string,
    basis: Basis,
    unit: Unit,
    value: number | null,
    slope: QuantityRow['slope'],
    features: string[],
    partial = false,
  ) => {
    if (value !== null) finite(value, id, 0, 1e12);
    rows.push({
      id,
      basis,
      unit,
      value,
      state: value === null ? 'unknown' : partial ? 'partial' : 'candidate',
      slope,
      features: [...features],
    });
  };
  const all = g.faces.length
    ? g.faces.map((f) => 'face:' + f.id)
    : input.footprints.map((f) => 'footprint:' + f.id);
  const t = g.state === 'held' ? null : g.totals;
  add('roof:projection', 'projected-area', 'm2', t?.planM2 ?? null, 'projected', all);
  add('roof:gross', 'gross-surface', 'm2', t?.grossM2 ?? null, 'included', all);
  add('roof:net', 'net-surface', 'm2', t?.netM2 ?? null, 'included', all);
  add(
    'roof:known-openings',
    'known-opening-surface',
    'm2',
    t?.openingM2 ?? null,
    'included',
    all,
    t?.netM2 == null,
  );
  add(
    'roof:all-openings',
    'complete-opening-surface',
    'm2',
    t?.netM2 == null ? null : t.openingM2,
    'included',
    all,
  );
  add(
    'roof:opening-count',
    'opening-count',
    'each',
    t?.openingCount ?? null,
    'not-applicable',
    all,
  );
  add(
    'roof:opening-perimeter',
    'physical-length',
    'm',
    t?.openingPerimeterM ?? null,
    'included',
    all,
  );
  if (g.state === 'roof_candidate') {
    for (const f of g.faces) {
      const key = 'face:' + f.id,
        features = [key];
      add(key + ':projection', 'projected-area', 'm2', f.planM2, 'projected', features);
      add(key + ':gross', 'gross-surface', 'm2', f.grossM2, 'included', features);
      add(key + ':net', 'net-surface', 'm2', f.netM2, 'included', features);
      add(key + ':pitch', 'pitch', 'deg', f.pitchDeg, 'not-applicable', features);
    }
    for (const e of g.edges) {
      const key = 'edge:' + e.id,
        features = [key];
      add(
        key + ':projection',
        'projected-length',
        'm',
        Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y),
        'projected',
        features,
      );
      add(key + ':physical', 'physical-length', 'm', e.lengthM, 'included', features);
    }
    for (const kind of [
      'perimeter',
      'ridge',
      'hip',
      'valley',
      'coplanar',
      'unclassified',
    ] as const) {
      const group = g.edges.filter((e) => e.kind === kind);
      const partial =
        kind !== 'perimeter' &&
        kind !== 'unclassified' &&
        g.edges.some((e) => e.kind === 'unclassified');
      add(
        'edges:' + kind + ':physical',
        'physical-length',
        'm',
        g.totals!.edgeM![kind],
        'included',
        group.map((e) => 'edge:' + e.id),
        partial,
      );
    }
  }
  unique(rows, (r) => r.id, 'quantity IDs');
  return rows;
}
function validateReadings(raw: RawReading[], binding: Binding) {
  ensure(Array.isArray(raw) && raw.length <= 1000, 'raw readings');
  unique(raw, (r) => id(r.id, 'raw reading ID'), 'raw IDs');
  for (const r of raw) {
    record(r, 'raw reading', [
      'id',
      'sourceId',
      'locator',
      'method',
      'original',
      'value',
      'unit',
      'basis',
      'calibrationRef',
    ]);
    ensure(
      binding.sources.some((s) => s.id === r.sourceId),
      'raw source',
    );
    text(r.locator, 'locator', 256);
    text(r.original, 'raw original', 512);
    choice(r.method, 'raw method', ['digital-scan', 'manual', 'ocr', 'vector']);
    choice(r.unit, 'raw unit', ['px', 'mm', 'm', 'm2', 'deg', 'each']);
    choice(r.basis, 'raw basis', ['image', 'projected', 'actual', 'unspecified']);
    if (r.value !== null) finite(r.value, 'raw value', 0, 1e12);
    if (r.calibrationRef !== null) text(r.calibrationRef, 'calibration reference', 256);
    ensure((r.unit === 'px') === (r.basis === 'image'), 'pixel basis');
  }
}
function build(
  scope: JobScope,
  revision: number,
  prior: string | null,
  reason: string,
  binding: Binding,
  input: ReconstructionInput,
  rawReadings: RawReading[],
): MeasurementRevision {
  const s = parseScope(scope),
    b = cloneJson(binding),
    i = cloneJson(input),
    raw = cloneJson(rawReadings);
  text(reason, 'revision reason', 1000);
  validateReadings(raw, b);
  const geometry = nativeJson(reconstructDimensionGeometry(b, i));
  const record: Omit<MeasurementRevision, 'fingerprint'> = {
    schemaVersion: 1,
    scope: s,
    revision,
    prior,
    reason,
    binding: b,
    input: i,
    rawReadings: raw,
    geometry,
    rows: rowsFor(geometry, i),
    quantityApproved: false,
    writeAuthorized: false,
  };
  return freeze({ ...record, fingerprint: digest(record) });
}
/** Verify detached chain against externally held head; cannot detect rollback if
 * host supplies the rolled-back head too. Persistence/CAS is a later gate. */
export function verifyPhysicalLedger(
  ledger: PhysicalLedger,
  scope: JobScope,
  trustedHead: string,
): void {
  const s = parseScope(scope);
  hash(trustedHead, 'trusted head');
  ensure(sameScope(s, parseScope(ledger.scope)), 'ledger scope');
  ensure(
    Array.isArray(ledger.revisions) &&
      ledger.revisions.length > 0 &&
      ledger.revisions.length <= 100,
    'revision history',
  );
  let prior: string | null = null;
  for (const [index, r] of ledger.revisions.entries()) {
    ensure(
      r.schemaVersion === 1 &&
        sameScope(s, parseScope(r.scope)) &&
        r.revision === index + 1 &&
        r.prior === prior &&
        r.quantityApproved === false &&
        r.writeAuthorized === false,
      'revision chain',
    );
    const { fingerprint, ...payload } = r;
    ensure(digest(payload) === fingerprint, 'measurement fingerprint');
    prior = fingerprint;
  }
  ensure(ledger.head === prior && ledger.head === trustedHead, 'stale measurement head');
}
export function startPhysicalLedger(
  scope: JobScope,
  binding: Binding,
  input: ReconstructionInput,
  rawReadings: RawReading[] = [],
  reason = 'Initial reconstruction',
): PhysicalLedger {
  const r = build(scope, 1, null, reason, binding, input, rawReadings);
  return freeze({ scope: r.scope, revisions: [r], head: r.fingerprint });
}
export function revisePhysicalLedger(
  ledger: PhysicalLedger,
  scope: JobScope,
  trustedHead: string,
  binding: Binding,
  input: ReconstructionInput,
  reason: string,
  rawReadings: RawReading[] = [],
): PhysicalLedger {
  verifyPhysicalLedger(ledger, scope, trustedHead);
  ensure(ledger.revisions.length < 100, 'revision limit');
  const r = build(
    scope,
    ledger.revisions.length + 1,
    trustedHead,
    reason,
    binding,
    input,
    rawReadings,
  );
  // Clone old history: never freeze caller-owned objects or share mutable aliases.
  return freeze({
    scope: r.scope,
    revisions: [...ledger.revisions.map(cloneJson), r],
    head: r.fingerprint,
  });
}
export function currentPhysicalRevision(
  ledger: PhysicalLedger,
  scope: JobScope,
  trustedHead: string,
): MeasurementRevision {
  verifyPhysicalLedger(ledger, scope, trustedHead);
  return freeze(cloneJson(ledger.revisions[ledger.revisions.length - 1]));
}
