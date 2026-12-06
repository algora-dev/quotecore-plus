/** B377: DB-backed persistence adapter for the isolated Intelligence measurement
 * pilot. Ports the POSIX operator-filesystem publication design
 * (pilot-publication.ts / private-evidence-files.ts) onto the Phase 1B tables
 * so the owner-facing flow works on serverless Vercel:
 *   intelligence_review_publications  hash-named immutable snapshot entries
 *   intelligence_review_pointers      atomic current-snapshot pointer swap
 *   intelligence_scan_attempts        immutable native acquisition receipts
 *   intelligence_review_settings      revisioned rescan-tolerance layers
 * Same safety envelope as the filesystem design: company-scoped, immutable
 * content, pointer-only mutation, authenticated actor checked by RLS. No
 * commercial pricing, quote-component or takeoff-page writes originate here. */
import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ensure, hash, id, integer } from '../contracts/validation';
import { parseScope, sameScope } from '../contracts/evidence';
import { digest } from '../policy/approval';
import { parseReviewPointer, type ReviewPointer } from '../quantities/pilot-publication';
import type { PilotBinding, QuoteScope } from '../quantities/native-mount';
import type { SettingsPacket } from '../quantities/review-settings';
import type { ArtifactReader } from '../quantities/rescan-evidence';

const utf8 = (s: string) => new TextEncoder().encode(s) as Uint8Array;
const sha256 = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

// ---------------- reviewed-snapshot publication (pointer + content rows) ----------------

/** DB analog of readReviewPointer: the single current-snapshot row per pilot
 * quote. Returns null only when no publication exists yet; every other state
 * is a loud failure. Pointer scope/actor is validated by the shared parser. */
export async function readDbReviewPointer(
  db: SupabaseClient,
  binding: PilotBinding,
): Promise<ReviewPointer | null> {
  const { data, error } = await db
    .from('intelligence_review_pointers')
    .select('company_id,quote_id,snapshot_sha256,updated_by,updated_at')
    .eq('company_id', binding.companyId)
    .eq('quote_id', binding.quoteId)
    .maybeSingle();
  ensure(!error, 'review pointer read');
  if (!data) return null;
  ensure(
    data.company_id === binding.companyId && data.quote_id === binding.quoteId,
    'pointer scope',
  );
  return parseReviewPointer(
    {
      version: 1,
      scope: { kind: 'quote', companyId: data.company_id, quoteId: data.quote_id },
      userId: data.updated_by,
      snapshotSha256: hash(data.snapshot_sha256, 'pointer snapshot hash'),
    },
    binding,
  );
}

/** DB analog of readPublishedSnapshot: exact stored byte stream, hash-checked,
 * then pointer re-read like the filesystem version (publication still current). */
export async function readDbPublishedSnapshot(
  db: SupabaseClient,
  binding: PilotBinding,
  expected: string,
): Promise<Uint8Array> {
  const { data, error } = await db
    .from('intelligence_review_publications')
    .select('snapshot')
    .eq('company_id', binding.companyId)
    .eq('quote_id', binding.quoteId)
    .eq('snapshot_sha256', hash(expected, 'snapshot hash'))
    .maybeSingle();
  ensure(!error && data, 'published snapshot row missing');
  const bytes = utf8(data.snapshot);
  ensure(bytes.byteLength > 0 && bytes.byteLength <= 2_000_000, 'published snapshot size');
  ensure(sha256(bytes) === expected, 'published snapshot bytes changed');
  const current = await readDbReviewPointer(db, binding);
  ensure(current && current.snapshotSha256 === expected, 'review publication changed');
  return bytes;
}

export type PreparedPublication = { bytes: Uint8Array; pointer: ReviewPointer };

/** DB port of publishReviewedSnapshot. Content row first (upsert with
 * ignoreDuplicates = the link()-exclusive analog; a conflicting existing row
 * must be byte-identical or we fail loudly), then the atomic pointer swap
 * (single-row upsert = the rename() analog). A crash between the two only
 * leaves an orphaned immutable row, never a dangling pointer. */
