import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createGzip } from 'node:zlib';
import { generateKeyPair } from 'jose';
import { createConnection } from 'mysql2/promise';
import type { RowDataPacket } from 'mysql2/promise';
import { pack } from 'tar-stream';
import { activationStore } from '../../apps/nassij/src/activate.ts';
import { ensureInstanceKey, readInstanceKey } from '../../apps/nassij/src/instance.ts';
import { cacheUpdate, runningVersion } from '../../apps/nassij/src/update-availability.ts';
import { extractUpdateArchive } from '../../apps/nassij/src/update-archive.ts';
import { prepareUpdateCandidate } from '../../apps/nassij/src/update-candidate.ts';
import { saveCheckpoint } from '../../apps/nassij/src/update-checkpoint.ts';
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
  await writeFile(join(fixture, 'apps', 'nassij', 'migrations', '999-recette-update.sql'),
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

  for (const [platform, target] of [['cpanel', cpanel], ['vps', vps]] as const) {
    const candidate = () => prepareUpdateCandidate(config, { ...input, target: target.settings, platform });
    await assert.rejects(candidate(), { code: 'ER_NO_SUCH_TABLE' });
    const ready = join(privateStorage, 'update-candidates', version + '-' + platform + '-' + target.settings.database, 'candidate-ready');
    await assert.rejects(stat(ready), { code: 'ENOENT' });
    await target.pool.query('CREATE TABLE reprise_recette (id INT PRIMARY KEY)');
    await target.pool.query('INSERT INTO reprise_recette VALUES (1)');
    const completed = await candidate();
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
});
