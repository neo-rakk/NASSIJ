// Time-based one-time codes, with the seed encrypted at rest and bound to its account.
import { Secret, TOTP } from 'otpauth';
import { sealBytes, openSealedBytes } from './sealed.ts';

const context = (account: string) => Buffer.from('nassij:totp:v1:' + account);

export function encryptFactor(seed: Secret, key: Buffer, account: string) {
  return sealBytes(Buffer.from(seed.buffer), key, context(account));
}

export function readFactor(value: Buffer, key: Buffer, account: string) {
  const clear = openSealedBytes(value, key, context(account));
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
