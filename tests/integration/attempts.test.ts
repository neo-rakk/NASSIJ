// Sign-in tries are limited by address, account and known device, so that a stranger cannot easily lock someone out.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { createConnection } from 'mysql2/promise';
import { Secret } from 'otpauth';
import { rememberDevice } from '../../apps/licence-server/src/attempts.ts';
import { confirmOperator, createOperator, loginOperator } from '../../apps/licence-server/src/operator.ts';
import { confirmPassword, loginCustomer, registerCustomer, requireCustomer } from '../../apps/licence-server/src/register.ts';
import { migrate, openDatabase } from '../../packages/shared/src/database.ts';
import { authenticator } from '../../packages/shared/src/totp.ts';

const licenceMigrations = new URL('../../apps/licence-server/migrations/', import.meta.url);
const password = 'mot de passe fictif long';

test('essais de connexion : limites sans blocage facile par un tiers', { timeout: 180_000 }, async (t) => {
  const host = process.env.NASSIJ_TEST_DB_HOST ?? '127.0.0.1';
  const port = Number(process.env.NASSIJ_TEST_DB_PORT ?? 3306);
  const rootPassword = process.env.NASSIJ_TEST_DB_PASSWORD;
  assert.ok(rootPassword, 'NASSIJ_TEST_DB_PASSWORD is required for the dedicated test server');
  const admin = await createConnection({ host, port, user: process.env.NASSIJ_TEST_DB_USER ?? 'root', password: rootPassword });
  const cleanup: Array<() => Promise<unknown>> = [() => admin.end()];
  t.after(async () => {
    for (const step of cleanup.reverse()) await step();
  });
  const name = 'nassij_attempts_' + randomBytes(5).toString('hex');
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
  const account = async (label: string) => {
    const email = label + '@example.invalid';
    await registerCustomer(pool, { organisationName: 'Association ' + label, nature: 'association', email, password });
    return email;
  };
  const enter = (email: string, address: string, value = password, device?: string) =>
    loginCustomer(pool, { email, password: value }, { address, device });
  const refused = async (email: string, address: string, times: number) => {
    for (let index = 0; index < times; index++) {
      await assert.rejects(enter(email, address, 'faux'), /LOGIN_DENIED|RATE_LIMITED/);
    }
  };

  await t.test('une adresse qui se trompe est arrêtée pour ce compte, pas le titulaire ailleurs', async () => {
    const email = await account('premiere');
    await refused(email, '192.0.2.1', 5);
    await assert.rejects(enter(email, '192.0.2.1'), /RATE_LIMITED/);
    assert.ok((await enter(email, '192.0.2.2')).token);
    // A success forgets the mistakes of that address.
    await refused(email, '192.0.2.3', 4);
    await enter(email, '192.0.2.3');
    await refused(email, '192.0.2.3', 4);
    assert.ok((await enter(email, '192.0.2.3')).token);
  });

  await t.test('une adresse qui essaie de nombreux comptes est arrêtée, même sur un compte inconnu', async () => {
    const email = await account('visee');
    for (let index = 0; index < 30; index++) {
      await assert.rejects(enter('inconnu' + index + '@example.invalid', '198.51.100.7', 'faux'), /LOGIN_DENIED/);
    }
    await assert.rejects(enter(email, '198.51.100.7'), /RATE_LIMITED/);
    assert.ok((await enter(email, '198.51.100.8')).token);
  });

  await t.test('les adresses d’un même préfixe IPv6 /64 comptent ensemble', async () => {
    const email = await account('ipv6');
    for (let index = 1; index <= 5; index++) await refused(email, '2001:db8:1:2::' + index, 1);
    await assert.rejects(enter(email, '2001:db8:1:2:ffff::9'), /RATE_LIMITED/);
    assert.ok((await enter(email, '2001:db8:1:3::1')).token);
  });

  await t.test('attaque répartie : les adresses nouvelles sont arrêtées, l’appareil connu passe', async () => {
    const email = await account('repartie');
    const device = await rememberDevice(pool, 'customer', email);
    for (let index = 0; index < 50; index++) await refused(email, '203.0.113.' + index, 1);
    await assert.rejects(enter(email, '192.0.2.200'), /RATE_LIMITED/);
    assert.ok((await enter(email, '192.0.2.200', password, device)).token);
    // The mark of another account opens nothing.
    const other = await rememberDevice(pool, 'customer', await account('autre'));
    await assert.rejects(enter(email, '192.0.2.201', password, other), /RATE_LIMITED/);
  });

  await t.test('mot de passe redemandé en session : essais comptés, sans fermer la connexion', async () => {
    const email = await account('confirmation');
    const { token } = await enter(email, '192.0.2.90');
    const customer = await requireCustomer(pool, 'Bearer ' + token);
    const wrong = (times: number) => Promise.all(Array.from({ length: times }, () =>
      assert.rejects(confirmPassword(pool, customer, 'faux'), /PASSWORD_DENIED|RATE_LIMITED/)));
    await wrong(4);
    await confirmPassword(pool, customer, password);
    // A success forgets the mistakes; five new ones stop even the right password for a while.
    await wrong(5);
    await assert.rejects(confirmPassword(pool, customer, password), /RATE_LIMITED/);
    assert.ok((await enter(email, '192.0.2.90')).token);

    const key = randomBytes(32);
    const operator = 'confirme@example.invalid';
    const seed = (await createOperator(pool, key, { email: operator, password })).secret;
    const code = authenticator(Secret.fromBase32(seed), operator).generate();
    const signed = (await loginOperator(pool, key, { email: operator, password, code }, { address: '192.0.2.91' })).token;
    for (let index = 0; index < 5; index++) await assert.rejects(confirmOperator(pool, signed, 'faux'), /PASSWORD_DENIED/);
    await assert.rejects(confirmOperator(pool, signed, password), /RATE_LIMITED/);
  });

  await t.test('éditeur : seul le porteur du mot de passe peut épuiser le second facteur', async () => {
    const key = randomBytes(32);
    const email = 'editeur@example.invalid';
    const secretText = (await createOperator(pool, key, { email, password })).secret;
    const code = () => authenticator(Secret.fromBase32(secretText), email).generate();
    const wrong = () => String((Number(code()) + 500_000) % 1_000_000).padStart(6, '0');
    const attemptAs = (value: string, totp: string, address: string) =>
      loginOperator(pool, key, { email, password: value, code: totp }, { address });
    // A stranger without the password, from one address: that address stops, nobody else does.
    for (let index = 0; index < 8; index++) await assert.rejects(attemptAs('faux', '000000', '192.0.2.50'));
    assert.ok((await attemptAs(password, code(), '192.0.2.51')).token);
    for (let index = 0; index < 5; index++) {
      await assert.rejects(attemptAs(password, wrong(), '192.0.2.' + (60 + index)), /LOGIN_DENIED/);
    }
    await assert.rejects(attemptAs(password, code(), '192.0.2.70'), /RATE_LIMITED/);
  });
});
