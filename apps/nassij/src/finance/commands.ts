// Every financial fact is a balanced entry in an open exercise. Nothing posted is edited or erased.
import { randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { individualActor, liveGrants, reference, requirePerson } from '../identity/access.ts';
import type { Permission } from '../identity/access.ts';
import { journalIdentity, requireMutationContext } from '../identity/context.ts';
import type { Context } from '../identity/context.ts';
import { authorisedFamilyMembers } from '../identity/representation.ts';
import { civilToday } from '../profile.ts';
import { centimes } from './money.ts';

const id = z.uuid();
const label = z.string().trim().min(1).max(160);
const amount = z.string().max(14);
const commands = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('account.create'), code: z.string().regex(/^\d{2,20}$/), label,
    kind: z.enum(['bank', 'receivable', 'revenue', 'expense', 'other']), reference }),
  z.strictObject({ action: z.literal('exercise.open'), startsOn: z.iso.date(), endsOn: z.iso.date(), reference }),
  z.strictObject({ action: z.literal('exercise.close'), exerciseId: id, reference }),
  z.strictObject({ action: z.literal('fund.create'), label, restriction: z.string().trim().min(1).max(500), reference }),
  z.strictObject({ action: z.literal('receivable.create'), personId: id, kind: z.enum(['contribution', 'activity', 'other']),
    label, amount, dueOn: z.iso.date(), receivableAccountId: id, revenueAccountId: id, sectionId: id.optional(), reference }),
  z.strictObject({ action: z.literal('receivable.cancel'), receivableId: id, reference }),
  z.strictObject({ action: z.literal('payment.declare'), payer: label, method: z.enum(['transfer', 'ccp', 'cheque']),
    externalReference: z.string().trim().min(1).max(80), receivedOn: z.iso.date(), bankAccountId: id,
    allocations: z.array(z.strictObject({ receivableId: id, amount })).max(50).default([]),
    // Income without a receivable: donation, subsidy, service.
    amount: amount.optional(), revenueAccountId: id.optional(), fundId: id.optional(), reference }),
  z.strictObject({ action: z.literal('payment.reconcile'), paymentId: id, reference }),
  z.strictObject({ action: z.literal('payment.reject'), paymentId: id, reference }),
  z.strictObject({ action: z.literal('payment.reverse'), paymentId: id, reference }),
  z.strictObject({ action: z.literal('expense.request'), label, payee: label, amount, expenseAccountId: id,
    sectionId: id.optional(), fundId: id.optional(), proofReference: reference, reference }),
  z.strictObject({ action: z.literal('expense.approve'), expenseId: id, reference }),
  z.strictObject({ action: z.literal('expense.reject'), expenseId: id, reference }),
  z.strictObject({ action: z.literal('expense.pay'), expenseId: id, bankAccountId: id, paidOn: z.iso.date(), reference }),
  z.strictObject({ action: z.literal('entry.record'), entryDate: z.iso.date(), label,
    lines: z.array(z.strictObject({ accountId: id, debit: amount.optional(), credit: amount.optional() })).min(2).max(20),
    reference }),
  z.strictObject({ action: z.literal('entry.reverse'), entryId: id, reference }),
]);
type Command = z.infer<typeof commands>;
type Of<A extends Command['action']> = Extract<Command, { action: A }>;

// Preparing, controlling and reading are distinct rights.
const rights: Record<Command['action'], Permission> = {
  'account.create': 'finance.record', 'exercise.open': 'finance.approve', 'exercise.close': 'finance.approve',
  'fund.create': 'finance.record', 'receivable.create': 'finance.record', 'receivable.cancel': 'finance.approve',
  'payment.declare': 'finance.record', 'payment.reconcile': 'finance.approve', 'payment.reject': 'finance.approve',
  'payment.reverse': 'finance.approve', 'expense.request': 'finance.record', 'expense.approve': 'finance.approve',
  'expense.reject': 'finance.approve', 'expense.pay': 'finance.record', 'entry.record': 'finance.record',
  'entry.reverse': 'finance.approve',
};

