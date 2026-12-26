import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { readManifest } from '../../../packages/contracts/src/distribution-v1.ts';
import type { AssociationConfig } from './config.ts';

async function fileDigest(path: string) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
  return hash.digest('hex');
}

// Before an update: the downloaded package must be the one the publisher signed.
export async function verifyPackage(path: string, signedManifest: string, mode: AssociationConfig['mode'],
  keys: ReadonlyMap<string, CryptoKey>) {
  const manifest = await readManifest(signedManifest.trim(), mode, keys);
  if ((await stat(path)).size !== manifest.bytes || await fileDigest(path) !== manifest.sha256) {
    throw new Error('PACKAGE_ALTERED');
  }
  return manifest;
}
