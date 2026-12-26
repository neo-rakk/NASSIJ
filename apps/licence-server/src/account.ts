// NL-06. The customer's own account: verified address, recovery, sessions and an optional second factor.
import { randomBytes } from 'node:crypto';
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { Secret } from 'otpauth';
import { z } from 'zod';
import { transaction } from '../../../packages/shared/src/database.ts';
import { hashPassword } from '../../../packages/shared/src/password.ts';
import { RequestError } from '../../../packages/shared/src/runtime.ts';
import { authenticator, encryptFactor, readFactor, totpStep } from '../../../packages/shared/src/totp.ts';
import { secondFactor } from './attempts.ts';
import { notify } from './mail.ts';
import type { Mail } from './mail.ts';
import { confirmPassword, digest, record } from './register.ts';

const newPassword = z.string().min(15).max(128);
const linkToken = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
// Three links of one kind per hour and account: a stranger cannot flood its holder.
const linksPerHour = 3;
const lifetime = { verify: 24 * 60, reset: 30 };

async function sendLink(pool: Pool, customer: string, purpose: 'verify' | 'reset', origin: string) {
  await transaction(pool, async (db) => {
    await db.execute('SELECT id FROM customer WHERE id=? FOR UPDATE', [customer]);
    const [rows] = await db.execute<(RowDataPacket & { total: number })[]>(
      'SELECT COUNT(*) AS total FROM notification WHERE customer_id=? AND kind=? AND created_at>UTC_TIMESTAMP(3)-INTERVAL 1 HOUR',
      [customer, purpose]);
    if (Number(rows[0]!.total) >= linksPerHour) return;
    const token = randomBytes(32).toString('base64url');
    await db.execute('INSERT INTO account_token VALUES (?,?,?,UTC_TIMESTAMP(3)+INTERVAL ? MINUTE)',
      [digest(token), customer, purpose, lifetime[purpose]]);
    const path = purpose === 'verify' ? '/verification' : '/reinitialisation';
    await notify(db, customer, purpose, { link: origin + path + '?jeton=' + token });
  });
}

const sendVerification = (pool: Pool, customer: string, origin: string) => sendLink(pool, customer, 'verify', origin);

// The same answer whether or not the address has an account.
export async function requestRecovery(pool: Pool, email: string, origin: string) {
  const [rows] = await pool.execute<(RowDataPacket & { id: string })[]>(
    'SELECT id FROM customer WHERE email=?', [email.toLowerCase()]);
  if (rows[0]) await sendLink(pool, rows[0].id, 'reset', origin);
}

async function consume(db: PoolConnection, purpose: 'verify' | 'reset', token: unknown) {
  const parsed = linkToken.safeParse(token);
  const [rows] = parsed.success ? await db.execute<(RowDataPacket & { customer_id: string })[]>(
    'SELECT customer_id FROM account_token WHERE token_digest=? AND purpose=? AND expires_at>UTC_TIMESTAMP(3) FOR UPDATE',
    [digest(parsed.data), purpose]) : [[]];
  if (!rows[0]) throw new RequestError(410, 'LINK_EXPIRED');
  await db.execute('DELETE FROM account_token WHERE customer_id=? AND purpose=?', [rows[0].customer_id, purpose]);
  return rows[0].customer_id;
}

export async function verifyAddress(pool: Pool, token: unknown) {
  await transaction(pool, async (db) => {
    const customer = await consume(db, 'verify', token);
    await db.execute('UPDATE customer SET email_verified_at=COALESCE(email_verified_at,UTC_TIMESTAMP(3)) WHERE id=?', [customer]);
    await record(db, customer, 'customer.address-verified', customer);
  });
}

async function requireVerified(pool: Pool, customer: string) {
  const [rows] = await pool.execute<RowDataPacket[]>(
    'SELECT 1 FROM customer WHERE id=? AND email_verified_at IS NOT NULL', [customer]);
  if (!rows.length) throw new RequestError(403, 'EMAIL_UNVERIFIED');
}

async function closeSessions(db: PoolConnection, customer: string, keep?: string) {
  await db.execute('DELETE FROM customer_session WHERE customer_id=? AND token_digest<>?', [customer, digest(keep ?? '')]);
}

export async function endOtherSessions(pool: Pool, customer: string, keep: string) {
  await transaction(pool, async (db) => {
    await closeSessions(db, customer, keep);
    await record(db, customer, 'customer.sessions-closed', customer);
  });
}