type Operation = { db: PoolConnection; context: Context; accountId: string; personId: string };
type Line = { ledger: string; debit?: number; credit?: number; section?: string | null; fund?: string | null };

async function ledger(operation: Operation, account: string, kind?: string) {
  const [rows] = await operation.db.execute<(RowDataPacket & { kind: string })[]>(
    'SELECT kind FROM finance_account WHERE id=? AND organisation_id=?', [account, operation.context.organisationId]);
  if (!rows[0] || kind && rows[0].kind !== kind) throw new RequestError(422, 'ACCOUNT_KIND_MISMATCH');
  return account;
}

async function owned(operation: Operation, table: 'finance_fund' | 'activity_section', value: string | undefined) {
  if (value === undefined) return null;
  const [rows] = await operation.db.execute<RowDataPacket[]>(
    `SELECT id FROM ${table} WHERE id=? AND organisation_id=?`, [value, operation.context.organisationId]);
  if (!rows.length) throw new RequestError(404, 'NOT_FOUND');
  return value;
}

async function post(
  operation: Operation, journal: string, day: string, title: string, proof: string, lines: Line[], reverses?: string,
) {
  const total = (side: 'debit' | 'credit') => lines.reduce((sum, line) => sum + (line[side] ?? 0), 0);
  if (!total('debit') || total('debit') !== total('credit')) throw new RequestError(422, 'ENTRY_UNBALANCED');
  if (day > civilToday()) throw new RequestError(422, 'INVALID_DATE_RANGE');
  const [open] = await operation.db.execute<(RowDataPacket & { id: string })[]>(
    'SELECT id FROM finance_exercise WHERE organisation_id=? AND starts_on<=? AND ends_on>=? AND closed_at IS NULL FOR UPDATE',
    [operation.context.organisationId, day, day]);
  if (!open[0]) throw new RequestError(409, 'PERIOD_CLOSED');
  const [last] = await operation.db.execute<(RowDataPacket & { number: number | null })[]>(
    'SELECT MAX(number) AS number FROM finance_entry WHERE exercise_id=?', [open[0].id]);
  const entry = randomUUID();
  await operation.db.execute(
    `INSERT INTO finance_entry (id,exercise_id,number,journal,entry_date,label,reverses_id,account_id,reference)
     VALUES (?,?,?,?,?,?,?,?,?)`,
    [entry, open[0].id, Number(last[0]!.number ?? 0) + 1, journal, day, title, reverses ?? null, operation.accountId, proof]);
  for (const [position, line] of lines.entries()) {
    await operation.db.execute('INSERT INTO finance_line VALUES (?,?,?,?,?,?,?)',
      [entry, position, line.ledger, line.section ?? null, line.fund ?? null, line.debit ?? 0, line.credit ?? 0]);
  }
  return entry;
}

// A reversal is dated today, so a closed exercise is never written again.
async function reverse(operation: Operation, entry: string, proof: string) {
  const [header] = await operation.db.execute<(RowDataPacket & { journal: string; label: string })[]>(
    `SELECT e.journal,e.label FROM finance_entry e JOIN finance_exercise x ON x.id=e.exercise_id
     WHERE e.id=? AND x.organisation_id=? AND e.reverses_id IS NULL`, [entry, operation.context.organisationId]);
  if (!header[0]) throw new RequestError(404, 'NOT_FOUND');
  const [done] = await operation.db.execute<RowDataPacket[]>('SELECT id FROM finance_entry WHERE reverses_id=?', [entry]);
  if (done.length) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  const [lines] = await operation.db.execute<(RowDataPacket & {
    ledger_id: string; section_id: string | null; fund_id: string | null; debit: number; credit: number;
  })[]>('SELECT ledger_id,section_id,fund_id,debit,credit FROM finance_line WHERE entry_id=? ORDER BY position', [entry]);
  return post(operation, header[0].journal, civilToday(), ('↺ ' + header[0].label).slice(0, 200), proof,
    lines.map((line) => ({ ledger: line.ledger_id, section: line.section_id, fund: line.fund_id,
      debit: Number(line.credit), credit: Number(line.debit) })), entry);
}

