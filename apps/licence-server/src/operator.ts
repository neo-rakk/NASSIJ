// Publisher accounts for the web area. Created and disabled only on the server itself, always with a second factor.
import { randomBytes, randomUUID } from 'node:crypto';
import type { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { Secret } from 'otpauth';
import { z } from 'zod';
import { transaction } from '../../../packages/shared/src/database.ts';
import { checkPassword, hashPassword } from '../../../packages/shared/src/password.ts';
import { RequestError } from '../../../packages/shared/src/runtime.ts';
import { authenticator, encryptFactor, readFactor, totpStep } from '../../../packages/shared/src/totp.ts';
import { attempting, confirming, secondFactor } from './attempts.ts';
import type { Source } from './attempts.ts';
import { digest, record } from './register.ts';

const account = z.object({ email: z.email().max(120).transform((value) => value.toLowerCase()),
  password: z.string().min(15).max(128) });

export async function createOperator(pool: Pool, key: Buffer, input: { email: string; password: string }) {
  const parsed = account.safeParse(input);
  if (!parsed.success) throw new RequestError(422, 'INVALID_REQUEST');
  const { email, password } = parsed.data;
  const id = randomUUID();
  const seed = new Secret({ size: 20 });
  const hash = await hashPassword(password);
  await transaction(pool, async (db) => {
    const [result] = await db.execute<ResultSetHeader>(
      'INSERT IGNORE INTO operator (id,email,password_hash,factor) VALUES (?,?,?,?)', [id, email, hash, encryptFactor(seed, key, id)]);
    if (!result.affectedRows) throw new RequestError(409, 'ALREADY_EXISTS');
    await record(db, id, 'operator.created', email);
  });
  // Shown once, to be entered in an authenticator application.
  return { secret: seed.base32, uri: authenticator(seed, email).toString() };
}

export async function disableOperator(pool: Pool, email: string) {
  await transaction(pool, async (db) => {
    const [rows] = await db.execute<(RowDataPacket & { id: string })[]>(
      'SELECT id FROM operator WHERE email=? AND disabled_at IS NULL FOR UPDATE', [email.toLowerCase()]);
    if (!rows[0]) throw new RequestError(404, 'NOT_FOUND');
    await db.execute('UPDATE operator SET disabled_at=UTC_TIMESTAMP(3) WHERE id=?', [rows[0].id]);
    await db.execute('DELETE FROM operator_session WHERE operator_id=?', [rows[0].id]);
    await record(db, rows[0].id, 'operator.disabled', email.toLowerCase());
  });
  return { disabled: true };
}

type Operator = RowDataPacket & { id: string; email: string; password_hash: string; factor: Buffer; last_step: number | null };

export async function loginOperator(pool: Pool, key: Buffer, body: Record<string, string>, from: Source) {
  const email = (body.email ?? '').toLowerCase();
  return attempting(pool, 'operator', email, from, async () => {
    const [rows] = await pool.execute<Operator[]>(
      'SELECT id,email,password_hash,factor,last_step FROM operator WHERE email=? AND disabled_at IS NULL', [email]);
    const found = rows[0];
    const valid = await checkPassword(body.password ?? '', found?.password_hash);
    if (!found || !valid) throw new RequestError(401, 'LOGIN_DENIED');
    const step = await secondFactor(pool, 'operator', email, () => totpStep(readFactor(found.factor, key, found.id),
      body.code ?? '', found.last_step === null ? null : Number(found.last_step)));
    const token = randomBytes(32).toString('base64url');
    await transaction(pool, async (db) => {
      const [used] = await db.execute<ResultSetHeader>(
        'UPDATE operator SET last_step=? WHERE id=? AND (last_step IS NULL OR last_step<?)', [step, found.id, step]);
      if (!used.affectedRows) throw new RequestError(401, 'LOGIN_DENIED');
      await db.execute('INSERT INTO operator_session VALUES (?,?,UTC_TIMESTAMP(3)+INTERVAL 30 MINUTE)', [digest(token), found.id]);
    });
    return { token };
  });
}

export async function requireOperator(pool: Pool, token: string | undefined) {
  const [rows] = token ? await pool.execute<Operator[]>(
    `SELECT o.id,o.email,o.password_hash FROM operator_session s JOIN operator o ON o.id=s.operator_id
     WHERE s.token_digest=? AND s.expires_at>UTC_TIMESTAMP(3) AND o.disabled_at IS NULL`, [digest(token)]) : [[]];
  if (!rows[0]) throw new RequestError(401, 'LOGIN_DENIED');
  return rows[0];
}

export async function endOperatorSession(pool: Pool, token: string | undefined) {
  if (token) await pool.execute('DELETE FROM operator_session WHERE token_digest=?', [digest(token)]);
}

// Acts that commit the publisher ask for the password again.
export async function confirmOperator(pool: Pool, token: string | undefined, password: string | undefined) {
  const operator = await requireOperator(pool, token);
  await confirming(pool, 'operator', operator.id, () => checkPassword(password ?? '', operator.password_hash));
  return operator.email;
}

export async function publisherOverview(pool: Pool) {
  const [orders] = await pool.query<RowDataPacket[]>(
    `SELECT o.id,o.offer,o.price_dzd,o.created_at,o.state,o.review_reasons,o.renews_title_id,c.organisation_name,c.email,c.nature,
       c.official_name_fr,c.official_name_ar,c.registration_number,c.registration_authority,c.registration_scope,
       c.registration_wilaya,c.registration_revision,i.state AS slickpay_state,i.invoice_id AS slickpay_id
       FROM purchase_order o
     JOIN customer c ON c.id=o.customer_id LEFT JOIN slickpay_invoice i ON i.order_id=o.id
     WHERE o.state IN ('pending-payment','pending-review') ORDER BY o.created_at LIMIT 100`);
  const [titles] = await pool.query<RowDataPacket[]>(
    `SELECT t.id,t.edition,t.term,t.valid_until,t.revoked_at,t.suspended_at,t.reissue_allowed_at,c.organisation_name,c.email,a.domain,a.state AS activation_state,
       a.lease_until,a.release_confirmed_at,o.manual_issue_reason,o.payment_method,o.payment_reference
     FROM title t JOIN customer c ON c.id=t.customer_id JOIN purchase_order o ON o.id=t.order_id
     LEFT JOIN activation a ON a.title_id=t.id AND a.generation=t.generation AND a.state<>'pending'
     ORDER BY t.issued_at DESC LIMIT 100`);
  const [distributions] = await pool.query<RowDataPacket[]>(
    'SELECT id,version,sha256 FROM distribution WHERE withdrawn_at IS NULL ORDER BY published_at DESC');
  return { orders, titles, distributions };
}
