/** B377 DB persistence adapter tests. The mock client implements only the
 * query-builder chains the adapter uses; row uniqueness mirrors the Phase 1B
 * table constraints. Semantics follow the POSIX design: immutable content,
 * pointer-only mutation, loud failure on any drift. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { parseReviewPointer, type ReviewPointer } from '../quantities/pilot-publication';
import type { PilotBinding, QuoteScope } from '../quantities/native-mount';
import { ContractError } from '../contracts/validation';
import {
  readDbReviewPointer,
  readDbPublishedSnapshot,
  publishReviewedSnapshotToDb,
  readDbSettingsPacket,
  recordDbScanAttempt,
  readDbScanAttempts,
  dbArtifactReader,
  type ScanAttemptInput,
} from './db-publication';

const sha256 = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const utf8 = (s: string) => new TextEncoder().encode(s);
const binding: PilotBinding = {
  workspaceSlug: 'pilot',
  companyId: '11111111-1111-1111-1111-111111111111',
  userId: '22222222-2222-2222-2222-222222222222',
  quoteId: '33333333-3333-3333-3333-333333333333',
  fileSha256: 'a'.repeat(64),
};
const scope: QuoteScope = { kind: 'quote', companyId: binding.companyId, quoteId: binding.quoteId };
const pointerFor = (hashValue: string): ReviewPointer =>
  parseReviewPointer(
    {
      version: 1,
      scope: { kind: 'quote', companyId: binding.companyId, quoteId: binding.quoteId },
      userId: binding.userId,
      snapshotSha256: hashValue,
    },
    binding,
  );

type Row = Record<string, unknown>;
function mockDb(initial: Record<string, Row[]> = {}) {
  const store: Record<string, Row[]> = { ...initial };
  const uniqueKeys = (table: string) =>
    table === 'intelligence_review_pointers'
      ? ['company_id', 'quote_id']
      : table === 'intelligence_review_publications'
        ? ['company_id', 'quote_id', 'snapshot_sha256']
        : table === 'intelligence_scan_attempts'
          ? ['company_id', 'quote_id', 'attempt_no']
          : [];
  const client = {
    from(table: string) {
      const rows = () => store[table] ?? (store[table] = []);
      const filters: [string, unknown][] = [];
      let orderBy: string | undefined;
      const query = () => {
        let out = rows().filter((r) => filters.every(([k, v]) => r[k] === v));
        if (orderBy) {
          const col = orderBy;
          out = [...out].sort((a, b) => Number(a[col]) - Number(b[col]));
        }
        return out;
      };
      const apply = (row: Row, opts?: { onConflict?: string; ignoreDuplicates?: boolean }) => {
        const keys = opts?.onConflict
          ? opts.onConflict.split(',').map((s) => s.trim())
          : uniqueKeys(table);
        const existing = rows().find((r) => keys.every((k) => r[k] === row[k]));
        if (existing && opts?.ignoreDuplicates) return;
        if (existing) {
          Object.assign(existing, row);
          return;
        }
        rows().push({ ...row });
      };
      const self: any = {
        select() {
          return self;
        },
        eq(k: string, v: unknown) {
          filters.push([k, v]);
          return self;
        },
        order(k: string) {
          orderBy = k;
          return self;
        },
        maybeSingle() {
          return Promise.resolve({ data: query()[0] ?? null, error: null });
        },
        upsert(row: Row, opts: { onConflict?: string; ignoreDuplicates?: boolean }) {
          apply(row, opts);
          return Promise.resolve({ error: null });
        },
        insert(row: Row) {
          apply(row);
          return Promise.resolve({ error: null });
        },
        then(res: unknown, rej: unknown) {
          return Promise.resolve({ data: query(), error: null }).then(res as never, rej as never);
        },
      };
      return self;
    },
  };
  return { store, client: client as unknown as SupabaseClient };
}

const completeAttempt = (attemptNo: number, captureRecord: string): ScanAttemptInput => ({
  attemptNo,
  engine: 'native-vector',
  engineVersion: 'server-text-v1',
  sourceId: 'src-1',
  sourceSha256: 'b'.repeat(64),
  attachmentRevision: 'rev-1',
  pageIndex: 0,
  rasterSha256: 'c'.repeat(64),
  rasterWidth: 2048,
  rasterHeight: 1536,
  head: 'd'.repeat(64),
  captureSha256: sha256(utf8(captureRecord)),
  captureRecord,
  revisionPayload: JSON.stringify({ schemaVersion: 1, scope, revision: attemptNo }),
  rawReadings: [],
  findings: [],
  status: 'complete',
});

test('publication: no pointer → publish → pointer + byte-exact round-trip → idempotent re-publish', async () => {
  const db = mockDb();
  assert.equal(await readDbReviewPointer(db.client, binding), null);
  const bytes = utf8('{"version":1,"n":1}\n');
  const hash1 = sha256(bytes);
  const out = await publishReviewedSnapshotToDb(db.client, binding, {
    bytes,
    pointer: pointerFor(hash1),
  });
  assert.equal(out.snapshotSha256, hash1);
  assert.equal((await readDbReviewPointer(db.client, binding))?.snapshotSha256, hash1);
  const read = await readDbPublishedSnapshot(db.client, binding, hash1);
  assert.deepEqual([...read], [...bytes]);
  await publishReviewedSnapshotToDb(db.client, binding, { bytes, pointer: pointerFor(hash1) });
  assert.equal(db.store['intelligence_review_publications']?.length, 1);
  const bytes2 = utf8('{"version":1,"n":2}\n');
  const hash2 = sha256(bytes2);
  await publishReviewedSnapshotToDb(db.client, binding, {
    bytes: bytes2,
    pointer: pointerFor(hash2),
  });
  assert.equal((await readDbReviewPointer(db.client, binding))?.snapshotSha256, hash2);
  assert.equal(db.store['intelligence_review_publications']?.length, 2);
});

test('publication: tampered content row fails the hash gate', async () => {
  const db = mockDb();
  const bytes = utf8('{"version":1}\n');
  const hash1 = sha256(bytes);
  await publishReviewedSnapshotToDb(db.client, binding, { bytes, pointer: pointerFor(hash1) });
  db.store['intelligence_review_publications']![0].snapshot = '{"version":2}\n';
  await assert.rejects(() => readDbPublishedSnapshot(db.client, binding, hash1), ContractError);
});

test('publication: foreign actor pointer is rejected by the shared parser', async () => {
  const db = mockDb({
    intelligence_review_pointers: [
      {
        company_id: binding.companyId,
        quote_id: binding.quoteId,
        snapshot_sha256: 'e'.repeat(64),
        updated_by: '99999999-9999-9999-9999-999999999999',
        updated_at: new Date().toISOString(),
      },
    ],
  });
  await assert.rejects(() => readDbReviewPointer(db.client, binding), ContractError);
});

test('settings: absent → undefined; company/user/project layers build the packet; foreign row rejected', async () => {
  const db = mockDb();
  assert.equal(await readDbSettingsPacket(db.client, binding, scope), undefined);
  db.store['intelligence_review_settings'] = [
    {
      company_id: binding.companyId,
      layer: 'company',
      revision: 1,
      rescan_policy: { limitPercent: 1 },
      user_id: null,
      quote_id: null,
    },
    {
      company_id: binding.companyId,
      layer: 'user',
      revision: 2,
      rescan_policy: { limitPercent: 2, reason: 'owner relaxed' },
      user_id: binding.userId,
      quote_id: null,
    },
    {
      company_id: binding.companyId,
      layer: 'project',
      revision: 3,
      rescan_policy: { limitPercent: 0 },
      user_id: binding.userId,
      quote_id: binding.quoteId,
    },
  ];
  const packet = await readDbSettingsPacket(db.client, binding, scope);
  assert.deepEqual(packet?.company, { revision: 1, rescanPolicy: { limitPercent: 1 } });
  assert.deepEqual(packet?.user, {
    revision: 2,
    rescanPolicy: { limitPercent: 2, reason: 'owner relaxed' },
  });
  assert.deepEqual(packet?.project, { revision: 3, rescanPolicy: { limitPercent: 0 } });
  assert.equal(packet?.version, 1);
  db.store['intelligence_review_settings'] = [
    {
      company_id: binding.companyId,
      layer: 'user',
      revision: 1,
      rescan_policy: { limitPercent: 1 },
      user_id: '99999999-9999-9999-9999-999999999999',
      quote_id: null,
    },
  ];
  await assert.rejects(() => readDbSettingsPacket(db.client, binding, scope), ContractError);
});

test('attempts: complete receipt round-trip; capture-hash mismatch and failure-shape violations rejected', async () => {
  const db = mockDb();
  const capture = JSON.stringify({
    version: 1,
    scanId: 'scan-1',
    head: 'd'.repeat(64),
    binding: {},
    input: {},
    rawReadings: [],
  });
  await recordDbScanAttempt(db.client, binding, scope, completeAttempt(1, capture));
  const rows = await readDbScanAttempts(db.client, scope);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, 'complete');
  assert.equal(rows[0].capture_sha256, sha256(utf8(capture)));
  assert.equal(rows[0].capture_record, capture);
  const bad = { ...completeAttempt(2, capture), captureSha256: 'f'.repeat(64) };
  await assert.rejects(() => recordDbScanAttempt(db.client, binding, scope, bad), ContractError);
  const failed: ScanAttemptInput = {
    ...completeAttempt(2, ''),
    status: 'failed',
    error: 'raster unreadable',
    head: null,
    captureSha256: null,
    captureRecord: undefined,
    revisionPayload: undefined,
    rawReadings: null,
  };
  await recordDbScanAttempt(db.client, binding, scope, failed);
  const rows2 = await readDbScanAttempts(db.client, scope);
  assert.equal(rows2.length, 2);
  assert.equal(rows2[1].status, 'failed');
  assert.equal(rows2[1].capture_sha256, null);
  const noReason = { ...failed, error: undefined };
  await assert.rejects(
    () => recordDbScanAttempt(db.client, binding, scope, noReason),
    ContractError,
  );
});

test('artifact reader: capture from receipt row, attachment from loader, unknown hash rejected', async () => {
  const db = mockDb();
  const capture = JSON.stringify({
    version: 1,
    scanId: 'scan-9',
    head: 'd'.repeat(64),
    binding: {},
    input: {},
    rawReadings: [],
  });
  await recordDbScanAttempt(db.client, binding, scope, completeAttempt(1, capture));
  const pdf = utf8('%PDF-totally-real-original');
  const read = dbArtifactReader(db.client, scope, async () => [
    {
      path: `${binding.companyId}/${binding.quoteId}/file.pdf`,
      size: pdf.byteLength,
      read: async () => pdf,
    },
  ]);
  const captureBytes = await read(sha256(utf8(capture)), 1_000_000);
  assert.deepEqual([...captureBytes], [...utf8(capture)]);
  const attachmentBytes = await read(sha256(pdf), 64 * 1024 * 1024);
  assert.deepEqual([...attachmentBytes], [...pdf]);
  await assert.rejects(() => read('0'.repeat(64), 1000), ContractError);
  const sizeMismatch = dbArtifactReader(db.client, scope, async () => [
    { path: 'p', size: 1, read: async () => pdf },
  ]);
  await assert.rejects(() => sizeMismatch(sha256(pdf), 64 * 1024 * 1024), ContractError);
});
