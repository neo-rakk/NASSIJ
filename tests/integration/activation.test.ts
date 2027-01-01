// Commercial register and activation by domain, on real MariaDB. Customers, domains and references are fictive.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { exportSPKI, generateKeyPair, SignJWT } from 'jose';
import { createConnection } from 'mysql2/promise';
import type { RowDataPacket } from 'mysql2/promise';
import { Secret } from 'otpauth';
import { authenticator } from '../../packages/shared/src/totp.ts';
import { confirmFactor, disableFactor, startFactor } from '../../apps/licence-server/src/account.ts';
import { continuityExport, forceRelease, revokeTitle } from '../../apps/licence-server/src/activation.ts';
import { createLicenceApp } from '../../apps/licence-server/src/app.ts';
import { publishDistribution, withdrawDistribution } from '../../apps/licence-server/src/distribution.ts';
import { confirmPayment } from '../../apps/licence-server/src/register.ts';
import { resumeTitle, suspendTitle } from '../../apps/licence-server/src/standing.ts';
import { activate, activationStore, autoRenew, release, renew } from '../../apps/nassij/src/activate.ts';
import type { Store } from '../../apps/nassij/src/activate.ts';
import { createAssociationApp } from '../../apps/nassij/src/app.ts';
import type { AssociationConfig } from '../../apps/nassij/src/config.ts';
import { requireMutationContext } from '../../apps/nassij/src/identity/context.ts';
import { ensureInstanceKey } from '../../apps/nassij/src/instance.ts';
import { applyLicence } from '../../apps/nassij/src/records.ts';
import { assessLicence } from '../../apps/nassij/src/licensing.ts';
import { availableUpdate, runningVersion } from '../../apps/nassij/src/update-availability.ts';
import { readUpdateManifest, signUpdateManifest } from '../../packages/contracts/src/distribution-update-v1.ts';
import { signLease } from '../../packages/contracts/src/licence-v3.ts';
import { migrate, openDatabase, transaction } from '../../packages/shared/src/database.ts';
import { seedRecetteProfiles } from '../../apps/nassij/src/recette-profiles.ts';
import { harness } from './identity-consolidation.ts';
import { baseInstallation } from '../scenarios.ts';

const root = fileURLToPath(new URL('../../', import.meta.url));
const run = promisify(execFile);
const nassijMigrations = new URL('../../apps/nassij/migrations/', import.meta.url);
const licenceMigrations = new URL('../../apps/licence-server/migrations/', import.meta.url);
const secret = () => randomBytes(24).toString('hex');
const password = 'mot de passe fictif de recette';

