// Only the VPS installer runs this command. The MariaDB administrator connection stays on the local socket.
import { randomBytes } from 'node:crypto';
import { link, lstat, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createConnection } from 'mysql2/promise';
import type { RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { licenceTrust } from './licensing.ts';
import { requireNodeVersion } from './preflight.ts';
import { readEditorFile } from './publisher.ts';
import { regulatoryPublication } from './regulatory.ts';

const databaseName = z.string().regex(/^nassij_[0-9a-f]{16}$/);
const credentials = z.strictObject({ database: databaseName, user: databaseName, password: z.string().regex(/^[0-9a-f]{64}$/) });

async function fileExists(path: string) {
  return lstat(path).then(() => true, (error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
    return false;
  });
}

async function provision(root: string, socketPath: string, port: number) {
  const file = join(root, 'mariadb-preparation.json');
  const admin = await createConnection({ socketPath, user: 'root', connectTimeout: 5000 });
  try {
    const [engines] = await admin.query<(RowDataPacket & { engine: string })[]>('SELECT VERSION() AS engine');
    if (!engines[0]?.engine.includes('MariaDB')) throw new Error('MARIADB_REQUIRED');
    if (!await fileExists(file)) {
      const name = 'nassij_' + randomBytes(8).toString('hex');
      const [databases] = await admin.execute<RowDataPacket[]>(
        'SELECT SCHEMA_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME=?', [name]);
      const [accounts] = await admin.execute<RowDataPacket[]>('SELECT User FROM mysql.user WHERE User=?', [name]);
      if (databases.length || accounts.length) throw new Error('DATABASE_NAME_CONFLICT');
      // Publish the plan first. The same name and password survive an interrupted provisioning command.
      const temporary = file + '.' + randomBytes(8).toString('hex');
      try {
        await writeFile(temporary, JSON.stringify({ database: name, user: name, password: randomBytes(32).toString('hex') }) + '\n',
          { mode: 0o600, flag: 'wx' });
        await link(temporary, file);
      } finally {
        await rm(temporary, { force: true });
      }
    }
    const info = await lstat(file);
    if (!info.isFile() || info.uid !== 0 || (info.mode & 0o077) !== 0 || info.size > 2048) throw new Error('VPS_DATABASE_PLAN_INVALID');
    const { database, user, password } = credentials.parse(JSON.parse(await readFile(file, 'utf8')));
    await admin.query(`CREATE DATABASE IF NOT EXISTS \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    const [tables] = await admin.execute<RowDataPacket[]>('SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA=? LIMIT 1',
      [database]);
    if (tables.length) throw new Error('VPS_DATABASE_NOT_EMPTY');
    await admin.query(`CREATE USER IF NOT EXISTS '${user}'@'127.0.0.1' IDENTIFIED BY ?`, [password]);
    // A grant is applied only after proving the account uses the generated credentials.
    const client = await createConnection({ host: '127.0.0.1', port, user, password, connectTimeout: 5000 });
    try {
      const [identity] = await client.query<(RowDataPacket & { account: string })[]>('SELECT CURRENT_USER() AS account');
      if (identity[0]?.account !== user + '@127.0.0.1') throw new Error('VPS_DATABASE_ACCOUNT_CONFLICT');
      await admin.query(`GRANT ALL PRIVILEGES ON \`${database}\`.* TO '${user}'@'127.0.0.1'`);
      await client.changeUser({ database });
      await client.query('SELECT 1');
    } finally {
      await client.end();
    }
  } finally {
    await admin.end();
  }
}

try {
  requireNodeVersion();
  const [action, first, second, third] = process.argv.slice(2);
  if (action === 'publications' && first && second) {
    await licenceTrust(await readEditorFile(first, 'nassij-licence-trust-v1'));
    regulatoryPublication(await readEditorFile(second, 'nassij-regulatory-v1'));
  } else if (action === 'database' && first?.startsWith('/') && second?.startsWith('/')) {
    await provision(first, second, z.coerce.number().int().min(1).max(65535).parse(third));
  } else throw new Error('VPS_USAGE');
} catch (error) {
  const code = error instanceof Error && /^[A-Z_0-9]+$/.test(error.message) ? error.message : 'VPS_DATABASE_OR_CONFIG_INVALID';
  console.error('NASSIJ VPS : ' + code);
  process.exitCode = 1;
}
