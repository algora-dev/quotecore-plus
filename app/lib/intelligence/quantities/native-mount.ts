/** R6.5B3.7.1: isolated, read-only application admission and snapshot binding.
 * Ports are server-owned. This is not distributed locking, a write transaction,
 * source provenance approval or an authentication provider. */
import { createHash } from 'node:crypto';
import { parseScope, sameScope, type JobScope } from '../contracts/evidence';
import { ensure, hash, id, record, text, unique } from '../contracts/validation';
import { canonicalJson, digest } from '../policy/approval';
import { currentPhysicalRevision, startPhysicalLedger } from './physical-ledger';
import {
  assessRescans,
  noRescanEvidence,
  verifyRescanArtifacts,
  parseRescanPolicy,
  type RescanPolicy,
  type ArtifactReader,
  type RescanEvidence,
  type RescanReport,
} from './rescan-evidence';
import { resolveReviewSettings, type ReviewSettings } from './review-settings';
import { buildRescanInvestigation } from './rescan-investigation';
import { parseWorkstationRequest } from './workstation-boundary';
import { reviewLedgerRoof } from '../roofing/ledger-review';
import { runUnifiedReview, type ReviewInputs, type ReviewHost } from './unified-review';
import type { LibraryCatalogItem } from '../../smart-assistant/library-workflow/contracts';
export type QuoteScope = Extract<JobScope, { kind: 'quote' }>;
export type PilotBinding = {
  workspaceSlug: string;
  companyId: string;
  userId: string;
  quoteId: string;
  fileSha256: string;
};
export type PilotActor = {
  workspaceSlug: string;
  companyId: string;
  userId: string;
  permissionRevision: number;
};
export type PilotJob = {
  id: string;
  companyId: string;
  status: string;
  updatedAt: string;
  measurementSystem: string;
};
/** Inventory of all active tenant items, not just mapped candidates. Revision
 * fields are native updated_at values. No rates, price snapshots or customer data. */
export type InventoryRow = {
  libraryId: string;
  itemId: string;
  libraryName: string;
  itemName: string;
  libraryRevision: string;
  itemRevision: string;
  libraryCallName: string | null;
  itemCallName: string | null;
  unitSystem: string;
  measurementType: string;
  quantitySettingsHash: string;
};
export type NativeSnapshot = {
  epoch: number;
  catalog: LibraryCatalogItem[];
  inventory: InventoryRow[];
};
export type ReviewedSnapshot = {
  version: 1 | 2;
  quoteUpdatedAt: string;
  nativeFingerprint: string;
  inputs: Omit<ReviewInputs, 'packet'>;
  rescanEvidence?: RescanEvidence;
};
const clone = <T>(v: T): T => JSON.parse(canonicalJson(v));
const key = (x: { libraryId: string; itemId: string }) => JSON.stringify([x.libraryId, x.itemId]);
const nativeKey = (x: LibraryCatalogItem) => key({ libraryId: x.collectionId, itemId: x.id });
const uuid = (v: unknown) =>
  typeof v === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
