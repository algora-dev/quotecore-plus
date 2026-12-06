import 'server-only';
import { createHash } from 'node:crypto';
import { open } from 'node:fs/promises';
import { constants } from 'node:fs';
import { isAbsolute } from 'node:path';
import { readPrivateEvidenceArtifact } from '../../intelligence/quantities/private-evidence-files';
import type { SupabaseClient } from '@supabase/supabase-js';
import { requestAccess, freshAccess } from '../v2/runtime.server';
import { requireEdits } from '../v2/actions.server';
import { WORKFLOW_SECTIONS } from './contracts';
import { readAssistantLibraryCatalog } from './service.server';
import { readWorkflowEpoch } from '../workflow-controller/configuration.server';
import { ensure, id, text } from '../../intelligence/contracts/validation';
import { BUCKETS } from '../../storage/buckets';
import { getSignedUrl } from '../../storage/helpers';
import {
  readReviewPointer,
  readPublishedSnapshot,
} from '../../intelligence/quantities/pilot-publication';
import {
  readDbReviewPointer,
  readDbPublishedSnapshot,
  readDbSettingsPacket,
  publishReviewedSnapshotToDb,
  dbArtifactReader,
  type PreparedPublication,
} from '../../intelligence/pilot/db-publication';
import { mintQuoteDocumentUploadUrl } from '../../files/signed-upload';
import { saveFileMetadata } from '../../files/storage-actions';
import { MAX_SOURCE_BYTES } from '../../intelligence/contracts/evidence';
import {
  assertReviewedAttachments,
  checkIntakeFiles,
  checkPilotPlanFiles,
  checkPilotPath,
  inspectUpload,
  inspectExpectedUpload,
  captureStableOriginals,
  PILOT_FILE_LIMIT,
  PILOT_PACKET_LIMIT,
  pilotReviewMessage,
  type PilotFile,
  type IntakeView,
} from '../../intelligence/quantities/pilot-intake';
import { digest } from '../../intelligence/policy/approval';
import {
  parsePilotBinding,
  runAuthenticatedNativeReview,
  captureAuthorizedNativeState,
  type NativeSnapshot,
  type InventoryRow,
  type PilotJob,
  type PilotPorts,
  type QuoteScope,
  assertPilotActor,
  assertPilotJob,
} from '../../intelligence/quantities/native-mount';
/** Explicit server-only file mount. Immutable by hash, bounded, regular file,
 * no symlink on final path. Installer must mount outside repo/public, read-only. */
async function readPrivateSnapshot(): Promise<Uint8Array> {
  const path = process.env.QC_INTELLIGENCE_SNAPSHOT_PATH;
  ensure(path && isAbsolute(path), 'private snapshot path');
  const f = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await f.stat();
    ensure(stat.isFile() && stat.size > 0 && stat.size <= 2_000_000, 'private snapshot size');
    const buffer = Buffer.alloc(stat.size);
    let offset = 0;
    while (offset < buffer.length) {
      const { bytesRead } = await f.read(buffer, offset, buffer.length - offset, offset);
      ensure(bytesRead > 0, 'snapshot shortened');
      offset += bytesRead;
    }
    const extra = Buffer.alloc(1);
    ensure((await f.read(extra, 0, 1, offset)).bytesRead === 0, 'snapshot grew');
    return buffer;
  } finally {
    await f.close();
  }
}
/** Count-exact reads (rather than assume a short PostgREST page means EOF).
 * Bounded active company inventory includes items excluded from assistant mapping.
 * Select only identifiers, labels, measurement type and revision fields, no rates. */
