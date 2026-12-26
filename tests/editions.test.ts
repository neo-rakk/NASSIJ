// Editions, domains and leases: the rules that do not need a database.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { generateKeyPair } from 'jose';
import { publicAddress } from '../apps/licence-server/src/domain-proof.ts';
import { assessLicence, editionOf } from '../apps/nassij/src/licensing.ts';
import { canonicalDomain } from '../packages/contracts/src/domain.ts';
import { editionServes, featureAvailable } from '../packages/contracts/src/editions.ts';
import { signLease } from '../packages/contracts/src/licence-v3.ts';
import type { LeaseClaims } from '../packages/contracts/src/licence-v3.ts';

test('un domaine a une seule écriture, les adresses et les hôtes locaux sont refusés', () => {
  for (const spelling of ['https://Club.Example.DZ', 'club.example.dz.', 'https://www.club.example.dz:8443/']) {
    assert.equal(canonicalDomain(spelling), 'club.example.dz', spelling);
  }
  const arabic = canonicalDomain('https://نادي.example.dz')!;
  assert.match(arabic, /^xn--[a-z0-9]+\.example\.dz$/);
  assert.equal(canonicalDomain(arabic), arabic);
  assert.equal(canonicalDomain('portail.club.example.dz'), 'portail.club.example.dz');
  for (const refused of ['http://club.example.dz', 'https://192.0.2.1', 'https://3232235777', 'https://[::1]',
    'https://localhost', 'https://intranet', 'https://a@club.example.dz', 'https://club.example.dz/x', '']) {
    assert.equal(canonicalDomain(refused), undefined, refused);
  }
  assert.equal(canonicalDomain('http://127.0.0.1:3000', true), '127.0.0.1');
});

test('la preuve de domaine n’atteint aucune adresse privée', () => {
  for (const address of ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.1', '169.254.169.254', '0.0.0.0', '::1',
    '::ffff:127.0.0.1', '::ffff:10.0.0.1', 'fd00::1', 'fe80::1', '64:ff9b::a00:1', 'pas-une-adresse']) {
    assert.equal(publicAddress(address), false, address);
  }
  assert.equal(publicAddress('93.184.216.34'), true);
  assert.equal(publicAddress('2606:2800:220:1:248:1893:25c8:1946'), true);
});

test('matrice des éditions : le profil n’ouvre jamais Pro, Pro ne lève aucun profil', () => {
  assert.equal(featureAvailable('ED-020', 'essentiel', 'association'), true);
  assert.equal(featureAvailable('ED-039', 'essentiel', 'association'), false);
  assert.equal(featureAvailable('ED-039', 'pro', 'association'), true);
  assert.equal(featureAvailable('ED-028', 'pro', 'association'), false);
  assert.equal(featureAvailable('ED-028', 'pro', 'csa-unisport'), true);
  assert.equal(featureAvailable('ED-020', 'essentiel', 'csa-unisport'), false);
  assert.equal(featureAvailable('ED-052', 'pro', 'csa-omnisports'), false);
  assert.equal(featureAvailable('ED-099', 'pro', 'association'), false);
  assert.equal(editionServes('essentiel', 'csa-omnisports'), false);
});

test('bail v3 : borné, lié au domaine et à la clé de l’instance, jamais prolongé hors ligne', async () => {
  const { privateKey, publicKey } = await generateKeyPair('EdDSA', { extractable: true });
  const id = randomUUID();
  const now = Math.floor(Date.now() / 1000);
  const instanceKey = 'k'.repeat(43);
  const claims: LeaseClaims = { version: 3, environment: 'recette', iss: 'urn:nassij:licences:recette',
    aud: 'nassij-installation', sub: id, installationId: id, jti: randomUUID(), iat: now, nbf: now, exp: now + 86400,
    titleId: randomUUID(), holderId: randomUUID(), edition: 'pro', term: 'perpetual', softwareVersion: '0.1.0',
    domain: 'club.example.dz', instanceKey, generation: 1 };
  const sign = (extra: Partial<LeaseClaims>) => signLease({ ...claims, ...extra }, privateKey, 'recette-unit');
  // A perpetual title still receives only bounded leases.
  await assert.rejects(sign({ exp: now + 91 * 86400 }));
  await assert.rejects(sign({ titleUntil: now + 86400 }));
  await assert.rejects(sign({ term: 'annual' }));
  await assert.rejects(sign({ term: 'annual', titleUntil: now + 10 }));
  await assert.rejects(sign({ edition: 'essentiel' }));
  await assert.rejects(sign({ domain: 'www.club.example.dz' }));
  const token = await sign({});
  const config = { mode: 'recette' as const, installationId: id, keys: new Map([['recette-unit', publicKey]]),
    origin: 'https://www.club.example.dz', instanceKey };
  const valid = await assessLicence(token, config);
  assert.equal(valid.state, 'valid');
  assert.equal('claims' in valid && editionOf(valid.claims), 'pro');
  assert.equal((await assessLicence(token, config, new Date((now + 86400) * 1000))).state, 'expired');
  for (const other of [{ origin: 'https://autre.example.dz' }, { instanceKey: 'z'.repeat(43) }, { origin: undefined },
    { instanceKey: undefined }, { installationId: randomUUID() }]) {
    assert.equal((await assessLicence(token, { ...config, ...other })).state, 'invalid', JSON.stringify(other));
  }
});
