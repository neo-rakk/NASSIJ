// Reads a table from a CSV file or the first sheet of an XLSX workbook. Nothing is executed or evaluated: a formula
// gives only the value the spreadsheet saved, and every size is bounded before anything is expanded.
import { inflateRawSync } from 'node:zlib';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';

export type Cell = { text: string; numeric: boolean };
export const maxSheetBytes = 2 * 1024 * 1024;
export const maxRows = 5000;
const maxColumns = 40;
const maxCell = 1000;
const maxExpanded = 20 * 1024 * 1024;

const refused = () => new RequestError(422, 'IMPORT_FILE_REFUSED');
const tooLarge = () => new RequestError(413, 'IMPORT_TOO_LARGE');

// UTF-8 first. Spreadsheets saved by Windows in French or Arabic use a single-byte page: the one whose letters are
// mostly Arabic is the Arabic one.
function decode(data: Buffer) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data);
  } catch {
    const arabic = new TextDecoder('windows-1256').decode(data);
    const high = data.reduce((count, byte) => count + (byte >= 0x80 ? 1 : 0), 0);
    const letters = arabic.match(/[ء-ي]/g)?.length ?? 0;
    const runs = arabic.match(/[ء-ي]{3,}/g)?.length ?? 0;
    return runs && letters > high / 2 ? arabic : new TextDecoder('windows-1252').decode(data);
  }
}

function separator(text: string) {
  const first = text.slice(0, text.search(/\r|\n|$/));
  const count = (mark: string) => first.split(mark).length - 1;
  return [';', ',', '\t'].reduce((best, mark) => count(mark) > count(best) ? mark : best, ';');
}

function parseCsv(text: string): Cell[][] {
  const mark = separator(text);
  const rows: Cell[][] = [];
  let row: Cell[] = [];
  let value = '';
  let quoted = false;
  const endCell = () => {
    if (value.length > maxCell || row.length >= maxColumns) throw tooLarge();
    row.push({ text: value, numeric: false });
    value = '';
  };
  const endRow = () => {
    endCell();
    rows.push(row);
    if (rows.length > maxRows + 1) throw tooLarge();
    row = [];
  };
  for (let index = 0; index < text.length; index++) {
    const char = text[index]!;
    if (quoted) {
      if (char !== '"') value += char;
      else if (text[index + 1] === '"') { value += '"'; index++; }
      else quoted = false;
    } else if (char === '"' && value === '') quoted = true;
    else if (char === mark) endCell();
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[index + 1] === '\n') index++;
      endRow();
    } else value += char;
  }
  if (quoted) throw refused();
  if (value !== '' || row.length) endRow();
  return rows;
}

// The entries of a ZIP archive, read from its central directory.
function unzip(data: Buffer) {
  const end = data.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0 || end + 22 > data.length) throw refused();
  const count = data.readUInt16LE(end + 10);
  let at = data.readUInt32LE(end + 16);
  const entries = new Map<string, () => string>();
  let budget = maxExpanded;
  for (let index = 0; index < count; index++) {
    if (at + 46 > data.length || data.readUInt32LE(at) !== 0x02014b50) throw refused();
    const method = data.readUInt16LE(at + 10);
    const size = data.readUInt32LE(at + 20);
    const nameLength = data.readUInt16LE(at + 28);
    const local = data.readUInt32LE(at + 42);
    const name = data.toString('utf8', at + 46, at + 46 + nameLength);
    at += 46 + nameLength + data.readUInt16LE(at + 30) + data.readUInt16LE(at + 32);
    entries.set(name, () => {
      if (local + 30 > data.length || method !== 0 && method !== 8 || budget <= 0) throw refused();
      const start = local + 30 + data.readUInt16LE(local + 26) + data.readUInt16LE(local + 28);
      const packed = data.subarray(start, start + size);
      let content: Buffer;
      try {
        content = method === 0 ? packed : inflateRawSync(packed, { maxOutputLength: budget });
      } catch {
        throw tooLarge();
      }
      budget -= content.length;
      const xml = content.toString('utf8');
      if (/<!(DOCTYPE|ENTITY)/i.test(xml)) throw refused();
      return xml;
    });
  }
  return (name: string) => entries.get(name)?.();
}

const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescapeXml = (value: string) => value.replace(/&(#x[0-9a-fA-F]{1,6}|#\d{1,7}|amp|lt|gt|quot|apos);/g,
  (whole, code: string) => {
    if (code[0] !== '#') return entities[code]!;
    const point = code[1] === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1));
    return point <= 0x10ffff ? String.fromCodePoint(point) : whole;
  });
