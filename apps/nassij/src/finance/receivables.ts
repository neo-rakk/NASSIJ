// Individual debts and their follow-up.
import { randomUUID } from 'node:crypto';
import type { RowDataPacket } from 'mysql2/promise';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import { requirePerson } from '../identity/access.ts';
import { identityIndex } from '../identity/civil.ts';
import { civilToday } from '../profile.ts';
import { receivableBalance } from './balances.ts';
import { assertDisinterested, assertSecondPerson } from './conflicts.ts';
import { membershipDue } from './fees.ts';
import { ledger, owned, post, reverse } from './ledger.ts';
import type { Operation } from './ledger.ts';
import { centimes } from './money.ts';
import { tariffInForce } from './tariffs.ts';
import type { ParticipantRate } from './tariffs.ts';

type Receivable = RowDataPacket & {
  id: string; person_id: string; amount: number; credited: number; due_on: string; entry_id: string;
  cancelled_at: string | null; account_id: string | null; amount_state: string | null;
};
export async function requireReceivable(operation: Operation, receivable: string) {
  const [rows] = await operation.db.execute<Receivable[]>(
    `SELECT r.id,r.person_id,r.amount,r.credited,r.due_on,r.entry_id,r.cancelled_at,r.account_id,r.amount_state FROM finance_receivable r
     JOIN identity_person p ON p.id=r.person_id WHERE r.id=? AND p.organisation_id=? FOR UPDATE`,
    [receivable, operation.context.organisationId]);
  if (!rows[0]) throw new RequestError(404, 'NOT_FOUND');
  return rows[0];
}

