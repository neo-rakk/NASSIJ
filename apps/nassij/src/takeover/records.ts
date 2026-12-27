// The common trace of what predates the application. Every engine that takes over existing data records here where it
// comes from, on what proof, and whether someone else has verified it. Nothing is ever dated back: the real date of
// origin stands beside the date of recording and the date the organisation started to operate on NASSIJ.
import { randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import { reference } from '../identity/access.ts';
import { civilToday } from '../profile.ts';
import { domainCodes } from './domains.ts';
import type { TakeoverDomain } from './domains.ts';

export const provenances = ['original', 'certified-copy', 'copy', 'register', 'declaration'] as const;
type RecordStatus = 'declared' | 'verified' | 'disputed' | 'rejected';
export const domainStates = ['todo', 'in-progress', 'complete', 'not-applicable'] as const;
export type DomainState = (typeof domainStates)[number];

export const originInput = z.strictObject({
  domain: z.enum(domainCodes), subjectType: z.string().regex(/^[a-z][a-z-]{1,39}$/),
  subjectId: z.string().min(1).max(64).optional(), label: z.string().trim().min(1).max(200),
  // Left out when the date is not established: it is never guessed.
  originDate: z.iso.date().optional(), provenance: z.enum(provenances), evidence: reference,
  details: z.record(z.string().max(40), z.string().max(1000)).optional(),
});
export type Origin = z.infer<typeof originInput>;

// What a declared mandate states: rights and governance records must match it.
export const mandateDetails = z.object({ person: z.string(), organ: z.string(), function: z.string(),
  startsOn: z.iso.date(), endsOn: z.iso.date() });
export const obligationDetails = z.object({ organ: z.string(), function: z.string(), dueOn: z.iso.date() });
export const detailsOf = (value: unknown): unknown => typeof value === 'string' ? JSON.parse(value) : value;
export const sameName = (left: string, right: string) => {
  const plain = (name: string) => name.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
  return plain(left) === plain(right);
};

// Who acted: a signed-in account, or the operator of the server with its proof.
export type Author = { account: string } | { operator: string };
const authorKey = (author: Author) => 'account' in author ? author.account : 'operator:' + author.operator;

export type Takeover = {
  mode: 'new' | 'existing'; foundedOn: string | null; approvedOn: string | null; operatingFrom: string;
};

export async function takeoverState(db: Pool | PoolConnection, organisation: string): Promise<Takeover> {
  const [rows] = await db.execute<(RowDataPacket & Takeover)[]>(
    `SELECT mode,founded_on AS foundedOn,approved_on AS approvedOn,operating_from AS operatingFrom
     FROM takeover WHERE organisation_id=?`, [organisation],
  );
  // Installed before the takeover existed: nothing was declared as pre-existing.
  return rows[0] ?? { mode: 'new', foundedOn: null, approvedOn: null, operatingFrom: '' };
}

export async function domainStatesOf(db: Pool | PoolConnection, organisation: string) {
  const [rows] = await db.execute<(RowDataPacket & { domain: TakeoverDomain; state: DomainState })[]>(
    'SELECT domain,state FROM takeover_domain WHERE organisation_id=?', [organisation],
  );
  return new Map(rows.map((row) => [row.domain, row.state]));
}

export async function domainReady(db: Pool | PoolConnection, organisation: string, domain: TakeoverDomain) {
  if ((await takeoverState(db, organisation)).mode === 'new') return true;
  const state = (await domainStatesOf(db, organisation)).get(domain);
  return state === 'complete' || state === 'not-applicable';
}

// Called by an operation that would rest on data of this domain: it waits until the takeover of it is closed.
export async function assertDomainReady(db: Pool | PoolConnection, organisation: string, domain: TakeoverDomain) {
  if (!await domainReady(db, organisation, domain)) throw new RequestError(409, 'TAKEOVER_INCOMPLETE');
}

export async function recordOrigin(db: PoolConnection, organisation: string, entry: Origin, author: Author) {
  if (entry.originDate && entry.originDate > civilToday()) throw new RequestError(422, 'INVALID_DATE_RANGE');
  const id = randomUUID();
  if (entry.subjectId) {
    const [held] = await db.execute<RowDataPacket[]>(
      'SELECT id FROM takeover_record WHERE organisation_id=? AND domain=? AND subject_type=? AND subject_id=?',
      [organisation, entry.domain, entry.subjectType, entry.subjectId],
    );
    if (held.length) throw new RequestError(409, 'DUPLICATE_SUSPECTED');
  }
  await db.execute(
    `INSERT INTO takeover_record
      (id,organisation_id,domain,subject_type,subject_id,label,origin_date,provenance,evidence,details,recorded_by)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    [id, organisation, entry.domain, entry.subjectType, entry.subjectId ?? null, entry.label, entry.originDate ?? null,
      entry.provenance, entry.evidence, entry.details ? JSON.stringify(entry.details) : null, authorKey(author)],
  );
  // A domain closed earlier is open again as soon as something unverified enters it.
  await db.execute(
    `INSERT INTO takeover_domain (organisation_id,domain,state,reference,decided_by) VALUES (?,?,'in-progress',?,?)
     ON DUPLICATE KEY UPDATE state='in-progress',reference=VALUES(reference),decided_by=VALUES(decided_by)`,
    [organisation, entry.domain, entry.evidence, authorKey(author)],
  );
  return id;
}

export type TakeoverRecord = RowDataPacket & {
  id: string; domain: TakeoverDomain; subject_type: string; subject_id: string | null; label: string;
  origin_date: string | null; recorded_at: string; provenance: (typeof provenances)[number]; evidence: string;
  status: RecordStatus; details: unknown; recorded_by: string; verified_at: string | null;
};

export async function requireRecord(db: PoolConnection, organisation: string, id: string) {
  const [rows] = await db.execute<TakeoverRecord[]>(
    'SELECT * FROM takeover_record WHERE id=? AND organisation_id=? FOR UPDATE', [id, organisation],
  );
  if (!rows[0]) throw new RequestError(404, 'NOT_FOUND');
  return rows[0];
}

// Verified by someone other than the one who declared it, against a proof that is named.
export async function verifyRecord(db: PoolConnection, organisation: string, id: string,
  verdict: 'verified' | 'disputed' | 'rejected', proof: string, author: Author) {
  const record = await requireRecord(db, organisation, id);
  if (record.status === 'rejected' || record.status === verdict) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  if (verdict === 'verified' && record.recorded_by === authorKey(author)) throw new RequestError(403, 'TAKEOVER_SELF_VERIFICATION');
  await db.execute(
    `UPDATE takeover_record SET status=?,verified_by=?,verified_at=UTC_TIMESTAMP(3),verification_reference=?
     WHERE id=?`, [verdict, authorKey(author), proof, id],
  );
  // A contested element reopens a domain that had been closed on it.
  if (verdict === 'disputed') {
    await db.execute(
      `UPDATE takeover_domain SET state='in-progress',reference=?,decided_by=?
       WHERE organisation_id=? AND domain=? AND state<>'in-progress'`,
      [proof, authorKey(author), organisation, record.domain],
    );
  }
  return record;
}

// Closing a domain states that what operations rely on has been verified. Archives can keep arriving afterwards.
export async function setDomainState(db: PoolConnection, organisation: string, domain: TakeoverDomain,
  state: DomainState, proof: string, author: Author) {
  if (state === 'complete' || state === 'not-applicable') {
    const [open] = await db.execute<(RowDataPacket & { total: number })[]>(
      `SELECT COUNT(*) AS total FROM takeover_record WHERE organisation_id=? AND domain=?
       AND status IN (${state === 'complete' ? "'declared','disputed'" : "'declared','disputed','verified'"})`,
      [organisation, domain],
    );
    if (Number(open[0]!.total)) throw new RequestError(409, 'TAKEOVER_INCOMPLETE');
  }
  await db.execute(
    `INSERT INTO takeover_domain (organisation_id,domain,state,reference,decided_by) VALUES (?,?,?,?,?)
     ON DUPLICATE KEY UPDATE state=VALUES(state),reference=VALUES(reference),decided_by=VALUES(decided_by)`,
    [organisation, domain, state, proof, authorKey(author)],
  );
}