test('licences : offres, titres, activation par domaine, baux, libération et révocation', { timeout: 180_000 }, async (t) => {
  const host = process.env.NASSIJ_TEST_DB_HOST ?? '127.0.0.1';
  const port = Number(process.env.NASSIJ_TEST_DB_PORT ?? 3306);
  const rootPassword = process.env.NASSIJ_TEST_DB_PASSWORD;
  assert.ok(rootPassword, 'NASSIJ_TEST_DB_PASSWORD is required for the dedicated test server');
  const admin = await createConnection({ host, port, user: process.env.NASSIJ_TEST_DB_USER ?? 'root', password: rootPassword });
  const cleanup: Array<() => Promise<unknown>> = [() => admin.end()];
  t.after(async () => {
    for (const step of cleanup.reverse()) await step();
  });
  const storage = await mkdtemp(join(tmpdir(), 'nassij-activation-test-'));
  cleanup.push(() => rm(storage, { recursive: true, force: true }));
  const suffix = randomBytes(5).toString('hex');

  async function provision(label: string) {
    const name = 'nassij_' + suffix + '_' + label;
    const user = 'ac_' + suffix + '_' + label;
    const accountPassword = secret();
    await admin.query('CREATE DATABASE `' + name + '` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
    await admin.query(`CREATE USER '${user}'@'%' IDENTIFIED BY ?`, [accountPassword]);
    await admin.query('GRANT ALL ON `' + name + "`.* TO '" + user + "'@'%'");
    const pool = openDatabase({ host, port, database: name, user, password: accountPassword });
    cleanup.push(async () => {
      await pool.end();
      await admin.query('DROP DATABASE IF EXISTS `' + name + '`');
      await admin.query(`DROP USER IF EXISTS '${user}'@'%'`);
    });
    return { pool, name, user, accountPassword };
  }

  const database = async (label: string) => (await provision(label)).pool;

  const { privateKey, publicKey } = await generateKeyPair('EdDSA', { extractable: true });
  const keyId = 'recette-activation';
  const factorKey = randomBytes(32);
  const commercial = await database('lic');
  await migrate(commercial, 'licence', licenceMigrations);

  // The domain proof reads the instance that the fictive DNS names, instead of going out on the network.
  const sites = new Map<string, Awaited<ReturnType<typeof createAssociationApp>>>();
  const issuer = await createLicenceApp(commercial, { mode: 'recette', keyId, privateKey, issueSecret: secret(), operatorKey: factorKey,
    origin: 'https://licences.example.invalid', distributionDirectory: storage, basePath: '/nassij' }, licenceMigrations, {
    verifyDomain: async (domain, challenge) => {
      const site = sites.get(domain);
      const proof = site && (await site.inject('/.well-known/nassij-activation/' + challenge)).body;
      if (domain === 'preuve-expiree.example.dz') {
        // Simulate a valid response arriving after the deadline, without waiting ten minutes.
        await commercial.execute(
          'UPDATE activation SET challenge_expires_at=UTC_TIMESTAMP(3)-INTERVAL 1 SECOND WHERE domain=? AND challenge=?',
          [domain, challenge]);
      }
      return proof;
    },
  });
  cleanup.push(() => issuer.close());
  // Instances reach the service in its sub-directory: the address they are given keeps it.
  const server = (await issuer.listen({ host: '127.0.0.1', port: 0 })) + '/nassij';

  let caller = 0;
  // One address per call: the per-address rate limit is not what is tested here.
  const call = async (method: 'GET' | 'POST', url: string, payload?: object, token?: string) => {
    const response = await issuer.inject({ method, url, payload, remoteAddress: '10.0.' + (++caller >> 8) + '.' + (caller & 255),
      headers: token ? { authorization: 'Bearer ' + token } : {} });
    return { status: response.statusCode, body: response.json<Record<string, string>>() };
  };

  async function customer(nature: string, email: string) {
    const created = await call('POST', '/api/v1/customers', { organisationName: 'Client fictif ' + email,
      officialNameFr: 'Client fictif', officialNameAr: 'هيئة تجريبية',
      registrationNumber: 'FICTIF-' + email, registrationAuthority: 'Autorité fictive', registrationScope: 'commune', registrationWilaya: 16, nature, email, password });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const session = await call('POST', '/api/v1/customer/session', { email, password });
    assert.equal(session.status, 200);
    const token = session.body.token!;
    // Nothing commercial before the second factor is enrolled.
    assert.equal((await call('POST', '/api/v1/customer/orders', { offer: 'essentiel', acceptedTerms: 'recette-1' }, token))
      .body.error, 'SECOND_FACTOR_ENROLMENT_REQUIRED');
    const seed = Secret.fromBase32((await startFactor(commercial, factorKey, created.body.id!, password)).secret);
    await confirmFactor(commercial, factorKey, created.body.id!, authenticator(seed, email).generate(), token);
    // Stands for waiting until the next code.
    const proof = async () => {
      await commercial.execute('UPDATE customer SET last_step=NULL WHERE id=?', [created.body.id!]);
      return { password, code: authenticator(seed, email).generate() };
    };
    const order = (offer: string) => call('POST', '/api/v1/customer/orders', { offer, acceptedTerms: 'recette-1' }, token);
    const key = async (titleId: string) => {
      assert.equal((await call('POST', '/api/v1/customer/titles/' + titleId + '/key', { password, code: '000000' }, token))
        .body.error, 'CODE_DENIED');
      const issued = await call('POST', '/api/v1/customer/titles/' + titleId + '/key', await proof(), token);
      assert.equal(issued.status, 200, JSON.stringify(issued.body));
      return issued.body.licenceKey!;
    };
    return { id: created.body.id!, token, order, key, proof };
  }
  const association = await customer('association', 'a@example.invalid');
  const club = await customer('csa-unisport', 'b@example.invalid');
  const other = await customer('association', 'c@example.invalid');

  await t.test('offres : gratuite automatique et unique, Pro après paiement rapproché, CSA sans offre gratuite', async () => {
    assert.equal((await club.order('essentiel')).body.error, 'OFFER_NOT_ELIGIBLE');
    assert.equal((await association.order('pro-perpetual')).body.error, 'OFFER_NOT_AVAILABLE');
    assert.equal((await call('POST', '/api/v1/customer/orders', { offer: 'essentiel', acceptedTerms: 'autre' }, association.token))
      .body.error, 'TERMS_NOT_ACCEPTED');
    assert.equal((await call('GET', '/api/v1/customer')).status, 401);
  });
  const free = (await association.order('essentiel')).body.titleId!;
  assert.equal((await association.order('essentiel')).body.titleId, free);
  const pending = (await club.order('pro-annual')).body;
  assert.equal(pending.state, 'pending-payment');
  assert.equal(pending.titleId, undefined);
  const paid = { orderId: pending.orderId!, reference: 'VIR-FICTIF-1', operator: 'recette' };
  const pro = (await confirmPayment(commercial, paid)).titleId;
  await assert.rejects(confirmPayment(commercial, paid), /REQUEST_STATE_CONFLICT/);
  const second = (await other.order('pro-annual')).body.orderId!;
  await assert.rejects(confirmPayment(commercial, { ...paid, orderId: second }), /PAYMENT_ALREADY_USED/);
  const otherTitle = (await other.order('essentiel')).body.titleId!;

  async function instance(domain: string, label: string) {
    const privateStorage = join(storage, label);
    await mkdir(privateStorage, { mode: 0o700 });
    const config: AssociationConfig = { mode: 'recette', origin: 'https://' + domain, installationId: randomUUID(),
      setupSecret: secret(), privateStorage, keys: new Map([[keyId, publicKey]]) };
    let held: Awaited<ReturnType<Store['read']>>;
    const store: Store = { read: async () => held, write: async (value) => { held = value; } };
    return { config, store };
  }
  async function serve(pool: ReturnType<typeof openDatabase>, config: AssociationConfig) {
    const app = await createAssociationApp(pool, config, { appRoot: root, migrations: nassijMigrations });
    cleanup.push(() => app.close());
    sites.set(new URL(config.origin).hostname, app);
    return app;
  }

  const data = await database('data');
  await migrate(data, 'nassij', nassijMigrations);
  await seedRecetteProfiles(data, 'recette');
  const main = await instance('club.example.dz', 'main');
  const app = await serve(data, main.config);
  const key = await association.key(free);
  const mutate = () => transaction(data, (db) => requireMutationContext(db, main.config));
  const activation = () => activate(data, main.config, main.store, { server, licenceKey: key });
  const signed = async (purpose: string, privateStorage: string, activationId: string) =>
    new SignJWT({ activationId }).setProtectedHeader({ alg: 'EdDSA', typ: 'nassij-instance-request+jwt' })
      .setAudience(purpose).setIssuedAt().setJti(randomUUID()).sign((await ensureInstanceKey(privateStorage)).privateKey);

  await t.test('assistant FR/AR : profil, clé unique, MFA guidée, reprise et renouvellement', async () => {
    const holder = await customer('association', 'assistant@example.invalid');
    const titleId = (await holder.order('essentiel')).body.titleId!;
    const licenceKey = await holder.key(titleId);
    const { pool: guidedDb, name, user, accountPassword } = await provision('guided');
    await migrate(guidedDb, 'nassij', nassijMigrations);
    await seedRecetteProfiles(guidedDb, 'recette');
    const guided = await instance('assistant.example.dz', 'guided');
    guided.config.licenceServer = server;
    guided.config.guidedSetup = true;
    guided.config.identityKey = randomBytes(32);
    const site = await serve(guidedDb, guided.config);
    const textFields = Object.fromEntries(Object.entries(baseInstallation)
      .filter(([name, value]) => !['licence', 'password'].includes(name) && typeof value === 'string'));
    const fields = {
      ...textFields, setupSecret: guided.config.setupSecret, licenceKey, installationMode: 'new',
      disciplines: '', seasonStart: baseInstallation.season.start, seasonEnd: baseInstallation.season.end,
      fiscalStart: baseInstallation.fiscalYear.start, fiscalEnd: baseInstallation.fiscalYear.end,
      'technical-audit': 'yes', periods: 'yes',
    };
    const submit = (changes: Record<string, string> = {}, origin = guided.config.origin, lang = 'fr') =>
      site.inject({ method: 'POST', url: '/setup?lang=' + lang,
        headers: { origin, 'content-type': 'application/x-www-form-urlencoded' },
        payload: new URLSearchParams({ ...fields, ...changes }).toString() });
    const french = await site.inject('/?lang=fr');
    assert.match(french.body, /Clé de licence/);
    assert.match(french.body, /name="licenceKey"[^>]*type="password"/);
    assert.doesNotMatch(french.body, /name="licence"|Identifiant de cette installation/);
    assert.doesNotMatch(french.body, /name="password"/);
    const arabic = await site.inject('/?lang=ar');
    assert.match(arabic.body, /مفتاح الرخصة/);
    assert.match(arabic.body, /dir="rtl"/);

    assert.equal((await submit({}, 'https://autre.example.dz')).statusCode, 403);
    assert.match((await submit({ setupSecret: secret() })).body, /Vérifiez le secret/);
    assert.match((await submit({ licenceKey: 'incorrecte' }, guided.config.origin, 'ar')).body, /تحققوا من المفتاح/);
    const conflict = await submit({ profile: 'csa-unisport', purpose: 'sport', disciplines: 'Judo', approval: 'AGR-FICTIF' });
    assert.equal(conflict.statusCode, 422);
    assert.match(conflict.body, /profil juridique choisi/);
    assert.ok(!conflict.body.includes(licenceKey));
    const [active] = await commercial.query<RowDataPacket[]>(
      "SELECT id FROM activation WHERE title_id=? AND state='active'", [titleId]);
    assert.equal(active.length, 0);
    const persisted = activationStore(guided.config.privateStorage);
    assert.equal(await persisted.read(), undefined);

    const results = await Promise.all([submit(), submit()]);
    assert.deepEqual(results.map((result) => result.statusCode).sort(), [303, 409]);
    assert.ok(results.every((result) => !result.body.includes(licenceKey)));
    const completedSetup = results.find((result) => result.statusCode === 303)!;
    assert.match(String(completedSetup.headers.location), /\/install\/security/);
    assert.match(String(completedSetup.headers['set-cookie']), /Path=\/install; HttpOnly; SameSite=Strict; Max-Age=3600; Secure/);
    const post = (path: string, body: Record<string, string> = {}, cookie = '', origin = guided.config.origin) =>
      site.inject({ method: 'POST', url: path, headers: { origin, cookie, 'content-type': 'application/x-www-form-urlencoded' },
        payload: new URLSearchParams(body).toString() });
    assert.equal((await post('/login', { email: baseInstallation.email, password: baseInstallation.password })).statusCode, 401);
    assert.notEqual((await post('/install/security/start')).statusCode, 200);
    assert.equal((await post('/install/security/resume', { code: secret() })).statusCode, 403);
    const resumed = await post('/install/security/resume', { code: guided.config.setupSecret });
    assert.equal(resumed.statusCode, 303);
    const cookie = String(resumed.headers['set-cookie']).split(';')[0]!;
    const originalCookie = String(completedSetup.headers['set-cookie']).split(';')[0]!;
    assert.notEqual(cookie, originalCookie);
    assert.notEqual((await post('/install/security/start', {}, originalCookie)).statusCode, 200);
    assert.equal((await post('/install/security/start', {}, cookie, 'https://autre.example.dz')).statusCode, 403);
    const started = await post('/install/security/start?lang=ar', {}, cookie);
    assert.equal(started.statusCode, 200);
    assert.match(started.body, /dir="rtl"/);
    assert.match(started.body, /<svg/);
    assert.match(String(started.headers['cache-control']), /no-store/);
    const manualSeed = /id="initial-mfa-key" dir="ltr">([A-Z2-7]+)<\/code>/.exec(started.body)?.[1];
    assert.ok(manualSeed);
    const seed = Secret.fromBase32(manualSeed);
    const totp = authenticator(seed, baseInstallation.email);
    const otp = totp.generate();
    const credentials = { password: baseInstallation.password, otp };
    const ready = await post('/install/security/complete', credentials, cookie);
    assert.equal(ready.statusCode, 200);
    assert.match(String(ready.headers['set-cookie']), /Max-Age=0/);
    assert.match(ready.body, /Installation terminée/);
    assert.ok(!ready.body.includes(manualSeed));
    assert.equal((await post('/install/security/resume', { code: guided.config.setupSecret })).statusCode, 409);
    assert.equal((await post('/login', { ...credentials, email: baseInstallation.email })).statusCode, 401,
      'un code déjà consommé ne vaut pas connexion');
    const authenticated = await post('/login', { ...credentials, email: baseInstallation.email,
      otp: totp.generate({ timestamp: Date.now() + 30_000 }) });
    assert.equal(authenticated.statusCode, 303);
    const [factors] = await guidedDb.query<(RowDataPacket & { factor: Buffer; invitation_digest: Buffer | null })[]>(
      'SELECT factor,invitation_digest FROM identity_credential');
    assert.equal(factors[0]?.invitation_digest, null);
    assert.equal(factors[0]?.factor.includes(Buffer.from(seed.buffer)), false);
    const [installation] = await guidedDb.query<(RowDataPacket & { licence_token: string })[]>('SELECT licence_token FROM installation');
    assert.equal(installation.length, 1);
    const lease = await assessLicence(installation[0]?.licence_token, guided.config);
    assert.ok('claims' in lease && lease.claims?.version === 3);
    assert.equal(lease.claims.holderNature, 'association');
    assert.equal((await persisted.read())?.server, server);
    const current = await runningVersion();
    assert.ok(current);
    const [major, minor, patch] = current.split('.').map(Number);
    const target = `${major}.${minor}.${patch! + 1}`;
    const other = `${major}.${minor}.${patch! + 2}`;
    const vps = join(storage, 'mise-a-jour-vps-fictive');
    const cpanelFile = join(storage, 'mise-a-jour-cpanel-fictive');
    await writeFile(vps, randomBytes(100));
    await writeFile(cpanelFile, randomBytes(104));
    const release = { file: vps, version: target, offered: true, operator: 'recette',
      update: { cpanelFile, sourceMinimum: current, mariaDbMinimum: '10.11.0',
        notes: { fr: 'Recette <b>fictive</b>', ar: 'نسخة تجريبية' } } };
    const signer = { privateKey, keyId };
    const published = await publishDistribution(commercial, signer, storage, release);
    const newer = await publishDistribution(commercial, signer, storage,
      { ...release, version: other, update: { ...release.update, sourceMinimum: target } });
    assert.equal(await autoRenew(guidedDb, guided.config, persisted, new Date(Date.now() + 25 * 3_600_000)), 'renewed');
    assert.deepEqual(await availableUpdate(guided.config),
      { current, version: target, mariaDbMinimum: release.update.mariaDbMinimum, notes: release.update.notes });
    const authenticatedCookie = String(authenticated.headers['set-cookie']).split(';')[0]!;
    const tech = (lang: string, cookie?: string) => site.inject({ url: '/private?lang=' + lang,
      headers: cookie ? { cookie } : {} });
    assert.equal((await tech('fr')).statusCode, 303);
    const fr = await tech('fr', authenticatedCookie);
    assert.match(fr.body, /Mise à jour disponible/);
    assert.match(fr.body, /Recette &lt;b&gt;fictive&lt;\/b&gt;/);
    assert.match((await tech('ar', authenticatedCookie)).body, /نسخة تجريبية/);
    const prepare = (cookie: string, selected = 'cpanel', origin = guided.config.origin) =>
      post('/private/updates/prepare?lang=fr', { platform: selected }, cookie, origin);
    assert.equal((await prepare('')).statusCode, 401);
    assert.equal((await prepare(authenticatedCookie, 'cpanel', 'https://autre.example.dz')).statusCode, 403);
    assert.equal((await prepare(authenticatedCookie, '../vps')).statusCode, 422);
    const initialArchive = await readFile(cpanelFile);
    const staged = await prepare(authenticatedCookie);
    assert.equal(staged.statusCode, 303);
    assert.match(String(staged.headers.location), /UPDATE_STAGED/);
    const incoming = join(guided.config.privateStorage, 'updates', target + '-cpanel', 'NASSIJ.zip');
    assert.deepEqual(await readFile(incoming), initialArchive);
    const publishedArchive = join(storage, published.id + '.cpanel');
    await writeFile(publishedArchive, randomBytes(initialArchive.length));
    const altered = await prepare(authenticatedCookie);
    assert.match(String(altered.headers.location), /PACKAGE_ALTERED/);
    assert.deepEqual(await readFile(incoming), initialArchive);
    await writeFile(publishedArchive, initialArchive);
    await writeFile(incoming, randomBytes(initialArchive.length));
    assert.match(String((await prepare(authenticatedCookie)).headers.location), /UPDATE_STAGED/);
    assert.deepEqual(await readFile(incoming), initialArchive);
    const availablePath = join(guided.config.privateStorage, 'update-manifest.jwt');
    const availableToken = await readFile(availablePath, 'utf8');
    const metadata = await readUpdateManifest(availableToken, 'recette', guided.config.keys);
    const oversize = await signUpdateManifest({ ...metadata, files: { ...metadata.files,
      cpanel: { ...metadata.files.cpanel, bytes: Number.MAX_SAFE_INTEGER } } }, privateKey, keyId);
    await writeFile(availablePath, oversize);
    assert.match(String((await prepare(authenticatedCookie)).headers.location), /UPDATE_SPACE_INSUFFICIENT/);
    const incompatible = await signUpdateManifest({ ...metadata, mariaDbMinimum: '999.0.0' }, privateKey, keyId);
    await writeFile(availablePath, incompatible);
    assert.match(String((await prepare(authenticatedCookie)).headers.location), /UPDATE_DATABASE_INCOMPATIBLE/);
    await writeFile(availablePath, availableToken);
    assert.deepEqual(await readFile(incoming), initialArchive);
    const stale = new Date(Date.now() - 49 * 3_600_000);
    await utimes(availablePath, stale, stale);
    assert.doesNotMatch((await tech('fr', authenticatedCookie)).body, /Mise à jour disponible/);
    assert.equal((await site.inject('/?lang=fr')).body.includes('id="setup-wizard"'), false);

    await site.close();
    sites.delete(new URL(guided.config.origin).hostname);
    const home = join(storage, 'cron-guided');
    await mkdir(home, { mode: 0o700 });
    await writeFile(join(home, 'installation.json'), JSON.stringify({
      NASSIJ_MODE: 'recette', NASSIJ_PUBLIC_ORIGIN: guided.config.origin,
      NASSIJ_INSTALLATION_ID: guided.config.installationId, NASSIJ_PRIVATE_STORAGE: guided.config.privateStorage,
      NASSIJ_SETUP_SECRET: randomBytes(32).toString('base64url'), NASSIJ_IDENTITY_KEY: guided.config.identityKey.toString('base64url'),
      NASSIJ_DB_HOST: host, NASSIJ_DB_PORT: String(port), NASSIJ_DB_NAME: name, NASSIJ_DB_USER: user,
      NASSIJ_DB_PASSWORD: accountPassword, services: { NASSIJ_LICENCE_PUBLIC_KEYS: JSON.stringify({ [keyId]: await exportSPKI(publicKey) }) },
    }), { mode: 0o600 });
    const held = (await persisted.read())!;
    await persisted.write({ ...held, renewedAt: new Date(Date.now() - 25 * 3_600_000).toISOString() });
    const renewals = async () => {
      const [rows] = await guidedDb.query<RowDataPacket[]>("SELECT COUNT(*) AS total FROM audit_event WHERE action='licence.renewed'");
      return Number(rows[0]?.total);
    };
    const baseline = await renewals();
    const cron = () => run(process.execPath, ['dist/apps/nassij/src/licence.js', 'renew-due'],
      { cwd: root, env: { PATH: process.env.PATH, NASSIJ_INSTALL_HOME: home } });
    const outcomes = (await Promise.all([cron(), cron()])).map(({ stdout }) => stdout.trim());
    assert.equal(outcomes.filter((outcome) => outcome === 'Licence : renewed').length, 1);
    assert.ok(outcomes.some((outcome) => /^Licence : (waiting|current)$/.test(outcome)));
    assert.equal((await cron()).stdout.trim(), 'Licence : current');
    assert.equal(await renewals(), baseline + 1);
    assert.equal((await availableUpdate(guided.config))?.version, target);
    await withdrawDistribution(commercial, { id: published.id, reason: 'Défaut fictif', operator: 'recette', security: true });
    await withdrawDistribution(commercial, { id: newer.id, reason: 'Fin de recette', operator: 'recette' });
    await renew(guidedDb, guided.config, persisted);
    assert.equal(await availableUpdate(guided.config), undefined);
  });

  await t.test('activation avant installation : le bail ouvre l’assistant, et les modifications sont permises', async () => {
    const before = await activation();
    assert.equal(before.installed, false);
    assert.ok('lease' in before && before.lease);
    const bound = await assessLicence(before.lease, main.config);
    assert.ok('claims' in bound && bound.claims?.version === 3);
    assert.equal(bound.claims.holderNature, 'association');
    const setup = await app.inject({ method: 'POST', url: '/api/v1/installation',
      headers: { origin: main.config.origin, 'x-nassij-setup': main.config.setupSecret },
      payload: { ...baseInstallation, licence: 'lease' in before ? before.lease : '' } });
    assert.equal(setup.statusCode, 201, setup.body);
    await mutate();
    const renewed = await renew(data, main.config, main.store);
    assert.ok('leaseUntil' in renewed);
    // Seven days by default; the commercial end of the title is a different, later date.
    const days = (date: string) => (Date.parse(date) - Date.now()) / 86_400_000;
    assert.ok(days(renewed.leaseUntil!) > 6.9 && days(renewed.leaseUntil!) <= 7);
    assert.ok(days(renewed.titleUntil!) > 360);
  });

  await t.test('renouvellement automatique toutes les 24 heures, tolérant aux pannes du serveur', async () => {
    const hours = (count: number) => new Date(Date.now() + count * 3_600_000);
    assert.equal(await autoRenew(data, main.config, main.store), 'current');
    assert.equal(await autoRenew(data, main.config, main.store, hours(25)), 'renewed');
    const [lock] = await data.execute<(RowDataPacket & { free: number })[]>(
      'SELECT IS_FREE_LOCK(?) AS free', ['nassij:renew:' + main.config.installationId]);
    assert.equal(lock[0]?.free, 1);
    const held = (await main.store.read())!;
    const down: Store = { read: async () => ({ ...held, server: 'http://127.0.0.1:1' }), write: async () => {} };
    assert.equal(await autoRenew(data, main.config, down, hours(60)), 'unreachable');
    await mutate();
  });

  const spare = await database('spare');
  await migrate(spare, 'nassij', nassijMigrations);

  await t.test('un titre et un domaine n’ont qu’une activation ; le domaine doit être prouvé', async () => {
    const elsewhere = await instance('autre.example.dz', 'elsewhere');
    await serve(spare, elsewhere.config);
    await assert.rejects(activate(spare, elsewhere.config, elsewhere.store, { server, licenceKey: key }), /ACTIVATION_IN_USE/);
    const squatter = await instance('club.example.dz', 'squatter');
    await assert.rejects(activate(spare, squatter.config, squatter.store, { server, licenceKey: await other.key(otherTitle) }),
      /ACTIVATION_IN_USE/);
    const unreachable = await instance('introuvable.example.dz', 'unreachable');
    await assert.rejects(activate(spare, unreachable.config, unreachable.store, { server, licenceKey: await other.key(otherTitle) }),
      /DOMAIN_NOT_PROVED/);
  });

  await t.test('preuve de domaine valide mais arrivée après expiration : aucun bail ni activation', async () => {
    const late = await instance('preuve-expiree.example.dz', 'late-proof');
    await serve(spare, late.config);
    await assert.rejects(activate(spare, late.config, late.store, { server, licenceKey: await other.key(otherTitle) }),
      /CHALLENGE_EXPIRED/);
    assert.equal(await late.store.read(), undefined);
    const [rows] = await commercial.execute<(RowDataPacket & { state: string; lease_until: string | null; generation: number | null })[]>(
      'SELECT state,lease_until,generation FROM activation WHERE title_id=? AND domain=?', [otherTitle, 'preuve-expiree.example.dz']);
    assert.equal(rows.length, 1);
    assert.equal(rows[0]!.state, 'pending');
    assert.equal(rows[0]!.lease_until, null);
    assert.equal(rows[0]!.generation, null);
  });

  await t.test('deux activations simultanées d’un même titre : une seule aboutit', async () => {
    const licenceKey = await club.key(pro);
    const rivals = [await instance('un.example.dz', 'one'), await instance('deux.example.dz', 'two')];
    for (const rival of rivals) await serve(spare, rival.config);
    const results = await Promise.allSettled(rivals.map((rival) =>
      activate(spare, rival.config, rival.store, { server, licenceKey })));
    assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1, JSON.stringify(results));
    const [rows] = await commercial.query<(RowDataPacket & { total: number })[]>(
      "SELECT COUNT(*) total FROM activation WHERE title_id=? AND state='active'", [pro]);
    assert.equal(Number(rows[0]!.total), 1);
  });

  await t.test('requête d’instance : usage unique et clé de l’instance exigée', async () => {
    const { activationId } = (await main.store.read())!;
    const request = await signed('renew', main.config.privateStorage, activationId);
    assert.equal((await call('POST', '/api/v1/leases', { request })).status, 200);
    assert.equal((await call('POST', '/api/v1/leases', { request })).body.error, 'REQUEST_REPLAYED');
    const forged = await signed('renew', join(storage, 'squatter'), activationId);
    assert.equal((await call('POST', '/api/v1/leases', { request: forged })).body.error, 'INSTANCE_PROOF_DENIED');
    const misdirected = await signed('release', main.config.privateStorage, activationId);
    assert.equal((await call('POST', '/api/v1/leases', { request: misdirected })).body.error, 'INSTANCE_PROOF_DENIED');
    assert.equal((await call('POST', '/api/v1/customer/titles/' + free + '/release', { reason: 'tentative', ...await club.proof() }, club.token))
      .body.error, 'NOT_FOUND');
  });

  const portalRelease = async () => call('POST', '/api/v1/customer/titles/' + free + '/release',
    { reason: 'demande fictive', ...await association.proof() },
    association.token);
  const exportStillWorks = async () => {
    const login = await app.inject({ method: 'POST', url: '/login', headers: { origin: main.config.origin },
      payload: { email: baseInstallation.email, password: baseInstallation.password } });
    const cookie = String(login.headers['set-cookie']).split(';')[0]!;
    const exported = await app.inject({ method: 'POST', url: '/private/export', headers: { origin: main.config.origin, cookie } });
    assert.equal(exported.statusCode, 200, exported.body);
  };
  const move = async (domain: string) => {
    main.config.origin = 'https://' + domain;
    sites.set(domain, app);
  };

  await t.test('libération par l’instance : désactivation signée, le nouveau domaine est ouvert aussitôt', async () => {
    await release(data, main.config, main.store);
    await assert.rejects(mutate(), /LICENCE_MUTATIONS_UNAVAILABLE/);
    // A released instance never renews itself back.
    assert.deepEqual(await renew(data, main.config, main.store), { stopped: 'released' });
    await assert.rejects(mutate(), /LICENCE_MUTATIONS_UNAVAILABLE/);
    await exportStillWorks();
    await move('nouveau.example.dz');
    // A lease of another holder never replaces the title in place, even once the old lease is bound elsewhere.
    const now = Math.floor(Date.now() / 1000);
    const foreign = await signLease({ version: 3, environment: 'recette', iss: 'urn:nassij:licences:recette',
      aud: 'nassij-installation', sub: main.config.installationId, installationId: main.config.installationId,
      jti: randomUUID(), iat: now, nbf: now, exp: now + 3600, titleId: randomUUID(), holderId: randomUUID(),
      edition: 'essentiel', term: 'annual', titleUntil: now + 3600, softwareVersion: '0.1.0', domain: 'nouveau.example.dz',
      instanceKey: main.config.instanceKey!, generation: 1 }, privateKey, keyId);
    const assessed = await assessLicence(foreign, main.config);
    assert.ok(assessed.state === 'valid' || assessed.state === 'expiring');
    await assert.rejects(transaction(data, async (db) => {
      const [rows] = await db.query<(RowDataPacket & { licence_id: string; licence_token: string })[]>(
        'SELECT licence_id,licence_token FROM installation WHERE singleton=1 FOR UPDATE');
      await applyLicence(db, main.config, foreign, assessed.claims, rows[0]!);
    }), /LICENCE_RENEWAL_CONFLICT/);
    assert.deepEqual(Object.keys(await activation()).includes('leaseUntil'), true);
    await mutate();
  });

  await t.test('libération depuis le portail : attente, puis désactivation accusée par l’instance connectée', async () => {
    assert.equal((await portalRelease()).status, 200);
    const replacement = await instance('nouveau.example.dz', 'replacement');
    const elsewhere = () => activate(spare, replacement.config, replacement.store, { server, licenceKey: key });
    await assert.rejects(elsewhere(), /RELEASE_PENDING/);
    // The old installation has not been told yet: it keeps its lease until it connects or the lease ends.
    await mutate();
    assert.equal(await autoRenew(data, main.config, main.store, new Date(Date.now() + 25 * 3_600_000)), 'stopped');
    await assert.rejects(mutate(), /LICENCE_MUTATIONS_UNAVAILABLE/);
    await exportStillWorks();
    await serve(spare, replacement.config);
    assert.ok('lease' in await elsewhere());
    sites.set('nouveau.example.dz', app);
    // This one will never answer again: released from the portal without any receipt.
    assert.equal((await portalRelease()).status, 200);
  });

  await t.test('installation injoignable : attente de la fin du bail, ou procédure exceptionnelle journalisée', async () => {
    await assert.rejects(activation(), /RELEASE_PENDING/);
    const forced = { titleId: free, operator: 'exploitant-fictif', reason: 'serveur détruit, déclaration fictive',
      evidence: 'RECETTE-DOSSIER-1' };
    await forceRelease(commercial, forced);
    const [events] = await commercial.query<(RowDataPacket & { detail: unknown; actor: string })[]>(
      "SELECT actor,detail FROM commerce_event WHERE action='activation.forced-release' AND subject_id=?", [free]);
    assert.equal(events[0]?.actor, 'exploitant-fictif');
    assert.match(JSON.stringify(events[0]?.detail), /RECETTE-DOSSIER-1/);
    assert.ok('leaseUntil' in await activation());
    await mutate();
  });

  await t.test('passage de Pro au gratuit par une autre licence : accepté, les données restent', async () => {
    const holderId = randomUUID();
    const [current] = await data.query<(RowDataPacket & { licence_token: string; released_at: string | null })[]>(
      'SELECT licence_token,released_at FROM installation');
    await data.query('UPDATE installation SET licence_token=?,released_at=NULL WHERE singleton=1', ['']);
    const [people] = await data.query<(RowDataPacket & { total: number })[]>('SELECT COUNT(*) AS total FROM audit_event');
    let order = Math.floor(Date.now() / 1000) - 60;
    const apply = async (titleId: string, edition: 'pro' | 'essentiel',
      holderNature?: 'association' | 'csa-unisport') => {
      const iat = ++order;
      const token = await signLease({ version: 3, environment: 'recette', iss: 'urn:nassij:licences:recette',
        aud: 'nassij-installation', sub: main.config.installationId, installationId: main.config.installationId,
        jti: randomUUID(), iat, nbf: iat, exp: iat + 3600, titleId, holderId, holderNature, edition, term: 'annual',
        titleUntil: iat + 3600, softwareVersion: '0.1.0', domain: 'nouveau.example.dz',
        instanceKey: main.config.instanceKey!, generation: 1 }, privateKey, keyId);
      const assessed = await assessLicence(token, main.config);
      assert.ok('claims' in assessed);
      await transaction(data, async (db) => {
        const [rows] = await db.query<(RowDataPacket & { licence_id: string; licence_token: string })[]>(
          'SELECT licence_id,licence_token FROM installation WHERE singleton=1 FOR UPDATE');
        await applyLicence(db, main.config, token, assessed.claims!, rows[0]!);
      });
    };
    const pro = randomUUID();
    await assert.rejects(apply(pro, 'pro', 'csa-unisport'), /LICENCE_EDITION_INCOMPATIBLE/);
    await apply(pro, 'pro', 'association');
    await assert.rejects(apply(randomUUID(), 'pro'), /LICENCE_RENEWAL_CONFLICT/);
    // The same title never loses its edition; a different title of the same holder, entered on purpose, may.
    await assert.rejects(apply(pro, 'essentiel', 'association'), /LICENCE_RENEWAL_CONFLICT/);
    await apply(randomUUID(), 'essentiel', 'association');
    await mutate();
    const [after] = await data.query<(RowDataPacket & { total: number })[]>('SELECT COUNT(*) AS total FROM audit_event');
    assert.ok(Number(after[0]!.total) >= Number(people[0]!.total));
    await data.query('UPDATE installation SET licence_token=?,released_at=? WHERE singleton=1',
      [current[0]!.licence_token, current[0]!.released_at]);
  });

  await t.test('suspension : plus de bail neuf ni de téléchargement, le bail en cours s’achève', async () => {
    await suspendTitle(commercial, { titleId: free, operator: 'recette', reason: 'motif fictif' });
    await assert.rejects(renew(data, main.config, main.store), /TITLE_SUSPENDED/);
    await mutate();
    await resumeTitle(commercial, { titleId: free, operator: 'recette', reason: 'motif fictif' });
    assert.ok('leaseUntil' in await renew(data, main.config, main.store));
  });

  await t.test('titre révoqué : appliqué dès la réception, horloge reculée et bail expiré refusés', async () => {
    await data.query('UPDATE installation SET seen_at=UTC_TIMESTAMP(3)+INTERVAL 3 DAY WHERE singleton=1');
    await assert.rejects(mutate(), /LICENCE_CLOCK_ROLLBACK/);
    await data.query('UPDATE installation SET seen_at=UTC_TIMESTAMP(3) WHERE singleton=1');
    const [held] = await data.query<(RowDataPacket & { licence_token: string })[]>('SELECT licence_token FROM installation');
    await revokeTitle(commercial, { titleId: free, operator: 'recette', reason: 'motif fictif' });
    // Nothing is instantaneous for an instance that has not connected yet.
    await mutate();
    assert.deepEqual(await renew(data, main.config, main.store), { stopped: 'revoked' });
    await assert.rejects(mutate(), /LICENCE_MUTATIONS_UNAVAILABLE/);
    await exportStillWorks();
    const now = Math.floor(Date.now() / 1000) - 7200;
    const expired = await signLease({ version: 3, environment: 'recette', iss: 'urn:nassij:licences:recette',
      aud: 'nassij-installation', sub: main.config.installationId, installationId: main.config.installationId,
      jti: randomUUID(), iat: now, nbf: now, exp: now + 3600, titleId: free, holderId: association.id,
      edition: 'essentiel', term: 'annual', titleUntil: now + 3600, softwareVersion: '0.1.0', domain: 'nouveau.example.dz',
      instanceKey: main.config.instanceKey!, generation: 9 }, privateKey, keyId);
    assert.ok(held[0]!.licence_token);
    await data.execute('UPDATE installation SET licence_token=?,released_at=NULL WHERE singleton=1', [expired]);
    await assert.rejects(mutate(), /LICENCE_MUTATIONS_UNAVAILABLE/);
  });

  await t.test('continuité : le registre exclut les titres révoqués et les installations remplacées', async () => {
    const exported = () => continuityExport(commercial);
    assert.deepEqual(await exported(), { excludedTitles: [], minimumGenerations: {} });
    await commercial.execute("UPDATE title SET term='perpetual',valid_until=NULL WHERE id=?", [free]);
    assert.deepEqual((await exported()).excludedTitles, [free]);
    await commercial.execute('UPDATE title SET revoked_at=NULL WHERE id=?', [free]);
    const [rows] = await commercial.execute<(RowDataPacket & { generation: number })[]>(
      'SELECT generation FROM title WHERE id=?', [free]);
    const current = rows[0]!.generation;
    assert.ok(current > 1);
    assert.deepEqual(await exported(), { excludedTitles: [], minimumGenerations: { [free]: current } });
    // Released without a successor: no installation signed for so far may come back.
    await commercial.execute("UPDATE activation SET state='released' WHERE title_id=? AND state='active'", [free]);
    assert.deepEqual((await exported()).minimumGenerations, { [free]: current + 1 });
  });

  await t.test('second facteur retiré par le titulaire : sessions fermées et compte refermé', async () => {
    const { password: secretText, code } = await other.proof();
    const fresh = await call('POST', '/api/v1/customer/session', { email: 'c@example.invalid', password: secretText, code });
    assert.equal(fresh.status, 200, JSON.stringify(fresh.body));
    await disableFactor(commercial, factorKey, other.id, { ...await other.proof(), session: fresh.body.token! });
    assert.equal((await call('GET', '/api/v1/customer', undefined, other.token)).body.error, 'LOGIN_DENIED');
    assert.equal((await call('GET', '/api/v1/customer', undefined, fresh.body.token)).body.error,
      'SECOND_FACTOR_ENROLMENT_REQUIRED');
  });

  await t.test('historique du client', async () => {
    const history = await call('GET', '/api/v1/customer', undefined, association.token);
    assert.equal(history.status, 200);
    assert.match(JSON.stringify(history.body), /club\.example\.dz.*nouveau\.example\.dz/);
  });
  await t.test('montée Gratuit vers Pro réelle sur le même domaine : carte et QR préservés', async () => {
    const holder = await customer('association', 'upgrade-cards@example.invalid');
    const freeTitle = (await holder.order('essentiel')).body.titleId!;
    const proOrder = (await holder.order('pro-annual')).body.orderId!;
    const proTitle = (await confirmPayment(commercial, {
      orderId: proOrder, reference: 'VIR-FICTIF-CARTES', operator: 'recette',
    })).titleId;
    const db = await database('upgrade_cards');
    await migrate(db, 'nassij', nassijMigrations);
    await seedRecetteProfiles(db, 'recette');
    const local = await instance('cartes-upgrade.example.dz','cartes-upgrade');
    local.config.identityKey = randomBytes(32);
    const app = await serve(db,local.config);
    const before = await activate(db,local.config,local.store,{server,licenceKey:await holder.key(freeTitle)});
    assert.ok('lease' in before);
    const setup = await app.inject({method:'POST',url:'/api/v1/installation',
      headers:{origin:local.config.origin,'x-nassij-setup':local.config.setupSecret},
      payload:{...baseInstallation,licence:before.lease}});
    assert.equal(setup.statusCode,201,setup.body);
    const h = harness(app,db,local.config);
    const actor = await h.actor('agent-upgrade-cartes');
    await h.mandate(actor.personId,'membership.manage');
    await h.mandate(actor.personId,'cards.access.manage');
    const cookie = await h.fixtureSession(actor.accountId);
    const person = await h.actor('adhesion-upgrade-cartes');
    const badgeCookie = await h.fixtureSession(person.accountId);
    await db.execute("INSERT INTO identity_membership (id,person_id,effective_from,reference) VALUES (?,?,UTC_TIMESTAMP(3),'RECETTE')",
      [randomUUID(),person.personId]);
    const made = await h.call('/api/v1/cards/commands','POST',{action:'issue',person:person.personId,end:'2099-12-31'},cookie);
    assert.equal(made.statusCode,200,made.body);
    const [[card]] = await db.execute<(RowDataPacket & {id:string})[]>(
      'SELECT id FROM member_card WHERE active_person=?',[person.personId]);
    const qr = '/cards/show/'+card!.id+'/qr.png';
    const previous = await h.call(qr,'GET',undefined,badgeCookie);
    assert.equal(previous.statusCode,200);
    const point = {action:'point.add',label:'Gymnase',zone:'Salle',starts:'07:00',ends:'22:00',scope:'members'};
    assert.equal((await h.call('/api/v1/cards/pro','POST',point,cookie)).statusCode,409);
    await release(db,local.config,local.store);
    const after = await activate(db,local.config,local.store,{server,licenceKey:await holder.key(proTitle)});
    assert.equal(after.installed,true);
    const context = await transaction(db,(connection) => requireMutationContext(connection,local.config));
    assert.equal(context.edition,'pro');
    const current = await h.call(qr,'GET',undefined,badgeCookie);
    assert.equal(current.statusCode,200);
    assert.deepEqual(current.rawPayload,previous.rawPayload);
    assert.equal((await h.call('/api/v1/cards/pro','POST',point,cookie)).statusCode,200);
  });
});
