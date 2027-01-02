// ED-042. Sports clubs: public subsidies keep their destination, and the budget and accounts are followed from their
// adoption to their transmission (law 13-05 art. 182 to 187; executive decree 15-74). Cases the texts do not settle
// are shown for a human check; nothing here grants an authorisation.
import { randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import { isSportsClub } from '../activities/rules.ts';
import type { AssociationConfig } from '../config.ts';
import { individualActor, liveGrants, reference } from '../identity/access.ts';
import { journalIdentity, requireMutationContext } from '../identity/context.ts';
import { civilToday } from '../profile.ts';
import type { Operation } from './ledger.ts';

export const expenseNatures = ['goods-services', 'athlete-allowance', 'athlete-remuneration', 'pro-club-transfer', 'other'] as const;
export type ExpenseNature = (typeof expenseNatures)[number];
export const filingKinds = ['budget-adopted', 'accounts-adopted', 'budget-transmitted', 'accounts-transmitted'] as const;

const publicSubsidy = "SELECT 1 FROM finance_funding WHERE fund_id=? AND category='public-subsidy' LIMIT 1";

// A public subsidy never pays an athlete's remuneration nor goes to a professional club (amended art. 6 of decree 15-74).
export async function assertSubsidyUse(db: PoolConnection, fund: string | null, nature?: ExpenseNature, note?: string) {
  if (!fund) return;
  const [subsidy] = await db.execute<RowDataPacket[]>(publicSubsidy, [fund]);
  if (!subsidy.length) return;
  if (!nature) throw new RequestError(422, 'EXPENSE_NATURE_REQUIRED');
  if (nature === 'athlete-remuneration' || nature === 'pro-club-transfer') throw new RequestError(409, 'SUBSIDY_USE_FORBIDDEN');
  // Allowances and unclassified uses rest on a recorded human check.
  if (nature !== 'goods-services' && !note) throw new RequestError(422, 'EXPENSE_NATURE_REQUIRED');
}

const commands = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('filing.record'), exerciseId: z.uuid(), kind: z.enum(filingKinds), decidedOn: z.iso.date(),
    recipient: z.string().trim().min(1).max(160).optional(), reference }),
  z.strictObject({ action: z.literal('fund.redirect'), fundId: z.uuid(), restriction: z.string().trim().min(1).max(500),
    agreementReference: z.string().trim().min(1).max(160).optional(), decidedOn: z.iso.date(), reference }),
]);
type Command = z.infer<typeof commands>;

async function club(db: PoolConnection) {
  const [rows] = await db.execute<(RowDataPacket & { id: string; profile_code: string })[]>(
    'SELECT id,profile_code FROM organisation LIMIT 1');
  if (!rows[0] || !isSportsClub(rows[0].profile_code)) throw new RequestError(404, 'NOT_FOUND');
  return rows[0].id;
}

async function recordFiling(
  operation: Pick<Operation, 'db' | 'accountId'>, organisation: string, command: Extract<Command, { action: 'filing.record' }>,
) {
  const { db } = operation;
  if (command.decidedOn > civilToday()) throw new RequestError(422, 'INVALID_DATE_RANGE');
  const [exercise] = await db.execute<RowDataPacket[]>(
    'SELECT id FROM finance_exercise WHERE id=? AND organisation_id=? FOR UPDATE', [command.exerciseId, organisation]);
  if (!exercise.length) throw new RequestError(404, 'NOT_FOUND');
  const has = async (sql: string) => (await db.execute<RowDataPacket[]>(sql, [command.exerciseId]))[0].length > 0;
  // Each step rests on the one before it.
  const ready = {
    'budget-adopted': () => has("SELECT 1 FROM finance_budget WHERE exercise_id=? AND state='approved' LIMIT 1"),
    'accounts-adopted': () => has(`SELECT 1 FROM finance_edition e WHERE e.exercise_id=? AND e.definitive=1
      AND e.number=(SELECT MAX(number) FROM finance_edition x WHERE x.exercise_id=e.exercise_id)
      AND (SELECT COUNT(*) FROM finance_signature s WHERE s.edition_id=e.id AND s.decision='accepted')=2`),
    'budget-transmitted': () => has("SELECT 1 FROM finance_filing WHERE exercise_id=? AND kind='budget-adopted' LIMIT 1"),
    'accounts-transmitted': () => has("SELECT 1 FROM finance_filing WHERE exercise_id=? AND kind='accounts-adopted' LIMIT 1"),
  };
  if (!await ready[command.kind]()) throw new RequestError(409, 'FILING_NOT_READY');
  if (command.kind.endsWith('transmitted') && !command.recipient) throw new RequestError(422, 'INVALID_INPUT');
  const id = randomUUID();
  await db.execute(
    `INSERT INTO finance_filing (id,organisation_id,exercise_id,kind,decided_on,recipient,account_id,reference)
     VALUES (?,?,?,?,?,?,?,?)`,
    [id, organisation, command.exerciseId, command.kind, command.decidedOn, command.recipient ?? null,
      operation.accountId, command.reference]);
  return id;
}

