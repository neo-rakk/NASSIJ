import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { readUpdateManifest } from '../../../packages/contracts/src/distribution-update-v1.ts';
import { readManifest } from '../../../packages/contracts/src/distribution-v1.ts';
import type { AssociationConfig } from './config.ts';

async function fileDigest(path: string) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
  return hash.digest('hex');
}

async function verifyFile(path: string, expected: { bytes: number; sha256: string }) {
  const info = await stat(path);
  if (!info.isFile() || info.size !== expected.bytes || await fileDigest(path) !== expected.sha256) {
    throw new Error('PACKAGE_ALTERED');
  }
}

// Before an update: the downloaded package must be the one the publisher signed.
export async function verifyPackage(path: string, signedManifest: string, mode: AssociationConfig['mode'],
  keys: ReadonlyMap<string, CryptoKey>) {
  const manifest = await readManifest(signedManifest.trim(), mode, keys);
  await verifyFile(path, manifest);
  return manifest;
}

export async function verifyUpdatePackage(path: string, signedManifest: string, target: 'cpanel' | 'vps',
  mode: AssociationConfig['mode'], keys: ReadonlyMap<string, CryptoKey>) {
  const manifest = await readUpdateManifest(signedManifest.trim(), mode, keys);
  await verifyFile(path, manifest.files[target]);
  return manifest;
}