const attribute = (tag: string, name: string) => new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(tag)?.[1];

// The elements of one name, each as its attributes and content. One pass from left to right: a tag left open is
// refused instead of being searched for again from every later position.
function* elements(xml: string, name: string): Generator<[tag: string, body: string]> {
  const open = '<' + name;
  for (let at = xml.indexOf(open); at >= 0; at = xml.indexOf(open, at)) {
    const after = at + open.length;
    at = after;
    if (!/[\s/>]/.test(xml[after] ?? '')) continue;
    const end = xml.indexOf('>', after);
    if (end < 0) throw refused();
    const closed = xml[end - 1] === '/';
    const tag = xml.slice(after, closed ? end - 1 : end);
    const close = closed ? end : xml.indexOf(`</${name}>`, end);
    if (close < 0) throw refused();
    at = close;
    yield [tag, closed ? '' : xml.slice(end + 1, close)];
  }
}
const first = (xml: string, name: string) => elements(xml, name).next().value;
// The pronunciation guides some keyboards add are not part of the text.
function texts(xml: string) {
  let kept = '';
  let from = 0;
  for (let at = xml.indexOf('<rPh'); at >= 0; at = xml.indexOf('<rPh', from)) {
    const close = xml.indexOf('</rPh>', at);
    if (close < 0) throw refused();
    kept += xml.slice(from, at);
    from = close + 6;
  }
  return unescapeXml([...elements(kept + xml.slice(from), 't')].map(([, body]) => body).join(''));
}

function columnOf(reference: string) {
  let column = 0;
  for (const letter of /^[A-Z]{1,3}/.exec(reference)?.[0] ?? '') column = column * 26 + letter.charCodeAt(0) - 64;
  return column - 1;
}

function firstSheet(part: (name: string) => string | undefined) {
  const workbook = part('xl/workbook.xml');
  const relations = part('xl/_rels/workbook.xml.rels');
  const sheet = workbook ? first(workbook, 'sheet') : undefined;
  const id = sheet && attribute(sheet[0], 'r:id');
  const target = id && relations && [...elements(relations, 'Relationship')]
    .find(([tag]) => attribute(tag, 'Id') === id);
  const path = target ? attribute(target[0], 'Target') : undefined;
  if (!path) throw refused();
  return part(path.startsWith('/') ? path.slice(1) : 'xl/' + path);
}

function cellValue(tag: string, body: string, shared: string[]): Cell {
  const type = attribute(tag, 't');
  const value = unescapeXml(first(body, 'v')?.[1] ?? '');
  if (type === 's') return { text: shared[Number(value)] ?? '', numeric: false };
  if (type === 'inlineStr') return { text: texts(body), numeric: false };
  return { text: value, numeric: (!type || type === 'n') && value !== '' };
}

function parseXlsx(data: Buffer): Cell[][] {
  const part = unzip(data);
  const sheet = firstSheet(part);
  if (sheet === undefined) throw refused();
  const shared = [...elements(part('xl/sharedStrings.xml') ?? '', 'si')].map(([, body]) => texts(body));
  const rows: Cell[][] = [];
  for (const [rowTag, body] of elements(sheet, 'row')) {
    const number = Number(attribute(rowTag, 'r') ?? rows.length + 1);
    // Empty rows are not written in the file: they are kept so that reported line numbers match the spreadsheet.
    if (!Number.isInteger(number) || number <= rows.length) throw refused();
    if (number > maxRows + 1) throw tooLarge();
    while (rows.length < number - 1) rows.push([]);
    const row: Cell[] = [];
    for (const [tag, content] of elements(body, 'c')) {
      const column = attribute(tag, 'r') ? columnOf(attribute(tag, 'r')!) : row.length;
      const cell = cellValue(tag, content, shared);
      if (column < 0 || cell.text === '') continue;
      if (column >= maxColumns || cell.text.length > maxCell) throw tooLarge();
      while (row.length < column) row.push({ text: '', numeric: false });
      row[column] = cell;
    }
    rows.push(row);
  }
  return rows;
}

export function readSheet(data: Buffer): Cell[][] {
  if (data.length > maxSheetBytes) throw tooLarge();
  if (data.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))) return parseXlsx(data);
  // The old binary .xls and any other binary file are refused rather than read as text.
  if (data.includes(0)) throw refused();
  return parseCsv(decode(data).replace(/^\uFEFF/, ''));
}
