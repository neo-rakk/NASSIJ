import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

export function sealBytes(value: Buffer, key: Buffer, context: Buffer) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv).setAAD(context);
  const data = Buffer.concat([cipher.update(value), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]);
}

export function openSealedBytes(value: Buffer, key: Buffer, context: Buffer) {
  const cipher = createDecipheriv('aes-256-gcm', key, value.subarray(0, 12)).setAAD(context);
  cipher.setAuthTag(value.subarray(12, 28));
  return Buffer.concat([cipher.update(value.subarray(28)), cipher.final()]);
}
