// Signed description of a published package, so that its integrity can be checked away from the portal.
import { compactVerify, SignJWT } from 'jose';
import { z } from 'zod';
import { environmentSchema } from './licence-v1.ts';

const type = 'nassij-distribution-v1+jwt';
export const versionSchema = z.string().regex(/^\d{1,4}\.\d{1,4}\.\d{1,4}(-[A-Za-z0-9.]{1,20})?$/);
const manifest = z.strictObject({
  environment: environmentSchema, iss: z.string(), iat: z.int().nonnegative(), version: versionSchema,
  bytes: z.int().positive(), sha256: z.string().regex(/^[0-9a-f]{64}$/),
}).refine((value) => value.iss === 'urn:nassij:licences:' + value.environment);

export async function signManifest(data: z.input<typeof manifest>, key: CryptoKey, kid: string) {
  return new SignJWT(manifest.parse(data)).setProtectedHeader({ alg: 'EdDSA', kid, typ: type }).sign(key);
}

export async function readManifest(token: string, environment: z.infer<typeof environmentSchema>,
  keys: ReadonlyMap<string, CryptoKey>) {
  const { payload } = await compactVerify(token, (header) => {
    const key = header.typ === type && header.kid?.startsWith(environment + '-') ? keys.get(header.kid) : undefined;
    if (!key) throw new Error('UNKNOWN_LICENCE_KEY');
    return key;
  }, { algorithms: ['EdDSA'] });
  const data = manifest.parse(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(payload)));
  if (data.environment !== environment) throw new Error('INVALID_LICENCE_BINDING');
  return data;
}