export async function publishReviewedSnapshotToDb(
  db: SupabaseClient,
  binding: PilotBinding,
  prepared: PreparedPublication,
): Promise<ReviewPointer> {
  const pointer = parseReviewPointer(prepared.pointer, binding);
  ensure(sha256(prepared.bytes) === pointer.snapshotSha256, 'publication bytes changed');
  const snapshotText = new TextDecoder('utf-8', { fatal: true }).decode(prepared.bytes);
  const { error: insertError } = await db
    .from('intelligence_review_publications')
    .upsert(
      {
        company_id: binding.companyId,
        quote_id: binding.quoteId,
        snapshot_sha256: pointer.snapshotSha256,
        snapshot: snapshotText,
        created_by: binding.userId,
      },
      { onConflict: 'company_id,quote_id,snapshot_sha256', ignoreDuplicates: true },
    );
  ensure(!insertError, 'publication insert');
  const { data: existing, error: readError } = await db
    .from('intelligence_review_publications')
    .select('snapshot')
    .eq('company_id', binding.companyId)
    .eq('quote_id', binding.quoteId)
    .eq('snapshot_sha256', pointer.snapshotSha256)
    .maybeSingle();
  ensure(
    !readError && existing && sha256(utf8(existing.snapshot)) === pointer.snapshotSha256,
    'immutable publication conflict',
  );
  const { error: pointerError } = await db
    .from('intelligence_review_pointers')
    .upsert(
      {
        company_id: binding.companyId,
        quote_id: binding.quoteId,
        snapshot_sha256: pointer.snapshotSha256,
        updated_by: binding.userId,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'company_id,quote_id' },
    );
  ensure(!pointerError, 'review pointer swap');
  const current = await readDbReviewPointer(db, binding);
  ensure(
    current && current.snapshotSha256 === pointer.snapshotSha256,
    'pointer swap not confirmed',
  );
  return current;
}

// ---------------- rescan-tolerance settings layers ----------------

/** Read the company/user/project layer rows for this pilot actor and build the
 * trusted SettingsPacket shape consumed by resolveReviewSettings. Returns
 * undefined when no layer is configured (port must then stay absent). */
export async function readDbSettingsPacket(
  db: SupabaseClient,
  binding: PilotBinding,
  scope: QuoteScope,
): Promise<SettingsPacket | undefined> {
  const { data, error } = await db
    .from('intelligence_review_settings')
    .select('layer,revision,rescan_policy,user_id,quote_id')
    .eq('company_id', binding.companyId)
    .order('revision');
  ensure(!error && Array.isArray(data), 'review settings read');
  const layers = { company: undefined, user: undefined, project: undefined } as Partial<
    Record<'company' | 'user' | 'project', { revision: number; rescan_policy: unknown }>
  >;
  for (const row of data) {
    const layer = row.layer as 'company' | 'user' | 'project';
    const isCompany = layer === 'company' && row.user_id === null && row.quote_id === null;
    const isUser = layer === 'user' && row.user_id === binding.userId && row.quote_id === null;
    const isProject =
      layer === 'project' && row.user_id === binding.userId && row.quote_id === scope.quoteId;
    ensure(isCompany || isUser || isProject, 'review settings layer scope');
    ensure(layers[layer] === undefined, 'review settings layer duplicate');
    layers[layer] = {
      revision: integer(row.revision, 'settings revision', 1),
      rescan_policy: row.rescan_policy,
    };
  }
  if (!layers.company && !layers.user && !layers.project) return undefined;
  const packet: SettingsPacket = { version: 1, scope, userId: binding.userId };
  if (layers.company)
    packet.company = {
      revision: layers.company.revision,
      rescanPolicy: layers.company.rescan_policy as SettingsPacket['company'] extends undefined
        ? never
        : NonNullable<SettingsPacket['company']>['rescanPolicy'],
    };
  if (layers.user)
    packet.user = {
      revision: layers.user.revision,
      rescanPolicy: layers.user.rescan_policy as SettingsPacket['user'] extends undefined
        ? never
        : NonNullable<SettingsPacket['user']>['rescanPolicy'],
    };
  if (layers.project)
    packet.project = {
      revision: layers.project.revision,
      rescanPolicy: layers.project.rescan_policy as SettingsPacket['project'] extends undefined
        ? never
        : NonNullable<SettingsPacket['project']>['rescanPolicy'],
    };
  return packet;
}