// Nobody controls money concerning themselves or a person they represent or pay for.
async function assertDisinterested(operation: Operation, persons: string[]) {
  const own = await authorisedFamilyMembers(operation.db, operation.personId);
  const concerned = new Set([operation.personId, ...own.filter((person) => person.canRepresent).map((person) => person.id)]);
  if (persons.some((person) => concerned.has(person))) throw new RequestError(403, 'DECIDER_CONFLICT');
}

type Receivable = RowDataPacket & { id: string; person_id: string; amount: number; entry_id: string; cancelled_at: string | null };
async function requireReceivable(operation: Operation, receivable: string) {
  const [rows] = await operation.db.execute<Receivable[]>(
    `SELECT r.id,r.person_id,r.amount,r.entry_id,r.cancelled_at FROM finance_receivable r
     JOIN identity_person p ON p.id=r.person_id WHERE r.id=? AND p.organisation_id=? FOR UPDATE`,
    [receivable, operation.context.organisationId]);
  if (!rows[0]) throw new RequestError(404, 'NOT_FOUND');
  return rows[0];
}

// Declared payments reserve their share so the same balance is never collected twice.
async function engaged(operation: Operation, receivable: string) {
  const [rows] = await operation.db.execute<(RowDataPacket & { total: string | null })[]>(
    `SELECT SUM(a.amount) AS total FROM finance_allocation a JOIN finance_payment p ON p.id=a.payment_id
     WHERE a.receivable_id=? AND p.state IN ('declared','reconciled')`, [receivable]);
  return Number(rows[0]!.total ?? 0);
}

async function createReceivable(operation: Operation, command: Of<'receivable.create'>) {
  await requirePerson(operation.db, operation.context.organisationId, command.personId);
  const due = centimes(command.amount);
  const section = await owned(operation, 'activity_section', command.sectionId);
  const entry = await post(operation, 'sales', civilToday(), command.label, command.reference, [
    { ledger: await ledger(operation, command.receivableAccountId, 'receivable'), debit: due, section },
    { ledger: await ledger(operation, command.revenueAccountId, 'revenue'), credit: due, section },
  ]);
  const receivable = randomUUID();
  await operation.db.execute(
    'INSERT INTO finance_receivable (id,person_id,kind,label,amount,due_on,entry_id,reference) VALUES (?,?,?,?,?,?,?,?)',
    [receivable, command.personId, command.kind, command.label, due, command.dueOn, entry, command.reference]);
  return receivable;
}

