import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { transaction } from '../../../packages/shared/src/database.ts';
import { consumeSecondFactor } from './identity/factor.ts';
import { RequestError } from '../../../packages/shared/src/runtime.ts';

const sessionLifetime = 8 * 60 * 60;
const credentials = z.strictObject({ email: z.email().max(254), password: z.string().min(1).max(128), otp: z.preprocess((value) => value === '' ? undefined : value, z.string().regex(/^\d{6}$/).optional()) });
export const tokenDigest = (token: string) => createHash('sha256').update(token).digest();
const passwordKey = (password: string, salt: Buffer) => new Promise<Buffer>((resolve, reject) => {
  scrypt(password, salt, 32, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 },
    (error, key) => error ? reject(error) : resolve(key));
});

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  return 'scrypt-v1:' + salt.toString('hex') + ':' + (await passwordKey(password, salt)).toString('hex');
}

export async function checkPassword(password: string, saved: string | undefined) {
  const match = /^scrypt-v1:([a-f0-9]{32}):([a-f0-9]{64})$/.exec(saved ?? '');
  const salt = Buffer.from(match?.[1] ?? '0'.repeat(32), 'hex');
  const expected = Buffer.from(match?.[2] ?? '0'.repeat(64), 'hex');
  return timingSafeEqual(await passwordKey(password, salt), expected) && match !== null;
}

const cookieName = (secure: boolean) => secure ? '__Host-nassij' : 'nassij-recette-loopback';

export function readSession(header: string | undefined, secure: boolean) {
  const matches = (header ?? '').split(';').map((item) => item.trim())
    .filter((item) => item.startsWith(cookieName(secure) + '='));
  const token = matches.length === 1 ? matches[0]?.split('=')[1] : undefined;
  return token && matches[0] === cookieName(secure) + '=' + token && /^[A-Za-z0-9_-]{43}$/.test(token) ? token : undefined;
}

export function sessionCookie(secure: boolean, token?: string) {
  return cookieName(secure) + '=' + (token ?? '') + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' +
    (token ? sessionLifetime : 0) + (secure ? '; Secure' : '');
}

type Account = RowDataPacket & { id: string; password_hash: string; role: string; enabled: number };

export async function loginAttempt(pool: Pool, email: string, attemptSecret: string) {
  const bucket = Math.floor(Date.now() / 60_000);
  const fingerprint = createHmac('sha256', attemptSecret).update('nassij-login-attempt:').update(email).digest();
  const attempts = await transaction(pool, async (db) => {
    await db.execute(
      `INSERT INTO login_attempt VALUES (?,?,1)
       ON DUPLICATE KEY UPDATE attempts=LEAST(attempts+1,9)`, [fingerprint, bucket],
    );
    const [rows] = await db.execute<(RowDataPacket & { attempts: number })[]>(
      'SELECT SUM(attempts) AS attempts FROM login_attempt WHERE account_digest=? AND bucket>=?', [fingerprint, bucket - 1],
    );
    return Number(rows[0]?.attempts ?? 9);
  });
  await pool.execute('DELETE FROM login_attempt WHERE bucket < ?', [bucket - 1]);
  if (attempts > 8) throw new RequestError(429, 'RATE_LIMITED');
}

export async function login(pool: Pool, body: unknown, attemptSecret: string, previous?: string, mfaKey?: Buffer) {
  const parsed = credentials.safeParse(body);
  if (!parsed.success) throw new RequestError(401, 'LOGIN_DENIED');
  const email = parsed.data.email.toLowerCase();
  await loginAttempt(pool, email, attemptSecret);
  const [accounts] = await pool.execute<Account[]>(
    'SELECT id, password_hash, role, enabled FROM account WHERE email=?', [email],
  );
  const account = accounts[0];
  const valid = await checkPassword(parsed.data.password, account?.password_hash);
  if (!account || !valid || !account.enabled) {
    await pool.execute('INSERT INTO audit_event (action) VALUES (?)', ['session.denied']);
    throw new RequestError(401, 'LOGIN_DENIED');
  }
  const token = randomBytes(32).toString('base64url');
  try {
    await transaction(pool, async (db) => {
      const [current] = await db.execute<Account[]>(
        'SELECT id,password_hash,role,enabled FROM account WHERE id=? FOR UPDATE', [account.id],
      );
      if (!current[0]?.enabled || current[0].password_hash !== account.password_hash) {
        throw new RequestError(401, 'LOGIN_DENIED');
      }
      const [enrolled] = await db.execute<RowDataPacket[]>('SELECT account_id FROM identity_credential WHERE account_id=?', [account.id]);
      if (current[0].role === 'individual' || mfaKey || enrolled.length) {
        await consumeSecondFactor(db, account.id, mfaKey, parsed.data.otp);
      }
      if (previous) await db.execute('DELETE FROM session WHERE digest=?', [tokenDigest(previous)]);
      await db.execute('DELETE FROM session WHERE expires_at <= UTC_TIMESTAMP(3)');
      await db.execute(
        'INSERT INTO session VALUES (?,?,TIMESTAMPADD(SECOND,?,UTC_TIMESTAMP(3)))',
        [tokenDigest(token), account.id, sessionLifetime],
      );
      await db.execute('INSERT INTO audit_event (account_id, action) VALUES (?,?)', [account.id, 'session.created']);
    });
  } catch (error) {
    if (error instanceof RequestError) await pool.execute("INSERT INTO audit_event (action) VALUES ('session.denied')");
    throw error;
  }
  return token;
}

export async function requireSession(pool: Pool | PoolConnection, token?: string) {
  if (!token) throw new RequestError(401, 'SESSION_REQUIRED');
  const [accounts] = await pool.execute<(RowDataPacket & { id: string; role: string })[]>(
    `SELECT a.id,a.role FROM session s JOIN account a ON a.id=s.account_id
     WHERE s.digest=? AND s.expires_at > UTC_TIMESTAMP(3) AND a.enabled=1`, [tokenDigest(token)],
  );
  const account = accounts[0];
  if (!account) throw new RequestError(401, 'SESSION_REQUIRED');
  return account;
}

export async function requireTechnicalAdmin(pool: Pool | PoolConnection, token?: string, requireFactor = false) {
  const account = await requireSession(pool, token);
  if (account.role !== 'technical-admin') throw new RequestError(403, 'TECHNICAL_PERMISSION_REQUIRED');
  if (requireFactor) {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT account_id FROM identity_credential WHERE account_id=? AND factor IS NOT NULL AND invitation_digest IS NULL',
      [account.id],
    );
    if (!rows.length) throw new RequestError(401, 'SESSION_REQUIRED');
  }
  return account.id;
}

export async function logout(pool: Pool, token: string | undefined) {
  if (!token) throw new RequestError(401, 'SESSION_REQUIRED');
  const accountId = (await requireSession(pool, token)).id;
  await transaction(pool, async (db) => {
    const [deleted] = await db.execute<ResultSetHeader>('DELETE FROM session WHERE digest=?', [tokenDigest(token)]);
    if (deleted.affectedRows !== 1) throw new RequestError(401, 'SESSION_REQUIRED');
    await db.execute('INSERT INTO audit_event (account_id, action) VALUES (?,?)', [accountId, 'session.revoked']);
  });
}
