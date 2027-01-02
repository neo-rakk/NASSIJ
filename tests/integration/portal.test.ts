import { calculateJwkThumbprint, exportJWK, SignJWT } from 'jose';
import { confirmActivation, startActivation } from '../../apps/licence-server/src/activation.ts';
import { issueKey } from '../../apps/licence-server/src/register.ts';
// Customer pages of the licence portal, in a real browser on real MariaDB. Every account and domain is fictive.
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { test } from 'node:test';
import AxeBuilder from '@axe-core/playwright';
import { generateKeyPair } from 'jose';
import { createConnection } from 'mysql2/promise';
import type { RowDataPacket } from 'mysql2/promise';
import { chromium } from 'playwright-core';
import { Secret, TOTP } from 'otpauth';
import { createOperator, disableOperator } from '../../apps/licence-server/src/operator.ts';
import { createLicenceApp } from '../../apps/licence-server/src/app.ts';
import { registerPublicSite } from '../../apps/licence-server/src/public-site.ts';
import { registerPreinscription } from '../../apps/licence-server/src/preinscription.ts';
import { authenticator } from '../../packages/shared/src/totp.ts';
import { publishDistribution, withdrawDistribution } from '../../apps/licence-server/src/distribution.ts';
import { answerSupport } from '../../apps/licence-server/src/support.ts';
import { verifyPackage, verifyUpdatePackage } from '../../apps/nassij/src/distribution.ts';
import { orderOffer, confirmPayment } from '../../apps/licence-server/src/register.ts';
import { migrate, openDatabase } from '../../packages/shared/src/database.ts';
import { createHttpApp } from '../../packages/shared/src/runtime.ts';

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

  const { privateKey, publicKey } = await generateKeyPair('EdDSA', { extractable: true });
  const files = await mkdtemp(join(tmpdir(), 'nassij-portal-test-'));
  cleanup.push(() => rm(files, { recursive: true, force: true }));
  const distributions = join(files, 'distributions');
  await mkdir(distributions, { mode: 0o700 });
  const config = { mode: 'recette' as const, keyId: 'recette-portail', privateKey, issueSecret: randomBytes(24).toString('hex'),
    origin: '', basePath: '/nassij', distributionDirectory: distributions, operatorKey: randomBytes(32) };
  // Reproduce the provisional SQLite schema and an existing signup. The recipient is captured by a loopback server.
  const signups = new DatabaseSync(join(files, 'preinscriptions.sqlite'));
  signups.exec(`CREATE TABLE preinscriptions (id INTEGER PRIMARY KEY AUTOINCREMENT,full_name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,organization TEXT NOT NULL DEFAULT '',wilaya TEXT NOT NULL DEFAULT '',
    lang TEXT NOT NULL DEFAULT 'fr',consent INTEGER NOT NULL DEFAULT 1,ip_hash TEXT NOT NULL,created_at TEXT NOT NULL);
    CREATE TABLE rate_limits (id INTEGER PRIMARY KEY AUTOINCREMENT,ip_hash TEXT NOT NULL,attempted_at INTEGER NOT NULL);
    CREATE INDEX idx_rate_limits_ip_time ON rate_limits (ip_hash,attempted_at);
    INSERT INTO preinscriptions VALUES (1,'Ancienne demande','ancienne@example.invalid','Organisation fictive','','fr',1,'fictif','2026-12-01T10:00:00Z');`);
  const notices: string[] = [];
  const mail = createServer((request, response) => {
    let content = '';
    request.setEncoding('utf8').on('data', (chunk: string) => { content += chunk; });
    request.on('end', () => { notices.push(content); response.writeHead(202).end(); });
  }).listen(0, '127.0.0.1');
  await once(mail, 'listening');
  cleanup.push(() => new Promise((resolve, reject) => mail.close((error) => error ? reject(error) : resolve(undefined))));
  const testMail = 'http://127.0.0.1:' + (mail.address() as { port: number }).port;
  // The origin is known only once the port is: it is read at each request.
  const app = await createLicenceApp(pool, config, licenceMigrations, { preinscription: {
    db: signups, rateKey: randomBytes(32).toString('hex'),
    notify: async (to, subject, body) => (await fetch(testMail, { method: 'POST', body: JSON.stringify({ to, subject, body }) })).ok
      ? 'accepted' : 'failed',
  } });
  cleanup.push(() => app.close());
  const origin = config.origin = await app.listen({ host: '127.0.0.1', port: 0 });
  // The whole portal is walked from a sub-directory; the root case is covered by the account tests.
  const site = origin + '/nassij';

  const browser = await chromium.launch({ executablePath: process.env.NASSIJ_TEST_CHROME });
  cleanup.push(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 375, height: 800 } });
  const page = await context.newPage();
  const text = () => page.locator('main').innerText();
  async function capture(name: string) {
    const directory = process.env.NASSIJ_TEST_SCREENSHOTS;
    if (!directory) return;
    await mkdir(directory, { recursive: true });
    await page.locator('img:visible').evaluateAll(async (images) => {
      await Promise.all(images.map(async (image) => {
        if (!(image instanceof HTMLImageElement)) return;
        image.loading = 'eager';
        await image.decode();
      }));
    });
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: join(directory, name + '.png'), fullPage: true, animations: 'disabled' });
  }
  async function accessible() {
    const result = await new AxeBuilder({ page }).analyze();
    assert.deepEqual(result.violations.map((violation) => violation.id + ' ' + violation.nodes[0]?.target), []);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'débordement horizontal');
  }
  async function register(organisation: string, nature: string, email: string,
    official = { fr: organisation, ar: 'هيئة تجريبية' }) {
    await page.goto(site + '/inscription');
    await page.getByLabel('Nom de l’organisation').fill(organisation);
    await page.getByLabel(/Dénomination officielle en français/).fill(official.fr);
    await page.getByLabel(/Dénomination officielle en arabe/).fill(official.ar);
    await page.getByLabel('Statut').selectOption(nature);
    await page.getByLabel(/Numéro d’enregistrement/).fill('FICTIF-' + email);
    await page.getByLabel(/Autorité qui l’a délivré/).fill('Autorité fictive');
    await page.getByLabel('Portée de l’organisation').selectOption('commune');
    await page.getByLabel(/Code de la wilaya/).fill('16');
    await page.getByLabel('Courriel').fill(email);
    await page.getByLabel('Mot de passe').fill(password);
    await page.getByRole('button', { name: 'Créer le compte' }).click();
  }
  const seeds = new Map<string, Secret>();
  // Stands for waiting until the next code.
  async function code(email: string) {
    await pool.execute('UPDATE customer SET last_step=NULL WHERE email=?', [email]);
    return authenticator(seeds.get(email)!, email).generate();
  }
  async function enrol(email: string) {
    await page.getByText('Activer la double authentification', { exact: true }).click();
    await page.getByLabel('Mot de passe pour activer').fill(password);
    await page.getByRole('button', { name: 'Préparer' }).click();
    seeds.set(email, Secret.fromBase32(await page.locator('output').first().innerText()));
    await page.getByLabel(/Code affiché par/).fill(await code(email));
    await page.getByRole('button', { name: 'Activer' }).click();
    await page.goto(site + '/compte');
  }
  async function login(email: string, entry = '/connexion') {
    await page.goto(site + entry);
    await page.getByLabel('Courriel').fill(email);
    await page.getByLabel('Mot de passe').fill(password);
    if (seeds.has(email)) await page.getByLabel(/Code à usage unique/).fill(await code(email));
    await page.getByRole('button', { name: 'Se connecter' }).click();
  }
  const card = (heading: string) => page.locator('section', { has: page.getByRole('heading', { name: heading, exact: true }) });

  await t.test('les offres et les formulaires sont lisibles en français et en arabe', async () => {
    await page.goto(site + '/');
    assert.match(await text(), /35\s000\sDZD/);
    assert.match(await text(), /hébergées en Algérie/);
    await accessible();
    await page.goto(site + '/?lang=ar');
    assert.equal(await page.locator('html').getAttribute('dir'), 'rtl');
    await accessible();
    for (const path of ['/fonctionnalites', '/tarifs', '/documentation', '/aide', '/inscription', '/connexion',
      '/fonctionnalites?lang=ar', '/tarifs?lang=ar', '/documentation?lang=ar', '/inscription?lang=ar', '/connexion?lang=ar']) {
      await page.goto(site + path);
      await accessible();
    }
    await page.goto(site + '/compte');
    assert.match(page.url(), /\/nassij\/connexion/);
    await page.goto(site);
    await page.getByRole('link', { name: 'Inscrire mon organisation' }).first().click();
    assert.equal(new URL(page.url()).pathname, '/nassij/inscription');
  });

  await t.test('vitrine bilingue, clavier, comparateur et orientation vers les espaces protégés', async (t) => {
    const viewports = [
      { width: 1440, height: 900 }, { width: 1024, height: 900 },
      { width: 768, height: 1024 }, { width: 375, height: 800 },
    ];
    if (process.env.NASSIJ_TEST_SCREENSHOTS) {
      for (const viewport of viewports) {
        await page.setViewportSize(viewport);
        for (const language of ['fr', 'ar'] as const) {
          await page.goto(site + '/?lang=' + language);
          await capture(`vitrine-${language}-${viewport.width}`);
        }
      }
    }
    for (const viewport of viewports) {
      await page.setViewportSize(viewport);
      for (const language of ['fr', 'ar'] as const) {
        await page.goto(site + '/?lang=' + language);
        assert.equal(await page.locator('html').getAttribute('lang'), language);
        assert.equal(await page.locator('html').getAttribute('dir'), language === 'ar' ? 'rtl' : 'ltr');
        assert.ok(await page.locator('header .nj-logo').evaluate((logo: HTMLImageElement) => logo.naturalWidth > 0));
        const picture = await page.locator('.nj-site-hero img').evaluate(async (image: HTMLImageElement) => {
          await image.decode();
          return image.currentSrc;
        });
        assert.match(picture, /\/nassij\/ui\/brand\/vitrine-secretariat-/);
        assert.equal(picture.endsWith('-mobile.webp'), viewport.width === 375);
        assert.equal(await page.getByRole('link', { name: /Essayer NASSIJ Pro|جرّبوا نسيج المحترف/ }).count(), 0);
        await accessible();
        if (viewport.width === 1440 && language === 'fr') {
          const metrics = await page.evaluate(async () => {
            await document.fonts.ready;
            const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming;
            const resources = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
            return {
              requests: 1 + resources.length,
              external: resources.filter((entry) => new URL(entry.name).origin !== location.origin).length,
              bytes: navigation.transferSize + resources.reduce((total, entry) => total + entry.transferSize, 0),
              loadMs: Math.round(navigation.loadEventEnd),
            };
          });
          assert.equal(metrics.external, 0);
          t.diagnostic(`Vitrine FR, Chromium local : ${metrics.requests} requêtes, ${metrics.bytes} octets transférés, chargement ${metrics.loadMs} ms`);
        }
      }
    }
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto(site + '/');
    await page.keyboard.press('Tab');
    assert.equal(await page.locator(':focus').getAttribute('href'), '#main');
    await page.keyboard.press('Enter');
    assert.equal(await page.locator(':focus').getAttribute('id'), 'main');
    const steps = page.locator('#assemblee');
    const preparation = steps.getByRole('radio', { name: 'Préparation' });
    await preparation.focus();
    await page.keyboard.press('ArrowRight');
    assert.ok(await steps.getByRole('radio', { name: 'Convocations' }).isChecked());
    assert.ok(await steps.getByRole('heading', { name: 'Suivre les convocations' }).isVisible());
    assert.equal(await steps.getByRole('img').count(), 1);
    await steps.getByText('Quorum', { exact: true }).click();
    assert.ok(await steps.getByRole('heading', { name: 'Savoir qui compte au quorum' }).isVisible());
    const excerpt = steps.getByRole('img', { name: 'Écran NASSIJ · Quorum' });
    assert.ok(await excerpt.evaluate(async (image: HTMLImageElement) => {
      await image.decode();
      return image.naturalWidth > 0 && image.currentSrc.endsWith('vitrine-ag-quorum-fr-mobile.webp');
    }));
    const faq = page.getByText('L’hébergement est-il inclus ?', { exact: true });
    await faq.focus();
    await page.keyboard.press('Space');
    assert.ok(await page.getByText(/Les tarifs concernent le logiciel/).isVisible());
    await page.getByRole('link', { name: 'Comparer Gratuit et Pro' }).click();
    assert.equal(new URL(page.url()).hash, '#comparateur');
    assert.match(await page.getByRole('main').innerText(), /250\s000\sDZD/);
    assert.equal(await page.getByRole('table').count(), 1);
    const compare = page.getByText('Détail des fonctionnalités', { exact: true });
    await compare.focus();
    await page.keyboard.press('Space');
    assert.equal(await page.getByRole('table').count(), 0);
    await page.keyboard.press('Space');
    assert.ok(await page.getByRole('table').isVisible());
    const filter = page.getByRole('checkbox', { name: 'Afficher seulement les différences' });
    await filter.focus();
    await page.keyboard.press('Space');
    assert.ok(await filter.isChecked());
    assert.equal(await page.locator('tr[data-common]:visible').count(), 0);
    assert.ok(await page.getByRole('row', { name: /Contrôle d’accès et pointage/ }).isVisible());
    await capture('interaction-comparateur-fr');
    await page.getByRole('link', { name: 'Voir les commandes' }).click();
    assert.equal(new URL(page.url()).searchParams.get('destination'), 'commandes');
    await page.getByRole('link', { name: 'Documentation', exact: true }).click();
    await page.getByText('cPanel avec Node.js / Passenger', { exact: true }).click();
    assert.ok(await page.getByText(/Déclarez app.cjs/).isVisible());
    await page.getByText('VPS Linux', { exact: true }).click();
    assert.ok(await page.getByText(/guide fourni pour le service systemd/).isVisible());
    await page.getByRole('link', { name: 'Accéder aux téléchargements' }).click();
    assert.equal(new URL(page.url()).searchParams.get('destination'), 'telechargements');
    await page.getByLabel('Courriel').fill('inconnu@example.invalid');
    await page.getByLabel('Mot de passe', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Se connecter' }).click();
    assert.match(await page.getByRole('alert').innerText(), /Courriel ou mot de passe incorrect/);
    assert.equal(new URL(page.url()).searchParams.get('destination'), 'telechargements');
    await page.getByRole('link', { name: 'العربية', exact: true }).click();
    assert.equal(new URL(page.url()).searchParams.get('destination'), 'telechargements');
    await accessible();
    await page.goto(site + '/');
    await page.getByRole('link', { name: 'Espace éditeur', exact: true }).click();
    assert.equal(new URL(page.url()).pathname, '/nassij/editeur/connexion');
    await accessible();
  });

  await t.test('vitrine : usages, aperçu et préinscription sur le stockage existant', async () => {
    await page.goto(site + '/');
    await page.getByText('Club sportif amateur', { exact: true }).click();
    assert.ok(await page.getByRole('link', { name: 'Explorer la gestion par discipline' }).isVisible());
    await page.getByText('Trésorerie', { exact: true }).focus();
    await page.keyboard.press('Space');
    assert.ok(await page.getByRole('heading', { name: 'Du règlement au reçu' }).isVisible());
    await page.getByRole('img', { name: 'Écran NASSIJ · Trésorerie' }).scrollIntoViewIfNeeded();
    assert.ok(await page.getByRole('img', { name: 'Écran NASSIJ · Trésorerie' })
      .evaluate(async (image: HTMLImageElement) => { await image.decode(); return image.naturalWidth > 0; }));
    await page.locator('.nj-role:visible').scrollIntoViewIfNeeded();
    await capture('interaction-tresorerie-fr');
    await page.getByRole('link', { name: 'Se préinscrire', exact: true }).first().click();
    assert.equal(new URL(page.url()).hash, '#preinscription');
    const post = (email: string, more: Record<string, string> = {}, source = origin) =>
      app.inject({ method: 'POST', url: '/preinscription', headers: { origin: source, 'content-type': 'application/x-www-form-urlencoded' },
        payload: new URLSearchParams({ full_name: 'Exemple de recette', email, organization: 'Les Ateliers fictifs',
          wilaya: 'Alger', lang: 'fr', consent: '1', ...more }).toString() });
    assert.equal((await post('origine@example.invalid', {}, 'https://ailleurs.example')).statusCode, 403);
    assert.match(String((await post('robot@example.invalid', { website: 'robot' })).headers.location), /preinscription=ok/);
    assert.match(String((await post('invalide@example.invalid', { consent: '' })).headers.location), /preinscription=invalide/);
    await page.goto(site + '/?preinscription=invalide#preinscription');
    assert.ok(await page.getByRole('alert').isVisible());
    await capture('interaction-erreur-fr');
    await page.goto(site + '/?lang=ar#preinscription');
    const form = page.locator('#preinscription form');
    await form.locator('[name="full_name"]').fill('اسم افتراضي');
    await form.locator('[name="email"]').fill('nouvelle@example.invalid');
    await form.locator('[name="organization"]').fill('جمعية افتراضية');
    await form.locator('[name="consent"]').check();
    await form.getByRole('button').click();
    assert.match(await page.getByRole('status').innerText(), /تم تسجيل طلبكم/);
    await accessible();
    await capture('interaction-confirmation-ar');
    assert.match(String((await post('NOUVELLE@example.invalid')).headers.location), /preinscription=ok/);
    assert.match(String((await post('ancienne@example.invalid')).headers.location), /preinscription=ok/);
    await post('dernier@example.invalid', { consent: '' });
    assert.match(String((await post('limite@example.invalid')).headers.location), /preinscription=limite/);
    assert.deepEqual(signups.prepare('SELECT email,lang FROM preinscriptions ORDER BY id').all().map((row) => [row.email, row.lang]),
      [['ancienne@example.invalid', 'fr'], ['nouvelle@example.invalid', 'ar']]);
    for (let attempt = 0; !notices.length && attempt < 20; attempt++) await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(notices.length, 1);
    const notice = JSON.parse(notices[0]!) as { to: string; subject: string; body: string };
    assert.equal(notice.to, 'contact@nassij.org');
    assert.match(notice.subject, /^\[NASSIJ\] Nouvelle pré-inscription/);
    assert.match(notice.body, /nouvelle@example.invalid/);
  });

  await t.test('inscription, offre gratuite, commande Pro en attente puis délivrée', async () => {
    await register('Association fictive du portail', 'association', 'portail@example.invalid');
    assert.match(await text(), /Compte créé/);
    await login('portail@example.invalid');
    // Until the second factor is enrolled, the account reaches its security settings only.
    assert.match(await text(), /double authentification est obligatoire/);
    assert.equal(await page.getByRole('heading', { name: 'Nouvelle commande' }).count(), 0);
    const session = (await context.cookies()).map((value) => value.name + '=' + value.value).join('; ');
    const early = await app.inject({ method: 'POST', url: '/compte/commandes', payload: 'offer=essentiel&acceptedTerms=recette-1',
      headers: { origin, cookie: session, 'content-type': 'application/x-www-form-urlencoded' } });
    assert.match(String(early.headers.location), /erreur=SECOND_FACTOR_ENROLMENT_REQUIRED/);
    await accessible();
    await enrol('portail@example.invalid');
    await page.goto(site + '/compte/commandes');
    await card('Nouvelle commande').getByLabel(/Gratuit/).check();
    await page.getByLabel(/J’accepte les conditions/).check();
    await page.getByRole('button', { name: 'Commander' }).click();
    assert.match(await text(), /Commande enregistrée/);
    await card('Nouvelle commande').getByLabel(/Pro annuel/).check();
    await page.getByLabel(/J’accepte les conditions/).check();
    await page.getByRole('button', { name: 'Commander' }).click();
    assert.match(await text(), /En attente de paiement/);
    await page.goto(site + '/compte/commandes?info=examen');
    assert.match(await text(), /vérifiera des pièces/);
    const [orders] = await pool.query<(RowDataPacket & { id: string })[]>(
      "SELECT id FROM purchase_order WHERE state='pending-payment'");
    await confirmPayment(pool, { orderId: orders[0]!.id, reference: 'RECU-FICTIF-PORTAIL', operator: 'operateur fictif' });
    await page.reload();
    assert.doesNotMatch(await text(), /En attente de paiement/);
    await accessible();
    await page.getByRole('link', { name: 'Récapitulatif' }).first().click();
    assert.match(await text(), /ne vaut pas facture/);
    await accessible();
    await page.goto(site + '/compte');
    assert.match(await text(), /Licences actives/);
    await accessible();
  });

  await t.test('clé stable et copie après réauthentification, remplacement explicite', async () => {
    await page.goto(site + '/compte/licences');
    const ask = async (secret: string, proof: string, action = 'Générer une clé') => {
      const form = page.locator('article').first()
        .locator('form', { has: page.getByRole('button', { name: action, exact: true }) });
      await page.locator('article').first().getByText('Clé de licence', { exact: true }).click();
      await form.getByLabel('Mot de passe du compte').fill(secret);
      await form.getByLabel(/Code à usage unique/).fill(proof);
      const response = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/cle'));
      await form.getByRole('button', { name: action, exact: true }).click();
      return response;
    };
    await ask('mauvais mot de passe fictif', await code('portail@example.invalid'));
    assert.match(await text(), /Mot de passe incorrect/);
    await ask(password, '000000');
    assert.match(await text(), /Code refusé/);
    const issued = await ask(password, await code('portail@example.invalid'));
    assert.match(issued.headers()['cache-control'] ?? '', /no-store/);
    const shown = await page.locator('output').innerText();
    assert.match(shown, /^[A-Za-z0-9_-]{43}$/);
    await page.getByRole('button', { name: 'Copier la clé' }).click();
    await page.getByText(/Clé copiée|Copiez le texte sélectionné/).waitFor();
    await page.goto(site + '/compte/licences');
    assert.ok(!(await page.content()).includes(shown), 'le tableau de bord ne contient pas la clé');
    await ask(password, await code('portail@example.invalid'), 'Afficher la clé');
    assert.equal(await page.locator('output').innerText(), shown);
    await page.goto(site + '/compte/licences');
    const replacement = page.locator('article').first().locator('details', { hasText: 'Remplacer une clé perdue' });
    await replacement.getByText('Remplacer une clé perdue', { exact: true }).click();
    await replacement.getByLabel('Mot de passe pour remplacer').fill(password);
    await replacement.getByLabel(/Code à usage unique/).fill(await code('portail@example.invalid'));
    await replacement.getByRole('button', { name: 'Remplacer la clé', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Remplacer la clé', exact: true }).click();
    const replaced = await page.locator('output').innerText();
    assert.match(replaced, /^[A-Za-z0-9_-]{43}$/);
    assert.notEqual(replaced, shown);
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
    await title.getByText('Libérer ce domaine', { exact: true }).click();
    assert.match(await title.innerText(), /autre domaine avec la même clé/);
    await title.getByLabel('Motif').fill('Changement d’hébergeur');
    await title.getByLabel(/Je comprends/).check();
    await title.getByLabel('Mot de passe pour libérer').fill(password);
    await title.locator('details', { hasText: 'Libérer ce domaine' }).getByLabel(/Code à usage unique/).fill(await code('portail@example.invalid'));
    await title.getByRole('button', { name: 'Libérer', exact: true }).click();
    assert.match(await text(), /En attente de la désactivation/);
    await accessible();
    assert.match(await text(), /Libérations et transferts/);
    await page.goto(site + '/compte/licences?lang=ar');
    assert.equal(await page.locator('html').getAttribute('dir'), 'rtl');
    await accessible();
  });

  await t.test('distribution : publication signée, téléchargement avec titre, intégrité vérifiable', async () => {
    const source = join(files, 'nassij-0.1.0.tar.gz');
    const content = randomBytes(2048);
    await writeFile(source, content);
    const published = await publishDistribution(pool, { privateKey, keyId: config.keyId }, distributions,
      { file: source, version: '0.1.0', offered: true, operator: 'operateur fictif' });
    assert.equal(published.sha256, createHash('sha256').update(content).digest('hex'));
    await assert.rejects(publishDistribution(pool, { privateKey, keyId: config.keyId }, distributions,
      { file: source, version: '0.1.0', offered: true, operator: 'operateur fictif' }), /ALREADY_EXISTS/);
    await assert.rejects(publishDistribution(pool, { privateKey, keyId: config.keyId }, distributions,
      { file: source, version: '../0.2.0', offered: true, operator: 'operateur fictif' }), /INVALID_REQUEST/);

    await login('portail@example.invalid', '/connexion?destination=telechargements');
    await page.waitForURL(site + '/compte/telechargements');
    assert.match(await text(), new RegExp(published.sha256));
    await capture('client-telechargements-fr-375');
    const download = page.waitForEvent('download');
    await page.getByRole('link', { name: 'Télécharger la version 0.1.0' }).click();
    const file = await (await download).path();
    assert.deepEqual(await readFile(file), content);
    const manifest = await (await page.request.get(site + '/compte/distributions/' + published.id + '/manifeste')).text();
    const keys = new Map([[config.keyId, publicKey]]);
    assert.equal((await verifyPackage(file, manifest, 'recette', keys)).version, '0.1.0');
    await writeFile(file, Buffer.concat([content, Buffer.from('x')]));
    await assert.rejects(verifyPackage(file, manifest, 'recette', keys), /PACKAGE_ALTERED/);
    await accessible();

    const cpanelFile = join(files, 'fichier-cpanel-fictif.zip');
    const cpanelBytes = randomBytes(1024);
    await writeFile(cpanelFile, cpanelBytes);
    const release = { file: source, version: '0.2.0', offered: true, operator: 'operateur fictif',
      update: { cpanelFile, sourceMinimum: '0.1.0', mariaDbMinimum: '10.11.0',
        notes: { fr: 'Corrections de recette <b>fictives</b>', ar: 'تصحيحات تجريبية' } } };
    const signer = { privateKey, keyId: config.keyId };
    await assert.rejects(publishDistribution(pool, signer, distributions,
      { ...release, update: { ...release.update, sourceMinimum: release.version } }), /INVALID_UPDATE_COMPATIBILITY/);
    const update = await publishDistribution(pool, signer, distributions, release);
    await assert.rejects(publishDistribution(pool, signer, distributions, release), /ALREADY_EXISTS/);
    await page.goto(site + '/compte/telechargements');
    assert.ok((await text()).includes(release.update.notes.fr));
    assert.equal(await page.getByRole('link', { name: 'Télécharger pour VPS' }).count(), 1);
    await page.goto(site + '/compte/telechargements?lang=ar');
    assert.equal(await page.locator('html').getAttribute('dir'), 'rtl');
    assert.ok((await text()).includes(release.update.notes.ar));
    const updateUrl = site + '/compte/distributions/' + update.id;
    const received = await page.request.get(updateUrl + '/cpanel');
    assert.equal(received.status(), 200);
    assert.deepEqual(await received.body(), cpanelBytes);
    const updateToken = await (await page.request.get(updateUrl + '/mise-a-jour')).text();
    const verified = await verifyUpdatePackage(cpanelFile, updateToken, 'cpanel', 'recette', keys);
    assert.equal(verified.sourceMinimum, '0.1.0');
    assert.equal(verified.mariaDbMinimum, '10.11.0');
    assert.deepEqual(verified.notes, release.update.notes);
    assert.equal((await verifyUpdatePackage(source, updateToken, 'vps', 'recette', keys)).version, '0.2.0');
    await assert.rejects(verifyUpdatePackage(source, updateToken, 'cpanel', 'recette', keys), /PACKAGE_ALTERED/);
    await assert.rejects(verifyUpdatePackage(source, updateToken, 'vps', 'production', keys), /UNKNOWN_LICENCE_KEY/);

    await register('Organisation sans titre', 'association', 'sanstitre@example.invalid');
    await login('sanstitre@example.invalid');
    assert.equal((await page.request.get(site + '/compte/distributions/' + published.id)).status(), 403);
    await enrol('sanstitre@example.invalid');
    await page.goto(site + '/compte/telechargements');
    assert.equal(await page.getByRole('link', { name: /Télécharger/ }).count(), 0);
    assert.equal((await page.request.get(site + '/compte/distributions/' + published.id)).status(), 403);
    assert.equal((await page.request.get(updateUrl + '/cpanel')).status(), 403);
    assert.equal((await page.request.get(updateUrl + '/mise-a-jour')).status(), 403);

    await withdrawDistribution(pool, { id: published.id, reason: 'défaut fictif', operator: 'operateur fictif' });
    await withdrawDistribution(pool, { id: update.id, reason: 'défaut fictif', operator: 'operateur fictif', security: true });
    await login('portail@example.invalid');
    await page.goto(site + '/compte/telechargements');
    assert.equal(await page.getByRole('link', { name: /Télécharger/ }).count(), 0);
    assert.equal((await page.request.get(updateUrl + '/cpanel')).status(), 404);
    assert.equal((await page.request.get(updateUrl + '/mise-a-jour')).status(), 404);
    await accessible();
  });

  await t.test('support : demande, réponse de l’éditeur, isolement entre comptes', async () => {
    await page.goto(site + '/compte/assistance');
    const support = card('Nouvelle demande');
    await support.getByLabel('Objet').fill('Installation <b>fictive</b>');
    await support.getByLabel('Message').fill('Question fictive sur l’installation.');
    await support.getByRole('button', { name: 'Envoyer la demande' }).click();
    assert.match(await text(), /Installation <b>fictive<\/b>/);
    const [requests] = await pool.query<(RowDataPacket & { id: string })[]>('SELECT id FROM support_request');
    await answerSupport(pool, { requestId: requests[0]!.id, body: 'Réponse fictive de l’éditeur.', operator: 'operateur fictif' });
    await page.reload();
    assert.match(await text(), /Réponse fictive de l’éditeur/);
    await accessible();
    await page.goto(site + '/compte/assistance?lang=ar');
    await accessible();

    await login('sanstitre@example.invalid');
    await page.goto(site + '/compte/assistance');
    assert.doesNotMatch(await text(), /Réponse fictive/);
    const intruder = (await context.cookies()).map((value) => value.name + '=' + value.value).join('; ');
    const refused = await app.inject({ method: 'POST', url: '/compte/assistance/' + requests[0]!.id,
      payload: 'body=intrusion+fictive', headers: { origin, cookie: intruder, 'content-type': 'application/x-www-form-urlencoded' } });
    assert.match(String(refused.headers.location), /erreur=NOT_FOUND/);
    await login('portail@example.invalid');
  });

  await t.test('espace éditeur : double authentification, paiement, assistance, révocation journalisée', async () => {
    const operatorPassword = 'phrase éditeur fictive de recette';
    const created = await createOperator(pool, config.operatorKey, { email: 'editeur@example.invalid', password: operatorPassword });
    const totp = new TOTP({ secret: Secret.fromBase32(created.secret), algorithm: 'SHA1', digits: 6, period: 30 });
    const [stored] = await pool.query<(RowDataPacket & { factor: Buffer })[]>('SELECT factor FROM operator');
    assert.ok(!stored[0]!.factor.includes(Buffer.from(Secret.fromBase32(created.secret).buffer)), 'secret chiffré au repos');

    const enter = async (code: string) => {
      await page.goto(site + '/editeur/connexion');
      await page.getByLabel('Courriel').fill('editeur@example.invalid');
      await page.getByLabel('Mot de passe').fill(operatorPassword);
      await page.getByLabel('Code à six chiffres').fill(code);
      await page.getByRole('button', { name: 'Se connecter' }).click();
    };
    await page.goto(site + '/editeur');
    assert.match(page.url(), /\/editeur\/connexion/);
    await enter(totp.generate({ timestamp: Date.now() - 3_600_000 }));
    assert.match(await text(), /refusée/);
    const code = totp.generate();
    await enter(code);
    assert.match(await text(), /Commandes à rapprocher/);
    await accessible();
    await capture('editeur-fr-375');
    // A code serves once.
    await context.clearCookies();
    await enter(code);
    assert.match(await text(), /refusée/);
    await enter(totp.generate({ timestamp: Date.now() + 30_000 }));

    await login('sanstitre@example.invalid');
    await page.goto(site + '/compte/commandes');
    await card('Nouvelle commande').getByLabel(/Pro annuel/).check();
    await page.getByLabel(/J’accepte les conditions/).check();
    await page.getByRole('button', { name: 'Commander' }).click();
    await page.goto(site + '/editeur/commandes');
    const order = page.locator('article', { hasText: 'Organisation sans titre' }).filter({ hasText: '35' });
    await order.getByLabel('Référence du paiement reçu').fill('RECU-FICTIF-EDITEUR');
    await order.getByLabel('Votre mot de passe', { exact: true }).fill('mauvais mot de passe fictif');
    await order.getByRole('button', { name: 'Confirmer le paiement' }).click();
    assert.match(await text(), /Mot de passe incorrect/);
    await order.getByLabel('Référence du paiement reçu').fill('RECU-FICTIF-EDITEUR');
    await order.getByLabel('Votre mot de passe', { exact: true }).fill(operatorPassword);
    await order.getByRole('button', { name: 'Confirmer le paiement' }).click();
    assert.match(await text(), /Opération enregistrée/);

    await page.goto(site + '/editeur/assistance');
    const request = page.locator('article', { hasText: 'Installation <b>fictive</b>' });
    await request.getByLabel('Réponse').fill('Seconde réponse fictive.');
    await request.getByRole('button', { name: 'Répondre' }).click();
    assert.match(await text(), /Seconde réponse fictive/);

    await page.goto(site + '/editeur/licences');
    const title = page.locator('article', { hasText: 'Organisation sans titre' });
    const keyPanel = title.locator('details', { hasText: 'Clé de licence' });
    const reveal = async (secret: string) => {
      await keyPanel.locator('summary').click();
      await keyPanel.getByLabel('Votre mot de passe pour afficher').fill(secret);
      await keyPanel.getByRole('button', { name: 'Afficher la clé', exact: true }).click();
    };
    await reveal('mauvais mot de passe fictif');
    assert.match(await text(), /Mot de passe incorrect/);
    await reveal(operatorPassword);
    const deliveredKey = await page.locator('output').innerText();
    assert.match(deliveredKey, /^[A-Za-z0-9_-]{43}$/);
    await page.goto(site + '/editeur/licences');
    assert.ok(!(await page.content()).includes(deliveredKey));
    await reveal(operatorPassword);
    assert.equal(await page.locator('output').innerText(), deliveredKey);
    await page.getByRole('link', { name: 'Revenir aux licences' }).click();
    const decide = async (summary: string, label: string) => {
      const fold = title.locator('details', { has: page.locator('summary', { hasText: summary }) });
      await fold.locator('summary').click();
      await fold.getByLabel('Motif de la décision').fill('Essai fictif : ' + summary);
      await fold.getByLabel('Votre mot de passe pour décider').fill(operatorPassword);
      await fold.getByRole('button', { name: label, exact: true }).click();
      await page.getByText('Opération enregistrée').waitFor();
    };
    await decide('Suspendre', 'Suspendre la licence');
    assert.match(await title.innerText(), /Licence suspendue/);
    await accessible();
    await decide('Lever la suspension', 'Rétablir');
    assert.doesNotMatch(await title.innerText(), /Licence suspendue/);
    await title.locator('summary', { hasText: 'Révoquer' }).click();
    await title.getByLabel('Motif de la révocation').fill('Essai fictif de révocation');
    await title.getByLabel('Votre mot de passe pour révoquer').fill(operatorPassword);
    await title.getByRole('button', { name: 'Révoquer la licence' }).click();
    await page.locator('dialog').getByRole('button', { name: 'Révoquer la licence' }).click();
    await page.getByText('Opération enregistrée').waitFor();
    const [events] = await pool.query<(RowDataPacket & { actor: string })[]>(
      "SELECT actor FROM commerce_event WHERE action IN ('order.payment-confirmed','title.revoked') ORDER BY id DESC LIMIT 2");
    assert.deepEqual(events.map((event) => event.actor), ['editeur@example.invalid', 'editeur@example.invalid']);
    await decide('Autoriser une nouvelle délivrance', 'Autoriser');
    assert.match(await title.innerText(), /Nouvelle délivrance autorisée/);
    await decide('Réactiver la licence', 'Réactiver');
    assert.doesNotMatch(await title.innerText(), /Licence révoquée/);
    const official = { fr: 'Association fictive des Amandiers', ar: 'النادي الرياضي الهاوي التجريبي' };
    await register('Organisation fictive du portail', 'association', 'examen@example.invalid', official);
    const [asking] = await pool.execute<(RowDataPacket & { id: string })[]>(
      'SELECT id FROM customer WHERE email=?', ['examen@example.invalid']);
    assert.ok(asking[0]);
    const askingOrder = await orderOffer(pool, asking[0].id, { offer: 'essentiel', acceptedTerms: 'recette-1' },
      { termsVersion: 'recette-1', offerUnqualified: true });
    assert.equal(askingOrder.state, 'pending-review');
    await login('examen@example.invalid');
    await enrol('examen@example.invalid');
    const recap = site + '/compte/commandes/' + askingOrder.orderId;
    await page.goto(recap);
    assert.match(await text(), /Un club sportif amateur relève de Pro/);
    await accessible();
    await page.goto(recap + '?lang=ar');
    assert.match(await text(), /تحتاج النوادي الرياضية الهاوية إلى النسخة المحترفة/);
    await accessible();
    await page.goto(site + '/editeur/commandes');
    const held = page.locator('article', { hasText: 'Licence gratuite à examiner' });
    assert.match(await held.innerText(), /Déclaré, non vérifié/);
    assert.match(await held.innerText(), /La dénomination évoque un CSA/);
    assert.equal(await held.locator('bdi[lang=fr]').innerText(), official.fr);
    assert.equal(await held.locator('bdi[lang=ar]').innerText(), official.ar);
    await accessible();
    await held.locator('summary', { hasText: 'Accorder' }).click();
    await held.getByLabel('Pièces examinées et motif').first().fill('Récépissé fictif examiné');
    await held.getByLabel('Votre mot de passe pour décider').first().fill(operatorPassword);
    await held.getByRole('button', { name: 'Délivrer la licence' }).click();
    await page.getByText('Opération enregistrée').waitFor();
    assert.equal(await held.count(), 0);
    await page.goto(site + '/editeur/organisations');
    const organisation = page.getByRole('row', { name: /examen@example\.invalid/ });
    await organisation.locator('summary', { hasText: 'Confirmer le statut CSA' }).click();
    const confirmation = organisation.locator('details[open]');
    await confirmation.getByLabel('Statut constaté').selectOption('csa-unisport');
    await confirmation.getByLabel('Justificatif examiné et motif').fill('Agrément fictif de club examiné');
    await confirmation.getByLabel('Votre mot de passe pour confirmer').fill(operatorPassword);
    await confirmation.getByRole('button', { name: 'Confirmer le statut CSA' }).click();
    await page.locator('dialog').getByRole('button', { name: 'Confirmer le statut CSA' }).click();
    await page.getByText('Opération enregistrée').waitFor();
    assert.match(await organisation.innerText(), /Club sportif amateur unisport/);
    await organisation.locator('summary', { hasText: 'Actualiser les dénominations' }).click();
    const correction = organisation.locator('details[open]');
    await correction.getByLabel('Dénomination officielle en français').fill('Association fictive du Verger');
    await correction.getByLabel('Justificatif examiné et motif').fill('Nouvelle dénomination sur pièce fictive');
    await correction.getByLabel('Votre mot de passe pour actualiser').fill(operatorPassword);
    await correction.getByRole('button', { name: 'Enregistrer les dénominations' }).click();
    await page.getByText('Opération enregistrée').waitFor();
    assert.match(await organisation.innerText(), /Club sportif amateur unisport/);
    await assert.rejects(orderOffer(pool, asking[0].id, { offer: 'essentiel', acceptedTerms: 'recette-1' },
      { termsVersion: 'recette-1', offerUnqualified: true }), /OFFER_NOT_ELIGIBLE/);
    const manual = await orderOffer(pool, asking[0].id, { offer: 'pro-perpetual', acceptedTerms: 'recette-1' },
      { termsVersion: 'recette-1', offerUnqualified: true });
    const manualReason = 'Autorisation fictive en recette';
    const deliverManually = async (secret: string) => {
      await page.goto(site + '/editeur/commandes');
      const request = page.locator('article', { hasText: 'examen@example.invalid' });
      await request.getByText('Délivrance manuelle', { exact: true }).click();
      await request.getByLabel('Motif et référence de la décision').fill(manualReason);
      await request.getByLabel('Votre mot de passe pour délivrer').fill(secret);
      await request.getByRole('button', { name: 'Délivrer sur décision' }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Délivrer sur décision' }).click();
    };
    await deliverManually('mauvais mot de passe fictif');
    await page.getByText('Mot de passe incorrect', { exact: false }).waitFor();
    await deliverManually(operatorPassword);
    await page.getByText('Opération enregistrée').waitFor();
    assert.match(await text(), /Délivrance manuelle · Autorisation fictive en recette/);
    await page.goto(site + '/compte/commandes/' + manual.orderId);
    assert.match(await text(), /Aucun encaissement enregistré/);
    assert.doesNotMatch(await text(), /Autorisation fictive en recette/);
    for (const path of ['', '/commandes', '/licences', '/organisations', '/distributions', '/assistance', '/journal']) {
      await page.goto(site + '/editeur' + path);
      await accessible();
      await page.goto(site + '/editeur' + path + '?lang=ar');
      assert.equal(await page.locator('html').getAttribute('dir'), 'rtl');
      await accessible();
    }
    await page.goto(site + '/editeur/journal');
    assert.match(await text(), /Licence révoquée/);

    // A customer session is not an editor session; a disabled operator loses theirs at once.
    const cookies = await context.cookies();
    const customerOnly = cookies.filter((value) => value.name === 'nassij_portal').map((v) => v.name + '=' + v.value).join('; ');
    const denied = await app.inject({ method: 'GET', url: '/editeur', headers: { cookie: customerOnly } });
    assert.equal(denied.statusCode, 303);
    await disableOperator(pool, 'editeur@example.invalid');
    await page.goto(site + '/editeur');
    assert.match(page.url(), /\/editeur\/connexion/);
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

    await page.goto(site + '/compte');
    await page.locator('.nj-menu summary').click();
    await page.getByRole('button', { name: 'Se déconnecter' }).click();
    const gone = await post(origin, release, body);
    assert.equal(gone.statusCode, 303);
    assert.match(String(gone.headers.location), /^\/nassij\/connexion/);

    await register('Club fictif du portail', 'csa-unisport', 'club@example.invalid');
    await login('club@example.invalid');
    await enrol('club@example.invalid');
    await page.goto(site + '/compte/commandes');
    assert.equal(await card('Nouvelle commande').getByLabel(/Gratuit/).count(), 0, 'un CSA ne se voit pas proposer le gratuit');
    const intruder = (await context.cookies()).map((value) => value.name + '=' + value.value).join('; ');
    const stolen = await post(origin, '/compte/titres/' + titles[0]!.id + '/cle',
      new URLSearchParams({ password, code: await code('club@example.invalid') }).toString(), intruder);
    assert.match(String(stolen.headers.location), /erreur=NOT_FOUND/);
  });

  await t.test('SlickPay sandbox : retour navigateur en lecture seule, contrôle authentifié', async () => {
    const cookie = (await context.cookies()).map((value) => value.name + '=' + value.value).join('; ');
    const account = randomUUID();
    const contact = randomUUID();
    const [owners] = await pool.execute<(RowDataPacket & { id: string })[]>(
      'SELECT id FROM customer WHERE email=?', ['club@example.invalid']);
    const requested = await orderOffer(pool, owners[0]!.id, { offer: 'pro-annual', acceptedTerms: 'recette-1' },
      { termsVersion: 'recette-1', offerUnqualified: true });
    const path = '/compte/commandes/' + requested.orderId;
    const checkout = 'https://devapi.slick-pay.com/api/v2/users/invoices/satim/payment/PORTAIL-FICTIF';
    let reads = 0;
    const sandbox = await createLicenceApp(pool, { ...config, slickPay: { bearer: 'transport-fictif', account, contact } },
      licenceMigrations, { slickPayTransport: async (_url, init) => {
        if (init?.method === 'POST') return Response.json({ success: 1, id: 421, url: checkout });
        reads++;
        return Response.json({ success: 1, completed: 1, data: { payment_status: 'paid' } });
      } });
    try {
      const recap = await sandbox.inject({ url: path + '?lang=ar', headers: { cookie } });
      assert.match(recap.body, /تحضير الدفع التجريبي/);
      assert.equal(reads, 0);
      const start = await sandbox.inject({ method: 'POST', url: path + '/paiement', headers: { origin, cookie } });
      assert.equal(start.statusCode, 303);
      assert.match(String(start.headers.location), new RegExp(path));
      assert.ok((await sandbox.inject({ url: path, headers: { cookie } })).body.includes('href="' + checkout + '"'));
      await sandbox.inject({ url: path + '?payment_status=paid&completed=1', headers: { cookie } });
      assert.equal(reads, 0, 'le retour du navigateur ne demande ni ne confirme un encaissement');
      assert.equal((await sandbox.inject({ method: 'POST', url: path + '/rapprochement',
        headers: { origin: 'https://autre.example.dz', cookie } })).statusCode, 403);
      const verification = await sandbox.inject({ method: 'POST', url: path + '/rapprochement', headers: { origin, cookie } });
      assert.match(String(verification.headers.location), /info=paiement-examen/);
      assert.equal(reads, 1);
      const [titles] = await pool.execute<RowDataPacket[]>('SELECT id FROM title WHERE order_id=?', [requested.orderId!]);
      assert.equal(titles.length, 0, 'un statut sans preuves concordantes ne délivre aucun titre');
    } finally {
      await sandbox.close();
    }
  });

  await t.test('achat définitif de bout en bout : facture automatique, preuves, titre unique, activation', async () => {
    const cookie = (await context.cookies()).map((value) => value.name + '=' + value.value).join('; ');
    const account = randomUUID();
    const checkout = 'https://devapi.slick-pay.com/api/v2/users/invoices/satim/payment/PERMANENT-FICTIF';
    let created = 0;
    let order = '';
    let answer: 'unpaid' | 'timeout' | 'mismatch' | 'paid' = 'unpaid';
    const sandbox = await createLicenceApp(pool, { ...config, slickPay: { bearer: 'transport-fictif', account, contact: randomUUID() } },
      licenceMigrations, { slickPayTransport: async (_url, init) => {
        if (init?.method === 'POST') {
          created++;
          order = String((JSON.parse(String(init.body)) as { note: string }).note);
          assert.equal((JSON.parse(String(init.body)) as { amount: number }).amount, 250000);
          return Response.json({ success: 1, id: 900, url: checkout });
        }
        if (answer === 'timeout') throw new Error('Délai fictif');
        if (answer === 'unpaid') return Response.json({ success: 1, completed: 0 });
        return Response.json({ success: 1, completed: 1, data: { id: 900, account, note: order, currency: 'DZD',
          amount: 250000, paid_amount: answer === 'paid' ? 250000 : 1000, payment_status: 'paid' } });
      } });
    try {
      const post = (url: string, payload?: string) => sandbox.inject({ method: 'POST', url, payload,
        headers: { origin, cookie, ...(payload && { 'content-type': 'application/x-www-form-urlencoded' }) } });
      const ordered = await post('/compte/commandes', 'offer=pro-perpetual&acceptedTerms=recette-1');
      assert.equal(ordered.statusCode, 303, ordered.body);
      const path = '/compte/commandes/' + order;
      assert.equal(created, 1, 'la facture est créée avec la commande');
      assert.match(String(ordered.headers.location), new RegExp(path));
      assert.ok((await sandbox.inject({ url: path, headers: { cookie } })).body.includes('href="' + checkout + '"'));
      await post(path + '/paiement');
      assert.equal(created, 1, 'un double clic ne crée pas de seconde facture');
      const titles = async () => (await pool.execute<RowDataPacket[]>('SELECT id,term FROM title WHERE order_id=?', [order]))[0];
      // A forged return, a forged notification and unsettled readings deliver nothing.
      await sandbox.inject({ url: path + '?payment_status=paid&completed=1&amount=250000', headers: { cookie } });
      assert.equal((await post(path + '/notification', 'payment_status=paid')).statusCode, 404);
      for (const [reading, info] of [['unpaid', /paiement-attente/], ['timeout', /erreur|error/], ['mismatch', /paiement-examen/]] as const) {
        answer = reading;
        assert.match(String((await post(path + '/rapprochement')).headers.location), info);
        assert.equal((await titles()).length, 0);
      }
      answer = 'paid';
      assert.match(String((await post(path + '/rapprochement')).headers.location), /paiement-confirme/);
      await post(path + '/rapprochement');
      const delivered = await titles();
      assert.equal(delivered.length, 1);
      assert.equal(delivered[0]!.term, 'perpetual');
      const title = String(delivered[0]!.id);
      const [owners] = await pool.execute<(RowDataPacket & { id: string })[]>('SELECT customer_id AS id FROM title WHERE id=?', [title]);
      const { licenceKey } = await issueKey(pool, title, { customer: owners[0]!.id }, config.operatorKey!);
      const instance = await generateKeyPair('EdDSA', { extractable: true });
      const instanceKey = await exportJWK(instance.publicKey);
      const pending = await startActivation(pool, { licenceKey, installationId: randomUUID(), domain: 'permanent.example.dz', instanceKey });
      const signer = await generateKeyPair('EdDSA');
      const request = await new SignJWT({ activationId: pending.activationId, profileBinding: false })
        .setProtectedHeader({ alg: 'EdDSA', typ: 'nassij-instance-request+jwt' })
        .setAudience('confirm').setJti(randomUUID()).setIssuedAt().sign(instance.privateKey);
      const thumbprint = await calculateJwkThumbprint(instanceKey);
      const lease = await confirmActivation(pool, { privateKey: signer.privateKey, keyId: 'recette-permanente',
        leaseSeconds: 86400, verifyDomain: async () => thumbprint }, { request });
      assert.ok(lease.token);
      assert.match((await sandbox.inject({ url: '/compte/licences', headers: { cookie } })).body, /usage permanent|Usage permanent/);
      assert.equal((await sandbox.inject({ url: '/compte/telechargements', headers: { cookie } })).statusCode, 200);
    } finally {
      await sandbox.close();
    }
  });

  await t.test('la vitrine de pré-lancement oriente vers la préinscription et garde les commandes fermées', async () => {
    const prelaunch = await createHttpApp();
    let address = '';
    registerPreinscription(prelaunch, () => address, {
      db: new DatabaseSync(join(files, 'preinscriptions.sqlite')),
      rateKey: randomBytes(32).toString('hex'),
      notify: async () => { assert.fail('L’adresse déjà enregistrée ne doit pas être renotifiée'); },
    });
    registerPublicSite(prelaunch, { portal: false, preinscription: true });
    try {
      address = await prelaunch.listen({ host: '127.0.0.1', port: 0 });
      for (const width of [375, 768, 1024, 1440]) {
        await page.setViewportSize({ width, height: width < 769 ? 900 : 950 });
        for (const language of ['fr', 'ar']) {
          await page.goto(address + '/?lang=' + language);
          assert.equal(await page.locator('#preinscription form').count(), 1);
          assert.equal(await page.locator('main a[href^="/inscription"], main a[href^="/compte/commandes"]').count(), 0);
          await accessible();
          await capture(`prelancement-${language}-${width}`);
        }
      }
      await page.goto(address + '/connexion');
      assert.ok(await page.getByText(/accessibles à l’ouverture du service/).isVisible());
      assert.equal(await page.locator('input[type=password]').count(), 0);
      assert.equal((await prelaunch.inject({ method: 'POST', url: '/inscription' })).statusCode, 404);
      const repeated = await prelaunch.inject({ method: 'POST', url: '/preinscription', headers: { origin: address,
        'content-type': 'application/x-www-form-urlencoded' },
      payload: 'full_name=Demande+fictive&email=ancienne%40example.invalid&organization=Association+fictive&consent=1' });
      assert.match(String(repeated.headers.location), /preinscription=ok/);
    } finally {
      // This is the last browser scenario. Close its page before stopping the server it still uses.
      try {
        await page.close();
      } finally {
        prelaunch.server.closeAllConnections();
        await prelaunch.close();
      }
    }
  });
});
