import { SignJWT, jwtVerify } from 'jose';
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

export async function verifyLicence(
  token: string, installationId: string, environment: Environment,
  keys: ReadonlyMap<string, CryptoKey>, currentDate = new Date(),
) {
  const selectKey: JWTVerifyGetKey = (header) => {
    const keyId = keyIdSchema.parse(header.kid);
    const key = keys.get(keyId);
    if (!keyId.startsWith(environment + '-') || !key) throw new Error('UNKNOWN_LICENCE_KEY');
    return key;
  };
  const { payload } = await jwtVerify(token, selectKey, {
    algorithms: ['EdDSA'], typ: tokenType, issuer: issuer(environment),
    audience: 'nassij-installation', subject: installationId, currentDate,
    requiredClaims: ['exp', 'nbf', 'iat', 'jti'],
  });
  const claims = licencePayload.parse(payload);
  if (claims.environment !== environment || claims.installationId !== installationId ||
    claims.exp <= claims.nbf || claims.nbf < claims.iat) {
    throw new Error('INVALID_LICENCE_CLAIMS');
  }
  return claims;
}
