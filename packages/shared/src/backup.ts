// Logical backup of one application database, encrypted, written and read with the application's own connection:
// shared hosts do not always offer the database server's tools. Rows are streamed, one JSON line each.
import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { open, readdir, readFile, rm, stat } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip, createGzip } from 'node:zlib';
import type { Connection } from 'mysql2';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { migrate, requireMigrations } from './database.ts';

type Settings = { realm: 'nassij' | 'licence'; migrations: URL; file: string; passphrase: string };

const magic = Buffer.from('NASSIJSB1\n');
const saltBytes = 16;
const ivBytes = 12;
const tagBytes = 16;
const headerBytes = magic.length + saltBytes + ivBytes;
// Open sessions and one-time links of the moment of the backup are not brought back to life.
const transient = new Set(['session', 'customer_session', 'operator_session', 'account_token']);
const managed = new Set(['app_realm', 'schema_migration']);

const derive = (passphrase: string, salt: Buffer) => scryptSync(passphrase, salt, 32, { N: 1 << 15, maxmem: 1 << 26 });
const name = (value: string) => '`' + value.replaceAll('`', '``') + '`';

type Column = { name: string; binary: boolean };
// Generated columns are recomputed by the database.
async function tables(db: PoolConnection) {
  const [rows] = await db.query<(RowDataPacket & { t: string; c: string; type: string })[]>(
    `SELECT c.TABLE_NAME AS t,c.COLUMN_NAME AS c,c.DATA_TYPE AS type FROM information_schema.COLUMNS c
     JOIN information_schema.TABLES b ON b.TABLE_SCHEMA=c.TABLE_SCHEMA AND b.TABLE_NAME=c.TABLE_NAME
     WHERE c.TABLE_SCHEMA=DATABASE() AND b.TABLE_TYPE='BASE TABLE' AND c.EXTRA NOT LIKE '%GENERATED%'
     ORDER BY c.TABLE_NAME,c.ORDINAL_POSITION`);
  const found = new Map<string, Column[]>();
  for (const row of rows) {
    if (managed.has(row.t)) continue;
    const column = { name: row.c, binary: /binary|blob/i.test(row.type) };
    found.set(row.t, [...found.get(row.t) ?? [], column]);
  }
  return found;
}

async function digests(directory: URL) {
  const files = (await readdir(directory)).filter((file) => file.endsWith('.sql')).sort();
  return Promise.all(files.map(async (file) =>
    [file, createHash('sha256').update(await readFile(new URL(file, directory))).digest('hex')] as const));
}

function checkPassphrase(passphrase: string) {
  if (passphrase.length < 15) throw new Error('PASSPHRASE_TOO_SHORT');
}

export async function writeBackupContents(file: string, passphrase: string, lines: AsyncIterable<string>) {
  checkPassphrase(passphrase);
  const salt = randomBytes(saltBytes);
  const iv = randomBytes(ivBytes);
  const header = Buffer.concat([magic, salt, iv]);
  const handle = await open(file, 'wx', 0o600).catch((error: NodeJS.ErrnoException) => {
    throw error.code === 'EEXIST' ? new Error('ALREADY_EXISTS') : error;
  });
  let complete = false;
  try {
    await handle.write(header);
    const cipher = createCipheriv('aes-256-gcm', derive(passphrase, salt), iv).setAAD(header);
    await pipeline(Readable.from(lines), createGzip(), cipher, createWriteStream(file, { flags: 'r+', start: header.length }));
    await handle.write(cipher.getAuthTag(), 0, tagBytes, (await handle.stat()).size);
    await handle.sync();
    complete = true;
  } finally {
    await handle.close();
    if (!complete) await rm(file, { force: true });
  }
}

export async function backup(pool: Pool, settings: Settings) {
  checkPassphrase(settings.passphrase);
  await requireMigrations(pool, settings.realm, settings.migrations);
  const db = await pool.getConnection();
  let count = 0;
  let written = false;
  try {
    await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    await db.query('START TRANSACTION WITH CONSISTENT SNAPSHOT');
    const found = await tables(db);
    const migrations = await digests(settings.migrations);
    async function* lines() {
      yield JSON.stringify({ realm: settings.realm, createdAt: new Date().toISOString(), migrations }) + '\n';
      for (const [table, columns] of found) {
        if (transient.has(table)) continue;
        yield JSON.stringify({ table, columns: columns.map((column) => column.name) }) + '\n';
        const sql = 'SELECT ' + columns.map((column) => name(column.name)).join(',') + ' FROM ' + name(table);
        // Raw bytes of every value: nothing is reinterpreted between the database and the file.
        // The callback-style connection streams rows one by one.
        const rows = (db as unknown as { connection: Connection }).connection.query({ sql, rowsAsArray: true, typeCast: (field) => field.buffer() }).stream();
        for await (const row of rows as AsyncIterable<(Buffer | null)[]>) {
          count++;
          yield JSON.stringify(row.map((value) => value === null ? null : value.toString('base64'))) + '\n';
        }
      }
      yield JSON.stringify({ end: count }) + '\n';
    }
    await writeBackupContents(settings.file, settings.passphrase, lines());
    written = true;
    await db.commit();
  } catch (error) {
    try {
      await db.rollback();
    } finally {
      if (written) await rm(settings.file, { force: true });
    }
    throw error;
  } finally {
    db.release();
  }
  return { rows: count };
}

