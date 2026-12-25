import { createHash } from 'node:crypto';
import { open } from 'node:fs/promises';
import { importSPKI } from 'jose';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { verifyPublisherDocument } from '../../../packages/contracts/src/licence-v2.ts';

// Editor release material. Each root is installed through a reviewed software release.
const editorRelease = {
  'nassij-licence-trust-v1': { anchors: {} as Readonly<Record<string, string>>, minimumSequence: 1 },
  'nassij-regulatory-v1': { anchors: {} as Readonly<Record<string, string>>, minimumSequence: 1 },
};
type Purpose = keyof typeof editorRelease;
export const publicationHeader = {
  version: z.literal(1),
  sequence: z.int().min(1).max(4_294_967_295),
  iat: z.int().nonnegative(),
  iss: z.literal('urn:nassij:editeur'),
};
export type Publication = { sequence: number; digest: string };

export function fingerprint(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

export async function readEditorFile(path: string, purpose: Purpose) {
  const release = editorRelease[purpose];
  const anchors = new Map(await Promise.all(Object.entries(release.anchors).map(async ([id, pem]) =>
    [id, await importSPKI(pem, 'EdDSA')] as const)));
  if (!anchors.size) throw new Error('NO_EDITOR_TRUST_ANCHOR');
  const file = await open(path, 'r');
  try {
    const info = await file.stat();
    if (!info.isFile() || info.size > 1024 * 1024) throw new Error('INVALID_EDITOR_FILE');
    const buffer = Buffer.alloc(info.size + 1);
    const { bytesRead } = await file.read(buffer, 0, buffer.length, 0);
    if (bytesRead !== info.size) throw new Error('INVALID_EDITOR_FILE');
    const data = await verifyPublisherDocument(new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, bytesRead)).trim(), purpose, anchors);
    if (publicationHeader.sequence.parse(data.sequence) < release.minimumSequence) throw new Error('EDITOR_RELEASE_ROLLBACK');
    return data;
  } finally {
    await file.close();
  }
}

type Checkpoint = RowDataPacket & Publication;

// Call inside the transaction that takes the installation guard for publication or initial setup.
export async function publisherCheckpoint(db: PoolConnection, purpose: Purpose, release: Publication | undefined, update: boolean) {
  const [history] = await db.execute<Checkpoint[]>(
    'SELECT sequence, digest FROM publisher_checkpoint WHERE purpose=? FOR UPDATE', [purpose],
  );
  const last = history[0];
  if (last && (!release || last.sequence > release.sequence ||
    last.sequence === release.sequence && last.digest !== release.digest)) throw new Error('EDITOR_RELEASE_ROLLBACK');
  if (!update && release && (!last || last.sequence !== release.sequence)) throw new Error('EDITOR_RELEASE_NOT_CURRENT');
  if (update && release && (!last || last.sequence < release.sequence)) {
    await db.execute(
      'INSERT INTO publisher_checkpoint VALUES (?,?,?) ON DUPLICATE KEY UPDATE sequence=VALUES(sequence),digest=VALUES(digest)',
      [purpose, release.sequence, release.digest],
    );
  }
}
