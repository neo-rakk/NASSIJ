import { RequestError } from '../../../../packages/shared/src/runtime.ts';

export function financeCommand(form: Record<string, string>) {
  const command: Record<string, unknown> = {};
  const allocations: { receivableId: string; amount: string }[] = [];
  const lines: Record<string, string>[] = [];
  for (const [key, raw] of Object.entries(form)) {
    const value = raw.trim();
    if (!value) continue;
    const line = /^line(\d)_(accountId|sectionId|debit|credit)$/.exec(key);
    if (line) (lines[Number(line[1])] ??= {})[line[2]!] = value;
    else if (key.startsWith('pay_')) allocations.push({ receivableId: key.slice(4), amount: value });
    else command[key] = value;
  }
  // A settlement form without any share must not become an unrelated income.
  if (command.action === 'payment.declare' && !command.revenueAccountId && !allocations.length) {
    throw new RequestError(422, 'INVALID_AMOUNT');
  }
  if (allocations.length) command.allocations = allocations;
  // A line left with only its preselected account is an unused row of the form.
  const used = lines.filter((line) => line && (line.debit || line.credit));
  if (command.action === 'entry.request') command.lines = used;
  return command;
}
