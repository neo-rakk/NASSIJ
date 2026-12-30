// The standing of an organisation and of its titles (D-110 to D-114). Expiry comes from the date alone; suspension
// is temporary; revocation is final unless the publisher decides otherwise; a released domain leaves the title whole.
import { createHash } from 'node:crypto';
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { editionServes } from '../../../packages/contracts/src/editions.ts';
import type { Edition, Nature } from '../../../packages/contracts/src/editions.ts';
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

type Organisation = RowDataPacket & {
  customer_id: string; organisation_name: string; nature: Nature;
  registration_number: string | null; registration_authority: string | null; registration_scope: string | null;
  official_name_fr: string | null; official_name_ar: string | null;
  registration_reviewed_at: string | null;
  registration_wilaya: number | null; review_flagged_at: string | null; changed_at: string;
};
const organisation = `c.organisation_name,c.nature,c.official_name_fr,c.official_name_ar,
  c.registration_number,c.registration_authority,c.registration_scope,c.registration_wilaya,c.review_flagged_at,c.registration_reviewed_at`;

// A number means something only with the authority that issued it: the level of that authority and, below the
// national level, its wilaya. The number alone is never taken as unique.
function reference(row: Organisation) {
  const number = identityKey(row.registration_number);
  if (!number) return '';
  const local = row.registration_scope === 'commune' || row.registration_scope === 'wilaya';
  return [row.registration_scope, local ? row.registration_wilaya : '', number].join('/');
}

const sameReference = (a: Organisation, b: Organisation) => reference(a) !== '' && reference(a) === reference(b);
const sameName = (a: Organisation, b: Organisation) => identityKey(a.organisation_name) === identityKey(b.organisation_name);

async function own(db: PoolConnection, customer: string) {
  const [rows] = await db.execute<Organisation[]>(
    `SELECT c.id AS customer_id,${organisation} FROM customer c WHERE c.id=?`, [customer]);
  if (!rows[0]) throw new RequestError(404, 'NOT_FOUND');
  return rows[0];
}

// A definitive decision follows the documented registration, not a spelling or a display name.
function registrationKey(row: Organisation) {
  const identity = reference(row);
  const authority = identityKey(row.registration_authority);
  return identity && authority && row.registration_scope && row.registration_wilaya
    ? createHash('sha256').update(JSON.stringify([identity, authority])).digest()
    : null;
}

// Legal decisions and the operations that grant rights share the free-issue lock.
export const lockFreeDecisions = (db: PoolConnection) => db.query('SELECT singleton FROM free_issue_lock FOR UPDATE');

export async function holderNature(db: PoolConnection, customer: string): Promise<Nature> {
  const holder = await own(db, customer);
  const [confirmed] = await db.execute<(RowDataPacket & { nature: Nature })[]>(
    `SELECT nature FROM confirmed_sport_club WHERE cleared_at IS NULL AND (customer_id=? OR registration_key=?)
      ORDER BY confirmed_at DESC,registration_key LIMIT 1`,
    [customer, registrationKey(holder)]);
  return confirmed[0]?.nature ?? holder.nature;
}

export async function assertHolderEdition(db: PoolConnection, customer: string, edition: Edition) {
  if (edition === 'essentiel' && !editionServes(edition, await holderNature(db, customer))) {
    throw new RequestError(409, 'OFFER_NOT_ELIGIBLE');
  }
}

export async function confirmSportClub(pool: Pool, input: {
  customerId: string; nature: Exclude<Nature, 'association'>; operator: string; reason: string;
}) {
  return transaction(pool, async (db) => {
    await lockFreeDecisions(db);
    const holder = await own(db, input.customerId);
    const key = registrationKey(holder);
    if (!key) throw new RequestError(422, 'REGISTRATION_REQUIRED');
    const [existing] = await db.execute<RowDataPacket[]>(
      'SELECT 1 FROM confirmed_sport_club WHERE registration_key=? AND cleared_at IS NULL', [key]);
    if (existing.length) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
    await db.execute(`INSERT INTO confirmed_sport_club (registration_key,customer_id,nature) VALUES (?,?,?)
      ON DUPLICATE KEY UPDATE customer_id=VALUES(customer_id),nature=VALUES(nature),confirmed_at=UTC_TIMESTAMP(3),cleared_at=NULL`,
      [key, holder.customer_id, input.nature]);
    await db.execute('INSERT INTO commerce_event (subject_id,action,actor,detail) VALUES (?,?,?,?)',
      [holder.customer_id, 'customer.csa-confirmed', input.operator,
        JSON.stringify({ nature: input.nature, reason: input.reason })]);
  });
}