async function redirectFund(
  operation: Pick<Operation, 'db' | 'accountId'>, organisation: string, command: Extract<Command, { action: 'fund.redirect' }>,
) {
  const { db } = operation;
  if (command.decidedOn > civilToday()) throw new RequestError(422, 'INVALID_DATE_RANGE');
  const [fund] = await db.execute<(RowDataPacket & { restriction_text: string })[]>(
    'SELECT restriction_text FROM finance_fund WHERE id=? AND organisation_id=? FOR UPDATE', [command.fundId, organisation]);
  if (!fund[0]) throw new RequestError(404, 'NOT_FOUND');
  const [subsidy] = await db.execute<RowDataPacket[]>(publicSubsidy, [command.fundId]);
  // The destination of a public subsidy changes only on the administration's agreement.
  if (subsidy.length && !command.agreementReference) throw new RequestError(409, 'SUBSIDY_AGREEMENT_REQUIRED');
  const id = randomUUID();
  await db.execute(
    `INSERT INTO finance_fund_change (id,fund_id,previous_text,new_text,agreement_reference,decided_on,account_id,reference)
     VALUES (?,?,?,?,?,?,?,?)`,
    [id, command.fundId, fund[0].restriction_text, command.restriction, command.agreementReference ?? null,
      command.decidedOn, operation.accountId, command.reference]);
  await db.execute('UPDATE finance_fund SET restriction_text=? WHERE id=?', [command.restriction, command.fundId]);
  return id;
}

export async function operateClub(pool: Pool, config: AssociationConfig, input: unknown, session: string | undefined) {
  const parsed = commands.safeParse(input);
  if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
  const command = parsed.data;
  return transaction(pool, async (db) => {
    const context = await requireMutationContext(db, config);
    const actor = await individualActor(db, session);
    const needed = command.action === 'filing.record' ? 'finance.record' : 'finance.approve';
    if (!(await liveGrants(db, actor.personId)).some((grant) => grant.permission === needed &&
      grant.family_id === null && grant.organ_id === null)) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    const organisation = await club(db);
    const operation = { db, accountId: actor.accountId };
    const subject = command.action === 'filing.record' ? await recordFiling(operation, organisation, command)
      : await redirectFund(operation, organisation, command);
    await journalIdentity(db, context,
      { actor: actor.accountId, action: 'finance.' + command.action, subject, reference: command.reference });
    return { id: subject };
  });
}

export async function clubFile(pool: Pool, session: string | undefined, exercise: string) {
  return transaction(pool, async (db) => {
    const actor = await individualActor(db, session);
    const grants = (await liveGrants(db, actor.personId)).filter((grant) => grant.family_id === null && grant.organ_id === null &&
      ['finance.read', 'finance.record', 'finance.approve'].includes(grant.permission));
    if (!grants.length) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    const organisation = await club(db);
    const read = async (sql: string, ...values: string[]) => (await db.execute<RowDataPacket[]>(sql, values))[0];
    const [period] = await read('SELECT id,starts_on,ends_on FROM finance_exercise WHERE id=? AND organisation_id=?',
      exercise, organisation);
    if (!period) throw new RequestError(404, 'NOT_FOUND');
    // One budget for the whole club: approved envelopes against posted charges, section by section.
    const budget = await read(
      `SELECT s.label AS section,CAST(SUM(b.amount) AS CHAR) AS budget,CAST(COALESCE(SUM((SELECT
         SUM(CAST(n.debit AS SIGNED)-CAST(n.credit AS SIGNED)) FROM finance_line n JOIN finance_entry e ON e.id=n.entry_id
         WHERE e.exercise_id=b.exercise_id AND n.ledger_id=b.ledger_id AND n.section_id<=>b.section_id)),0) AS CHAR) AS spent
       FROM finance_budget b LEFT JOIN activity_section s ON s.id=b.section_id
       WHERE b.exercise_id=? AND b.state='approved' GROUP BY s.id,s.label ORDER BY s.label IS NULL,s.label`, exercise);
    const resources = await read(
      `SELECT f.id,f.category,f.currency,f.origin,f.purpose,CAST(f.amount AS CHAR) AS amount,
         CAST(f.foreign_amount AS CHAR) AS foreign_amount,f.decided_on,f.reported_on,d.label AS fund
       FROM finance_funding f LEFT JOIN finance_fund d ON d.id=f.fund_id
       WHERE f.organisation_id=? AND f.decided_on<=? ORDER BY f.decided_on DESC LIMIT 500`, organisation, String(period.ends_on));
    const uses = await read(
      `SELECT x.label,x.payee,x.nature,x.nature_note,x.state,CAST(x.amount AS CHAR) AS amount,d.label AS fund
       FROM finance_expense x JOIN finance_fund d ON d.id=x.fund_id
       WHERE x.organisation_id=? AND x.state<>'rejected' AND EXISTS (SELECT 1 FROM finance_funding f
         WHERE f.fund_id=d.id AND f.category='public-subsidy') ORDER BY x.label LIMIT 500`, organisation);
    const funds = await read('SELECT id,label,restriction_text FROM finance_fund WHERE organisation_id=? ORDER BY label', organisation);
    const changes = await read(
      `SELECT d.label,c.previous_text,c.new_text,c.agreement_reference,c.decided_on FROM finance_fund_change c
       JOIN finance_fund d ON d.id=c.fund_id WHERE d.organisation_id=? ORDER BY c.decided_on DESC LIMIT 200`, organisation);
    const filings = await read(
      'SELECT id,kind,decided_on,recipient,reference FROM finance_filing WHERE exercise_id=? ORDER BY decided_on,id', exercise);
    const documents = await read(
      'SELECT d.id,d.subject_id FROM finance_document d JOIN finance_filing f ON f.id=d.subject_id WHERE f.exercise_id=?', exercise);
    return { period, budget, resources, uses, funds, changes, filings, documents,
      record: grants.some((grant) => grant.permission === 'finance.record'),
      approve: grants.some((grant) => grant.permission === 'finance.approve') };
  });
}
