// A declared settlement is not money received: another, disinterested person reconciles it with the statement.
import { randomUUID } from 'node:crypto';
import type { RowDataPacket } from 'mysql2/promise';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import { requirePerson } from '../identity/access.ts';
import { civilToday } from '../profile.ts';
import { fundBalance, receivableBalance } from './balances.ts';
import { assertDisinterested, assertSecondPerson } from './conflicts.ts';
import { ledger, owned, post, reverse } from './ledger.ts';
import type { Line, Operation } from './ledger.ts';
import { centimes } from './money.ts';
import { requireReceivable } from './receivables.ts';

type Declaration = {
  payer: string; payerPersonId?: string; method: string; externalReference: string; receivedOn: string;
  bankAccountId: string; allocations: { receivableId: string; amount: string }[]; amount?: string;
  revenueAccountId?: string; fundId?: string; reference: string;
};
export async function declarePayment(operation: Operation, command: Declaration) {
  const bank = await ledger(operation, command.bankAccountId, 'bank');
  if (command.receivedOn > civilToday()) throw new RequestError(422, 'INVALID_DATE_RANGE');
  if (command.payerPersonId) {
    await requirePerson(operation.db, operation.context.organisationId, command.payerPersonId);
  }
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
    const balance = await receivableBalance(operation.db, item.receivable);
    // Declared payments reserve their share so the same balance is never collected twice.
    if (balance.paid + balance.pending + item.amount > balance.due) throw new RequestError(409, 'OVERPAYMENT');
  }
  const total = income ? centimes(command.amount!) : allocations.reduce((sum, item) => sum + item.amount, 0);
  const [twin] = await operation.db.execute<RowDataPacket[]>(
    'SELECT id FROM finance_payment WHERE live_reference=?', [command.method + ':' + command.externalReference]);
  if (twin.length) throw new RequestError(409, 'DUPLICATE_PAYMENT');
  const payment = randomUUID();
  await operation.db.execute(
    `INSERT INTO finance_payment (id,organisation_id,payer,payer_person_id,method,external_reference,amount,received_on,
       bank_id,revenue_id,fund_id,declared_account,reference) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [payment, operation.context.organisationId, command.payer, command.payerPersonId ?? null, command.method,
      command.externalReference, total, command.receivedOn, bank,
      income ? await ledger(operation, command.revenueAccountId!, 'revenue') : null,
      await owned(operation, 'finance_fund', command.fundId), operation.accountId, command.reference]);
  for (const item of allocations) {
    await operation.db.execute('INSERT INTO finance_allocation VALUES (?,?,?)', [payment, item.receivable, item.amount]);
  }
  return payment;
}

type Payment = RowDataPacket & {
  state: string; amount: number; received_on: string; bank_id: string; revenue_id: string | null; fund_id: string | null;
  declared_account: string; entry_id: string | null; payer: string; payer_person_id: string | null;
};
export async function decidePayment(
  operation: Operation, command: { action: string; paymentId: string; reference: string },
) {
  const [rows] = await operation.db.execute<Payment[]>(
    `SELECT state,amount,received_on,bank_id,revenue_id,fund_id,declared_account,entry_id,payer,payer_person_id
     FROM finance_payment WHERE id=? AND organisation_id=? FOR UPDATE`,
    [command.paymentId, operation.context.organisationId]);
  const payment = rows[0];
  if (!payment) throw new RequestError(404, 'NOT_FOUND');
  if (payment.state !== (command.action === 'payment.reverse' ? 'reconciled' : 'declared')) {
    throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  }
  const [shares] = await operation.db.execute<(RowDataPacket & { amount: number; person_id: string; ledger: string })[]>(
    `SELECT a.amount,r.person_id,l.ledger_id AS ledger FROM finance_allocation a
     JOIN finance_receivable r ON r.id=a.receivable_id JOIN finance_line l ON l.entry_id=r.entry_id AND l.position=0
     WHERE a.payment_id=?`, [command.paymentId]);
  await assertDisinterested(operation, [...shares.map((share) => share.person_id), payment.payer_person_id], [payment.payer]);
  await assertSecondPerson(operation, payment.declared_account);
  if (command.action === 'payment.reverse') {
    // A correction is never refused for lack of funds: the deficit it reveals is flagged and blocks new spending.
    await reverse(operation, payment.entry_id!, command.reference);
    await operation.db.execute("UPDATE finance_payment SET state='reversed' WHERE id=?", [command.paymentId]);
    return { deficit: payment.fund_id !== null && await fundBalance(operation.db, payment.fund_id) < 0 };
  }
  if (command.action === 'payment.reject') {
    await operation.db.execute("UPDATE finance_payment SET state='rejected',reconciled_account=? WHERE id=?",
      [operation.accountId, command.paymentId]);
    return { deficit: false };
  }
  const credits: Line[] = payment.revenue_id
    ? [{ ledger: payment.revenue_id, credit: Number(payment.amount), fund: payment.fund_id }]
    : shares.map((share) => ({ ledger: share.ledger, credit: Number(share.amount) }));
  const entry = await post(operation, 'bank', payment.received_on, payment.payer, command.reference,
    [{ ledger: payment.bank_id, debit: Number(payment.amount), fund: payment.fund_id }, ...credits]);
  await operation.db.execute(
    "UPDATE finance_payment SET state='reconciled',reconciled_account=?,entry_id=? WHERE id=?",
    [operation.accountId, entry, command.paymentId]);
  return { deficit: false };
}