async function storePassword(db: PoolConnection, customer: string, hash: string, keep?: string) {
  await db.execute('UPDATE customer SET password_hash=? WHERE id=?', [hash, customer]);
  await closeSessions(db, customer, keep);
  await db.execute("DELETE FROM account_token WHERE customer_id=? AND purpose='reset'", [customer]);
  // Every known browser has to prove itself again.
  const [rows] = await db.execute<(RowDataPacket & { email: string })[]>('SELECT email FROM customer WHERE id=?', [customer]);
  await db.execute('DELETE FROM known_device WHERE account=?', [digest('customer:' + rows[0]!.email.toLowerCase())]);
  await notify(db, customer, 'password-changed');
}

// Recovery replaces the password only: the second factor stays required.
export async function resetPassword(pool: Pool, token: unknown, password: unknown) {
  const parsed = newPassword.safeParse(password);
  if (!parsed.success) throw new RequestError(422, 'INVALID_REQUEST');
  const hash = await hashPassword(parsed.data);
  await transaction(pool, async (db) => {
    const customer = await consume(db, 'reset', token);
    await storePassword(db, customer, hash);
    // Receiving the link proves the address.
    await db.execute('UPDATE customer SET email_verified_at=COALESCE(email_verified_at,UTC_TIMESTAMP(3)) WHERE id=?', [customer]);
    await record(db, customer, 'customer.password-reset', customer);
  });
}

export async function changePassword(pool: Pool, settings: AccountSettings, customer: string,
  input: { current: string; next: string; code?: string; session: string }) {
  const parsed = newPassword.safeParse(input.next);
  if (!parsed.success) throw new RequestError(422, 'INVALID_REQUEST');
  // An account not yet enrolled has only its password to prove; afterwards the code is asked too.
  if ((await accountSecurity(pool, customer)).factor) {
    await stepUp(pool, settings, customer, { password: input.current, code: input.code });
  } else await confirmPassword(pool, customer, input.current);
  const hash = await hashPassword(parsed.data);
  await transaction(pool, async (db) => {
    await storePassword(db, customer, hash, input.session);
    await record(db, customer, 'customer.password-changed', customer);
  });
}

type Factor = RowDataPacket & { email: string; factor: Buffer | null; factor_pending: Buffer | null; last_step: number | null };

async function factorOf(db: Pool | PoolConnection, customer: string, lock = '') {
  const [rows] = await db.execute<Factor[]>(
    'SELECT email,factor,factor_pending,last_step FROM customer WHERE id=?' + lock, [customer]);
  return rows[0]!;
}

export async function accountSecurity(pool: Pool, customer: string) {
  const [rows] = await pool.execute<(RowDataPacket & { verified: number; factor: number })[]>(
    'SELECT email_verified_at IS NOT NULL AS verified,factor IS NOT NULL AS factor FROM customer WHERE id=?', [customer]);
  return { verified: Boolean(rows[0]!.verified), factor: Boolean(rows[0]!.factor) };
}

// The seed is shown once and counts only after a first correct code.
export async function startFactor(pool: Pool, key: Buffer, customer: string, password: string) {
  await confirmPassword(pool, customer, password);
  const current = await factorOf(pool, customer);
  if (current.factor) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  const seed = new Secret({ size: 20 });
  await pool.execute('UPDATE customer SET factor_pending=? WHERE id=?', [encryptFactor(seed, key, customer), customer]);
  return { secret: seed.base32, uri: authenticator(seed, current.email).toString() };
}

export async function confirmFactor(pool: Pool, key: Buffer, customer: string, code: string, session: string) {
  const codes = Array.from({ length: 8 }, () => randomBytes(8).toString('hex'));
  await transaction(pool, async (db) => {
    const current = await factorOf(db, customer, ' FOR UPDATE');
    if (current.factor || !current.factor_pending) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
    const step = totpStep(readFactor(current.factor_pending, key, customer), code, null);
    if (step === null) throw new RequestError(422, 'CODE_DENIED');
    // The code used to enrol cannot be replayed at the next sign-in.
    await db.execute('UPDATE customer SET factor=factor_pending,factor_pending=NULL,last_step=? WHERE id=?', [step, customer]);
    await db.execute('DELETE FROM customer_recovery_code WHERE customer_id=?', [customer]);
    for (const value of codes) {
      await db.execute('INSERT INTO customer_recovery_code VALUES (?,?)', [customer, digest(value)]);
    }
    await closeSessions(db, customer, session);
    await record(db, customer, 'customer.factor-enabled', customer);
    await notify(db, customer, 'factor-enabled');
  });
  return codes;
}

