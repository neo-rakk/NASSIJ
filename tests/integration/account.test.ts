// Customer accounts: verified address, second factor, recovery, sessions and notifications (NL-06).
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import AxeBuilder from '@axe-core/playwright';
import { generateKeyPair } from 'jose';
import { createConnection } from 'mysql2/promise';
import type { RowDataPacket } from 'mysql2/promise';
import { Secret } from 'otpauth';
import { chromium } from 'playwright-core';
import type { Page } from 'playwright-core';
import { createLicenceApp } from '../../apps/licence-server/src/app.ts';
import { resetFactorByOperator } from '../../apps/licence-server/src/account.ts';
import { dispatchMail, queueReminders } from '../../apps/licence-server/src/mail.ts';
import { revokeTitle } from '../../apps/licence-server/src/activation.ts';
import { migrate, openDatabase } from '../../packages/shared/src/database.ts';
import { authenticator } from '../../packages/shared/src/totp.ts';

const licenceMigrations = new URL('../../apps/licence-server/migrations/', import.meta.url);
const password = 'mot de passe fictif long';
const changed = 'nouveau mot de passe fictif';

test('comptes clients : adresse vérifiée, double authentification, récupération, sessions, avis', { timeout: 180_000 }, async (t) => {
  const host = process.env.NASSIJ_TEST_DB_HOST ?? '127.0.0.1';
  const port = Number(process.env.NASSIJ_TEST_DB_PORT ?? 3306);
  const rootPassword = process.env.NASSIJ_TEST_DB_PASSWORD;
  assert.ok(rootPassword, 'NASSIJ_TEST_DB_PASSWORD is required for the dedicated test server');
  const admin = await createConnection({ host, port, user: process.env.NASSIJ_TEST_DB_USER ?? 'root', password: rootPassword });
  const cleanup: Array<() => Promise<unknown>> = [() => admin.end()];
  t.after(async () => {
    for (const step of cleanup.reverse()) await step();
  });
  const name = 'nassij_account_' + randomBytes(5).toString('hex');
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

  // A stand-in for sendmail: each message handed over becomes a file.
  const files = await mkdtemp(join(tmpdir(), 'nassij-account-test-'));
  cleanup.push(() => rm(files, { recursive: true, force: true }));
  const outbox = join(files, 'outbox');
  await mkdir(outbox);
  const command = join(files, 'sendmail');
  await writeFile(command, `#!/bin/sh\ncat > "$(mktemp "${outbox}/XXXXXX")"\n`);
  await chmod(command, 0o700);
  const mail = { command, from: 'ne-pas-repondre@example.invalid' };
  const { privateKey } = await generateKeyPair('EdDSA', { extractable: true });
  const config = { mode: 'recette' as const, keyId: 'recette-comptes', privateKey, issueSecret: randomBytes(24).toString('hex'),
    origin: '', operatorKey: randomBytes(32), mail };
  const app = await createLicenceApp(pool, config, licenceMigrations);
  cleanup.push(() => app.close());
  const origin = config.origin = await app.listen({ host: '127.0.0.1', port: 0 });

  const seen = new Set<string>();
  // The server also sends in the background after each form: an expected message is waited for.
  async function received(to: string, expected?: RegExp) {
    let all = '';
    for (const limit = Date.now() + 10_000; ;) {
      await dispatchMail(pool, mail);
      all += await unread(to);
      if (!expected || expected.test(all) || Date.now() > limit) return all;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  async function unread(to: string) {
    const messages = [];
    for (const file of await readdir(outbox)) {
      const raw = await readFile(join(outbox, file), 'utf8');
      // A file still being written has no body yet: it is read at the next pass.
      if (seen.has(file) || !raw.includes('To: ' + to) || !raw.includes('\n\n')) continue;
      seen.add(file);
      const [head, ...body] = raw.split('\n\n');
      assert.match(head!, /From: ne-pas-repondre@example\.invalid/);
      const subject = /Subject: =\?UTF-8\?B\?([A-Za-z0-9+/=]+)\?=/.exec(head!)?.[1] ?? '';
      messages.push(Buffer.from(subject, 'base64').toString('utf8') + '\n' +
        Buffer.from(body.join(''), 'base64').toString('utf8'));
    }
    return messages.join('\n');
  }
  const linkIn = (message: string, path: string) => {
    const found = new RegExp(origin + path + '\\?jeton=[A-Za-z0-9_-]{43}').exec(message)?.[0];
    assert.ok(found, 'lien absent de : ' + message);
    return found;
  };

  const browser = await chromium.launch({ executablePath: process.env.NASSIJ_TEST_CHROME });
  cleanup.push(() => browser.close());
  const open = async () => (await browser.newContext({ viewport: { width: 375, height: 800 } })).newPage();
  const page = await open();
  const text = (on: Page = page) => on.locator('main').innerText();
  async function accessible(on: Page = page) {
    const result = await new AxeBuilder({ page: on }).analyze();
    assert.deepEqual(result.violations.map((violation) => violation.id + ' ' + violation.nodes[0]?.target), []);
    assert.ok(await on.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'débordement horizontal');
  }
  const email = 'compte@example.invalid';
  async function login(on: Page, secret: string, code?: string) {
    await on.goto(origin + '/connexion');
    await on.getByLabel('Courriel').fill(email);
    await on.getByLabel('Mot de passe').fill(secret);
    if (code) await on.getByLabel(/Code à usage unique/).fill(code);
    await on.getByRole('button', { name: 'Se connecter' }).click();
  }
  const section = (heading: string) => page.locator('section', { has: page.getByRole('heading', { name: heading, exact: true }) });
  const order = async () => {
    await page.goto(origin + '/compte/commandes');
    await section('Nouvelle commande').getByLabel(/Gratuit/).check();
    await page.getByLabel(/J’accepte les conditions/).check();
    await page.getByRole('button', { name: 'Commander' }).click();
  };

  let secretText = '';
  let recovery: string[] = [];
  const code = () => authenticator(Secret.fromBase32(secretText), email).generate();

  await t.test('double authentification obligatoire, puis adresse vérifiée, avant toute commande', async () => {
    await page.goto(origin + '/inscription');
    await page.getByLabel('Nom de l’organisation').fill('Association fictive des comptes');
    await page.getByLabel(/Dénomination officielle en français/).fill('Association fictive des comptes');
    await page.getByLabel(/Dénomination officielle en arabe/).fill('جمعية الحسابات التجريبية');
    await page.getByLabel(/Numéro d’enregistrement/).fill('FICTIF-RECEPISSE-1');
    await page.getByLabel(/Autorité qui l’a délivré/).fill('Autorité fictive');
    await page.getByLabel('Portée de l’organisation').selectOption('commune');
    await page.getByLabel(/Code de la wilaya/).fill('16');
    await page.getByLabel('Courriel').fill(email);
    await page.getByLabel('Mot de passe').fill(password);
    await page.getByRole('button', { name: 'Créer le compte' }).click();
    const link = linkIn(await received(email, /\/verification\?jeton=/), '/verification');
    const other = await open();
    await login(other, password);
    await login(page, password);
    assert.match(await text(), /double authentification est obligatoire/);
    assert.equal(await page.getByRole('heading', { name: 'Nouvelle commande' }).count(), 0);
    await accessible();
    const security = section('Protection du compte');
    await security.getByText('Activer la double authentification').click();
    await security.getByLabel('Mot de passe pour activer').fill(password);
    await security.getByRole('button', { name: 'Préparer' }).click();
    secretText = await page.locator('output').first().innerText();
    await accessible();
    const enrolment = code();
    await page.getByLabel(/Code affiché par/).fill(enrolment);
    await page.getByRole('button', { name: 'Activer' }).click();
    recovery = (await page.locator('output').innerText()).trim().split(/\s+/);
    assert.equal(recovery.length, 8);
    await accessible();
    // Enabling it closes the sessions opened elsewhere, and the code just used does not sign in again.
    await other.goto(origin + '/compte');
    assert.match(other.url(), /\/connexion/);
    await login(other, password, enrolment);
    assert.match(await text(other), /incorrect/);
    assert.match(await received(email, /double authentification a été activée/i), /double authentification a été activée/i);

    await page.goto(origin + '/compte');
    await order();
    assert.match(await text(), /Vérifiez d’abord votre adresse/);
    await accessible();
    // Opening the link changes nothing: only the button does, so a mail scanner cannot consume it.
    await page.goto(link);
    await accessible();
    await page.getByRole('button', { name: 'Confirmer mon adresse' }).click();
    assert.match(await text(), /Adresse vérifiée/);
    await page.goto(origin + '/compte');
    await order();
    assert.match(await text(), /Commande enregistrée/);
    assert.match(await received(email, /licence.*délivrée/i), /licence.*délivrée/i);
    await page.goto(link);
    await page.getByRole('button', { name: 'Confirmer mon adresse' }).click();
    assert.match(await text(), /Ce lien n’est plus valable/);
    await other.context().close();
  });

  await t.test('connexion avec second facteur, code de secours à usage unique et signalé', async () => {
    const other = await open();
    await login(other, password);
    assert.match(await text(other), /code à usage unique est demandé/i);
    await login(other, password, '000000');
    assert.match(await text(other), /incorrect/);
    await login(other, password, recovery[0]);
    assert.match(other.url(), /\/compte/);
    assert.match(await received(email, /code de secours a été utilisé/i), /code de secours a été utilisé/i);
    await other.context().clearCookies();
    await login(other, password, recovery[0]);
    assert.match(await text(other), /incorrect/);
    await other.goto(origin + '/connexion?lang=ar');
    await accessible(other);
    await other.context().close();
  });

  await t.test('récupération : réponse identique pour toute adresse, lien unique, double authentification intacte', async () => {
    const anonymous = await open();
    const ask = async (address: string) => {
      await anonymous.goto(origin + '/recuperation');
      await anonymous.getByLabel('Courriel').fill(address);
      await anonymous.getByRole('button', { name: 'Envoyer le lien' }).click();
      return text(anonymous);
    };
    assert.equal(await ask(email), await ask('inconnu@example.invalid'));
    assert.equal(await received('inconnu@example.invalid'), '');
    const link = linkIn(await received(email, /\/reinitialisation\?jeton=/), '/reinitialisation');
    await anonymous.goto(link);
    await accessible(anonymous);
    await anonymous.getByLabel(/Nouveau mot de passe/).fill(changed);
    await anonymous.getByRole('button', { name: 'Changer le mot de passe' }).click();
    assert.match(await text(anonymous), /Mot de passe modifié/);
    await page.goto(origin + '/compte');
    assert.match(page.url(), /\/connexion/);
    await login(page, password, code());
    assert.match(await text(), /incorrect/);
    await login(page, changed);
    assert.match(await text(), /code à usage unique est demandé/i);
    await login(page, changed, recovery[1]);
    assert.match(page.url(), /\/compte/);
    await anonymous.goto(link);
    await anonymous.getByLabel(/Nouveau mot de passe/).fill(password);
    await anonymous.getByRole('button', { name: 'Changer le mot de passe' }).click();
    assert.match(await text(anonymous), /Ce lien n’est plus valable/);
    // A third party cannot flood the holder with recovery messages.
    for (let index = 0; index < 6; index++) await ask(email);
    const flood = await received(email);
    assert.ok(flood.split('/reinitialisation?jeton=').length - 1 <= 2, flood);
    await anonymous.context().close();
  });

  await t.test('sessions, mot de passe et perte du second facteur', async () => {
    const other = await open();
    await login(other, changed, recovery[2]);
    await page.goto(origin + '/compte');
    await page.goto(origin + '/compte/securite');
    await section('Protection du compte').getByRole('button', { name: 'Fermer les autres sessions' }).click();
    assert.match(await text(), /Autres sessions fermées/);
    await other.goto(origin + '/compte');
    assert.match(other.url(), /\/connexion/);
    await section('Protection du compte').getByText('Changer le mot de passe').click();
    await page.getByLabel('Mot de passe actuel').fill(changed);
    await page.getByLabel(/Nouveau mot de passe/).fill(password);
    const proof = page.locator('form', { has: page.getByLabel('Mot de passe actuel') }).getByLabel(/Code à usage unique/);
    await proof.fill('000000');
    await page.getByRole('button', { name: 'Enregistrer le mot de passe' }).click();
    assert.match(await text(), /Code refusé/);
    await section('Protection du compte').getByText('Changer le mot de passe').click();
    await page.getByLabel('Mot de passe actuel').fill(changed);
    await page.getByLabel(/Nouveau mot de passe/).fill(password);
    await proof.fill(recovery[3]!);
    await page.getByRole('button', { name: 'Enregistrer le mot de passe' }).click();
    assert.match(await text(), /Mot de passe modifié/);
    assert.match(await received(email, /mot de passe.*modifié/i), /mot de passe.*modifié/i);
    await page.goto(origin + '/compte?lang=ar');
    await accessible();
    // Telephone and recovery codes lost: a publisher operator removes the factor, on the record.
    await resetFactorByOperator(pool, { email, reason: 'identité vérifiée, dossier fictif', operator: 'operateur fictif' });
    await login(other, password);
    assert.match(other.url(), /\/compte/);
    assert.match(await text(other), /double authentification est obligatoire/);
    assert.match(await received(email, /double authentification a été retirée/i), /double authentification a été retirée/i);
    const [events] = await pool.query<RowDataPacket[]>("SELECT actor FROM commerce_event WHERE action='customer.factor-reset'");
    assert.equal(events.length, 1);
    await other.context().close();
  });

  await t.test('avis de licence et rappel d’échéance, une seule fois', async () => {
    const [titles] = await pool.query<(RowDataPacket & { id: string })[]>('SELECT id FROM title');
    await pool.query('UPDATE title SET valid_until=UTC_TIMESTAMP(3)+INTERVAL 30 DAY');
    await queueReminders(pool);
    await queueReminders(pool);
    assert.equal((await received(email, /arrive à échéance/)).split('arrive à échéance').length - 1, 1);
    await revokeTitle(pool, { titleId: titles[0]!.id, operator: 'operateur fictif', reason: 'motif fictif' });
    assert.match(await received(email, /révoquée/), /révoquée/);
    const [kept] = await pool.query<RowDataPacket[]>('SELECT id FROM notification WHERE sent_at IS NOT NULL AND body IS NOT NULL');
    assert.equal(kept.length, 0, 'un message envoyé ne garde pas son lien');
  });
});
