import { SignJWT, compactVerify } from 'jose';
import type { JWTVerifyGetKey } from 'jose';
import { z } from 'zod';

export const capabilitySchema = z.enum(['technical-audit', 'periods']);
export const environmentSchema = z.enum(['recette', 'production']);
export const activationRequest = z.strictObject({
  version: z.literal(1),
  installationId: z.uuid(),
  capabilities: z.array(capabilitySchema).max(capabilitySchema.options.length)
    .refine((items) => new Set(items).size === items.length),
});

const keyIdSchema = z.string().regex(/^(recette|production)-[a-zA-Z0-9_-]{1,45}$/);
const licencePayload = z.strictObject({
  ...activationRequest.shape,
  environment: environmentSchema,
  jti: z.uuid(),
  sub: z.uuid(),
  iss: z.string(),
  aud: z.literal('nassij-installation'),
  iat: z.number().int(),
  nbf: z.number().int(),
  exp: z.number().int(),
});
type Environment = z.infer<typeof environmentSchema>;
const issuer = (environment: Environment) => 'urn:nassij:licences:' + environment;
const tokenType = 'nassij-licence+jwt';

export async function signLicence(input: z.infer<typeof licencePayload>, key: CryptoKey, keyId: string) {
  const claims = licencePayload.parse(input);
  if (!keyIdSchema.parse(keyId).startsWith(claims.environment + '-') ||
    claims.iss !== issuer(claims.environment) || claims.sub !== claims.installationId ||
    claims.exp <= claims.nbf || claims.nbf < claims.iat) {
    throw new Error('INVALID_LICENCE_CLAIMS');
  }
  return new SignJWT(claims).setProtectedHeader({ alg: 'EdDSA', kid: keyId, typ: tokenType }).sign(key);
}

export async function readLicenceV1(
  token: string, installationId: string, environment: Environment, keys: ReadonlyMap<string, CryptoKey>,
) {
  const selectKey: JWTVerifyGetKey = (header) => {
    const keyId = keyIdSchema.parse(header.kid);
    const key = keys.get(keyId);
    if (header.typ !== tokenType || !keyId.startsWith(environment + '-') || !key) throw new Error('UNKNOWN_LICENCE_KEY');
    return key;
  };
  const { payload, protectedHeader } = await compactVerify(token, selectKey, { algorithms: ['EdDSA'] });
  const claims = licencePayload.parse(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(payload)));
  if (claims.environment !== environment || claims.installationId !== installationId ||
    claims.iss !== issuer(environment) || claims.sub !== installationId ||
    claims.exp <= claims.nbf || claims.nbf < claims.iat) {
    throw new Error('INVALID_LICENCE_CLAIMS');
  }
  return { claims, kid: keyIdSchema.parse(protectedHeader.kid) };
}

export async function verifyLicence(
  token: string, installationId: string, environment: Environment,
  keys: ReadonlyMap<string, CryptoKey>, currentDate = new Date(),
) {
  const { claims } = await readLicenceV1(token, installationId, environment, keys);
  const now = Math.floor(currentDate.getTime() / 1000);
  if (!Number.isFinite(now) || now < claims.nbf || now >= claims.exp) throw new Error('LICENCE_OUTSIDE_VALIDITY');
  return claims;
}
