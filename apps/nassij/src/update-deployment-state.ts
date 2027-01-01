import { randomUUID } from 'node:crypto';
import { realpath, rename, rm, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';
import { z } from 'zod';
import { stableVersion } from '../../../packages/contracts/src/distribution-update-v1.ts';
import { readPrivate } from './private-installation-file.ts';

const activeFile = 'active-release.json';
const pendingFile = 'pending-release.json';
const draftFile = 'preparing-release.json';
const deployment = z.strictObject({
  version: stableVersion,
  directory: z.string().min(1).max(1024),
});
const pending = z.strictObject({ ...deployment.shape, trying: z.boolean() });
const draft = z.strictObject({
  installationId: z.uuid(), version: stableVersion,
  platform: z.enum(['cpanel', 'vps']), targetDatabase: z.string(), targetUser: z.string(), checkpoint: z.string(),
});
const configuration = z.record(z.string().regex(/^(?:PORT|NASSIJ_[A-Z0-9_]+)$/), z.string());
export type Deployment = z.infer<typeof deployment>;

export async function writeDeploymentState(home: string, name: string, value: object) {
  const temporary = join(home, '.release-' + randomUUID());
  try {
    await writeFile(temporary, JSON.stringify(value) + '\n', { mode: 0o600, flag: 'wx', flush: true });
    await rename(temporary, join(home, name));
  } finally {
    await rm(temporary, { force: true });
  }
}

export async function readActiveDeployment(home: string) {
  const value = await readPrivate(home, activeFile);
  return value === undefined ? undefined : deployment.parse(JSON.parse(value));
}

export async function readPendingDeployment(home: string) {
  const value = await readPrivate(home, pendingFile);
  return value === undefined ? undefined : pending.parse(JSON.parse(value));
}

export const setPendingDeployment = (home: string, state: z.infer<typeof pending>) => writeDeploymentState(home, pendingFile, pending.parse(state));
export const clearPendingDeployment = (home: string) => rm(join(home, pendingFile), { force: true });
export const setActiveDeployment = (home: string, state: Deployment) => writeDeploymentState(home, activeFile, deployment.parse(state));
export const setDeploymentDraft = (home: string, state: z.infer<typeof draft>) => writeDeploymentState(home, draftFile, draft.parse(state));
export const clearDeploymentDraft = (home: string) => rm(join(home, draftFile), { force: true });
export async function readDeploymentDraft(home: string) {
  const value = await readPrivate(home, draftFile);
  return value === undefined ? undefined : draft.parse(JSON.parse(value));
}

export async function deployedEnvironment(home: string, base: NodeJS.ProcessEnv, state: Deployment): Promise<NodeJS.ProcessEnv> {
  const directory = await realpath(state.directory);
  const position = relative(home, directory);
  if (!position || position === '..' || position.startsWith('..' + sep) || isAbsolute(position)) {
    throw new Error('UPDATE_CANDIDATE_CONFLICT');
  }
  const marker = await readPrivate(directory, 'candidate-ready');
  const settings = await readPrivate(directory, 'deployment-env.json', 65_536);
  if (marker !== state.version + '\n' || settings === undefined) throw new Error('UPDATE_CANDIDATE_INCOMPLETE');
  const chosen = configuration.parse(JSON.parse(settings));
  if (chosen.NASSIJ_INSTALLATION_ID !== base.NASSIJ_INSTALLATION_ID || chosen.NASSIJ_PUBLIC_ORIGIN !== base.NASSIJ_PUBLIC_ORIGIN ||
    chosen.NASSIJ_MODE !== base.NASSIJ_MODE || chosen.NASSIJ_PRIVATE_STORAGE !== join(directory, 'recovery', 'private')) {
    throw new Error('UPDATE_CANDIDATE_CONFLICT');
  }
  // Passenger can assign a new port to each process. Host settings still come from the live service environment.
  return { ...base, ...chosen, NASSIJ_INSTALL_HOME: home, ...Object.fromEntries(
    ['PORT', 'NASSIJ_PORT', 'NASSIJ_HOST', 'NASSIJ_SYSTEMD_GUIDED'].map((key) => [key, base[key]]),
  ) };
}