async function readInventory(client: SupabaseClient, companyId: string): Promise<InventoryRow[]> {
  const load = async (table: 'component_library' | 'component_collections', fields: string) => {
    const rows: Record<string, unknown>[] = [];
    let expected: number | null = null;
    do {
      let query = client
        .from(table)
        .select(fields, { count: 'exact' })
        .eq('company_id', companyId)
        .order('id')
        .range(rows.length, rows.length + 199);
      if (table === 'component_library') query = query.eq('is_active', true);
      const { data, error, count } = await query;
      ensure(
        !error &&
          Array.isArray(data) &&
          typeof count === 'number' &&
          Number.isSafeInteger(count) &&
          count >= 0 &&
          count <= 1000,
        'complete native setup inventory',
      );
      if (expected === null) expected = count;
      ensure(expected === count, 'inventory count changed');
      ensure(
        rows.length + data.length <= expected && (data.length > 0 || rows.length === expected),
        'inventory pagination incomplete',
      );
      rows.push(...(data as unknown as Record<string, unknown>[]));
    } while (rows.length < expected!);
    ensure(new Set(rows.map((r) => r.id)).size === rows.length, 'duplicate inventory IDs');
    return rows;
  };
  const [items, libs] = await Promise.all([
    load(
      'component_library',
      'id,collection_id,name,assistant_call_name,measurement_type,updated_at,component_type,cover_width_mm,depth_value_mm,height_value_mm,default_pitch_type,default_waste_fixed,default_waste_percent,default_waste_type,waste_unit,pack_coverage_m2,pack_size,pricing_strategy,quantity_display,sold_by,flashing_ids,supplier_profile_id,takeoff_slot,is_takeoff_default,eligible_for_orders',
    ),
    load('component_collections', 'id,name,assistant_call_name,unit_system,updated_at'),
  ]);
  const byId = new Map(libs.map((r) => [r.id, r]));
  const str = (v: unknown) => {
    ensure(typeof v === 'string' && v.length > 0, 'native inventory field');
    return v;
  };
  const nullable = (v: unknown) => (v === null ? null : str(v));
  return items.map((i) => {
    const l = byId.get(i.collection_id);
    ensure(l, 'active item has no authorized collection');
    return {
      libraryId: str(l.id),
      itemId: str(i.id),
      libraryName: str(l.name),
      itemName: str(i.name),
      libraryRevision: str(l.updated_at),
      itemRevision: str(i.updated_at),
      libraryCallName: nullable(l.assistant_call_name),
      itemCallName: nullable(i.assistant_call_name),
      unitSystem: str(l.unit_system),
      measurementType: str(i.measurement_type),
      quantitySettingsHash: digest(i),
    };
  });
}
async function pilotContext(workspaceSlug: string, quoteId: string) {
  const binding = parsePilotBinding(process.env);
  ensure(binding, 'experimental native review disabled');
  // Refuse unrelated URLs before attempting authentication or any data reads.
  ensure(
    workspaceSlug === binding.workspaceSlug && quoteId === binding.quoteId,
    'pilot job not enabled',
  );
  const { client, access } = await requestAccess('p4');
  const db = client as unknown as SupabaseClient;
  const authorize = async () => {
    const {
      data: { user },
      error,
    } = await client.auth.getUser();
    ensure(!error && user?.id === access.userId, 'authenticated user required');
    const a = await freshAccess(db, access, 'p4');
    requireEdits(a, WORKFLOW_SECTIONS);
    return a;
  };
  const bindingScope = (): QuoteScope => ({
    kind: 'quote',
    companyId: binding.companyId,
    quoteId: binding.quoteId,
  });
  // Settings: operator file layers when configured, otherwise the Phase 1B
  // revisioned DB layers (port stays absent when no layer row exists).
  const settingsPort =
    process.env.QC_INTELLIGENCE_SETTINGS_SHA256 || process.env.QC_INTELLIGENCE_SETTINGS_DIR
      ? {
          readSettings: async () => {
            const expected = process.env.QC_INTELLIGENCE_SETTINGS_SHA256;
            ensure(expected && /^[a-f0-9]{64}$/.test(expected), 'settings identity');
            const bytes = await readPrivateEvidenceArtifact(
              process.env.QC_INTELLIGENCE_SETTINGS_DIR,
              expected,
              65536,
            );
            ensure(
              createHash('sha256').update(bytes).digest('hex') === expected,
              'settings hash mismatch',
            );
            return JSON.parse(Buffer.from(bytes).toString('utf8'));
          },
        }
      : (await readDbSettingsPacket(db, binding, bindingScope())) !== undefined
        ? {
            readSettings: async () => {
              const packet = await readDbSettingsPacket(db, binding, bindingScope());
              ensure(packet !== undefined, 'configured review settings unavailable');
              return packet;
            },
          }
        : {};
  // Artifacts: operator evidence directory when configured, otherwise the DB
  // reader (capture records from receipt rows + attachment bytes from storage).
  const artifactPort = process.env.QC_INTELLIGENCE_EVIDENCE_DIR
    ? {
        readArtifact: (h: string, m: number) =>
          readPrivateEvidenceArtifact(process.env.QC_INTELLIGENCE_EVIDENCE_DIR, h, m),
      }
    : {
        readArtifact: dbArtifactReader(db, bindingScope(), async () =>
          (await readOriginalRows(db, bindingScope())).map((f) => ({
            path: f.path,
            size: f.size,
            read: (p) => downloadBytes(db, p, f.size),
          })),
        ),
      };
  const ports: PilotPorts = {
    authorize,
    readJob: async (s) => {
      const { data, error } = await client
        .from('quotes')
        .select('id,company_id,status,updated_at,measurement_system')
        .eq('id', s.quoteId)
        .eq('company_id', s.companyId)
        .maybeSingle();
      ensure(!error && data, 'authorized quote required');
      return {
        id: data.id,
        companyId: data.company_id,
        status: data.status,
        updatedAt: data.updated_at,
        measurementSystem: data.measurement_system,
      } satisfies PilotJob;
    },
    readSnapshot: readPrivateSnapshot,
    verifyOriginalAttachments: async (s, snapshot) =>
      assertReviewedAttachments(
        snapshot,
        await captureStableOriginals(
          s,
          () => readOriginalRows(db, s),
          (f) => downloadBytes(db, f.path, f.size),
        ),
      ),
    ...settingsPort,
    ...artifactPort,
    readNative: async (s) => {
      const a = await authorize();
      const epoch = await readWorkflowEpoch(db, s.companyId);
      const [catalog, inventory] = await Promise.all([
        readAssistantLibraryCatalog(db, a),
        readInventory(db, s.companyId),
      ]);
      ensure((await readWorkflowEpoch(db, s.companyId)) === epoch, 'native workflow changed');
      await authorize();
      return { epoch, catalog, inventory } satisfies NativeSnapshot;
    },
  };
  return { binding, ports, db };
}
export async function requestNativeQuantityReview(
  workspaceSlug: string,
  quoteId: string,
  payload: unknown,
) {
  const { binding, ports, db } = await pilotContext(workspaceSlug, quoteId);
  const root = process.env.QC_INTELLIGENCE_PUBLICATION_DIR;
  if (!root) {
    if (process.env.QC_INTELLIGENCE_SNAPSHOT_PATH)
      return runAuthenticatedNativeReview(binding, workspaceSlug, quoteId, ports, payload, true);
    // DB-backed publication (owner-facing serverless path): the atomic pointer
    // row and immutable content rows replace the operator filesystem directory.
    const actor = await ports.authorize();
    const scope = assertPilotActor(binding, actor, workspaceSlug, quoteId);
    assertPilotJob(scope, await ports.readJob(scope));
    const pointer = await readDbReviewPointer(db, binding);
    ensure(pointer !== null, pilotReviewMessage());
    return runAuthenticatedNativeReview(
      { ...binding, fileSha256: pointer.snapshotSha256 },
      workspaceSlug,
      quoteId,
      {
        ...ports,
        readSnapshot: () => readDbPublishedSnapshot(db, binding, pointer.snapshotSha256),
      },
      payload,
      true,
    );
  }
  const actor = await ports.authorize();
  const scope = assertPilotActor(binding, actor, workspaceSlug, quoteId);
  assertPilotJob(scope, await ports.readJob(scope));
  const pointer = await readReviewPointer(root, binding);
  return runAuthenticatedNativeReview(
    { ...binding, fileSha256: pointer.snapshotSha256 },
    workspaceSlug,
    quoteId,
    { ...ports, readSnapshot: () => readPublishedSnapshot(root, binding, pointer.snapshotSha256) },
    payload,
    true,
  );
}
/** Server-only, operator test harness helper. Not a Next Server Action or route.
 * Does not read the private snapshot, write records, or return commercial rates.
 * Never expose via client code; operator exports only to private local storage. */
