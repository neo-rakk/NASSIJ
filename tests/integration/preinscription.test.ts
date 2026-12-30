// Posix sendmail contract, exercised with a local mailbox and a synthetic legacy SQLite file.
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { promisify } from 'node:util';
import { createConnection } from 'mysql2/promise';
import { openPreinscription, registerPreinscription } from '../../apps/licence-server/src/preinscription.ts';
import { createHttpApp } from '../../packages/shared/src/runtime.ts';

const run = promisify(execFile);

async function startExtractedPublisher(root: string, directory: string, command: string, outbox: string) {
  const dbHost = process.env.NASSIJ_TEST_DB_HOST ?? '127.0.0.1';
  const dbPort = Number(process.env.NASSIJ_TEST_DB_PORT ?? 3306);
  const rootPassword = process.env.NASSIJ_TEST_DB_PASSWORD;
  assert.ok(rootPassword);
  const admin = await createConnection({ host: dbHost, port: dbPort, user: process.env.NASSIJ_TEST_DB_USER ?? 'root',
    password: rootPassword });
  const database = 'nassij_editor_' + randomBytes(6).toString('hex');
  const password = randomBytes(24).toString('hex');
  try {
    await admin.query('CREATE DATABASE `' + database + '` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
    await admin.query(`CREATE USER '${database}'@'%' IDENTIFIED BY ?`, [password]);
    await admin.query(`GRANT ALL ON \`${database}\`.* TO '${database}'@'%'`);
    const portLease = createServer().listen(0, '127.0.0.1');
    await once(portLease, 'listening');
    const port = (portLease.address() as { port: number }).port;
    const publicOrigin = 'https://prelancement.example.invalid';
    const origin = 'http://127.0.0.1:' + port;
    const env = { PATH: process.env.PATH, PORT: String(port), LICENCE_MODE: 'production', LICENCE_ORIGIN: publicOrigin,
      LICENCE_DB_HOST: dbHost, LICENCE_DB_PORT: String(dbPort), LICENCE_DB_NAME: database, LICENCE_DB_USER: database,
      LICENCE_DB_PASSWORD: password, LICENCE_PREINSCRIPTION_DIR: directory, LICENCE_MAIL_COMMAND: command };
    try {
      await run(process.execPath, ['apps/licence-server/src/migrate.js'], { cwd: root, env });
    } finally {
      await new Promise<void>((resolve, reject) => portLease.close((error) => error ? reject(error) : resolve()));
    }
    const child = spawn(process.execPath, ['-e', "require('./app.cjs')"], { cwd: root, env });
    const closed = once(child, 'close');
    try {
      let health: Response | undefined;
      for (let attempt = 0; attempt < 50 && !health?.ok && child.exitCode === null; attempt++) {
        health = await fetch(origin + '/health').catch(() => undefined);
        if (!health?.ok) await pause(100);
      }
      assert.equal(health?.status, 200, 'le lanceur du ZIP doit démarrer');
      assert.deepEqual(await health.json(), { status: 'ready', application: 'licence-server' });
      for (const lang of ['fr', 'ar']) {
        const page = await fetch(origin + '/?lang=' + lang);
        assert.equal(page.status, 200);
        assert.match(await page.text(), new RegExp('<html lang="' + lang + '" dir="' + (lang === 'ar' ? 'rtl' : 'ltr') + '"'));
        for (const asset of ['logo-' + lang, 'vitrine-ag-quorum-' + lang + '-mobile']) {
          const image = await fetch(origin + '/ui/brand/' + asset + '.webp');
          assert.equal(image.headers.get('content-type'), 'image/webp');
          assert.ok((await image.arrayBuffer()).byteLength > 0);
        }
      }
      const post = (address: string) => fetch(origin + '/preinscription', { method: 'POST', redirect: 'manual',
        headers: { origin: publicOrigin }, body: new URLSearchParams({ full_name: 'Demande du ZIP', email: address,
          organization: 'Association fictive', consent: '1', lang: 'ar' }) });
      for (const address of ['archive@example.invalid', 'ancienne@example.invalid']) {
        const response = await post(address);
        assert.equal(response.status, 303);
        assert.equal(response.headers.get('location'), '/?preinscription=ok&lang=ar#preinscription');
      }
      assert.equal((await fetch(origin + '/inscription', { method: 'POST' })).status, 404);
    } finally {
      child.kill('SIGTERM');
      await closed;
    }
    assert.equal((await readdir(outbox)).length, 2, 'une nouvelle notification depuis le ZIP, sans renvoi pour le doublon');
    const db = new DatabaseSync(join(directory, 'preinscriptions.sqlite'), { readOnly: true });
    try {
      assert.equal(db.prepare('SELECT lang FROM preinscriptions WHERE email=?').get('archive@example.invalid')?.lang, 'ar');
      assert.equal(db.prepare('SELECT count(*) AS total FROM preinscriptions').get()?.total, 3);
      assert.equal(db.prepare("SELECT count(*) AS total FROM preinscription_notice WHERE state='accepted'").get()?.total, 2);
    } finally {
      db.close();
    }
  } finally {
    await admin.query('DROP DATABASE IF EXISTS `' + database + '`');
    await admin.query(`DROP USER IF EXISTS '${database}'@'%'`);
    await admin.end();
  }
}

test('préinscription : fichier privé existant et enveloppe sendmail de recette', async () => {
  const fixture = await mkdtemp(join(tmpdir(), 'nassij-preinscription-test-'));
  const app = await createHttpApp();
  try {
    const directory = join(fixture, 'private');
    const outbox = join(fixture, 'outbox');
    const appRoot = join(fixture, 'app');
    for (const path of [directory, outbox, appRoot]) await mkdir(path, { mode: 0o700 });
    const legacy = join(directory, 'preinscriptions.sqlite');
    const db = new DatabaseSync(legacy);
    db.exec(`PRAGMA journal_mode=WAL;
      CREATE TABLE preinscriptions (id INTEGER PRIMARY KEY AUTOINCREMENT,full_name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,organization TEXT NOT NULL DEFAULT '',wilaya TEXT NOT NULL DEFAULT '',
        lang TEXT NOT NULL DEFAULT 'fr',consent INTEGER NOT NULL DEFAULT 1,ip_hash TEXT NOT NULL,created_at TEXT NOT NULL);
      CREATE TABLE rate_limits (id INTEGER PRIMARY KEY AUTOINCREMENT,ip_hash TEXT NOT NULL,attempted_at INTEGER NOT NULL);
      INSERT INTO preinscriptions VALUES (7,'Demande existante','ancienne@example.invalid','Association fictive','','fr',1,'fictif','2026-12-01T10:00:00Z');`);
    db.close();
    await chmod(legacy, 0o600);
    await writeFile(join(directory, '.hmac_secret'), randomBytes(32).toString('hex'), { mode: 0o600 });
    const command = join(fixture, 'sendmail');
    await writeFile(command, `#!/bin/sh
set -eu
[ "$*" = "-t -i -f noreply@nassij.org" ]
cat > "$(mktemp "${outbox}/XXXXXX")"
`, { mode: 0o700 });
    const preinscription = await openPreinscription(directory, command, appRoot);
    const origin = 'http://127.0.0.1:3001';
    registerPreinscription(app, () => origin, preinscription);
    for (const address of ['nouvelle@example.invalid', 'ancienne@example.invalid', 'NOUVELLE@example.invalid']) {
      const receipt = await app.inject({ method: 'POST', url: '/preinscription', headers: { origin,
        'content-type': 'application/x-www-form-urlencoded' }, payload: new URLSearchParams({
        full_name: 'Nouvelle demande', email: address, organization: 'Association fictive', consent: '1',
      }).toString() });
      assert.equal(receipt.headers.location, '/?preinscription=ok#preinscription');
    }
    await app.close();
    const messages = await readdir(outbox);
    assert.equal(messages.length, 1);
    const raw = await readFile(join(outbox, messages[0]!), 'utf8');
    assert.match(raw, /^From: noreply@nassij\.org\nTo: contact@nassij\.org\n/);
    const subject = /Subject: =\?UTF-8\?B\?([A-Za-z0-9+/=]+)\?=/.exec(raw)?.[1] ?? '';
    assert.equal(Buffer.from(subject, 'base64').toString('utf8'), '[NASSIJ] Nouvelle pré-inscription');
    assert.match(Buffer.from(raw.split('\n\n')[1]!, 'base64').toString('utf8'), /nouvelle@example.invalid/);
    const resumed = new DatabaseSync(legacy, { readOnly: true });
    try {
      assert.deepEqual(resumed.prepare('SELECT id,email FROM preinscriptions ORDER BY id').all().map((row) => [row.id, row.email]),
        [[7, 'ancienne@example.invalid'], [8, 'nouvelle@example.invalid']]);
      assert.equal(resumed.prepare('SELECT state FROM preinscription_notice').get()?.state, 'accepted');
    } finally { resumed.close(); }
    if (process.env.NASSIJ_TEST_EDITOR_DIR) {
      await startExtractedPublisher(process.env.NASSIJ_TEST_EDITOR_DIR, directory, command, outbox);
    }
  } finally {
    await app.close();
    await rm(fixture, { recursive: true, force: true });
  }
});
