// Which versions each title may obtain (D-OFFRE-005): the one acquired, those the publisher offers afterwards, and
// replacements of a withdrawn one. The register only grows.
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';

const initialVersion = '0.1.0';
const usable = 't.revoked_at IS NULL AND t.suspended_at IS NULL AND (t.valid_until IS NULL OR t.valid_until>UTC_TIMESTAMP(3))';

// The version marketed now is the latest one published and still maintained.
export async function marketedVersion(db: PoolConnection) {
  const [rows] = await db.execute<(RowDataPacket & { version: string })[]>(
    'SELECT version FROM distribution WHERE withdrawn_at IS NULL AND archived_at IS NULL ORDER BY published_at DESC LIMIT 1');
  return rows[0]?.version ?? initialVersion;
}

export async function acquire(db: PoolConnection, title: { id: string; version: string; edition: string }) {
  await db.execute("INSERT INTO title_version (title_id,version,basis,edition) VALUES (?,?,'acquired',?)",
    [title.id, title.version, title.edition]);
}

// Offered versions published after the acquired one, to the titles usable now: all of them, or one being renewed.
export async function grantOffered(db: PoolConnection, title?: string) {
  await db.execute(
    `INSERT IGNORE INTO title_version (title_id,version,basis,edition)
     SELECT t.id,d.version,'offered',t.edition FROM title t JOIN distribution d ON d.offered=1 AND d.withdrawn_at IS NULL
     LEFT JOIN distribution a ON a.version=t.software_version
     WHERE ${usable} AND (a.published_at IS NULL OR d.published_at>a.published_at) AND (? IS NULL OR t.id=?)`,
    [title ?? null, title ?? null]);
}

export async function grantReplacement(db: PoolConnection, withdrawn: string, replacement: string) {
  await db.execute(
    `INSERT IGNORE INTO title_version (title_id,version,basis,edition)
     SELECT v.title_id,?,'replacement',t.edition FROM title_version v JOIN title t ON t.id=v.title_id WHERE v.version=?`,
    [replacement, withdrawn]);
}
