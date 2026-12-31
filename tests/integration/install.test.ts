// The delivered package, installed as on a host: preflight, migrations, then start through the Passenger entry file.
// Needs `npm run build` and the production dependencies of dist/releases/nassij (as the other release test does).
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { createHash, generateKeyPairSync, randomBytes, randomUUID } from 'node:crypto';
import { appendFile, mkdir, mkdtemp, readdir, readFile, rm, stat, symlink } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createConnection } from 'mysql2/promise';
import type { RowDataPacket } from 'mysql2/promise';
import { SMTPServer } from 'smtp-server';
import { seedRecetteProfiles } from '../../apps/nassij/src/recette-profiles.ts';
import { openDatabase } from '../../packages/shared/src/database.ts';

const run = promisify(execFile);
const project = fileURLToPath(new URL('../../', import.meta.url));

test('paquet livré : contrôle préalable, migrations et démarrage par le fichier d’entrée', { timeout: 240_000 }, async (t) => {
  const host = process.env.NASSIJ_TEST_DB_HOST ?? '127.0.0.1';
  const port = Number(process.env.NASSIJ_TEST_DB_PORT ?? 3306);
  const rootPassword = process.env.NASSIJ_TEST_DB_PASSWORD;
  assert.ok(rootPassword, 'NASSIJ_TEST_DB_PASSWORD is required for the dedicated test server');
  const admin = await createConnection({ host, port, user: process.env.NASSIJ_TEST_DB_USER ?? 'root', password: rootPassword });
  const name = 'nassij_install_' + randomBytes(5).toString('hex');
  const user = name.slice(7);
  const password = randomBytes(24).toString('hex');
  await admin.query('CREATE DATABASE `' + name + '` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
  await admin.query(`CREATE USER '${user}'@'%' IDENTIFIED BY ?`, [password]);
  await admin.query('GRANT ALL ON `' + name + "`.* TO '" + user + "'@'%'");
  const folder = await mkdtemp(join(tmpdir(), 'nassij-package-test-'));
  t.after(async () => {
    await admin.query('DROP DATABASE IF EXISTS `' + name + '`');
    await admin.query('DROP DATABASE IF EXISTS `' + name + '_l`');
    await admin.query('DROP DATABASE IF EXISTS `' + name + '_web`');
    await admin.query(`DROP USER IF EXISTS '${user}'@'%'`);
    await admin.end();
    await rm(folder, { recursive: true, force: true });
  });

  // Two builds of the same sources give the same archive, so its published digest can be checked by anyone.
  const build = async (into: string) => {
    await run(process.execPath, ['scripts/package.mjs', into], { cwd: project });
    const files = (await readdir(into)).filter((file) => file.endsWith('.tar.gz')).sort();
    return Promise.all(files.map(async (file) =>
      [file, createHash('sha256').update(await readFile(join(into, file))).digest('hex')] as const));
  };
  const first = await build(join(folder, 'a'));
  assert.deepEqual(first.map(([file]) => file), ['nassij-1.1.0.tar.gz', 'nassij-licences-1.1.0.tar.gz']);
  assert.deepEqual(await build(join(folder, 'b')), first);

  const app = join(folder, 'app');
  await mkdir(app);
  await run('tar', ['-xzf', join(folder, 'a', 'nassij-1.1.0.tar.gz'), '-C', app]);
  const entries = await readdir(app);
  for (const expected of ['app.cjs', 'apps', 'packages', 'package.json', 'package-lock.json', 'deploy']) {
    assert.ok(entries.includes(expected), expected);
  }
  assert.ok(!entries.includes('node_modules'));
  await symlink(join(project, 'dist/releases/nassij/node_modules'), join(app, 'node_modules'));

  const envFile = join(folder, 'nassij.env');
  // Reserve each port with the OS until immediately before its server starts.
  // An adjacent port is not guaranteed to be free, particularly when Node runs
  // the independent integration suites concurrently.
  const reservePort = async () => {
    const listener = createServer();
    const ready = once(listener, 'listening');
    listener.listen(0, '127.0.0.1');
    await ready;
    const port = (listener.address() as { port: number }).port;
    const release = async () => {
      if (listener.listening) await new Promise<void>((resolve,reject) => listener.close(error=>error?reject(error):resolve()));
    };
    t.after(release);
    return {port,release};
  };
  const appPortLease = await reservePort();
  const appPort = appPortLease.port;
  const origin = 'http://127.0.0.1:' + appPort;
  const environment = { PATH: process.env.PATH, NASSIJ_ENV_FILE: envFile };
  await run(process.execPath, ['apps/nassij/src/install.js', 'prepare', envFile, join(folder, 'private'), 'https://club.example.dz'],
    { cwd: app, env: environment });
  // Recette values replace the production ones for this run; later lines win.
  const { publicKey } = generateKeyPairSync('ed25519', { publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
  await appendFile(envFile, ['NASSIJ_MODE=recette', 'NASSIJ_PUBLIC_ORIGIN=' + origin, 'NASSIJ_DB_HOST=' + host,
    'NASSIJ_DB_PORT=' + port, 'NASSIJ_DB_NAME=' + name, 'NASSIJ_DB_USER=' + user, 'NASSIJ_DB_PASSWORD=' + password,
    'NASSIJ_PORT=' + appPort,
    "NASSIJ_LICENCE_PUBLIC_KEYS='" + JSON.stringify({ 'recette-install': publicKey }) + "'", ''].join('\n'));

  const check = () => run(process.execPath, ['apps/nassij/src/install.js', 'check'], { cwd: app, env: environment })
    .then((done) => ({ status: 0, output: done.stdout + done.stderr }),
      (failed: { code: number; stdout: string; stderr: string }) => ({ status: failed.code, output: failed.stdout + failed.stderr }));
  const before = await check();
  assert.equal(before.status, 1, before.output);
  assert.match(before.output, /ÉCHEC\s+migrations\s+MIGRATIONS_REQUIRED/);
  assert.ok(!before.output.includes(password));
  await run(process.execPath, ['--env-file=' + envFile, 'apps/nassij/src/migrate.js'], { cwd: app, env: { PATH: process.env.PATH } });
  const after = await check();
  assert.equal(after.status, 0, after.output);
  assert.match(after.output, /OK\s+migrations/);
  assert.doesNotMatch(after.output, /ÉCHEC/);

  // The delivered commands back the instance up and restore it, while nothing is installed in it yet.
  const save = join(folder, 'instance.nsb');
  const backup = (command: string) => run(process.execPath, ['--env-file=' + envFile, 'apps/nassij/src/backup.js', command, save],
    { cwd: app, env: { PATH: process.env.PATH, NASSIJ_BACKUP_PASSPHRASE: 'phrase fictive de sauvegarde' } });
  assert.match((await backup('save')).stdout, /Sauvegarde écrite/);
  assert.match((await backup('restore')).stdout, /Restauration terminée/);
  assert.equal((await check()).status, 0);

  // The three recette distributions carry the notice and the commit, and are as reproducible as the archives.
  const named = async (into: string) => (await readFile(join(into, 'distributions', 'SHA256SUMS.txt'), 'utf8'));
  const sums = await named(join(folder, 'a'));
  assert.equal(await named(join(folder, 'b')), sums);
  assert.deepEqual(sums.trim().split('\n').map((line) => line.split('  ')[1]),
    ['NASSIJ-License-Server.zip', 'NASSIJ-VPS.tar.gz', 'NASSIJ-cPanel.zip']);
  const licences = join(folder, 'licences');
  await run('unzip', ['-q', join(folder, 'a', 'distributions', 'NASSIJ-License-Server.zip'), '-d', licences]);
  const delivered = await readdir(licences);
  for (const expected of ['app.cjs', 'apps', 'NOTICE-RECETTE.md', 'VERSION.txt']) assert.ok(delivered.includes(expected), expected);

  // The recette licence server generates its own keys, under a sub-directory; an instance trusts only the public half.
  await symlink(join(project, 'dist/releases/licence-server/node_modules'), join(licences, 'node_modules'));
  const licenceEnv = join(folder, 'licence-config', 'licences.env');
  const licenceName = name + '_l';
  await admin.query('CREATE DATABASE `' + licenceName + '` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
  await admin.query('GRANT ALL ON `' + licenceName + "`.* TO '" + user + "'@'%'");
  const licenceRun = (args: string[]) => run(process.execPath, args, { cwd: licences, env: { PATH: process.env.PATH } });
  const prepare = ['apps/licence-server/src/install.js', 'prepare', licenceEnv, join(folder, 'licence-private'),
    'https://editeur.example.dz/nassij'];
  await licenceRun(prepare);
  await assert.rejects(licenceRun(prepare), /ALREADY_PREPARED/);
  const licencePortLease = await reservePort();
  const licencePort = licencePortLease.port;
  assert.notEqual(licencePort, appPort);
  await appendFile(licenceEnv, ['LICENCE_DB_HOST=' + host, 'LICENCE_DB_PORT=' + port, 'LICENCE_DB_NAME=' + licenceName,
    'LICENCE_DB_USER=' + user, 'LICENCE_DB_PASSWORD=' + password, 'LICENCE_PORT=' + licencePort, ''].join('\n'));
  await licenceRun(['--env-file=' + licenceEnv, 'apps/licence-server/src/migrate.js']);
  await licencePortLease.release();
  const licenceServer = spawn(process.execPath, ['-e', "require('./app.cjs')"],
    { cwd: licences, env: { PATH: process.env.PATH, NASSIJ_ENV_FILE: licenceEnv } });
  let licenceLog = '';
  licenceServer.stdout.on('data',(chunk: Buffer) => { licenceLog += chunk.toString(); });
  licenceServer.stderr.on('data',(chunk: Buffer) => { licenceLog += chunk.toString(); });
  t.after(async () => {
    if (licenceServer.exitCode !== null || licenceServer.signalCode !== null) return;
    const closed = once(licenceServer, 'close');
    licenceServer.kill();
    await closed;
  });
  const answers = async (url: string) => {
    for (let attempt = 0; attempt < 100; attempt++) {
      const status = await fetch(url).then((response) => response.status, () => 0);
      if (status || licenceServer.exitCode !== null || licenceServer.signalCode !== null) return status;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    return 0;
  };
  assert.equal(await answers('http://127.0.0.1:' + licencePort + '/nassij/health'), 200,
    'Licence server exit: '+String(licenceServer.exitCode)+' / '+String(licenceServer.signalCode)+'\n'+licenceLog);

  const instanceEnv = join(folder, 'recette.env');
  await run(process.execPath, ['apps/nassij/src/install.js', 'prepare', instanceEnv, join(folder, 'recette-private'),
    'https://club.example.dz', join(folder, 'licence-config', 'licence-recette-publique.json'),
    'https://editeur.example.dz/nassij'], { cwd: app, env: { PATH: process.env.PATH } });
  const written = await readFile(instanceEnv, 'utf8');
  assert.match(written, /^NASSIJ_MODE=recette$/m);
  assert.match(written, /^NASSIJ_LICENCE_PUBLIC_KEYS='\{"recette-/m);
  assert.doesNotMatch(written, /PRIVATE KEY/);

  // Without the fictive profiles a recette instance cannot be set up; they are refused outside recette.
  const profiles = () => run(process.execPath, ['apps/nassij/src/install.js', 'recette-profiles'], { cwd: app, env: environment });
  await profiles();
  await assert.rejects(run(process.execPath, ['apps/nassij/src/install.js', 'recette-profiles'],
    { cwd: app, env: { PATH: process.env.PATH, NASSIJ_MODE: 'production' } }), /RECETTE_REQUIRED/);

  // Passenger loads the entry file with require(); it must start from that.
  await appPortLease.release();
  const server = spawn(process.execPath, ['-e', "require('./app.cjs')"], { cwd: app, env: environment });
  let log = '';
  server.stdout.on('data', (chunk: Buffer) => { log += chunk.toString(); });
  server.stderr.on('data', (chunk: Buffer) => { log += chunk.toString(); });
  t.after(async () => {
    if (server.exitCode !== null || server.signalCode !== null) return;
    const closed = once(server, 'close');
    server.kill();
    await closed;
  });
  let status = 0;
  for (let attempt = 0; attempt < 100 && status !== 200; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    status = await fetch(origin + '/health').then((response) => response.status, () => 0);
  }
  assert.equal(status, 200, log);
  assert.match((await run(process.execPath, ['--env-file=' + envFile, 'apps/nassij/src/licence.js', 'renew-due'],
    { cwd: app, env: { PATH: process.env.PATH } })).stdout, /not-activated/);

  await t.test('ZIP cPanel : reprise guidée et avis planifiés avec Passenger arrêté', async () => {
    const root = join(folder, 'cpanel');
    const home = join(folder, 'cpanel-private');
    await mkdir(home, { mode: 0o700 });
    await run('unzip', ['-q', join(folder, 'a', 'distributions', 'NASSIJ-cPanel.zip'), '-d', root]);
    assert.doesNotMatch((await run('unzip', ['-Z1', join(folder, 'a', 'distributions', 'NASSIJ-cPanel.zip')])).stdout,
      /(?:^|\/)\.env(?:\.|$)|\.js\.map$|\.ts$|installation\.json$/m);
    const dependencies = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
    assert.equal(dependencies.devDependencies, undefined);
    await symlink(join(project, 'dist/releases/nassij/node_modules'), join(root, 'node_modules'));
    const webDatabase = name + '_web';
    await admin.query('CREATE DATABASE `' + webDatabase + '` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
    await admin.query('GRANT ALL ON `' + webDatabase + "`.* TO '" + user + "'@'%'");
    const portLease = await reservePort();
    const relayPort = await reservePort();
    const smtpSecret = randomBytes(24).toString('hex');
    const relayCert = join(folder, 'localhost-smtp.crt');
    const relayKey = join(folder, 'localhost-smtp.key');
    await run('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=localhost',
      '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1', '-out', relayCert, '-keyout', relayKey]);
    let authentications = 0;
    const messages: string[] = [];
    const senders: string[] = [];
    const relay = new SMTPServer({
      secure: false, hideSTARTTLS: false, allowInsecureAuth: false, name: 'localhost',
      cert: await readFile(relayCert), key: await readFile(relayKey),
      onAuth(auth, session, done) {
        authentications++;
        if (!session.secure || auth.username !== 'recette-smtp' || auth.password !== smtpSecret) return done(new Error('Refus fictif'));
        done(null, { user: 'recette-smtp' });
      },
      onRcptTo(address, _session, done) {
        if (address.address === 'refuse@example.invalid') {
          return done(Object.assign(new Error('Refus fictif'), { responseCode: 550 }));
        }
        done();
      },
      onMailFrom(address, _session, done) {
        senders.push(address.address);
        done();
      },
      onData(stream, _session, done) {
        const chunks: Buffer[] = [];
        stream.on('data', (chunk: Buffer) => chunks.push(chunk));
        stream.on('end', () => { messages.push(Buffer.concat(chunks).toString('utf8')); done(); });
      },
    });
    await relayPort.release();
    await new Promise<void>((resolve, reject) => { relay.once('error', reject); relay.listen(relayPort.port, '127.0.0.1', resolve); });
    t.after(() => new Promise<void>((resolve) => relay.close(resolve)));
    const url = 'http://127.0.0.1:' + portLease.port;
    const env = { PATH: process.env.PATH, NASSIJ_INSTALL_HOME: home, NASSIJ_MODE: 'recette', NASSIJ_PUBLIC_ORIGIN: url,
      NASSIJ_PORT: String(portLease.port), NASSIJ_DB_HOST: host, NASSIJ_DB_PORT: String(port),
      NASSIJ_LICENCE_SERVER: 'https://editeur.example.invalid',
      NODE_EXTRA_CA_CERTS: relayCert,
      NASSIJ_LICENCE_PUBLIC_KEYS: JSON.stringify({ 'recette-install': publicKey }) };
    const launch = () => {
      const child = spawn(process.execPath, ['-e', "require('./app.cjs')"], { cwd: root, env });
      let startup = '';
      child.stdout.on('data', (chunk: Buffer) => { startup += chunk.toString(); });
      child.stderr.on('data', (chunk: Buffer) => { startup += chunk.toString(); });
      const stop = async () => {
        if (child.exitCode !== null || child.signalCode !== null) return;
        const ended = once(child, 'close');
        child.kill();
        await ended;
      };
      t.after(stop);
      const expectHealth = async (expected: number) => {
        for (let attempt = 0; attempt < 100; attempt++) {
          const status = await fetch(url + '/health').then((answer) => answer.status, () => undefined);
          if (status !== undefined) return assert.equal(status, expected, startup);
          if (child.exitCode !== null) break;
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
        assert.fail(startup || 'Serveur cPanel indisponible');
      };
      return { stop, expectHealth, startup: () => startup };
    };
    await portLease.release();
    const initial = launch();
    await initial.expectHealth(503);
    const access = join(home, 'acces-installation.txt');
    const code = (await readFile(access, 'utf8')).trim();
    assert.match(code, /^[A-Za-z0-9_-]{43}$/);
    assert.equal((await stat(access)).mode & 0o777, 0o600);
    const instructions = await fetch(url + '/install?lang=ar').then((answer) => answer.text());
    assert.match(instructions, /dir="rtl"/);
    assert.match(instructions, /رمز الوصول/);
    assert.ok(!instructions.includes(code));
    const post = (body: Record<string, string>, from = url) =>
      fetch(url + '/install', { method: 'POST', headers: { origin: from }, body: new URLSearchParams(body) });
    const login = { code, database: webDatabase, user, password, smtpHost: 'localhost', smtpPort: String(relayPort.port),
      smtpSecurity: 'starttls', smtpUser: 'recette-smtp', smtpPassword: smtpSecret, smtpFrom: 'recette@example.invalid' };
    assert.equal((await post(login, 'https://autre.example.invalid')).status, 403);
    assert.equal((await post({ ...login, code: 'incorrect' })).status, 403);
    const occupied = await post({ ...login, database: name });
    assert.equal(occupied.status, 409);
    assert.match(await occupied.text(), /base dédiée et vide/);
    assert.equal(authentications, 0);
    const invalidMail = await post({ ...login, smtpPassword: 'erreur de recette' });
    assert.equal(invalidMail.status, 422);
    assert.match(await invalidMail.text(), /Vérifiez le serveur SMTP/);
    assert.equal(authentications, 1);
    const prepared = await post(login);
    assert.equal(prepared.status, 200);
    const pageBody = await prepared.text();
    assert.match(pageBody, /Redémarrez l’application Node.js/);
    assert.ok(![password, code, smtpSecret].some((secret) => pageBody.includes(secret) || initial.startup().includes(secret)));
    assert.equal(authentications, 2);
    assert.deepEqual(messages, []);
    const configured = join(home, 'installation.json');
    const privateState = await readFile(configured, 'utf8');
    assert.equal((await stat(configured)).mode & 0o777, 0o600);
    // Simulate an interruption after migrations but before the durable configuration is published.
    await rm(configured);
    const resumed = await post({ code });
    assert.equal(resumed.status, 200);
    assert.equal(await readFile(configured, 'utf8'), privateState);
    await initial.stop();
    const ready = launch();
    await ready.expectHealth(200);
    const wizard = await fetch(url + '/install?lang=fr').then((answer) => answer.text());
    assert.match(wizard, /id="setup-wizard"/);
    assert.match(wizard, /Clé de licence/);
    assert.ok(!wizard.includes(password) && !wizard.includes(code));
    assert.match(wizard, /Envoi des courriels configuré/);
    await ready.stop();
    await assert.rejects(fetch(url + '/health'));
    const cron = { cwd: root, env: { PATH: process.env.PATH, NASSIJ_INSTALL_HOME: home, NODE_EXTRA_CA_CERTS: relayCert } };
    assert.match((await run(process.execPath, ['apps/nassij/src/licence.js', 'renew-due'], cron)).stdout, /not-activated/);
    await assert.rejects(run(process.execPath, ['apps/nassij/src/licence.js', 'renew-due'],
      { ...cron, env: { ...cron.env, NASSIJ_ENV_FILE: envFile } }), /INSTALLATION_CONFIGURATION_SOURCE_CONFLICT/);
    const sent = await run(process.execPath, ['--input-type=module', '-e', `
      import { scheduledEnvironment } from './apps/nassij/src/installation-config.js';
      import { deliverSmtp, smtpConfig } from './apps/nassij/src/communication/smtp.js';
      const settings = await scheduledEnvironment();
      const mail = smtpConfig(settings);
      console.log(await deliverSmtp(mail, 'destinataire@example.invalid', 'Avis fictif', 'Texte de recette.'));
      console.log(await deliverSmtp(mail, 'refuse@example.invalid', 'Avis fictif', 'Texte de recette.'));
    `], cron);
    assert.equal(sent.stdout.trim().replace(/\r\n/g, '\n'), 'accepted\nfailed');
    assert.equal(messages.length, 1);
    assert.match(messages[0]!, /Texte de recette/);

    const queue = openDatabase({ host, port, database: webDatabase, user, password });
    try {
      await seedRecetteProfiles(queue, 'recette');
      const [profiles] = await queue.query<RowDataPacket[]>(
        "SELECT profile_code,version FROM profile_version WHERE qualification='fixture' ORDER BY profile_code,version LIMIT 1");
      const installation = JSON.parse(privateState).NASSIJ_INSTALLATION_ID;
      const organisation = randomUUID();
      const account = randomUUID();
      await queue.execute("INSERT INTO installation (singleton,id,mode,licence_id,licence_token) VALUES (1,?,'recette',?,'recette')",
        [installation, randomUUID()]);
      await queue.execute(`INSERT INTO organisation (id,installation_id,profile_code,profile_version,statutory_object,object_category,territory)
        VALUES (?,?,?,?,'Objet fictif','culture','commune')`, [organisation, installation, profiles[0]?.profile_code, profiles[0]?.version]);
      await queue.execute("INSERT INTO administrative_identity (organisation_id,legal_name,seat,registration_ref) VALUES (?,'Association fictive','Siège fictif','F-1')", [organisation]);
      await queue.execute(`INSERT INTO account (id,installation_id,display_name,email,password_hash,role)
        VALUES (?,?,'Compte fictif','destinataire@example.invalid','recette','technical-admin')`, [account, installation]);
      const due = randomUUID();
      const interrupted = randomUUID();
      for (const message of [due, interrupted]) {
        await queue.execute(`INSERT INTO communication_message (id,organisation_id,subject_fr,body_fr,audience,unreached,account_id)
          VALUES (?,?,'Titre interne de recette','Texte interne de recette','members',0,?)`, [message, organisation, account]);
        await queue.execute(`INSERT INTO communication_delivery (message_id,account_id,mail_state,claimed_at)
          VALUES (?,?,'queued',IF(?,UTC_TIMESTAMP(3)-INTERVAL 6 MINUTE,NULL))`, [message, account, message === interrupted]);
      }
      const dispatch = () => run(process.execPath, ['apps/nassij/src/communication/operate.js'], cron);
      const concurrent = await Promise.all([dispatch(), dispatch()]);
      assert.deepEqual(concurrent.map(({ stdout }) => stdout.trim().slice(-1)).sort(), ['0', '1']);
      assert.match((await dispatch()).stdout, / : 0\s*$/);
      assert.equal(messages.length, 2);
      assert.equal(senders.at(-1), 'recette@example.invalid');
      assert.match(messages[1]!, /notifications/);
      assert.doesNotMatch(messages[1]!, /interne de recette/);
      const [states] = await queue.query<RowDataPacket[]>('SELECT message_id,mail_state,sent_at FROM communication_delivery');
      const deliveries = new Map(states.map((row) => [row.message_id, row]));
      assert.equal(deliveries.get(due)?.mail_state, 'sent');
      assert.ok(deliveries.get(due)?.sent_at);
      assert.equal(deliveries.get(interrupted)?.mail_state, 'uncertain');
      assert.equal(deliveries.get(interrupted)?.sent_at, null);
    } finally {
      await queue.end();
    }
  });
});
