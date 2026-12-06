/** R6.5B3.7.2: repeatability gate, not accuracy, approval or live attachment proof.
 * Receipts are trusted-operator declarations pinned by the private snapshot hash.
 * No scan generation, model dispatch, price, persistence or native write. */
import { createHash } from 'node:crypto';
import { ensure, hash, id, record, unique } from '../contracts/validation';
import { digest } from '../policy/approval';
import { parseDistanceSuggestion, UNIT_TO_METERS } from '../../takeoff/calibrationCandidates';
import type { JobScope } from '../contracts/evidence';
import {
  verifyPhysicalLedger,
  startPhysicalLedger,
  type MeasurementRevision,
  type PhysicalLedger,
  type QuantityRow,
} from './physical-ledger';
import {
  RESCAN_LIMIT_PERCENT,
  parseRescanPolicy,
  compareRescanValues,
  type RescanPolicy,
} from './rescan-math';
export {
  RESCAN_LIMIT_PERCENT,
  RESCAN_MAX_PERCENT,
  parseRescanPolicy,
  compareRescanValues,
  type RescanPolicy,
} from './rescan-math';
export type ScanReceipt = {
  scanId: string;
  head: string;
  captureSha256: string;
  attachmentId: string;
  attachmentRevision: string;
  attachmentSha256: string;
  takeoffId: string;
  takeoffRevision: string;
  takeoffSha256: string;
};
export type RescanEvidence = { version: 1; scans: ScanReceipt[] };
export type RescanFinding = {
  code: string;
  feature: string;
  firstScan: string;
  secondScan: string;
  first: number | null;
  second: number | null;
  unit: string | null;
  differencePercent: number | null;
};
export type RescanReport = {
  state: 'within-tolerance' | 'held' | 'not-assessed';
  limitPercent: number;
  policy: RescanPolicy;
  defaultState: 'within-tolerance' | 'held' | 'not-assessed';
  defaultOnlyFindings: RescanFinding[];
  omittedDefaultFindings: number;
  scanCount: number;
  comparisons: number;
  maxDifferencePercent: number | null;
  findings: RescanFinding[];
  omittedFindings: number;
  receiptFingerprint: string | null;
  artifactBytesVerified: boolean;
  independenceVerified: false;
  nativeSourceVerified: false;
  quantityApproved: false;
};
const flags = {
  independenceVerified: false as const,
  nativeSourceVerified: false as const,
  quantityApproved: false as const,
};
export function noRescanEvidence(rawPolicy?: RescanPolicy): RescanReport {
  const policy = parseRescanPolicy(rawPolicy);
  return {
    state: 'not-assessed',
    limitPercent: policy.limitPercent,
    policy,
    defaultState: 'not-assessed',
    defaultOnlyFindings: [],
    omittedDefaultFindings: 0,
    scanCount: 0,
    comparisons: 0,
    maxDifferencePercent: null,
    findings: [],
    omittedFindings: 0,
    receiptFingerprint: null,
    artifactBytesVerified: false,
    ...flags,
  };
}
function parseEvidence(v: unknown): RescanEvidence {
  const r = record(v, 'rescan evidence', ['version', 'scans']);
  ensure(
    r.version === 1 && Array.isArray(r.scans) && r.scans.length >= 2 && r.scans.length <= 10,
    'rescan receipt count',
  );
  const scans = r.scans.map((v) => {
    const s = record(v, 'scan receipt', [
      'scanId',
      'head',
      'captureSha256',
      'attachmentId',
      'attachmentRevision',
      'attachmentSha256',
      'takeoffId',
      'takeoffRevision',
      'takeoffSha256',
    ]);
    return {
      scanId: id(s.scanId, 'scan ID'),
      head: hash(s.head, 'scan head'),
      captureSha256: hash(s.captureSha256, 'capture hash'),
      attachmentId: id(s.attachmentId, 'attachment ID'),
      attachmentRevision: id(s.attachmentRevision, 'attachment revision'),
      attachmentSha256: hash(s.attachmentSha256, 'attachment hash'),
      takeoffId: id(s.takeoffId, 'takeoff ID'),
      takeoffRevision: id(s.takeoffRevision, 'takeoff revision'),
      takeoffSha256: hash(s.takeoffSha256, 'takeoff hash'),
    };
  });
  for (const k of ['scanId', 'head', 'captureSha256'] as const)
    unique(scans, (s) => s[k], `duplicate ${k}`);
  unique(
    scans,
    (s) => JSON.stringify([s.takeoffId, s.takeoffRevision]),
    'duplicate takeoff revision',
  );
  return { version: 1, scans };
}
// Native mesh edge IDs contain coordinates. Re-identify through stable grid
// stations rather than treating a tiny coordinate change as a missing edge.
type ComparedRow = Omit<QuantityRow, 'unit' | 'basis'> & {
  unit: QuantityRow['unit'] | 'px' | 'mm';
  basis: string;
};
function comparisonRows(r: MeasurementRevision): ComparedRow[] {
  const g = r.geometry;
  const station = (axis: 'x' | 'y', value: number) => {
    const found = Object.entries(g.stations[axis]).filter(([, m]) => Math.abs(m - value) <= 1e-7);
    ensure(found.length === 1, 'ambiguous rescan edge station');
    return found[0][0];
  };
  const edgeKeys = new Map<string, string>(
    g.edges.map((e) => {
      const endpoints = [e.a, e.b]
        .map((p) => JSON.stringify([station('x', p.x), station('y', p.y)]))
        .sort();
      return [
        'edge:' + e.id,
        'edge:' + JSON.stringify([e.kind, [...e.faces].sort(), endpoints]),
      ] as const;
    }),
  );
  const rows: ComparedRow[] = r.rows.map((row) => {
    const features = row.features.map((f) => edgeKeys.get(f) ?? f).sort();
    const prefix = row.features.length === 1 ? edgeKeys.get(row.features[0]) : undefined;
    return {
      ...row,
      features,
      id:
        prefix && row.id.startsWith(row.features[0] + ':')
          ? prefix + row.id.slice(row.features[0].length)
          : row.id,
    };
  });
  // Individual openings: projected polygon area and actual perimeter/area, not
  // merely aggregate deductions. Native geometry coordinates are in metres.
  for (const o of g.openings) {
    const f = g.faces.find((f) => f.id === o.faceId)!;
    const origin = o.points[0];
    let twice = 0,
      perimeter = 0;
    for (let i = 0; i < o.points.length; i++) {
      const a = o.points[i],
        b = o.points[(i + 1) % o.points.length],
        dx = b.x - a.x,
        dy = b.y - a.y;
      twice += (a.x - origin.x) * (b.y - origin.y) - (b.x - origin.x) * (a.y - origin.y);
      perimeter += Math.hypot(dx, dy, dx * f.gradient.x + dy * f.gradient.y);
    }
    const features = ['opening:' + o.id, 'face:' + o.faceId],
      area = Math.abs(twice) / 2;
    rows.push(
      {
        id: 'opening:' + o.id + ':projection',
        basis: 'projected-area',
        unit: 'm2',
        value: area,
        state: 'candidate',
        slope: 'projected',
        features,
      },
      {
        id: 'opening:' + o.id + ':surface',
        basis: 'gross-surface',
        unit: 'm2',
        value: area / Math.cos((f.pitchDeg * Math.PI) / 180),
        state: 'candidate',
        slope: 'included',
        features,
      },
      {
        id: 'opening:' + o.id + ':perimeter',
        basis: 'physical-length',
        unit: 'm',
        value: perimeter,
        state: 'candidate',
        slope: 'included',
        features,
      },
    );
  }
  // Compare original scan observations and individual source dimension spans;
  // a stable reconstructed aggregate must not hide a changed underlying reading.
  for (const d of r.input.dimensions) {
    const parsed = parseDistanceSuggestion(d.text, d.unitNote ?? null),
      m = parsed ? parsed.distance * UNIT_TO_METERS[parsed.unit] : null;
    rows.push({
      id: 'dimension:' + d.id,
      basis: 'source-span',
      unit: 'm',
      value: m !== null && Number.isFinite(m) && m > 0 ? m : null,
      state: m !== null && Number.isFinite(m) && m > 0 ? 'candidate' : 'unknown',
      slope: 'not-applicable',
      features: [d.axis, d.cite.sourceId, ...[d.from, d.to].sort()],
    });
  }
  for (const d of g.scaleRows)
    rows.push({
      id: 'registered-span:' + d.id,
      basis: 'image-span',
      unit: 'px',
      value: d.spanPx,
      state: 'candidate',
      slope: 'not-applicable',
      features: [d.axis, d.cite.sourceId],
    });
  // Native solver can leave redundant datum heights unused when explicit pitch is supplied.
  // Preserve and compare these too; signed datum changes across zero are not interchangeable.
  for (const h of r.input.heights) {
    const valid =
      Number.isFinite(h.metres) &&
      r.binding.sources.some((s) => s.id === h.cite?.sourceId) &&
      r.input.faces.some((f) => f.id === h.faceId) &&
      r.input.stations.x.some((s) => s.id === h.at?.x) &&
      r.input.stations.y.some((s) => s.id === h.at?.y);
    rows.push({
      id: 'height:' + h.id,
      basis: 'datum-height-magnitude',
      unit: 'm',
      value: valid ? Math.abs(h.metres) : null,
      state: valid ? 'candidate' : 'unknown',
      slope: 'not-applicable',
      features: [
        h.faceId,
        h.at?.x ?? '',
        h.at?.y ?? '',
        h.cite?.sourceId ?? '',
        h.metres < 0 ? 'negative' : 'nonnegative',
      ],
    });
  }
  for (const p of r.input.pitchChecks ?? [])
    rows.push({
      id: 'pitch-check:' + p.id,
      basis: 'source-pitch-check',
      unit: 'deg',
      value: Number.isFinite(p.degrees) && p.degrees >= 0 && p.degrees < 85 ? p.degrees : null,
      state:
        Number.isFinite(p.degrees) && p.degrees >= 0 && p.degrees < 85 ? 'candidate' : 'unknown',
      slope: 'not-applicable',
      features: [p.faceId, p.cite.sourceId],
    });
  for (const o of r.rawReadings) {
    const state =
      o.value === null || o.basis === 'unspecified' || (o.unit === 'px' && !o.calibrationRef)
        ? 'unknown'
        : 'candidate';
    rows.push({
      id: 'raw:' + JSON.stringify([o.sourceId, o.locator, o.unit, o.basis]),
      basis: o.basis,
      unit: o.unit,
      value: o.value,
      state,
      slope: 'not-applicable',
      features: [o.sourceId, ...(o.unit === 'px' ? [o.calibrationRef ?? ''] : [])],
    });
  }
  unique(rows, (r) => r.id, 'rescan comparison IDs');
  return rows;
}
// Strict same semantic boundary: stable source registration, grid-feature
// identities and ring topology. Conservative holds if identity cannot be proven.
function boundary(r: MeasurementRevision) {
  const i = r.input;
  const rings = (xs: typeof i.footprints) =>
    xs.map((x) => ({ id: x.id, points: x.points })).sort((a, b) => a.id.localeCompare(b.id));
  return digest({
    binding: r.binding,
    footprints: rings(i.footprints),
    faces: rings(i.faces),
    directions: i.faces
      .map((f) => ({ id: f.id, downhill: f.downhill ?? null }))
      .sort((a, b) => a.id.localeCompare(b.id)),
    openings: rings(i.openings),
    openingFaces: i.openings.map((o) => [o.id, o.faceId]).sort(),
    facesComplete: i.scope.facesComplete,
    openingsComplete: i.scope.openingsComplete,
  });
}
export function assessRescans(
  scope: JobScope,
  ledger: PhysicalLedger,
  head: string,
  raw: unknown,
  rawPolicy?: RescanPolicy,
): RescanReport {
  const policy = parseRescanPolicy(rawPolicy);
  verifyPhysicalLedger(ledger, scope, head);
  const evidence = parseEvidence(raw);
  // All ledger revisions in this pilot batch must be accounted for; no selecting
  // the best pair after seeing results. A new reviewed batch requires a new pin.
  ensure(
    evidence.scans.length === ledger.revisions.length &&
      evidence.scans.every((s, i) => s.head === ledger.revisions[i].fingerprint),
    'rescan batch must cover entire ledger in order',
  );
  const result: RescanReport = {
    ...noRescanEvidence(policy),
    state: 'within-tolerance',
    defaultState: 'within-tolerance',
    scanCount: evidence.scans.length,
    receiptFingerprint: digest(evidence),
  };
  const finding = (
    code: string,
    feature: string,
    a: string,
    b: string,
    first: number | null = null,
    second: number | null = null,
    unit: string | null = null,
    differencePercent: number | null = null,
    defaultFails = true,
  ) => {
    result.state = 'held';
    if (defaultFails) result.defaultState = 'held';
    if (result.findings.length < 200)
      result.findings.push({
        code,
        feature,
        firstScan: a,
        secondScan: b,
        first,
        second,
        unit,
        differencePercent,
      });
    else result.omittedFindings++;
  };
  const rows = ledger.revisions.map((r, i) => {
    const receipt = evidence.scans[i];
    const plan = r.binding.sources.find((s) => s.id === r.binding.planId);
    ensure(
      plan &&
        plan.documentHash === receipt.attachmentSha256 &&
        plan.revision === receipt.attachmentRevision,
      'rescan receipt source mismatch',
    );
    const replay = startPhysicalLedger(scope, r.binding, r.input, r.rawReadings, r.reason)
      .revisions[0];
    ensure(
      digest({ geometry: r.geometry, rows: r.rows }) ===
        digest({ geometry: replay.geometry, rows: replay.rows }),
      'rescan physical reconstruction mismatch',
    );
    if (r.rawReadings.length === 0)
      finding('missing-original-readings', 'roof', receipt.scanId, receipt.scanId);
    if (
      r.geometry.state !== 'roof_candidate' ||
      !r.input.scope.facesComplete ||
      !r.input.scope.openingsComplete ||
      r.geometry.edges.some((e) => e.kind === 'unclassified')
    )
      finding('incomplete-geometry', 'roof', receipt.scanId, receipt.scanId);
    try {
      return new Map(comparisonRows(r).map((x) => [x.id, x]));
    } catch {
      finding('ambiguous-feature-identity', 'roof', receipt.scanId, receipt.scanId);
      return new Map<string, ComparedRow>();
    }
  });
  for (let i = 0; i < rows.length; i++)
    for (let j = i + 1; j < rows.length; j++) {
      const a = evidence.scans[i],
        b = evidence.scans[j];
      if (
        a.attachmentId !== b.attachmentId ||
        a.attachmentRevision !== b.attachmentRevision ||
        a.attachmentSha256 !== b.attachmentSha256 ||
        boundary(ledger.revisions[i]) !== boundary(ledger.revisions[j])
      ) {
        finding('different-source-or-boundary', 'roof', a.scanId, b.scanId);
        continue;
      }
      for (const key of new Set([...rows[i].keys(), ...rows[j].keys()])) {
        const x = rows[i].get(key),
          y = rows[j].get(key);
        if (
          !x ||
          !y ||
          x.unit !== y.unit ||
          x.basis !== y.basis ||
          x.slope !== y.slope ||
          digest(x.features) !== digest(y.features)
        ) {
          finding('unmatched-feature', key, a.scanId, b.scanId);
          continue;
        }
        if (
          x.state !== 'candidate' ||
          y.state !== 'candidate' ||
          x.value === null ||
          y.value === null
        ) {
          finding('unknown-or-partial', key, a.scanId, b.scanId, x.value, y.value, x.unit);
          continue;
        }
        const c = compareRescanValues(x.value, y.value, x.unit, policy.limitPercent),
          standard = compareRescanValues(x.value, y.value, x.unit);
        result.comparisons++;
        if (c.percent !== null)
          result.maxDifferencePercent = Math.max(result.maxDifferencePercent ?? 0, c.percent);
        if (!standard.within) result.defaultState = 'held';
        if (!c.within)
          finding(
            x.unit === 'each' ? 'count-mismatch' : 'outside-tolerance',
            key,
            a.scanId,
            b.scanId,
            x.value,
            y.value,
            x.unit,
            c.percent,
            !standard.within,
          );
        else if (!standard.within) {
          if (result.defaultOnlyFindings.length < 200)
            result.defaultOnlyFindings.push({
              code: 'above-recommended-tolerance',
              feature: key,
              firstScan: a.scanId,
              secondScan: b.scanId,
              first: x.value,
              second: y.value,
              unit: x.unit,
              differencePercent: c.percent,
            });
          else result.omittedDefaultFindings++;
        }
      }
    }
  if (!result.comparisons) {
    result.state = 'held';
    result.defaultState = 'held';
  }
  return result;
}

