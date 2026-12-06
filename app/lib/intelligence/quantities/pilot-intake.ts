/** B375: private, bounded original-document admission for the isolated pilot.
 * Byte identity is not semantic PDF validity, measurement accuracy or native takeoff equivalence. */
import { createHash } from 'node:crypto';
import { ensure, hash, id, text } from '../contracts/validation';
import { MAX_SOURCE_BYTES } from '../contracts/evidence';
import { digest } from '../policy/approval';
import type { QuoteScope, ReviewedSnapshot } from './native-mount';
export const PILOT_FILE_LIMIT = 20;
export const PILOT_PACKET_LIMIT = 150 * 1024 * 1024;
export type PilotFile = {
  id: string;
  companyId: string;
  quoteId: string;
  kind: string;
  name: string;
  size: number;
  mime: string;
  path: string;
  uploadedAt: string;
};
export type IntakeFile = { id: string; name: string; size: number; uploadedAt: string };
export type IntakeView = {
  originals: IntakeFile[];
  hasPlan: boolean;
  recoveryScope?: string;
  problem?: string;
};
export type VerifiedOriginal = { id: string; sha256: string; revision: string; size: number };
export function checkPilotPath(scope: QuoteScope, path: string, kind: 'original' | 'plan') {
  const prefix = `${scope.companyId}/${scope.quoteId}/`;
  ensure(typeof path === 'string' && path.startsWith(prefix), 'pilot file path');
  const rest = path.slice(prefix.length),
    ext = kind === 'original' ? 'pdf' : 'png';
  ensure(
    new RegExp(`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.${ext}$`, 'i').test(
      rest,
    ),
    'pilot file name',
  );
}
export function isOriginalPdf(f: PilotFile) {
  return f.kind === 'supporting' && f.mime === 'application/pdf' && /\.pdf$/i.test(f.name);
}
export function checkIntakeFiles(scope: QuoteScope, files: PilotFile[]) {
  ensure(Array.isArray(files) && files.length <= PILOT_FILE_LIMIT, 'pilot original file count');
  const ids = new Set<string>(),
    paths = new Set<string>();
  let total = 0;
  for (const f of files) {
    ensure(
      f.companyId === scope.companyId && f.quoteId === scope.quoteId && isOriginalPdf(f),
      'pilot original scope/type',
    );
    id(f.id, 'attachment ID');
    text(f.name, 'attachment name', 512);
    text(f.uploadedAt, 'attachment revision', 100);
    ensure(Number.isFinite(Date.parse(f.uploadedAt)), 'attachment date');
    checkPilotPath(scope, f.path, 'original');
    ensure(!ids.has(f.id) && !paths.has(f.path), 'duplicate attachment');
    ids.add(f.id);
    paths.add(f.path);
    ensure(
      Number.isSafeInteger(f.size) && f.size > 0 && f.size <= MAX_SOURCE_BYTES,
      'attachment size',
    );
    total += f.size;
    ensure(total <= PILOT_PACKET_LIMIT, 'pilot original packet size');
  }
  return files;
}
export function inspectUpload(bytes: Uint8Array, kind: 'original' | 'plan', expectedSize: number) {
  ensure(
    Number.isSafeInteger(expectedSize) &&
      expectedSize > 0 &&
      expectedSize <= MAX_SOURCE_BYTES &&
      bytes.byteLength === expectedSize,
    'uploaded byte size',
  );
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, Math.min(bytes.byteLength, 8));
  ensure(
    kind === 'original'
      ? b.subarray(0, 5).toString() === '%PDF-'
      : b.equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
    'uploaded file signature',
  );
  return createHash('sha256').update(bytes).digest('hex');
}
export async function verifyOriginals(
  scope: QuoteScope,
  files: PilotFile[],
  read: (file: PilotFile) => Promise<Uint8Array>,
): Promise<VerifiedOriginal[]> {
  const safe = checkIntakeFiles(scope, files);
  const result: VerifiedOriginal[] = [];
  for (const f of safe) {
    const sha256 = inspectUpload(await read(f), 'original', f.size);
    result.push({
      id: f.id,
      sha256,
      size: f.size,
      revision: digest({ id: f.id, path: f.path, uploadedAt: f.uploadedAt, sha256 }),
    });
  }
  return result;
}
/** Check EVERY source in retained reconstruction history and each declared scan receipt.
 * Attachment revision is checked against the actual native row proof. Saved native takeoff equivalence still needs operator verification. */
export function assertReviewedAttachments(
  snapshot: ReviewedSnapshot,
  originals: VerifiedOriginal[],
) {
  const sources = snapshot.inputs.ledger.revisions.flatMap((r) =>
    r.binding.sources.map((s) => hash(s.documentHash, 'source document hash')),
  );
  ensure(
    sources.length > 0 && sources.every((h) => originals.some((o) => o.sha256 === h)),
    'original job attachment missing or changed',
  );
  for (const scan of snapshot.rescanEvidence?.scans ?? []) {
    ensure(
      originals.some(
        (o) =>
          o.id === scan.attachmentId &&
          o.sha256 === scan.attachmentSha256 &&
          o.revision === scan.attachmentRevision,
      ),
      'scan attachment missing or changed (including revision)',
    );
  }
  return digest([...originals].sort((a, b) => a.id.localeCompare(b.id)));
}
export function pilotReviewMessage(): string {
  return 'The reviewed measurements are not ready or have changed. Your original documents remain attached. Ask the pilot operator to prepare or refresh the measurement evidence, then reload this page. No quantities were approved.';
}

/** Confirm the same metadata inventory surrounds the byte reads. This is an
 * optimistic change check, not a transactional storage snapshot. */
export async function captureStableOriginals(
  scope: QuoteScope,
  load: () => Promise<PilotFile[]>,
  read: (file: PilotFile) => Promise<Uint8Array>,
) {
  const before = checkIntakeFiles(scope, await load());
  const stable = () => digest([...before].sort((a, b) => a.id.localeCompare(b.id)));
  const initial = stable();
  const originals = await verifyOriginals(scope, before, read);
  const after = checkIntakeFiles(scope, await load());
  ensure(
    initial === digest([...after].sort((a, b) => a.id.localeCompare(b.id))),
    'source inventory changed during byte verification',
  );
  return originals;
}
export function inspectExpectedUpload(
  bytes: Uint8Array,
  kind: 'original' | 'plan',
  size: number,
  expected: string,
) {
  const actual = inspectUpload(bytes, kind, size);
  ensure(
    actual === hash(expected, 'expected uploaded hash'),
    'uploaded bytes differ from selected file',
  );
  return actual;
}

/** The pilot admits exactly one native PNG plan, never ambiguous inventory. */
export function checkPilotPlanFiles(scope: QuoteScope, files: PilotFile[]) {
  ensure(Array.isArray(files) && files.length <= 1, 'pilot plan inventory is ambiguous');
  for (const f of files) {
    ensure(
      f.companyId === scope.companyId &&
        f.quoteId === scope.quoteId &&
        f.kind === 'plan' &&
        f.mime === 'image/png' &&
        /\.png$/i.test(f.name),
      'pilot plan scope/type',
    );
    id(f.id, 'plan ID');
    text(f.name, 'plan name', 512);
    ensure(Number.isFinite(Date.parse(f.uploadedAt)), 'plan date');
    ensure(Number.isSafeInteger(f.size) && f.size > 0 && f.size <= MAX_SOURCE_BYTES, 'plan size');
    checkPilotPath(scope, f.path, 'plan');
  }
  return files;
}
