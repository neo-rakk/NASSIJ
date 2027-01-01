import { RequestError } from '../../../../packages/shared/src/runtime.ts';

const numbers = ['minAge', 'maxAge', 'capacity', 'weeks', 'days', 'occurrences', 'intervalDays'];
const booleans = ['membersOnly', 'renewal', 'feeRequired', 'membersRequired', 'enrolmentRequired'];
const lines = (value: string) => value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);

// One definition per line. Questions: code, French, Arabic, type, mandatory. Pieces: code, French, Arabic, mandatory, category.
function definitions(value: string, typed: boolean) {
  return lines(value).map((line) => {
    const parts = line.split('|').map((part) => part.trim());
    const [code, fr, ar] = parts;
    const last = parts[typed ? 4 : 3];
    if (parts.length > 5 || last && last !== 'obligatoire') throw new RequestError(422, 'INVALID_INPUT');
    const extra = typed ? { type: parts[3] } : parts[4] ? { category: parts[4] } : {};
    return { code, fr, ar, ...extra, required: last === 'obligatoire' };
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
  const weekdays: number[] = [];
  for (const [key, raw] of Object.entries(form)) {
    const value = raw.trim();
    if (key === 'returnTo') continue;
    if (key.startsWith('status_')) { if(value)entries.push({ personId: key.slice(7), status: value }); }
    else if (!value) continue;
    else if (key.startsWith('weekday_')) weekdays.push(Number(key.slice(8)));
    else if (key === 'skip') command[key] = lines(value);
    else if (key === 'fields' || key === 'documents') command[key] = definitions(value, key === 'fields');
    else if (key === 'requiredConditions') command[key] = lines(value);
    else if (key === 'startsAt' || key === 'endsAt') command[key] = instant(value);
    else if (numbers.includes(key)) command[key] = Number(value);
    else if (booleans.includes(key)) command[key] = value === 'yes';
    else command[key] = value;
  }
  if (command.audienceKind) {
    const kind = command.audienceKind;
    const value = kind === 'section' ? command.audienceSection : kind === 'group' ? command.audienceGroup :
      kind === 'category' ? command.audienceCategory : command.audienceCode;
    command.audience = { kind, ...kind === 'invited' ? { code: value } :
      kind === 'category' ? { label: value } : kind === 'external' ? {} : { id: value } };
  }
  delete command.audienceKind;
  for (const field of ['audienceSection', 'audienceGroup', 'audienceCategory', 'audienceCode']) delete command[field];
  if (entries.length) command.entries = entries;
  if (weekdays.length) command.weekdays = weekdays;
  return command;
}
