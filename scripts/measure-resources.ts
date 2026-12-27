// Measures the built releases on a test MariaDB: size, startup, memory, concurrency, migration, backup and restore.
// Fictive data only. Run after `npm run build` and `npm ci --omit=dev` in each release. Needs NASSIJ_TEST_DB_PASSWORD.
import { execFileSync, spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { exportPKCS8, exportSPKI, generateKeyPair } from 'jose';
import { createConnection } from 'mysql2/promise';
import { signLicenceV2 } from '../packages/contracts/src/licence-v2.ts';
import { openDatabase } from '../packages/shared/src/database.ts';
import { baseInstallation } from '../tests/scenarios.ts';
import { seedRecetteProfiles } from '../apps/nassij/src/recette-profiles.ts';

const releases = fileURLToPath(new URL('../dist/releases/', import.meta.url));
const host = process.env.NASSIJ_TEST_DB_HOST ?? '127.0.0.1';
const port = Number(process.env.NASSIJ_TEST_DB_PORT ?? 3306);
const rootPassword = process.env.NASSIJ_TEST_DB_PASSWORD;
if (!rootPassword) throw new Error('NASSIJ_TEST_DB_PASSWORD_REQUIRED');
// The CPU the server is pinned to, to approach a one-core plan; the load generator keeps the others.
const cpu = process.env.MEASURE_CPU ?? '0';
const container = process.env.MEASURE_DB_CONTAINER ?? 'nassij-ci-db';

const admin = await createConnection({ host, port, user: 'root', password: rootPassword });
const storage = await mkdtemp(join(tmpdir(), 'nassij-measure-'));
const suffix = randomBytes(4).toString('hex');
const databases: string[] = [];
const running: ChildProcess[] = [];
const report: Record<string, unknown> = { node: process.version, pinnedCpu: cpu };

async function database(label: string) {
  const name = 'measure_' + suffix + '_' + label;
  const password = randomBytes(24).toString('hex');
  await admin.query('CREATE DATABASE `' + name + '` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
  await admin.query(`CREATE USER '${name.slice(8)}'@'%' IDENTIFIED BY ?`, [password]);
  await admin.query('GRANT ALL ON `' + name + "`.* TO '" + name.slice(8) + "'@'%'");
  databases.push(name);
  return { name, user: name.slice(8), password };
}
const size = (path: string) => Number(execFileSync('du', ['-sb', path]).toString().split('\t')[0]);
const megabytes = (bytes: number) => Math.round(bytes / 1024 / 1024 * 10) / 10;
async function memory(pid: number) {
  const status = await readFile('/proc/' + pid + '/status', 'utf8');
  const value = (name: string) => Math.round(Number(new RegExp(name + ':\\s+(\\d+)').exec(status)![1]) / 1024);
  return { rssMb: value('VmRSS'), peakMb: value('VmHWM') };
}
async function cpuSeconds(pid: number) {
  const fields = (await readFile('/proc/' + pid + '/stat', 'utf8')).split(') ')[1]!.split(' ');
  return (Number(fields[11]) + Number(fields[12])) / 100;
}
async function start(release: string, environment: Record<string, string>, url: string) {
  const began = performance.now();
  const child = spawn('taskset', ['-c', cpu, process.execPath, 'apps/' + release + '/src/main.js'],
    { cwd: join(releases, release), env: { PATH: process.env.PATH!, ...environment }, stdio: ['ignore', 'ignore', 'inherit'] });
  running.push(child);
  while (!await fetch(url + '/health').then((response) => response.ok, () => false)) {
    if (child.exitCode !== null || performance.now() - began > 30_000) throw new Error('START_FAILED ' + release);
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  return { child, startupMs: Math.round(performance.now() - began) };
}
function migrate(release: string, environment: Record<string, string>) {
  const began = performance.now();
  execFileSync(process.execPath, ['apps/' + release + '/src/migrate.js'],
    { cwd: join(releases, release), env: { PATH: process.env.PATH!, ...environment }, stdio: 'ignore' });
  return Math.round(performance.now() - began);
}
async function load(pid: number, concurrency: number, request: () => Promise<Response>, seconds = 10) {
  const times: number[] = [];
  let failures = 0;
  const before = await cpuSeconds(pid);
  const end = Date.now() + seconds * 1000;
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (Date.now() < end) {
      const began = performance.now();
      const response = await request().catch(() => undefined);
      await response?.arrayBuffer();
      if (!response || response.status >= 400) failures++;
      times.push(performance.now() - began);
    }
  }));
  times.sort((a, b) => a - b);
  const at = (share: number) => Math.round(times[Math.floor((times.length - 1) * share)]!);
  return { concurrency, requestsPerSecond: Math.round(times.length / seconds), p50Ms: at(0.5), p95Ms: at(0.95), failures,
    cpuShare: Math.round((await cpuSeconds(pid) - before) / seconds * 100) / 100, ...await memory(pid) };
}

