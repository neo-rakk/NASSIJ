import { compactVerify, SignJWT } from 'jose';
import { z } from 'zod';
import { environmentSchema } from './licence-v1.ts';

const type = 'nassij-distribution-update-v1+jwt';
export const platform = z.enum(['cpanel', 'vps']);
export const stableVersion = z.string().regex(/^(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,3})$/);
const digest = z.strictObject({ bytes: z.int().positive(), sha256: z.string().regex(/^[0-9a-f]{64}$/) });
export const releaseNotes = z.strictObject({
  fr: z.string().trim().min(3).max(2000),
  ar: z.string().trim().min(3).max(2000),
});

export function compareStableVersions(first: string, second: string) {
  const a = stableVersion.parse(first).split('.').map(Number);
  const b = stableVersion.parse(second).split('.').map(Number);
  return a[0]! - b[0]! || a[1]! - b[1]! || a[2]! - b[2]!;
}

const manifest = z.strictObject({
  environment: environmentSchema,
  iss: z.string(),
  iat: z.int().nonnegative(),
  version: stableVersion,
  sourceMinimum: stableVersion,
  mariaDbMinimum: stableVersion,
  notes: releaseNotes,
  files: z.strictObject({ cpanel: digest, vps: digest }),
}).refine((value) => value.iss === 'urn:nassij:licences:' + value.environment &&
  compareStableVersions(value.sourceMinimum, value.version) < 0,
{ message: 'INVALID_UPDATE_COMPATIBILITY' });

export async function signUpdateManifest(data: z.input<typeof manifest>, key: CryptoKey, kid: string) {
  return new SignJWT(manifest.parse(data)).setProtectedHeader({ alg: 'EdDSA', kid, typ: type }).sign(key);
}

export async function readUpdateManifest(token: string, environment: z.infer<typeof environmentSchema>,
  keys: ReadonlyMap<string, CryptoKey>) {
  if (token.length > 50_000) throw new Error('INVALID_UPDATE_MANIFEST');
  const { payload } = await compactVerify(token, (header) => {
    const key = header.typ === type && header.kid?.startsWith(environment + '-') ? keys.get(header.kid) : undefined;
    if (!key) throw new Error('UNKNOWN_LICENCE_KEY');
    return key;
  }, { algorithms: ['EdDSA'] });
  const data = manifest.parse(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(payload)));
  if (data.environment !== environment) throw new Error('INVALID_LICENCE_BINDING');
  return data;
}