async function removeFactor(db: PoolConnection, customer: string) {
  await db.execute('UPDATE customer SET factor=NULL,factor_pending=NULL,last_step=NULL WHERE id=?', [customer]);
  await db.execute('DELETE FROM customer_recovery_code WHERE customer_id=?', [customer]);
  await notify(db, customer, 'factor-removed');
}

// A one-time code, or one of the recovery codes, each usable once. The password has been checked before.
export async function checkSecondFactor(pool: Pool, key: Buffer, customer: string, code: string) {
  const current = await factorOf(pool, customer);
  await secondFactor(pool, 'customer', current.email, async () => {
    if (/^[0-9a-f]{16}$/.test(code)) {
      const [used] = await pool.execute<ResultSetHeader>(
        'DELETE FROM customer_recovery_code WHERE customer_id=? AND code_digest=?', [customer, digest(code)]);
      if (!used.affectedRows) return null;
      await notify(pool, customer, 'recovery-used');
      return true;
    }
    const step = totpStep(readFactor(current.factor!, key, customer), code,
      current.last_step === null ? null : Number(current.last_step));
    if (step === null) return null;
    const [used] = await pool.execute<ResultSetHeader>(
      'UPDATE customer SET last_step=? WHERE id=? AND (last_step IS NULL OR last_step<?)', [step, customer, step]);
    return used.affectedRows ? true : null;
  });
}

export async function disableFactor(pool: Pool, key: Buffer, customer: string, input: { password: string; code: string; session: string }) {
  if (!(await factorOf(pool, customer)).factor) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  await stepUp(pool, { factorKey: key }, customer, input);
  await transaction(pool, async (db) => {
    await removeFactor(db, customer);
    await closeSessions(db, customer, input.session);
    await record(db, customer, 'customer.factor-disabled', customer);
  });
}

// Both the authenticator and the recovery codes are lost: an operator decides, on the record.
export async function resetFactorByOperator(pool: Pool, input: { email: string; reason: string; operator: string }) {
  return transaction(pool, async (db) => {
    const [rows] = await db.execute<(RowDataPacket & { id: string })[]>(
      'SELECT id FROM customer WHERE email=? AND factor IS NOT NULL FOR UPDATE', [input.email.toLowerCase()]);
    if (!rows[0]) throw new RequestError(404, 'NOT_FOUND');
    await removeFactor(db, rows[0].id);
    await closeSessions(db, rows[0].id);
    await record(db, rows[0].id, 'customer.factor-reset', input.operator, { reason: input.reason });
    return { reset: true };
  });
}

// What the account pages and the API need from the server's configuration.
export type AccountSettings = { factorKey?: Buffer; mail?: Mail; origin?: () => string | undefined };

// A verification link leaves only where mail and a public address exist; commercial acts then require it.
export async function greet(pool: Pool, settings: AccountSettings, customer: string) {
  const origin = settings.origin?.();
  if (settings.mail && origin) await sendVerification(pool, customer, origin);
}
export async function commercialCustomer(pool: Pool, settings: AccountSettings, customer: string) {
  await requireEnrolled(pool, settings, customer);
  if (settings.mail && settings.origin?.()) await requireVerified(pool, customer);
  return customer;
}

// The second factor is mandatory for every account of the central server, free or paid. Until it is enrolled the
// account only reaches its own security settings. Without the key that reads factors, nothing is reachable.
export async function requireEnrolled(pool: Pool, settings: Pick<AccountSettings, 'factorKey'>, customer: string) {
  if (!settings.factorKey) throw new RequestError(503, 'SECOND_FACTOR_UNAVAILABLE');
  if (!(await accountSecurity(pool, customer)).factor) throw new RequestError(403, 'SECOND_FACTOR_ENROLMENT_REQUIRED');
  return customer;
}

// Sensitive acts prove the password and a fresh code again.
export async function stepUp(pool: Pool, settings: Pick<AccountSettings, 'factorKey'>, customer: string,
  input: { password?: string; code?: string }) {
  await requireEnrolled(pool, settings, customer);
  await confirmPassword(pool, customer, input.password ?? '');
  const code = (input.code ?? '').replace(/\s/g, '').toLowerCase();
  await checkSecondFactor(pool, settings.factorKey!, customer, code).catch((error: unknown) => {
    if (error instanceof RequestError && error.code === 'LOGIN_DENIED') throw new RequestError(422, 'CODE_DENIED');
    throw error;
  });
  return customer;
}
