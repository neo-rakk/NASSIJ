// Installation from the server: writes the secrets of a new instance, then says what is missing before it starts.
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import type { RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { openDatabase, requireMigrations } from '../../../packages/shared/src/database.ts';
import { readOrigin, verifyPrivateStorage } from '../../../packages/shared/src/runtime.ts';
import { associationConfig, associationDatabase } from './config.ts';
import type { AssociationConfig } from './config.ts';

const inside = (path: string, root: string) => (resolve(path) + sep).startsWith(resolve(root) + sep);

export function installationSecrets() {
  const key = () => randomBytes(32).toString('base64url');
  return { installationId: randomUUID(), setupSecret: key(), identityKey: key() };
}

export function requireNodeVersion() {
  const [major = 0, minor = 0] = process.versions.node.split('.').map(Number);
  if (!(major === 22 && minor >= 24 || major === 24)) throw new Error('NODE_VERSION_UNSUPPORTED');
}

// The public keys written by the recette licence server: recette instances trust these and nothing else.
async function recetteKeys(file: string) {
  const keys = z.record(z.string().regex(/^recette-[A-Za-z0-9_-]{1,45}$/), z.string())
    .safeParse(JSON.parse(await readFile(file, 'utf8')));
  if (!keys.success || !Object.keys(keys.data).length) throw new Error('NO_VALID_LICENCE_KEYS');
  return keys.data;
}

export async function prepareInstallation(input: { envFile: string; storage: string; origin: string; appRoot: string;
  recette?: { keysFile: string; licenceServer: string } }) {
  const origin = readOrigin(input.origin, 'production');
  const envFile = resolve(input.envFile);
  const storage = resolve(input.storage);
  if (inside(envFile, input.appRoot) || inside(storage, input.appRoot)) throw new Error('MUST_BE_OUTSIDE_APP');
  await mkdir(storage, { recursive: true, mode: 0o700 });
  await verifyPrivateStorage(storage, input.appRoot);
  await mkdir(dirname(envFile), { recursive: true, mode: 0o700 });
  const secrets = installationSecrets();
  const keys = input.recette && await recetteKeys(input.recette.keysFile);
  if (input.recette && !input.recette.licenceServer.startsWith('https://')) throw new Error('LICENCE_SERVER_MUST_USE_HTTPS');
  const content = [
    '# Configuration de cette installation NASSIJ. Elle contient des secrets : à conserver hors du site web',
    '# et à sauvegarder séparément de la base. Sans NASSIJ_IDENTITY_KEY, les seconds facteurs sont perdus.',
    ...(input.recette ? ['# RECETTE : clés de test, données fictives seulement. Ne jamais mettre en production.',
      'NASSIJ_MODE=recette'] : ['NASSIJ_MODE=production']),
    'NASSIJ_PUBLIC_ORIGIN=' + origin,
    'NASSIJ_PRIVATE_STORAGE=' + storage,
    'NASSIJ_INSTALLATION_ID=' + secrets.installationId,
    'NASSIJ_SETUP_SECRET=' + secrets.setupSecret,
    'NASSIJ_IDENTITY_KEY=' + secrets.identityKey,
    '',
    '# Base de données dédiée, à renseigner.',
    'NASSIJ_DB_HOST=127.0.0.1',
    'NASSIJ_DB_PORT=3306',
    'NASSIJ_DB_NAME=',
    'NASSIJ_DB_USER=',
    'NASSIJ_DB_PASSWORD=',
    '',
    '# Port d’écoute local (ignoré sous Passenger, qui le fournit).',
    'NASSIJ_PORT=3000',
    '# Adresse du mandataire immédiat (nginx, Passenger), après vérification : voir la documentation.',
    '#NASSIJ_TRUSTED_PROXY_IPS=127.0.0.1',
    ...(input.recette ? ['# Serveur de licences de recette et sa clé publique.',
      "NASSIJ_LICENCE_PUBLIC_KEYS='" + JSON.stringify(keys) + "'",
      'NASSIJ_LICENCE_SERVER=' + input.recette.licenceServer] : [
      '# Fichiers signés par l’éditeur, obligatoires en production.',
      '#NASSIJ_TRUST_FILE=',
      '#NASSIJ_REGULATORY_FILE=',
      '#NASSIJ_LICENCE_SERVER=']),
    '# Liens HTTPS attribués par l’éditeur, sans identifiants ni paramètres.',
    '#NASSIJ_OFFICIAL_SITE=',
    '#NASSIJ_CLIENT_PORTAL=',
    '# Politique qualifiée de traitement des photos et durée des décisions d’accès.',
    '#NASSIJ_CARD_PHOTO_POLICY=',
    '#NASSIJ_CARD_ACCESS_RETENTION_DAYS=',
    '# Commande d’envoi du serveur (compatible sendmail) et adresse d’expédition. Sans elles, aucun courriel.',
    '#NASSIJ_MAIL_COMMAND=/usr/sbin/sendmail',
    '#NASSIJ_MAIL_FROM=',
    '',
  ].join('\n');
  // Exclusive creation: an existing file holds keys that may already protect data.
  await writeFile(envFile, content, { flag: 'wx', mode: 0o600 }).catch((error: NodeJS.ErrnoException) => {
    throw error.code === 'EEXIST' ? new Error('ALREADY_PREPARED') : error;
  });
}

type Finding = { check: string; status: 'ok' | 'warning' | 'failed'; code?: string };

// Only codes are reported: nothing read from the configuration or the database server.
const codeOf = (error: unknown, fallback: string) =>
  error instanceof Error && /^[A-Z_]+$/.test(error.message) ? error.message : fallback;

export async function preflight(input: { appRoot: string; migrations: URL; env?: NodeJS.ProcessEnv }) {
  const env = input.env ?? process.env;
  const findings: Finding[] = [];
  const step = async <T>(check: string, fallback: string, work: () => Promise<T>) => {
    try {
      const value = await work();
      findings.push({ check, status: 'ok' });
      return value;
    } catch (error) {
      findings.push({ check, status: 'failed', code: codeOf(error, fallback) });
    }
  };
  const warn = (check: string, code: string) => findings.push({ check, status: 'warning', code });

  await step('node', 'NODE_VERSION_UNSUPPORTED', async () => requireNodeVersion());
  const config = await step<AssociationConfig>('configuration', 'CONFIGURATION_INVALID', () => associationConfig(env));
  if (config) {
    await step('stockage', 'STORAGE_UNAVAILABLE', () => verifyPrivateStorage(config.privateStorage, input.appRoot));
    if (config.mode === 'production') {
      if (!config.trust) warn('ancre-licences', 'TRUST_FILE_MISSING');
      if (!config.publication) warn('ancre-profils', 'REGULATORY_FILE_MISSING');
    }
    if (config.origin.startsWith('https:') && !config.proxyPeers?.size) warn('mandataire', 'TRUSTED_PROXY_NOT_SET');
  }
  const database = await step('base', 'DATABASE_UNREACHABLE', async () => {
    const pool = openDatabase(associationDatabase(env));
    try {
      const [rows] = await pool.query<(RowDataPacket & { version: string })[]>('SELECT VERSION() AS version');
      return { pool, version: rows[0]!.version };
    } catch (error) {
      await pool.end();
      throw error;
    }
  });
  if (database) {
    // The acceptance runs use MariaDB 11.4; another engine has to be qualified on the host.
    if (!/^11\.4\..*MariaDB/i.test(database.version)) warn('base-version', 'DATABASE_VERSION_NOT_QUALIFIED');
    await step('migrations', 'MIGRATIONS_REQUIRED', () => requireMigrations(database.pool, 'nassij', input.migrations));
    await database.pool.end();
  }
  return findings;
}
