import { decodeProtectedHeader, importSPKI } from 'jose';
import { z } from 'zod';
import { readLicenceV1, environmentSchema } from '../../../packages/contracts/src/licence-v1.ts';
import { readLicenceV2 } from '../../../packages/contracts/src/licence-v2.ts';
import { fingerprint, publicationHeader } from './publisher.ts';

const licenceIdSet = z.array(z.uuid()).max(10000).refine((ids) => new Set(ids).size === ids.length);
const keyId = z.string().regex(/^production-[A-Za-z0-9_-]{1,45}$/);
const trustSchema = z.strictObject({
  ...publicationHeader,
  aud: z.literal('nassij-licence-trust-v1'),
  keys: z.array(z.strictObject({
    id: keyId, spki: z.string().min(1).max(500),
    firstIssue: z.int().nonnegative(), lastIssue: z.int().nonnegative().optional(),
  })).max(32).refine((keys) => new Set(keys.map((key) => key.id)).size === keys.length &&
    keys.every((key) => key.lastIssue === undefined || key.lastIssue >= key.firstIssue)),
  revokedKeys: z.array(keyId).max(1000),
  revokedLicences: licenceIdSet,
  transferredLicences: licenceIdSet,
});

export async function licenceTrust(payload: unknown) {
  const data = trustSchema.parse(payload);
  const keys = new Map(await Promise.all(data.keys.map(async (key) =>
    [key.id, await importSPKI(key.spki, 'EdDSA')] as const)));
  return {
    sequence: data.sequence, digest: fingerprint(data), keys,
    issueWindows: new Map(data.keys.map((key) => [key.id, key])),
    revokedKeys: new Set(data.revokedKeys),
    revokedLicences: new Set(data.revokedLicences),
    transferredLicences: new Set(data.transferredLicences),
  };
}
type Trust = Awaited<ReturnType<typeof licenceTrust>>;
type Config = {
  mode: z.infer<typeof environmentSchema>;
  installationId: string;
  keys: ReadonlyMap<string, CryptoKey>;
  trust?: Trust;
};
async function readLegacy(token: string, config: Config, keys: ReadonlyMap<string, CryptoKey>) {
  const { claims, kid } = await readLicenceV1(token, config.installationId, config.mode, keys);
  return { ...claims, kid };
}
type Verified = Awaited<ReturnType<typeof readLegacy>> | Awaited<ReturnType<typeof readLicenceV2>>;

export async function assessLicence(token: string | undefined, config: Config, instant = new Date()) {
  if (!token) return { state: 'unactivated' } as const;
  const now = Math.floor(instant.getTime() / 1000);
  const trust = config.mode === 'production' ? config.trust : undefined;
  const keys = config.mode === 'production' ? trust?.keys ?? new Map<string, CryptoKey>() : config.keys;
  let claims: Verified;
  try {
    const header = decodeProtectedHeader(token);
    claims = header.typ === 'nassij-licence-v2+jwt'
      ? await readLicenceV2(token, config.installationId, config.mode, keys)
      : await readLegacy(token, config, keys);
    const window = trust?.issueWindows.get(claims.kid);
    if (!Number.isFinite(now) || (config.mode === 'production' && (!window ||
      claims.iat < window.firstIssue || (window.lastIssue !== undefined && claims.iat > window.lastIssue)))) {
      return { state: 'invalid' } as const;
    }
  } catch {
    return { state: 'invalid' } as const;
  }
  if (trust?.revokedKeys.has(claims.kid) || trust?.revokedLicences.has(claims.jti)) {
    return { state: 'revoked', claims } as const;
  }
  if (trust?.transferredLicences.has(claims.jti)) return { state: 'transferred', claims } as const;
  if (now < claims.nbf) return { state: 'unactivated' } as const;
  if (now >= claims.exp) {
    return { state: claims.version === 2 && claims.graceUntil !== undefined &&
      now < claims.graceUntil ? 'grace' : 'expired', claims } as const;
  }
  return { state: claims.version === 2 && claims.warnAt !== undefined &&
    now >= claims.warnAt ? 'expiring' : 'valid', claims } as const;
}
