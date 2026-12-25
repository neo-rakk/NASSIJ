import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { Secret, TOTP } from 'otpauth';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';

const context = (account: string) => Buffer.from('nassij:totp:v1:' + account);

export function encryptFactor(seed: Secret, key: Buffer, account: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(context(account));
  const data = Buffer.concat([cipher.update(Buffer.from(seed.buffer)), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]);
}

export function readFactor(value: Buffer, key: Buffer, account: string) {
  const cipher = createDecipheriv('aes-256-gcm', key, value.subarray(0, 12));
  cipher.setAAD(context(account));
  cipher.setAuthTag(value.subarray(12, 28));
  const clear = Buffer.concat([cipher.update(value.subarray(28)), cipher.final()]);
  return new Secret({ buffer: new Uint8Array(clear).buffer });
}

export function authenticator(seed: Secret, label: string) {
  return new TOTP({ issuer: 'NASSIJ', label, secret: seed, algorithm: 'SHA1', digits: 6, period: 30 });
}

export function totpStep(seed: Secret, code: string, previous: number | null, time = Date.now()) {
  if (!/^\d{6}$/.test(code)) return null;
  const delta = authenticator(seed, '').validate({ token: code, timestamp: time, window: 1 });
  if (delta === null) return null;
  const step = Math.floor(time / 30000) + delta;
  return previous === null || step > previous ? step : null;
}

export async function consumeSecondFactor(db: PoolConnection, account: string, key: Buffer | undefined, code: string | undefined) {
  const [rows] = await db.execute<(RowDataPacket & { factor: Buffer | null; last_step: number | null })[]>(
    'SELECT factor,last_step FROM identity_credential WHERE account_id=? FOR UPDATE', [account],
  );
  const state = rows[0];
  if (!state?.factor || !key || !code) throw new RequestError(401, 'LOGIN_DENIED');
  let step: number | null;
  try {
    step = totpStep(readFactor(state.factor, key, account), code, state.last_step === null ? null : Number(state.last_step));
  } catch {
    throw new RequestError(401, 'LOGIN_DENIED');
  }
  if (step === null) throw new RequestError(401, 'LOGIN_DENIED');
  await db.execute('UPDATE identity_credential SET last_step=? WHERE account_id=?', [step, account]);
}
