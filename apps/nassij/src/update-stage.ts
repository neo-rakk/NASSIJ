import { createWriteStream } from 'node:fs';
import { mkdir, readFile, rename, rm, statfs, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { compareStableVersions } from '../../../packages/contracts/src/distribution-update-v1.ts';
import { activationStore, openUpdateArchive } from './activate.ts';
import type { AssociationConfig } from './config.ts';
import { verifyUpdatePackage } from './distribution.ts';
import { editorKeys } from './licensing.ts';
import { requireNodeVersion } from './preflight.ts';
import { availableManifest } from './update-availability.ts';

type Target = 'cpanel' | 'vps';

export async function requireUpdateDatabase(db: Pool | PoolConnection, minimum: string) {
  const [results] = await db.query<(RowDataPacket & { engine: string })[]>('SELECT VERSION() AS engine');
  const version = /(?:^|-)\b(\d{1,4}\.\d{1,4}\.\d{1,4})-MariaDB\b/.exec(results[0]?.engine ?? '')?.[1];
  if (!version || compareStableVersions(version, minimum) < 0) throw new Error('UPDATE_DATABASE_INCOMPATIBLE');
}

async function preflight(pool: Pool, storage: string, minimum: string, bytes: number) {
  requireNodeVersion();
  if (process.availableMemory() < 32 * 1024 * 1024) throw new Error('UPDATE_MEMORY_INSUFFICIENT');
  await requireUpdateDatabase(pool, minimum);
  const { bavail, bsize } = await statfs(storage, { bigint: true });
  if (bavail * bsize < BigInt(bytes) + 16n * 1024n * 1024n) throw new Error('UPDATE_SPACE_INSUFFICIENT');
}

export async function verifiedStagedUpdate(pool: Pool, config: AssociationConfig, platform: Target, sourceVersion?: string) {
  const available = await availableManifest(config, sourceVersion);
  if (!available) throw new Error('UPDATE_NOT_AVAILABLE');
  const { release, token } = available;
  await preflight(pool, config.privateStorage, release.mariaDbMinimum, release.files[platform].bytes);
  const file = join(config.privateStorage, 'updates', release.version + '-' + platform,
    platform === 'cpanel' ? 'NASSIJ.zip' : 'NASSIJ.tar.gz');
  await verifyUpdatePackage(file, token, platform, config.mode, editorKeys(config)).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') throw new Error('UPDATE_STAGE_REQUIRED');
    throw error;
  });
  return available;
}

async function receive(response: Response, path: string, expected: number) {
  const input = response.body?.getReader();
  if (!input) throw new Error('UPDATE_DOWNLOAD_FAILED');
  const reader = input;
  try {
    if (!response.ok) throw new Error(response.status === 404 ? 'UPDATE_NOT_AVAILABLE' : 'UPDATE_DOWNLOAD_FAILED');
    if (Number(response.headers.get('content-length')) !== expected) throw new Error('PACKAGE_ALTERED');
    async function* chunks() {
      let count = 0;
      for (;;) {
        const next = await reader.read();
        if (next.done) break;
        count += next.value.byteLength;
        if (count > expected) throw new Error('PACKAGE_ALTERED');
        yield next.value;
      }
      if (count !== expected) throw new Error('PACKAGE_ALTERED');
    }
    await pipeline(Readable.from(chunks()), createWriteStream(path, { mode: 0o600, flags: 'wx' }));
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

export async function prepareUpdate(pool: Pool, config: AssociationConfig, platform: Target) {
  const available = await availableManifest(config);
  if (!available) throw new Error('UPDATE_NOT_AVAILABLE');
  const { current, release, token } = available;
  const bytes = release.files[platform].bytes;
  await preflight(pool, config.privateStorage, release.mariaDbMinimum, bytes);
  const root = join(config.privateStorage, 'updates');
  const staging = join(root, 'download-in-progress');
  const ready = join(root, release.version + '-' + platform);
  const name = 'nassij:update:' + config.installationId;
  const connection = await pool.getConnection();
  try {
    const [rows] = await connection.execute<(RowDataPacket & { acquired: number | null })[]>(
      'SELECT GET_LOCK(?, 0) AS acquired', [name]);
    if (rows[0]?.acquired !== 1) throw new Error('UPDATE_ALREADY_IN_PROGRESS');
    try {
      await mkdir(root, { mode: 0o700, recursive: true });
      await rm(staging, { force: true, recursive: true });
      await mkdir(staging, { mode: 0o700 });
      const file = 'NASSIJ.' + (platform === 'cpanel' ? 'zip' : 'tar.gz');
      const response = await openUpdateArchive(config, activationStore(config.privateStorage),
        { from: current, version: release.version, platform }).catch(() => { throw new Error('UPDATE_DOWNLOAD_FAILED'); });
      const downloaded = join(staging, file);
      await receive(response, downloaded, bytes);
      const keys = editorKeys(config);
      await verifyUpdatePackage(downloaded, token, platform, config.mode, keys);
      await writeFile(join(staging, 'manifest.jwt'), token, { mode: 0o600, flag: 'wx' });
      let already = false;
      try {
        await verifyUpdatePackage(join(ready, file), token, platform, config.mode, keys);
        already = await readFile(join(ready, 'manifest.jwt'), 'utf8') === token;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT' &&
          (!(error instanceof Error) || error.message !== 'PACKAGE_ALTERED')) throw error;
      }
      if (!already) {
        await rm(ready, { force: true, recursive: true });
        await rename(staging, ready);
      }
      return { version: release.version };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOSPC') throw new Error('UPDATE_SPACE_INSUFFICIENT');
      throw error;
    } finally {
      try {
        await rm(staging, { force: true, recursive: true });
      } finally {
        await connection.execute('SELECT RELEASE_LOCK(?)', [name]);
      }
    }
  } finally {
    connection.destroy();
  }
}
