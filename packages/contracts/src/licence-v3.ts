// Operating lease of an edition, bound to one installation, one instance key and one domain (ACTIVATION-001).
// The title (purchase or subscription) lives on the licence server; only this bounded proof reaches the instance.
import { compactVerify, SignJWT } from 'jose';
import { z } from 'zod';
import { canonicalDomain } from './domain.ts';
import { editionServes } from './editions.ts';
import { environmentSchema } from './licence-v1.ts';

const maximumLeaseSeconds = 30 * 86400;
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
  holderNature: z.enum(['association', 'csa-unisport', 'csa-omnisports']).optional(),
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
  (value.holderNature === undefined || editionServes(value.edition, value.holderNature)) &&
  canonicalDomain(value.domain, value.environment === 'recette') === value.domain);

export type LeaseClaims = z.input<typeof claimsV3>;
const keyPattern = /^(recette|production)-[A-Za-z0-9_-]{1,45}$/;

export async function signLease(claims: LeaseClaims, key: CryptoKey, kid: string) {
  const data = claimsV3.parse(claims);
  if (!keyPattern.test(kid) || !kid.startsWith(data.environment + '-')) throw new Error('INVALID_LICENCE_KEY');
  return new SignJWT(data).setProtectedHeader({ alg: 'EdDSA', kid, typ: type }).sign(key);
}

async function read(token: string, expected: string, environment: z.infer<typeof environmentSchema>,
  keys: ReadonlyMap<string, CryptoKey>) {
  const { payload, protectedHeader } = await compactVerify(token, (header) => {
    const kid = header.kid;
    if (header.typ !== expected || !kid || !keyPattern.test(kid) || !kid.startsWith(environment + '-') ||
      kid.startsWith(continuityKey(environment)) !== (expected === continuityType)) {
      throw new Error('INVALID_LICENCE_HEADER');
    }
    const key = keys.get(kid);
    if (!key) throw new Error('UNKNOWN_LICENCE_KEY');
    return key;
  }, { algorithms: ['EdDSA'] });
  return { payload: JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(payload)) as unknown,
    kid: z.string().parse(protectedHeader.kid) };
}

export async function readLease(token: string, instance: string, environment: z.infer<typeof environmentSchema>,
  keys: ReadonlyMap<string, CryptoKey>) {
  const { payload, kid } = await read(token, type, environment, keys);
  const data = claimsV3.parse(payload);
  if (data.installationId !== instance || data.environment !== environment) throw new Error('INVALID_LICENCE_BINDING');
  return { ...data, kid };
}

const editorMessage = {
  version: z.literal(3), environment: environmentSchema, jti: z.uuid(), iss: z.string(),
  aud: z.literal('nassij-installation'), iat: unix,
};
const fromEditor = (value: { iss: string; environment: string }) => value.iss === 'urn:nassij:licences:' + value.environment;

// Withdrawal of one installation (revoked title, or release decided on the portal), applied as soon as received.
const noticeType = 'nassij-notice-v3+jwt';
const notice = z.strictObject({
  ...editorMessage, sub: z.uuid(), installationId: z.uuid(), titleId: z.uuid(), kind: z.enum(['revoked', 'released']),
}).refine((value) => value.sub === value.installationId && fromEditor(value));

// Declared once, when the licence service stops for good: purchased (perpetual) titles keep working without it.
// Signed by a key of its own, kept offline: whoever takes the licence server cannot declare it.
const continuityType = 'nassij-continuity-v3+jwt';
const continuity = z.strictObject({ ...editorMessage,
  // Lifts the binding to the registered domain; otherwise only the end date of the lease is lifted.
  domainRelease: z.boolean(),
  excludedTitles: z.array(z.uuid()).max(10_000),
  // Titles moved or released: leases older than this activation generation stay dead.
  minimumGenerations: z.record(z.uuid(), z.int().positive()),
}).refine(fromEditor);

const continuityKey = (environment: string) => environment + '-continuity-';

async function sign(data: { environment: string }, typ: string, key: CryptoKey, kid: string) {
  if (!keyPattern.test(kid) || !kid.startsWith(data.environment + '-') ||
    kid.startsWith(continuityKey(data.environment)) !== (typ === continuityType)) throw new Error('INVALID_LICENCE_KEY');
  return new SignJWT(data).setProtectedHeader({ alg: 'EdDSA', kid, typ }).sign(key);
}
export const signNotice = async (claims: z.input<typeof notice>, key: CryptoKey, kid: string) =>
  sign(notice.parse(claims), noticeType, key, kid);
export const signContinuity = async (claims: z.input<typeof continuity>, key: CryptoKey, kid: string) =>
  sign(continuity.parse(claims), continuityType, key, kid);

export async function readNotice(token: string, instance: string, environment: z.infer<typeof environmentSchema>,
  keys: ReadonlyMap<string, CryptoKey>) {
  const data = notice.parse((await read(token, noticeType, environment, keys)).payload);
  if (data.installationId !== instance || data.environment !== environment) throw new Error('INVALID_LICENCE_BINDING');
  return data;
}

export async function readContinuity(token: string, environment: z.infer<typeof environmentSchema>,
  keys: ReadonlyMap<string, CryptoKey>) {
  const { payload, kid } = await read(token, continuityType, environment, keys);
  const data = continuity.parse(payload);
  if (data.environment !== environment) throw new Error('INVALID_LICENCE_BINDING');
  return { ...data, kid };
}