export async function correctSportClub(pool: Pool, input: { customerId: string; operator: string; reason: string }) {
  return transaction(pool, async (db) => {
    await lockFreeDecisions(db);
    const holder = await own(db, input.customerId);
    const [updated] = await db.execute<ResultSetHeader>(`UPDATE confirmed_sport_club SET cleared_at=UTC_TIMESTAMP(3)
      WHERE registration_key=? AND customer_id=? AND cleared_at IS NULL`, [registrationKey(holder), holder.customer_id]);
    if (!updated.affectedRows) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
    await db.execute('INSERT INTO commerce_event (subject_id,action,actor,detail) VALUES (?,?,?,?)',
      [holder.customer_id, 'customer.csa-corrected', input.operator, JSON.stringify({ reason: input.reason })]);
  });
}

// Titles of this organisation, under any account, that are suspended, or revoked and not released by the publisher.
async function withdrawn(db: PoolConnection, asking: Organisation) {
  const [rows] = await db.query<Organisation[]>(
    `SELECT t.customer_id,COALESCE(t.revoked_at,t.suspended_at) AS changed_at,${organisation}
     FROM title t JOIN customer c ON c.id=t.customer_id
     WHERE t.suspended_at IS NOT NULL OR t.revoked_at IS NOT NULL AND t.reissue_allowed_at IS NULL`);
  return rows.filter((held) => held.customer_id === asking.customer_id || sameName(held, asking) || sameReference(held, asking));
}

// A name is an indication for review, never proof of legal status. Keep word boundaries.
const csaNameV1 = /(?:^| )(?:csa|c s a|clubs? (?:sportifs?|omnisports?|de sport) amateurs?|(?:ال)?ناد(?:ي)? (?:ال)?رياضي (?:(?:ال)?هاوي|للهواه))(?= |$)/u;

function suggestsCsa(name: string) {
  const words = name.normalize('NFKD').replace(/[\p{M}\p{Cf}\u0640]/gu, '').toLowerCase()
    .replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  return csaNameV1.test(words);
}

type ReviewReason = 'revoked-before' | 'duplicate' | 'flagged' | 'csa-name-v1' | 'identity-incomplete';

function identityReasons(holder: Organisation): ReviewReason[] {
  if (holder.registration_reviewed_at) return [];
  const names = [holder.organisation_name, holder.official_name_fr, holder.official_name_ar];
  const reasons: ReviewReason[] = [];
  if (names.some((name) => name !== null && suggestsCsa(name))) reasons.push('csa-name-v1');
  if (!holder.official_name_fr || !holder.official_name_ar || !registrationKey(holder)) reasons.push('identity-incomplete');
  return reasons;
}

export async function renewalIdentityReasons(db: PoolConnection, customer: string) {
  return identityReasons(await own(db, customer));
}

// What keeps a free request from being granted automatically: a person then examines the supporting documents.
export async function reviewReasons(db: PoolConnection, customer: string) {
  const asking = await own(db, customer);
  const reasons: ReviewReason[] = [];
  if ((await withdrawn(db, asking)).length) reasons.push('revoked-before');
  const [others] = await db.execute<Organisation[]>(
    `SELECT t.customer_id,${organisation} FROM title t JOIN customer c ON c.id=t.customer_id
     WHERE t.edition='essentiel' AND t.revoked_at IS NULL AND t.customer_id<>?`, [customer]);
  // Homonyms are common: a name alone counts only within one wilaya, or when a wilaya is unknown.
  if (others.some((held) => sameReference(held, asking) || sameName(held, asking) && (!held.registration_wilaya ||
    !asking.registration_wilaya || held.registration_wilaya === asking.registration_wilaya))) reasons.push('duplicate');
  if (asking.review_flagged_at) reasons.push('flagged');
  return [...reasons, ...identityReasons(asking)];
}

// A free renewal stops if the organisation was suspended or revoked after this title was issued.
export async function assertNotBlocked(db: PoolConnection, customer: string, issuedAt: string) {
  if ((await withdrawn(db, await own(db, customer))).some((held) => held.changed_at > issuedAt)) {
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
    const [owners] = await db.execute<(RowDataPacket & { customer_id: string })[]>('SELECT customer_id FROM title WHERE id=?', [input.titleId]);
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

// The publisher's own suspicion: the free requests of a flagged organisation are examined, whatever they declare.
function flag(flagged: boolean) {
  return (pool: Pool, input: { customerId: string; operator: string; reason: string }) => transaction(pool, async (db) => {
    const [result] = await db.execute<ResultSetHeader>(
      `UPDATE customer SET review_flagged_at=${flagged ? 'UTC_TIMESTAMP(3)' : 'NULL'},review_flag_reason=?
       WHERE id=? AND review_flagged_at IS ${flagged ? '' : 'NOT '}NULL`, [flagged ? input.reason : null, input.customerId]);
    if (!result.affectedRows) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
    await db.execute('INSERT INTO commerce_event (subject_id,action,actor,detail) VALUES (?,?,?,?)',
      [input.customerId, flagged ? 'customer.review-flagged' : 'customer.review-unflagged', input.operator,
        JSON.stringify({ reason: input.reason })]);
    return { customerId: input.customerId };
  });
}

export const flagCustomer = flag(true);
export const unflagCustomer = flag(false);

