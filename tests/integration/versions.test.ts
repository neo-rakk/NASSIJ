// The register of acquired versions and of the distributions due to each title (D-OFFRE-005, NL-03).
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { generateKeyPair } from 'jose';
import { createConnection } from 'mysql2/promise';
import type { RowDataPacket } from 'mysql2/promise';
import { archiveDistribution, availableDistributions, customerDistribution, obtainDistribution, publishDistribution,
  withdrawDistribution }
  from '../../apps/licence-server/src/distribution.ts';
import { confirmPayment, orderOffer, registerCustomer, renewTitle } from '../../apps/licence-server/src/register.ts';
import { migrate, openDatabase } from '../../packages/shared/src/database.ts';

const licenceMigrations = new URL('../../apps/licence-server/migrations/', import.meta.url);

test('versions : acquises, offertes, retirées, archivées, sans limite aux dernières', { timeout: 120_000 }, async (t) => {
  const host = process.env.NASSIJ_TEST_DB_HOST ?? '127.0.0.1';
  const port = Number(process.env.NASSIJ_TEST_DB_PORT ?? 3306);
  const rootPassword = process.env.NASSIJ_TEST_DB_PASSWORD;
  assert.ok(rootPassword, 'NASSIJ_TEST_DB_PASSWORD is required for the dedicated test server');
  const admin = await createConnection({ host, port, user: process.env.NASSIJ_TEST_DB_USER ?? 'root', password: rootPassword });
  const cleanup: Array<() => Promise<unknown>> = [() => admin.end()];
  t.after(async () => {
    for (const step of cleanup.reverse()) await step();
  });
  const name = 'nassij_versions_' + randomBytes(5).toString('hex');
  const user = name.slice(7);
  const accountPassword = randomBytes(24).toString('hex');
  await admin.query('CREATE DATABASE `' + name + '` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
  await admin.query(`CREATE USER '${user}'@'%' IDENTIFIED BY ?`, [accountPassword]);
  await admin.query('GRANT ALL ON `' + name + "`.* TO '" + user + "'@'%'");
  const pool = openDatabase({ host, port, database: name, user, password: accountPassword });
  cleanup.push(async () => {
    await pool.end();
    await admin.query('DROP DATABASE IF EXISTS `' + name + '`');
    await admin.query(`DROP USER IF EXISTS '${user}'@'%'`);
  });
  await migrate(pool, 'licence', licenceMigrations);
  const files = await mkdtemp(join(tmpdir(), 'nassij-versions-test-'));
  cleanup.push(() => rm(files, { recursive: true, force: true }));
  const directory = join(files, 'distributions');
  await mkdir(directory, { mode: 0o700 });
  const source = join(files, 'package');
  await writeFile(source, randomBytes(64));
  const { privateKey } = await generateKeyPair('EdDSA', { extractable: true });
  const operator = 'operateur fictif';
  const ids = new Map<string, string>();
  const publish = async (version: string, offered: boolean) => {
    const published = await publishDistribution(pool, { privateKey, keyId: 'recette-versions' }, directory,
      { file: source, version, offered, operator });
    ids.set(version, published.id);
  };
  const sale = { termsVersion: 'recette-1', offerUnqualified: true };
  let paid = 0;
  const holder = async (label: string, offer: 'essentiel' | 'pro-annual' | 'pro-perpetual') => {
    const { id } = await registerCustomer(pool, { organisationName: 'Association ' + label,
      officialNameFr: 'Association ' + label, officialNameAr: 'جمعية تجريبية ' + label,
      registrationNumber: 'FICTIF-' + label, registrationAuthority: 'Autorité fictive', registrationScope: 'commune', registrationWilaya: 16, nature: 'association',
      email: label + '@example.invalid', password: 'mot de passe fictif long' });
    const order = await orderOffer(pool, id, { offer, acceptedTerms: sale.termsVersion }, sale);
    const titleId = 'titleId' in order ? order.titleId!
      : (await confirmPayment(pool, { orderId: order.orderId, reference: 'REF-' + ++paid, operator })).titleId;
    return { id, titleId };
  };
  const due = async (customer: string) => Object.fromEntries((await availableDistributions(pool, customer))
    .map((item) => [item.version, item.withdrawal ?? (item.maintained ? item.basis : 'archived')]));

  await t.test('une seconde archive absente ou identique ne laisse aucune version publiée', async () => {
    const cpanelFile = join(files, 'cpanel');
    const signer = { privateKey, keyId: 'recette-versions' };
    const publication = { file: source, version: '1.0.0', offered: true, operator,
      update: { cpanelFile, sourceMinimum: '0.1.0', mariaDbMinimum: '10.11.0',
        notes: { fr: 'Publication de recette', ar: 'إصدار تجريبي' } } };
    await assert.rejects(publishDistribution(pool, signer, directory, publication), { code: 'ENOENT' });
    assert.deepEqual(await readdir(directory), []);
    await copyFile(source, cpanelFile);
    await assert.rejects(publishDistribution(pool, signer, directory, publication), /INVALID_PACKAGE/);
    assert.deepEqual(await readdir(directory), []);
    const [rows] = await pool.query<RowDataPacket[]>('SELECT id FROM distribution');
    assert.deepEqual(rows, []);
  });

  await publish('1.0.0', false);
  const perpetual = await holder('permanent', 'pro-perpetual');
  const free = await holder('gratuite', 'essentiel');
  for (const minor of [1, 2, 3, 4, 5, 6]) await publish('1.' + minor + '.0', true);
  await publish('2.0.0', false);

  await t.test('la version acquise et toutes les versions offertes restent dues ; une version non offerte ne l’est pas', async () => {
    const expected = { '1.0.0': 'acquired', '1.1.0': 'offered', '1.2.0': 'offered', '1.3.0': 'offered',
      '1.4.0': 'offered', '1.5.0': 'offered', '1.6.0': 'offered' };
    assert.deepEqual(await due(perpetual.id), expected);
    assert.deepEqual(await due(free.id), expected);
    await assert.rejects(customerDistribution(pool, perpetual.id, ids.get('2.0.0')!), /NOT_FOUND/);
    const later = await holder('nouvelle', 'pro-perpetual');
    assert.deepEqual(await due(later.id), { '2.0.0': 'acquired' });
  });

  await t.test('abonnement échu : rien n’est attribué ni servi ; le renouvellement rend les versions offertes', async () => {
    await pool.execute('UPDATE title SET valid_until=UTC_TIMESTAMP(3)-INTERVAL 1 DAY WHERE id=?', [free.titleId]);
    await publish('1.7.0', true);
    assert.deepEqual(await due(free.id), {});
    await assert.rejects(customerDistribution(pool, free.id, ids.get('1.0.0')!), /TITLE_REQUIRED/);
    assert.equal((await due(perpetual.id))['1.7.0'], 'offered');
    await renewTitle(pool, free.id, free.titleId, { acceptedTerms: sale.termsVersion }, sale);
    assert.equal((await due(free.id))['1.7.0'], 'offered');
  });

  await t.test('abonnement Pro échu : seules les versions déjà téléchargées restent disponibles', async () => {
    const annual = await holder('annuel', 'pro-annual');
    await publish('1.8.0', true);
    await obtainDistribution(pool, annual.id, ids.get('1.8.0')!);
    await pool.execute('UPDATE title SET valid_until=UTC_TIMESTAMP(3)-INTERVAL 1 DAY WHERE id=?', [annual.titleId]);
    await publish('1.9.0', true);
    assert.deepEqual(await due(annual.id), { '1.8.0': 'offered' });
    assert.ok(await customerDistribution(pool, annual.id, ids.get('1.8.0')!));
    await assert.rejects(customerDistribution(pool, annual.id, ids.get('1.9.0')!), /NOT_FOUND/);
    // A free title past its end must be renewed first, whatever was downloaded before.
    await obtainDistribution(pool, free.id, ids.get('1.7.0')!);
    await pool.execute('UPDATE title SET valid_until=UTC_TIMESTAMP(3)-INTERVAL 1 DAY WHERE id=?', [free.titleId]);
    assert.deepEqual(await due(free.id), {});
    await pool.execute('UPDATE title SET revoked_at=UTC_TIMESTAMP(3) WHERE id=?', [annual.titleId]);
    assert.deepEqual(await due(annual.id), {});
  });

  await t.test('archivage : la version reste due et signalée non maintenue', async () => {
    await archiveDistribution(pool, { id: ids.get('1.1.0')!, operator });
    assert.equal((await due(perpetual.id))['1.1.0'], 'archived');
    assert.ok(await customerDistribution(pool, perpetual.id, ids.get('1.1.0')!));
  });

  await t.test('retrait de sécurité : plus servie, inscrite au registre, remplacée pour ses détenteurs', async () => {
    await publish('1.0.1', false);
    await assert.rejects(withdrawDistribution(pool, { id: ids.get('1.0.0')!, reason: 'faille fictive', operator,
      security: true, replacedBy: '9.9.9' }), /INVALID_REQUEST/);
    await withdrawDistribution(pool, { id: ids.get('1.0.0')!, reason: 'faille fictive', operator,
      security: true, replacedBy: '1.0.1' });
    const list = await due(perpetual.id);
    assert.equal(list['1.0.0'], 'security');
    assert.equal(list['1.0.1'], 'replacement');
    await assert.rejects(customerDistribution(pool, perpetual.id, ids.get('1.0.0')!), /NOT_FOUND/);
    assert.ok(await customerDistribution(pool, perpetual.id, ids.get('1.0.1')!));
    const [rows] = await pool.execute<(RowDataPacket & { version: string; basis: string; edition: string })[]>(
      "SELECT version,basis,edition FROM title_version WHERE title_id=? AND version IN ('1.0.0','1.0.1') ORDER BY version",
      [perpetual.titleId]);
    assert.deepEqual(rows.map((row) => [row.version, row.basis, row.edition]),
      [['1.0.0', 'acquired', 'pro'], ['1.0.1', 'replacement', 'pro']]);
  });

  await t.test('titre révoqué : aucune distribution', async () => {
    await pool.execute('UPDATE title SET revoked_at=UTC_TIMESTAMP(3) WHERE id=?', [perpetual.titleId]);
    assert.deepEqual(await due(perpetual.id), {});
  });
});