export function parsePilotBinding(env: Record<string, string | undefined>): PilotBinding | null {
  if (
    env.QC_INTELLIGENCE_NATIVE_REVIEW !== 'true' ||
    env.QC_INTELLIGENCE_ENVIRONMENT !== 'isolated' ||
    env.VERCEL_ENV === 'production'
  )
    return null;
  const {
    QC_INTELLIGENCE_WORKSPACE: workspaceSlug,
    QC_INTELLIGENCE_COMPANY: companyId,
    QC_INTELLIGENCE_USER: userId,
    QC_INTELLIGENCE_QUOTE: quoteId,
    QC_INTELLIGENCE_SNAPSHOT_SHA256: fileSha256,
  } = env;
  ensure(
    typeof workspaceSlug === 'string' && /^[a-z0-9][a-z0-9-]{0,127}$/.test(workspaceSlug),
    'pilot workspace',
  );
  ensure(uuid(companyId) && uuid(userId) && uuid(quoteId), 'pilot identities');
  return {
    workspaceSlug,
    companyId: companyId!,
    userId: userId!,
    quoteId: quoteId!,
    fileSha256: hash(fileSha256, 'pilot snapshot hash'),
  };
}
export function assertPilotActor(
  binding: PilotBinding,
  actor: PilotActor,
  workspaceSlug: string,
  quoteId: string,
) {
  ensure(
    binding.workspaceSlug === workspaceSlug &&
      binding.quoteId === quoteId &&
      binding.workspaceSlug === actor.workspaceSlug &&
      binding.companyId === actor.companyId &&
      binding.userId === actor.userId,
    'pilot admission',
  );
  ensure(
    Number.isSafeInteger(actor.permissionRevision) && actor.permissionRevision >= 0,
    'permission revision',
  );
  return { kind: 'quote', companyId: binding.companyId, quoteId: binding.quoteId } as const;
}
export function assertPilotJob(scope: QuoteScope, job: PilotJob, expectedUpdatedAt?: string) {
  ensure(
    job.id === scope.quoteId &&
      job.companyId === scope.companyId &&
      job.status === 'draft' &&
      job.measurementSystem === 'metric',
    'authorized metric draft required',
  );
  text(job.updatedAt, 'quote revision', 100);
  ensure(Number.isFinite(Date.parse(job.updatedAt)), 'quote revision');
  if (expectedUpdatedAt !== undefined)
    ensure(job.updatedAt === expectedUpdatedAt, 'reviewed quote changed');
}
export function decodeReviewedSnapshot(bytes: Uint8Array, expectedHash: string): ReviewedSnapshot {
  ensure(bytes.byteLength > 0 && bytes.byteLength <= 2_000_000, 'snapshot size');
  ensure(
    createHash('sha256').update(bytes).digest('hex') === hash(expectedHash, 'snapshot hash'),
    'snapshot bytes changed',
  );
  const r = record(
    JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)),
    'reviewed snapshot',
    ['version', 'quoteUpdatedAt', 'nativeFingerprint', 'inputs', 'rescanEvidence'],
  );
  ensure(
    (r.version === 1 && r.rescanEvidence === undefined) ||
      (r.version === 2 && r.rescanEvidence !== undefined),
    'snapshot version',
  );
  text(r.quoteUpdatedAt, 'quote revision', 100);
  hash(r.nativeFingerprint, 'native fingerprint');
  record(r.inputs, 'reviewed inputs', [
    'scope',
    'ledger',
    'head',
    'metadata',
    'details',
    'requirements',
    'approved',
    'setup',
    'rules',
  ]);
  return r as unknown as ReviewedSnapshot;
}
/** Separate native inventory and candidate projection. Stable sort by IDs,
 * reject duplicates; exact revision/hash pin detects changes beyond workflow epoch. */
