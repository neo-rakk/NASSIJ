// Published packages. Files live outside the application; only holders of a usable title download them.
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { copyFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { signManifest, versionSchema } from '../../../packages/contracts/src/distribution-v1.ts';
import { transaction } from '../../../packages/shared/src/database.ts';
import { RequestError } from '../../../packages/shared/src/runtime.ts';
import { record } from './register.ts';
import { grantOffered, grantReplacement } from './versions.ts';

type Signer = { privateKey: CryptoKey; keyId: string };

async function digest(path: string) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
  return hash.digest('hex');
}

export async function publishDistribution(pool: Pool, signer: Signer, directory: string,
  input: { file: string; version: string; offered: boolean; operator: string }) {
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
    await db.execute('INSERT INTO distribution (id,version,bytes,sha256,manifest,offered) VALUES (?,?,?,?,?,?)',
      [id, version.data, bytes, sha256, manifest, input.offered]);
    if (input.offered) await grantOffered(db);
    await record(db, id, 'distribution.published', input.operator,
      { version: version.data, sha256, offered: input.offered });
    return { id, version: version.data, sha256 };
  });
}

type Withdrawal = { id: string; reason: string; operator: string; security?: boolean; replacedBy?: string };

// A withdrawn package is no longer served; its file and register entries stay. A replacement goes to its holders.
export async function withdrawDistribution(pool: Pool, input: Withdrawal) {
  return transaction(pool, async (db) => {
    const [rows] = await db.execute<(RowDataPacket & { version: string })[]>(
      'SELECT version FROM distribution WHERE id=? AND withdrawn_at IS NULL FOR UPDATE', [input.id]);
    if (!rows[0]) throw new RequestError(404, 'NOT_FOUND');
    if (input.replacedBy) {
      const [next] = await db.execute<RowDataPacket[]>(
        'SELECT id FROM distribution WHERE version=? AND id<>? AND withdrawn_at IS NULL', [input.replacedBy, input.id]);
      if (!next.length) throw new RequestError(422, 'INVALID_REQUEST');
      await grantReplacement(db, rows[0].version, input.replacedBy);
    }
    await db.execute(
      'UPDATE distribution SET withdrawn_at=UTC_TIMESTAMP(3),security_withdrawal=?,withdrawal_reason=? WHERE id=?',
      [input.security ?? false, input.reason, input.id]);
    await record(db, input.id, 'distribution.withdrawn', input.operator,
      { reason: input.reason, security: input.security ?? false, replacedBy: input.replacedBy ?? null });
    return { withdrawn: true };
  });
}

// No longer maintained: holders keep it and are told so.
export async function archiveDistribution(pool: Pool, input: { id: string; operator: string }) {
  return transaction(pool, async (db) => {
    const [result] = await db.execute<ResultSetHeader>(
      'UPDATE distribution SET archived_at=UTC_TIMESTAMP(3) WHERE id=? AND archived_at IS NULL AND withdrawn_at IS NULL',
      [input.id]);
    if (!result.affectedRows) throw new RequestError(404, 'NOT_FOUND');
    await record(db, input.id, 'distribution.archived', input.operator);
    return { archived: true };
  });
}

export type Distribution = RowDataPacket & {
  id: string; version: string; bytes: number; sha256: string; manifest: string;
  basis: 'acquired' | 'offered' | 'replacement'; maintained: number;
  withdrawal: 'security' | 'other' | null; reason: string | null; current: number;
};

const current = '(t.valid_until IS NULL OR t.valid_until>UTC_TIMESTAMP(3))';
// What the account may fetch today: everything registered to a usable title and, after a paid Pro subscription has
// ended, only what was downloaded before. A free title past its end is renewed first; a revoked one gives nothing.
const due = `FROM title t JOIN title_version v ON v.title_id=t.id JOIN distribution d ON d.version=v.version
  WHERE t.customer_id=? AND t.revoked_at IS NULL AND t.suspended_at IS NULL
    AND (${current} OR t.edition='pro' AND t.term='annual' AND v.obtained_at IS NOT NULL)`;
const columns = `SELECT d.id,d.version,d.bytes,d.sha256,d.manifest,MIN(v.basis) AS basis,d.archived_at IS NULL AS maintained,
    IF(d.withdrawn_at IS NULL,NULL,IF(d.security_withdrawal,'security','other')) AS withdrawal,
    d.withdrawal_reason AS reason,MAX(${current}) AS current `;

export async function availableDistributions(pool: Pool, customer: string) {
  const [rows] = await pool.execute<Distribution[]>(columns + due + ' GROUP BY d.id ORDER BY d.published_at DESC', [customer]);
  return rows;
}

export async function customerDistribution(pool: Pool, customer: string, id: string) {
  const [rows] = await pool.execute<Distribution[]>(columns + due + ' AND d.id=? AND d.withdrawn_at IS NULL GROUP BY d.id',
    [customer, id]);
  if (rows[0]) return rows[0];
  const [usable] = await pool.execute<RowDataPacket[]>(
    `SELECT t.id FROM title t WHERE t.customer_id=? AND t.revoked_at IS NULL AND t.suspended_at IS NULL
     AND ${current} LIMIT 1`, [customer]);
  if (!usable.length && !(await availableDistributions(pool, customer)).length) {
    throw new RequestError(403, 'TITLE_REQUIRED');
  }
  throw new RequestError(404, 'NOT_FOUND');
}

// Downloading the package is recorded in the register.
export async function obtainDistribution(pool: Pool, customer: string, id: string) {
  const found = await customerDistribution(pool, customer, id);
  await pool.execute(
    `UPDATE title_version v JOIN title t ON t.id=v.title_id SET v.obtained_at=COALESCE(v.obtained_at,UTC_TIMESTAMP(3))
     WHERE t.customer_id=? AND v.version=? AND t.revoked_at IS NULL AND t.suspended_at IS NULL AND ${current}`, [customer, found.version]);
  return found;
}
