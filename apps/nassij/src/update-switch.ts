import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { writeFile } from 'node:fs/promises';
import { z } from 'zod';
import { databaseConfig, openDatabase } from '../../../packages/shared/src/database.ts';
import { activationStore, openUpdateArchive } from './activate.ts';
import { associationConfig, associationDatabase } from './config.ts';
import { readPrivate } from './private-installation-file.ts';
import { availableManifest } from './update-availability.ts';
import { prepareUpdateCandidate } from './update-candidate.ts';
import { saveCheckpoint } from './update-checkpoint.ts';
import { clearDeploymentDraft, readDeploymentDraft, readPendingDeployment, setDeploymentDraft, setPendingDeployment } from './update-deployment-state.ts';
import { deploymentGate, requireStopped } from './update-runtime-registry.ts';
import { scheduledEnvironment } from './installation-config.ts';

const run = promisify(execFile);
const savedSettings = z.record(z.string().regex(/^(?:PORT|NASSIJ_[A-Z0-9_]+)$/), z.string());

export async function queueUpdate(home: string, input: {
  platform: 'cpanel' | 'vps'; target: z.infer<typeof databaseConfig>; passphrase: string; migrations: URL;
}) {
  const initial = await scheduledEnvironment();
  return deploymentGate(initial, async () => {
    if (await readPendingDeployment(home)) throw new Error('UPDATE_PENDING');
    await requireStopped(home);
    const env = await scheduledEnvironment();
    const source = associationDatabase(env);
    if (source.host !== input.target.host || source.port !== input.target.port) throw new Error('UPDATE_TARGET_SERVER_MISMATCH');
    if (source.database.toLowerCase() === input.target.database.toLowerCase()) throw new Error('UPDATE_SOURCE_DATABASE_FORBIDDEN');
    const config = await associationConfig(env);
    const available = await availableManifest(config);
    if (!available) throw new Error('UPDATE_NOT_AVAILABLE');
    const { release, current } = available;
    const response = await openUpdateArchive(config, activationStore(config.privateStorage),
      { from: current, version: release.version, platform: input.platform }).catch(() => { throw new Error('UPDATE_DOWNLOAD_FAILED'); });
    await response.body?.cancel().catch(() => undefined);
    if (!response.ok) throw new Error('UPDATE_NOT_AVAILABLE');
    if (Number(response.headers.get('content-length')) !== release.files[input.platform].bytes) throw new Error('PACKAGE_ALTERED');

    let draft = await readDeploymentDraft(home);
    const requested = { installationId: config.installationId, version: release.version, platform: input.platform,
      targetDatabase: input.target.database, targetUser: input.target.user };
    if (draft) {
      const saved = draft;
      if ((Object.keys(requested) as Array<keyof typeof requested>).some((key) => saved[key] !== requested[key])) {
        throw new Error('UPDATE_CANDIDATE_CONFLICT');
      }
    } else {
      const pool = openDatabase(source);
      try {
        const checkpoint = await saveCheckpoint(pool, {
          installationId: config.installationId, privateStorage: config.privateStorage, version: current,
          migrations: input.migrations, environment: env, passphrase: input.passphrase,
        });
        draft = { ...requested, checkpoint: checkpoint.directory };
        await setDeploymentDraft(home, draft);
      } finally {
        await pool.end();
      }
    }
    const candidate = await prepareUpdateCandidate(config, {
      platform: input.platform, sourceDatabase: source.database, target: input.target,
      checkpoint: draft.checkpoint, passphrase: input.passphrase, migrations: input.migrations,
    });
    try {
      await run('npm', ['ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund'], {
        cwd: join(candidate.directory, 'app'), timeout: 180_000, env: { PATH: process.env.PATH },
      });
    } catch {
      throw new Error('UPDATE_DEPENDENCIES_UNAVAILABLE');
    }
    const material = join(candidate.directory, 'recovery');
    const saved = await readPrivate(material, 'configuration.json', 65_536);
    if (saved === undefined) throw new Error('UPDATE_CANDIDATE_INCOMPLETE');
    const deploymentEnvironment = { ...savedSettings.parse(JSON.parse(saved)),
      NASSIJ_PRIVATE_STORAGE: join(material, 'private'),
      NASSIJ_DB_HOST: input.target.host, NASSIJ_DB_PORT: String(input.target.port), NASSIJ_DB_NAME: input.target.database,
      NASSIJ_DB_USER: input.target.user, NASSIJ_DB_PASSWORD: input.target.password,
    };
    await writeFile(join(candidate.directory, 'deployment-env.json'), JSON.stringify(deploymentEnvironment) + '\n',
      { mode: 0o600, flush: true });
    await setPendingDeployment(home, { directory: candidate.directory, version: candidate.version, trying: false });
    await clearDeploymentDraft(home);
    return { version: candidate.version, checkpoint: draft.checkpoint };
  });
}
