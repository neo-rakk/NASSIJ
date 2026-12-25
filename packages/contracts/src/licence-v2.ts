import { SignJWT, jwtVerify, compactVerify } from 'jose';
import { z } from 'zod';
import { commercialOption } from './features.ts';
import { environmentSchema } from './licence-v1.ts';

const prefix = 'urn:nassij:licences:';
const type = 'nassij-licence-v2+jwt';
const unix = z.int().nonnegative().max(253402300799);
const change = z.strictObject({
  kind: z.enum(['renewal', 'transfer']),
  previousLicenceId: z.uuid(),
  previousInstallationId: z.uuid(),
});
export const activationRequestV2 = z.strictObject({
  version: z.literal(2),
  installationId: z.uuid(),
  options: z.array(commercialOption).max(commercialOption.options.length)
    .refine((items) => new Set(items).size === items.length),
  change: change.optional(),
});
const claimsV2 = z.strictObject({
  ...activationRequestV2.shape,
  environment: environmentSchema,
  jti: z.uuid(),
  sub: z.uuid(),
  iss: z.string(),
  aud: z.literal('nassij-installation'),
  iat: unix,
  nbf: unix,
  exp: unix,
  warnAt: unix.optional(),
  graceUntil: unix.optional(),
}).refine((value) => value.sub === value.installationId && value.iss === prefix + value.environment &&
  value.iat <= value.nbf && value.nbf < value.exp &&
  (value.warnAt === undefined || value.warnAt >= value.nbf && value.warnAt < value.exp) &&
  (value.graceUntil === undefined || value.graceUntil > value.exp) &&
  (!value.change || (value.change.previousLicenceId !== value.jti &&
    (value.change.previousInstallationId === value.installationId) === (value.change.kind === 'renewal'))));

const keyPattern = /^(recette|production)-[A-Za-z0-9_-]{1,45}$/;
export async function signLicenceV2(claims: z.input<typeof claimsV2>, key: CryptoKey, kid: string) {
  const data = claimsV2.parse(claims);
  if (!keyPattern.test(kid) || !kid.startsWith(data.environment + '-')) throw new Error('INVALID_LICENCE_KEY');
  return new SignJWT(data).setProtectedHeader({ alg: 'EdDSA', kid, typ: type }).sign(key);
}

export async function readLicenceV2(token: string, instance: string, environment: z.infer<typeof environmentSchema>,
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
  const data = claimsV2.parse(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(payload)));
  if (data.installationId !== instance || data.environment !== environment) throw new Error('INVALID_LICENCE_BINDING');
  return { ...data, kid: z.string().parse(protectedHeader.kid) };
}

export async function verifyPublisherDocument(token: string, purpose: string, anchors: ReadonlyMap<string, CryptoKey>) {
  const { payload } = await jwtVerify(token, (header) => {
    const key = header.kid && anchors.get(header.kid);
    if (!key) throw new Error('UNKNOWN_PUBLISHER_ANCHOR');
    return key;
  }, {
    algorithms: ['EdDSA'], issuer: 'urn:nassij:editeur', audience: purpose,
    typ: purpose + '+jwt', requiredClaims: ['iat'],
  });
  if (typeof payload.iat !== 'number' || !Number.isSafeInteger(payload.iat) ||
    payload.iat > Math.floor(Date.now() / 1000)) throw new Error('INVALID_PUBLICATION_DATE');
  return payload;
}