/** Exact capture format, bound to the original ledger input and raw readings.
 * Store as JSON bytes; the receipt pins the exact file hash. The capture is an
 * operator export, not proof that a native scan actually took place. */
export function captureRecord(r: MeasurementRevision, scanId: string) {
  return {
    version: 1,
    scanId,
    head: r.fingerprint,
    binding: r.binding,
    input: r.input,
    rawReadings: r.rawReadings,
  };
}
export type ArtifactReader = (sha256: string, maxBytes: number) => Promise<Uint8Array>;
/** Verify retained attachment, saved takeoff and capture bytes, including every
 * registered source document. The opaque takeoff bytes still need native
 * equivalence validation in the real app. No arbitrary filenames or writes. */
export async function verifyRescanArtifacts(
  ledger: PhysicalLedger,
  raw: unknown,
  read: ArtifactReader,
) {
  const evidence = parseEvidence(raw),
    seen = new Set<string>();
  let totalBytes = 0;
  const verify = async (h: string, max: number, always = false) => {
    if (!always && seen.has(h)) return null;
    const bytes = await read(h, max);
    ensure(bytes.byteLength > 0 && bytes.byteLength <= max, 'rescan artifact size');
    totalBytes += bytes.byteLength;
    ensure(totalBytes <= 256 * 1024 * 1024, 'rescan artifact batch size');
    ensure(createHash('sha256').update(bytes).digest('hex') === h, 'rescan artifact bytes changed');
    seen.add(h);
    return bytes;
  };
  for (const [i, s] of evidence.scans.entries()) {
    const r = ledger.revisions[i];
    ensure(r?.fingerprint === s.head, 'rescan artifact revision');
    const bytes = await verify(s.captureSha256, 1_000_000, true);
    ensure(bytes, 'capture artifact');
    const captured = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    ensure(
      digest(captured) === digest(captureRecord(r, s.scanId)),
      'capture artifact does not match ledger',
    );
    await verify(s.attachmentSha256, 64 * 1024 * 1024);
    await verify(s.takeoffSha256, 64 * 1024 * 1024);
    for (const source of r.binding.sources) await verify(source.documentHash, 64 * 1024 * 1024);
  }
  return true as const;
}
