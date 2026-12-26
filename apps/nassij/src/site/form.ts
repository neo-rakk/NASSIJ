// HTML forms send text: it is turned into the typed command before validation.
import { RequestError } from '../../../../packages/shared/src/runtime.ts';

const booleans = ['enabled', 'inMenu', 'pinned', 'visible'];

export function siteCommand(form: Record<string, string>) {
  const command: Record<string, unknown> = {};
  for (const [key, raw] of Object.entries(form)) {
    const value = raw.replaceAll('\r\n', '\n').trim();
    if (!value) continue;
    if (booleans.includes(key)) command[key] = value === 'yes';
    else if (key === 'position') command[key] = Number(value);
    else if (key === 'publishAt') {
      // Local input is Algerian civil time.
      const date = new Date(value + ':00+01:00');
      if (Number.isNaN(date.getTime())) throw new RequestError(422, 'INVALID_DATE_RANGE');
      command[key] = date.toISOString();
    } else command[key] = value;
  }
  return command;
}
