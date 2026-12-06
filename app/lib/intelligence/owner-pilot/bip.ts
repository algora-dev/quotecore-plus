/** Private onboarding evidence, never an approved rule or a commercial record. */
import { choice, ensure, hash, integer, record, text } from '../contracts/validation';
import { historicalAllowances, parseAllowance, type AllowanceObservation } from './bip-learning';
import { outcomeFindings, parseOutcome, type OutcomeObservation } from './bip-outcomes';
import { digest } from '../policy/approval';
import { BIP_CSV_MAX, csvText, type BipTableEvidence } from './bip-table';
import { supplierFindings, type SupplierPriceEvidence } from './bip-pricing';
import type { NativeDraftIntent } from './bip-native-handoff';
import type { Dossier } from '../structured-geometry/roof-recognition';
export const BIP_DEPTHS = ['quick', 'recommended', 'comprehensive'] as const;
export const BIP_STAGES = ['history', 'pricing', 'interview'] as const;
export const BIP_KINDS = [
  'plan',
  'takeoff',
  'estimate',
  'material-schedule',
  'supplier-quote',
  'sent-quote',
  'actual-cost',
  'other',
] as const;
export const BIP_LIMITS = {
  jobs: 30,
  documents: 60,
  perJob: 12,
  fileBytes: 20 * 1024 * 1024,
  totalBytes: 300 * 1024 * 1024,
} as const;
export type BipDepth = (typeof BIP_DEPTHS)[number];
export type BipStage = (typeof BIP_STAGES)[number];
export type BipKind = (typeof BIP_KINDS)[number];
export type EvidenceSummary = {
  pageCount: number;
  pagesRead: number;
  incomplete: boolean;
  roles: string[];
  hits: { page: number; line: number; kind: string; excerpt: string; degrees: number[] }[];
  hitsTruncated: boolean;
};
export type BipDocument = {
  id: string;
  name: string;
  kind: BipKind;
  revisionLabel: string;
  documentDate: string | null;
  size: number;
  hash: string;
  consentedAt: string;
  status: 'pending' | 'registered' | 'deleted';
  format?: 'pdf' | 'csv' | 'xlsx';
  registeredAt?: string;
  withdrawnAt?: string;
  deletion?: {
    status: 'requested' | 'deleting' | 'failed' | 'deleted';
    requestedAt: string;
    actor: string;
    startedAt?: string;
    finishedAt?: string;
  };
  tableAnalysis?: BipTableEvidence;
  pricingAnalysis?: SupplierPriceEvidence;
  confirmedPrices?: number[];
  learningTouched?: boolean;
  processing?: { status: 'running' | 'failed'; startedAt: string; finishedAt?: string };
  analysis?: EvidenceSummary;
};
export type BipJob = {
  purpose?: 'pricing';
  id: string;
  label: string;
  heldOut: boolean;
  documents: BipDocument[];
  allowances?: AllowanceObservation[];
  outcomes?: OutcomeObservation[];
};
export type HistoricalApprovalAttempt = {
  ruleId: string;
  fingerprint: string;
  sourceDigest: string;
  profileRevision: number;
  actor: string;
  at: string;
  observations: { jobId: string; observationIds: string[] }[];
};
import type { InterviewState } from './bip-interview';
export type BipState = {
  interview?: InterviewState;
  kind: 'bip-v1';
  depth: BipDepth;
  stage: BipStage;
  skipped: BipStage[];
  jobs: BipJob[];
  historicalApprovalAttempts?: HistoricalApprovalAttempt[];
  nativeDraftIntents?: NativeDraftIntent[];
  events: { at: string; actor: string; action: string; target: string; revision?: number }[];
};
export type BipRow = { id: string; revision: number; state: BipState; updated_at: string };
export const bipId = (company: string, user: string) => {
  const h = digest({ namespace: 'qc.owner.bip.v1', company, user });
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-b${h.slice(17, 20)}-${h.slice(20, 32)}`;
};
export function initialBip(): BipState {
  return { kind: 'bip-v1', depth: 'quick', stage: 'history', skipped: [], jobs: [], events: [] };
}
export function bipUuid(v: unknown) {
  ensure(
    typeof v === 'string' &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v),
    'BIP identity',
  );
  return v;
}
function label(v: unknown, field: string, max: number) {
  return text(v, field, max).trim();
}
function documentDate(v: unknown) {
  if (v === null || v === '') return null;
  ensure(
    typeof v === 'string' &&
      /^\d{4}-\d{2}-\d{2}$/.test(v) &&
      Number.isFinite(Date.parse(v)) &&
      new Date(v).toISOString().slice(0, 10) === v,
    'document date',
  );
  return v;
}
export function findJob(s: BipState, id: unknown) {
  const j = s.jobs.find((j) => j.id === bipUuid(id));
  ensure(j, 'historical job unavailable');
  return j;
}
export function findDocument(s: BipState, jobId: unknown, docId: unknown) {
  const j = findJob(s, jobId),
    d = j.documents.find((d) => d.id === bipUuid(docId));
  ensure(d, 'historical document unavailable');
  return { j, d };
}
function event(s: BipState, actor: string, at: string, action: string, target: string): BipState {
  ensure(s.events.length < 1000, 'BIP event limit; contact installer');
  return { ...s, events: [...s.events, { at, actor, action, target }] };
}
function changeJob(s: BipState, j: BipJob) {
  return { ...s, jobs: s.jobs.map((x) => (x.id === j.id ? j : x)) };
}
function changeDocument(s: BipState, j: BipJob, d: BipDocument) {
  const next = changeJob(s, { ...j, documents: j.documents.map((x) => (x.id === d.id ? d : x)) });
  return (d.withdrawnAt || d.deletion || d.status === 'deleted') && next.nativeDraftIntents
    ? { ...next, nativeDraftIntents: next.nativeDraftIntents.filter((i) => i.documentId !== d.id) }
    : next;
}
export function changeBip(s: BipState, raw: unknown, actor: string, at: string): BipState {
  const r = record(raw, 'BIP change', [
    'operation',
    'depth',
    'stage',
    'skip',
    'jobId',
    'label',
    'heldOut',
    'purpose',
  ]);
  if (r.operation === 'depth')
    return event(
      { ...s, depth: choice(r.depth, 'BIP depth', BIP_DEPTHS) },
      actor,
      at,
      'depth',
      String(r.depth),
    );
  if (r.operation === 'stage') {
    const stage = choice(r.stage, 'BIP stage', BIP_STAGES);
    ensure(typeof r.skip === 'boolean' && (!r.skip || stage !== s.stage), 'skip choice');
    return event(
      {
        ...s,
        stage,
        skipped: r.skip
          ? [...new Set([...s.skipped.filter((x) => x !== stage), s.stage])]
          : s.skipped.filter((x) => x !== stage),
      },
      actor,
      at,
      r.skip ? 'skip' : 'resume',
      r.skip ? s.stage : stage,
    );
  }
  const id = bipUuid(r.jobId);
  if (r.operation === 'add-job') {
    ensure(r.purpose === undefined || r.purpose === 'pricing', 'bundle purpose');
    const pricing = r.purpose === 'pricing';
    ensure(
      s.jobs.filter((j) => !!j.purpose === pricing).length < (pricing ? 10 : BIP_LIMITS.jobs) &&
        !s.jobs.some((j) => j.id === id),
      'bundle limit or duplicate',
    );
    ensure(typeof r.heldOut === 'boolean' && (!pricing || !r.heldOut), 'held-out choice');
    return event(
      {
        ...s,
        jobs: [
          ...s.jobs,
          {
            id,
            label: label(r.label, pricing ? 'supplier label' : 'job label', 120),
            heldOut: r.heldOut,
            documents: [],
            ...(pricing ? { purpose: 'pricing' as const } : {}),
          },
        ],
      },
      actor,
      at,
      pricing ? 'add-supplier' : 'add-job',
      id,
    );
  }
  if (r.operation === 'holdout') {
    const j = findJob(s, id);
    ensure(
      !j.purpose &&
        typeof r.heldOut === 'boolean' &&
        !j.documents.some(
          (d) =>
            d.learningTouched ||
            d.analysis ||
            d.tableAnalysis ||
            d.processing ||
            j.allowances?.length ||
            j.outcomes?.length,
        ),
      'held-out choice cannot change after analysis',
    );
    return event(changeJob(s, { ...j, heldOut: r.heldOut }), actor, at, 'holdout', id);
  }
  throw Error('Unknown BIP change');
}
/** Explicit revocation increments the profile revision, invalidating delayed retries.
 * The existing DB lifecycle trigger removes stage and cascading configuration receipt. */
export function revokeNativePreparation(
  s: BipState,
  jobId: unknown,
  docId: unknown,
  fingerprint: unknown,
  actor: string,
  at: string,
) {
  const { j, d } = findDocument(s, jobId, docId);
  const intent = s.nativeDraftIntents?.find(
    (i) =>
      i.jobId === j.id &&
      i.documentId === d.id &&
      i.fingerprint === fingerprint &&
      i.actor === actor,
  );
  ensure(intent, 'Private native preparation unavailable');
  return event(
    { ...s, nativeDraftIntents: s.nativeDraftIntents!.filter((i) => i.key !== intent.key) },
    actor,
    at,
    'revoke-native-preparation',
    d.id,
  );
}
export function reserveDocument(
  s: BipState,
  jobId: unknown,
  raw: unknown,
  actor: string,
  at: string,
  tablesEnabled = false,
  workbooksEnabled = false,
): BipState {
  const j = findJob(s, jobId),
    r = record(raw, 'historical document', [
      'id',
      'name',
      'kind',
      'revisionLabel',
      'documentDate',
      'size',
      'hash',
      'consent',
    ]);
  ensure(r.consent === true, 'private document storage consent');
  const name = label(r.name, 'file name', 250);
  ensure(
    !/[\\/]/.test(name) &&
      (/\.pdf$/i.test(name) ||
        (tablesEnabled && /\.csv$/i.test(name)) ||
        (workbooksEnabled && j.purpose === 'pricing' && /\.xlsx$/i.test(name))),
    'supported historical file name',
  );
  const format = /\.xlsx$/i.test(name) ? 'xlsx' : /\.csv$/i.test(name) ? 'csv' : 'pdf';
  const d: BipDocument = {
    id: bipUuid(r.id),
    name,
    kind: choice(r.kind, 'document type', BIP_KINDS),
    revisionLabel: label(r.revisionLabel, 'document revision', 100),
    documentDate: documentDate(r.documentDate),
    size: integer(r.size, 'file bytes', 1, format !== 'pdf' ? BIP_CSV_MAX : BIP_LIMITS.fileBytes),
    hash: hash(r.hash, 'file hash'),
    consentedAt: at,
    status: 'pending',
    ...(format !== 'pdf' ? { format } : {}),
  };
  ensure(!j.purpose || d.kind === 'supplier-quote', 'supplier bundle requires supplier quotation');
  const docs = s.jobs.flatMap((x) => x.documents),
    active = docs.filter((x) => x.status !== 'deleted');
  ensure(
    !docs.some((x) => x.id === d.id) && !active.some((x) => x.hash === d.hash),
    'duplicate document identity or content; review existing evidence',
  );
  ensure(
    docs.length < 120 &&
      j.documents.filter((x) => x.status !== 'deleted').length < BIP_LIMITS.perJob &&
      active.length < BIP_LIMITS.documents &&
      active.reduce((n, x) => n + x.size, 0) + d.size <= BIP_LIMITS.totalBytes,
    'historical document capacity or audit limit',
  );
  return event(
    changeJob(s, { ...j, documents: [...j.documents, d] }),
    actor,
    at,
    'reserve-document',
    d.id,
  );
}
export function verifyDocument(d: BipDocument, bytes: Buffer) {
  ensure(bytes.length === d.size, 'original file size');
  if (d.format === 'csv') csvText(bytes);
  else if (d.format === 'xlsx')
    ensure(
      bytes.length <= BIP_CSV_MAX && bytes.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 3, 4])),
      'original XLSX signature',
    );
  else ensure(bytes.subarray(0, 5).toString() === '%PDF-', 'original PDF signature');
}
export function registerDocument(
  s: BipState,
  jobId: unknown,
  docId: unknown,
  actualHash: string,
  bytes: Buffer,
  actor: string,
  at: string,
) {
  const { j, d } = findDocument(s, jobId, docId);
  ensure(
    d.status === 'pending' && !d.withdrawnAt && !d.deletion && d.hash === actualHash,
    'document registration identity',
  );
  verifyDocument(d, bytes);
  return event(
    changeDocument(s, j, { ...d, status: 'registered', registeredAt: at }),
    actor,
    at,
    'register-document',
    d.id,
  );
}
export function summarizeDossier(d: Dossier): EvidenceSummary {
  const all = d.pages.flatMap((p) => p.hits.map((h) => ({ ...h, page: p.page })));
  return {
    pageCount: d.pageCount,
    pagesRead: d.pages.filter((p) => p.status === 'text' || p.status === 'partial').length,
    incomplete: d.truncated || d.pages.some((p) => p.status !== 'text'),
    roles: [...new Set(d.pages.flatMap((p) => p.roles))].sort(),
    hits: all.slice(0, 12),
    hitsTruncated: all.length > 12,
  };
}
export function claimAnalysis(
  s: BipState,
  jobId: unknown,
  docId: unknown,
  actor: string,
  at: string,
) {
  const { j, d } = findDocument(s, jobId, docId);
  ensure(
    !j.heldOut &&
      d.status === 'registered' &&
      !d.withdrawnAt &&
      !d.deletion &&
      !d.analysis &&
      !d.tableAnalysis &&
      !d.pricingAnalysis &&
      d.processing?.status !== 'running',
    'native extraction already claimed or unavailable',
  );
  return event(
    changeDocument(s, j, {
      ...d,
      learningTouched: true,
      processing: { status: 'running', startedAt: at },
    }),
    actor,
    at,
    'claim-native-evidence',
    d.id,
  );
}
export function failAnalysis(
  s: BipState,
  jobId: unknown,
  docId: unknown,
  actor: string,
  at: string,
  recover = false,
) {
  const { j, d } = findDocument(s, jobId, docId);
  ensure(
    d.processing?.status === 'running' &&
      (!recover || Date.parse(at) - Date.parse(d.processing.startedAt) >= 180000),
    'native extraction not recoverable',
  );
  return event(
    changeDocument(s, j, {
      ...d,
      processing: { ...d.processing, status: 'failed', finishedAt: at },
    }),
    actor,
    at,
    recover ? 'recover-native-evidence' : 'failed-native-evidence',
    d.id,
  );
}
export function addAnalysis(
  s: BipState,
  jobId: unknown,
  docId: unknown,
  dossier: Dossier,
  actor: string,
  at: string,
) {
  const { j, d } = findDocument(s, jobId, docId);
  ensure(
    !j.heldOut &&
      d.status === 'registered' &&
      !d.withdrawnAt &&
      !d.deletion &&
      d.format !== 'csv' &&
      d.format !== 'xlsx' &&
      !d.analysis &&
      d.processing?.status === 'running' &&
      dossier.sourceHash === d.hash,
    'historical analysis unavailable or already recorded',
  );
  const { processing, ...original } = d;
  return event(
    changeDocument(s, j, { ...original, analysis: summarizeDossier(dossier) }),
    actor,
    at,
    'native-evidence',
    d.id,
  );
}
export function addTableAnalysis(
  s: BipState,
  jobId: unknown,
  docId: unknown,
  analysis: BipTableEvidence,
  actor: string,
  at: string,
) {
  const { j, d } = findDocument(s, jobId, docId);
  ensure(
    !j.heldOut &&
      d.status === 'registered' &&
      d.format === 'csv' &&
      !j.purpose &&
      !d.withdrawnAt &&
      !d.deletion &&
      !d.tableAnalysis &&
      d.processing?.status === 'running' &&
      analysis.sourceHash === d.hash,
    'historical table analysis unavailable',
  );
  const { processing, ...original } = d;
  return event(
    changeDocument(s, j, { ...original, tableAnalysis: analysis }),
    actor,
    at,
    'native-table-evidence',
    d.id,
  );
}
export function addPricingAnalysis(
  s: BipState,
  jobId: unknown,
  docId: unknown,
  analysis: SupplierPriceEvidence,
  actor: string,
  at: string,
) {
  const { j, d } = findDocument(s, jobId, docId);
  ensure(
    j.purpose === 'pricing' &&
      d.kind === 'supplier-quote' &&
      d.status === 'registered' &&
      (d.format === 'csv' ||
        d.format === 'xlsx' ||
        ((!d.format || d.format === 'pdf') && analysis.pdfCoverage?.format === 'pdf')) &&
      !d.withdrawnAt &&
      !d.deletion &&
      !d.pricingAnalysis &&
      d.processing?.status === 'running' &&
      analysis.sourceHash === d.hash,
    'supplier analysis unavailable',
  );
  const { processing, ...original } = d;
  return event(
    changeDocument(s, j, { ...original, pricingAnalysis: analysis }),
    actor,
    at,
    'native-supplier-evidence',
    d.id,
  );
}
// 24h exceeds the isolated signed upload token design (2h); live token TTL must be verified before enabling.
export const BIP_DELETE_WAIT_MS = 24 * 60 * 60 * 1000;
export function requestDocumentDeletion(
  s: BipState,
  jobId: unknown,
  docId: unknown,
  actor: string,
  at: string,
) {
  const { j, d } = findDocument(s, jobId, docId);
  ensure(
    d.status !== 'deleted' && !d.deletion && d.processing?.status !== 'running',
    'document deletion unavailable',
  );
  return event(
    changeDocument(s, j, {
      ...d,
      withdrawnAt: d.withdrawnAt ?? at,
      deletion: { status: 'requested', requestedAt: at, actor },
    }),
    actor,
    at,
    'request-document-deletion',
    d.id,
  );
}
export function claimDocumentDeletion(
  s: BipState,
  jobId: unknown,
  docId: unknown,
  actor: string,
  at: string,
) {
  const { j, d } = findDocument(s, jobId, docId),
    x = d.deletion;
  ensure(
    x &&
      d.status !== 'deleted' &&
      Date.parse(at) - Date.parse(x.requestedAt) >= BIP_DELETE_WAIT_MS &&
      (x.status === 'requested' ||
        x.status === 'failed' ||
        (x.status === 'deleting' && Date.parse(at) - Date.parse(x.startedAt ?? '') >= 180000)),
    'deletion not ready or already running',
  );
  return event(
    changeDocument(s, j, { ...d, deletion: { ...x, status: 'deleting', startedAt: at } }),
    actor,
    at,
    'claim-document-deletion',
    d.id,
  );
}
export function finishDocumentDeletion(
  s: BipState,
  jobId: unknown,
  docId: unknown,
  actor: string,
  at: string,
  verified: boolean,
) {
  const { j, d } = findDocument(s, jobId, docId),
    x = d.deletion;
  ensure(x?.status === 'deleting', 'document deletion not claimed');
  if (!verified)
    return event(
      changeDocument(s, j, { ...d, deletion: { ...x, status: 'failed', finishedAt: at } }),
      actor,
      at,
      'document-deletion-unverified',
      d.id,
    );
  const { analysis, tableAnalysis, pricingAnalysis, confirmedPrices, processing, ...retained } = d;
  const next: BipDocument = {
    ...retained,
    ...(d.analysis ||
    d.tableAnalysis ||
    d.processing ||
    d.learningTouched ||
    j.allowances?.some((o) => o.documentId === d.id) ||
    j.outcomes?.some((o) => o.estimateSource.id === d.id || o.actualSource.id === d.id)
      ? { learningTouched: true }
      : {}),
    name: 'Deleted original',
    revisionLabel: 'Deleted',
    documentDate: null,
    status: 'deleted',
    deletion: { ...x, status: 'deleted', finishedAt: at },
  };
  return event(
    changeJob(
      s.nativeDraftIntents
        ? { ...s, nativeDraftIntents: s.nativeDraftIntents.filter((i) => i.documentId !== d.id) }
        : s,
      {
        ...j,
        documents: j.documents.map((v) => (v.id === d.id ? next : v)),
        ...(j.allowances ? { allowances: j.allowances.filter((o) => o.documentId !== d.id) } : {}),
        ...(j.outcomes
          ? {
              outcomes: j.outcomes.filter(
                (o) => o.estimateSource.id !== d.id && o.actualSource.id !== d.id,
              ),
            }
          : {}),
      },
    ),
    actor,
    at,
    'document-original-deletion-verified',
    d.id,
  );
}
export function changeHistoricalEvidence(
  s: BipState,
  jobId: unknown,
  docId: unknown,
  operation: unknown,
  raw: unknown,
  actor: string,
  at: string,
) {
  const { j, d } = findDocument(s, jobId, docId);
  if (operation === 'withdraw-document') {
    ensure(!d.withdrawnAt && d.status === 'registered', 'registered active document required');
    return event(
      changeDocument(s, j, { ...d, withdrawnAt: at }),
      actor,
      at,
      'withdraw-document-learning',
      d.id,
    );
  }
  if (operation === 'confirm-price') {
    ensure(
      j.purpose === 'pricing' &&
        d.status === 'registered' &&
        !d.withdrawnAt &&
        !d.deletion &&
        d.pricingAnalysis?.sourceHash === d.hash,
      'supplier evidence unavailable',
    );
    const r = record(raw, 'supplier confirmation', ['candidateIndex', 'confirmed']);
    const index = integer(
      r.candidateIndex,
      'supplier candidate',
      0,
      d.pricingAnalysis!.candidates.length - 1,
    );
    ensure(r.confirmed === true && !d.confirmedPrices?.includes(index), 'confirm original once');
    return event(
      changeDocument(s, j, { ...d, confirmedPrices: [...(d.confirmedPrices ?? []), index] }),
      actor,
      at,
      'confirm-supplier-evidence',
      `${d.id}:${index}`,
    );
  }
  ensure(!j.purpose, 'historical comparison requires historical job');
  if (operation === 'add-outcome') {
    const observations = j.outcomes ?? [];
    ensure(
      observations.length < 20 &&
        !observations.some(
          (o) =>
            !o.withdrawnAt &&
            [o.estimateSource, o.actualSource].every((src) =>
              j.documents.some(
                (d) =>
                  d.id === src.id &&
                  d.hash === src.hash &&
                  d.status === 'registered' &&
                  !d.withdrawnAt &&
                  !d.deletion,
              ),
            ),
        ),
      'withdraw previous current outcome before correction',
    );
    const r = record(raw, 'outcome entry', [
      'id',
      'estimateId',
      'estimateLocation',
      'actualLocation',
      'cohort',
      'currency',
      'taxBasis',
      'areaM2',
      'estimate',
      'actual',
      'confirmed',
    ]);
    const id = bipUuid(r.id);
    ensure(!s.jobs.some((x) => x.outcomes?.some((o) => o.id === id)), 'duplicate outcome');
    const { id: _, ...fields } = r;
    const o = parseOutcome(fields, j, d, id, actor, at);
    return event(
      changeJob(s, { ...j, outcomes: [...observations, o] }),
      actor,
      at,
      'add-historical-outcome',
      id,
    );
  }
  if (operation === 'withdraw-outcome') {
    const id = bipUuid(raw);
    ensure(
      j.outcomes?.some((o) => o.id === id && o.actualSource.id === d.id && !o.withdrawnAt),
      'active outcome required',
    );
    return event(
      changeJob(s, {
        ...j,
        outcomes: j.outcomes!.map((o) => (o.id === id ? { ...o, withdrawnAt: at } : o)),
      }),
      actor,
      at,
      'withdraw-historical-outcome',
      id,
    );
  }
  if (operation === 'confirm-table-allowance') {
    ensure(
      d.tableAnalysis && d.tableAnalysis.sourceHash === d.hash && !d.withdrawnAt && !d.deletion,
      'table evidence unavailable',
    );
    const r = record(raw, 'table observation confirmation', ['id', 'candidateIndex', 'confirmed']);
    const index = integer(
        r.candidateIndex,
        'table candidate',
        0,
        d.tableAnalysis.candidates.length - 1,
      ),
      c = d.tableAnalysis.candidates[index];
    return changeHistoricalEvidence(
      s,
      jobId,
      docId,
      'add-allowance',
      { id: r.id, ...c, confirmed: r.confirmed },
      actor,
      at,
    );
  }
  if (operation === 'add-allowance') {
    const observations = j.allowances ?? [];
    ensure(observations.length < 20, 'historical comparison limit');
    const r = record(raw, 'allowance entry', [
      'id',
      'location',
      'physicalM2',
      'materialM2',
      'confirmed',
    ]);
    const id = bipUuid(r.id);
    ensure(!s.jobs.some((x) => x.allowances?.some((o) => o.id === id)), 'duplicate observation');
    const { id: _, ...fields } = r;
    const o = parseAllowance(fields, j, d, id, actor, at);
    return event(
      changeJob(s, { ...j, allowances: [...observations, o] }),
      actor,
      at,
      'add-historical-allowance',
      id,
    );
  }
  if (operation === 'withdraw-allowance') {
    const id = bipUuid(raw);
    ensure(
      j.allowances?.some((o) => o.id === id && o.documentId === d.id && !o.withdrawnAt),
      'active observation required',
    );
    return event(
      changeJob(s, {
        ...j,
        allowances: j.allowances!.map((o) => (o.id === id ? { ...o, withdrawnAt: at } : o)),
      }),
      actor,
      at,
      'withdraw-historical-allowance',
      id,
    );
  }
  throw Error('Unknown historical evidence operation');
}
export function bipFindings(s: BipState) {
  const historical = s.jobs.filter((j) => !j.purpose),
    learning = historical
      .filter((j) => !j.heldOut)
      .map((j) => ({
        ...j,
        documents: j.documents.filter((d) => !d.withdrawnAt && d.status !== 'deleted'),
      })),
    analysed = learning.filter((j) => j.documents.some((d) => d.analysis));
  const roles = [
    ...new Set(analysed.flatMap((j) => j.documents.flatMap((d) => d.analysis?.roles ?? []))),
  ].sort();
  return {
    pricing: supplierFindings(s, new Date().toISOString().slice(0, 10)),
    allowances: historicalAllowances(s),
    outcomes: outcomeFindings(s),
    learningJobs: learning.length,
    tableAnalysedJobs: learning.filter((j) => j.documents.some((d) => d.tableAnalysis)).length,
    heldOutJobs: historical.length - learning.length,
    analysedJobs: analysed.length,
    registeredDocuments: learning
      .flatMap((j) => j.documents)
      .filter((d) => d.status === 'registered').length,
    roles: roles.map((role) => ({
      role,
      jobs: analysed
        .filter((j) => j.documents.some((d) => d.analysis?.roles.includes(role)))
        .map((j) => ({
          jobId: j.id,
          label: j.label,
          documentIds: j.documents.filter((d) => d.analysis?.roles.includes(role)).map((d) => d.id),
        })),
    })),
    commercialAuthorized: false as const,
    limitations: [
      'Document mentions are not verified quantities, current practices, costs or approved rules.',
      'Confirmed historical area pairs and same-job estimate/actual transcriptions are compared; CSV extraction supports explicit square-metre headings only. Unreadable or unanalysed documents are not evidence of absence.',
    ],
  };
}
