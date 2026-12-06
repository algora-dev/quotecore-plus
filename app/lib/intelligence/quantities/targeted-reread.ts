/** B374 operator-only execution of a source-linked dimension/pitch text reread.
 * Trusted host supplies the authoritative report, ledger, reviewed box and PDF
 * reader. Not browser input, source association approval or independent scan. */
import { createHash } from 'node:crypto';
import { ensure, record, finite, text, hash, id, integer } from '../contracts/validation';
import { parseScope, sameScope, MAX_SOURCE_BYTES, type JobScope } from '../contracts/evidence';
import { digest, canonicalJson } from '../policy/approval';
import { verifyPhysicalLedger, type PhysicalLedger } from './physical-ledger';
import { buildRescanInvestigation } from './rescan-investigation';
import { compareRescanValues, parseRescanPolicy, type RescanReport } from './rescan-evidence';
import { parseDistanceSuggestion, UNIT_TO_METERS } from '../../takeoff/calibrationCandidates';
export type Region = [number, number, number, number];
export type RegisteredReread = {
  version: 1;
  scope: JobScope;
  head: string;
  planFingerprint: string;
  taskKind: 'verify-calibration' | 'verify-pitch' | 'check-absolute-accuracy';
  feature: string;
  sourceId: string;
  sourceRevision: string;
  documentHash: string;
  pageIndex: number;
  locator: string;
  box: Region;
  registrationReason: string;
};
export type RegionReader = (
  bytes: Uint8Array,
  pageIndex: number,
  box: Region,
) => Promise<{ extractor: string; lines: string[]; partial: boolean }>;
export type RereadPorts = {
  readDocument: (sha256: string, maxBytes: number) => Promise<Uint8Array>;
  readRegion: RegionReader;
};
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const clone = <T>(v: T): T => JSON.parse(canonicalJson(v));
function parseRegistration(v: unknown): RegisteredReread {
  const r = record(v, 'reread registration', [
    'version',
    'scope',
    'head',
    'planFingerprint',
    'taskKind',
    'feature',
    'sourceId',
    'sourceRevision',
    'documentHash',
    'pageIndex',
    'locator',
    'box',
    'registrationReason',
  ]);
  ensure(
    r.version === 1 &&
      ['verify-calibration', 'verify-pitch', 'check-absolute-accuracy'].includes(
        String(r.taskKind),
      ),
    'reread task kind',
  );
  ensure(Array.isArray(r.box) && r.box.length === 4, 'reread box');
  const box = r.box.map((x) => finite(x, 'normalized box', 0, 1)) as Region;
  ensure(
    box[0] < box[2] && box[1] < box[3] && (box[2] - box[0]) * (box[3] - box[1]) <= 0.25,
    'bounded reread box',
  );
  return {
    version: 1,
    scope: parseScope(r.scope),
    head: hash(r.head, 'reread head'),
    planFingerprint: hash(r.planFingerprint, 'investigation fingerprint'),
    taskKind: r.taskKind as RegisteredReread['taskKind'],
    feature: text(r.feature, 'reread feature', 256),
    sourceId: id(r.sourceId, 'reread source'),
    sourceRevision: text(r.sourceRevision, 'source revision', 256),
    documentHash: hash(r.documentHash, 'document hash'),
    pageIndex: integer(r.pageIndex, 'page index', 0, 9999),
    locator: text(r.locator, 'source locator', 256),
    box,
    registrationReason: text(r.registrationReason, 'registration reason', 500),
  };
}
export async function executeRegisteredReread(
  scope: JobScope,
  ledger: PhysicalLedger,
  head: string,
  report: RescanReport,
  raw: unknown,
  ports: RereadPorts,
) {
  // Copy the review context before asynchronous I/O; caller must check its live head
  // again before attaching the detached attempt to a current native review.
  const r = parseRegistration(raw),
    s = parseScope(scope);
  verifyPhysicalLedger(ledger, s, head);
  const plan = buildRescanInvestigation(s, ledger, head, report);
  ensure(
    sameScope(r.scope, s) && r.head === head && r.planFingerprint === plan.fingerprint,
    'stale or unrelated reread registration',
  );
  const task = plan.tasks.find(
    (t) =>
      t.kind === r.taskKind &&
      t.feature === (r.taskKind === 'check-absolute-accuracy' ? 'roof' : r.feature),
  );
  ensure(task, 'reread task not in authoritative plan');
  if (r.taskKind !== 'check-absolute-accuracy')
    ensure(
      task.targets.some((t) => t.sourceId === r.sourceId && t.locator === r.locator),
      'reread task locator',
    );
  const current = ledger.revisions.at(-1)!,
    source = current.binding.sources.find((x) => x.id === r.sourceId);
  ensure(
    source &&
      source.documentHash === r.documentHash &&
      source.revision === r.sourceRevision &&
      source.pageIndex === r.pageIndex,
    'reread document identity',
  );
  let unit: 'm' | 'deg', prior: number | null;
  if (r.feature.startsWith('dimension:')) {
    const d = current.input.dimensions.find((d) => 'dimension:' + d.id === r.feature);
    ensure(
      d && d.cite.sourceId === r.sourceId && d.cite.locator === r.locator,
      'dimension source locator',
    );
    unit = 'm';
    const p = parseDistanceSuggestion(d.text, d.unitNote ?? null);
    prior = p ? p.distance * UNIT_TO_METERS[p.unit] : null;
  } else if (r.feature.startsWith('face:') && r.feature.endsWith(':pitch')) {
    const f = current.input.faces.find((f) => 'face:' + f.id + ':pitch' === r.feature);
    ensure(
      f?.pitchEvidence &&
        f.pitchEvidence.sourceId === r.sourceId &&
        f.pitchEvidence.locator === r.locator,
      'pitch source locator',
    );
    unit = 'deg';
    prior = f.pitchDeg ?? null;
  } else if (r.feature.startsWith('pitch-check:')) {
    const p = current.input.pitchChecks?.find((p) => 'pitch-check:' + p.id === r.feature);
    ensure(
      p && p.cite.sourceId === r.sourceId && p.cite.locator === r.locator,
      'pitch check source locator',
    );
    unit = 'deg';
    prior = p.degrees;
  } else throw Error('Unsupported targeted reread feature');
  if (prior !== null && (!Number.isFinite(prior) || prior < 0 || prior > 1e12)) prior = null;
  const policy = parseRescanPolicy(report.policy),
    registration = clone(r);
  let sourceVerified = false,
    extractor: string | null = null,
    lines: string[] = [],
    value: number | null = null,
    reason = 'source-unavailable';
  try {
    const bytes = new Uint8Array(await ports.readDocument(r.documentHash, MAX_SOURCE_BYTES));
    ensure(
      bytes.length > 0 && bytes.length <= MAX_SOURCE_BYTES && sha(bytes) === r.documentHash,
      'source bytes mismatch',
    );
    sourceVerified = true;
    reason = 'extraction-unavailable';
    const result = await ports.readRegion(bytes, r.pageIndex, [...r.box]);
    ensure(sha(bytes) === r.documentHash, 'extractor mutated source');
    const parsed = record(result, 'region result', ['extractor', 'lines', 'partial']);
    extractor = text(parsed.extractor, 'extractor', 128);
    ensure(
      typeof parsed.partial === 'boolean' &&
        Array.isArray(parsed.lines) &&
        parsed.lines.length <= 100,
      'bounded extracted lines',
    );
    lines = parsed.lines.map((x) => text(x, 'raw extracted line', 512));
    if (parsed.partial) reason = 'partial-region-text';
    else if (lines.length !== 1) reason = lines.length ? 'ambiguous-region-text' : 'no-region-text';
    else {
      const rawText = lines[0].trim();
      if (unit === 'm') {
        const p = parseDistanceSuggestion(rawText, null);
        if (p && Number.isFinite(p.distance) && p.distance > 0)
          value = p.distance * UNIT_TO_METERS[p.unit];
      } else {
        const m = rawText.match(/^(?:Roof Pitch to be )?(\d+(?:\.\d+)?)\s*°$/i);
        if (m && Number(m[1]) < 85) value = Number(m[1]);
      }
      if (value === null || !Number.isFinite(value) || value > 1e12) {
        value = null;
        reason = 'unparsed-or-unsupported-unit';
      } else reason = 'candidate-only';
    }
  } catch {
    value = null;
    if (!sourceVerified) reason = 'source-unavailable-or-hash-mismatch';
    else reason = 'extraction-unavailable-or-invalid';
  }
  const comparable = value !== null && prior !== null && Number.isFinite(prior) && prior >= 0;
  const result = {
    version: 1 as const,
    registration,
    policy,
    sourceVerified,
    extractor,
    lines,
    value,
    unit,
    prior,
    comparison: comparable ? compareRescanValues(prior!, value!, unit, policy.limitPercent) : null,
    state: value === null ? ('held' as const) : ('candidate' as const),
    reason,
    independentScanVerified: false as const,
    associationVerified: false as const,
    quantityApproved: false as const,
    writeAuthorized: false as const,
    pricingAuthorized: false as const,
    modelCalls: 0 as const,
  };
  return { ...result, fingerprint: digest(result) };
}
