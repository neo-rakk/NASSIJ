import { RequestError } from '../../../../packages/shared/src/runtime.ts';

const numbers = ['minAge', 'maxAge', 'capacity', 'weeks', 'days', 'occurrences', 'intervalDays'];
const booleans = ['membersOnly', 'renewal', 'feeRequired', 'membersRequired', 'enrolmentRequired'];
const lines = (value: string) => value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);

// Questions and pieces are typed row by row; their internal code follows the row, nobody writes it.
function definitions(form: Record<string, string>, prefix: 'question' | 'piece') {
  return Object.keys(form).flatMap((key) => {
    const row = new RegExp(`^${prefix}_fr_(\\d+)$`).exec(key)?.[1];
    return row ? [Number(row)] : [];
  }).sort((a, b) => a - b).flatMap((row) => {
    const value = (name: string) => (form[`${prefix}_${name}_${row}`] ?? '').trim();
    if (!value('fr') && !value('ar')) return [];
    const extra = prefix === 'question' ? { type: value('type') || 'text' } : { category: value('category') || 'other' };
    return [{ code: prefix + '-' + row, fr: value('fr'), ar: value('ar'), ...extra, required: value('required') === 'yes' }];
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
    else if (!value || /^(question|piece)_/.test(key)) continue;
    else if (key.startsWith('weekday_')) weekdays.push(Number(key.slice(8)));
    else if (key === 'skip') command[key] = lines(value);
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
  const questions = definitions(form, 'question');
  const pieces = definitions(form, 'piece');
  if (questions.length) command.fields = questions;
  if (pieces.length) command.documents = pieces;
  if (entries.length) command.entries = entries;
  if (weekdays.length) command.weekdays = weekdays;
  return command;
}
