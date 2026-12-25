import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { generateKeyPair } from 'jose';
import { activationRequest, signLicence, verifyLicence } from '../packages/contracts/src/licence-v1.ts';

test('T18 — contrat v1, audience, instance, environnement, rotation et expiration', async () => {
  const { privateKey, publicKey } = await generateKeyPair('EdDSA');
  const next = await generateKeyPair('EdDSA');
  const id = randomUUID();
  const issuedAt = 1_800_000_000;
  const token = await signLicence({
    version: 1, installationId: id, capabilities: ['periods'], environment: 'recette',
    iss: 'urn:nassij:licences:recette', aud: 'nassij-installation', sub: id, jti: randomUUID(),
    iat: issuedAt, nbf: issuedAt, exp: issuedAt + 60,
  }, privateKey, 'recette-v1');
  const keys = new Map([['recette-v1', publicKey], ['recette-v2', next.publicKey]]);
  const at = new Date((issuedAt + 1) * 1000);
  assert.deepEqual((await verifyLicence(token, id, 'recette', keys, at)).capabilities, ['periods']);
  await assert.rejects(verifyLicence(token, id, 'production', keys, at));
  await assert.rejects(verifyLicence(token, randomUUID(), 'recette', keys, at));
  await assert.rejects(verifyLicence(token, id, 'recette', new Map([['recette-v2', next.publicKey]]), at));
  await assert.rejects(verifyLicence(token, id, 'recette', keys, new Date((issuedAt + 60) * 1000)));
  const [header, body, signature] = token.split('.');
  const altered = (signature?.[0] === 'A' ? 'B' : 'A') + signature?.slice(1);
  await assert.rejects(verifyLicence([header, body, altered].join('.'), id, 'recette', keys, at));
  assert.equal(activationRequest.safeParse({ version: 2, installationId: id, capabilities: [] }).success, false);
  assert.equal(activationRequest.safeParse({ version: 1, installationId: id, capabilities: [], member: 'private' }).success, false);
});
