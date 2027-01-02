// HTML forms send text: it is turned into the typed command before validation.
import { RequestError } from '../../../../packages/shared/src/runtime.ts';

const booleans = ['enabled', 'inMenu', 'pinned', 'visible', 'hideNewsMenu', 'hideEventsMenu', 'hideOffersMenu', 'hideNassijSignature', 'featured', 'postponed'];
const dates = ['publishAt', 'eventStart', 'eventEnd'];
const shown = /^show_(\w+)$/;

export function siteCommand(form: Record<string, string>) {
  const command: Record<string, unknown> = {};
  // "show_<block>" says a home block is displayed, "order_<block>" where.
  const blocks: [string, number][] = [];
  // "item<n><field>" fills the numbered elements of a block; untitled ones are left out.
  const items: Record<string, string>[] = [];
  const pictures: string[] = [];
  const files: string[] = [];
  for (const [key, raw] of Object.entries(form)) {
    const value = raw.replaceAll('\r\n', '\n').trim();
    if (!value) continue;
    const item = /^item(\d)(titleFr|titleAr|textFr|textAr|mediaId|url)$/.exec(key);
    if (item) {
      (items[Number(item[1])] ??= {})[item[2]!] = value;
      continue;
    }
    if (/^image\d$/.test(key)) {
      pictures.push(value);
      continue;
    }
    if (/^file\d$/.test(key)) {
      files.push(value);
      continue;
    }
    const block = shown.exec(key)?.[1];
    if (block) blocks.push([block, Number(form['order_' + block]) || 0]);
    else if (key.startsWith('order_')) continue;
    else if (booleans.includes(key)) command[key] = value === 'yes';
    else if (key === 'position') command[key] = Number(value);
    else if (dates.includes(key)) {
      // Local input is Algerian civil time.
      const date = new Date(value + ':00+01:00');
      if (Number.isNaN(date.getTime())) throw new RequestError(422, 'INVALID_DATE_RANGE');
      command[key] = date.toISOString();
    } else command[key] = value;
  }
  const titled = items.filter((item) => item?.titleFr);
  if (titled.length) command.items = titled;
  if (pictures.length) command.images = pictures;
  if (files.length) command.files = files;
  if (Object.keys(form).some((key) => key.startsWith('order_'))) {
    command.home = blocks.sort((a, b) => a[1] - b[1]).map(([block]) => block);
  }
  return command;
}
