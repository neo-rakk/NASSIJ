// The standing of an organisation and of its titles (D-110 to D-114). Expiry comes from the date alone; suspension
// is temporary; revocation is final unless the publisher decides otherwise; a released domain leaves the title whole.
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { transaction } from '../../../packages/shared/src/database.ts';
import { RequestError } from '../../../packages/shared/src/runtime.ts';
import { notify } from './mail.ts';
import type { NoticeKind } from './mail.ts';
import { grantOffered } from './versions.ts';

// Spelling is not identity: accents, case, spacing, punctuation, digit scripts and Arabic letter forms are ignored.
export function identityKey(value: string | null | undefined) {
  return (value ?? '').normalize('NFKD').replace(/[\p{M}\u0640]/gu, '').toLowerCase()
    .replace(/ى/g, 'ي').replace(/ة/g, 'ه')
    .replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (digit) => String(digit.charCodeAt(0) & 0xf))
    .replace(/[^\p{L}\p{N}]/gu, '');
}

type Held = RowDataPacket & { customer_id: string; organisation_name: string; registration_number: string | null };

// No free title is issued automatically to an organisation that has one suspended, or revoked and not released by the
// publisher, whatever account or address asks.
export async function assertNotBlocked(db: PoolConnection, customer: string) {
  const [own] = await db.execute<Held[]>(
    'SELECT organisation_name,registration_number FROM customer WHERE id=?', [customer]);
  const name = identityKey(own[0]!.organisation_name);
  const number = identityKey(own[0]!.registration_number);
  const [blocking] = await db.query<Held[]>(
    `SELECT t.customer_id,c.organisation_name,c.registration_number FROM title t JOIN customer c ON c.id=t.customer_id
     WHERE t.suspended_at IS NOT NULL OR t.revoked_at IS NOT NULL AND t.reissue_allowed_at IS NULL`);
  if (blocking.some((held) => held.customer_id === customer || identityKey(held.organisation_name) === name ||
    number !== '' && identityKey(held.registration_number) === number)) {
    throw new RequestError(409, 'REISSUE_BLOCKED');
  }
}

type Decision = { titleId: string; operator: string; reason: string };

// An act of the publisher on one title: applies only from the expected state, and is always journalled.
function decide(change: string, expected: string, action: string, notice: NoticeKind,
  then?: (db: PoolConnection, title: string) => Promise<unknown>) {
  return (pool: Pool, input: Decision) => transaction(pool, async (db) => {
    const [result] = await db.execute<ResultSetHeader>(
      `UPDATE title SET ${change} WHERE id=? AND ${expected}`,
      change.includes('?') ? [input.reason, input.titleId] : [input.titleId]);
    if (!result.affectedRows) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
    await then?.(db, input.titleId);
    await db.execute('INSERT INTO commerce_event (subject_id,action,actor,detail) VALUES (?,?,?,?)',
      [input.titleId, action, input.operator, JSON.stringify({ reason: input.reason })]);
    const [owners] = await db.execute<Held[]>('SELECT customer_id FROM title WHERE id=?', [input.titleId]);
    await notify(db, owners[0]!.customer_id, notice);
    return { titleId: input.titleId, action };
  });
}

export const suspendTitle = decide('suspended_at=UTC_TIMESTAMP(3),suspension_reason=?',
  'revoked_at IS NULL AND suspended_at IS NULL', 'title.suspended', 'suspended');
export const resumeTitle = decide('suspended_at=NULL,suspension_reason=NULL',
  'suspended_at IS NOT NULL', 'title.resumed', 'resumed', grantOffered);
export const reinstateTitle = decide('revoked_at=NULL,revocation_reason=NULL,reissue_allowed_at=NULL',
  'revoked_at IS NOT NULL', 'title.reinstated', 'resumed', grantOffered);
export const allowReissue = decide('reissue_allowed_at=UTC_TIMESTAMP(3)',
  'revoked_at IS NOT NULL AND reissue_allowed_at IS NULL', 'title.reissue-allowed', 'reissue-allowed');
