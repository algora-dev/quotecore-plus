/** Browser-tab retry metadata only. No document bytes, signed URL or token.
 * The server must authenticate and verify bytes on EVERY registration attempt. */
import { MAX_SOURCE_BYTES } from '../contracts/evidence';
export type UploadKind = 'original' | 'plan';
export type PendingUpload = {
  version: 1;
  kind: UploadKind;
  name: string;
  path: string;
  size: number;
  sha256: string;
  startedAt: number;
};
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
export const RETRY_MAX_AGE_MS = 24 * 60 * 60 * 1000;
export function parsePendingUpload(raw: string | null, now = Date.now()): PendingUpload | null {
  if (!raw || raw.length > 2500) return null;
  try {
    const p = JSON.parse(raw) as PendingUpload;
    if (
      !p ||
      p.version !== 1 ||
      !['original', 'plan'].includes(p.kind) ||
      typeof p.name !== 'string' ||
      !p.name.trim() ||
      p.name.length > 512 ||
      typeof p.path !== 'string' ||
      !Number.isSafeInteger(p.size) ||
      p.size < 1 ||
      p.size > MAX_SOURCE_BYTES ||
      typeof p.sha256 !== 'string' ||
      !/^[a-f0-9]{64}$/.test(p.sha256) ||
      !Number.isSafeInteger(p.startedAt) ||
      p.startedAt > now ||
      now - p.startedAt > RETRY_MAX_AGE_MS
    )
      return null;
    const ext = p.kind === 'original' ? 'pdf' : 'png';
    if (
      !new RegExp(`^${UUID}/${UUID}/${UUID}\\.${ext}$`, 'i').test(p.path) ||
      !new RegExp(`\\.${ext}$`, 'i').test(p.name)
    )
      return null;
    return {
      version: 1,
      kind: p.kind,
      name: p.name,
      path: p.path,
      size: p.size,
      sha256: p.sha256,
      startedAt: p.startedAt,
    };
  } catch {
    return null;
  }
}
export function recoveryStorageKey(scopeKey: string) {
  if (!/^[a-f0-9]{64}$/.test(scopeKey)) throw Error('Invalid pilot recovery scope');
  return `qc-intelligence-pending-v1:${scopeKey}`;
}
