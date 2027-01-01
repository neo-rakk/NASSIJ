// ED-038: one reminder run over the debts that are late, chosen by a person. Nothing is scheduled, no penalty or right
// follows, and a debtor nobody can reach is not recorded as reminded.
import { randomUUID } from 'node:crypto';
import type { RowDataPacket } from 'mysql2/promise';
import { enqueueBusinessNotice } from '../communication/business.ts';
import type { AssociationConfig } from '../config.ts';
import { requireFeature } from '../identity/context.ts';
import type { Rights } from '../identity/context.ts';
import { civilToday } from '../profile.ts';
import type { receivableKinds } from './kinds.ts';
import type { Operation } from './ledger.ts';

const perRun = 500;

export async function remindCampaign(
  operation: Operation & { context: Rights }, config: AssociationConfig,
  command: { minDaysLate: string; kind?: typeof receivableKinds[number] | undefined; note: string; reference: string },
) {
  const { db, context, accountId } = operation;
  requireFeature(context, 'ED-038');
  const today = civilToday();
  const latest = new Date(Date.parse(today) - Number(command.minDaysLate) * 86_400_000).toISOString().slice(0, 10);
  const kind = command.kind ?? null;
  // Debts already reminded today are left alone, so a repeated run sends nothing twice.
  const [debts] = await db.execute<(RowDataPacket & { id: string; account_id: string })[]>(
    `SELECT r.id,a.id AS account_id FROM finance_receivable r
     JOIN identity_person p ON p.id=r.person_id
     JOIN account_person l ON l.person_id=r.person_id
     JOIN account a ON a.id=l.account_id AND a.enabled=1 AND a.role='individual'
     WHERE p.organisation_id=? AND r.cancelled_at IS NULL AND r.due_on<=? AND (? IS NULL OR r.kind=?)
       AND r.amount-r.credited > (SELECT COALESCE(SUM(x.amount),0) FROM finance_allocation x
         JOIN finance_payment y ON y.id=x.payment_id WHERE x.receivable_id=r.id AND y.state='reconciled')
       AND NOT EXISTS (SELECT 1 FROM finance_followup f WHERE f.receivable_id=r.id AND f.kind='reminder'
         AND f.recorded_at>=?)
       AND NOT EXISTS (SELECT 1 FROM takeover_record t WHERE t.domain='receivables' AND t.subject_type='receivable'
         AND t.subject_id=r.id AND t.status<>'verified')
     ORDER BY r.due_on,r.id LIMIT ${perRun} FOR UPDATE`,
    [context.organisationId, latest, kind, kind, today + ' 00:00:00']);
  if (!debts.length) return randomUUID();
  for (const debt of debts) {
    await db.execute(
      `INSERT INTO finance_followup (id,receivable_id,kind,note,account_id,reference) VALUES (UUID(),?,'reminder',?,?,?)`,
      [debt.id, command.note, accountId, command.reference]);
    await enqueueBusinessNotice(db, config, context, { kind: 'finance.reminder', sourceId: debt.id,
      occurrenceKey: 'remind:' + today, authorAccountId: accountId, recipientAccountIds: [debt.account_id] });
  }
  return randomUUID();
}
