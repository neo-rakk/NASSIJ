// Time-based one-time codes, with the seed encrypted at rest and bound to its account.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { Secret, TOTP } from 'otpauth';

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
