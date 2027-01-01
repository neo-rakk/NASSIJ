import { randomUUID } from 'node:crypto';
import { link, lstat, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { hostname } from 'node:os';
import { join } from 'node:path';
import type { RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { openDatabase } from '../../../packages/shared/src/database.ts';
import { associationDatabase } from './config.ts';
import { readPrivate } from './private-installation-file.ts';

const registry = (home: string) => join(home, 'running');
const worker = z.strictObject({ host: z.string(), pid: z.int().positive() });

export async function deploymentGate<T>(environment: NodeJS.ProcessEnv, action: () => Promise<T>): Promise<T> {
  const id = z.uuid().parse(environment.NASSIJ_INSTALLATION_ID);
  const name = 'nassij:boot:' + id;
  const pool = openDatabase(associationDatabase(environment));
  let connection: Awaited<ReturnType<typeof pool.getConnection>> | undefined;
  try {
    connection = await pool.getConnection();
    const [held] = await connection.execute<(RowDataPacket & { acquired: number | null })[]>(
      'SELECT GET_LOCK(?, 10) AS acquired', [name]);
    if (held[0]?.acquired !== 1) throw new Error('UPDATE_ALREADY_IN_PROGRESS');
    return await action();
  } finally {
    try {
      if (connection) await connection.execute('SELECT RELEASE_LOCK(?)', [name]);
    } finally {
      connection?.destroy();
      await pool.end();
    }
  }
}

export async function registerRuntime(home: string) {
  const root = registry(home);
  await mkdir(root, { recursive: true, mode: 0o700 });
  if (!(await lstat(root)).isDirectory()) throw new Error('UPDATE_CANDIDATE_CONFLICT');
  const id = randomUUID();
  const path = join(root, id);
  const temporary = join(home, '.runtime-' + id);
  try {
    await writeFile(temporary, JSON.stringify({ host: hostname(), pid: process.pid }), { flag: 'wx', mode: 0o600, flush: true });
    await link(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
  return () => rm(path, { force: true });
}

export async function requireStopped(home: string) {
  const root = registry(home);
  const info = await lstat(root).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
    return undefined;
  });
  if (!info) return;
  if (!info.isDirectory()) throw new Error('UPDATE_CANDIDATE_CONFLICT');
  for (const file of await readdir(root)) {
    if (!z.uuid().safeParse(file).success) throw new Error('UPDATE_CANDIDATE_CONFLICT');
    const raw = await readPrivate(root, file);
    if (!raw) continue;
    const current = worker.parse(JSON.parse(raw));
    if (current.host !== hostname()) throw new Error('UPDATE_SERVICE_RUNNING');
    try {
      process.kill(current.pid, 0);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw new Error('UPDATE_SERVICE_RUNNING');
      await rm(join(root, file), { force: true });
      continue;
    }
    throw new Error('UPDATE_SERVICE_RUNNING');
  }
}
