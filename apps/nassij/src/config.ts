import { importSPKI } from 'jose';
import { z } from 'zod';
import { databaseConfig } from '../../../packages/shared/src/database.ts';
import { isIP } from 'node:net';
import { readFile } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { readInstanceKey } from './instance.ts';
import { licenceTrust } from './licensing.ts';
import { regulatoryPublication } from './regulatory.ts';
import type { GovernanceConstraint } from './regulatory.ts';
import type { NinKeys } from './identity/nin-vault.ts';
import type { Mail } from '../../../packages/shared/src/mail.ts';
import { smtpConfig } from './communication/smtp.ts';
import { readEditorFile } from './publisher.ts';
import { readMode, readOrigin } from '../../../packages/shared/src/runtime.ts';

export function associationDatabase(e = process.env) {
  return databaseConfig.parse({
    host: e.NASSIJ_DB_HOST ?? '127.0.0.1',
    port: e.NASSIJ_DB_PORT ?? 3306,
    database: e.NASSIJ_DB_NAME,
    user: e.NASSIJ_DB_USER,
    password: e.NASSIJ_DB_PASSWORD,
  });
}

export type AssociationConfig = {
  mode: 'production' | 'recette';
  origin: string;
  installationId: string;
  setupSecret: string;
  officialSite?: string;
  clientPortal?: string;
  licenceServer?: string;
  guidedSetup?: boolean;
  privateStorage: string;
  cardPhotoPolicy?: string;
  cardAccessRetentionDays?: number;
  keys: ReadonlyMap<string, CryptoKey>;
  trust?: Awaited<ReturnType<typeof licenceTrust>>;
  publication?: ReturnType<typeof regulatoryPublication>;
  // Fictive constraints for recette only; never read from the environment and ignored in production.
  recetteConstraints?: readonly GovernanceConstraint[];
  proxyPeers?: ReadonlySet<string>;
  identityKey?: Buffer;
  // Thumbprint of the local instance key; leases name it.
  instanceKey?: string;
  // Signed continuity declaration of the publisher, if its licence service has stopped.
  continuity?: string;
  // Recette only: public keys that may sign it. Production reads them from the trust file.
  continuityKeys?: ReadonlyMap<string, CryptoKey>;
  // Total size of registration documents this installation accepts.
  documentQuotaBytes?: number;
  // Antivirus command reading a file on its standard input, such as clamdscan. Without it no file is scanned.
  documentScanner?: string;
  // The server's sendmail-compatible command. Without it, messages are only read after signing in.
  mail?: Mail | NonNullable<ReturnType<typeof smtpConfig>>;
  // Local keys protecting national identification numbers. Without them none is collected.
  ninKeys?: NinKeys;
};

function parseIdentityKey(value: string | undefined) {
  if (value === undefined) return undefined;
  const valid = z.string().regex(/^[A-Za-z0-9_-]{43}$/).parse(value);
  const decoded = Buffer.from(valid, 'base64url');
  if (decoded.length !== 32 || decoded.toString('base64url') !== valid) throw new Error('INVALID_IDENTITY_KEY');
  return decoded;
}

// Keys are kept, with their identifiers, as long as a number sealed under them exists.
function parseNinKeys(value: string, active: string | undefined): NinKeys {
  const entries = Object.entries(z.record(z.string().regex(/^[a-z0-9-]{1,40}$/), z.string()).parse(JSON.parse(value)));
  const keys = new Map(entries.map(([id, key]) => [id, parseIdentityKey(key)!] as const));
  if (!active || !keys.has(active)) throw new Error('INVALID_NIN_KEYS');
  return { active, keys };
}

export type SecuritySettings = Pick<AssociationConfig, 'mode' | 'installationId' | 'setupSecret' | 'identityKey'>;

export function associationSecuritySettings(e = process.env): SecuritySettings {
  return {
    mode: readMode(e.NASSIJ_MODE),
    installationId: z.uuid().parse(e.NASSIJ_INSTALLATION_ID),
    setupSecret: z.string().min(32).max(256).parse(e.NASSIJ_SETUP_SECRET),
    identityKey: parseIdentityKey(e.NASSIJ_IDENTITY_KEY),
  };
}

const publicKeys = async (keys: Record<string, string>) => new Map(await Promise.all(
  Object.entries(keys).map(async ([id, pem]) => [id, await importSPKI(pem, 'EdDSA')] as const)));

function publicHttps(value?: string) {
  if (!value) return undefined;
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new Error('INVALID_PUBLISHER_URL');
  }
  return url.href.replace(/\/+$/, '');
}