// ---------------- native acquisition receipts ----------------

export type ScanAttemptInput = {
  attemptNo: number;
  engine: 'native-vector';
  engineVersion: string;
  sourceId: string;
  sourceSha256: string;
  attachmentRevision: string;
  pageIndex: number;
  rasterSha256: string;
  rasterWidth: number;
  rasterHeight: number;
  head: string | null;
  captureSha256: string | null;
  captureRecord?: string;
  revisionPayload?: string;
  rawReadings: unknown;
  findings: unknown;
  status: 'complete' | 'failed';
  error?: string;
};

/** Immutable receipt insert. The unique (company, quote, attempt_no) slot key
 * makes a concurrent double-fire loud instead of silently forking evidence.
 * Complete attempts carry the exact capture/revision byte streams; failed
 * attempts carry only the error and raster identity. */
export async function recordDbScanAttempt(
  db: SupabaseClient,
  binding: PilotBinding,
  scope: QuoteScope,
  attempt: ScanAttemptInput,
): Promise<void> {
  const s = parseScope(scope);
  ensure(
    sameScope(
      s,
      parseScope({ kind: 'quote', companyId: binding.companyId, quoteId: binding.quoteId }),
    ),
    'attempt scope',
  );
  id(attempt.sourceId, 'attempt source');
  hash(attempt.sourceSha256, 'attempt source hash');
  hash(attempt.rasterSha256, 'attempt raster hash');
  integer(attempt.pageIndex, 'attempt page', 0, 200);
  integer(attempt.attemptNo, 'attempt slot', 1, 10);
  integer(attempt.rasterWidth, 'attempt raster width', 1, 20000);
  integer(attempt.rasterHeight, 'attempt raster height', 1, 20000);
  ensure(
    attempt.engine === 'native-vector' &&
      typeof attempt.engineVersion === 'string' &&
      attempt.engineVersion.length > 0 &&
      attempt.engineVersion.length <= 64,
    'attempt engine',
  );
  ensure(attempt.status === 'complete' || attempt.status === 'failed', 'attempt status');
  if (attempt.status === 'complete') {
    ensure(attempt.head !== null && /^[a-f0-9]{64}$/.test(attempt.head), 'attempt head');
    ensure(
      attempt.captureSha256 !== null && /^[a-f0-9]{64}$/.test(attempt.captureSha256),
      'attempt capture hash',
    );
    ensure(
      typeof attempt.captureRecord === 'string' &&
        attempt.captureRecord.length > 0 &&
        attempt.captureRecord.length <= 1_000_000,
      'attempt capture record',
    );
    ensure(sha256(utf8(attempt.captureRecord)) === attempt.captureSha256, 'attempt capture bytes');
    ensure(
      typeof attempt.revisionPayload === 'string' &&
        attempt.revisionPayload.length > 0 &&
        attempt.revisionPayload.length <= 1_000_000,
      'attempt revision payload',
    );
    ensure(attempt.error === undefined, 'attempt error on success');
  } else {
    ensure(
      typeof attempt.error === 'string' && attempt.error.length > 0 && attempt.error.length <= 2000,
      'attempt failure reason',
    );
    ensure(
      attempt.captureRecord === undefined && attempt.revisionPayload === undefined,
      'attempt failure payload',
    );
  }
  const { error } = await db
    .from('intelligence_scan_attempts')
    .insert({
      company_id: binding.companyId,
      user_id: binding.userId,
      quote_id: binding.quoteId,
      attempt_no: attempt.attemptNo,
      engine: attempt.engine,
      engine_version: attempt.engineVersion,
      source_id: attempt.sourceId,
      source_sha256: attempt.sourceSha256,
      attachment_revision: attempt.attachmentRevision,
      page_index: attempt.pageIndex,
      raster_sha256: attempt.rasterSha256,
      raster_width: attempt.rasterWidth,
      raster_height: attempt.rasterHeight,
      status: attempt.status,
      head: attempt.status === 'complete' ? attempt.head : null,
      capture_sha256: attempt.status === 'complete' ? attempt.captureSha256 : null,
      capture_record: attempt.captureRecord ?? null,
      revision_payload: attempt.revisionPayload ?? null,
      raw_readings: attempt.rawReadings ?? null,
      findings: attempt.findings ?? [],
      error: attempt.error ?? null,
      completed_at: new Date().toISOString(),
    });
  ensure(!error, 'scan attempt insert');
}

