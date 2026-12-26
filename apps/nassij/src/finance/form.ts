import { RequestError } from '../../../../packages/shared/src/runtime.ts';

export function financeCommand(form: Record<string, string>) {
  const command: Record<string, unknown> = {};
  const allocations: { receivableId: string; amount: string }[] = [];
  for (const [key, raw] of Object.entries(form)) {
    const value = raw.trim();
    if (!value) continue;
    if (key.startsWith('pay_')) allocations.push({ receivableId: key.slice(4), amount: value });
    else command[key] = value;
  }
  // A settlement form without any share must not become an unrelated income.
  if (command.action === 'payment.declare' && !command.revenueAccountId && !allocations.length) {
    throw new RequestError(422, 'INVALID_AMOUNT');
  }
  if (allocations.length) command.allocations = allocations;
  return command;
}
