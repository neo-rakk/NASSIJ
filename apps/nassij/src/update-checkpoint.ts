import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { mkdir, open, readdir, rm, stat, writeFile } from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import { join } from 'node:path';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { stableVersion } from '../../../packages/contracts/src/distribution-update-v1.ts';
import { backup, readBackupContents, writeBackupContents } from '../../../packages/shared/src/backup.ts';

const databaseFile = 'database.nsb';
const privateFile = 'installation.nsb';
const readyFile = 'complete';
const chunkBytes = 64 * 1024;
const head = z.strictObject({
  kind: z.literal('nassij-update-checkpoint-v1'),
  installationId: z.uuid(),
  version: stableVersion,
  databaseSha256: z.string().regex(/^[0-9a-f]{64}$/),
  rows: z.int().nonnegative(),
  configuration: z.record(z.string().regex(/^(?:PORT|NASSIJ_[A-Z0-9_]+)$/), z.string()),
});
const entry = z.union([
  z.strictObject({ file: z.string().min(1).max(1024), bytes: z.int().nonnegative() }),
  z.strictObject({ data: z.string().min(1).max(Math.ceil(chunkBytes / 3) * 4) }),
  z.strictObject({ end: z.int().nonnegative() }),
]);
const skip = new Set(['updates', 'update-candidates', 'update-checkpoints', 'update-manifest.jwt']);

function privateName(value: string) {
  const names = value.split('/');
  if (names.some((name) => !name || name === '.' || name === '..' || /[\\:\p{Cc}]/u.test(name))) {
    throw new Error('CHECKPOINT_PATH_INVALID');
  }
  return names;
}

async function digest(path: string) {
  const hash = createHash('sha256');
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    for await (const chunk of handle.createReadStream({ autoClose: false })) hash.update(chunk as Buffer);
  } finally {
    await handle.close();
  }
  return hash.digest('hex');
}

async function* privateFiles(root: string, prefix = ''): AsyncGenerator<{ file: string; data: FileHandle }> {
  const entries = await readdir(join(root, prefix), { withFileTypes: true });
  for (const item of entries.sort((first, second) => first.name.localeCompare(second.name))) {
    if (!prefix && skip.has(item.name)) continue;
    const path = prefix ? prefix + '/' + item.name : item.name;
    privateName(path);
    if (item.isDirectory()) {
      yield* privateFiles(root, path);
    } else if (item.isFile()) {
      const data = await open(join(root, path), constants.O_RDONLY | constants.O_NOFOLLOW);
      try { yield { file: path, data }; } finally { await data.close(); }
    } else throw new Error('CHECKPOINT_UNSUPPORTED_FILE');
  }
}

function savedEnvironment(environment: NodeJS.ProcessEnv) {
  return Object.fromEntries(Object.entries(environment).filter(([name, value]) =>
    value !== undefined && (name === 'PORT' || /^NASSIJ_[A-Z0-9_]+$/.test(name)) &&
    name !== 'NASSIJ_BACKUP_PASSPHRASE' && !name.startsWith('NASSIJ_TEST_')));
}

