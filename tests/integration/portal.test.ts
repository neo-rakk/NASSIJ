// Customer pages of the licence portal, in a real browser on real MariaDB. Every account and domain is fictive.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import AxeBuilder from '@axe-core/playwright';
import { generateKeyPair } from 'jose';
import { createConnection } from 'mysql2/promise';
import type { RowDataPacket } from 'mysql2/promise';
import { chromium } from 'playwright-core';
import { createLicenceApp } from '../../apps/licence-server/src/app.ts';
import { confirmPayment } from '../../apps/licence-server/src/register.ts';
import { migrate, openDatabase } from '../../packages/shared/src/database.ts';

const licenceMigrations = new URL('../../apps/licence-server/migrations/', import.meta.url);
const password = 'mot de passe fictif de recette';

test('portail client FR/AR : inscription, commandes, clé, libération', { timeout: 180_000 }, async (t) => {
  const host = process.env.NASSIJ_TEST_DB_HOST ?? '127.0.0.1';
  const port = Number(process.env.NASSIJ_TEST_DB_PORT ?? 3306);
  const rootPassword = process.env.NASSIJ_TEST_DB_PASSWORD;
  assert.ok(rootPassword, 'NASSIJ_TEST_DB_PASSWORD is required for the dedicated test server');
  const admin = await createConnection({ host, port, user: process.env.NASSIJ_TEST_DB_USER ?? 'root', password: rootPassword });
  const cleanup: Array<() => Promise<unknown>> = [() => admin.end()];
  t.after(async () => {
    for (const step of cleanup.reverse()) await step();
  });
  const name = 'nassij_portal_' + randomBytes(5).toString('hex');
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

  const { privateKey } = await generateKeyPair('EdDSA', { extractable: true });
  const config = { mode: 'recette' as const, keyId: 'recette-portail', privateKey, issueSecret: randomBytes(24).toString('hex'),
    origin: '' };
  // The origin is known only once the port is: it is read at each request.
  const app = await createLicenceApp(pool, config, licenceMigrations);
  cleanup.push(() => app.close());
  const origin = config.origin = await app.listen({ host: '127.0.0.1', port: 0 });

  const browser = await chromium.launch({ executablePath: process.env.NASSIJ_TEST_CHROME });
  cleanup.push(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 375, height: 800 } });
  const page = await context.newPage();
  const text = () => page.locator('main').innerText();
  async function accessible() {
    const result = await new AxeBuilder({ page }).analyze();
    assert.deepEqual(result.violations.map((violation) => violation.id + ' ' + violation.nodes[0]?.target), []);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'débordement horizontal');
  }
  async function register(organisation: string, nature: string, email: string) {
    await page.goto(origin + '/inscription');
    await page.getByLabel('Nom de l’organisation').fill(organisation);
    await page.getByLabel('Statut').selectOption(nature);
    await page.getByLabel('Courriel').fill(email);
    await page.getByLabel('Mot de passe').fill(password);
    await page.getByRole('button', { name: 'Créer le compte' }).click();
  }
  async function login(email: string) {
    await page.goto(origin + '/connexion');
    await page.getByLabel('Courriel').fill(email);
    await page.getByLabel('Mot de passe').fill(password);
    await page.getByRole('button', { name: 'Se connecter' }).click();
  }
  const card = (heading: string) => page.locator('section', { has: page.getByRole('heading', { name: heading, exact: true }) });

  await t.test('les offres et les formulaires sont lisibles en français et en arabe', async () => {
    await page.goto(origin + '/');
    assert.match(await text(), /35\s000\sDZD/);
    assert.match(await text(), /hébergées en Algérie/);
    await accessible();
    await page.goto(origin + '/?lang=ar');
    assert.equal(await page.locator('html').getAttribute('dir'), 'rtl');
    await accessible();
    for (const path of ['/inscription', '/connexion', '/inscription?lang=ar', '/connexion?lang=ar']) {
      await page.goto(origin + path);
      await accessible();
    }
    await page.goto(origin + '/compte');
    assert.match(page.url(), /\/connexion/);
  });

  await t.test('inscription, offre gratuite, commande Pro en attente puis délivrée', async () => {
    await register('Association fictive du portail', 'association', 'portail@example.invalid');
    assert.match(await text(), /Compte créé/);
    await login('portail@example.invalid');
    await card('Nouvelle commande').getByLabel(/Gratuit/).check();
    await page.getByLabel(/J’accepte les conditions/).check();
    await page.getByRole('button', { name: 'Commander' }).click();
    assert.match(await text(), /Gratuit/);
    await card('Nouvelle commande').getByLabel(/Pro annuel/).check();
    await page.getByLabel(/J’accepte les conditions/).check();
    await page.getByRole('button', { name: 'Commander' }).click();
    assert.match(await text(), /En attente de paiement/);
    const [orders] = await pool.query<(RowDataPacket & { id: string })[]>(
      "SELECT id FROM purchase_order WHERE state='pending-payment'");
    await confirmPayment(pool, { orderId: orders[0]!.id, reference: 'RECU-FICTIF-PORTAIL', operator: 'operateur fictif' });
    await page.reload();
    assert.doesNotMatch(await text(), /En attente de paiement/);
    await accessible();
  });

  await t.test('clé affichée une fois, après confirmation du mot de passe', async () => {
    const title = page.locator('article').first();
    await title.getByLabel('Mot de passe du compte').fill('mauvais mot de passe fictif');
    await title.getByRole('button', { name: 'Générer une clé' }).click();
    assert.match(await text(), /Mot de passe incorrect/);
    await page.locator('article').first().getByLabel('Mot de passe du compte').fill(password);
    await page.locator('article').first().getByRole('button', { name: 'Générer une clé' }).click();
    const shown = await page.locator('output').innerText();
    assert.match(shown, /^[A-Za-z0-9_-]{43}$/);
    await page.goto(origin + '/compte');
    assert.ok(!(await page.content()).includes(shown), 'la clé ne doit pas être réaffichée');
  });

  await t.test('libération : motif, confirmation, attente de la désactivation vérifiée', async () => {
    const [titles] = await pool.query<(RowDataPacket & { id: string })[]>("SELECT id FROM title WHERE edition='pro'");
    await pool.execute(
      `INSERT INTO activation (id,title_id,installation_id,domain,instance_jwk,thumbprint,challenge,challenge_expires_at,
         state,generation,lease_until,activated_at)
       VALUES (?,?,?,'club.example.dz','{}',?,?,UTC_TIMESTAMP(3),'active',1,UTC_TIMESTAMP(3)+INTERVAL 7 DAY,UTC_TIMESTAMP(3))`,
      [randomUUID(), titles[0]!.id, randomUUID(), 'a'.repeat(43), 'b'.repeat(43)]);
    await page.reload();
    const title = page.locator('article', { hasText: 'club.example.dz' });
    assert.match(await title.innerText(), /Bail technique/);
    assert.match(await title.innerText(), /Licence jusqu’au/);
    await title.getByText('Libérer ce domaine').click();
    await title.getByLabel('Motif').fill('Changement d’hébergeur');
    await title.getByLabel(/Je comprends/).check();
    await title.getByLabel('Mot de passe pour libérer').fill(password);
    await title.getByRole('button', { name: 'Libérer', exact: true }).click();
    assert.match(await text(), /En attente de la désactivation/);
    await accessible();
    await page.goto(origin + '/compte?lang=ar');
    assert.equal(await page.locator('html').getAttribute('dir'), 'rtl');
    await accessible();
  });

  await t.test('refus : autre origine, titre d’autrui, offre inéligible, session fermée', async () => {
    const [titles] = await pool.query<(RowDataPacket & { id: string })[]>("SELECT id FROM title WHERE edition='pro'");
    const cookie = (await context.cookies()).map((value) => value.name + '=' + value.value).join('; ');
    const attributes = (await context.cookies())[0]!;
    assert.equal(attributes.httpOnly, true);
    assert.equal(attributes.sameSite, 'Strict');
    const post = (from: string, url: string, payload: string, session = cookie) => app.inject({ method: 'POST', url, payload,
      headers: { origin: from, cookie: session, 'content-type': 'application/x-www-form-urlencoded' } });
    const release = '/compte/titres/' + titles[0]!.id + '/liberation';
    const body = new URLSearchParams({ password, reason: 'essai fictif', confirm: 'yes' }).toString();
    assert.equal((await post('https://ailleurs.example', release, body)).statusCode, 403);

    await page.goto(origin + '/compte');
    await page.getByRole('button', { name: 'Se déconnecter' }).click();
    const gone = await post(origin, release, body);
    assert.equal(gone.statusCode, 303);
    assert.match(String(gone.headers.location), /^\/connexion/);

    await register('Club fictif du portail', 'csa-unisport', 'club@example.invalid');
    await login('club@example.invalid');
    assert.equal(await card('Nouvelle commande').getByLabel(/Gratuit/).count(), 0, 'un CSA ne se voit pas proposer le gratuit');
    const intruder = (await context.cookies()).map((value) => value.name + '=' + value.value).join('; ');
    const stolen = await post(origin, '/compte/titres/' + titles[0]!.id + '/cle',
      new URLSearchParams({ password }).toString(), intruder);
    assert.match(String(stolen.headers.location), /erreur=NOT_FOUND/);
  });
});
