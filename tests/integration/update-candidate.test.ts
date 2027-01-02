import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createWriteStream } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { createGzip } from 'node:zlib';
import { exportSPKI, generateKeyPair, importJWK, jwtVerify } from 'jose';
import { createConnection } from 'mysql2/promise';
import type { RowDataPacket } from 'mysql2/promise';
import { pack } from 'tar-stream';
import { activationStore } from '../../apps/nassij/src/activate.ts';
import { ensureInstanceKey, readInstanceKey } from '../../apps/nassij/src/instance.ts';
import { cacheUpdate, runningVersion } from '../../apps/nassij/src/update-availability.ts';
import { extractUpdateArchive } from '../../apps/nassij/src/update-archive.ts';
import { prepareUpdateCandidate } from '../../apps/nassij/src/update-candidate.ts';
import { saveCheckpoint } from '../../apps/nassij/src/update-checkpoint.ts';
import { readActiveDeployment, readPendingDeployment, setPendingDeployment } from '../../apps/nassij/src/update-deployment-state.ts';
import { cancelScheduledUpdate, scheduleUpdate, updateProgress } from '../../apps/nassij/src/update-plan.ts';
import { consolePage } from '../../apps/nassij/src/view.ts';
import { signUpdateManifest } from '../../packages/contracts/src/distribution-update-v1.ts';
import { migrate, openDatabase } from '../../packages/shared/src/database.ts';

const run = promisify(execFile);
const migrations = new URL('../../apps/nassij/migrations/', import.meta.url);
const compiled = fileURLToPath(new URL('../../dist/releases/nassij/', import.meta.url));

test('la préparation refuse les liens des archives, même à l’intérieur du paquet', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'nassij-update-archive-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const file = join(directory, 'recette.tar.gz');
  const archive = pack();
  const writing = pipeline(archive, createGzip(), createWriteStream(file));
  archive.entry({ name: 'packages/notice.txt', type: 'symlink', linkname: 'notice-originale.txt' });
  archive.finalize();
  await writing;
  const output = join(directory, 'extrait');
  await mkdir(output);
  await assert.rejects(extractUpdateArchive(file, 'vps', output, '1.1.1'), /UPDATE_ARCHIVE_TYPE_DENIED/);
  await assert.rejects(stat(join(output, 'packages', 'notice.txt')), { code: 'ENOENT' });
});

