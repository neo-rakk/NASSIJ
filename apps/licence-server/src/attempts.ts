// NL-05. Failed sign-ins are counted per account and address, per address, and per account for unknown devices.
// A stranger therefore blocks their own address, never the holder's usual device, and never a second factor they
// cannot reach without the password.
import { randomBytes } from 'node:crypto';
import { isIPv6 } from 'node:net';
import type { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { RequestError } from '../../../packages/shared/src/runtime.ts';
import { digest } from './register.ts';

export type Source = { address: string; device?: string };
type Kind = 'customer' | 'operator';
const perPair = 5;
const perAddress = 30;
const perAccount = 50;
const perFactor = 5;
const window = 'UTC_TIMESTAMP(3)-INTERVAL 15 MINUTE';

const accountKey = (kind: Kind, email: string) => digest(kind + ':' + email.toLowerCase());

// One subscriber usually holds a whole IPv6 /64.
function network(address: string) {
  if (!isIPv6(address) || address.startsWith('::ffff:')) return address;
  const [head, tail = ''] = address.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups = [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return groups.slice(0, 4).map((group) => parseInt(group, 16).toString(16)).join(':') + '::/64';
}

async function count(pool: Pool, where: string, values: (Buffer | number)[]) {
  const [rows] = await pool.execute<(RowDataPacket & { total: number })[]>(
    `SELECT COUNT(*) AS total FROM sign_in_failure WHERE ${where} AND failed_at>${window}`, values);
  return Number(rows[0]!.total);
}

async function reserve(pool: Pool, account: Buffer, source: Buffer, factor: boolean) {
  const [result] = await pool.execute<ResultSetHeader>(
    'INSERT INTO sign_in_failure (account,source,factor) VALUES (?,?,?)', [account, source, factor]);
  return result.insertId;
}

const forget = (pool: Pool, id: number) => pool.execute('DELETE FROM sign_in_failure WHERE id=?', [id]);

// The try is counted before the password is checked, so simultaneous tries cannot pass the limit together.
export async function attempting<T>(pool: Pool, kind: Kind, email: string, from: Source, work: () => Promise<T>) {
  const account = accountKey(kind, email);
  const [known] = from.device ? await pool.execute<RowDataPacket[]>(
    'SELECT 1 FROM known_device WHERE account=? AND token_digest=? AND expires_at>UTC_TIMESTAMP(3)',
    [account, digest(from.device)]) : [[]];
  const source = digest(known.length ? 'device:' + from.device : 'address:' + network(from.address));
  await pool.query(`DELETE FROM sign_in_failure WHERE failed_at<=${window} LIMIT 1000`);
  const own = await reserve(pool, account, source, false);
  if (await count(pool, 'account=? AND source=? AND factor=0', [account, source]) > perPair ||
    !known.length && (await count(pool, 'source=? AND factor=0', [source]) > perAddress ||
      await count(pool, 'account=? AND factor=0', [account]) > perAccount)) {
    await forget(pool, own);
    throw new RequestError(429, 'RATE_LIMITED');
  }
  try {
    const result = await work();
    await pool.execute('DELETE FROM sign_in_failure WHERE account=? AND source=?', [account, source]);
    return result;
  } catch (error) {
    if (!(error instanceof RequestError) || error.code !== 'LOGIN_DENIED') await forget(pool, own);
    throw error;
  }
}

// Reached only with the right password: counted for the whole account, wherever the tries come from.
export async function secondFactor<T>(pool: Pool, kind: Kind, email: string, check: () => T | null | Promise<T | null>) {
  const account = accountKey(kind, email);
  const own = await reserve(pool, account, digest('factor'), true);
  if (await count(pool, 'account=? AND factor=1', [account]) > perFactor) {
    await forget(pool, own);
    throw new RequestError(429, 'RATE_LIMITED');
  }
  const passed = await check();
  if (passed === null) throw new RequestError(401, 'LOGIN_DENIED');
  await pool.execute('DELETE FROM sign_in_failure WHERE account=? AND factor=1', [account]);
  return passed;
}

// The password asked again inside a session. Counted apart from sign-in, so it never closes the way in.
export async function confirming(pool: Pool, kind: Kind, subject: string, check: () => Promise<boolean>) {
  const account = accountKey(kind, 'confirm:' + subject);
  const source = digest('confirm');
  await pool.query(`DELETE FROM sign_in_failure WHERE failed_at<=${window} LIMIT 1000`);
  const own = await reserve(pool, account, source, false);
  if (await count(pool, 'account=? AND factor=0', [account]) > perPair) {
    await forget(pool, own);
    throw new RequestError(429, 'RATE_LIMITED');
  }
  if (!await check()) throw new RequestError(401, 'PASSWORD_DENIED');
  await pool.execute('DELETE FROM sign_in_failure WHERE account=?', [account]);
}

// Marks a browser that has just signed in. Only the digest is kept.
export async function rememberDevice(pool: Pool, kind: Kind, email: string) {
  const token = randomBytes(32).toString('base64url');
  await pool.query('DELETE FROM known_device WHERE expires_at<=UTC_TIMESTAMP(3) LIMIT 100');
  await pool.execute('INSERT INTO known_device VALUES (?,?,UTC_TIMESTAMP(3)+INTERVAL 90 DAY)',
    [accountKey(kind, email), digest(token)]);
  return token;
}
