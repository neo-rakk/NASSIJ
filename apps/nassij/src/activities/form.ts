import { RequestError } from '../../../../packages/shared/src/runtime.ts';

const numbers = ['minAge', 'maxAge', 'capacity', 'weeks'];
const booleans = ['membersOnly', 'feeRequired', 'membersRequired'];
const lines = (value: string) => value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);

// One definition per line; the last column marks a mandatory item.
function definitions(value: string, typed: boolean) {
  return value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line) => {
    const parts = line.split('|').map((part) => part.trim());
    const [code, fr, ar] = parts;
    const last = parts[typed ? 4 : 3];
    if (parts.length > (typed ? 5 : 4) || last && last !== 'obligatoire') throw new RequestError(422, 'INVALID_INPUT');
    return { code, fr, ar, ...(typed ? { type: parts[3] } : {}), required: last === 'obligatoire' };
  });
}

// Local input is Algerian civil time.
const instant = (value: string) => {
  const date = new Date(value + ':00+01:00');
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) || Number.isNaN(date.getTime())) {
    throw new RequestError(422, 'INVALID_DATE_RANGE');
  }
  return date.toISOString();
};

export function activityCommand(form: Record<string, string>) {
  const command: Record<string, unknown> = {};
  const entries: { personId: string; status: string }[] = [];
  for (const [key, raw] of Object.entries(form)) {
    const value = raw.trim();
    if (key === 'returnTo') continue;
    if (key.startsWith('status_')) entries.push({ personId: key.slice(7), status: value });
    else if (!value) continue;
    else if (key === 'fields' || key === 'documents') command[key] = definitions(value, key === 'fields');
    else if (key === 'requiredConditions') command[key] = lines(value);
    else if (key === 'startsAt' || key === 'endsAt') command[key] = instant(value);
    else if (numbers.includes(key)) command[key] = Number(value);
    else if (booleans.includes(key)) command[key] = value === 'yes';
    else command[key] = value;
  }
  if (entries.length) command.entries = entries;
  return command;
}
