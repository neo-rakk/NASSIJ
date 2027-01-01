import { decodeProtectedHeader, importSPKI } from 'jose';
import { z } from 'zod';
import { readLicenceV1, environmentSchema } from '../../../packages/contracts/src/licence-v1.ts';
import { readLicenceV2 } from '../../../packages/contracts/src/licence-v2.ts';
import { readContinuity, readLease } from '../../../packages/contracts/src/licence-v3.ts';
import { canonicalDomain } from '../../../packages/contracts/src/domain.ts';
import { editionServes } from '../../../packages/contracts/src/editions.ts';
import type { Edition, Nature } from '../../../packages/contracts/src/editions.ts';
import { fingerprint, publicationHeader } from './publisher.ts';

const licenceIdSet = z.array(z.uuid()).max(10000).refine((ids) => new Set(ids).size === ids.length);
const keyId = z.string().regex(/^production-[A-Za-z0-9_-]{1,45}$/);
const continuityKeyId = z.string().regex(/^production-continuity-[A-Za-z0-9_-]{1,34}$/);
const trustSchema = z.strictObject({
  ...publicationHeader,
  aud: z.literal('nassij-licence-trust-v1'),
  keys: z.array(z.strictObject({
    id: keyId, spki: z.string().min(1).max(500),
    firstIssue: z.int().nonnegative(), lastIssue: z.int().nonnegative().optional(),
  })).max(32).refine((keys) => new Set(keys.map((key) => key.id)).size === keys.length &&
    keys.every((key) => key.lastIssue === undefined || key.lastIssue >= key.firstIssue)),
  // Offline keys that may only declare the end of the licence service. Several allow succession or a third party.
  continuityKeys: z.array(z.strictObject({ id: continuityKeyId, spki: z.string().min(1).max(500) })).max(8).default([]),
  revokedKeys: z.array(keyId).max(1000),
  revokedLicences: licenceIdSet,
  transferredLicences: licenceIdSet,
}).refine((trust) => {
  const operating = new Set(trust.keys.map((key) => key.spki.trim()));
  return trust.keys.every((key) => !key.id.startsWith('production-continuity-')) &&
    trust.continuityKeys.every((key) => !operating.has(key.spki.trim())) &&
    new Set(trust.continuityKeys.map((key) => key.id)).size === trust.continuityKeys.length;
});

export async function licenceTrust(payload: unknown) {
  const data = trustSchema.parse(payload);
  const keys = new Map(await Promise.all(data.keys.map(async (key) =>
    [key.id, await importSPKI(key.spki, 'EdDSA')] as const)));
  return {
    sequence: data.sequence, digest: fingerprint(data), keys,
    continuityKeys: new Map(await Promise.all(data.continuityKeys.map(async (key) =>
      [key.id, await importSPKI(key.spki, 'EdDSA')] as const))),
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
  // Recette only; production reads them from the trust file.
  continuityKeys?: ReadonlyMap<string, CryptoKey>;
  // Needed by leases only: the declared public origin and the thumbprint of the local instance key.
  origin?: string;
  instanceKey?: string;
  // Signed declaration of the publisher that its licence service has stopped for good.
  continuity?: string;
};
async function readLegacy(token: string, config: Config, keys: ReadonlyMap<string, CryptoKey>) {
  const { claims, kid } = await readLicenceV1(token, config.installationId, config.mode, keys);
  return { ...claims, kid };
}
export type Verified = Awaited<ReturnType<typeof readLegacy>> | Awaited<ReturnType<typeof readLicenceV2>> |
  Awaited<ReturnType<typeof readLease>>;

// Historical licences (versions 1 and 2) never carried an edition: they open the common functions only.
export const editionOf = (claims: Verified): Edition => claims.version === 3 ? claims.edition : 'essentiel';
export const licenceServesNature = (claims: Verified, nature: Nature) =>
  editionServes(editionOf(claims), nature) &&
  (claims.version !== 3 || claims.holderNature === undefined || claims.holderNature === nature);

// What a continuity declaration lifts for this lease: its end date, and its domain if the declaration says so.
// It grants nothing else, and only to a purchased title.
async function continuityFor(claims: Verified, config: Config) {
  if (!config.continuity || claims.version !== 3 || claims.term !== 'perpetual') return;
  const trust = config.mode === 'production' ? config.trust : undefined;
  const keys = config.mode === 'production' ? trust?.continuityKeys : config.continuityKeys;
  if (!keys) return;
  const declared = await readContinuity(config.continuity, config.mode, keys).catch(() => undefined);
  if (!declared || trust?.revokedKeys.has(declared.kid) || declared.excludedTitles.includes(claims.titleId) ||
    claims.generation < (declared.minimumGenerations[claims.titleId] ?? 1)) return;
  return declared;
}

// Keys that sign what the publisher says: the signed trust file in production, local recette keys otherwise.
export const editorKeys = (config: Config) =>
  config.mode === 'production' ? config.trust?.keys ?? new Map<string, CryptoKey>() : config.keys;

export async function assessLicence(token: string | undefined, config: Config, instant = new Date()) {
  if (!token) return { state: 'unactivated' } as const;
  const now = Math.floor(instant.getTime() / 1000);
  const trust = config.mode === 'production' ? config.trust : undefined;
  const keys = editorKeys(config);
  let claims: Verified;
  let continued: Awaited<ReturnType<typeof continuityFor>>;
  try {
    const header = decodeProtectedHeader(token);
    claims = header.typ === 'nassij-lease-v3+jwt' ? await readLease(token, config.installationId, config.mode, keys)
      : header.typ === 'nassij-licence-v2+jwt' ? await readLicenceV2(token, config.installationId, config.mode, keys)
      : await readLegacy(token, config, keys);
    continued = await continuityFor(claims, config);
    // A lease copied to another domain or another instance opens nothing.
    if (claims.version === 3 && (claims.instanceKey !== config.instanceKey || !continued?.domainRelease &&
      (!config.origin || canonicalDomain(config.origin, config.mode === 'recette') !== claims.domain))) {
      return { state: 'invalid' } as const;
    }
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
  if (now >= claims.exp && !continued) {
    return { state: claims.version === 2 && claims.graceUntil !== undefined &&
      now < claims.graceUntil ? 'grace' : 'expired', claims } as const;
  }
  return { state: !continued && claims.version !== 1 && claims.warnAt !== undefined &&
    now >= claims.warnAt ? 'expiring' : 'valid', claims } as const;
}
