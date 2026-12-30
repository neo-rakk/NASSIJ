import { constants } from 'node:fs';
import { open, realpath } from 'node:fs/promises';
import { isAbsolute, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { verifyPrivateStorage } from '../../../packages/shared/src/runtime.ts';
import { smtpEnvironment, smtpSettings } from './communication/smtp.ts';

export const configName = 'installation.json';
const services = z.strictObject({
  NASSIJ_TRUST_FILE: z.string().optional(),
  NASSIJ_REGULATORY_FILE: z.string().optional(),
  NASSIJ_LICENCE_PUBLIC_KEYS: z.string().optional(),
  NASSIJ_CONTINUITY_PUBLIC_KEYS: z.string().optional(),
  NASSIJ_CONTINUITY_FILE: z.string().optional(),
  NASSIJ_LICENCE_SERVER: z.string().optional(),
  NASSIJ_MAIL_COMMAND: z.string().optional(),
  NASSIJ_MAIL_FROM: z.string().optional(),
});

export function installationServices(environment: NodeJS.ProcessEnv) {
  return services.parse(Object.fromEntries(Object.keys(services.shape).map((key) => [key, environment[key]])));
}

export const configuration = z.strictObject({
  NASSIJ_PUBLIC_ORIGIN: z.string(),
  NASSIJ_PRIVATE_STORAGE: z.string(),
  NASSIJ_MODE: z.enum(['production', 'recette']),
  NASSIJ_INSTALLATION_ID: z.uuid(),
  NASSIJ_SETUP_SECRET: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  NASSIJ_IDENTITY_KEY: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  NASSIJ_DB_HOST: z.string(),
  NASSIJ_DB_PORT: z.string(),
  NASSIJ_DB_NAME: z.string(),
  NASSIJ_DB_USER: z.string(),
  NASSIJ_DB_PASSWORD: z.string(),
  smtp: smtpSettings.optional(),
  services: services.optional(),
});
type Settings = z.infer<typeof configuration>;

export async function readPrivate(directory: string, name: string) {
  const file = await open(join(directory, name), constants.O_RDONLY | constants.O_NOFOLLOW).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
    return undefined;
  });
  if (!file) return;
  try {
    const info = await file.stat();
    if (!info.isFile() || info.size > 16_384 || (info.mode & 0o077) !== 0 ||
      (process.getuid && info.uid !== process.getuid())) throw new Error('INVALID_INSTALLATION_FILE');
    return await file.readFile('utf8');
  } finally { await file.close(); }
}

export async function settings(directory: string, name: string): Promise<Settings | undefined> {
  const value = await readPrivate(directory, name);
  return value === undefined ? undefined : configuration.parse(JSON.parse(value));
}

async function bootstrapHome(value: string, appRoot: string) {
  if (!isAbsolute(value)) throw new Error('PRIVATE_INSTALL_HOME_REQUIRED');
  const directory = await realpath(value);
  if (directory.split(sep).some((part) => part.toLowerCase() === 'public_html')) {
    throw new Error('PRIVATE_INSTALL_HOME_REQUIRED');
  }
  await verifyPrivateStorage(directory, appRoot);
  return directory;
}

export function toEnvironment({ smtp, services, ...config }: Settings, environment: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const defaults = Object.fromEntries(Object.entries(services ?? {}).filter(([name]) => environment[name] === undefined));
  return { ...environment, ...defaults, ...config, ...smtpEnvironment(smtp) };
}

export async function installedSettings(home: string, environment = process.env) {
  const config = await settings(home, configName);
  return config && toEnvironment(config, environment);
}

export async function guidedConfiguration(environment: NodeJS.ProcessEnv, appRoot: string) {
  if (!environment.NASSIJ_INSTALL_HOME) return;
  if (environment.NASSIJ_ENV_FILE) throw new Error('INSTALLATION_CONFIGURATION_SOURCE_CONFLICT');
  const home = await bootstrapHome(environment.NASSIJ_INSTALL_HOME, appRoot);
  return { home, configured: await installedSettings(home, environment) };
}

export async function scheduledEnvironment(environment = process.env) {
  const appRoot = fileURLToPath(new URL('../../../', import.meta.url));
  const guided = await guidedConfiguration(environment, appRoot);
  if (!guided) return environment;
  if (!guided.configured) throw new Error('INSTALLATION_REQUIRED');
  return guided.configured;
}
