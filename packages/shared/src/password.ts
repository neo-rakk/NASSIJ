import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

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
