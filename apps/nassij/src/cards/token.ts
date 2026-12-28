import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';

const cardToken = z.string().regex(/^NASSIJ1:[0-9a-f-]{36}\.[A-Za-z0-9_-]{43}$/);
const signature = (key: Buffer, installation: string, id: string) => createHmac('sha256', key)
  .update('nassij/member-card/v1\0').update(installation).update('\0').update(id).digest('base64url');

export function encodeCard(key: Buffer | undefined, installation: string, id: string) {
  if (!key) throw new RequestError(409, 'CARD_KEY_REQUIRED');
  return 'NASSIJ1:' + id + '.' + signature(key, installation, id);
}

export function decodeCard(key: Buffer | undefined, installation: string, value: string) {
  if (!key || !cardToken.safeParse(value).success) return undefined;
  const id = value.slice(8, 44);
  if (!z.uuid().safeParse(id).success) return undefined;
  const expected = Buffer.from(encodeCard(key, installation, id));
  const supplied = Buffer.from(value);
  return expected.length === supplied.length && timingSafeEqual(expected, supplied) ? id : undefined;
}

// Harmless synthetic QR for reader input diagnostics; never accepted by decodeCard.
export const diagnosticCode = 'NASSIJ-DIAG-V1';