export type ScanAttemptRow = {
  attempt_no: number;
  engine: string;
  engine_version: string;
  source_id: string;
  source_sha256: string;
  attachment_revision: string;
  page_index: number;
  raster_sha256: string;
  raster_width: number;
  raster_height: number;
  status: string;
  head: string | null;
  capture_sha256: string | null;
  capture_record: string | null;
  revision_payload: string | null;
  raw_readings: unknown;
  findings: unknown;
  error: string | null;
  started_at: string;
  completed_at: string | null;
};

/** Ordered read of the immutable receipts for a pilot quote. */
export async function readDbScanAttempts(
  db: SupabaseClient,
  scope: QuoteScope,
): Promise<ScanAttemptRow[]> {
  const { data, error } = await db
    .from('intelligence_scan_attempts')
    .select(
      'attempt_no,engine,engine_version,source_id,source_sha256,attachment_revision,page_index,raster_sha256,raster_width,raster_height,status,head,capture_sha256,capture_record,revision_payload,raw_readings,findings,error,started_at,completed_at',
    )
    .eq('company_id', scope.companyId)
    .eq('quote_id', scope.quoteId)
    .order('attempt_no');
  ensure(!error && Array.isArray(data) && data.length <= 10, 'scan attempt inventory');
  return data as unknown as ScanAttemptRow[];
}

// ---------------- artifact reader (capture records + attachment bytes) ----------------

/** DB artifact reader for verifyRescanArtifacts: capture records reconstruct
 * byte-exact from their receipt row; attachment/source bytes download from
 * private quote storage and hash-match. Attachment loads are cached by path. */
export function dbArtifactReader(
  db: SupabaseClient,
  scope: QuoteScope,
  loadAttachments: () => Promise<
    Array<{ path: string; size: number; read: (path: string) => Promise<Uint8Array> }>
  >,
): ArtifactReader {
  const captures = new Map<string, Uint8Array>();
  let attachments:
    | Array<{ path: string; size: number; bytes: Uint8Array; sha: string }>
    | undefined;
  return async (sha256Hash: string, maxBytes: number) => {
    hash(sha256Hash, 'artifact hash');
    integer(maxBytes, 'artifact limit', 1, 64 * 1024 * 1024);
    const fromCapture = async () => {
      if (!captures.size) {
        for (const row of await readDbScanAttempts(db, scope)) {
          if (row.capture_sha256 && row.capture_record) {
            const b = utf8(row.capture_record);
            ensure(sha256(b) === row.capture_sha256, 'stored capture integrity');
            captures.set(row.capture_sha256, b);
          }
        }
      }
      return captures.get(sha256Hash) ?? null;
    };
    const fromAttachments = async () => {
      if (!attachments) {
        const files = await loadAttachments();
        attachments = [];
        for (const f of files) {
          const b = await f.read(f.path);
          ensure(b.byteLength > 0 && b.byteLength === f.size, 'attachment bytes');
          attachments.push({ path: f.path, size: f.size, bytes: b, sha: sha256(b) });
        }
      }
      return attachments.find((a) => a.sha === sha256Hash)?.bytes ?? null;
    };
    const bytes = (await fromCapture()) ?? (await fromAttachments());
    ensure(bytes, 'artifact missing');
    ensure(bytes.byteLength > 0 && bytes.byteLength <= maxBytes, 'artifact size');
    ensure(sha256(bytes) === sha256Hash, 'artifact bytes changed');
    return bytes;
  };
}
