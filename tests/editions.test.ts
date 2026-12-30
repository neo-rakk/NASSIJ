// Editions, domains and leases: the rules that do not need a database.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createPrivateKey, randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { exportPKCS8, exportSPKI, generateKeyPair } from 'jose';
import { publicAddress } from '../apps/licence-server/src/domain-proof.ts';
import { assessLicence, editionOf, licenceServesNature, licenceTrust } from '../apps/nassij/src/licensing.ts';
import { canonicalDomain } from '../packages/contracts/src/domain.ts';
import { editionServes, featureAvailable } from '../packages/contracts/src/editions.ts';
import { readContinuity, signContinuity, signLease, signNotice, readNotice } from '../packages/contracts/src/licence-v3.ts';
import { licenceConfig } from '../apps/licence-server/src/config.ts';
import { associationConfig } from '../apps/nassij/src/config.ts';
import { requireFeature } from '../apps/nassij/src/identity/context.ts';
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
  for (const feature of ['ED-013', 'ED-017', 'ED-022', 'ED-023', 'ED-032', 'ED-036', 'ED-043'] as const) {
    assert.equal(featureAvailable(feature, 'essentiel', 'association'), true, feature);
  }
  for (const feature of ['ED-037', 'ED-038', 'ED-039', 'ED-053', 'ED-054'] as const) {
    assert.equal(featureAvailable(feature, 'essentiel', 'association'), false, feature);
    assert.equal(featureAvailable(feature, 'pro', 'association'), true, feature);
  }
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
  await assert.rejects(sign({ exp: now + 30 * 86400 + 1 }));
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
  assert.ok('claims' in valid && licenceServesNature(valid.claims, 'association'));
  const bound = await assessLicence(await sign({ holderNature: 'csa-unisport' }), config);
  assert.equal(bound.state, 'valid');
  assert.ok('claims' in bound && licenceServesNature(bound.claims, 'csa-unisport'));
  assert.ok('claims' in bound && !licenceServesNature(bound.claims, 'association'));
  assert.ok('claims' in bound && !licenceServesNature(bound.claims, 'csa-omnisports'));
  await assert.rejects(sign({ edition: 'essentiel', term: 'annual', titleUntil: now + 86400, holderNature: 'csa-unisport' }));
  assert.equal((await assessLicence(token, config, new Date((now + 86400) * 1000))).state, 'expired');
  for (const other of [{ origin: 'https://autre.example.dz' }, { instanceKey: 'z'.repeat(43) }, { origin: undefined },
    { instanceKey: undefined }, { installationId: randomUUID() }]) {
    assert.equal((await assessLicence(token, { ...config, ...other })).state, 'invalid', JSON.stringify(other));
  }
});

test('durée du bail : réglée sur le seul serveur éditeur, 7 jours par défaut, de 1 à 30', async () => {
  const { privateKey } = await generateKeyPair('EdDSA', { extractable: true });
  const env = { LICENCE_MODE: 'recette', LICENCE_RECETTE_KEY_ID: 'recette-unit',
    LICENCE_RECETTE_PRIVATE_KEY: await exportPKCS8(privateKey), LICENCE_RECETTE_ISSUE_SECRET: 's'.repeat(32) };
  const days = async (value?: string) => {
    const config = await licenceConfig({ ...env, LICENCE_LEASE_DAYS: value });
    return config.mode === 'recette' ? config.leaseSeconds / 86400 : undefined;
  };
  assert.equal(await days(), 7);
  assert.equal(await days('1'), 1);
  assert.equal(await days('30'), 30);
  for (const refused of ['0', '31', '1.5', 'x']) await assert.rejects(days(refused), refused);
});

