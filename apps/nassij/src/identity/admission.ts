// The one way a membership comes into being. Every path (a recorded admission, the confirmation of a file) passes
// here, so a person is checked the same way whichever record or screen the decision starts from.
import { randomUUID } from 'node:crypto';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import { isSportsClub } from '../activities/rules.ts';
import { assertApplicationSettled } from '../finance/receivables.ts';
import { civilToday } from '../profile.ts';
import { requireGrant } from './access.ts';
import { admissionBlock, ageOn, civilMajority, identityIndex, interestSet } from './civil.ts';
import { journalIdentity } from './context.ts';
import type { Context } from './context.ts';

export type Admission = {
  person: string;
  reference: string;
  // The file being confirmed: its fee is read from the books, and only reconciled money counts.
  application?: string | undefined;
  // Declared proof of the statutory fee, for an admission recorded without a file.
  paymentReference?: string | undefined;
  // Person and account of whoever decides; none for the local operator, who acts on a recorded proof.
  decider?: { person: string; account: string } | undefined;
  // True once the representation of a minor was verified on the file being confirmed.
  representationVerified?: boolean;
};

async function membershipsOf(db: PoolConnection, person: string) {
  const [rows] = await db.execute<(RowDataPacket & { ended_at: string | null })[]>(
    'SELECT ended_at FROM identity_membership WHERE person_id=?', [person]);
  return { any: rows.length > 0, running: rows.some((row) => row.ended_at === null) };
}

// A member under another record, today or before, is the same member until someone tells the two apart. A typed
// reference does not: only a recorded verdict or a verified number does.
async function assertSingleHistory(db: PoolConnection, organisation: string, person: string, known: boolean) {
  const index = await identityIndex(db, organisation);
  for (const other of index.expand([person])) {
    if (other === person) continue;
    const theirs = await membershipsOf(db, other);
    if (theirs.running || theirs.any && !known) throw new RequestError(409, 'DUPLICATE_SUSPECTED');
  }
}

async function assertRepresented(db: PoolConnection, admission: Admission) {
  if (admission.representationVerified) return;
  const [rows] = await db.execute<(RowDataPacket & { birth_date: string })[]>(
    'SELECT birth_date FROM person_civil WHERE person_id=?', [admission.person]);
  if (!rows[0] || ageOn(rows[0].birth_date, civilToday()) >= civilMajority) return;
  const [authority] = await db.execute<RowDataPacket[]>(
    `SELECT id FROM family_authority WHERE person_id=? AND kind='represent' AND revoked_at IS NULL
     AND starts_at<=UTC_TIMESTAMP(3) AND ends_at>UTC_TIMESTAMP(3)`, [admission.person]);
  if (!authority.length) throw new RequestError(409, 'REPRESENTATION_UNVERIFIED');
}

// Returns the new membership, or nothing when the record is already a member: what is running is left as it is.
// The caller holds the installation lock, which makes two concurrent admissions decide one after the other.
export async function admitMember(db: PoolConnection, context: Context, admission: Admission) {
  const { person, decider } = admission;
  const organisation = context.organisationId;
  if (decider) {
    await requireGrant(db, decider.person, 'membership.manage');
    if ((await interestSet(db, organisation, decider.person)).has(person)) {
      throw new RequestError(403, 'DECIDER_CONFLICT');
    }
  }
  const blocked = await admissionBlock(db, organisation, person);
  if (blocked) throw new RequestError(409, blocked);
  const own = await membershipsOf(db, person);
  if (own.running) return undefined;
  await assertSingleHistory(db, organisation, person, own.any);
  await assertRepresented(db, admission);
  if (isSportsClub(context.profile)) {
    if (admission.application) await assertApplicationSettled(db, admission.application);
    else if (!admission.paymentReference) throw new RequestError(409, 'PAYMENT_PROOF_REQUIRED');
  }
  const id = randomUUID();
  await db.execute('INSERT INTO identity_membership (id,person_id,effective_from,reference) VALUES (?,?,UTC_TIMESTAMP(3),?)',
    [id, person, admission.reference]);
  if (admission.paymentReference) {
    await journalIdentity(db, context, {
      actor: decider?.account, action: 'membership.payment-proof', subject: person, reference: admission.paymentReference,
    });
  }
  return id;
}
