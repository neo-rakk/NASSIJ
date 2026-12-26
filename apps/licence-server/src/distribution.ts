// Published packages. Files live outside the application; only holders of a usable title download them.
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { copyFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { signManifest, versionSchema } from '../../../packages/contracts/src/distribution-v1.ts';
import { transaction } from '../../../packages/shared/src/database.ts';
import { RequestError } from '../../../packages/shared/src/runtime.ts';
import { record } from './register.ts';

type Signer = { privateKey: CryptoKey; keyId: string };

async function digest(path: string) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
  return hash.digest('hex');
}

export async function publishDistribution(pool: Pool, signer: Signer, directory: string,
  input: { file: string; version: string; operator: string }) {
  const version = versionSchema.safeParse(input.version);
  if (!version.success) throw new RequestError(422, 'INVALID_REQUEST');
  const id = randomUUID();
  return transaction(pool, async (db) => {
    const [existing] = await db.execute<RowDataPacket[]>('SELECT id FROM distribution WHERE version=? FOR UPDATE', [version.data]);
    if (existing.length) throw new RequestError(409, 'ALREADY_EXISTS');
    // The stored copy is what gets measured and signed, not the file the operator may still be changing.
    const stored = join(directory, id);
    await copyFile(input.file, stored);
    const bytes = (await stat(stored)).size;
    const sha256 = await digest(stored);
    const manifest = await signManifest({ environment: 'recette', iss: 'urn:nassij:licences:recette',
      iat: Math.floor(Date.now() / 1000), version: version.data, bytes, sha256 }, signer.privateKey, signer.keyId);
    await db.execute('INSERT INTO distribution (id,version,bytes,sha256,manifest) VALUES (?,?,?,?,?)',
      [id, version.data, bytes, sha256, manifest]);
    await record(db, id, 'distribution.published', input.operator, { version: version.data, sha256 });
    return { id, version: version.data, sha256 };
  });
}

export async function withdrawDistribution(pool: Pool, input: { id: string; reason: string; operator: string }) {
  return transaction(pool, async (db) => {
    const [rows] = await db.execute<RowDataPacket[]>(
      'SELECT id FROM distribution WHERE id=? AND withdrawn_at IS NULL FOR UPDATE', [input.id]);
    if (!rows.length) throw new RequestError(404, 'NOT_FOUND');
    await db.execute('UPDATE distribution SET withdrawn_at=UTC_TIMESTAMP(3) WHERE id=?', [input.id]);
    await record(db, input.id, 'distribution.withdrawn', input.operator, { reason: input.reason });
    return { withdrawn: true };
  });
}

export type Distribution = RowDataPacket & { id: string; version: string; bytes: number; sha256: string; manifest: string };

// A title neither revoked nor past its commercial end. Nothing is offered to an account without one.
async function entitled(pool: Pool, customer: string) {
  const [rows] = await pool.execute<RowDataPacket[]>(
    `SELECT id FROM title WHERE customer_id=? AND revoked_at IS NULL
     AND (valid_until IS NULL OR valid_until>UTC_TIMESTAMP(3)) LIMIT 1`, [customer]);
  return rows.length > 0;
}

export async function availableDistributions(pool: Pool, customer: string) {
  if (!await entitled(pool, customer)) return [];
  const [rows] = await pool.query<Distribution[]>(
    'SELECT id,version,bytes,sha256,manifest FROM distribution WHERE withdrawn_at IS NULL ORDER BY published_at DESC LIMIT 5');
  return rows;
}

export async function customerDistribution(pool: Pool, customer: string, id: string) {
  if (!await entitled(pool, customer)) throw new RequestError(403, 'TITLE_REQUIRED');
  const [rows] = await pool.execute<Distribution[]>(
    'SELECT id,version,bytes,sha256,manifest FROM distribution WHERE id=? AND withdrawn_at IS NULL', [id]);
  if (!rows[0]) throw new RequestError(404, 'NOT_FOUND');
  return rows[0];
}
