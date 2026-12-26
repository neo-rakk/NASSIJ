// Operating lease of an edition, bound to one installation, one instance key and one domain (ACTIVATION-001).
// The title (purchase or subscription) lives on the licence server; only this bounded proof reaches the instance.
import { compactVerify, SignJWT } from 'jose';
import { z } from 'zod';
import { canonicalDomain } from './domain.ts';
import { environmentSchema } from './licence-v1.ts';

const maximumLeaseSeconds = 90 * 86400;
const type = 'nassij-lease-v3+jwt';
const unix = z.int().nonnegative().max(253402300799);
export const editionSchema = z.enum(['essentiel', 'pro']);
const termSchema = z.enum(['annual', 'perpetual']);
export const thumbprint = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

const claimsV3 = z.strictObject({
  version: z.literal(3),
  environment: environmentSchema,
  jti: z.uuid(),
  sub: z.uuid(),
  iss: z.string(),
  aud: z.literal('nassij-installation'),
  iat: unix,
  nbf: unix,
  exp: unix,
  warnAt: unix.optional(),
  installationId: z.uuid(),
  titleId: z.uuid(),
  holderId: z.uuid(),
  edition: editionSchema,
  term: termSchema,
  titleUntil: unix.optional(),
  softwareVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
  domain: z.string().max(253),
  instanceKey: thumbprint,
  generation: z.int().positive(),
}).refine((value) => value.sub === value.installationId &&
  value.iss === 'urn:nassij:licences:' + value.environment &&
  value.iat <= value.nbf && value.nbf < value.exp && value.exp - value.nbf <= maximumLeaseSeconds &&
  (value.warnAt === undefined || value.warnAt >= value.nbf && value.warnAt < value.exp) &&
  (value.term === 'annual' ? value.titleUntil !== undefined && value.exp <= value.titleUntil : value.titleUntil === undefined) &&
  !(value.edition === 'essentiel' && value.term === 'perpetual') &&
  canonicalDomain(value.domain, value.environment === 'recette') === value.domain);

export type LeaseClaims = z.input<typeof claimsV3>;
const keyPattern = /^(recette|production)-[A-Za-z0-9_-]{1,45}$/;

export async function signLease(claims: LeaseClaims, key: CryptoKey, kid: string) {
  const data = claimsV3.parse(claims);
  if (!keyPattern.test(kid) || !kid.startsWith(data.environment + '-')) throw new Error('INVALID_LICENCE_KEY');
  return new SignJWT(data).setProtectedHeader({ alg: 'EdDSA', kid, typ: type }).sign(key);
}

export async function readLease(token: string, instance: string, environment: z.infer<typeof environmentSchema>,
  keys: ReadonlyMap<string, CryptoKey>) {
  const { payload, protectedHeader } = await compactVerify(token, (header) => {
    const kid = header.kid;
    if (header.typ !== type || !kid || !keyPattern.test(kid) || !kid.startsWith(environment + '-')) {
      throw new Error('INVALID_LICENCE_HEADER');
    }
    const key = keys.get(kid);
    if (!key) throw new Error('UNKNOWN_LICENCE_KEY');
    return key;
  }, { algorithms: ['EdDSA'] });
  const data = claimsV3.parse(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(payload)));
  if (data.installationId !== instance || data.environment !== environment) throw new Error('INVALID_LICENCE_BINDING');
  return { ...data, kid: z.string().parse(protectedHeader.kid) };
}