try {
  report.distributionMb = Object.fromEntries(['nassij', 'licence-server'].map((release) => [release, {
    total: megabytes(size(join(releases, release))),
    dependencies: megabytes(size(join(releases, release, 'node_modules'))),
  }]));

  const keys = await generateKeyPair('EdDSA', { extractable: true });
  const keyId = 'recette-measure';
  const db = await database('app');
  const installationId = randomUUID();
  const setupSecret = randomBytes(24).toString('hex');
  const origin = 'http://127.0.0.1:3310';
  const environment = {
    NASSIJ_MODE: 'recette', NASSIJ_DB_HOST: host, NASSIJ_DB_PORT: String(port), NASSIJ_DB_NAME: db.name,
    NASSIJ_DB_USER: db.user, NASSIJ_DB_PASSWORD: db.password, NASSIJ_INSTALLATION_ID: installationId,
    NASSIJ_SETUP_SECRET: setupSecret,
    NASSIJ_PUBLIC_ORIGIN: origin, NASSIJ_PORT: '3310', NASSIJ_PRIVATE_STORAGE: storage,
    NASSIJ_LICENCE_PUBLIC_KEYS: JSON.stringify({ [keyId]: await exportSPKI(keys.publicKey) }),
  };
  report.migrationMs = migrate('nassij', environment);
  const pool = openDatabase({ host, port, database: db.name, user: db.user, password: db.password });
  await seedRecetteProfiles(pool, 'recette');
  await pool.end();
  const app = await start('nassij', environment, origin);
  report.startupMs = app.startupMs;
  const pid = app.child.pid!;
  report.idle = await memory(pid);

  const now = Math.floor(Date.now() / 1000);
  const licence = await signLicenceV2({
    version: 2, installationId, sub: installationId, jti: randomUUID(), environment: 'recette',
    iss: 'urn:nassij:licences:recette', aud: 'nassij-installation', iat: now, nbf: now, exp: now + 3600, options: [],
  }, keys.privateKey, keyId);
  const post = (path: string, body: object, headers: Record<string, string> = {}) => fetch(origin + path, {
    method: 'POST', redirect: 'manual', body: JSON.stringify(body),
    headers: { origin, 'content-type': 'application/json', ...headers } });
  const installed = await post('/api/v1/installation', { ...baseInstallation, licence }, { 'x-nassij-setup': setupSecret });
  if (installed.status !== 201) throw new Error('INSTALL_FAILED ' + await installed.text());
  const began = performance.now();
  const login = await post('/login', { email: baseInstallation.email, password: baseInstallation.password });
  report.loginMs = Math.round(performance.now() - began);
  const cookie = login.headers.getSetCookie().map((value) => value.split(';')[0]).join('; ');
  if (!cookie) throw new Error('LOGIN_FAILED ' + login.status);
  const get = (path: string) => () => fetch(origin + path, { headers: { cookie }, redirect: 'manual' });
  const results = [];
  for (const path of ['/', '/private']) {
    for (const concurrency of [1, 10, 50]) results.push({ path, ...await load(pid, concurrency, get(path)) });
  }
  report.load = results;
  report.idleAfterLoad = await memory(pid);

  const licenceDb = await database('lic');
  const issuerEnvironment = {
    LICENCE_MODE: 'recette', LICENCE_DB_HOST: host, LICENCE_DB_PORT: String(port), LICENCE_DB_NAME: licenceDb.name,
    LICENCE_DB_USER: licenceDb.user, LICENCE_DB_PASSWORD: licenceDb.password, LICENCE_RECETTE_KEY_ID: keyId,
    LICENCE_RECETTE_PRIVATE_KEY: await exportPKCS8(keys.privateKey), LICENCE_RECETTE_ISSUE_SECRET: setupSecret,
    LICENCE_PORT: '3311', LICENCE_ORIGIN: 'http://127.0.0.1:3311',
  };
  const issuerMigrationMs = migrate('licence-server', issuerEnvironment);
  const issuer = await start('licence-server', issuerEnvironment, 'http://127.0.0.1:3311');
  report.licenceServer = { migrationMs: issuerMigrationMs, startupMs: issuer.startupMs, idle: await memory(issuer.child.pid!) };

  // Backup and restore of the instance database, then private files.
  const tool = (command: string, input?: Buffer) => execFileSync('docker',
    ['exec', '-i', '-e', 'MYSQL_PWD=' + rootPassword, container, ...command.split(' ')], { input, maxBuffer: 512 * 1024 * 1024 });
  let mark = performance.now();
  const dump = tool('mariadb-dump --single-transaction --routines --triggers -uroot ' + db.name);
  const dumpMs = Math.round(performance.now() - mark);
  const restored = await database('restore');
  mark = performance.now();
  tool('mariadb -uroot ' + restored.name, dump);
  const restoreMs = Math.round(performance.now() - mark);
  const count = async (name: string) => {
    const [rows] = await admin.query('SELECT COUNT(*) AS tables FROM information_schema.tables WHERE table_schema=?', [name]);
    return (rows as { tables: number }[])[0]!.tables;
  };
  if (await count(db.name) !== await count(restored.name)) throw new Error('RESTORE_INCOMPLETE');
  const [bytes] = await admin.query(
    'SELECT SUM(data_length+index_length) AS total FROM information_schema.tables WHERE table_schema=?', [db.name]);
  report.backup = { dumpMs, restoreMs, dumpKb: Math.round(dump.length / 1024), tables: await count(db.name),
    databaseMb: megabytes(Number((bytes as { total: string }[])[0]!.total)), privateFilesKb: Math.round(size(storage) / 1024) };
  report.databaseServer = execFileSync('docker', ['stats', '--no-stream', '--format', '{{.MemUsage}}', container]).toString().trim();
  console.info(JSON.stringify(report, null, 2));
} finally {
  for (const child of running) child.kill('SIGTERM');
  for (const name of databases) {
    await admin.query('DROP DATABASE IF EXISTS `' + name + '`');
    await admin.query(`DROP USER IF EXISTS '${name.slice(8)}'@'%'`);
  }
  await admin.end();
  await rm(storage, { recursive: true, force: true });
}