// The decrypted, decompressed lines of a backup. It fails at the end if a single byte was altered.
export async function* readBackupContents(file: string, passphrase: string) {
  checkPassphrase(passphrase);
  const size = (await stat(file)).size;
  const handle = await open(file, 'r');
  const header = Buffer.alloc(headerBytes);
  const tag = Buffer.alloc(tagBytes);
  try {
    if (size <= headerBytes + tagBytes) throw new Error('BACKUP_UNREADABLE');
    await handle.read(header, 0, headerBytes, 0);
    await handle.read(tag, 0, tagBytes, size - tagBytes);
  } finally {
    await handle.close();
  }
  if (!header.subarray(0, magic.length).equals(magic)) throw new Error('BACKUP_UNREADABLE');
  const salt = header.subarray(magic.length, magic.length + saltBytes);
  const decipher = createDecipheriv('aes-256-gcm', derive(passphrase, salt), header.subarray(magic.length + saltBytes))
    .setAAD(header).setAuthTag(tag);
  const gunzip = createGunzip();
  const done = pipeline(createReadStream(file, { start: headerBytes, end: size - tagBytes - 1 }), decipher, gunzip);
  done.catch(() => undefined);
  try {
    yield* createInterface({ input: gunzip, crlfDelay: Infinity });
    await done;
  } catch {
    throw new Error('BACKUP_UNREADABLE');
  } finally {
    gunzip.destroy();
    await done.catch(() => undefined);
  }
}

type Head = { realm: string; migrations: [string, string][] };

// Restores into a dedicated database that holds nothing yet, with the same version of the application.
export async function restore(pool: Pool, settings: Settings & { occupied: readonly string[] },
  beforeCommit?: (db: PoolConnection) => Promise<void>) {
  checkPassphrase(settings.passphrase);
  // First pass: the whole file is authenticated before anything is written.
  let head: Head | undefined;
  let last = '';
  for await (const line of readBackupContents(settings.file, settings.passphrase)) {
    head ??= JSON.parse(line) as Head;
    last = line;
  }
  if (!head || !last.startsWith('{"end":')) throw new Error('BACKUP_UNREADABLE');
  if (head.realm !== settings.realm ||
    JSON.stringify(head.migrations) !== JSON.stringify(await digests(settings.migrations))) {
    throw new Error('BACKUP_MISMATCH');
  }
  await migrate(pool, settings.realm, settings.migrations);
  const db = await pool.getConnection();
  let count = 0;
  try {
    for (const table of settings.occupied) {
      const [rows] = await db.query<RowDataPacket[]>('SELECT 1 FROM ' + name(table) + ' LIMIT 1');
      if (rows.length) throw new Error('TARGET_NOT_EMPTY');
    }
    const found = await tables(db);
    await db.query('SET FOREIGN_KEY_CHECKS=0');
    await db.beginTransaction();
    // Rows seeded by the migrations give way to the saved ones.
    for (const table of found.keys()) await db.query('DELETE FROM ' + name(table));
    let insert = '';
    let binary: boolean[] = [];
    let first = true;
    for await (const line of readBackupContents(settings.file, settings.passphrase)) {
      if (first) {
        first = false;
        continue;
      }
      const entry = JSON.parse(line) as (string | null)[] | { table?: string; columns?: string[]; end?: number };
      if (Array.isArray(entry)) {
        await db.execute(insert, entry.map((value, index) => value === null ? null
          : binary[index] ? Buffer.from(value, 'base64') : Buffer.from(value, 'base64').toString('utf8')));
        count++;
      } else if (entry.table) {
        const columns = found.get(entry.table);
        const saved = entry.columns!.map((column) => columns?.find((known) => known.name === column));
        if (saved.some((column) => !column)) throw new Error('BACKUP_MISMATCH');
        binary = saved.map((column) => column!.binary);
        insert = 'INSERT INTO ' + name(entry.table) + ' (' + entry.columns!.map(name).join(',') + ') VALUES (' +
          entry.columns!.map(() => '?').join(',') + ')';
      } else if (entry.end !== count) throw new Error('BACKUP_UNREADABLE');
    }
    if (beforeCommit) await beforeCommit(db);
    await db.commit();
  } catch (error) {
    await db.rollback();
    throw error;
  } finally {
    await db.query('SET FOREIGN_KEY_CHECKS=1');
    db.release();
  }
  return { rows: count };
}