type Debt = {
  personId: string; kind: string; label: string; amount: string; dueOn: string; receivableAccountId: string;
  revenueAccountId: string; sectionId?: string; note?: string | undefined; reference: string;
};
export async function createReceivable(
  operation: Operation, command: Debt, application: string | null = null, offer: string | null = null, participant?: ParticipantRate,
) {
  await requirePerson(operation.db, operation.context.organisationId, command.personId);
  // Setting one's own debt, or a relative's, is deciding on it.
  await assertDisinterested(operation, [command.personId]);
  const due = centimes(command.amount);
  // An amount that may open a membership or a registration is the configured one, or waits for a second person.
  const tariff = await tariffInForce(operation.db, operation.context.organisationId, command.kind, offer, participant);
  const deviates = tariff !== undefined && Number(tariff.amount) !== due;
  if (deviates && !command.note) throw new RequestError(422, 'DEVIATION_REASON_REQUIRED');
  const gating = application !== null || command.kind === 'membership';
  const amountState = tariff && !deviates ? 'tariff' : deviates || gating ? 'pending' : null;
  const section = await owned(operation, 'activity_section', command.sectionId);
  const entry = await post(operation, 'sales', civilToday(), command.label, command.reference, [
    { ledger: await ledger(operation, command.receivableAccountId, 'receivable'), debit: due, section },
    { ledger: await ledger(operation, command.revenueAccountId, 'revenue'), credit: due, section },
  ], { offer });
  const receivable = randomUUID();
  await operation.db.execute(
    `INSERT INTO finance_receivable (id,person_id,kind,label,amount,due_on,entry_id,account_id,application_id,reference,
     tariff_id,amount_state) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    [receivable, command.personId, command.kind, command.label, due, command.dueOn, entry, operation.accountId, application,
      command.reference, tariff?.id ?? null, amountState]);
  if (deviates) await followUp(operation, receivable, 'deviation', command.note!, command.reference, { amount: due });
  return receivable;
}

type Application = RowDataPacket & {
  person_id: string | null; offer_id: string; state: string; kind: string; fee_required: number; title_fr: string; member_at_acceptance: number | null;
};
const applicationSql = `SELECT a.person_id,a.offer_id,a.state,o.kind,o.fee_required,o.title_fr,a.member_at_acceptance FROM registration_application a
  JOIN activity_offer o ON o.id=a.offer_id WHERE a.id=? AND o.organisation_id=?`;
// The fee is exigible for a paying offer, and for joining where the contribution is due.
const payable = (application: Application, owed: boolean) =>
  Boolean(application.fee_required) || application.kind === 'membership' && owed;

// An accepted file becomes exigible: one live debt per file, in the name of the person concerned.
export async function invoiceApplication(
  operation: Operation, command: Omit<Debt, 'personId' | 'kind' | 'label'> & { applicationId: string },
) {
  const [rows] = await operation.db.execute<Application[]>(applicationSql + ' FOR UPDATE',
    [command.applicationId, operation.context.organisationId]);
  const application = rows[0];
  if (!application) throw new RequestError(404, 'NOT_FOUND');
  if (application.state !== 'accepted' || !application.person_id) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  if (!payable(application, await membershipDue(operation.db, operation.context))) throw new RequestError(409, 'OFFER_FREE');
  const [live] = await operation.db.execute<RowDataPacket[]>(
    'SELECT id FROM finance_receivable WHERE application_id=? AND cancelled_at IS NULL', [command.applicationId]);
  if (live.length) throw new RequestError(409, 'ALREADY_EXISTS');
  await assertNotClaimedTwice(operation, application.person_id, application.offer_id);
  const kinds: Record<string, string> = {
    membership: 'membership', training: 'training', stage: 'stage', 'grade-exam': 'grade-exam',
  };
  return createReceivable(operation, { ...command, personId: application.person_id,
    kind: kinds[application.kind] ?? 'activity', label: application.title_fr }, command.applicationId, application.offer_id,
    application.member_at_acceptance === null ? undefined : application.member_at_acceptance ? 'member' : 'external');
}

// One person owes one fee for one offer. Only records confirmed to be the same person count: a resemblance or a disputed
// number proves nothing, and restricts no legitimate claim. The other debt is cancelled or credited first.
async function assertNotClaimedTwice(operation: Operation, person: string, offer: string) {
  const index = await identityIndex(operation.db, operation.context.organisationId);
  const others = [...index.sameAs(person)].filter((record) => record !== person);
  if (!others.length) return;
  const [claimed] = await operation.db.execute<RowDataPacket[]>(
    `SELECT r.id FROM finance_receivable r JOIN registration_application a ON a.id=r.application_id
     WHERE a.offer_id=? AND r.cancelled_at IS NULL AND r.amount>r.credited
     AND r.person_id IN (${others.map(() => '?').join()})`, [offer, ...others]);
  if (claimed.length) throw new RequestError(409, 'ALREADY_EXISTS');
}

export async function cancelReceivable(operation: Operation, command: { receivableId: string; reference: string }) {
  const receivable = await requireReceivable(operation, command.receivableId);
  const balance = await receivableBalance(operation.db, receivable.id);
  if (receivable.cancelled_at || Number(receivable.credited) || balance.paid || balance.pending) {
    throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  }
  await assertDisinterested(operation, [receivable.person_id]);
  await reverse(operation, receivable.entry_id, command.reference);
  await operation.db.execute('UPDATE finance_receivable SET cancelled_at=UTC_TIMESTAMP(3) WHERE id=?', [receivable.id]);
  return receivable.id;
}

async function followUp(
  operation: Operation, receivable: string, kind: string, note: string, proof: string,
  change: { previousDueOn?: string; dueOn?: string; amount?: number } = {},
) {
  await operation.db.execute(
    `INSERT INTO finance_followup (id,receivable_id,kind,previous_due_on,due_on,amount,note,account_id,reference)
     VALUES (UUID(),?,?,?,?,?,?,?,?)`,
    [receivable, kind, change.previousDueOn ?? null, change.dueOn ?? null, change.amount ?? null, note, operation.accountId,
      proof]);
}

// A credit note reduces what is owed, including after payment: the excess then becomes refundable.
export async function creditReceivable(
  operation: Operation, command: { receivableId: string; amount: string; note: string; reference: string },
) {
  const receivable = await requireReceivable(operation, command.receivableId);
  if (receivable.cancelled_at) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  await assertDisinterested(operation, [receivable.person_id]);
  await assertSecondPerson(operation, receivable.account_id);
  const amount = centimes(command.amount);
  if (Number(receivable.credited) + amount > Number(receivable.amount)) throw new RequestError(409, 'OVERPAYMENT');
  if ((await receivableBalance(operation.db, receivable.id)).pending) throw new RequestError(409, 'PAYMENTS_PENDING');
  const [lines] = await operation.db.execute<(RowDataPacket & { ledger_id: string; section_id: string | null; offer_id: string | null })[]>(
    `SELECT n.ledger_id,n.section_id,e.offer_id FROM finance_line n JOIN finance_entry e ON e.id=n.entry_id
     WHERE n.entry_id=? ORDER BY n.position`, [receivable.entry_id]);
  await post(operation, 'sales', civilToday(), 'Avoir', command.reference, [
    { ledger: lines[1]!.ledger_id, debit: amount, section: lines[1]!.section_id },
    { ledger: lines[0]!.ledger_id, credit: amount, section: lines[0]!.section_id },
  ], { offer: lines[0]!.offer_id });
  await operation.db.execute('UPDATE finance_receivable SET credited=credited+? WHERE id=?', [amount, receivable.id]);
  await followUp(operation, receivable.id, 'credit', command.note, command.reference, { amount });
  return receivable.id;
}

// Collection leaves a trace and changes no right: no penalty, no suspension, no effect on relatives.
export async function remindReceivable(
  operation: Operation, command: { receivableId: string; note: string; reference: string },
) {
  const receivable = await requireReceivable(operation, command.receivableId);
  const balance = await receivableBalance(operation.db, receivable.id);
  if (receivable.cancelled_at || balance.paid >= balance.due || receivable.due_on >= civilToday()) {
    throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  }
  // Nobody is chased for a debt taken over until a second person has confirmed it.
  const [unverified] = await operation.db.execute<RowDataPacket[]>(
    `SELECT id FROM takeover_record WHERE domain='receivables' AND subject_type='receivable' AND subject_id=?
     AND status<>'verified'`, [receivable.id]);
  if (unverified.length) throw new RequestError(409, 'TAKEOVER_INCOMPLETE');
  await followUp(operation, receivable.id, 'reminder', command.note, command.reference);
  return receivable.id;
}

export async function rescheduleReceivable(
  operation: Operation, command: { receivableId: string; dueOn: string; note: string; reference: string },
) {
  const receivable = await requireReceivable(operation, command.receivableId);
  if (receivable.cancelled_at) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  if (command.dueOn <= civilToday()) throw new RequestError(422, 'INVALID_DATE_RANGE');
  await assertDisinterested(operation, [receivable.person_id]);
  await operation.db.execute('UPDATE finance_receivable SET due_on=? WHERE id=?', [command.dueOn, receivable.id]);
  await followUp(operation, receivable.id, 'reschedule', command.note, command.reference,
    { previousDueOn: receivable.due_on, dueOn: command.dueOn });
  return receivable.id;
}

// Partial payment before confirmation: an approver, never the one who raised the debt, sets what must be in first.
export async function setReceivableTerms(
  operation: Operation, command: { receivableId: string; amount: string; note: string; reference: string },
) {
  const receivable = await requireReceivable(operation, command.receivableId);
  if (receivable.cancelled_at) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  await assertDisinterested(operation, [receivable.person_id]);
  await assertSecondPerson(operation, receivable.account_id);
  const amount = centimes(command.amount);
  if (amount > Number(receivable.amount) - Number(receivable.credited)) throw new RequestError(409, 'OVERPAYMENT');
  await operation.db.execute('UPDATE finance_receivable SET required_now=? WHERE id=?', [amount, receivable.id]);
  await followUp(operation, receivable.id, 'terms', command.note, command.reference, { amount });
  return receivable.id;
}

// An amount outside the tariff, or with no tariff configured, counts only once someone else than its author approves it.
export async function approveReceivableAmount(
  operation: Operation, command: { receivableId: string; note: string; reference: string },
) {
  const receivable = await requireReceivable(operation, command.receivableId);
  if (receivable.cancelled_at || receivable.amount_state !== 'pending') throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  await assertDisinterested(operation, [receivable.person_id]);
  await assertSecondPerson(operation, receivable.account_id);
  await operation.db.execute("UPDATE finance_receivable SET amount_state='approved' WHERE id=?", [receivable.id]);
  await followUp(operation, receivable.id, 'amount-approved', command.note, command.reference,
    { amount: Number(receivable.amount) });
  return receivable.id;
}
