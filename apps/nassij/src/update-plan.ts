import { randomBytes, randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { platform, stableVersion } from '../../../packages/contracts/src/distribution-update-v1.ts';
import { databaseConfig, openDatabase } from '../../../packages/shared/src/database.ts';
import { associationDatabase } from './config.ts';
import type { AssociationConfig } from './config.ts';
import { readPrivate } from './private-installation-file.ts';
import { readDeploymentDraft, readPendingDeployment, writeDeploymentState } from './update-deployment-state.ts';
import { deploymentGate } from './update-runtime-registry.ts';
import { requireUpdateDatabase, verifiedStagedUpdate } from './update-stage.ts';

const planFile = 'scheduled-update.json';
const resultFile = 'update-result.json';
const keyFile = 'update-recovery-key';
const visible = z.strictObject({ id: z.uuid(), platform, version: stableVersion, at: z.iso.datetime() });
const schedule = z.strictObject({ ...visible.shape, current: stableVersion, sha256: z.string().regex(/^[a-f0-9]{64}$/),
  target: databaseConfig.strict(), requestedBy: z.uuid() });
const result = z.strictObject({ version: stableVersion, at: z.iso.datetime(),
  outcome: z.enum(['applied', 'restored', 'failed']), reason: z.string().regex(/^[A-Z_]+$/).optional() });

export const scheduleForm = z.strictObject({ platform, version: stableVersion, confirmation: z.literal('yes'),
  starts: z.union([z.literal(''), z.iso.datetime({ local: true, precision: -1 })]),
  database: databaseConfig.shape.database, user: z.string().trim().min(1).max(128), password: z.string().min(1).max(1024) });

export async function scheduledUpdate(home: string) {
  const data = await readPrivate(home, planFile);
  return data === undefined ? undefined : schedule.parse(JSON.parse(data));
}

export async function updateProgress(home: string) {
  const plan = await scheduledUpdate(home);
  if (plan) return { plan: visible.strip().parse(plan) };
  const data = await readPrivate(home, resultFile);
  return data === undefined ? undefined : { result: result.parse(JSON.parse(data)) };
}

export type UpdateProgress = Awaited<ReturnType<typeof updateProgress>>;

export async function finishScheduledUpdate(home: string, version: string, outcome: z.infer<typeof result>['outcome'], reason?: string) {
  await writeDeploymentState(home, resultFile, result.parse({ version, at: new Date().toISOString(), outcome, reason }));
  await rm(join(home, planFile), { force: true });
}

export async function updateRecoveryKey(home: string) {
  const existing = await readPrivate(home, keyFile);
  if (existing !== undefined) return z.object({ passphrase: z.string().regex(/^[A-Za-z0-9_-]{43}$/) }).parse(JSON.parse(existing)).passphrase;
  const passphrase = randomBytes(32).toString('base64url');
  await writeDeploymentState(home, keyFile, { passphrase });
  return passphrase;
}

export async function scheduleUpdate(pool: Pool, config: AssociationConfig, environment: NodeJS.ProcessEnv, requestedBy: string,
  form: z.infer<typeof scheduleForm>) {
  const home = environment.NASSIJ_INSTALL_HOME;
  if (!home || process.platform !== 'linux') throw new Error('UPDATE_GUIDED_INSTALL_REQUIRED');
  const now = Date.now();
  // The form explicitly uses Algeria civil time. An empty field asks for the next maintenance start.
  const starts = form.starts ? Date.parse(form.starts + '+01:00') : now;
  if (!Number.isFinite(starts) || starts < now || starts > now + 24 * 3_600_000) throw new Error('UPDATE_SCHEDULE_DATE');
  const source = associationDatabase(environment);
  const target = databaseConfig.parse({ host: source.host, port: source.port, database: form.database, user: form.user,
    password: form.password });
  if (source.database.toLowerCase() === target.database.toLowerCase()) throw new Error('UPDATE_SOURCE_DATABASE_FORBIDDEN');
  if ((environment.NASSIJ_SYSTEMD_GUIDED === '1') !== (form.platform === 'vps')) throw new Error('UPDATE_PLATFORM_MISMATCH');

  await deploymentGate(environment, async () => {
    if (await scheduledUpdate(home) || await readDeploymentDraft(home) || await readPendingDeployment(home)) {
      throw new Error('UPDATE_ALREADY_IN_PROGRESS');
    }
    const { current, release } = await verifiedStagedUpdate(pool, config, form.platform);
    if (release.version !== form.version) throw new Error('UPDATE_NOT_AVAILABLE');
    const standby = openDatabase(target);
    try {
      await requireUpdateDatabase(standby, release.mariaDbMinimum);
      const [tables] = await standby.query<RowDataPacket[]>(
        'SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() LIMIT 1');
      if (tables.length) throw new Error('UPDATE_TARGET_NOT_EMPTY');
    } finally {
      await standby.end();
    }
    await writeDeploymentState(home, planFile, schedule.parse({ id: randomUUID(), platform: form.platform,
      at: new Date(starts).toISOString(), version: release.version, current, sha256: release.files[form.platform].sha256,
      requestedBy, target }));
  });
}

export async function cancelScheduledUpdate(environment: NodeJS.ProcessEnv, id: string) {
  const home = environment.NASSIJ_INSTALL_HOME;
  if (!home) throw new Error('UPDATE_GUIDED_INSTALL_REQUIRED');
  await deploymentGate(environment, async () => {
    if ((await scheduledUpdate(home))?.id !== id || await readDeploymentDraft(home) || await readPendingDeployment(home)) {
      throw new Error('UPDATE_ALREADY_IN_PROGRESS');
    }
    await rm(join(home, planFile), { force: true });
  });
}