export async function associationConfig(e = process.env): Promise<AssociationConfig> {
  const security = associationSecuritySettings(e);
  const { mode } = security;
  const config: AssociationConfig = {
    ...security,
    origin: readOrigin(e.NASSIJ_PUBLIC_ORIGIN, mode),
    cardAccessRetentionDays: e.NASSIJ_CARD_ACCESS_RETENTION_DAYS === undefined ? undefined :
      z.coerce.number().int().min(1).max(3650).parse(e.NASSIJ_CARD_ACCESS_RETENTION_DAYS),
    cardPhotoPolicy: e.NASSIJ_CARD_PHOTO_POLICY ? z.string().trim().min(1).max(120).parse(e.NASSIJ_CARD_PHOTO_POLICY) : undefined,
    officialSite: publicHttps(e.NASSIJ_OFFICIAL_SITE),
    clientPortal: publicHttps(e.NASSIJ_CLIENT_PORTAL),
    licenceServer: e.NASSIJ_LICENCE_SERVER || (e.NASSIJ_INSTALL_HOME && mode === 'production' ? 'https://nassij.org' : undefined),
    guidedSetup: Boolean(e.NASSIJ_INSTALL_HOME),
    privateStorage: z.string().min(1).parse(e.NASSIJ_PRIVATE_STORAGE),
    keys: new Map(),
    proxyPeers: new Set((e.NASSIJ_TRUSTED_PROXY_IPS ?? '').split(',').map((ip) => ip.trim()).filter(Boolean)
      .map((ip) => z.string().refine((candidate) => isIP(candidate) !== 0).parse(ip))),
  };
  config.instanceKey = (await readInstanceKey(config.privateStorage))?.thumbprint;
  if (e.NASSIJ_CONTINUITY_FILE) config.continuity = (await readFile(e.NASSIJ_CONTINUITY_FILE, 'utf8')).trim();
  if (e.NASSIJ_DOCUMENT_QUOTA_MB !== undefined) {
    config.documentQuotaBytes = z.coerce.number().int().min(1).max(100_000).parse(e.NASSIJ_DOCUMENT_QUOTA_MB) * 1024 * 1024;
  }
  if (e.NASSIJ_DOCUMENT_SCANNER !== undefined) {
    config.documentScanner = z.string().refine(isAbsolute).parse(e.NASSIJ_DOCUMENT_SCANNER);
  }
  config.mail = smtpConfig(e);
  if (!config.mail && e.NASSIJ_MAIL_COMMAND !== undefined) {
    config.mail = { command: z.string().refine(isAbsolute).parse(e.NASSIJ_MAIL_COMMAND),
      from: z.email().max(254).parse(e.NASSIJ_MAIL_FROM) };
  }
  if (e.NASSIJ_NIN_KEYS !== undefined) config.ninKeys = parseNinKeys(e.NASSIJ_NIN_KEYS, e.NASSIJ_NIN_ACTIVE_KEY);
  if (mode === 'production') {
    if (e.NASSIJ_LICENCE_PUBLIC_KEYS !== undefined || e.NASSIJ_CONTINUITY_PUBLIC_KEYS !== undefined) {
      throw new Error('LOCAL_LICENCE_KEYS_FORBIDDEN');
    }
    if (e.NASSIJ_TRUST_FILE) config.trust = await licenceTrust(await readEditorFile(e.NASSIJ_TRUST_FILE, 'nassij-licence-trust-v1'));
    if (e.NASSIJ_REGULATORY_FILE) {
      config.publication = regulatoryPublication(await readEditorFile(e.NASSIJ_REGULATORY_FILE, 'nassij-regulatory-v1'));
    }
    return config;
  }
  if (e.NASSIJ_TRUST_FILE || e.NASSIJ_REGULATORY_FILE) throw new Error('EDITOR_FILES_FORBIDDEN_IN_RECETTE');
  const keys = z.record(z.string().regex(/^recette-[A-Za-z0-9_-]{1,45}$/), z.string())
    .parse(JSON.parse(e.NASSIJ_LICENCE_PUBLIC_KEYS ?? '{}'));
  if (!Object.keys(keys).length) throw new Error('NO_VALID_LICENCE_KEYS');
  config.keys = await publicKeys(keys);
  const continuity = z.record(z.string().regex(/^recette-continuity-[A-Za-z0-9_-]{1,34}$/), z.string())
    .parse(JSON.parse(e.NASSIJ_CONTINUITY_PUBLIC_KEYS ?? '{}'));
  if (Object.values(continuity).some((pem) => Object.values(keys).some((other) => other.trim() === pem.trim()))) {
    throw new Error('CONTINUITY_KEY_NOT_SEPARATE');
  }
  config.continuityKeys = await publicKeys(continuity);
  return config;
}
