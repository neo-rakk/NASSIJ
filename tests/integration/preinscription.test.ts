// Posix sendmail contract, exercised with a local mailbox and a synthetic legacy SQLite file.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { openPreinscription, registerPreinscription } from '../../apps/licence-server/src/preinscription.ts';
import { createHttpApp } from '../../packages/shared/src/runtime.ts';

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
  } finally {
    await app.close();
    await rm(fixture, { recursive: true, force: true });
  }
});
