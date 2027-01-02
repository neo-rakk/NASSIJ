// ED-034: the statements computed from a fictive two-year book.
import assert from 'node:assert/strict';
import test from 'node:test';
import { annualStatements } from '../apps/nassij/src/finance/reports.ts';
import type { Movement } from '../apps/nassij/src/finance/reports.ts';

const labels: Record<string, string> = { '5120': 'Banque', '1000': 'Fonds', '2150': 'Matériel', '4010': 'Fournisseur',
  '7500': 'Cotisations', '6100': 'Services' };
let next = 0;
const entry = (year: string, date: string, debit: string, credit: string, amount: number, kind: string | null = null) => {
  next += 1;
  const line = (code: string, left: number, right: number): Movement => ({ entry: year + next, exercise: year,
    number: year === '2025' ? next : next - 2, journal: 'operations', date: year + date, title: 'Écriture fictive',
    reference: 'RECETTE', kind, code, label: labels[code]!, debit: left, credit: right });
  return [line(debit, amount, 0), line(credit, 0, amount)];
};
const period = (year: string) => ({ id: year, startsOn: year + '-01-01', endsOn: year + '-12-31', closed: year === '2025' });

test('the balance sheet carries the earlier exercise and every statement agrees', () => {
  const book = [
    ...entry('2025', '-01-01', '5120', '1000', 100_000, 'opening'),
    ...entry('2025', '-03-01', '5120', '7500', 50_000),
    ...entry('2026', '-02-01', '6100', '4010', 20_000),
    ...entry('2026', '-03-01', '4010', '5120', 15_000),
    ...entry('2026', '-04-01', '2150', '5120', 30_000),
    ...entry('2026', '-05-01', '5120', '7500', 40_000),
  ];
  const report = annualStatements(book, period('2026'), period('2025'));
  assert.deepEqual(Object.values(report.controls), [true, true, true, true, true, true]);
  assert.equal(report.totals.assets, 175_000);
  assert.equal(report.totals.previousAssets, 150_000);
  assert.equal(report.totals.retained, 50_000);
  assert.equal(report.totals.result, 20_000);
  assert.deepEqual([report.flows.opening, report.flows.operating, report.flows.investing, report.flows.closing],
    [150_000, 25_000, -30_000, 145_000]);
  assert.equal(report.income.reduce((sum, item) => sum + item.previous, 0), 50_000);
});

test('a broken book is reported, not hidden', () => {
  const book = [...entry('2025', '-03-01', '5120', '7500', 10_000), ...entry('2026', '-01-01', '5120', '1000', 10_000, 'opening')];
  book.push({ ...book[2]!, entry: 'seul', number: 9, debit: 5, credit: 0, kind: null });
  const { controls } = annualStatements(book, period('2026'), period('2025'));
  assert.equal(controls.entries, false);
  assert.equal(controls.numbering, false);
  assert.equal(controls.sheet, false);
  assert.equal(controls.takeover, false);
});
