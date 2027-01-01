// ED-038: an assisted settlement plan. It moves the deadline of the debt to the last part, and changes nothing else.
import { randomUUID } from 'node:crypto';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import { requireFeature } from '../identity/context.ts';
import type { Rights } from '../identity/context.ts';
import { civilToday } from '../profile.ts';
import { receivableBalance } from './balances.ts';
import type { Operation } from './ledger.ts';
import { requireReceivable, rescheduleReceivable } from './receivables.ts';

// The same day each month, or the last day of a shorter month.
function monthsAfter(day: string, months: number) {
  const [year, month, date] = day.split('-').map(Number) as [number, number, number];
  const last = new Date(Date.UTC(year, month + months, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1 + months, Math.min(date, last))).toISOString().slice(0, 10);
}

export async function planReceivable(
  operation: Operation & { context: Rights },
  command: { receivableId: string; count: string; firstDueOn: string; note: string; reference: string },
) {
  requireFeature(operation.context, 'ED-038');
  const receivable = await requireReceivable(operation, command.receivableId);
  const balance = await receivableBalance(operation.db, receivable.id);
  if (balance.pending) throw new RequestError(409, 'PAYMENTS_PENDING');
  const count = Number(command.count);
  const rest = balance.due - balance.paid;
  if (rest < count) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  const dates = Array.from({ length: count }, (_, index) => monthsAfter(command.firstDueOn, index));
  if (command.firstDueOn <= civilToday()) throw new RequestError(422, 'INVALID_DATE_RANGE');
  // The deadline moves under the same controls as a plain postponement.
  await rescheduleReceivable(operation, { ...command, dueOn: dates[count - 1]! });
  const plan = randomUUID();
  const share = Math.floor(rest / count);
  for (const [index, due] of dates.entries()) {
    await operation.db.execute(
      `INSERT INTO finance_installment (plan_id,position,receivable_id,due_on,amount,covered_before,created_at)
       VALUES (?,?,?,?,?,?,UTC_TIMESTAMP(3))`,
      [plan, index + 1, receivable.id, due, index ? share : rest - share * (count - 1), balance.paid]);
  }
  return receivable.id;
}
