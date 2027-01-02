// Money going out: expenses and refunds (request, authorisation, payment by distinct people), budgets and funds.
import { randomUUID } from 'node:crypto';
import type { RowDataPacket } from 'mysql2/promise';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import { requirePerson } from '../identity/access.ts';
import { civilToday } from '../profile.ts';
import { fundBalance, fundInDeficit, receivableBalance } from './balances.ts';
import { assertSubsidyUse } from './club.ts';
import type { ExpenseNature } from './club.ts';
import { assertDisinterested, assertSecondPerson } from './conflicts.ts';
import { ledger, owned, post, reverse } from './ledger.ts';
import type { Operation } from './ledger.ts';
import { centimes } from './money.ts';
import { requireReceivable } from './receivables.ts';

type Spending = {
  label: string; payee: string; payeePersonId?: string; amount: string; expenseAccountId: string; sectionId?: string;
  fundId?: string; offerId?: string | undefined; proofReference: string; reference: string;
  nature?: ExpenseNature | undefined; natureNote?: string | undefined;
};
export async function requestExpense(operation: Operation, command: Spending) {
  if (command.payeePersonId) {
    await requirePerson(operation.db, operation.context.organisationId, command.payeePersonId);
  }
  const fund = await owned(operation, 'finance_fund', command.fundId);
  if (fund && await fundInDeficit(operation.db, fund)) throw new RequestError(409, 'FUND_DEFICIT');
  await assertSubsidyUse(operation.db, fund, command.nature, command.natureNote);
  const expense = randomUUID();
  await operation.db.execute(
    `INSERT INTO finance_expense (id,organisation_id,label,payee,payee_person_id,amount,expense_id,section_id,fund_id,
       proof_reference,requested_account,reference,offer_id,nature,nature_note) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [expense, operation.context.organisationId, command.label, command.payee, command.payeePersonId ?? null,
      centimes(command.amount), await ledger(operation, command.expenseAccountId, 'expense'),
      await owned(operation, 'activity_section', command.sectionId), fund, command.proofReference, operation.accountId,
      command.reference, await owned(operation, 'activity_offer', command.offerId), command.nature ?? null,
      command.natureNote ?? null]);
  return expense;
}

// A refund goes through the same three steps as an expense, up to what was received above what is owed.
export async function requestRefund(
  operation: Operation, command: { receivableId: string; payee: string; payeePersonId?: string; amount: string;
    proofReference: string; reference: string },
) {
  const receivable = await requireReceivable(operation, command.receivableId);
  if (command.payeePersonId) {
    await requirePerson(operation.db, operation.context.organisationId, command.payeePersonId);
  }
  const amount = centimes(command.amount);
  const balance = await receivableBalance(operation.db, receivable.id);
  const [open] = await operation.db.execute<(RowDataPacket & { total: string | null })[]>(
    "SELECT SUM(amount) AS total FROM finance_expense WHERE receivable_id=? AND state IN ('requested','approved')",
    [receivable.id]);
  if (amount > balance.paid - balance.due - Number(open[0]!.total ?? 0)) throw new RequestError(409, 'REFUND_EXCEEDED');
  const [lines] = await operation.db.execute<(RowDataPacket & { ledger_id: string; offer_id: string | null })[]>(
    `SELECT n.ledger_id,e.offer_id FROM finance_line n JOIN finance_entry e ON e.id=n.entry_id
     WHERE n.entry_id=? AND n.position=0`, [receivable.entry_id]);
  const refund = randomUUID();
  await operation.db.execute(
    `INSERT INTO finance_expense (id,organisation_id,label,payee,payee_person_id,amount,expense_id,receivable_id,
       proof_reference,requested_account,reference,offer_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    [refund, operation.context.organisationId, 'Remboursement', command.payee, command.payeePersonId ?? null, amount,
      lines[0]!.ledger_id, receivable.id, command.proofReference, operation.accountId, command.reference,
      lines[0]!.offer_id]);
  return refund;
}

type Expense = RowDataPacket & {
  state: string; amount: number; label: string; expense_id: string; section_id: string | null; fund_id: string | null;
  requested_account: string; approved_account: string | null; paid_account: string | null; entry_id: string | null;
  payee: string; payee_person_id: string | null; receivable_person: string | null; offer_id: string | null;
};
async function requireExpense(operation: Operation, expense: string) {
  const [rows] = await operation.db.execute<Expense[]>(
    `SELECT e.state,e.amount,e.label,e.expense_id,e.section_id,e.fund_id,e.requested_account,e.approved_account,
       e.paid_account,e.entry_id,e.offer_id,e.payee,e.payee_person_id,r.person_id AS receivable_person FROM finance_expense e
     LEFT JOIN finance_receivable r ON r.id=e.receivable_id WHERE e.id=? AND e.organisation_id=? FOR UPDATE`,
    [expense, operation.context.organisationId]);
  if (!rows[0]) throw new RequestError(404, 'NOT_FOUND');
  return rows[0];
}
const beneficiaries = (expense: Expense) => [expense.payee_person_id, expense.receivable_person];

// An approved budget line caps what may still be authorised on that account and section.
export async function assertWithinBudget(operation: Pick<Operation, 'db' | 'context'>,
  expense: Pick<Expense, 'expense_id' | 'section_id' | 'amount'>, instant = new Date()) {
  // Budget periods use the same civil day in Algeria as the accounting engine, not the UTC day of the DB server.
  const day = civilToday(instant);
  const [lines] = await operation.db.execute<(RowDataPacket & { amount: number; starts_on: string; ends_on: string })[]>(
    `SELECT b.amount,x.starts_on,x.ends_on FROM finance_budget b JOIN finance_exercise x ON x.id=b.exercise_id
     WHERE x.organisation_id=? AND x.closed_at IS NULL AND b.state='approved' AND b.ledger_id=? AND b.section_id<=>?
       AND x.starts_on<=? AND x.ends_on>=?`,
    [operation.context.organisationId, expense.expense_id, expense.section_id, day, day]);
  if (!lines[0]) return;
  // Engaged: authorised and not yet paid, plus paid within the exercise.
  const [used] = await operation.db.execute<(RowDataPacket & { total: string | null })[]>(
    `SELECT SUM(e.amount) AS total FROM finance_expense e LEFT JOIN finance_entry n ON n.id=e.entry_id
     WHERE e.organisation_id=? AND e.expense_id=? AND e.section_id<=>?
       AND (e.state='approved' OR e.state='paid' AND n.entry_date BETWEEN ? AND ?)`,
    [operation.context.organisationId, expense.expense_id, expense.section_id, lines[0].starts_on, lines[0].ends_on]);
  if (Number(used[0]!.total ?? 0) + Number(expense.amount) > Number(lines[0].amount)) {
    throw new RequestError(409, 'BUDGET_EXCEEDED');
  }
}

export async function decideExpense(
  operation: Operation, command: { action: 'expense.approve' | 'expense.reject'; expenseId: string },
) {
  const expense = await requireExpense(operation, command.expenseId);
  if (expense.state !== 'requested') throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  await assertSecondPerson(operation, expense.requested_account);
  await assertDisinterested(operation, beneficiaries(expense), [expense.payee]);
  if (command.action === 'expense.approve') {
    if (expense.fund_id && await fundInDeficit(operation.db, expense.fund_id)) throw new RequestError(409, 'FUND_DEFICIT');
    await assertWithinBudget(operation, expense);
  }
  await operation.db.execute('UPDATE finance_expense SET state=?,approved_account=? WHERE id=?',
    [command.action === 'expense.approve' ? 'approved' : 'rejected', operation.accountId, command.expenseId]);
}

export async function payExpense(
  operation: Operation, command: { expenseId: string; bankAccountId: string; paidOn: string; reference: string },
) {
  const expense = await requireExpense(operation, command.expenseId);
  if (expense.state !== 'approved') throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  await assertSecondPerson(operation, expense.approved_account);
  await assertDisinterested(operation, beneficiaries(expense), [expense.payee]);
  const due = Number(expense.amount);
  if (expense.fund_id && due > await fundBalance(operation.db, expense.fund_id)) {
    throw new RequestError(409, 'FUND_EXCEEDED');
  }
  const entry = await post(operation, 'purchases', command.paidOn, expense.label, command.reference, [
    { ledger: expense.expense_id, debit: due, section: expense.section_id, fund: expense.fund_id },
    { ledger: await ledger(operation, command.bankAccountId, 'bank'), credit: due, fund: expense.fund_id },
  ], { offer: expense.offer_id });
  await operation.db.execute("UPDATE finance_expense SET state='paid',paid_account=?,entry_id=? WHERE id=?",
    [operation.accountId, entry, command.expenseId]);
}

// A payment recorded in error, or returned by the bank, is reversed; the request stays in history.
export async function reverseExpense(operation: Operation, command: { expenseId: string; reference: string }) {
  const expense = await requireExpense(operation, command.expenseId);
  if (expense.state !== 'paid') throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  await assertSecondPerson(operation, expense.paid_account);
  await assertDisinterested(operation, beneficiaries(expense), [expense.payee]);
  await reverse(operation, expense.entry_id!, command.reference);
  await operation.db.execute("UPDATE finance_expense SET state='reversed' WHERE id=?", [command.expenseId]);
}

export async function proposeBudget(
  operation: Operation, command: { exerciseId: string; expenseAccountId: string; sectionId?: string; amount: string;
    reference: string },
) {
  const [exercise] = await operation.db.execute<RowDataPacket[]>(
    'SELECT id FROM finance_exercise WHERE id=? AND organisation_id=? AND closed_at IS NULL',
    [command.exerciseId, operation.context.organisationId]);
  if (!exercise.length) throw new RequestError(409, 'PERIOD_CLOSED');
  const budget = randomUUID();
  await operation.db.execute(
    `INSERT INTO finance_budget (id,exercise_id,ledger_id,section_id,amount,proposed_account,reference)
     VALUES (?,?,?,?,?,?,?)`,
    [budget, command.exerciseId, await ledger(operation, command.expenseAccountId, 'expense'),
      await owned(operation, 'activity_section', command.sectionId), centimes(command.amount), operation.accountId,
      command.reference]);
  return budget;
}

export async function decideBudget(
  operation: Operation, command: { action: 'budget.approve' | 'budget.reject'; budgetId: string },
) {
  const [rows] = await operation.db.execute<(RowDataPacket & {
    state: string; exercise_id: string; ledger_id: string; section_id: string | null; proposed_account: string;
  })[]>(
    `SELECT b.state,b.exercise_id,b.ledger_id,b.section_id,b.proposed_account FROM finance_budget b
     JOIN finance_exercise x ON x.id=b.exercise_id WHERE b.id=? AND x.organisation_id=? FOR UPDATE`,
    [command.budgetId, operation.context.organisationId]);
  const budget = rows[0];
  if (!budget) throw new RequestError(404, 'NOT_FOUND');
  if (budget.state !== 'proposed') throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  await assertSecondPerson(operation, budget.proposed_account);
  if (command.action === 'budget.approve') {
    await operation.db.execute(
      "UPDATE finance_budget SET state='replaced' WHERE exercise_id=? AND ledger_id=? AND section_id<=>? AND state='approved'",
      [budget.exercise_id, budget.ledger_id, budget.section_id]);
  }
  await operation.db.execute('UPDATE finance_budget SET state=?,decided_account=? WHERE id=?',
    [command.action === 'budget.approve' ? 'approved' : 'rejected', operation.accountId, command.budgetId]);
}

// Controlled regularisation of a fund deficit: unrestricted money is reassigned, on a second person's decision.
export async function requestFundCover(
  operation: Operation, command: { fundId: string; bankAccountId: string; amount: string; reason: string;
    reference: string },
) {
  const fund = await owned(operation, 'finance_fund', command.fundId);
  const amount = centimes(command.amount);
  if (amount > -await fundBalance(operation.db, fund!)) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  const transfer = randomUUID();
  await operation.db.execute(
    `INSERT INTO finance_fund_transfer (id,fund_id,bank_id,amount,reason,requested_account,reference)
     VALUES (?,?,?,?,?,?,?)`,
    [transfer, fund, await ledger(operation, command.bankAccountId, 'bank'), amount, command.reason, operation.accountId,
      command.reference]);
  return transfer;
}

export async function decideFundCover(
  operation: Operation, command: { action: 'fund.cover.approve' | 'fund.cover.reject'; transferId: string;
    reference: string; entryDate: string },
) {
  const [rows] = await operation.db.execute<(RowDataPacket & {
    state: string; fund_id: string; bank_id: string; amount: number; requested_account: string; label: string;
  })[]>(
    `SELECT t.state,t.fund_id,t.bank_id,t.amount,t.requested_account,f.label FROM finance_fund_transfer t
     JOIN finance_fund f ON f.id=t.fund_id WHERE t.id=? AND f.organisation_id=? FOR UPDATE`,
    [command.transferId, operation.context.organisationId]);
  const transfer = rows[0];
  if (!transfer) throw new RequestError(404, 'NOT_FOUND');
  if (transfer.state !== 'requested') throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  await assertSecondPerson(operation, transfer.requested_account);
  let entry = null;
  if (command.action === 'fund.cover.approve') {
    const amount = Number(transfer.amount);
    if (amount > -await fundBalance(operation.db, transfer.fund_id)) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
    const [free] = await operation.db.execute<(RowDataPacket & { total: string | null })[]>(
      `SELECT SUM(CAST(debit AS SIGNED)-CAST(credit AS SIGNED)) AS total FROM finance_line
       WHERE ledger_id=? AND fund_id IS NULL`, [transfer.bank_id]);
    if (amount > Number(free[0]!.total ?? 0)) throw new RequestError(409, 'FUND_EXCEEDED');
    entry = await post(operation, 'operations', command.entryDate, ('Couverture · ' + transfer.label).slice(0, 200),
      command.reference, [{ ledger: transfer.bank_id, debit: amount, fund: transfer.fund_id },
        { ledger: transfer.bank_id, credit: amount }]);
  }
  await operation.db.execute('UPDATE finance_fund_transfer SET state=?,decided_account=?,entry_id=? WHERE id=?',
    [entry ? 'posted' : 'rejected', operation.accountId, entry, command.transferId]);
}
