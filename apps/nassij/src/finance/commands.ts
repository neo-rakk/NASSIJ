// Every financial fact is a balanced entry in an open exercise. Nothing posted is edited or erased.
import { randomUUID } from 'node:crypto';
import type { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { receivableKinds } from './kinds.ts';
import { createReminderRule, remindCampaign, stopReminderRule } from './campaign.ts';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { individualActor, liveGrants, reference } from '../identity/access.ts';
import type { Permission } from '../identity/access.ts';
import type { Rights } from '../identity/context.ts';
import { journalIdentity, requireMutationContext } from '../identity/context.ts';
import { civilToday } from '../profile.ts';
import { assertDomainReady } from '../takeover/records.ts';
import { decideManualEntry, manualKinds, requestManualEntry, reverseManualEntry } from './entries.ts';
import { owned } from './ledger.ts';
import type { Operation } from './ledger.ts';
import { centimes } from './money.ts';
import { decidePayment, declarePayment } from './payments.ts';
import {
  approveReceivableAmount, cancelReceivable, createReceivable, creditReceivable, invoiceApplication, remindReceivable, rescheduleReceivable,
  setReceivableTerms,
} from './receivables.ts';
import {
  decideBudget, decideExpense, decideFundCover, payExpense, proposeBudget, requestExpense, requestFundCover, requestRefund,
  reverseExpense,
} from './spending.ts';
import { chartModel, loadChart } from './chart.ts';
import { expenseNatures } from './club.ts';
import { planReceivable } from './plans.ts';
import { decideTariff, proposeTariff } from './tariffs.ts';

const id = z.uuid();
const label = z.string().trim().min(1).max(160);
const text = z.string().trim().min(1).max(500);
const amount = z.string().max(14);
const kinds = z.enum(receivableKinds);
const receivableFields = { amount, note: text.optional(), dueOn: z.iso.date(), receivableAccountId: id, revenueAccountId: id,
  sectionId: id.optional(), reference };
const commands = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('account.create'), code: z.string().regex(/^\d{2,20}$/), label,
    kind: z.enum(['bank', 'receivable', 'revenue', 'expense', 'other']), reference }),
  z.strictObject({ action: z.literal('chart.load'), model: z.literal(chartModel), reference }),
  z.strictObject({ action: z.literal('exercise.open'), startsOn: z.iso.date(), endsOn: z.iso.date(), reference }),
  z.strictObject({ action: z.literal('exercise.close'), exerciseId: id, reference }),
  z.strictObject({ action: z.literal('fund.create'), label, restriction: text, reference }),
  z.strictObject({ action: z.literal('funding.record'), kind: z.enum(['donation', 'grant', 'contract']), origin: label,
    purpose: text, amount: amount.optional(), decidedOn: z.iso.date(), reportDueOn: z.iso.date().optional(),
    fundId: id.optional(), reference,
    category: z.enum(['member-dues', 'public-subsidy', 'sponsoring', 'donation', 'own-activity', 'foreign', 'other']).optional(),
    currency: z.string().regex(/^[A-Z]{3}$/).optional(), foreignAmount: amount.optional() }),
  z.strictObject({ action: z.literal('funding.report'), fundingId: id, reference }),
  z.strictObject({ action: z.literal('fund.cover.request'), fundId: id, bankAccountId: id, amount, reason: text, reference }),
  z.strictObject({ action: z.literal('fund.cover.approve'), transferId: id, reference }),
  z.strictObject({ action: z.literal('fund.cover.reject'), transferId: id, reference }),
  z.strictObject({ action: z.literal('receivable.create'), personId: id,
    kind: kinds,
    label, ...receivableFields }),
  z.strictObject({ action: z.literal('application.invoice'), applicationId: id, ...receivableFields }),
  z.strictObject({ action: z.literal('receivable.cancel'), receivableId: id, reference }),
  z.strictObject({ action: z.literal('receivable.credit'), receivableId: id, amount, note: text, reference }),
  z.strictObject({ action: z.literal('receivable.terms'), receivableId: id, amount, note: text, reference }),
  z.strictObject({ action: z.literal('receivable.approve-amount'), receivableId: id, note: text, reference }),
  z.strictObject({ action: z.literal('tariff.propose'), kind: kinds, offerId: id.optional(),
    participantRate: z.enum(['member', 'external']).optional(), amount, reference }),
  z.strictObject({ action: z.literal('tariff.approve'), tariffId: id, reference }),
  z.strictObject({ action: z.literal('tariff.reject'), tariffId: id, reference }),
  z.strictObject({ action: z.literal('receivable.remind'), receivableId: id, note: text, reference }),
  z.strictObject({ action: z.literal('receivable.plan'), receivableId: id, count: z.string().regex(/^([2-9]|1[0-2])$/),
    firstDueOn: z.iso.date(), note: text, reference }),
  z.strictObject({ action: z.literal('reminder-rule.create'), minDaysLate: z.string().regex(/^[1-9]\d{0,2}$/),
    kind: z.enum(receivableKinds).optional(), repeatDays: z.string().regex(/^([7-9]|[1-9]\d{1,2})$/),
    maxReminders: z.string().regex(/^([1-9]|1[0-2])$/), channel: z.enum(['inbox', 'mail']),
    note: z.string().trim().min(1).max(300), reference }),
  z.strictObject({ action: z.literal('reminder-rule.stop'), ruleId: id, reference }),
  z.strictObject({ action: z.literal('receivable.remind-campaign'), minDaysLate: z.string().regex(/^[1-9]\d{0,2}$/),
    kind: kinds.optional(), note: text, reference }),
  z.strictObject({ action: z.literal('receivable.reschedule'), receivableId: id, dueOn: z.iso.date(), note: text, reference }),
  z.strictObject({ action: z.literal('payment.declare'), payer: label, payerPersonId: id.optional(),
    method: z.enum(['transfer', 'ccp', 'cheque']),
    externalReference: z.string().trim().min(1).max(80), receivedOn: z.iso.date(), bankAccountId: id,
    allocations: z.array(z.strictObject({ receivableId: id, amount })).max(50).default([]),
    // Income without a receivable: donation, subsidy, service.
    amount: amount.optional(), revenueAccountId: id.optional(), fundId: id.optional(), reference }),
  z.strictObject({ action: z.literal('payment.reconcile'), paymentId: id, reference }),
  z.strictObject({ action: z.literal('payment.reject'), paymentId: id, reference }),
  z.strictObject({ action: z.literal('payment.reverse'), paymentId: id, reference }),
  z.strictObject({ action: z.literal('expense.request'), label, payee: label, payeePersonId: id.optional(), amount,
    offerId: id.optional(),
    expenseAccountId: id, sectionId: id.optional(), fundId: id.optional(), proofReference: reference, reference,
    nature: z.enum(expenseNatures).optional(), natureNote: z.string().trim().min(1).max(300).optional() }),
  z.strictObject({ action: z.literal('refund.request'), receivableId: id, payee: label, payeePersonId: id.optional(), amount,
    proofReference: reference, reference }),
  z.strictObject({ action: z.literal('expense.approve'), expenseId: id, reference }),
  z.strictObject({ action: z.literal('expense.reject'), expenseId: id, reference }),
  z.strictObject({ action: z.literal('expense.pay'), expenseId: id, bankAccountId: id, paidOn: z.iso.date(), reference }),
  z.strictObject({ action: z.literal('expense.reverse'), expenseId: id, reference }),
  z.strictObject({ action: z.literal('budget.propose'), exerciseId: id, expenseAccountId: id, sectionId: id.optional(), amount,
    reference }),
  z.strictObject({ action: z.literal('budget.approve'), budgetId: id, reference }),
  z.strictObject({ action: z.literal('budget.reject'), budgetId: id, reference }),
  z.strictObject({ action: z.literal('entry.request'), kind: z.enum(manualKinds), entryDate: z.iso.date(), label,
    justification: text, proofReference: reference, statementReference: reference.optional(),
    lines: z.array(z.strictObject({ accountId: id, sectionId: id.optional(), debit: amount.optional(),
      credit: amount.optional() })).min(2).max(20), reference }),
  z.strictObject({ action: z.literal('entry.approve'), manualId: id, reference }),
  z.strictObject({ action: z.literal('entry.reject'), manualId: id, reference }),
  z.strictObject({ action: z.literal('entry.reverse'), entryId: id, reference }),
]);
type Command = z.infer<typeof commands>;

