// The one way a membership comes into being. Every path (a recorded admission, the confirmation of a file) passes
// here, so a person is checked the same way whichever record or screen the decision starts from.
import { randomUUID } from 'node:crypto';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import { membershipFee } from '../finance/fees.ts';
import { civilToday } from '../profile.ts';
import { domainReady, takeoverState } from '../takeover/records.ts';
import { requireGrant } from './access.ts';
import { admissionBlock, ageOn, civilMajority, identityIndex, interestSet } from './civil.ts';
import { journalIdentity } from './context.ts';
import type { Context } from './context.ts';

export type Admission = {
  person: string;
  reference: string;
  // The file being confirmed: its fee is read from the books, and only reconciled money counts.
  application?: string | undefined;
  // Person and account of whoever decides; none for the local operator, who acts on a recorded proof.
  decider?: { person: string; account: string } | undefined;
  // A membership that predates the application keeps its real date. No payment is demanded or invented for it: what is
  // still owed is taken over as a debt. Only for an existing organisation, and only before it started on NASSIJ.
  since?: string | undefined;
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

async function assertPredates(db: PoolConnection, organisation: string, admission: Admission) {
  const state = await takeoverState(db, organisation);
  if (state.mode !== 'existing' || admission.application || admission.since! > state.operatingFrom) {
    throw new RequestError(409, 'TAKEOVER_NOT_APPLICABLE');
  }
  // Once the memberships are taken over, whoever joins is a new admission and pays as one.
  if (await domainReady(db, organisation, 'memberships')) throw new RequestError(409, 'TAKEOVER_CLOSED');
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
  if (admission.since) await assertPredates(db, organisation, admission);
  // Every new admission reads the books: a typed reference never stands for the money.
  const receivable = admission.since ? undefined : await membershipFee(db, context, admission);
  const id = randomUUID();
  await db.execute(
    `INSERT INTO identity_membership (id,person_id,effective_from,reference,receivable_id)
     VALUES (?,?,COALESCE(?,UTC_TIMESTAMP(3)),?,?)`,
    [id, person, admission.since ?? null, admission.reference, receivable ?? null]);
  if (receivable) {
    await journalIdentity(db, context, {
      actor: decider?.account, action: 'membership.payment-proof', subject: person, reference: receivable,
    });
  }
  return id;
}
