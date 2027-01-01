// ED-038: reminders over the debts that are late, started by a person or by a rule a person has recorded. No penalty or
// right follows, and a debtor nobody can reach is not recorded as reminded.
import { randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import { enqueueBusinessNotice } from '../communication/business.ts';
import type { AssociationConfig } from '../config.ts';
import { journalIdentity, requireFeature, requireMutationContext } from '../identity/context.ts';
import type { Context, Rights } from '../identity/context.ts';
import { civilToday } from '../profile.ts';
import type { receivableKinds } from './kinds.ts';
import type { Operation } from './ledger.ts';

const perRun = 500;
const day = (offset: number) => new Date(Date.parse(civilToday()) - offset * 86_400_000).toISOString().slice(0, 10);
// Timestamps are stored in UTC; an Algerian day starts one hour before the UTC one.
const dayStart = (offset: number) =>
  new Date(Date.parse(day(offset)) - 3_600_000).toISOString().slice(0, 19).replace('T', ' ');

type Run = {
  minDaysLate: number; kind: string | null; repeatDays: number; maxReminders: number | null; mail: boolean;
  note: string; reference: string; accountId: string;
};

async function remind(db: PoolConnection, config: AssociationConfig, context: Context & Rights, run: Run) {
  const today = civilToday();
  // A debt reminded within the interval is left alone, so a repeated run sends nothing twice.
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
       AND (? IS NULL OR (SELECT COUNT(*) FROM finance_followup f WHERE f.receivable_id=r.id AND f.kind='reminder')<?)
       AND NOT EXISTS (SELECT 1 FROM takeover_record t WHERE t.domain='receivables' AND t.subject_type='receivable'
         AND t.subject_id=r.id AND t.status<>'verified')
     ORDER BY r.due_on,r.id LIMIT ${perRun} FOR UPDATE`,
    [context.organisationId, day(run.minDaysLate), run.kind, run.kind, dayStart(run.repeatDays - 1),
      run.maxReminders, run.maxReminders]);
  for (const debt of debts) {
    await db.execute(
      `INSERT INTO finance_followup (id,receivable_id,kind,note,account_id,reference) VALUES (UUID(),?,'reminder',?,?,?)`,
      [debt.id, run.note, run.accountId, run.reference]);
    await enqueueBusinessNotice(db, config, context, { kind: 'finance.reminder', sourceId: debt.id,
      occurrenceKey: 'remind:' + today, authorAccountId: run.accountId, recipientAccountIds: [debt.account_id],
      mail: run.mail && Boolean(config.mail) });
  }
  return debts.length;
}

export async function remindCampaign(
  operation: Operation & { context: Rights }, config: AssociationConfig,
  command: { minDaysLate: string; kind?: typeof receivableKinds[number] | undefined; note: string; reference: string },
) {
  const { db, context, accountId } = operation;
  requireFeature(context, 'ED-038');
  await remind(db, config, context, { minDaysLate: Number(command.minDaysLate), kind: command.kind ?? null, repeatDays: 1,
    maxReminders: null, mail: false, note: command.note, reference: command.reference, accountId });
  return randomUUID();
}

export async function createReminderRule(
  operation: Operation & { context: Rights }, config: AssociationConfig,
  command: { minDaysLate: string; kind?: typeof receivableKinds[number] | undefined; repeatDays: string;
    maxReminders: string; channel: 'inbox' | 'mail'; note: string; reference: string },
) {
  const { db, context, accountId } = operation;
  requireFeature(context, 'ED-038');
  if (command.channel === 'mail' && !config.mail) throw new RequestError(409, 'MAIL_NOT_CONFIGURED');
  const id = randomUUID();
  await db.execute(
    `INSERT INTO finance_reminder_rule (id,organisation_id,min_days_late,kind,repeat_days,max_reminders,mail,note,
       reference,account_id,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,UTC_TIMESTAMP(3))`,
    [id, context.organisationId, Number(command.minDaysLate), command.kind ?? null, Number(command.repeatDays),
      Number(command.maxReminders), command.channel === 'mail' ? 1 : 0, command.note, command.reference, accountId]);
  return id;
}

// Stopping a rule stays possible in every edition.
export async function stopReminderRule({ db, context }: Operation, ruleId: string) {
  const [done] = await db.execute(
    'UPDATE finance_reminder_rule SET stopped_at=UTC_TIMESTAMP(3) WHERE id=? AND organisation_id=? AND stopped_at IS NULL',
    [ruleId, context.organisationId]);
  if (!(done as { affectedRows: number }).affectedRows) throw new RequestError(404, 'NOT_FOUND');
  return ruleId;
}

type Rule = RowDataPacket & {
  id: string; min_days_late: number; kind: string | null; repeat_days: number; max_reminders: number; mail: number;
  note: string; reference: string; account_id: string;
};

// Called by the scheduled task. Each rule runs at most once a day and stops applying as soon as its author no longer
// holds the right to remind, or the edition no longer covers it.
export async function runReminderRules(pool: Pool, config: AssociationConfig) {
  const [due] = await pool.query<Rule[]>(
    'SELECT * FROM finance_reminder_rule WHERE stopped_at IS NULL AND (last_run_on IS NULL OR last_run_on<?) ORDER BY created_at,id',
    [civilToday()]);
  let sent = 0;
  let refused = 0;
  for (const rule of due) {
    try {
      sent += await transaction(pool, async (db) => {
        const context = await requireMutationContext(db, config);
        requireFeature(context, 'ED-038');
        const [claim] = await db.execute(
          `UPDATE finance_reminder_rule SET last_run_on=? WHERE id=? AND organisation_id=? AND stopped_at IS NULL
             AND (last_run_on IS NULL OR last_run_on<?)`, [civilToday(), rule.id, context.organisationId, civilToday()]);
        if (!(claim as { affectedRows: number }).affectedRows) return 0;
        const count = await remind(db, config, context, { minDaysLate: rule.min_days_late, kind: rule.kind,
          repeatDays: rule.repeat_days, maxReminders: rule.max_reminders, mail: Boolean(rule.mail), note: rule.note,
          reference: rule.reference, accountId: rule.account_id });
        if (count) {
          await journalIdentity(db, context, { actor: rule.account_id, action: 'finance.reminder-rule.run', subject: rule.id });
        }
        return count;
      });
    } catch (error) {
      if (!(error instanceof RequestError)) throw error;
      refused += 1;
    }
  }
  return { rules: due.length, sent, refused };
}