test('mise à jour sur base isolée depuis les archives compilées cPanel et VPS', { timeout: 120_000 }, async (t) => {
  const host = process.env.NASSIJ_TEST_DB_HOST ?? '127.0.0.1';
  const port = Number(process.env.NASSIJ_TEST_DB_PORT ?? 3306);
  const rootPassword = process.env.NASSIJ_TEST_DB_PASSWORD;
  assert.ok(rootPassword, 'données MariaDB de recette requises');
  const admin = await createConnection({ host, port, user: process.env.NASSIJ_TEST_DB_USER ?? 'root', password: rootPassword });
  const dispose: Array<() => Promise<unknown>> = [() => admin.end()];
  t.after(async () => {
    for (const step of dispose.reverse()) await step();
  });
  async function database() {
    const database = 'nassij_candidate_' + randomBytes(5).toString('hex');
    const user = 'candidate_' + randomBytes(5).toString('hex');
    const password = randomBytes(20).toString('hex');
    await admin.query('CREATE DATABASE `' + database + '` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
    await admin.query(`CREATE USER '${user}'@'%' IDENTIFIED BY ?`, [password]);
    await admin.query(`GRANT ALL ON \`${database}\`.* TO '${user}'@'%'`);
    const settings = { host, port, database, user, password };
    const pool = openDatabase(settings);
    dispose.push(async () => {
      await pool.end();
      await admin.query('DROP DATABASE `' + database + '`');
      await admin.query(`DROP USER '${user}'@'%'`);
    });
    return { pool, settings };
  }

  const directory = await mkdtemp(join(tmpdir(), 'nassij-update-candidate-'));
  dispose.push(() => rm(directory, { recursive: true, force: true }));
  const privateStorage = join(directory, 'private');
  await mkdir(privateStorage, { mode: 0o700 });
  const source = await database();
  const cpanel = await database();
  const vps = await database();
  const occupied = await database();
  await occupied.pool.query('CREATE TABLE donnees_existantes (id INT PRIMARY KEY)');
  await occupied.pool.query('INSERT INTO donnees_existantes VALUES (7)');
  await migrate(source.pool, 'nassij', migrations);
  const installationId = randomUUID();
  const licenceId = randomUUID();
  await source.pool.execute("INSERT INTO installation (singleton,id,mode,licence_id,licence_token) VALUES (1,?,'recette',?,'fictif')",
    [installationId, licenceId]);
  await source.pool.execute("INSERT INTO licence_history (id,installation_id,action) VALUES (?,?,'activated')", [licenceId, installationId]);
  const instance = await ensureInstanceKey(privateStorage);
  const activation = { activationId: randomUUID(), server: 'https://editeur.example.invalid' };
  await activationStore(privateStorage).write(activation);
  const passphrase = 'phrase de sauvegarde exclusivement fictive';
  const current = await runningVersion();
  assert.ok(current);
  const [major, minor, patch] = current.split('.').map(Number);
  const version = `${major}.${minor}.${patch! + 1}`;
  const point = await saveCheckpoint(source.pool, { privateStorage, installationId, version: current, passphrase, migrations,
    environment: { NASSIJ_INSTALLATION_ID: installationId, NASSIJ_PUBLIC_ORIGIN: 'https://club.example.invalid' } });
  const fixture = join(directory, 'compiled');
  await cp(compiled, fixture, { recursive: true, filter: (path) => basename(path) !== 'node_modules' });
  const manifest = join(fixture, 'package.json');
  await writeFile(manifest, JSON.stringify({ ...JSON.parse(await readFile(manifest, 'utf8')), version }));
  await writeFile(join(fixture, 'apps', 'nassij', 'migrations', '998-recette-update.sql'),
    "ALTER TABLE installation ADD COLUMN IF NOT EXISTS recette_migration VARCHAR(32);\n" +
    "UPDATE installation SET recette_migration='copie migree' WHERE singleton=1 AND EXISTS (SELECT 1 FROM reprise_recette);\n");

  const stageCpanel = join(privateStorage, 'updates', version + '-cpanel');
  const stageVps = join(privateStorage, 'updates', version + '-vps');
  await mkdir(stageCpanel, { recursive: true, mode: 0o700 });
  await mkdir(stageVps, { recursive: true, mode: 0o700 });
  const zipPath = join(stageCpanel, 'NASSIJ.zip');
  const tarPath = join(stageVps, 'NASSIJ.tar.gz');
  if (process.platform === 'win32') await run('tar', ['-a', '-cf', zipPath, '-C', fixture, '.']);
  else await run('zip', ['-qr', zipPath, '.'], { cwd: fixture });
  await run('tar', ['-czf', tarPath, '-C', fixture, '.']);
  const input = { sourceDatabase: source.settings.database, checkpoint: point.directory, passphrase, migrations };
  const { privateKey, publicKey } = await generateKeyPair('EdDSA');
  const keyId = 'recette-candidate';
  const config = { mode: 'recette' as const, privateStorage, installationId, origin: 'https://club.example.invalid',
    setupSecret: randomBytes(32).toString('base64url'), keys: new Map([[keyId, publicKey]]) };
  const digest = async (path: string) => {
    const bytes = await readFile(path);
    return { bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
  };
  const sign = async () => signUpdateManifest({ environment: 'recette', iss: 'urn:nassij:licences:recette',
    version, sourceMinimum: current, mariaDbMinimum: '10.11.0', iat: Math.floor(Date.now() / 1000),
    notes: { fr: 'Mise à jour fictive', ar: 'تحديث تجريبي' },
    files: { cpanel: await digest(zipPath), vps: await digest(tarPath) } }, privateKey, keyId);
  const token = await sign();
  await cacheUpdate(config, token);
  await assert.rejects(prepareUpdateCandidate(config, { ...input, target: source.settings, platform: 'cpanel' }),
    /UPDATE_SOURCE_DATABASE_FORBIDDEN/);
  await assert.rejects(prepareUpdateCandidate(config, { ...input, target: occupied.settings, platform: 'cpanel' }),
    /UPDATE_TARGET_NOT_EMPTY/);
  const [kept] = await occupied.pool.query<RowDataPacket[]>('SELECT id FROM donnees_existantes');
  assert.equal(kept[0]?.id, 7);

  const candidates = new Map<string, string>();
  for (const [platform, target] of [['cpanel', cpanel], ['vps', vps]] as const) {
    const candidate = () => prepareUpdateCandidate(config, { ...input, target: target.settings, platform });
    await assert.rejects(candidate(), { code: 'ER_NO_SUCH_TABLE' });
    const ready = join(privateStorage, 'update-candidates', version + '-' + platform + '-' + target.settings.database, 'candidate-ready');
    await assert.rejects(stat(ready), { code: 'ENOENT' });
    await target.pool.query('CREATE TABLE reprise_recette (id INT PRIMARY KEY)');
    await target.pool.query('INSERT INTO reprise_recette VALUES (1)');
    const completed = await candidate();
    candidates.set(platform, completed.directory);
    assert.equal(await readFile(ready, 'utf8'), version + '\n');
    assert.equal((await candidate()).directory, completed.directory);
    const [data] = await target.pool.query<RowDataPacket[]>('SELECT id,licence_id,recette_migration FROM installation');
    assert.deepEqual({ ...data[0] }, { id: installationId, licence_id: licenceId, recette_migration: 'copie migree' });
    const [audit] = await target.pool.query<RowDataPacket[]>("SELECT id FROM audit_event WHERE action LIKE 'update.restore.%'");
    assert.equal(audit.length, 1);
    const material = join(completed.directory, 'recovery', 'private');
    assert.equal((await readInstanceKey(material))?.thumbprint, instance.thumbprint);
    assert.deepEqual(await activationStore(material).read(), activation);
    const environment = JSON.parse(await readFile(join(completed.directory, 'recovery', 'configuration.json'), 'utf8'));
    assert.equal(environment.NASSIJ_PUBLIC_ORIGIN, config.origin);
  }
  const [untouched] = await source.pool.query<RowDataPacket[]>('SELECT * FROM installation');
  assert.equal(untouched[0]?.licence_id, licenceId);
  assert.equal(untouched[0]?.recette_migration, undefined);

  await t.test('redémarrage guidé : report tant que le service tourne, retour puis bascule',
    { skip: process.platform !== 'linux' }, async () => {
      const standby = await database();
      const home = directory;
      const candidate = candidates.get('cpanel')!;
      await symlink(join(compiled, 'node_modules'), join(candidate, 'app', 'node_modules'));
      const cfg = (target: typeof source.settings, storage: string) => ({
        NASSIJ_DB_HOST: target.host, NASSIJ_DB_PORT: String(target.port), NASSIJ_DB_NAME: target.database,
        NASSIJ_DB_USER: target.user, NASSIJ_DB_PASSWORD: target.password, NASSIJ_MODE: 'recette',
        NASSIJ_PUBLIC_ORIGIN: config.origin, NASSIJ_PRIVATE_STORAGE: storage, NASSIJ_INSTALLATION_ID: installationId,
        NASSIJ_SETUP_SECRET: randomBytes(32).toString('base64url'), NASSIJ_IDENTITY_KEY: randomBytes(32).toString('base64url'),
      });
      await writeFile(join(home, 'installation.json'), JSON.stringify(cfg(source.settings, privateStorage)), { mode: 0o600 });
      await writeFile(join(candidate, 'deployment-env.json'),
        JSON.stringify(cfg(occupied.settings, join(candidate, 'recovery', 'private'))), { mode: 0o600 });

      const reserve = createServer();
      reserve.listen(0, '127.0.0.1');
      await once(reserve, 'listening');
      const listen = (reserve.address() as { port: number }).port;
      await new Promise<void>((resolve) => reserve.close(() => resolve()));
      const uri = 'http://127.0.0.1:' + listen;
      const environment = { PATH: process.env.PATH, NASSIJ_INSTALL_HOME: home, NASSIJ_PORT: String(listen),
        NASSIJ_BACKUP_PASSPHRASE: passphrase,
        NASSIJ_LICENCE_PUBLIC_KEYS: JSON.stringify({ [keyId]: await exportSPKI(publicKey) }) };
      const launch = async (service: NodeJS.ProcessEnv = environment) => {
        const child = spawn(process.execPath, ['-e', "require('./app.cjs')"], { cwd: compiled, env: service });
        const ended = once(child, 'close');
        let output = '';
        child.stdout.on('data', (data: Buffer) => { output += data.toString(); });
        child.stderr.on('data', (data: Buffer) => { output += data.toString(); });
        const stop = async () => {
          if (child.exitCode !== null || child.signalCode !== null) return;
          child.kill();
          await ended;
        };
        dispose.push(stop);
        // A restarted process verifies every migration before answering: allow 30 seconds on a loaded runner.
        for (let i = 0; i < 300; i++) {
          if (await fetch(uri + '/health').then((res) => res.ok, () => false)) return { stop, ended, output: () => output };
          if (child.exitCode !== null) break;
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
        assert.fail(output || 'Processus compilé sans réponse de santé');
      };

      await setPendingDeployment(home, { directory: candidate, version, trying: false });
      const old = await launch();
      assert.match(old.output(), /retour à la version précédente/);
      assert.equal(await readActiveDeployment(home), undefined);
      assert.equal(await readPendingDeployment(home), undefined);
      const settings = join(home, 'standby.json');
      await writeFile(settings, JSON.stringify(standby.settings), { mode: 0o600 });
      const queue = () => run(process.execPath, ['apps/nassij/src/update.js', 'queue', 'cpanel', settings],
        { cwd: compiled, env: environment });
      await assert.rejects(queue(), /UPDATE_SERVICE_RUNNING/);
      await old.stop();

      const next = `${major}.${minor}.${patch! + 2}`;
      await writeFile(manifest, JSON.stringify({ ...JSON.parse(await readFile(manifest, 'utf8')), version: next }));
      await writeFile(join(fixture, 'apps', 'nassij', 'migrations', '998-recette-update.sql'),
        "ALTER TABLE installation ADD COLUMN IF NOT EXISTS recette_migration VARCHAR(32);\n" +
        "UPDATE installation SET recette_migration='bascule recetee' WHERE singleton=1;\n");
      const staged = join(privateStorage, 'updates', next + '-cpanel');
      await mkdir(staged, { recursive: true, mode: 0o700 });
      const newZip = join(staged, 'NASSIJ.zip');
      await run('zip', ['-qr', newZip, '.'], { cwd: fixture });
      const encrypted = await signUpdateManifest({
        environment: 'recette', iss: 'urn:nassij:licences:recette', iat: 1,
        version: next, sourceMinimum: current, mariaDbMinimum: '10.11.0',
        notes: { fr: 'Version de bascule fictive', ar: 'نسخة تجريبية' },
        files: { cpanel: await digest(newZip), vps: await digest(tarPath) },
      }, privateKey, keyId);
      let content = await readFile(newZip);
      let expectedArchive = { from: current, version: next, platform: 'cpanel' };
      const signingKey = await importJWK(instance.publicJwk, 'EdDSA');
      let offered = false;
      const publisher = createServer(async (request, response) => {
        try {
          assert.equal(request.url, '/api/v1/updates/archives');
          const chunks: Buffer[] = [];
          for await (const part of request) chunks.push(part as Buffer);
          const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          const { payload } = await jwtVerify(body.request, signingKey, { audience: 'update-download', algorithms: ['EdDSA'] });
          assert.equal(payload.activationId, activation.activationId);
          assert.deepEqual(payload['archive'], expectedArchive);
          if (offered) response.writeHead(200, { 'content-length': content.length }).end(content);
          else response.writeHead(404).end();
        } catch {
          response.writeHead(403).end();
        }
      });
      publisher.listen(0, '127.0.0.1');
      await once(publisher, 'listening');
      dispose.push(() => { publisher.closeAllConnections(); return new Promise<void>((resolve) => publisher.close(() => resolve())); });
      await activationStore(privateStorage).write({ ...activation, renewedAt: new Date().toISOString(),
        server: 'http://127.0.0.1:' + (publisher.address() as { port: number }).port });
      await cacheUpdate(config, encrypted);

      const env = { ...environment, ...cfg(source.settings, privateStorage) };
      const form = { platform: 'cpanel' as const, version: next, starts: '', confirmation: 'yes' as const,
        database: standby.settings.database, user: standby.settings.user, password: standby.settings.password };
      const operator = randomUUID();
      const schedule = () => scheduleUpdate(source.pool, config, env, operator, form);
      await assert.rejects(scheduleUpdate(source.pool, config, env, operator,
        { ...form, database: source.settings.database }), /UPDATE_SOURCE_DATABASE_FORBIDDEN/);
      await assert.rejects(scheduleUpdate(source.pool, config, env, operator,
        { ...form, database: occupied.settings.database, user: occupied.settings.user, password: occupied.settings.password }),
      /UPDATE_TARGET_NOT_EMPTY/);
      await schedule();
      await assert.rejects(schedule(), /UPDATE_ALREADY_IN_PROGRESS/);
      const planned = await updateProgress(home);
      assert.ok(planned?.plan);
      assert.equal(planned.plan.version, next);
      assert.doesNotMatch(JSON.stringify(planned), new RegExp(standby.settings.password));
      const fr = consolePage('fr', true, [], 'valid', undefined, undefined, undefined, planned);
      const ar = consolePage('ar', true, [], 'valid', undefined, undefined, undefined, planned);
      assert.match(fr, /arrêtez puis redémarrez.*cPanel/);
      assert.match(ar, /dir="rtl"/);
      assert.match(ar, /أوقفوا تطبيق/);
      await cancelScheduledUpdate(env, planned.plan.id);
      assert.equal(await updateProgress(home), undefined);

      await schedule();
      const refused = await launch();
      assert.match(refused.output(), /UPDATE_NOT_AVAILABLE/);
      assert.equal((await updateProgress(home))?.result?.outcome, 'failed');
      assert.equal(await readActiveDeployment(home), undefined);
      const [empty] = await standby.pool.query<RowDataPacket[]>('SHOW TABLES');
      assert.equal(empty.length, 0);
      await refused.stop();

      offered = true;
      await schedule();
      const switched = await launch();
      assert.equal((await updateProgress(home))?.result?.outcome, 'applied');
      assert.equal((await readActiveDeployment(home))?.version, next);
      assert.equal(await readPendingDeployment(home), undefined);
      const [applied] = await standby.pool.query<RowDataPacket[]>('SELECT id,licence_id,recette_migration FROM installation');
      assert.deepEqual({ ...applied[0] }, { id: installationId, licence_id: licenceId, recette_migration: 'bascule recetee' });
      const state = await run(process.execPath, ['--input-type=module', '-e',
        "import { scheduledEnvironment } from './apps/nassij/src/installation-config.js'; console.log((await scheduledEnvironment()).NASSIJ_DB_NAME)"],
      { cwd: compiled, env: environment });
      assert.equal(state.stdout.trim(), standby.settings.database);
      await standby.pool.execute("INSERT INTO audit_event (action) VALUES ('update.recette.apres-bascule')");
      await switched.stop();
      const restarted = await launch();
      assert.equal((await readActiveDeployment(home))?.version, next);
      await restarted.stop();
      const [after] = await standby.pool.query<RowDataPacket[]>(
        "SELECT id FROM audit_event WHERE action='update.recette.apres-bascule'");
      assert.equal(after.length, 1);

      // A second upgrade runs from the active program, even though the launcher still belongs to the first version.
      const active = await readActiveDeployment(home);
      assert.ok(active);
      const vpsConfig = { ...config, privateStorage: join(active.directory, 'recovery', 'private') };
      const vpsEnvironment = { ...environment, NASSIJ_SYSTEMD_GUIDED: '1' };
      const vpsStandby = await database();
      const final = `${major}.${minor}.${patch! + 3}`;
      await writeFile(manifest, JSON.stringify({ ...JSON.parse(await readFile(manifest, 'utf8')), version: final }));
      await writeFile(join(fixture, 'apps', 'nassij', 'migrations', '999-recette-bascule.sql'),
        "UPDATE installation SET recette_migration='deuxieme bascule' WHERE singleton=1;\n");
      const vpsStage = join(vpsConfig.privateStorage, 'updates', final + '-vps');
      await mkdir(vpsStage, { recursive: true, mode: 0o700 });
      const newTar = join(vpsStage, 'NASSIJ.tar.gz');
      await run('tar', ['-czf', newTar, '-C', fixture, '.']);
      const vpsManifest = await signUpdateManifest({
        environment: 'recette', iss: 'urn:nassij:licences:recette', iat: 1,
        version: final, sourceMinimum: next, mariaDbMinimum: '10.11.0', notes: { fr: 'Mise à jour VPS', ar: 'تحديث الخادم' },
        files: { cpanel: await digest(newZip), vps: await digest(newTar) },
      }, privateKey, keyId);
      const fromActive = (name: string) => pathToFileURL(join(active.directory, 'app', 'apps', 'nassij', 'src', name + '.js')).href;
      const vpsCache = await import(fromActive('update-availability')) as typeof import('../../apps/nassij/src/update-availability.ts');
      const vpsSchedule = await import(fromActive('update-plan')) as typeof import('../../apps/nassij/src/update-plan.ts');
      await vpsCache.cacheUpdate(vpsConfig, vpsManifest);
      expectedArchive = { from: next, version: final, platform: 'vps' };
      content = await readFile(newTar);
      const service = await launch(vpsEnvironment);
      await vpsSchedule.scheduleUpdate(standby.pool, vpsConfig, { ...vpsEnvironment, ...cfg(standby.settings, vpsConfig.privateStorage) },
        operator, { ...form, platform: 'vps', version: final,
          database: vpsStandby.settings.database, user: vpsStandby.settings.user, password: vpsStandby.settings.password });
      const deadline = AbortSignal.timeout(30_000);
      await Promise.race([service.ended, once(deadline, 'abort').then(() => assert.fail('Redémarrage VPS non demandé'))]);
      const updated = await launch(vpsEnvironment);
      assert.equal((await readActiveDeployment(home))?.version, final);
      assert.equal((await updateProgress(home))?.result?.outcome, 'applied');
      const [renewed] = await vpsStandby.pool.query<RowDataPacket[]>('SELECT id,licence_id,recette_migration FROM installation');
      assert.deepEqual({ ...renewed[0] }, { id: installationId, licence_id: licenceId, recette_migration: 'deuxieme bascule' });
      const [preserved] = await vpsStandby.pool.query<RowDataPacket[]>(
        "SELECT id FROM audit_event WHERE action='update.recette.apres-bascule'");
      assert.equal(preserved.length, 1);
      await updated.stop();
    });
});
