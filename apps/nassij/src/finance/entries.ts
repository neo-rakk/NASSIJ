// N4-03. Manual entries for what no other record produces. Each nature has its own shape, so that none of them can
// stand in for a debt, an income, an expense or a restricted fund; a second person validates on a supporting document.
import { randomUUID } from 'node:crypto';
import type { RowDataPacket } from 'mysql2/promise';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import { civilToday } from '../profile.ts';
import { assertSecondPerson } from './conflicts.ts';
import { openExercise, owned, post, reverse } from './ledger.ts';
import type { Operation } from './ledger.ts';
import { centimes } from './money.ts';

export const manualKinds = ['opening', 'bank-adjustment', 'reclassification', 'accrual'] as const;
type Manual = {
  kind: (typeof manualKinds)[number]; entryDate: string; label: string; justification: string; proofReference: string;
  statementReference?: string; lines: { accountId: string; sectionId?: string; debit?: string; credit?: string }[];
  reference: string;
};

// Receivable accounts are never written by hand: their detail is the list of debts.
const allowed: Record<Manual['kind'], string[]> = {
  opening: ['bank', 'other'],
  'bank-adjustment': ['bank', 'revenue', 'expense'],
  reclassification: ['revenue', 'expense', 'other'],
  accrual: ['revenue', 'expense', 'other'],
};

function assertShape(command: Manual, kinds: string[], exerciseStart: string) {
  if (kinds.some((kind) => !allowed[command.kind].includes(kind))) throw new RequestError(422, 'MANUAL_ENTRY_REFUSED');
  const refused =
    command.kind === 'opening' && command.entryDate !== exerciseStart ||
    // A bank movement is justified by a statement and always touches the bank.
    command.kind === 'bank-adjustment' && (!command.statementReference || !kinds.includes('bank') ||
      kinds.every((kind) => kind === 'bank')) ||
    command.kind === 'reclassification' && new Set(kinds).size > 1 ||
    // An accrual has a counterpart outside the result.
    command.kind === 'accrual' && !kinds.includes('other');
  if (refused) throw new RequestError(422, 'MANUAL_ENTRY_REFUSED');
}

export async function requestManualEntry(operation: Operation, command: Manual) {
  if (command.entryDate > civilToday()) throw new RequestError(422, 'INVALID_DATE_RANGE');
  const exercise = await openExercise(operation.db, operation.context.organisationId, command.entryDate);
  const lines: { ledger: string; section: string | null; debit: number; credit: number }[] = [];
  const kinds: string[] = [];
  for (const line of command.lines) {
    if (Boolean(line.debit) === Boolean(line.credit)) throw new RequestError(422, 'ENTRY_UNBALANCED');
    const [rows] = await operation.db.execute<(RowDataPacket & { kind: string })[]>(
      'SELECT kind FROM finance_account WHERE id=? AND organisation_id=?',
      [line.accountId, operation.context.organisationId]);
    if (!rows[0]) throw new RequestError(422, 'ACCOUNT_KIND_MISMATCH');
    kinds.push(rows[0].kind);
    lines.push({ ledger: line.accountId, section: await owned(operation, 'activity_section', line.sectionId),
      debit: line.debit ? centimes(line.debit) : 0, credit: line.credit ? centimes(line.credit) : 0 });
  }
  assertShape(command, kinds, exercise.starts_on);
  const total = (side: 'debit' | 'credit') => lines.reduce((sum, line) => sum + line[side], 0);
  if (total('debit') !== total('credit')) throw new RequestError(422, 'ENTRY_UNBALANCED');
  const manual = randomUUID();
  await operation.db.execute(
    `INSERT INTO finance_manual (id,organisation_id,kind,entry_date,label,justification,proof_reference,
       statement_reference,requested_account,reference) VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [manual, operation.context.organisationId, command.kind, command.entryDate, command.label, command.justification,
      command.proofReference, command.statementReference ?? null, operation.accountId, command.reference]);
  for (const [position, line] of lines.entries()) {
    await operation.db.execute('INSERT INTO finance_manual_line VALUES (?,?,?,?,?,?)',
      [manual, position, line.ledger, line.section, line.debit, line.credit]);
  }
  return manual;
}

export async function decideManualEntry(
  operation: Operation, command: { action: 'entry.approve' | 'entry.reject'; manualId: string; reference: string },
) {
  const [rows] = await operation.db.execute<(RowDataPacket & {
    state: string; kind: string; entry_date: string; label: string; requested_account: string;
  })[]>(
    `SELECT state,kind,entry_date,label,requested_account FROM finance_manual WHERE id=? AND organisation_id=? FOR UPDATE`,
    [command.manualId, operation.context.organisationId]);
  const manual = rows[0];
  if (!manual) throw new RequestError(404, 'NOT_FOUND');
  if (manual.state !== 'requested') throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  await assertSecondPerson(operation, manual.requested_account);
  let entry = null;
  if (command.action === 'entry.approve') {
    const [lines] = await operation.db.execute<(RowDataPacket & {
      ledger_id: string; section_id: string | null; debit: number; credit: number;
    })[]>('SELECT ledger_id,section_id,debit,credit FROM finance_manual_line WHERE manual_id=? ORDER BY position',
      [command.manualId]);
    entry = await post(operation, manual.kind === 'bank-adjustment' ? 'bank' : 'operations', manual.entry_date, manual.label,
      command.reference, lines.map((line) => ({ ledger: line.ledger_id, section: line.section_id,
        debit: Number(line.debit), credit: Number(line.credit) })));
  }
  await operation.db.execute('UPDATE finance_manual SET state=?,decided_account=?,entry_id=? WHERE id=?',
    [entry ? 'posted' : 'rejected', operation.accountId, entry, command.manualId]);
}

// Entries produced by a debt, a settlement, an expense or a credit note are corrected through that record.
export async function reverseManualEntry(operation: Operation, command: { entryId: string; reference: string }) {
  const [manual] = await operation.db.execute<(RowDataPacket & { requested_account: string })[]>(
    `SELECT requested_account FROM finance_manual WHERE entry_id=? AND organisation_id=?
     UNION ALL SELECT t.requested_account FROM finance_fund_transfer t JOIN finance_fund f ON f.id=t.fund_id
       WHERE t.entry_id=? AND f.organisation_id=?`,
    [command.entryId, operation.context.organisationId, command.entryId, operation.context.organisationId]);
  if (!manual[0]) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  await assertSecondPerson(operation, manual[0].requested_account);
  return reverse(operation, command.entryId, command.reference);
}