test('avis de retrait et continuité : clé hors ligne distincte, effet limité, aucune règle de confiance levée', async () => {
  const { privateKey, publicKey } = await generateKeyPair('EdDSA', { extractable: true });
  const offline = await generateKeyPair('EdDSA', { extractable: true });
  const keys = new Map([['recette-unit', publicKey]]);
  const continuityKeys = new Map([['recette-continuity-unit', offline.publicKey]]);
  const id = randomUUID();
  const now = Math.floor(Date.now() / 1000);
  const common = { version: 3 as const, environment: 'recette' as const, iss: 'urn:nassij:licences:recette',
    aud: 'nassij-installation' as const, iat: now - 100, jti: randomUUID() };
  const notice = await signNotice({ ...common, sub: id, installationId: id, titleId: randomUUID(), kind: 'revoked' },
    privateKey, 'recette-unit');
  assert.equal((await readNotice(notice, id, 'recette', keys)).kind, 'revoked');
  await assert.rejects(readNotice(notice, randomUUID(), 'recette', keys));
  await assert.rejects(readNotice(notice, id, 'recette', new Map([['recette-unit', offline.publicKey]])));

  const instanceKey = 'k'.repeat(43);
  const titleId = randomUUID();
  const lease = (term: 'annual' | 'perpetual', nbf = now - 100) => signLease({ ...common, sub: id, installationId: id, nbf,
    exp: nbf + 50, titleId, holderId: randomUUID(), edition: 'pro', term,
    titleUntil: term === 'annual' ? nbf + 50 : undefined, softwareVersion: '0.1.0', domain: 'club.example.dz',
    instanceKey, generation: 2 }, privateKey, 'recette-unit');
  const declare = (extra: Partial<Parameters<typeof signContinuity>[0]> = {}) => signContinuity(
    { ...common, domainRelease: true, excludedTitles: [], minimumGenerations: {}, ...extra }, offline.privateKey,
    'recette-continuity-unit');
  const moved = { mode: 'recette' as const, installationId: id, keys, continuityKeys, instanceKey,
    origin: 'https://ailleurs.example.dz' };
  const home = { ...moved, origin: 'https://club.example.dz' };
  const perpetual = await lease('perpetual');
  const state = async (token: string, continuity?: string, config: Parameters<typeof assessLicence>[1] = moved) =>
    (await assessLicence(token, { ...config, continuity })).state;

  // An operating key, the one that stays on the licence server, can never declare continuity.
  await assert.rejects(signContinuity({ ...common, domainRelease: true, excludedTitles: [], minimumGenerations: {} },
    privateKey, 'recette-unit'));
  assert.equal(await state(perpetual), 'invalid');
  assert.equal(await state(perpetual, await declare()), 'valid');
  // The domain is released only when the signed declaration says so.
  assert.equal(await state(perpetual, await declare({ domainRelease: false })), 'invalid');
  assert.equal(await state(perpetual, await declare({ domainRelease: false }), home), 'valid');
  // Never an annual or free title, a revoked title, a transferred installation or another instance.
  assert.equal(await state(await lease('annual'), await declare(), home), 'expired');
  assert.equal(await state(perpetual, await declare({ excludedTitles: [titleId] }), home), 'expired');
  assert.equal(await state(perpetual, await declare({ minimumGenerations: { [titleId]: 3 } }), home), 'expired');
  assert.equal(await state(perpetual, await declare({ minimumGenerations: { [titleId]: 2 } }), home), 'valid');
  assert.notEqual(await state(perpetual, await declare(), { ...moved, instanceKey: 'z'.repeat(43) }), 'valid');
  assert.notEqual(await state(perpetual, await declare(), { ...moved, continuityKeys: new Map() }), 'valid');
  // A lease that is not yet valid stays so.
  assert.equal(await state(await lease('perpetual', now + 3600), await declare(), home), 'unactivated');

  // Production: trust list revocations, transfers and key windows keep applying under continuity.
  const spki = await exportSPKI(publicKey);
  const offlineSpki = await exportSPKI(offline.publicKey);
  const manifest = { version: 1, sequence: 1, iat: now - 1000, iss: 'urn:nassij:editeur', aud: 'nassij-licence-trust-v1',
    keys: [{ id: 'production-a', spki, firstIssue: 0 }],
    continuityKeys: [{ id: 'production-continuity-a', spki: offlineSpki }],
    revokedKeys: [], revokedLicences: [], transferredLicences: [] };
  const trust = await licenceTrust(manifest);
  assert.deepEqual([...trust.continuityKeys.keys()], ['production-continuity-a']);
  // The same key may not serve both purposes, nor under an operating name.
  await assert.rejects(licenceTrust({ ...manifest, continuityKeys: [{ id: 'production-continuity-a', spki }] }));
  await assert.rejects(licenceTrust({ ...manifest, continuityKeys: [{ id: 'production-b', spki: offlineSpki }] }));
  await assert.rejects(licenceTrust({ ...manifest, keys: [{ id: 'production-continuity-b', spki, firstIssue: 0 }] }));
  const production = { mode: 'production' as const, installationId: id, keys: new Map(), instanceKey,
    origin: 'https://club.example.dz' };
  const productionLease = await signLease({ ...common, environment: 'production', iss: 'urn:nassij:licences:production',
    sub: id, installationId: id, nbf: now - 100, exp: now - 50, titleId, holderId: randomUUID(), edition: 'pro',
    term: 'perpetual', softwareVersion: '0.1.0', domain: 'club.example.dz', instanceKey, generation: 2 },
  privateKey, 'production-a');
  const declared = await signContinuity({ ...common, environment: 'production', iss: 'urn:nassij:licences:production',
    domainRelease: false, excludedTitles: [], minimumGenerations: {} }, offline.privateKey, 'production-continuity-a');
  const under = async (change: object) => (await assessLicence(productionLease,
    { ...production, continuity: declared, trust: await licenceTrust({ ...manifest, ...change }) })).state;
  assert.equal(await under({}), 'valid');
  assert.equal(await under({ revokedLicences: [common.jti] }), 'revoked');
  assert.equal(await under({ revokedKeys: ['production-a'] }), 'revoked');
  assert.equal(await under({ transferredLicences: [common.jti] }), 'transferred');
  assert.equal(await under({ revokedKeys: ['production-continuity-a'] }), 'expired');
  assert.equal(await under({ keys: [{ id: 'production-a', spki, firstIssue: now }] }), 'invalid');
});