async function declarePayment(operation: Operation, command: Of<'payment.declare'>) {
  const bank = await ledger(operation, command.bankAccountId, 'bank');
  if (command.receivedOn > civilToday()) throw new RequestError(422, 'INVALID_DATE_RANGE');
  const income = command.allocations.length === 0;
  if (income !== Boolean(command.amount && command.revenueAccountId) || !income && command.fundId) {
    throw new RequestError(422, 'INVALID_INPUT');
  }
  const allocations = command.allocations.map((item) => ({ receivable: item.receivableId, amount: centimes(item.amount) }));
  if (new Set(allocations.map((item) => item.receivable)).size !== allocations.length) {
    throw new RequestError(422, 'INVALID_INPUT');
  }
  for (const item of allocations) {
    const receivable = await requireReceivable(operation, item.receivable);
    if (receivable.cancelled_at) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
    if (await engaged(operation, item.receivable) + item.amount > Number(receivable.amount)) {
      throw new RequestError(409, 'OVERPAYMENT');
    }
  }
  const total = income ? centimes(command.amount!) : allocations.reduce((sum, item) => sum + item.amount, 0);
  const [twin] = await operation.db.execute<RowDataPacket[]>(
    'SELECT id FROM finance_payment WHERE live_reference=?', [command.method + ':' + command.externalReference]);
  if (twin.length) throw new RequestError(409, 'DUPLICATE_PAYMENT');
  const payment = randomUUID();
  await operation.db.execute(
    `INSERT INTO finance_payment (id,organisation_id,payer,method,external_reference,amount,received_on,bank_id,revenue_id,
       fund_id,declared_account,reference) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    [payment, operation.context.organisationId, command.payer, command.method, command.externalReference, total,
      command.receivedOn, bank, income ? await ledger(operation, command.revenueAccountId!, 'revenue') : null,
      await owned(operation, 'finance_fund', command.fundId), operation.accountId, command.reference]);
  for (const item of allocations) {
    await operation.db.execute('INSERT INTO finance_allocation VALUES (?,?,?)', [payment, item.receivable, item.amount]);
  }
  return payment;
}

type Payment = RowDataPacket & {
  state: string; amount: number; received_on: string; bank_id: string; revenue_id: string | null; fund_id: string | null;
  declared_account: string; entry_id: string | null; payer: string;
};
async function decidePayment(
  operation: Operation, command: Of<'payment.reconcile'> | Of<'payment.reject'> | Of<'payment.reverse'>,
) {
  const [rows] = await operation.db.execute<Payment[]>(
    `SELECT state,amount,received_on,bank_id,revenue_id,fund_id,declared_account,entry_id,payer FROM finance_payment
     WHERE id=? AND organisation_id=? FOR UPDATE`, [command.paymentId, operation.context.organisationId]);
  const payment = rows[0];
  if (!payment) throw new RequestError(404, 'NOT_FOUND');
  if (payment.state !== (command.action === 'payment.reverse' ? 'reconciled' : 'declared')) {
    throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  }
  const [shares] = await operation.db.execute<(RowDataPacket & { amount: number; person_id: string; ledger: string })[]>(
    `SELECT a.amount,r.person_id,l.ledger_id AS ledger FROM finance_allocation a
     JOIN finance_receivable r ON r.id=a.receivable_id JOIN finance_line l ON l.entry_id=r.entry_id AND l.position=0
     WHERE a.payment_id=?`, [command.paymentId]);
  await assertDisinterested(operation, shares.map((share) => share.person_id));
  if (command.action === 'payment.reverse') {
    await reverse(operation, payment.entry_id!, command.reference);
    await operation.db.execute("UPDATE finance_payment SET state='reversed' WHERE id=?", [command.paymentId]);
    return;
  }
  if (payment.declared_account === operation.accountId) throw new RequestError(403, 'DECIDER_CONFLICT');
  if (command.action === 'payment.reject') {
    await operation.db.execute("UPDATE finance_payment SET state='rejected',reconciled_account=? WHERE id=?",
      [operation.accountId, command.paymentId]);
    return;
  }
  const credits: Line[] = payment.revenue_id
    ? [{ ledger: payment.revenue_id, credit: Number(payment.amount), fund: payment.fund_id }]
    : shares.map((share) => ({ ledger: share.ledger, credit: Number(share.amount) }));
  const entry = await post(operation, 'bank', payment.received_on, payment.payer, command.reference,
    [{ ledger: payment.bank_id, debit: Number(payment.amount), fund: payment.fund_id }, ...credits]);
  await operation.db.execute(
    "UPDATE finance_payment SET state='reconciled',reconciled_account=?,entry_id=? WHERE id=?",
    [operation.accountId, entry, command.paymentId]);
}

// A restricted fund only pays out what it has effectively received.
export async function fundBalance(db: PoolConnection, fund: string) {
  const [received] = await db.execute<(RowDataPacket & { total: string | null })[]>(
    "SELECT SUM(amount) AS total FROM finance_payment WHERE fund_id=? AND state='reconciled'", [fund]);
  const [spent] = await db.execute<(RowDataPacket & { total: string | null })[]>(
    "SELECT SUM(amount) AS total FROM finance_expense WHERE fund_id=? AND state='paid'", [fund]);
  return Number(received[0]!.total ?? 0) - Number(spent[0]!.total ?? 0);
}

type Expense = RowDataPacket & {
  state: string; amount: number; label: string; expense_id: string; section_id: string | null; fund_id: string | null;
  requested_account: string; approved_account: string | null;
};
async function decideExpense(
  operation: Operation, command: Of<'expense.approve'> | Of<'expense.reject'> | Of<'expense.pay'>,
) {
  const [rows] = await operation.db.execute<Expense[]>(
    `SELECT state,amount,label,expense_id,section_id,fund_id,requested_account,approved_account FROM finance_expense
     WHERE id=? AND organisation_id=? FOR UPDATE`, [command.expenseId, operation.context.organisationId]);
  const expense = rows[0];
  if (!expense) throw new RequestError(404, 'NOT_FOUND');
  if (expense.state !== (command.action === 'expense.pay' ? 'approved' : 'requested')) {
    throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  }
  const conflicting = command.action === 'expense.pay' ? expense.approved_account : expense.requested_account;
  if (conflicting === operation.accountId) throw new RequestError(403, 'DECIDER_CONFLICT');
  if (command.action !== 'expense.pay') {
    await operation.db.execute('UPDATE finance_expense SET state=?,approved_account=? WHERE id=?',
      [command.action === 'expense.approve' ? 'approved' : 'rejected', operation.accountId, command.expenseId]);
    return;
  }
  const due = Number(expense.amount);
  if (expense.fund_id && due > await fundBalance(operation.db, expense.fund_id)) throw new RequestError(409, 'FUND_EXCEEDED');
  const entry = await post(operation, 'purchases', command.paidOn, expense.label, command.reference, [
    { ledger: expense.expense_id, debit: due, section: expense.section_id, fund: expense.fund_id },
    { ledger: await ledger(operation, command.bankAccountId, 'bank'), credit: due, fund: expense.fund_id },
  ]);
  await operation.db.execute("UPDATE finance_expense SET state='paid',paid_account=?,entry_id=? WHERE id=?",
    [operation.accountId, entry, command.expenseId]);
}

async function run(operation: Operation, command: Command): Promise<string> {
  const { db, context } = operation;
  const organisation = context.organisationId;
  switch (command.action) {
    case 'account.create': {
      const [same] = await db.execute<RowDataPacket[]>(
        'SELECT id FROM finance_account WHERE organisation_id=? AND code=?', [organisation, command.code]);
      if (same.length) throw new RequestError(409, 'ALREADY_EXISTS');
      const account = randomUUID();
      await db.execute('INSERT INTO finance_account VALUES (?,?,?,?,?,?)',
        [account, organisation, command.code, command.label, command.kind, command.reference]);
      return account;
    }
    case 'exercise.open': {
      if (command.endsOn <= command.startsOn) throw new RequestError(422, 'INVALID_DATE_RANGE');
      const [overlap] = await db.execute<RowDataPacket[]>(
        'SELECT id FROM finance_exercise WHERE organisation_id=? AND starts_on<=? AND ends_on>=?',
        [organisation, command.endsOn, command.startsOn]);
      if (overlap.length) throw new RequestError(409, 'ALREADY_EXISTS');
      const exercise = randomUUID();
      await db.execute('INSERT INTO finance_exercise (id,organisation_id,starts_on,ends_on,reference) VALUES (?,?,?,?,?)',
        [exercise, organisation, command.startsOn, command.endsOn, command.reference]);
      return exercise;
    }
    case 'exercise.close': {
      const [pending] = await db.execute<RowDataPacket[]>(
        `SELECT p.id FROM finance_payment p JOIN finance_exercise x ON x.id=? AND p.received_on BETWEEN x.starts_on AND x.ends_on
         WHERE p.state='declared'`, [command.exerciseId]);
      if (pending.length) throw new RequestError(409, 'PAYMENTS_PENDING');
      const [result] = await db.execute<ResultSetHeader>(
        `UPDATE finance_exercise SET closed_at=UTC_TIMESTAMP(3),closed_account=? WHERE id=? AND organisation_id=?
         AND closed_at IS NULL AND ends_on<?`, [operation.accountId, command.exerciseId, organisation, civilToday()]);
      if (!result.affectedRows) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
      return command.exerciseId;
    }
    case 'fund.create': {
      const fund = randomUUID();
      await db.execute('INSERT INTO finance_fund VALUES (?,?,?,?,?)',
        [fund, organisation, command.label, command.restriction, command.reference]);
      return fund;
    }
    case 'receivable.create': return createReceivable(operation, command);
    case 'receivable.cancel': {
      const receivable = await requireReceivable(operation, command.receivableId);
      if (receivable.cancelled_at || await engaged(operation, receivable.id)) {
        throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
      }
      await assertDisinterested(operation, [receivable.person_id]);
      await reverse(operation, receivable.entry_id, command.reference);
      await db.execute('UPDATE finance_receivable SET cancelled_at=UTC_TIMESTAMP(3) WHERE id=?', [receivable.id]);
      return receivable.id;
    }
    case 'payment.declare': return declarePayment(operation, command);
    case 'payment.reconcile':
    case 'payment.reject':
    case 'payment.reverse':
      await decidePayment(operation, command);
      return command.paymentId;
    case 'expense.request': {
      const expense = randomUUID();
      await db.execute(
        `INSERT INTO finance_expense (id,organisation_id,label,payee,amount,expense_id,section_id,fund_id,proof_reference,
           requested_account,reference) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
        [expense, organisation, command.label, command.payee, centimes(command.amount),
          await ledger(operation, command.expenseAccountId, 'expense'),
          await owned(operation, 'activity_section', command.sectionId), await owned(operation, 'finance_fund', command.fundId),
          command.proofReference, operation.accountId, command.reference]);
      return expense;
    }
    case 'expense.approve':
    case 'expense.reject':
    case 'expense.pay':
      await decideExpense(operation, command);
      return command.expenseId;
    case 'entry.record': {
      const lines = [];
      for (const line of command.lines) {
        if (Boolean(line.debit) === Boolean(line.credit)) throw new RequestError(422, 'ENTRY_UNBALANCED');
        lines.push({ ledger: await ledger(operation, line.accountId),
          debit: line.debit ? centimes(line.debit) : 0, credit: line.credit ? centimes(line.credit) : 0 });
      }
      return post(operation, 'operations', command.entryDate, command.label, command.reference, lines);
    }
    case 'entry.reverse': {
      // Entries produced by a receivable, payment or expense are corrected through that record.
      const [linked] = await db.execute<RowDataPacket[]>(
        `SELECT entry_id FROM finance_receivable WHERE entry_id=? UNION SELECT entry_id FROM finance_payment WHERE entry_id=?
         UNION SELECT entry_id FROM finance_expense WHERE entry_id=?`, [command.entryId, command.entryId, command.entryId]);
      if (linked.length) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
      return reverse(operation, command.entryId, command.reference);
    }
  }
}

export async function operateFinance(pool: Pool, config: AssociationConfig, input: unknown, session?: string) {
  const parsed = commands.safeParse(input);
  if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
  const command = parsed.data;
  return transaction(pool, async (db) => {
    const context = await requireMutationContext(db, config);
    const actor = await individualActor(db, session);
    const allowed = (await liveGrants(db, actor.personId)).some((grant) => grant.permission === rights[command.action] &&
      grant.family_id === null && grant.organ_id === null);
    if (!allowed) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    const subject = await run({ db, context, ...actor }, command);
    await journalIdentity(db, context,
      { actor: actor.accountId, action: 'finance.' + command.action, subject, reference: command.reference });
    return { id: subject };
  });
}