export async function captureNativeReviewInventory(workspaceSlug: string, quoteId: string) {
  const { binding, ports } = await pilotContext(workspaceSlug, quoteId);
  return captureAuthorizedNativeState(binding, workspaceSlug, quoteId, ports);
}

/** Intake is independent of the reviewed sidecar, so a new empty job can open.
 * All entrypoints reuse the exact native pilot authorization and draft gate. */
async function authorizedIntake(workspaceSlug: string, quoteId: string) {
  const { binding, ports, db } = await pilotContext(workspaceSlug, quoteId);
  const actor = await ports.authorize();
  const scope = assertPilotActor(binding, actor, workspaceSlug, quoteId);
  const check = async () => {
    const fresh = await ports.authorize();
    assertPilotActor(binding, fresh, workspaceSlug, quoteId);
    ensure(fresh.permissionRevision === actor.permissionRevision, 'permissions changed');
    assertPilotJob(scope, await ports.readJob(scope));
  };
  await check();
  return { db, scope, check, recoveryScope: digest({ scope, user: actor.userId }) };
}
async function readOriginalRows(db: SupabaseClient, scope: QuoteScope): Promise<PilotFile[]> {
  const { data, error, count } = await db
    .from('quote_files')
    .select(
      'id,company_id,quote_id,file_type,file_name,file_size,mime_type,storage_path,uploaded_at',
      { count: 'exact' },
    )
    .eq('company_id', scope.companyId)
    .eq('quote_id', scope.quoteId)
    .eq('file_type', 'supporting')
    .eq('mime_type', 'application/pdf')
    .order('id')
    .limit(PILOT_FILE_LIMIT + 1);
  ensure(
    !error &&
      Array.isArray(data) &&
      typeof count === 'number' &&
      count === data.length &&
      count <= PILOT_FILE_LIMIT,
    'complete original attachment inventory',
  );
  return checkIntakeFiles(
    scope,
    data.map((r) => ({
      id: r.id,
      companyId: r.company_id,
      quoteId: r.quote_id,
      kind: r.file_type,
      name: r.file_name,
      size: r.file_size,
      mime: r.mime_type,
      path: r.storage_path,
      uploadedAt: r.uploaded_at,
    })),
  );
}
async function readPlanPaths(db: SupabaseClient, scope: QuoteScope) {
  const { data, error, count } = await db
    .from('quote_files')
    .select(
      'id,company_id,quote_id,file_type,file_name,file_size,mime_type,storage_path,uploaded_at',
      { count: 'exact' },
    )
    .eq('company_id', scope.companyId)
    .eq('quote_id', scope.quoteId)
    .eq('file_type', 'plan')
    .limit(2);
  ensure(
    !error && Array.isArray(data) && typeof count === 'number' && count === data.length,
    'complete plan attachment inventory',
  );
  return checkPilotPlanFiles(
    scope,
    data.map((r) => ({
      id: r.id,
      companyId: r.company_id,
      quoteId: r.quote_id,
      kind: r.file_type,
      name: r.file_name,
      size: r.file_size,
      mime: r.mime_type,
      path: r.storage_path,
      uploadedAt: r.uploaded_at,
    })),
  ).map((f) => f.path);
}
async function downloadBytes(db: SupabaseClient, path: string, size: number) {
  ensure(Number.isSafeInteger(size) && size > 0 && size <= MAX_SOURCE_BYTES, 'source size');
  const { data, error } = await db.storage.from(BUCKETS.QUOTE_DOCUMENTS).download(path);
  ensure(!error && data && data.size === size, 'private attachment unavailable or changed');
  return new Uint8Array(await data.arrayBuffer());
}
export async function getNativePilotIntake(
  workspaceSlug: string,
  quoteId: string,
): Promise<IntakeView> {
  const { db, scope, check, recoveryScope } = await authorizedIntake(workspaceSlug, quoteId);
  try {
    const [originals, plans] = await Promise.all([
      readOriginalRows(db, scope),
      readPlanPaths(db, scope),
    ]);
    await check();
    return {
      originals: originals.map(({ id, name, size, uploadedAt }) => ({
        id,
        name,
        size,
        uploadedAt,
      })),
      hasPlan: plans.length > 0,
      recoveryScope,
    };
  } catch {
    await check();
    return {
      originals: [],
      hasPlan: false,
      recoveryScope,
      problem:
        'Could not verify the document inventory. Refresh, or ask the pilot operator to check the job attachments and limits.',
    };
  }
}
/** Mint only the original PDF or initial raster for this exact test job. Native
 * storage billing and finalization remain authoritative. No provider call. */
