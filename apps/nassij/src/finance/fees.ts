// The one rule of mandatory fees, for every way into a membership, an activity or a group. Where a fee conditions the
// decision, only money reconciled in the books, or a debt an approver reduced with a reason, satisfies it.
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import { isSportsClub } from '../activities/rules.ts';
import { identityIndex } from '../identity/civil.ts';
import type { Context } from '../identity/context.ts';
import { receivableBalance } from './balances.ts';

type Debt = RowDataPacket & { id: string; required_now: number | null; amount_state: string | null };
const marks = (values: readonly unknown[]) => values.map(() => '?').join();

// What must be reconciled now: the whole debt, unless an approver authorised a smaller first part.
async function missing(db: PoolConnection, debt: Debt) {
  if (debt.amount_state === 'pending') return 'AMOUNT_NOT_APPROVED';
  const balance = await receivableBalance(db, debt.id);
  return balance.paid < Math.min(balance.due, Number(debt.required_now ?? balance.due)) ? 'PAYMENT_NOT_VERIFIED' : undefined;
}

// Joining owes the contribution in a sports club (Q04-02), and wherever the organisation configured it as required.
export async function membershipDue(db: PoolConnection, context: Pick<Context, 'organisationId' | 'profile'>) {
  if (isSportsClub(context.profile)) return true;
  const [rows] = await db.execute<(RowDataPacket & { value: number })[]>(
    `SELECT value FROM configuration_value WHERE organisation_id=? AND parameter='membership-fee-required'
     ORDER BY version DESC LIMIT 1`, [context.organisationId]);
  return rows[0]?.value === 1;
}

// The fee of a file is owed for a paying offer, and for joining where the contribution is due.
export async function assertApplicationSettled(db: PoolConnection, application: string) {
  const [rows] = await db.execute<Debt[]>(
    'SELECT id,required_now,amount_state FROM finance_receivable WHERE application_id=? AND cancelled_at IS NULL FOR UPDATE',
    [application]);
  if (!rows[0]) throw new RequestError(409, 'PAYMENT_REQUIRED');
  const refusal = await missing(db, rows[0]);
  if (refusal) throw new RequestError(409, refusal);
  return rows[0].id;
}

// Offers in force say whether something is charged; once all are closed, the past ones still do.
async function charged(db: PoolConnection, filter: string, value: string) {
  const [rows] = await db.execute<(RowDataPacket & { fee_required: number })[]>(
    `SELECT fee_required FROM activity_offer WHERE ${filter}=? AND state<>'draft'
     ${filter === 'organisation_id' ? "AND kind='membership'" : ''}
     ORDER BY state='published' DESC,fee_required DESC LIMIT 1`, [value]);
  return Boolean(rows[0]?.fee_required);
}

// Settlement that opens a membership, or nothing when none is owed. A file is read from its own debt; an admission
// recorded without a file needs a membership debt of the person, settled and not already used.
export async function membershipFee(
  db: PoolConnection, context: Context, admission: { person: string; application?: string | undefined },
) {
  const owed = await membershipDue(db, context);
  if (admission.application) {
    const [offers] = await db.execute<(RowDataPacket & { fee_required: number })[]>(
      `SELECT o.fee_required FROM registration_application a JOIN activity_offer o ON o.id=a.offer_id WHERE a.id=?`,
      [admission.application]);
    return owed || offers[0]?.fee_required ? assertApplicationSettled(db, admission.application) : undefined;
  }
  if (!owed && !await charged(db, 'organisation_id', context.organisationId)) return undefined;
  const records = [...(await identityIndex(db, context.organisationId)).sameAs(admission.person)];
  const [debts] = await db.execute<Debt[]>(
    `SELECT r.id,r.required_now,r.amount_state FROM finance_receivable r WHERE r.kind='membership' AND r.application_id IS NULL
     AND r.cancelled_at IS NULL AND r.person_id IN (${marks(records)})
     AND NOT EXISTS (SELECT 1 FROM identity_membership m WHERE m.receivable_id=r.id) ORDER BY r.due_on FOR UPDATE`,
    records);
  let refusal = 'PAYMENT_REQUIRED';
  for (const debt of debts) {
    const missed = await missing(db, debt);
    if (!missed) return debt.id;
    refusal = missed;
  }
  throw new RequestError(409, refusal);
}

// Putting someone straight into a group whose registration is charged would go round the fee: their confirmed file for
// this group is required, and its settlement must still stand.
export async function assertGroupFee(db: PoolConnection, organisation: string, group: string, person: string) {
  if (!await charged(db, 'group_id', group)) return;
  const records = [...(await identityIndex(db, organisation)).sameAs(person)];
  const [files] = await db.execute<(RowDataPacket & { id: string; fee_required: number })[]>(
    `SELECT a.id,o.fee_required FROM registration_application a JOIN activity_offer o ON o.id=a.offer_id
     WHERE o.group_id=? AND a.state='confirmed' AND a.person_id IN (${marks(records)}) ORDER BY o.fee_required`,
    [group, ...records]);
  if (!files[0]) throw new RequestError(409, 'PAYMENT_REQUIRED');
  if (files.every((file) => file.fee_required)) await assertApplicationSettled(db, files.at(-1)!.id);
}