export function nativeFingerprint(snapshot: NativeSnapshot): string {
  ensure(Number.isSafeInteger(snapshot.epoch) && snapshot.epoch >= 1, 'native epoch');
  ensure(
    Array.isArray(snapshot.catalog) &&
      snapshot.catalog.length <= 1000 &&
      Array.isArray(snapshot.inventory) &&
      snapshot.inventory.length <= 1000,
    'native inventory limit',
  );
  unique(snapshot.catalog, nativeKey, 'native candidate IDs');
  unique(snapshot.inventory, key, 'native inventory IDs');
  for (const row of snapshot.inventory) {
    record(row, 'inventory row', [
      'libraryId',
      'itemId',
      'libraryName',
      'itemName',
      'libraryRevision',
      'itemRevision',
      'libraryCallName',
      'itemCallName',
      'unitSystem',
      'measurementType',
      'quantitySettingsHash',
    ]);
    hash(row.quantitySettingsHash, 'quantity settings hash');
    id(row.libraryId, 'library ID');
    id(row.itemId, 'item ID');
    for (const v of [
      row.libraryName,
      row.itemName,
      row.libraryRevision,
      row.itemRevision,
      row.unitSystem,
      row.measurementType,
    ])
      text(v, 'inventory value', 200);
    for (const v of [row.libraryCallName, row.itemCallName])
      if (v !== null) text(v, 'call name', 200);
  }
  const byId = new Map(snapshot.inventory.map((x) => [key(x), x]));
  for (const c of snapshot.catalog) {
    const row = byId.get(nativeKey(c));
    ensure(
      row &&
        c.active === true &&
        c.name === row.itemName &&
        c.collectionName === row.libraryName &&
        c.callName === row.itemCallName &&
        c.collectionCallName === row.libraryCallName &&
        c.measurementType === row.measurementType,
      'native candidate inconsistent with inventory',
    );
  }
  const sort = <T>(a: T[], k: (x: T) => string) =>
    [...a].sort((x, y) => (k(x) < k(y) ? -1 : k(x) > k(y) ? 1 : 0));
  return digest({
    epoch: snapshot.epoch,
    catalog: sort(snapshot.catalog, nativeKey),
    inventory: sort(snapshot.inventory, key),
  });
}
export function validateReviewedInputs(
  scope: QuoteScope,
  snapshot: ReviewedSnapshot,
  native: NativeSnapshot,
): ReviewInputs {
  const inputs = clone(snapshot.inputs);
  ensure(sameScope(scope, parseScope(inputs.scope)), 'reviewed input scope');
  ensure(
    nativeFingerprint(native) === snapshot.nativeFingerprint,
    'reviewed native inventory changed',
  );
  ensure(
    inputs.setup.companyId === scope.companyId && inputs.setup.complete === true,
    'complete setup required',
  );
  const inventory = new Map(native.inventory.map((r) => [key(r), r]));
  unique(inputs.setup.items, (s) => key(s.name), 'setup item IDs');
  ensure(inputs.setup.items.length === inventory.size, 'setup inventory coverage');
  const catalog = new Map(native.catalog.map((r) => [nativeKey(r), r]));
  const metadata = new Map(inputs.metadata.map((m) => [key(m.item), m]));
  const rules = new Map(inputs.rules.map((r) => [key(r), r]));
  for (const m of inputs.metadata) {
    ensure(
      inventory.get(key(m.item))?.unitSystem === 'metric',
      'non-metric library requires explicit unit qualification',
    );
  }
  for (const item of inputs.setup.items) {
    const k = key(item.name),
      row = inventory.get(k);
    ensure(
      row && row.itemName === item.name.itemName && row.libraryName === item.name.libraryName,
      'setup inventory identity',
    );
    if (item.mappingReviewed || item.ruleReviewed) {
      const c = catalog.get(k),
        m = metadata.get(k);
      ensure(
        c &&
          m &&
          m.nativeHash === digest(c) &&
          m.item.active &&
          m.item.concept === c.conceptKey &&
          m.item.unit === c.unit &&
          item.name.concept === m.item.concept &&
          item.name.system === m.item.system &&
          item.name.kind === m.item.kind &&
          item.name.unit === m.item.unit &&
          item.name.trade === m.trade &&
          item.name.profile === (m.attributes.profile ?? null) &&
          item.name.specification === (m.attributes.specification ?? null),
        'setup reviewed mapping mismatch',
      );
      if (item.ruleReviewed) {
        const r = rules.get(k);
        ensure(
          r &&
            r.libraryRevision === m.item.libraryRevision &&
            r.itemRevision === m.item.itemRevision &&
            digest(r.rule) === m.item.ruleHash,
          'setup reviewed rule mismatch',
        );
      }
    }
  }
  const current = currentPhysicalRevision(inputs.ledger, scope, inputs.head);
  const replay = startPhysicalLedger(
    scope,
    current.binding,
    current.input,
    current.rawReadings,
    current.reason,
  ).revisions[0];
  ensure(
    digest({ geometry: current.geometry, rows: current.rows }) ===
      digest({ geometry: replay.geometry, rows: replay.rows }),
    'physical reconstruction mismatch',
  );
  return {
    ...inputs,
    packet: { scope, epoch: String(native.epoch), complete: true, rows: clone(native.catalog) },
  };
}
export type PilotPorts = {
  authorize: () => Promise<PilotActor>;
  readJob: (scope: QuoteScope) => Promise<PilotJob>;
  readSnapshot: () => Promise<Uint8Array>;
  readNative: (scope: QuoteScope) => Promise<NativeSnapshot>;
  readArtifact?: ArtifactReader;
  readSettings?: (scope: QuoteScope, userId: string) => Promise<unknown>;
  verifyOriginalAttachments?: (scope: QuoteScope, snapshot: ReviewedSnapshot) => Promise<string>;
};
/** One in-flight pilot per process, including initial render. No cross-process
 * promise; installer must use an isolated single instance and no concurrent edits. */
let busy = false;
/** Trusted operator preflight only (no browser route). Returns sanitized native
 * rows for constructing the reviewed sidecar, never creates one automatically.
 * Compare two independent captures; actual snapshot isolation remains a live gate. */