export async function mintNativePilotFile(
  workspaceSlug: string,
  quoteId: string,
  kind: 'original' | 'plan',
  name: string,
  size: number,
) {
  const { db, scope, check } = await authorizedIntake(workspaceSlug, quoteId);
  ensure(kind === 'original' || kind === 'plan', 'upload kind');
  text(name, 'upload name', 512);
  ensure(Number.isSafeInteger(size) && size > 0 && size <= MAX_SOURCE_BYTES, 'upload size');
  if (kind === 'plan') {
    ensure((await readOriginalRows(db, scope)).length > 0, 'original PDF required');
    ensure(!(await readPlanPaths(db, scope)).length, 'plan already attached');
  } else {
    const files = await readOriginalRows(db, scope);
    ensure(
      files.length < PILOT_FILE_LIMIT &&
        files.reduce((n, f) => n + f.size, 0) + size <= PILOT_PACKET_LIMIT,
      'original packet limit',
    );
  }
  await check();
  return mintQuoteDocumentUploadUrl({
    scope: { kind: 'quote', quoteId: scope.quoteId },
    filename: kind === 'original' ? 'original.pdf' : 'plan.png',
    contentType: kind === 'original' ? 'application/pdf' : 'image/png',
    claimedSize: size,
  });
}
export async function finalizeNativePilotFile(
  workspaceSlug: string,
  quoteId: string,
  kind: 'original' | 'plan',
  name: string,
  path: string,
  size: number,
  expectedSha256: string,
) {
  const { db, scope, check } = await authorizedIntake(workspaceSlug, quoteId);
  ensure(kind === 'original' || kind === 'plan', 'upload kind');
  text(name, 'upload name', 512);
  ensure(
    kind === 'original' ? /\.pdf$/i.test(name) : /\.png$/i.test(name),
    'upload name extension',
  );
  checkPilotPath(scope, path, kind);
  const { data: existing, error } = await db
    .from('quote_files')
    .select('id,company_id,quote_id,file_type,file_size,mime_type')
    .eq('storage_path', path)
    .maybeSingle();
  ensure(!error, 'file registration check');
  if (existing)
    ensure(
      existing.company_id === scope.companyId &&
        existing.quote_id === scope.quoteId &&
        existing.file_type === (kind === 'original' ? 'supporting' : 'plan') &&
        existing.file_size === size &&
        existing.mime_type === (kind === 'original' ? 'application/pdf' : 'image/png'),
      'existing file identity',
    );
  if (kind === 'plan') {
    ensure((await readOriginalRows(db, scope)).length > 0, 'original PDF required');
    ensure(
      (await readPlanPaths(db, scope)).every((p) => p === path),
      'plan already attached',
    );
  } else {
    const files = await readOriginalRows(db, scope);
    ensure(
      existing ||
        (files.length < PILOT_FILE_LIMIT &&
          files.reduce((n, f) => n + f.size, 0) + size <= PILOT_PACKET_LIMIT),
      'original packet limit',
    );
  }
  const sha256 = inspectExpectedUpload(
    await downloadBytes(db, path, size),
    kind,
    size,
    expectedSha256,
  );
  await check();
  const saved = existing
    ? { id: existing.id }
    : await saveFileMetadata({
        companyId: scope.companyId,
        quoteId: scope.quoteId,
        fileType: kind === 'original' ? 'supporting' : 'plan',
        fileName: name,
        storagePath: path,
        fileSize: size,
        mimeType: kind === 'original' ? 'application/pdf' : 'image/png',
      });
  const registered =
    kind === 'original'
      ? (await readOriginalRows(db, scope)).some(
          (f) => f.id === saved.id && f.path === path && f.size === size,
        )
      : (await readPlanPaths(db, scope)).includes(path);
  ensure(registered, 'file registration not confirmed');
  await check();
  return { id: saved.id, sha256 };
}
/** Return a short-lived URL for an exact authorized original. Browser checks
 * downloaded bytes against the server digest before calling the existing picker. */
