// Amounts are exact integers of centimes; text is only converted at the edges.
import { RequestError } from '../../../../packages/shared/src/runtime.ts';

export function centimes(value: string) {
  const match = /^(\d{1,10})(?:[.,](\d{1,2}))?$/.exec(value.trim());
  const amount = match ? Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0')) : 0;
  if (!amount) throw new RequestError(422, 'INVALID_AMOUNT');
  return amount;
}

export function dinars(amount: number) {
  const absolute = Math.abs(amount);
  return (amount < 0 ? '-' : '') + Math.floor(absolute / 100) + ',' + String(absolute % 100).padStart(2, '0') + ' DZD';
}

/** Exact formatting for aggregates and scenarios beyond JavaScript's safe integer range. */
export function dinarsBigInt(amount: bigint) {
  const absolute = amount < 0n ? -amount : amount;
  return (amount < 0n ? '-' : '') + String(absolute / 100n) + ',' + String(absolute % 100n).padStart(2, '0') + ' DZD';
}
