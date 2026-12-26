// Signs the continuity declaration on a machine kept offline: no database, no network, no licence server.
// NASSIJ_CONTINUITY_PASSPHRASE=… node continuity.js <private-key.pem> <key-id> < declaration.json
import { createPrivateKey, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { importPKCS8 } from 'jose';
import { z } from 'zod';
import { environmentSchema } from '../../../packages/contracts/src/licence-v1.ts';
import { signContinuity } from '../../../packages/contracts/src/licence-v3.ts';

const [keyFile, keyId] = process.argv.slice(2);
const chunks: Buffer[] = [];
for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
try {
  const input = z.strictObject({
    environment: environmentSchema, domainRelease: z.boolean(), excludedTitles: z.array(z.uuid()),
    minimumGenerations: z.record(z.uuid(), z.int().positive()),
  }).parse(JSON.parse(Buffer.concat(chunks).toString('utf8')));
  const stored = await readFile(keyFile!, 'utf8');
  // The production key is only ever kept encrypted; its passphrase is given for this run.
  if (input.environment === 'production' && !stored.includes('ENCRYPTED PRIVATE KEY')) {
    throw new Error('CONTINUITY_KEY_MUST_BE_ENCRYPTED');
  }
  const clear = createPrivateKey({ key: stored, format: 'pem', passphrase: process.env.NASSIJ_CONTINUITY_PASSPHRASE })
    .export({ type: 'pkcs8', format: 'pem' }).toString();
  const key = await importPKCS8(clear, 'EdDSA');
  process.stdout.write(await signContinuity({
    ...input, version: 3, jti: randomUUID(), iss: 'urn:nassij:licences:' + input.environment,
    aud: 'nassij-installation', iat: Math.floor(Date.now() / 1000),
  }, key, keyId!) + '\n');
} catch (error) {
  process.stderr.write((error instanceof Error ? error.message : 'CONTINUITY_REFUSED') + '\n');
  process.exitCode = 1;
}
