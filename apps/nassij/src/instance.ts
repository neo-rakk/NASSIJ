// The instance's own key, generated on the server it runs on. Only its public thumbprint leaves it, in activations.
import { generateKeyPairSync } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { calculateJwkThumbprint, exportJWK, importPKCS8, importSPKI } from 'jose';
import type { JWK } from 'jose';

const file = 'instance-key.json';

export async function readInstanceKey(privateStorage: string) {
  let stored: { privateKey: string; publicKey: string };
  try {
    stored = JSON.parse(await readFile(join(privateStorage, file), 'utf8')) as typeof stored;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw new Error('INSTANCE_KEY_UNREADABLE', { cause: error });
  }
  const publicJwk: JWK = await exportJWK(await importSPKI(stored.publicKey, 'EdDSA', { extractable: true }));
  return {
    privateKey: await importPKCS8(stored.privateKey, 'EdDSA'),
    publicJwk, thumbprint: await calculateJwkThumbprint(publicJwk),
  };
}

export async function ensureInstanceKey(privateStorage: string) {
  const existing = await readInstanceKey(privateStorage);
  if (existing) return existing;
  const pair = generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  // Exclusive creation: two processes starting together keep one key.
  await writeFile(join(privateStorage, file), JSON.stringify(pair), { flag: 'wx', mode: 0o600 })
    .catch((error: NodeJS.ErrnoException) => { if (error.code !== 'EEXIST') throw error; });
  return (await readInstanceKey(privateStorage))!;
}

const challengeFile = 'activation-challenge';

export const writeChallenge = (privateStorage: string, challenge: string) =>
  writeFile(join(privateStorage, challengeFile), challenge, { mode: 0o600 });

export async function readChallenge(privateStorage: string) {
  return readFile(join(privateStorage, challengeFile), 'utf8').catch(() => undefined);
}
