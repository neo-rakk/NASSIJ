import { randomUUID } from 'node:crypto';
import { link, lstat, mkdir, readFile, readdir, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { platform, stableVersion } from '../../../packages/contracts/src/distribution-update-v1.ts';
import { restore } from '../../../packages/shared/src/backup.ts';
import { databaseConfig, migrate, openDatabase, requireMigrations } from '../../../packages/shared/src/database.ts';
import type { AssociationConfig } from './config.ts';
import { verifyUpdatePackage } from './distribution.ts';
import { editorKeys } from './licensing.ts';
import { requireNodeVersion } from './preflight.ts';
import { extractUpdateArchive } from './update-archive.ts';
import { availableManifest } from './update-availability.ts';
import { unpackCheckpoint, verifyCheckpoint } from './update-checkpoint.ts';
import { requireUpdateDatabase } from './update-stage.ts';

type Target = z.infer<typeof databaseConfig>;
const planSchema = z.strictObject({
  id: z.uuid(),
  checkpoint: z.string(),
  sourceVersion: stableVersion,
  version: stableVersion,
  platform,
  archiveSha256: z.string().regex(/^[0-9a-f]{64}$/),
  database: databaseConfig.omit({ password: true }),
});
const migrationsIn = (root: string) => pathToFileURL(join(root, 'apps', 'nassij', 'migrations') + sep);

export async function prepareUpdateCandidate(config: AssociationConfig, input: {
  sourceDatabase: string; target: Target; checkpoint: string; passphrase: string;
  migrations: URL; platform: z.infer<typeof platform>; sourceVersion?: string;
}) {
  requireNodeVersion();
  const target = databaseConfig.strict().parse(input.target);
  if (target.database.toLowerCase() === input.sourceDatabase.toLowerCase()) throw new Error('UPDATE_SOURCE_DATABASE_FORBIDDEN');
  const available = await availableManifest(config, input.sourceVersion);
  if (!available) throw new Error('UPDATE_NOT_AVAILABLE');
  const { current, release, token } = available;
  const checkpoint = await verifyCheckpoint(input.checkpoint, input.passphrase);
  if (checkpoint.installationId !== config.installationId || checkpoint.version !== current) {
    throw new Error('CHECKPOINT_INSTALLATION_MISMATCH');
  }
  const staged = join(config.privateStorage, 'updates', release.version + '-' + input.platform,
    input.platform === 'cpanel' ? 'NASSIJ.zip' : 'NASSIJ.tar.gz');
  const keys = editorKeys(config);
  await verifyUpdatePackage(staged, token, input.platform, config.mode, keys);
  const candidates = join(await realpath(config.privateStorage), 'update-candidates');
  const directory = join(candidates, release.version + '-' + input.platform + '-' + target.database);
  const expected = { checkpoint: input.checkpoint, sourceVersion: current, version: release.version, platform: input.platform,
    archiveSha256: release.files[input.platform].sha256,
    database: databaseConfig.omit({ password: true }).parse(target) };
  const pool = openDatabase(target);
  let connection: Awaited<ReturnType<typeof pool.getConnection>> | undefined;
  const lock = 'nassij:update:' + config.installationId;
  try {
    connection = await pool.getConnection();
    const [held] = await connection.execute<(RowDataPacket & { acquired: number | null })[]>(
      'SELECT GET_LOCK(?, 0) AS acquired', [lock]);
    if (held[0]?.acquired !== 1) throw new Error('UPDATE_ALREADY_IN_PROGRESS');
    await requireUpdateDatabase(connection, release.mariaDbMinimum);

    await mkdir(candidates, { mode: 0o700, recursive: true });
    if (!(await lstat(candidates)).isDirectory()) throw new Error('UPDATE_CANDIDATE_CONFLICT');
    await mkdir(directory, { mode: 0o700, recursive: true });
    if (!(await lstat(directory)).isDirectory()) throw new Error('UPDATE_CANDIDATE_CONFLICT');
    const planFile = join(directory, 'plan.json');
    const saved = await readFile(planFile, 'utf8').catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
      return undefined;
    });
    let plan: z.infer<typeof planSchema>;
    if (saved === undefined) {
      const [tables] = await connection.query<RowDataPacket[]>(
        'SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() LIMIT 1');
      if (tables.length || (await readdir(directory)).length) throw new Error('UPDATE_TARGET_NOT_EMPTY');
      plan = planSchema.parse({ id: randomUUID(), ...expected });
      const temporary = join(dirname(directory), '.plan-' + plan.id);
      try {
        await writeFile(temporary, JSON.stringify(plan) + '\n', { mode: 0o600, flag: 'wx', flush: true });
        await link(temporary, planFile);
      } finally {
        await rm(temporary, { force: true });
      }
    } else {
      plan = planSchema.parse(JSON.parse(saved));
      const requested = planSchema.parse({ id: plan.id, ...expected });
      if (JSON.stringify(plan) !== JSON.stringify(requested)) throw new Error('UPDATE_CANDIDATE_CONFLICT');
    }
    const complete = join(directory, 'candidate-ready');
    await rm(complete, { force: true });

    const app = join(directory, 'app');
    const extracting = join(directory, 'extracting');
    await rm(extracting, { recursive: true, force: true });
    await mkdir(extracting, { mode: 0o700 });
    try {
      await extractUpdateArchive(staged, input.platform, extracting, release.version);
      await verifyUpdatePackage(staged, token, input.platform, config.mode, keys);
      await rm(app, { recursive: true, force: true });
      await rename(extracting, app);
    } finally {
      await rm(extracting, { recursive: true, force: true });
    }

    const material = join(directory, 'recovery');
    const unpacking = join(directory, 'unpacking');
    await rm(unpacking, { recursive: true, force: true });
    try {
      await unpackCheckpoint(input.checkpoint, input.passphrase, unpacking);
      await rm(material, { recursive: true, force: true });
      await rename(unpacking, material);
    } finally {
      await rm(unpacking, { recursive: true, force: true });
    }

    const receipt = 'update.restore.' + plan.id;
    const [restored] = await connection.execute<RowDataPacket[]>('SELECT 1 FROM audit_event WHERE action=? LIMIT 1',
      [receipt]).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ER_NO_SUCH_TABLE') throw error;
      return [[]];
    });
    if (!restored.length) {
      await restore(pool, { realm: 'nassij', migrations: input.migrations, file: join(input.checkpoint, 'database.nsb'),
        passphrase: input.passphrase, occupied: ['installation'] }, async (db) => {
        await db.execute('INSERT INTO audit_event (action) VALUES (?)', [receipt]);
      });
    }
    const [installation] = await connection.query<(RowDataPacket & { id: string })[]>('SELECT id FROM installation WHERE singleton=1');
    if (installation[0]?.id !== config.installationId) throw new Error('CHECKPOINT_INSTALLATION_MISMATCH');

    const migrations = migrationsIn(app);
    await migrate(pool, 'nassij', migrations);
    await requireMigrations(pool, 'nassij', migrations);
    await writeFile(complete, release.version + '\n', { mode: 0o600, flush: true });
    return { directory, version: release.version, database: target.database };
  } finally {
    try {
      if (connection) await connection.execute('SELECT RELEASE_LOCK(?)', [lock]);
    } finally {
      connection?.destroy();
      await pool.end();
    }
  }
}
