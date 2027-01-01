// A bank statement is kept as evidence to compare with declared settlements. It never reconciles anything by itself.
import { randomUUID } from 'node:crypto';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import { scanUploads } from '../activities/public.ts';
import type { AssociationConfig } from '../config.ts';
import { individualActor, liveGrants, reference } from '../identity/access.ts';
import { journalIdentity, requireMutationContext } from '../identity/context.ts';
import { nameKey } from '../identity/civil.ts';
import { civilToday } from '../profile.ts';
import { readAmount, readDate } from '../takeover/import-check.ts';
import { readSheet } from '../takeover/import-sheet.ts';
import { ledger } from './ledger.ts';
import { centimes } from './money.ts';

const columns = {
  date: ['date', 'التاريخ'], amount: ['montant', 'المبلغ'], reference: ['reference', 'référence', 'المرجع'],
  label: ['libelle', 'libellé', 'البيان'],
};
const fields = z.strictObject({ bankAccountId: z.uuid(), reference });
const invalid = () => new RequestError(422, 'STATEMENT_LINE_INVALID');

// Only money received is listed: one unreadable or negative line refuses the whole file, so nothing is silently lost.
export function statementLines(data: Buffer, today: string) {
  const [head, ...body] = readSheet(data);
  const keys = (head ?? []).map((cell) => nameKey(cell.text));
  const at = Object.fromEntries(Object.entries(columns).map(([column, names]) =>
    [column, keys.findIndex((key) => names.some((name) => nameKey(name) === key))])) as Record<keyof typeof columns, number>;
  if (at.date < 0 || at.amount < 0 || at.reference < 0) throw new RequestError(422, 'STATEMENT_COLUMNS_MISSING');
  const empty = { text: '', numeric: false };
  const lines = body.filter((row) => row.some((cell) => cell.text.trim())).map((row) => {
    const day = readDate(row[at.date] ?? empty);
    const amount = readAmount(row[at.amount] ?? empty);
    const bankReference = (row[at.reference]?.text ?? '').trim();
    const label = (row[at.label]?.text ?? '').trim().replace(/\s+/g, ' ');
    if (!day || day > today || !amount || !bankReference || bankReference.length > 80 || label.length > 160) throw invalid();
    return { day, amount: centimes(amount), bankReference, label };
  });
  if (!lines.length) throw invalid();
  const seen = new Set(lines.map((line) => [line.day, line.amount, line.bankReference.toLowerCase()].join('\n')));
  if (seen.size !== lines.length) throw new RequestError(422, 'STATEMENT_DUPLICATE_LINE');
  return lines;
}

export async function importStatement(
  pool: Pool, config: AssociationConfig, input: unknown, data: Buffer, session: string | undefined,
) {
  const parsed = fields.safeParse(input);
  if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
  await scanUploads(config, [{ code: 'finance', data }]);
  const lines = statementLines(data, civilToday());
  return transaction(pool, async (db) => {
    const context = await requireMutationContext(db, config);
    const actor = await individualActor(db, session);
    const grants = await liveGrants(db, actor.personId);
    if (!grants.some((grant) => grant.permission === 'finance.record' && grant.family_id === null && grant.organ_id === null)) {
      throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    }
    const operation = { db, context, accountId: actor.accountId, personId: actor.personId };
    const bank = await ledger(operation, parsed.data.bankAccountId, 'bank');
    let added = 0;
    for (const line of lines) {
      // Importing an overlapping statement again keeps the lines already held.
      const [held] = await db.execute<RowDataPacket[]>(
        'SELECT id FROM finance_statement_line WHERE bank_id=? AND operated_on=? AND amount=? AND bank_reference=?',
        [bank, line.day, line.amount, line.bankReference]);
      if (held.length) continue;
      await db.execute(
        `INSERT INTO finance_statement_line (id,organisation_id,bank_id,operated_on,amount,bank_reference,label,
           imported_account,reference) VALUES (?,?,?,?,?,?,?,?,?)`,
        [randomUUID(), context.organisationId, bank, line.day, line.amount, line.bankReference, line.label,
          actor.accountId, parsed.data.reference]);
      added++;
    }
    await journalIdentity(db, context,
      { actor: actor.accountId, action: 'finance.statement.import', subject: bank, reference: parsed.data.reference });
    return { added, known: lines.length - added };
  });
}