export async function openNativePilotOriginal(
  workspaceSlug: string,
  quoteId: string,
  fileId: string,
) {
  const { db, scope, check } = await authorizedIntake(workspaceSlug, quoteId);
  id(fileId, 'attachment id');
  const file = (await readOriginalRows(db, scope)).find((f) => f.id === fileId);
  ensure(file, 'original attachment missing');
  const sameFile = async () =>
    ensure(
      digest((await readOriginalRows(db, scope)).find((f) => f.id === fileId) ?? null) ===
        digest(file),
      'original attachment changed',
    );
  const sha256 = inspectUpload(
    await downloadBytes(db, file.path, file.size),
    'original',
    file.size,
  );
  await sameFile();
  await check();
  const url = await getSignedUrl(BUCKETS.QUOTE_DOCUMENTS, file.path, 120);
  await sameFile();
  await check();
  return { url, name: file.name, size: file.size, sha256 };
}

/** Authorized operator-only capture for publication input. No browser action. */
export async function captureNativePilotSources(workspaceSlug: string, quoteId: string) {
  const { db, scope, check } = await authorizedIntake(workspaceSlug, quoteId);
  const sources = await captureStableOriginals(
    scope,
    () => readOriginalRows(db, scope),
    (f) => downloadBytes(db, f.path, f.size),
  );
  await check();
  return sources;
}

/** Authorized publication of a fully validated reviewed snapshot to the Phase
 * 1B tables: immutable content row first (conflicts must be byte-identical),
 * then the atomic single-row pointer swap. Not a browser action. */
export async function publishNativePilotSnapshot(
  workspaceSlug: string,
  quoteId: string,
  prepared: PreparedPublication,
) {
  const { binding, ports, db } = await pilotContext(workspaceSlug, quoteId);
  const actor = await ports.authorize();
  const scope = assertPilotActor(binding, actor, workspaceSlug, quoteId);
  assertPilotJob(scope, await ports.readJob(scope));
  return publishReviewedSnapshotToDb(db, binding, prepared);
}
