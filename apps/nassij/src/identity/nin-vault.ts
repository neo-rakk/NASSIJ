// Protection of the national identification number: authenticated encryption and a keyed index, under local keys only.
import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from 'node:crypto';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';

export type NinKeys = { active: string; keys: ReadonlyMap<string, Buffer> };

// Eighteen digits, leading zeros kept. A well-formed number proves neither its authenticity nor whose it is.
export function normaliseNin(input: string) {
  const digits = input.replace(/[\s.-]/g, '').replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660));
  if (!/^\d{18}$/.test(digits)) throw new RequestError(422, 'NIN_FORMAT');
  return digits;
}

export function requireKeys(keys: NinKeys | undefined) {
  if (!keys) throw new RequestError(409, 'NIN_KEY_REQUIRED');
  return keys;
}

const derive = (keys: NinKeys, id: string, use: 'encryption' | 'index') => {
  const master = keys.keys.get(id);
  if (!master) throw new RequestError(409, 'NIN_KEY_REQUIRED');
  return Buffer.from(hkdfSync('sha256', master, '', 'nassij:nin:' + use + ':v1', 32));
};

// The holder is authenticated with the value: a sealed number cannot be moved to another record.
export function seal(keys: NinKeys, nin: string, holder: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', derive(keys, keys.active, 'encryption'), iv);
  cipher.setAAD(Buffer.from('nassij:nin:' + holder));
  const data = Buffer.concat([cipher.update(nin, 'utf8'), cipher.final()]);
  return { keyId: keys.active, sealed: Buffer.concat([iv, cipher.getAuthTag(), data]) };
}

export function open(keys: NinKeys, keyId: string, sealed: Buffer, holder: string) {
  const decipher = createDecipheriv('aes-256-gcm', derive(keys, keyId, 'encryption'), sealed.subarray(0, 12));
  decipher.setAAD(Buffer.from('nassij:nin:' + holder));
  decipher.setAuthTag(sealed.subarray(12, 28));
  return Buffer.concat([decipher.update(sealed.subarray(28)), decipher.final()]).toString('utf8');
}

export const fingerprint = (keys: NinKeys, organisation: string, nin: string, keyId = keys.active) =>
  createHmac('sha256', derive(keys, keyId, 'index')).update(organisation + ':' + nin).digest();

export const mask = (nin: string) => '•'.repeat(nin.length - 4) + nin.slice(-4);