// Preparing, controlling and reading are distinct rights.
const record = 'finance.record';
const approve = 'finance.approve';
const rights: Record<Command['action'], Permission> = {
  'account.create': record, 'chart.load': record, 'exercise.open': approve, 'exercise.close': approve, 'fund.create': record,
  'funding.record': record, 'funding.report': record,
  'fund.cover.request': record, 'fund.cover.approve': approve, 'fund.cover.reject': approve, 'receivable.create': record,
  'application.invoice': record, 'receivable.cancel': approve, 'receivable.credit': approve, 'receivable.terms': approve,
  'receivable.remind': record, 'receivable.remind-campaign': record,
  'reminder-rule.create': approve, 'reminder-rule.stop': approve, 'receivable.plan': approve, 'receivable.approve-amount': approve, 'tariff.propose': record, 'tariff.approve': approve,
  'tariff.reject': approve,
  'receivable.reschedule': approve, 'payment.declare': record, 'payment.reconcile': approve, 'payment.reject': approve,
  'payment.reverse': approve, 'expense.request': record, 'refund.request': record, 'expense.approve': approve,
  'expense.reject': approve, 'expense.pay': record, 'expense.reverse': approve, 'budget.propose': record,
  'budget.approve': approve, 'budget.reject': approve, 'entry.request': record, 'entry.approve': approve,
  'entry.reject': approve, 'entry.reverse': approve,
};

