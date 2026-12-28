// Controls a file before anything is written: its columns, each value, duplicates in the file and what already exists.
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { ColumnMapping } from './import-mapping.ts';
import { nameKey } from '../identity/civil.ts';
import type { Column, Domain } from './import-domains.ts';
import type { Cell } from './import-sheet.ts';

export type Issue = { line: number; column?: Column; code: IssueCode; severity: 'error' | 'warning' };
export type IssueCode = 'MISSING' | 'TOO_LONG' | 'BAD_DATE' | 'FUTURE_DATE' | 'BAD_AMOUNT' | 'DUPLICATE_IN_FILE' |
  'ALREADY_PRESENT' | 'SIMILAR_PERSON' | 'UNKNOWN_PERSON' | 'AMBIGUOUS_PERSON' | 'UNKNOWN_ACCOUNT' | 'ACCOUNT_KIND' |
  'ONE_SIDE' | 'REPRESENTATIVE_REQUIRED' | 'GROUP_SEASON' | 'UNKNOWN_SECTION' | 'UNKNOWN_GROUP' | 'BAD_TIME' |
  'UNKNOWN_KIND' | 'UNKNOWN_STATE' | 'BAD_QUANTITY' | 'EXPIRED' | 'OWN_RECORD';
export type Row = { line: number; values: Record<string, string> };
export type Parsed = { rows: Row[]; issues: Issue[]; missing: Column[]; ignored: string[] };

const headerKey = (value: string) => nameKey(value.replace(/\(.*?\)/g, ''));
const pad = (value: number) => String(value).padStart(2, '0');

function iso(year: number, month: number, day: number) {
  const date = new Date(Date.UTC(year, month - 1, day));
  const valid = year >= 1900 && year <= 2200 && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  return valid ? `${year}-${pad(month)}-${pad(day)}` : undefined;
}

// Day first, as written in Algeria, or ISO. A number in a spreadsheet date cell counts days since 1899-12-30.
export function readDate(cell: Cell) {
  const text = cell.text.trim();
  if (cell.numeric && /^\d+(\.\d+)?$/.test(text)) {
    const date = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(text)) * 86_400_000);
    return Number.isNaN(date.getTime()) ? undefined
      : iso(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
  }
  const local = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(text);
  if (local) return iso(Number(local[3]), Number(local[2]), Number(local[1]));
  const standard = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  return standard ? iso(Number(standard[1]), Number(standard[2]), Number(standard[3])) : undefined;
}

// Returned as the finance engine reads it: digits, a dot, two decimals. A doubtful separator is refused, not guessed.
export function readAmount(cell: Cell) {
  let text = cell.text.trim().replace(/[\s\u00a0\u202f]|DZD|DA$/gi, '');
  if (cell.numeric) {
    const value = Number(text);
    if (!(value >= 0) || Math.abs(value * 100 - Math.round(value * 100)) > 1e-6) return undefined;
    text = value.toFixed(2);
  }
  const match = /^(\d{1,9})(?:[.,](\d{1,2}))?$/.exec(text);
  return match && (Number(match[1]) || Number(match[2] ?? 0)) ? `${match[1]}.${(match[2] ?? '').padEnd(2, '0')}` : undefined;
}

function readValue(column: Column, cell: Cell, today: string): { value: string; code?: IssueCode } {
  const text = cell.text.trim().replace(/\s+/g, ' ');
  if (!text) return column.required ? { value: '', code: 'MISSING' } : { value: '' };
  if (column.kind === 'text') {
    return text.length > column.max! ? { value: text, code: 'TOO_LONG' } : { value: text };
  }
  if (column.kind === 'amount') {
    const amount = readAmount(cell);
    return amount ? { value: amount } : { value: text, code: 'BAD_AMOUNT' };
  }
  const date = readDate(cell);
  if (!date) return { value: text, code: 'BAD_DATE' };
  return column.kind === 'past-date' && date > today ? { value: date, code: 'FUTURE_DATE' } : { value: date };
}

export function readRows(domain: Domain, cells: Cell[][], today: string, mapping?:ColumnMapping): Parsed {
  const [header = [], ...body] = cells;
  const found = new Map<string, number>();
  const ignored: string[] = [];
  header.forEach((cell, index) => {
    const key = headerKey(cell.text);
    const column = mapping ? domain.columns.find(entry=>mapping[entry.key]&&nameKey(mapping[entry.key]!)===nameKey(cell.text)) : domain.columns.find((entry) => entry.label.some((label) => headerKey(label) === key));
    if(mapping&&column&&found.has(column.key))throw new RequestError(422,'INVALID_INPUT');
    if (column && !found.has(column.key)) found.set(column.key, index);
    else if (cell.text.trim()) ignored.push(cell.text.trim());
  });
  const missing = domain.columns.filter((entry) => entry.required && !found.has(entry.key));
  const issues: Issue[] = [];
  const rows: Row[] = [];
  if (missing.length) return { rows, issues, missing, ignored };
  const seen = new Set<string>();
  body.forEach((line, index) => {
    if (line.every((cell) => !cell.text.trim())) return;
    const row: Row = { line: index + 2, values: {} };
    for (const column of domain.columns) {
      const read = readValue(column, line[found.get(column.key) ?? -1] ?? { text: '', numeric: false }, today);
      row.values[column.key] = read.value;
      if (read.code) issues.push({ line: row.line, column, code: read.code, severity: 'error' });
    }
    const identity = domain.unique.map((key) => nameKey(row.values[key] ?? '')).join('|');
    if (seen.has(identity)) issues.push({ line: row.line, code: 'DUPLICATE_IN_FILE', severity: 'error' });
    seen.add(identity);
    rows.push(row);
  });
  return { rows, issues, missing, ignored };
}
