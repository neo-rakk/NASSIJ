// Expiry, suspension, revocation and reissue of commercial titles (D-110 to D-114). Fictitious data only.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { createConnection } from 'mysql2/promise';
import type { RowDataPacket } from 'mysql2/promise';
import { continuityExport, revokeTitle } from '../../apps/licence-server/src/activation.ts';
import { confirmPayment, issueKey, orderOffer, registerCustomer, renewTitle } from '../../apps/licence-server/src/register.ts';
import { allowReissue, reinstateTitle, resumeTitle, suspendTitle } from '../../apps/licence-server/src/standing.ts';
import { migrate, openDatabase } from '../../packages/shared/src/database.ts';

const licenceMigrations = new URL('../../apps/licence-server/migrations/', import.meta.url);
const sale = { termsVersion: 'recette-1', offerUnqualified: true };
const operator = 'operateur fictif';
const reason = 'motif fictif de recette';

test('états commerciaux : montée 007 vers 008, révocation, suspension, renouvellement', { timeout: 180_000 }, async (t) => {
  const host = process.env.NASSIJ_TEST_DB_HOST ?? '127.0.0.1';
  const port = Number(process.env.NASSIJ_TEST_DB_PORT ?? 3306);
  const rootPassword = process.env.NASSIJ_TEST_DB_PASSWORD;
  assert.ok(rootPassword, 'NASSIJ_TEST_DB_PASSWORD is required for the dedicated test server');
  const admin = await createConnection({ host, port, user: process.env.NASSIJ_TEST_DB_USER ?? 'root', password: rootPassword });
  const cleanup: Array<() => Promise<unknown>> = [() => admin.end()];
  t.after(async () => {
    for (const step of cleanup.reverse()) await step();
  });
  const name = 'nassij_states_' + randomBytes(5).toString('hex');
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

  // A server already in service at 007, with a title, is brought to the current schema.
  const earlier = await mkdtemp(join(tmpdir(), 'nassij-licence-007-'));
  cleanup.push(() => rm(earlier, { recursive: true, force: true }));
  for (const file of await readdir(licenceMigrations)) {
    if (file < '008') await copyFile(new URL(file, licenceMigrations), join(earlier, file));
  }
  await migrate(pool, 'licence', pathToFileURL(earlier + '/'));
  const [oldCustomer, oldOrder, oldTitle] = ['1', '2', '3'].map((n) => n.repeat(8) + '-1111-4111-8111-111111111111');
  await pool.execute(`INSERT INTO customer (id,organisation_name,nature,email,password_hash)
    VALUES (?,'Association fictive Ancienne','association','ancienne@example.invalid','x')`, [oldCustomer!]);
  await pool.execute(`INSERT INTO purchase_order (id,customer_id,offer,catalogue_version,price_dzd,terms_version,state)
    VALUES (?,?,'essentiel',1,0,'recette-1','fulfilled')`, [oldOrder!, oldCustomer!]);
  await pool.execute(`INSERT INTO title (id,customer_id,order_id,edition,term,software_version,valid_until)
    VALUES (?,?,?,'essentiel','annual','0.1.0',UTC_TIMESTAMP(3)+INTERVAL 30 DAY)`, [oldTitle!, oldCustomer!, oldOrder!]);
  await migrate(pool, 'licence', licenceMigrations);

  const register = async (organisationName: string, registrationNumber: string | undefined, email: string,
    nature = 'association') => (await registerCustomer(pool, { organisationName, registrationNumber, nature, email,
    password: 'mot de passe fictif long' })).id;
  const order = (customer: string, offer: string) => orderOffer(pool, customer, { offer, acceptedTerms: sale.termsVersion }, sale);
  const free = async (customer: string) => ((await order(customer, 'essentiel')) as { titleId: string }).titleId;
  let paid = 0;
  const pay = (orderId: string) => confirmPayment(pool, { orderId, reference: 'REF-' + ++paid, operator });
  const ends = async (title: string) => {
    const [rows] = await pool.execute<(RowDataPacket & { valid_until: string })[]>('SELECT valid_until FROM title WHERE id=?', [title]);
    return Date.parse(String(rows[0]!.valid_until).replace(' ', 'T') + 'Z');
  };
  const set = (title: string, days: number) =>
    pool.execute('UPDATE title SET valid_until=UTC_TIMESTAMP(3)+INTERVAL ? DAY WHERE id=?', [days, title]);
  const events = async (subject: string) => (await pool.execute<(RowDataPacket & { action: string; actor: string })[]>(
    'SELECT action,actor FROM commerce_event WHERE subject_id=? ORDER BY id', [subject]))[0];
  const renew = (customer: string, title: string) =>
    renewTitle(pool, customer, title, { acceptedTerms: sale.termsVersion }, sale);

  await t.test('données antérieures conservées : la licence existante se renouvelle', async () => {
    await renew(oldCustomer!, oldTitle!);
    assert.ok(await ends(oldTitle!) > Date.now() + 360 * 86_400_000);
  });

  const amis = await register('Association fictive Les Amis de l’Étoile', 'W16-000 123', 'amis@example.invalid');
  const revoked = await free(amis);

  await t.test('révocation : la gratuité ne se recrée ni par un autre compte, ni par une autre écriture', async () => {
    await revokeTitle(pool, { titleId: revoked, operator, reason });
    await assert.rejects(free(amis), /REISSUE_BLOCKED/);
    const sameNumber = await register('Autre raison fictive', 'w16/000123', 'autre@example.invalid');
    await assert.rejects(free(sameNumber), /REISSUE_BLOCKED/);
    const sameName = await register('ASSOCIATION FICTIVE  les amis de l etoile', 'W31-999', 'nom@example.invalid');
    await assert.rejects(free(sameName), /REISSUE_BLOCKED/);
    const unrelated = await register('Association fictive Voisine', 'W16-777', 'voisine@example.invalid');
    assert.ok(await free(unrelated));
  });

  await t.test('la gratuité demande le numéro d’enregistrement de l’organisation', async () => {
    const unnamed = await register('Association fictive Sans Numéro', undefined, 'sans@example.invalid');
    await assert.rejects(free(unnamed), /REGISTRATION_NUMBER_REQUIRED/);
    const given = await orderOffer(pool, unnamed,
      { offer: 'essentiel', acceptedTerms: sale.termsVersion, registrationNumber: 'W16-555' }, sale);
    assert.ok('titleId' in given);
    // Once recorded, the number is not replaced by another at a later order.
    await revokeTitle(pool, { titleId: (given as { titleId: string }).titleId, operator, reason });
    await assert.rejects(orderOffer(pool, unnamed,
      { offer: 'essentiel', acceptedTerms: sale.termsVersion, registrationNumber: 'W16-556' }, sale), /REISSUE_BLOCKED/);
  });

  await t.test('nouvelle délivrance ou réactivation : décision de l’éditeur, journalisée', async () => {
    await assert.rejects(allowReissue(pool, { titleId: oldTitle!, operator, reason }), /REQUEST_STATE_CONFLICT/);
    await allowReissue(pool, { titleId: revoked, operator, reason });
    const next = await free(amis);
    assert.notEqual(next, revoked);
    assert.deepEqual((await events(revoked)).map((event) => event.action).slice(-2), ['title.revoked', 'title.reissue-allowed']);
    await revokeTitle(pool, { titleId: next, operator, reason });
    await assert.rejects(free(amis), /REISSUE_BLOCKED/);
    await reinstateTitle(pool, { titleId: next, operator, reason });
    assert.equal(await free(amis), next);
    assert.equal((await events(next)).at(-1)!.action, 'title.reinstated');
    assert.equal((await events(next)).at(-1)!.actor, operator);
  });

  await t.test('suspension : réversible, sans clé ni renouvellement ni nouvelle gratuité', async () => {
    const owner = await register('Association fictive Suspendue', 'W16-888', 'suspendue@example.invalid');
    const title = await free(owner);
    await set(title, 30);
    await suspendTitle(pool, { titleId: title, operator, reason });
    await assert.rejects(issueKey(pool, owner, title), /TITLE_SUSPENDED/);
    await assert.rejects(renew(owner, title), /TITLE_SUSPENDED/);
    await assert.rejects(free(owner), /REISSUE_BLOCKED/);
    await assert.rejects(suspendTitle(pool, { titleId: title, operator, reason }), /REQUEST_STATE_CONFLICT/);
    await resumeTitle(pool, { titleId: title, operator, reason });
    assert.ok((await issueKey(pool, owner, title)).licenceKey);
    assert.equal(await free(owner), title);
  });

  await t.test('Pro annuel : le renouvellement payé prolonge la même licence, même échue', async () => {
    const owner = await register('Association fictive Abonnée', undefined, 'abonnee@example.invalid');
    const first = await pay(((await order(owner, 'pro-annual')) as { orderId: string }).orderId);
    await assert.rejects(renew(owner, first.titleId), /RENEWAL_TOO_EARLY/);
    await set(first.titleId, -10);
    const asked = await renew(owner, first.titleId) as { orderId: string; state: string };
    assert.equal(asked.state, 'pending-payment');
    assert.equal((await renew(owner, first.titleId) as { orderId: string }).orderId, asked.orderId);
    // A new purchase is not confused with the renewal waiting for payment.
    assert.notEqual(((await order(owner, 'pro-annual')) as { orderId: string }).orderId, asked.orderId);
    assert.ok(await ends(first.titleId) < Date.now());
    assert.equal((await pay(asked.orderId)).titleId, first.titleId);
    assert.ok(await ends(first.titleId) > Date.now() + 360 * 86_400_000);
    await set(first.titleId, 5);
    const again = await renew(owner, first.titleId) as { orderId: string };
    await revokeTitle(pool, { titleId: first.titleId, operator, reason });
    await assert.rejects(pay(again.orderId), /TITLE_REVOKED/);
  });

  await t.test('passage de Pro à l’édition gratuite : possible pour une association, jamais pour un CSA', async () => {
    const owner = await register('Association fictive Qui Change', 'W16-999', 'change@example.invalid');
    await pay(((await order(owner, 'pro-annual')) as { orderId: string }).orderId);
    assert.ok(await free(owner));
    const club = await register('CSA fictif du Papier', 'W16-111', 'club@example.invalid', 'csa-unisport');
    await assert.rejects(free(club), /OFFER_NOT_ELIGIBLE/);
  });

  await t.test('continuité : une licence suspendue ou révoquée reste exclue', async () => {
    const owner = await register('Association fictive Permanente', undefined, 'permanente@example.invalid');
    const bought = await pay(((await order(owner, 'pro-perpetual')) as { orderId: string }).orderId);
    await suspendTitle(pool, { titleId: bought.titleId, operator, reason });
    assert.ok((await continuityExport(pool)).excludedTitles.includes(bought.titleId));
  });
});