async function run(
  operation: Operation & { context: Rights }, config: AssociationConfig, command: Command,
): Promise<string> {
  const { db, context } = operation;
  const organisation = context.organisationId;
  switch (command.action) {
    case 'account.create': {
      // The statements read the class from the first digit, so the kind of an account may not contradict it.
      const classes = { bank: '5', receivable: '4', revenue: '7', expense: '6', other: '1234567' };
      if (!classes[command.kind].includes(command.code[0]!)) throw new RequestError(422, 'ACCOUNT_KIND_MISMATCH');
      const [same] = await db.execute<RowDataPacket[]>(
        'SELECT id FROM finance_account WHERE organisation_id=? AND code=?', [organisation, command.code]);
      if (same.length) throw new RequestError(409, 'ALREADY_EXISTS');
      const account = randomUUID();
      await db.execute('INSERT INTO finance_account VALUES (?,?,?,?,?,?)',
        [account, organisation, command.code, command.label, command.kind, command.reference]);
      return account;
    }
    case 'chart.load': return loadChart(operation, command.reference);
    case 'receivable.remind-campaign': return remindCampaign(operation, config, command);
    case 'reminder-rule.create': return createReminderRule(operation, config, command);
    case 'reminder-rule.stop': return stopReminderRule(operation, command.ruleId);
    case 'receivable.plan': return planReceivable(operation, command);
    case 'exercise.open': {
      if (command.endsOn <= command.startsOn) throw new RequestError(422, 'INVALID_DATE_RANGE');
      const [overlap] = await db.execute<RowDataPacket[]>(
        'SELECT id FROM finance_exercise WHERE organisation_id=? AND starts_on<=? AND ends_on>=?',
        [organisation, command.endsOn, command.startsOn]);
      if (overlap.length) throw new RequestError(409, 'ALREADY_EXISTS');
      const exercise = randomUUID();
      await db.execute('INSERT INTO finance_exercise (id,organisation_id,starts_on,ends_on,reference) VALUES (?,?,?,?,?)',
        [exercise, organisation, command.startsOn, command.endsOn, command.reference]);
      return exercise;
    }
    case 'exercise.close': {
      // A closing fixes the accounts for good: what was taken over is verified first.
      await assertDomainReady(db, organisation, 'opening-balances');
      await assertDomainReady(db, organisation, 'receivables');
      const [pending] = await db.execute<RowDataPacket[]>(
        `SELECT p.id FROM finance_payment p JOIN finance_exercise x ON x.id=? AND p.received_on BETWEEN x.starts_on AND x.ends_on
         WHERE p.state='declared'`, [command.exerciseId]);
      if (pending.length) throw new RequestError(409, 'PAYMENTS_PENDING');
      const [entries] = await db.execute<RowDataPacket[]>(
        `SELECT m.id FROM finance_manual m JOIN finance_exercise x ON x.id=? AND m.entry_date BETWEEN x.starts_on AND x.ends_on
         WHERE m.state='requested'`, [command.exerciseId]);
      if (entries.length) throw new RequestError(409, 'ENTRIES_PENDING');
      const [result] = await db.execute<ResultSetHeader>(
        `UPDATE finance_exercise SET closed_at=UTC_TIMESTAMP(3),closed_account=? WHERE id=? AND organisation_id=?
         AND closed_at IS NULL AND ends_on<?`, [operation.accountId, command.exerciseId, organisation, civilToday()]);
      if (!result.affectedRows) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
      return command.exerciseId;
    }
    case 'fund.create': {
      const fund = randomUUID();
      await db.execute('INSERT INTO finance_fund VALUES (?,?,?,?,?)',
        [fund, organisation, command.label, command.restriction, command.reference]);
      return fund;
    }
    case 'funding.record': {
      if (command.decidedOn > civilToday() || command.reportDueOn && command.reportDueOn < command.decidedOn) {
        throw new RequestError(422, 'INVALID_DATE_RANGE');
      }
      await owned(operation, 'finance_fund', command.fundId);
      // A resource in another currency keeps its original amount; the books stay in dinars.
      const foreign = command.currency !== undefined && command.currency !== 'DZD';
      if (foreign !== (command.foreignAmount !== undefined)) throw new RequestError(422, 'INVALID_AMOUNT');
      const funding = randomUUID();
      await db.execute(
        `INSERT INTO finance_funding (id,organisation_id,kind,origin,purpose,amount,decided_on,report_due_on,fund_id,reference,
           category,currency,foreign_amount) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [funding, organisation, command.kind, command.origin, command.purpose,
          command.amount === undefined ? null : centimes(command.amount), command.decidedOn, command.reportDueOn ?? null,
          command.fundId ?? null, command.reference, command.category ?? null, command.currency ?? 'DZD',
          command.foreignAmount === undefined ? null : centimes(command.foreignAmount)]);
      return funding;
    }
    case 'funding.report': {
      // Said once: a second account of the same funding would silently replace the first proof.
      const [result] = await db.execute<ResultSetHeader>(
        `UPDATE finance_funding SET report_reference=?,reported_on=? WHERE id=? AND organisation_id=?
         AND reported_on IS NULL`, [command.reference, civilToday(), command.fundingId, organisation]);
      if (!result.affectedRows) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
      return command.fundingId;
    }
    case 'fund.cover.request': return requestFundCover(operation, command);
    case 'fund.cover.approve':
    case 'fund.cover.reject':
      await decideFundCover(operation, { ...command, entryDate: civilToday() });
      return command.transferId;
    case 'receivable.create': return createReceivable(operation, command);
    case 'application.invoice': return invoiceApplication(operation, command);
    case 'receivable.cancel': return cancelReceivable(operation, command);
    case 'receivable.credit': return creditReceivable(operation, command);
    case 'receivable.terms': return setReceivableTerms(operation, command);
    case 'receivable.approve-amount': return approveReceivableAmount(operation, command);
    case 'tariff.propose': return proposeTariff(operation, command);
    case 'tariff.approve':
    case 'tariff.reject': return decideTariff(operation, command);
    case 'receivable.remind': return remindReceivable(operation, command);
    case 'receivable.reschedule': return rescheduleReceivable(operation, command);
    case 'payment.declare': return declarePayment(operation, command);
    case 'payment.reconcile':
    case 'payment.reject':
    case 'payment.reverse': {
      const { deficit } = await decidePayment(operation, command);
      if (deficit) {
        await journalIdentity(db, context, { actor: operation.accountId, action: 'finance.fund.deficit',
          subject: command.paymentId, reference: command.reference });
      }
      return command.paymentId;
    }
    case 'expense.request': return requestExpense(operation, command);
    case 'refund.request': return requestRefund(operation, command);
    case 'expense.approve':
    case 'expense.reject':
      await decideExpense(operation, command);
      return command.expenseId;
    case 'expense.pay':
      await payExpense(operation, command);
      return command.expenseId;
    case 'expense.reverse':
      await reverseExpense(operation, command);
      return command.expenseId;
    case 'budget.propose': return proposeBudget(operation, command);
    case 'budget.approve':
    case 'budget.reject':
      await decideBudget(operation, command);
      return command.budgetId;
    case 'entry.request': return requestManualEntry(operation, command);
    case 'entry.approve':
    case 'entry.reject':
      await decideManualEntry(operation, command);
      return command.manualId;
    case 'entry.reverse': return reverseManualEntry(operation, command);
  }
}

export async function operateFinance(pool: Pool, config: AssociationConfig, input: unknown, session?: string) {
  const parsed = commands.safeParse(input);
  if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
  const command = parsed.data;
  return transaction(pool, async (db) => {
    const context = await requireMutationContext(db, config);
    const actor = await individualActor(db, session);
    const allowed = (await liveGrants(db, actor.personId)).some((grant) => grant.permission === rights[command.action] &&
      grant.family_id === null && grant.organ_id === null);
    if (!allowed) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    const subject = await run({ db, context, ...actor }, config, command);
    await journalIdentity(db, context,
      { actor: actor.accountId, action: 'finance.' + command.action, subject, reference: command.reference });
    return { id: subject };
  });
}
