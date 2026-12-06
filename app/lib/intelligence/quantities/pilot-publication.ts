/** Isolated operator-owned snapshot publication. Never a browser action.
 * A trusted pointer avoids restarting the app for each reviewed acquisition.
 * Does not acquire scans, approve measurements, or persist canonical takeoffs. */
import { createHash, randomUUID } from 'node:crypto';
import { open, rename, unlink, link } from 'node:fs/promises';
import { constants } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { ensure, hash, id, record } from '../contracts/validation';
import { parseScope, sameScope } from '../contracts/evidence';
import {
  decodeReviewedSnapshot,
  validateReviewedInputs,
  nativeFingerprint,
  type PilotBinding,
  type QuoteScope,
  type NativeSnapshot,
  type ReviewedSnapshot,
} from './native-mount';
import type { ReviewInputs } from './unified-review';
import type { RescanEvidence } from './rescan-evidence';
import { assessRescans } from './rescan-evidence';
import { assertReviewedAttachments, type VerifiedOriginal } from './pilot-intake';
import { readPrivateEvidenceArtifact } from './private-evidence-files';
const POINTER = 'review-current.json';
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
export type ReviewPointer = {
  version: 1;
  scope: QuoteScope;
  userId: string;
  snapshotSha256: string;
};
export function parseReviewPointer(raw: unknown, binding: PilotBinding): ReviewPointer {
  const p = record(raw, 'review pointer', ['version', 'scope', 'userId', 'snapshotSha256']);
  const scope = parseScope(p.scope);
  ensure(
    p.version === 1 &&
      scope.kind === 'quote' &&
      sameScope(scope, { kind: 'quote', companyId: binding.companyId, quoteId: binding.quoteId }) &&
      id(p.userId, 'pointer user') === binding.userId,
    'review pointer scope/actor',
  );
  return {
    version: 1,
    scope,
    userId: binding.userId,
    snapshotSha256: hash(p.snapshotSha256, 'pointer snapshot hash'),
  };
}
export async function readReviewPointer(root: string | undefined, binding: PilotBinding) {
  ensure(root && isAbsolute(root), 'private review publication directory');
  const f = await open(
    join(root, POINTER),
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const stat = await f.stat();
    ensure(stat.isFile() && stat.size > 0 && stat.size <= 4096, 'review pointer size');
    const b = Buffer.alloc(stat.size);
    let n = 0;
    while (n < b.length) {
      const r = await f.read(b, n, b.length - n, n);
      ensure(r.bytesRead > 0, 'review pointer shortened');
      n += r.bytesRead;
    }
    ensure((await f.read(Buffer.alloc(1), 0, 1, n)).bytesRead === 0, 'review pointer grew');
    return parseReviewPointer(
      JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(b)),
      binding,
    );
  } finally {
    await f.close();
  }
}
export async function readPublishedSnapshot(
  root: string | undefined,
  binding: PilotBinding,
  expected: string,
) {
  const current = await readReviewPointer(root, binding);
  ensure(current.snapshotSha256 === expected, 'review publication changed');
  const bytes = await readPrivateEvidenceArtifact(root, expected, 2_000_000);
  ensure(sha(bytes) === expected, 'published snapshot bytes changed');
  ensure(
    (await readReviewPointer(root, binding)).snapshotSha256 === expected,
    'review publication changed',
  );
  return bytes;
}
export type NativePreflight = {
  scope: QuoteScope;
  quoteUpdatedAt: string;
  nativeFingerprint: string;
  native: NativeSnapshot;
  writeAuthorized: false;
};
/** Operator supplies independently reviewed source and native acquisition inputs.
 * Reuse validation of the real review engine, rather than constructing a permissive envelope. */
export function prepareReviewedPublication(
  binding: PilotBinding,
  preflight: NativePreflight,
  inputs: Omit<ReviewInputs, 'packet'>,
  originals: VerifiedOriginal[],
  rescanEvidence?: RescanEvidence,
) {
  const scope = { kind: 'quote', companyId: binding.companyId, quoteId: binding.quoteId } as const;
  ensure(
    sameScope(scope, parseScope(preflight.scope)) &&
      preflight.writeAuthorized === false &&
      Number.isFinite(Date.parse(preflight.quoteUpdatedAt)),
    'native preflight scope/revision',
  );
  ensure(
    preflight.nativeFingerprint === nativeFingerprint(preflight.native),
    'native preflight fingerprint',
  );
  const snapshot: ReviewedSnapshot = {
    version: rescanEvidence ? 2 : 1,
    quoteUpdatedAt: preflight.quoteUpdatedAt,
    nativeFingerprint: preflight.nativeFingerprint,
    inputs,
    ...(rescanEvidence ? { rescanEvidence } : {}),
  };
  const checked = validateReviewedInputs(scope, snapshot, preflight.native);
  assertReviewedAttachments(snapshot, originals);
  if (rescanEvidence) assessRescans(scope, checked.ledger, checked.head, rescanEvidence);
  const bytes = Buffer.from(JSON.stringify(snapshot) + '\n'),
    snapshotSha256 = sha(bytes);
  decodeReviewedSnapshot(bytes, snapshotSha256);
  return {
    bytes,
    pointer: parseReviewPointer(
      { version: 1, scope, userId: binding.userId, snapshotSha256 },
      binding,
    ),
  };
}
/** Single trusted operator, local filesystem only. Immutable hash-named content,
 * atomic pointer replacement. No distributed CAS; no untrusted writers to root. */
export async function publishReviewedSnapshot(
  root: string,
  binding: PilotBinding,
  prepared: ReturnType<typeof prepareReviewedPublication>,
) {
  ensure(isAbsolute(root), 'private review publication directory');
  const pointer = parseReviewPointer(prepared.pointer, binding);
  ensure(sha(prepared.bytes) === pointer.snapshotSha256, 'publication bytes changed');
  decodeReviewedSnapshot(prepared.bytes, pointer.snapshotSha256);
  const path = join(root, pointer.snapshotSha256);
  // Stage and fsync before making a hash-named entry visible. link() is
  // exclusive: a concurrent publication cannot replace immutable content.
  const contentTmp = join(root, `.content-${randomUUID()}.tmp`);
  try {
    const f = await open(contentTmp, 'wx', 0o600);
    try {
      await f.writeFile(prepared.bytes);
      await f.sync();
    } finally {
      await f.close();
    }
    try {
      await link(contentTmp, path);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
      const existing = await readPrivateEvidenceArtifact(root, pointer.snapshotSha256, 2_000_000);
      ensure(sha(existing) === pointer.snapshotSha256, 'immutable publication conflict');
    }
  } finally {
    await unlink(contentTmp).catch(() => undefined);
  }
  const tmp = join(root, `.review-${randomUUID()}.tmp`);
  try {
    const handle = await open(tmp, 'wx', 0o600);
    try {
      await handle.writeFile(JSON.stringify(pointer) + '\n');
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(tmp, join(root, POINTER));
    const dir = await open(root, 'r');
    try {
      await dir.sync();
    } finally {
      await dir.close();
    }
  } finally {
    await unlink(tmp).catch(() => undefined);
  }
  return pointer;
}
