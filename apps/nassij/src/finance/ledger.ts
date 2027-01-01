// The only writer of the books: balanced entries, in an open exercise, never edited.
import { randomUUID } from 'node:crypto';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { Context } from '../identity/context.ts';
import { civilToday } from '../profile.ts';

export type Operation = { db: PoolConnection; context: Context; accountId: string; personId: string };
export type Line = { ledger: string; debit?: number; credit?: number; section?: string | null; fund?: string | null };

export async function ledger(operation: Operation, account: string, kind?: string) {
  const [rows] = await operation.db.execute<(RowDataPacket & { kind: string })[]>(
    'SELECT kind FROM finance_account WHERE id=? AND organisation_id=?', [account, operation.context.organisationId]);
  if (!rows[0] || kind && rows[0].kind !== kind) throw new RequestError(422, 'ACCOUNT_KIND_MISMATCH');
  return account;
}

export async function owned(operation: Operation, table: 'finance_fund' | 'activity_section' | 'activity_offer', value: string | undefined) {
  if (value === undefined) return null;
  const [rows] = await operation.db.execute<RowDataPacket[]>(
    `SELECT id FROM ${table} WHERE id=? AND organisation_id=?`, [value, operation.context.organisationId]);
  if (!rows.length) throw new RequestError(404, 'NOT_FOUND');
  return value;
}

export async function openExercise(db: PoolConnection, organisation: string, day: string) {
  const [open] = await db.execute<(RowDataPacket & { id: string; starts_on: string })[]>(
    `SELECT id,starts_on FROM finance_exercise WHERE organisation_id=? AND starts_on<=? AND ends_on>=? AND closed_at IS NULL
     FOR UPDATE`, [organisation, day, day]);
  if (!open[0]) throw new RequestError(409, 'PERIOD_CLOSED');
  return open[0];
}

export async function post(
  operation: Operation, journal: string, day: string, title: string, proof: string, lines: Line[],
  { reverses, offer }: { reverses?: string; offer?: string | null } = {},
) {
  const total = (side: 'debit' | 'credit') => lines.reduce((sum, line) => sum + (line[side] ?? 0), 0);
  if (!total('debit') || total('debit') !== total('credit')) throw new RequestError(422, 'ENTRY_UNBALANCED');
  if (day > civilToday()) throw new RequestError(422, 'INVALID_DATE_RANGE');
  const exercise = await openExercise(operation.db, operation.context.organisationId, day);
  const [last] = await operation.db.execute<(RowDataPacket & { number: number | null })[]>(
    'SELECT MAX(number) AS number FROM finance_entry WHERE exercise_id=?', [exercise.id]);
  const entry = randomUUID();
  await operation.db.execute(
    `INSERT INTO finance_entry (id,exercise_id,number,journal,entry_date,label,reverses_id,account_id,reference,offer_id)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [entry, exercise.id, Number(last[0]!.number ?? 0) + 1, journal, day, title, reverses ?? null, operation.accountId, proof, offer ?? null]);
  for (const [position, line] of lines.entries()) {
    await operation.db.execute('INSERT INTO finance_line VALUES (?,?,?,?,?,?,?)',
      [entry, position, line.ledger, line.section ?? null, line.fund ?? null, line.debit ?? 0, line.credit ?? 0]);
  }
  return entry;
}

// A reversal is dated today, so a closed exercise is never written again.
export async function reverse(operation: Operation, entry: string, proof: string) {
  const [header] = await operation.db.execute<(RowDataPacket & { journal: string; label: string; offer_id: string | null })[]>(
    `SELECT e.journal,e.label,e.offer_id FROM finance_entry e JOIN finance_exercise x ON x.id=e.exercise_id
     WHERE e.id=? AND x.organisation_id=? AND e.reverses_id IS NULL`, [entry, operation.context.organisationId]);
  if (!header[0]) throw new RequestError(404, 'NOT_FOUND');
  const [done] = await operation.db.execute<RowDataPacket[]>('SELECT id FROM finance_entry WHERE reverses_id=?', [entry]);
  if (done.length) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  const [lines] = await operation.db.execute<(RowDataPacket & {
    ledger_id: string; section_id: string | null; fund_id: string | null; debit: number; credit: number;
  })[]>('SELECT ledger_id,section_id,fund_id,debit,credit FROM finance_line WHERE entry_id=? ORDER BY position', [entry]);
  return post(operation, header[0].journal, civilToday(), ('↺ ' + header[0].label).slice(0, 200), proof,
    lines.map((line) => ({ ledger: line.ledger_id, section: line.section_id, fund: line.fund_id,
      debit: Number(line.credit), credit: Number(line.debit) })), { reverses: entry, offer: header[0].offer_id });
}
