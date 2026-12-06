/** Read-only local evidence adapter. Only a trusted server host may select root.
 * No symlink on final entry; ancestors must be operator-owned/read-only. */
import { open } from 'node:fs/promises';
import { constants } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { ensure } from '../contracts/validation';
export async function readPrivateEvidenceArtifact(
  root: string | undefined,
  sha256: string,
  maxBytes: number,
): Promise<Uint8Array> {
  ensure(
    root && isAbsolute(root) && /^[a-f0-9]{64}$/.test(sha256),
    'private rescan evidence directory',
  );
  ensure(
    Number.isSafeInteger(maxBytes) && maxBytes > 0 && maxBytes <= 64 * 1024 * 1024,
    'rescan artifact limit',
  );
  const f = await open(
    join(root, sha256),
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const stat = await f.stat();
    ensure(stat.isFile() && stat.size > 0 && stat.size <= maxBytes, 'rescan artifact size');
    const buffer = Buffer.alloc(stat.size);
    let offset = 0;
    while (offset < buffer.length) {
      const { bytesRead } = await f.read(buffer, offset, buffer.length - offset, offset);
      ensure(bytesRead > 0, 'rescan artifact shortened');
      offset += bytesRead;
    }
    ensure((await f.read(Buffer.alloc(1), 0, 1, offset)).bytesRead === 0, 'rescan artifact grew');
    return buffer;
  } finally {
    await f.close();
  }
}
