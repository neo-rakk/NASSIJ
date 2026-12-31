// Published packages. Files live outside the application; only holders of a usable title download them.
import { createHash, randomUUID } from 'node:crypto';
import { constants, createReadStream } from 'node:fs';
import { copyFile, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { decodeJwt } from 'jose';
import type { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { compareStableVersions, releaseNotes, signUpdateManifest, stableVersion } from '../../../packages/contracts/src/distribution-update-v1.ts';
import { signManifest, versionSchema } from '../../../packages/contracts/src/distribution-v1.ts';
import { transaction } from '../../../packages/shared/src/database.ts';
import { RequestError } from '../../../packages/shared/src/runtime.ts';
import { record } from './register.ts';
import { grantOffered, grantReplacement } from './versions.ts';

type Signer = { privateKey: CryptoKey; keyId: string };
export const updatePublication = z.strictObject({
  cpanelFile: z.string().min(1).max(4096),
  sourceMinimum: stableVersion,
  mariaDbMinimum: stableVersion,
  notes: releaseNotes,
});

type Publication = { file: string; version: string; offered: boolean; operator: string;
  update?: z.infer<typeof updatePublication> };

async function digest(path: string) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
  return hash.digest('hex');
}

async function snapshot(source: string, destination: string, created: string[]) {
  const input = await stat(source);
  if (!input.isFile() || input.size === 0) throw new RequestError(422, 'INVALID_PACKAGE');
  await copyFile(source, destination, constants.COPYFILE_EXCL);
  created.push(destination);
  const bytes = (await stat(destination)).size;
  return { bytes, sha256: await digest(destination) };
}

export async function publishDistribution(pool: Pool, signer: Signer, directory: string,
  input: Publication) {
  const version = versionSchema.safeParse(input.version);
  if (!version.success) throw new RequestError(422, 'INVALID_REQUEST');
  const update = input.update;
  if (update && (!stableVersion.safeParse(version.data).success ||
    compareStableVersions(update.sourceMinimum, version.data) >= 0 || input.file === update.cpanelFile)) {
    throw new RequestError(422, 'INVALID_UPDATE_COMPATIBILITY');
  }
  const id = randomUUID();
  const created: string[] = [];
  let readyToCommit = false;
  return transaction(pool, async (db) => {
    const [existing] = await db.execute<RowDataPacket[]>('SELECT id FROM distribution WHERE version=? FOR UPDATE', [version.data]);
    if (existing.length) throw new RequestError(409, 'ALREADY_EXISTS');
    // The stored copy is what gets measured and signed, not the file the operator may still be changing.
    const vps = await snapshot(input.file, join(directory, id), created);
    const envelope = { environment: 'recette' as const, iss: 'urn:nassij:licences:recette',
      iat: Math.floor(Date.now() / 1000), version: version.data };
    const manifest = await signManifest({ ...envelope, ...vps }, signer.privateKey, signer.keyId);
    let updateManifest: string | null = null;
    if (update) {
      const cpanel = await snapshot(update.cpanelFile, join(directory, id + '.cpanel'), created);
      if (cpanel.sha256 === vps.sha256) throw new RequestError(422, 'INVALID_PACKAGE');
      updateManifest = await signUpdateManifest({
        ...envelope, sourceMinimum: update.sourceMinimum, mariaDbMinimum: update.mariaDbMinimum,
        notes: update.notes, files: { cpanel, vps },
      }, signer.privateKey, signer.keyId);
    }
    await db.execute(`INSERT INTO distribution (id,version,bytes,sha256,manifest,offered,update_manifest,update_notes_fr,update_notes_ar)
      VALUES (?,?,?,?,?,?,?,?,?)`,
    [id, version.data, vps.bytes, vps.sha256, manifest, input.offered, updateManifest, update?.notes.fr ?? null, update?.notes.ar ?? null]);
    if (input.offered) await grantOffered(db);
    await record(db, id, 'distribution.published', input.operator,
      { version: version.data, sha256: vps.sha256, offered: input.offered, update: Boolean(updateManifest) });
    readyToCommit = true;
    return { id, version: version.data, sha256: vps.sha256 };
  }).catch(async (error: unknown) => {
    // Keep the snapshots if the outcome of COMMIT is unknown. Only committed releases can reference them.
    if (!readyToCommit) await Promise.allSettled(created.map((path) => rm(path, { force: true })));
    throw error;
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
  update_manifest: string | null; update_notes_fr: string | null; update_notes_ar: string | null;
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
    d.update_manifest,d.update_notes_fr,d.update_notes_ar,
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
  await markObtained(pool, customer, found.version);
  return found;
}

export async function markObtained(pool: Pool, customer: string, version: string) {
  await pool.execute(
    `UPDATE title_version v JOIN title t ON t.id=v.title_id SET v.obtained_at=COALESCE(v.obtained_at,UTC_TIMESTAMP(3))
     WHERE t.customer_id=? AND v.version=? AND t.revoked_at IS NULL AND t.suspended_at IS NULL AND ${current}`, [customer, version]);
}

type EntitledUpdate = RowDataPacket & { id: string; version: string; update_manifest: string; title_id: string };
const updateEntitlements = `SELECT d.id,d.version,d.update_manifest,a.title_id FROM activation a
     JOIN title t ON t.id=a.title_id JOIN title_version v ON v.title_id=t.id
     JOIN distribution d ON d.version=v.version
     WHERE a.id=? AND a.state='active' AND t.revoked_at IS NULL AND t.suspended_at IS NULL AND ${current}
       AND d.withdrawn_at IS NULL AND d.archived_at IS NULL AND d.update_manifest IS NOT NULL`;

function supportsVersion(row: EntitledUpdate, running: string) {
  if (!stableVersion.safeParse(row.version).success || compareStableVersions(row.version, running) <= 0) return false;
  try {
    const source = stableVersion.parse(decodeJwt(row.update_manifest)['sourceMinimum']);
    return compareStableVersions(source, running) <= 0;
  } catch {
    return false;
  }
}

export async function offeredUpdate(pool: Pool, activation: string, running: string) {
  const [rows] = await pool.execute<EntitledUpdate[]>(updateEntitlements, [activation]);
  const eligible = rows.filter((row) => supportsVersion(row, running));
  return eligible.sort((first, second) => compareStableVersions(second.version, first.version))[0]?.update_manifest ?? null;
}

export async function updateArchive(pool: Pool, directory: string, activation: string,
  requested: { version: string; from: string; platform: 'cpanel' | 'vps' }) {
  const [rows] = await pool.execute<EntitledUpdate[]>(updateEntitlements + ' AND d.version=?', [activation, requested.version]);
  const row = rows[0];
  if (!row || !z.uuid().safeParse(row.id).success || !supportsVersion(row, requested.from)) {
    throw new RequestError(404, 'UPDATE_NOT_AVAILABLE');
  }
  const path = join(directory, row.id + (requested.platform === 'cpanel' ? '.cpanel' : ''));
  const info = await stat(path).catch(() => undefined);
  if (!info?.isFile()) throw new RequestError(404, 'UPDATE_NOT_AVAILABLE');
  await pool.execute('UPDATE title_version SET obtained_at=COALESCE(obtained_at,UTC_TIMESTAMP(3)) WHERE title_id=? AND version=?',
    [row.title_id, row.version]);
  return { path, bytes: info.size };
}