export async function captureAuthorizedNativeState(
  binding: PilotBinding,
  workspaceSlug: string,
  quoteId: string,
  ports: Omit<PilotPorts, 'readSnapshot'>,
) {
  const actor = await ports.authorize();
  const scope = assertPilotActor(binding, actor, workspaceSlug, quoteId);
  ensure(!busy, 'native review already running');
  busy = true;
  try {
    const job = clone(await ports.readJob(scope));
    assertPilotJob(scope, job);
    const native = clone(await ports.readNative(scope));
    const fingerprint = nativeFingerprint(native);
    ensure(
      nativeFingerprint(await ports.readNative(scope)) === fingerprint,
      'native preflight changed',
    );
    assertPilotJob(scope, await ports.readJob(scope), job.updatedAt);
    const fresh = await ports.authorize();
    assertPilotActor(binding, fresh, workspaceSlug, quoteId);
    ensure(fresh.permissionRevision === actor.permissionRevision, 'permissions changed');
    return {
      scope,
      quoteUpdatedAt: job.updatedAt,
      nativeFingerprint: fingerprint,
      native,
      writeAuthorized: false as const,
    };
  } finally {
    busy = false;
  }
}
export type NativeReviewRequest = import('./unified-review').ReviewRequest & {
  rescanPolicy?: RescanPolicy;
};
export async function runAuthenticatedNativeReview(
  binding: PilotBinding,
  workspaceSlug: string,
  quoteId: string,
  ports: PilotPorts,
  payload: unknown,
  requireRescans = false,
) {
  const envelope = record(payload, 'workstation request', ['library', 'method', 'rescanPolicy']);
  const { rescanPolicy, ...choices } = envelope;
  if (rescanPolicy !== undefined) parseRescanPolicy(rescanPolicy);
  const request = parseWorkstationRequest(choices);
  const actor = await ports.authorize();
  const scope = assertPilotActor(binding, actor, workspaceSlug, quoteId);
  ensure(!busy, 'native review already running');
  busy = true;
  try {
    const guard = async (s: JobScope) => {
      ensure(sameScope(scope, parseScope(s)), 'review scope');
      const fresh = await ports.authorize();
      assertPilotActor(binding, fresh, workspaceSlug, quoteId);
      ensure(fresh.permissionRevision === actor.permissionRevision, 'permissions changed');
      assertPilotJob(scope, await ports.readJob(scope));
    };
    let captured: ReviewInputs | undefined;
    let settings: ReviewSettings | undefined;
    let repeatability: RescanReport = noRescanEvidence();
    const host: ReviewHost = {
      assertAuthorized: guard,
      readStamp: async (s) => {
        await guard(s);
        const packet = ports.readSettings
          ? await ports.readSettings(scope, actor.userId)
          : undefined;
        ensure(
          !ports.readSettings || packet !== undefined,
          'configured review settings unavailable',
        );
        const freshSettings = resolveReviewSettings(scope, actor.userId, packet, rescanPolicy);
        if (settings)
          ensure(settings.fingerprint === freshSettings.fingerprint, 'review settings changed');
        else settings = freshSettings;
        const policy = settings.policy;
        const reviewed = decodeReviewedSnapshot(await ports.readSnapshot(), binding.fileSha256);
        assertPilotJob(scope, await ports.readJob(scope), reviewed.quoteUpdatedAt);
        const originalAttachmentStamp = ports.verifyOriginalAttachments
          ? hash(
              await ports.verifyOriginalAttachments(scope, reviewed),
              'original attachment stamp',
            )
          : null;
        const native = await ports.readNative(scope);
        const fingerprint = nativeFingerprint(native);
        ensure(fingerprint === reviewed.nativeFingerprint, 'reviewed native inventory changed');
        // On first capture, independently re-run physical reconstruction and check setup.
        // End capture rereads native state and file bytes; it does not reuse the cache.
        if (!captured) {
          repeatability = noRescanEvidence(policy);
          captured = validateReviewedInputs(scope, reviewed, native);
          if (reviewed.version === 2)
            repeatability = assessRescans(
              scope,
              captured.ledger,
              captured.head,
              reviewed.rescanEvidence,
              policy,
            );
          if (
            requireRescans ||
            reviewed.version === 2 ||
            rescanPolicy !== undefined ||
            ports.readSettings
          )
            ensure(
              !request.library || repeatability.state === 'within-tolerance',
              'rescan gate held',
            );
        }
        if (reviewed.version === 2 && repeatability.state === 'within-tolerance') {
          if (ports.readArtifact)
            repeatability.artifactBytesVerified = await verifyRescanArtifacts(
              captured.ledger,
              reviewed.rescanEvidence,
              ports.readArtifact,
            );
          ensure(
            !request.library || repeatability.artifactBytesVerified,
            'rescan artifacts required',
          );
        }
        assertPilotJob(scope, await ports.readJob(scope), reviewed.quoteUpdatedAt);
        await guard(s);
        return digest({
          scope,
          user: actor.userId,
          permissionRevision: actor.permissionRevision,
          file: binding.fileSha256,
          quote: reviewed.quoteUpdatedAt,
          native: fingerprint,
          originalAttachmentStamp,
          rescanPolicy: policy,
          settings: freshSettings.fingerprint,
        });
      },
      readInputs: async (s) => {
        await guard(s);
        ensure(captured, 'snapshot not captured');
        return clone(captured);
      },
    };
    const review = await runUnifiedReview(scope, host, request);
    ensure(captured, 'snapshot not captured');
    ensure(settings, 'settings not captured');
    return {
      ...review,
      standardRoofing: reviewLedgerRoof(scope, captured.ledger, captured.head, settings.policy),
      repeatability,
      settings,
      originalAttachmentsVerified: !!ports.verifyOriginalAttachments,
      investigation: buildRescanInvestigation(scope, captured.ledger, captured.head, repeatability),
    };
  } finally {
    busy = false;
  }
}
