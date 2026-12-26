import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { createPool } from 'mysql2';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';

export const databaseConfig = z.object({
  host: z.string().min(1),
  port: z.coerce.number().int().min(1).max(65535),
  database: z.string().regex(/^[A-Za-z0-9_]{1,64}$/),
  user: z.string().min(1),
  password: z.string().min(1),
});

export function openDatabase(config: z.infer<typeof databaseConfig>) {
  const pool = createPool({
    ...config,
    charset: 'utf8mb4',
    timezone: 'Z',
    dateStrings: true,
    connectionLimit: 8,
    // About one hundred simultaneous users of one association wait their turn instead of being refused.
    queueLimit: 200,
    connectTimeout: 5000,
  });
  pool.on('connection', (connection) => {
    connection.query("SET SESSION time_zone = '+00:00'", (error) => {
      if (error) connection.destroy();
    });
  });
  return pool.promise();
}

export async function transaction<T>(
  pool: Pool, operation: (connection: PoolConnection) => Promise<T>,
): Promise<T> {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const result = await operation(connection);
    await connection.commit();
    return result;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

type Realm = 'nassij' | 'licence';
type Marker = RowDataPacket & { realm: Realm };
type Migration = RowDataPacket & { filename: string; digest: string };

export async function requireRealm(pool: Pool | PoolConnection, realm: Realm) {
  const [markers] = await pool.query<Marker[]>('SELECT realm FROM app_realm WHERE singleton = 1');
  if (markers[0]?.realm !== realm) throw new Error('DATABASE_REALM_MISMATCH');
}

export async function migrate(pool: Pool, realm: Realm, directory: URL) {
  const connection = await pool.getConnection();
  let lockName: string | undefined;
  try {
    const [identity] = await connection.query<(RowDataPacket & { db: string })[]>('SELECT DATABASE() AS db');
    const candidate = createHash('sha256').update('nassij-migration:' + identity[0]?.db).digest('hex');
    const [locks] = await connection.execute<(RowDataPacket & { acquired: number })[]>(
      'SELECT GET_LOCK(?, 10) AS acquired', [candidate],
    );
    if (locks[0]?.acquired !== 1) throw new Error('MIGRATION_LOCK_UNAVAILABLE');
    lockName = candidate;

    const [existing] = await connection.query<(RowDataPacket & { name: string })[]>(
      'SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()',
    );
    if (existing.length && !existing.some((table) => table.name === 'app_realm')) {
      throw new Error('DATABASE_MUST_BE_DEDICATED');
    }
    await connection.query(
      'CREATE TABLE IF NOT EXISTS app_realm (singleton TINYINT PRIMARY KEY CHECK(singleton = 1), realm VARCHAR(16) NOT NULL) ENGINE=InnoDB',
    );
    await connection.execute('INSERT IGNORE INTO app_realm VALUES (1,?)', [realm]);
    await requireRealm(connection, realm);
    await connection.query(
      'CREATE TABLE IF NOT EXISTS schema_migration (filename VARCHAR(100) PRIMARY KEY, digest CHAR(64) NOT NULL) ENGINE=InnoDB',
    );
    const [history] = await connection.query<Migration[]>('SELECT filename, digest FROM schema_migration');
    const filenames = (await readdir(directory)).filter((name) => /^\d{3}-[a-z-]+\.sql$/.test(name)).sort();
    const known = new Map(history.map((row) => [row.filename, row.digest]));
    if (known.size > filenames.length || [...known.keys()].some((name) => !filenames.includes(name))) {
      throw new Error('MIGRATION_HISTORY_UNKNOWN');
    }
    for (const filename of filenames) {
      const source = await readFile(new URL(filename, directory), 'utf8');
      const digest = createHash('sha256').update(source).digest('hex');
      if (known.has(filename)) {
        if (known.get(filename) !== digest) throw new Error('MIGRATION_CHANGED');
        continue;
      }
      for (const statement of source.split(/;\s*(?:\n|$)/).map((entry) => entry.trim()).filter(Boolean)) {
        await connection.query(statement);
      }
      await connection.execute('INSERT INTO schema_migration VALUES (?,?)', [filename, digest]);
    }
  } finally {
    try {
      if (lockName) await connection.execute('SELECT RELEASE_LOCK(?)', [lockName]);
    } finally {
      connection.release();
    }
  }
}

export async function requireMigrations(pool: Pool, realm: Realm, directory: URL) {
  await requireRealm(pool, realm);
  const [history] = await pool.query<Migration[]>('SELECT filename, digest FROM schema_migration');
  const names = (await readdir(directory)).filter((name) => name.endsWith('.sql'));
  if (!names.length || names.length !== history.length) throw new Error('MIGRATIONS_REQUIRED');
  for (const filename of names) {
    const source = await readFile(new URL(filename, directory));
    if (!history.some((row) => row.filename === filename &&
      row.digest === createHash('sha256').update(source).digest('hex'))) {
      throw new Error('MIGRATIONS_REQUIRED');
    }
  }
}
