// Backup and restore of a database, without the database server's own tools. Fictitious data only.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createConnection } from 'mysql2/promise';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { Secret } from 'otpauth';
import { confirmFactor, startFactor } from '../../apps/licence-server/src/account.ts';
import { loginCustomer, orderOffer, registerCustomer } from '../../apps/licence-server/src/register.ts';
import { backup, restore } from '../../packages/shared/src/backup.ts';
import { migrate, openDatabase } from '../../packages/shared/src/database.ts';
import { authenticator } from '../../packages/shared/src/totp.ts';

const migrations = new URL('../../apps/licence-server/migrations/', import.meta.url);
const passphrase = 'phrase fictive de sauvegarde';
const password = 'mot de passe fictif long';

test('sauvegarde chiffrée et restauration sur une base vide', { timeout: 120_000 }, async (t) => {
  const host = process.env.NASSIJ_TEST_DB_HOST ?? '127.0.0.1';
  const port = Number(process.env.NASSIJ_TEST_DB_PORT ?? 3306);
  const rootPassword = process.env.NASSIJ_TEST_DB_PASSWORD;
  assert.ok(rootPassword, 'NASSIJ_TEST_DB_PASSWORD is required for the dedicated test server');
  const admin = await createConnection({ host, port, user: process.env.NASSIJ_TEST_DB_USER ?? 'root', password: rootPassword });
  const cleanup: Array<() => Promise<unknown>> = [() => admin.end()];
  t.after(async () => {
    for (const step of cleanup.reverse()) await step();
  });
  const database = async (): Promise<Pool> => {
    const name = 'nassij_backup_' + randomBytes(5).toString('hex');
    const user = name.slice(7);
    const secret = randomBytes(24).toString('hex');
    await admin.query('CREATE DATABASE `' + name + '` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
    await admin.query(`CREATE USER '${user}'@'%' IDENTIFIED BY ?`, [secret]);
    await admin.query('GRANT ALL ON `' + name + "`.* TO '" + user + "'@'%'");
    const pool = openDatabase({ host, port, database: name, user, password: secret });
    cleanup.push(async () => {
      await pool.end();
      await admin.query('DROP DATABASE IF EXISTS `' + name + '`');
      await admin.query(`DROP USER IF EXISTS '${user}'@'%'`);
    });
    return pool;
  };
  const folder = await mkdtemp(join(tmpdir(), 'nassij-backup-test-'));
  cleanup.push(() => rm(folder, { recursive: true, force: true }));
  const file = join(folder, 'licences.nsb');
  const settings = { realm: 'licence' as const, migrations, passphrase, occupied: ['customer'] };

  const source = await database();
  await migrate(source, 'licence', migrations);
  const factorKey = randomBytes(32);
  const email = 'sauvegarde@example.invalid';
  const { id } = await registerCustomer(source,
    { organisationName: 'Association fictive — جمعية', registrationNumber: 'FICTIF-1', registrationAuthority: 'Autorité fictive', registrationScope: 'commune', registrationWilaya: 16, nature: 'association', email, password });
  const sale = { termsVersion: 'recette-1', offerUnqualified: false };
  await orderOffer(source, id, { offer: 'essentiel', acceptedTerms: 'recette-1' }, sale);
  const session = (await loginCustomer(source, { email, password }, { address: '192.0.2.1' })).token;
  const seed = Secret.fromBase32((await startFactor(source, factorKey, id, password)).secret);
  await confirmFactor(source, factorKey, id, authenticator(seed, email).generate(), session);

  const written = await backup(source, { ...settings, file });
  assert.ok(written.rows > 0);
  assert.equal((await stat(file)).mode & 0o777, 0o600);
  const sealed = await readFile(file);
  assert.ok(!sealed.includes(email) && !sealed.includes('Association fictive'), 'rien en clair');
  await assert.rejects(backup(source, { ...settings, file }), /ALREADY_EXISTS/);
  await assert.rejects(backup(source, { ...settings, file: join(folder, 'other'), passphrase: 'courte' }), /PASSPHRASE_TOO_SHORT/);

  const target = await database();
  await assert.rejects(restore(target, { ...settings, file, passphrase: passphrase + ' fausse' }), /BACKUP_UNREADABLE/);
  const altered = Buffer.from(sealed);
  altered[altered.length - 30]! ^= 1;
  await writeFile(join(folder, 'altered'), altered);
  await assert.rejects(restore(target, { ...settings, file: join(folder, 'altered') }), /BACKUP_UNREADABLE/);
  await assert.rejects(restore(target, { ...settings, realm: 'nassij', file }), /BACKUP_MISMATCH/);

  await restore(target, { ...settings, file });
  const dump = async (pool: Pool, table: string) =>
    (await pool.query<RowDataPacket[]>('SELECT * FROM `' + table + '` ORDER BY 1,2'))[0];
  for (const table of ['customer', 'title', 'title_version', 'purchase_order', 'commerce_event', 'customer_recovery_code',
    'schema_migration']) {
    assert.deepEqual(await dump(target, table), await dump(source, table), table);
  }
  // Open sessions do not come back; the account and its second factor work as before.
  assert.deepEqual(await dump(target, 'customer_session'), []);
  await target.execute('UPDATE customer SET last_step=NULL');
  assert.ok((await loginCustomer(target, { email, password, code: authenticator(seed, email).generate() },
    { address: '192.0.2.1' }, factorKey)).token);

  // A database in use is never overwritten.
  await assert.rejects(restore(target, { ...settings, file }), /TARGET_NOT_EMPTY/);
});

test('ED-005 — sauvegarde chiffrée et restauration NASSIJ avec fichiers privés numérisés', { timeout: 120_000 }, async (t) => {
  const host = process.env.NASSIJ_TEST_DB_HOST ?? '127.0.0.1';
  const port = Number(process.env.NASSIJ_TEST_DB_PORT ?? 3306);
  const rootPassword = process.env.NASSIJ_TEST_DB_PASSWORD;
  assert.ok(rootPassword, 'NASSIJ_TEST_DB_PASSWORD is required for the dedicated test server');
  const nassijMigrations = new URL('../../apps/nassij/migrations/', import.meta.url);
  const admin = await createConnection({ host, port, user: process.env.NASSIJ_TEST_DB_USER ?? 'root', password: rootPassword });
  const cleanup: Array<() => Promise<unknown>> = [() => admin.end()];
  t.after(async () => {
    for (const step of cleanup.reverse()) await step();
  });
  const database = async (): Promise<Pool> => {
    const name = 'nassij_appbak_' + randomBytes(5).toString('hex');
    const user = name.slice(7);
    const secret = randomBytes(24).toString('hex');
    await admin.query('CREATE DATABASE `' + name + '` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
    await admin.query(`CREATE USER '${user}'@'%' IDENTIFIED BY ?`, [secret]);
    await admin.query('GRANT ALL ON `' + name + "`.* TO '" + user + "'@'%'");
    const pool = openDatabase({ host, port, database: name, user, password: secret });
    cleanup.push(async () => {
      await pool.end();
      await admin.query('DROP DATABASE IF EXISTS `' + name + '`');
      await admin.query(`DROP USER IF EXISTS '${user}'@'%'`);
    });
    return pool;
  };
  const folder = await mkdtemp(join(tmpdir(), 'nassij-app-backup-'));
  cleanup.push(() => rm(folder, { recursive: true, force: true }));
  const file = join(folder, 'nassij.nsb');
  const settings = { realm: 'nassij' as const, migrations: nassijMigrations, passphrase, occupied: ['installation'] };

  const source = await database();
  await migrate(source, 'nassij', nassijMigrations);
  const { seedRecetteProfiles } = await import('../../apps/nassij/src/recette-profiles.ts');
  await seedRecetteProfiles(source, 'recette');
  const installId = '00000000-0000-4000-8000-000000000001';
  const licenceId = '00000000-0000-4000-8000-000000000010';
  const orgId = '00000000-0000-4000-8000-000000000002';
  const accountId = '00000000-0000-4000-8000-000000000003';
  const docId = '00000000-0000-4000-8000-000000000004';
  const fileId = '00000000-0000-4000-8000-000000000005';
  const pdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
  await source.execute('INSERT INTO installation_guard VALUES (1)');
  await source.execute(
    `INSERT INTO installation (singleton,id,mode,licence_id,licence_token,installed_at)
     VALUES (1,?,'recette',?,'token-fictif',UTC_TIMESTAMP(3))`, [installId, licenceId]);
  await source.execute(
    `INSERT INTO organisation (id,installation_id,profile_code,profile_version,statutory_object,object_category,territory)
     VALUES (?,?,'association-commune',2,'Objet fictif','culture','commune')`, [orgId, installId]);
  await source.execute(
    `INSERT INTO account (id,installation_id,display_name,email,password_hash,role,enabled)
     VALUES (?,?,'Archive Test','archive@example.invalid','hash','technical-admin',1)`, [accountId, installId]);
  await source.execute(
    `INSERT INTO archive_document (id,organisation_id,kind,title,location,reference,account_id)
     VALUES (?,?,'statutes','Statuts fictifs','Coffre A','PV-01',?)`, [docId, orgId, accountId]);
  await source.execute(
    `INSERT INTO archive_file (id,organisation_id,document_id,mime,size,sha256,content,account_id)
     VALUES (?,?,?,'application/pdf',?,REPEAT('b',64),?,?)`, [fileId, orgId, docId, pdf.length, pdf, accountId]);

  const written = await backup(source, { ...settings, file });
  assert.ok(written.rows >= 6);
  const target = await database();
  await restore(target, { ...settings, file });
  const [restored] = await target.query<(RowDataPacket & { mime: string; content: Buffer; sha256: string })[]>(
    'SELECT mime,content,sha256 FROM archive_file WHERE id=?', [fileId]);
  assert.equal(restored[0]!.mime, 'application/pdf');
  assert.deepEqual(restored[0]!.content, pdf);
});
