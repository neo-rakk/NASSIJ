import { isIP } from 'node:net';
import { isAbsolute } from 'node:path';
import { importPKCS8 } from 'jose';
import { z } from 'zod';
import { databaseConfig } from '../../../packages/shared/src/database.ts';
import { readMode, readPublicUrl } from '../../../packages/shared/src/runtime.ts';
import { slickPaySettings } from './slickpay.ts';

const proxies = (value = '') => new Set(value.split(',').map((ip) => ip.trim()).filter(Boolean)
  .map((ip) => z.string().refine((candidate) => isIP(candidate) !== 0).parse(ip)));

export function licenceDatabase() {
  const e = process.env;
  return databaseConfig.parse({
    host: e.LICENCE_DB_HOST ?? '127.0.0.1',
    port: e.LICENCE_DB_PORT ?? 3306,
    database: e.LICENCE_DB_NAME,
    user: e.LICENCE_DB_USER,
    password: e.LICENCE_DB_PASSWORD,
  });
}

export async function licenceConfig(e: NodeJS.ProcessEnv = process.env) {
  const mode = readMode(e.LICENCE_MODE);
  if (mode === 'production') {
    if (!e.LICENCE_PREINSCRIPTION_DIR) return { mode } as const;
    const site = readPublicUrl(z.string().parse(e.LICENCE_ORIGIN), mode);
    const directory = z.string().refine(isAbsolute).parse(e.LICENCE_PREINSCRIPTION_DIR);
    const command = z.string().refine(isAbsolute).parse(e.LICENCE_MAIL_COMMAND);
    return { mode, ...site, prelaunch: { directory, command }, proxyPeers: proxies(e.LICENCE_TRUSTED_PROXY_IPS) } as const;
  }
  const keyId = z.string().regex(/^recette-[A-Za-z0-9_-]{1,45}$/).parse(e.LICENCE_RECETTE_KEY_ID);
  const privateKey = await importPKCS8(z.string().min(1).parse(e.LICENCE_RECETTE_PRIVATE_KEY), 'EdDSA');
  const issueSecret = z.string().min(32).max(256).parse(e.LICENCE_RECETTE_ISSUE_SECRET);
  // Set on the publisher server only. It is the longest an installation that lost contact keeps working.
  const leaseSeconds = z.coerce.number().int().min(1).max(30).parse(e.LICENCE_LEASE_DAYS ?? 7) * 86400;
  // Public address of the portal pages, with its folder if any (no domain is written in the code). Without it only
  // the API is served.
  const { origin, basePath = '' } = e.LICENCE_ORIGIN ? readPublicUrl(e.LICENCE_ORIGIN, mode) : {};
  // Private folder of the published packages, outside the application.
  const distributionDirectory = e.LICENCE_DISTRIBUTION_DIR || undefined;
  // 32 bytes, base64url: encrypts the second factor of publisher accounts. Without it there is no publisher web area.
  const operatorKey = e.LICENCE_OPERATOR_KEY
    ? Buffer.from(z.string().regex(/^[A-Za-z0-9_-]{43}$/).parse(e.LICENCE_OPERATOR_KEY), 'base64url') : undefined;
  // The server's own sendmail-compatible command. Without it, no verification or recovery message can leave.
  const mail = e.LICENCE_MAIL_COMMAND ? {
    command: z.string().refine(isAbsolute).parse(e.LICENCE_MAIL_COMMAND), from: z.email().max(254).parse(e.LICENCE_MAIL_FROM),
  } : undefined;
  // Immediate reverse proxies whose forwarded client address is believed; without them limits see the proxy.
  const proxyPeers = proxies(e.LICENCE_TRUSTED_PROXY_IPS);
  return { mode, keyId, privateKey, issueSecret, leaseSeconds, origin, basePath, distributionDirectory, operatorKey, mail,
    proxyPeers, slickPay: slickPaySettings(e) } as const;
}