export async function saveCheckpoint(pool: Pool, input: {
  privateStorage: string; installationId: string; version: string;
  migrations: URL; passphrase: string; environment: NodeJS.ProcessEnv;
}) {
  const root = join(input.privateStorage, 'update-checkpoints');
  await mkdir(root, { mode: 0o700, recursive: true });
  const directory = join(root, randomUUID());
  await mkdir(directory, { mode: 0o700 });
  let sealed = false;
  const name = 'nassij:renew:' + input.installationId;
  let connection: Awaited<ReturnType<Pool['getConnection']>> | undefined;
  try {
    connection = await pool.getConnection();
    const [lock] = await connection.execute<(RowDataPacket & { acquired: number | null })[]>(
      'SELECT GET_LOCK(?, 0) AS acquired', [name]);
    if (lock[0]?.acquired !== 1) throw new Error('CHECKPOINT_RENEWAL_IN_PROGRESS');
    const [installed] = await connection.query<(RowDataPacket & { id: string })[]>(
      'SELECT id FROM installation WHERE singleton=1');
    if (installed[0]?.id !== input.installationId) throw new Error('CHECKPOINT_INSTALLATION_MISMATCH');
    const file = join(directory, databaseFile);
    const { rows } = await backup(pool, { realm: 'nassij', file, migrations: input.migrations, passphrase: input.passphrase });
    const metadata = head.parse({ kind: 'nassij-update-checkpoint-v1', installationId: input.installationId,
      version: input.version, rows, databaseSha256: await digest(file), configuration: savedEnvironment(input.environment) });
    async function* lines() {
      yield JSON.stringify(metadata) + '\n';
      let total = 0;
      for await (const { file, data } of privateFiles(input.privateStorage)) {
        const info = await data.stat();
        if (!info.isFile()) throw new Error('CHECKPOINT_UNSUPPORTED_FILE');
        yield JSON.stringify({ file, bytes: info.size }) + '\n';
        let bytes = 0;
        for await (const chunk of data.createReadStream({ autoClose: false, highWaterMark: chunkBytes })) {
          const buffer = chunk as Buffer;
          bytes += buffer.length;
          yield JSON.stringify({ data: buffer.toString('base64') }) + '\n';
        }
        if (bytes !== info.size || (await data.stat()).mtimeMs !== info.mtimeMs) throw new Error('CHECKPOINT_FILE_CHANGED');
        total++;
      }
      yield JSON.stringify({ end: total }) + '\n';
    }
    await writeBackupContents(join(directory, privateFile), input.passphrase, lines());
    await writeFile(join(directory, readyFile), 'nassij-update-checkpoint-v1\n', { mode: 0o600, flag: 'wx' });
    sealed = true;
    return { directory, rows };
  } finally {
    try {
      if (connection) await connection.execute('SELECT RELEASE_LOCK(?)', [name]);
    } finally {
      connection?.destroy();
      if (!sealed) await rm(directory, { force: true, recursive: true });
    }
  }
}

async function readCheckpoint(directory: string, passphrase: string, destination?: string) {
  if (!(await stat(join(directory, readyFile)).catch(() => undefined))?.isFile()) throw new Error('CHECKPOINT_INCOMPLETE');
  let metadata: z.infer<typeof head> | undefined;
  let remaining = 0;
  let count = 0;
  let ended = false;
  const files = new Set<string>();
  let output: FileHandle | undefined;
  try {
    for await (const line of readBackupContents(join(directory, privateFile), passphrase)) {
      if (!metadata) {
        metadata = head.parse(JSON.parse(line));
        continue;
      }
      if (ended) throw new Error('CHECKPOINT_UNREADABLE');
      const item = entry.parse(JSON.parse(line));
      if ('data' in item) {
        const bytes = Buffer.from(item.data, 'base64');
        if (bytes.length === 0 || bytes.length > remaining || bytes.toString('base64') !== item.data) {
          throw new Error('CHECKPOINT_UNREADABLE');
        }
        if (output) await output.writeFile(bytes);
        remaining -= bytes.length;
      } else {
        if (remaining) throw new Error('CHECKPOINT_UNREADABLE');
        await output?.close();
        output = undefined;
        if ('end' in item) {
          if (item.end !== count) throw new Error('CHECKPOINT_UNREADABLE');
          ended = true;
        } else {
          const path = privateName(item.file);
          if (files.has(item.file)) throw new Error('CHECKPOINT_UNREADABLE');
          files.add(item.file);
          remaining = item.bytes;
          count++;
          if (destination) {
            await mkdir(join(destination, ...path.slice(0, -1)), { mode: 0o700, recursive: true });
            output = await open(join(destination, ...path), 'wx', 0o600);
          }
        }
      }
    }
  } finally {
    await output?.close();
  }
  if (!metadata || !ended || await digest(join(directory, databaseFile)) !== metadata.databaseSha256) {
    throw new Error('CHECKPOINT_UNREADABLE');
  }
  return metadata;
}

export async function verifyCheckpoint(directory: string, passphrase: string) {
  const { installationId, version, rows } = await readCheckpoint(directory, passphrase);
  return { installationId, version, rows };
}

export async function unpackCheckpoint(directory: string, passphrase: string, destination: string) {
  await verifyCheckpoint(directory, passphrase);
  await mkdir(destination, { mode: 0o700 });
  try {
    await mkdir(join(destination, 'private'), { mode: 0o700 });
    const { configuration } = await readCheckpoint(directory, passphrase, join(destination, 'private'));
    await writeFile(join(destination, 'configuration.json'), JSON.stringify(configuration) + '\n', { mode: 0o600, flag: 'wx' });
  } catch (error) {
    await rm(destination, { force: true, recursive: true });
    throw error;
  }
}