test('déclaration de continuité : signée hors ligne par sa commande, sans serveur ni base', async (t) => {
  const offline = await generateKeyPair('EdDSA', { extractable: true });
  const directory = await mkdtemp(join(tmpdir(), 'nassij-continuity-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const key = join(directory, 'continuity.pem');
  await writeFile(key, await exportPKCS8(offline.privateKey), { mode: 0o600 });
  const title = randomUUID();
  const sign = (input: object, id = 'recette-continuity-unit', passphrase?: string) => spawnSync(process.execPath,
    ['--experimental-strip-types', 'apps/licence-server/src/continuity.ts', key, id],
    { input: JSON.stringify(input), encoding: 'utf8',
      env: { PATH: process.env.PATH, NASSIJ_CONTINUITY_PASSPHRASE: passphrase } });
  const input = { environment: 'recette', domainRelease: true, excludedTitles: [title], minimumGenerations: {} };
  const signed = sign(input);
  assert.equal(signed.status, 0, signed.stderr);
  const declared = await readContinuity(signed.stdout.trim(), 'recette',
    new Map([['recette-continuity-unit', offline.publicKey]]));
  assert.deepEqual(declared.excludedTitles, [title]);
  assert.equal(declared.domainRelease, true);
  // Nothing is assumed: an operating key name, or a choice left out, produces no declaration.
  assert.notEqual(sign(input, 'recette-unit').status, 0);
  assert.notEqual(sign({ environment: 'recette', excludedTitles: [], minimumGenerations: {} }).status, 0);
  // A production key in clear is refused; kept encrypted, it signs only with its passphrase.
  const production = { ...input, environment: 'production' };
  assert.match(sign(production, 'production-continuity-unit').stderr, /CONTINUITY_KEY_MUST_BE_ENCRYPTED/);
  await writeFile(key, createPrivateKey(await exportPKCS8(offline.privateKey))
    .export({ type: 'pkcs8', format: 'pem', cipher: 'aes-256-cbc', passphrase: 'phrase fictive de recette' }));
  assert.notEqual(sign(production, 'production-continuity-unit').status, 0);
  const sealed = sign(production, 'production-continuity-unit', 'phrase fictive de recette');
  assert.equal(sealed.status, 0, sealed.stderr);
});

test('configuration : la clé de continuité est distincte des clés d’exploitation', async () => {
  const spki = async () => exportSPKI((await generateKeyPair('EdDSA', { extractable: true })).publicKey);
  const operating = await spki();
  const env = (continuity: string) => ({ NASSIJ_MODE: 'recette', NASSIJ_INSTALLATION_ID: randomUUID(),
    NASSIJ_SETUP_SECRET: 's'.repeat(32), NASSIJ_IDENTITY_KEY: Buffer.alloc(32, 7).toString('base64url'),
    NASSIJ_PUBLIC_ORIGIN: 'http://127.0.0.1:3000', NASSIJ_PRIVATE_STORAGE: tmpdir(),
    NASSIJ_LICENCE_PUBLIC_KEYS: JSON.stringify({ 'recette-unit': operating }),
    NASSIJ_CONTINUITY_PUBLIC_KEYS: JSON.stringify({ 'recette-continuity-unit': continuity }) });
  await assert.rejects(associationConfig(env(operating)), /CONTINUITY_KEY_NOT_SEPARATE/);
  const config = await associationConfig(env(await spki()));
  assert.deepEqual([...config.continuityKeys!.keys()], ['recette-continuity-unit']);
});

test('matrice appliquée aux opérations : grades réservés à l’option sportive d’un Pro', () => {
  const refused = (edition: 'essentiel' | 'pro', nature: 'association' | 'csa-unisport') =>
    () => requireFeature({ edition, nature }, 'ED-030');
  assert.doesNotThrow(refused('pro', 'csa-unisport'));
  for (const attempt of [refused('essentiel', 'association'), refused('pro', 'association'),
    refused('essentiel', 'csa-unisport')]) assert.throws(attempt, /PROFILE_ACTIVITY_FORBIDDEN/);
});
