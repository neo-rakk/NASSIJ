import { randomUUID } from 'node:crypto';
import { readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { compareStableVersions, readUpdateManifest, stableVersion } from '../../../packages/contracts/src/distribution-update-v1.ts';
import type { AssociationConfig } from './config.ts';
import { editorKeys } from './licensing.ts';

let buildVersion: Promise<string | undefined> | undefined;
export function runningVersion() {
  buildVersion ??= readFile(new URL('../../../package.json', import.meta.url), 'utf8')
    .then((raw) => z.object({ version: stableVersion }).parse(JSON.parse(raw)).version)
    .catch(() => undefined);
  return buildVersion;
}

const cache = (config: AssociationConfig) => join(config.privateStorage, 'update-manifest.jwt');
const freshFor = 48 * 3_600_000;

async function verify(config: AssociationConfig, token: string, sourceVersion?: string) {
  const current = sourceVersion ?? await runningVersion();
  if (!current) return;
  const release = await readUpdateManifest(token, config.mode, editorKeys(config));
  if (compareStableVersions(current, release.sourceMinimum) >= 0 && compareStableVersions(release.version, current) > 0) {
    return { current, release, token };
  }
}

export async function cacheUpdate(config: AssociationConfig, token: unknown) {
  const path = cache(config);
  if (token === null) {
    await rm(path, { force: true });
    return;
  }
  if (typeof token !== 'string' || !await verify(config, token)) return;
  const temporary = path + '.' + randomUUID();
  try {
    await writeFile(temporary, token, { mode: 0o600, flag: 'wx' });
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}

export async function availableManifest(config: AssociationConfig, sourceVersion?: string) {
  try {
    const path = cache(config);
    const info = await stat(path);
    const age = Date.now() - Math.floor(info.mtimeMs);
    if (!info.isFile() || info.size > 50_000 || age < 0 || age >= freshFor) return;
    return await verify(config, await readFile(path, 'utf8'), sourceVersion);
  } catch {
    return undefined;
  }
}

export async function availableUpdate(config: AssociationConfig) {
  const available = await availableManifest(config);
  if (!available) return;
  const { version, notes, mariaDbMinimum } = available.release;
  return { current: available.current, version, notes, mariaDbMinimum };
}

export type UpdateAvailability = NonNullable<Awaited<ReturnType<typeof availableUpdate>>>;
