// What the organisation owes to others. A list, not a ledger: nothing is posted and nothing is paid from here.
import { randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { centimes } from '../finance/money.ts';
import { coversOrgan, individualActor, liveGrants, reference } from '../identity/access.ts';
import type { Permission } from '../identity/access.ts';
import { journalIdentity, requireMutationContext, requireSecurityContext } from '../identity/context.ts';
import { civilToday } from '../profile.ts';
import { provenances, recordOrigin, takeoverState } from '../takeover/records.ts';

const fields = z.strictObject({
  creditor: z.string().trim().min(1).max(160), label: z.string().trim().min(1).max(160), amount: z.string().max(14),
  incurredOn: z.iso.date().optional(), dueOn: z.iso.date().optional(), reference,
});
export type NewDebt = z.infer<typeof fields>;
const commands = z.discriminatedUnion('action', [
  fields.extend({ action: z.literal('debt.record'), provenance: z.enum(provenances).default('register') }),
  z.strictObject({ action: z.literal('debt.close'), debtId: z.uuid(), closedOn: z.iso.date(), reference }),
]);

// Shared by the form and the takeover file.
export async function insertDebt(db: PoolConnection, organisation: string, input: NewDebt, account: string) {
  if (input.incurredOn && input.incurredOn > civilToday()) throw new RequestError(422, 'INVALID_DATE_RANGE');
  const id = randomUUID();
  await db.execute(
    `INSERT INTO third_party_debt (id,organisation_id,creditor,label,amount,incurred_on,due_on,reference,account_id)
     VALUES (?,?,?,?,?,?,?,?,?)`,
    [id, organisation, input.creditor, input.label, centimes(input.amount), input.incurredOn ?? null, input.dueOn ?? null,
      input.reference, account]);
  return id;
}

export async function operateDebts(pool: Pool, config: AssociationConfig, session: string | undefined, input: unknown) {
  const parsed = commands.safeParse(input);
  if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
  const command = parsed.data;
  return transaction(pool, async (db) => {
    const context = await requireMutationContext(db, config);
    const actor = await individualActor(db, session);
    // Saying a debt is over belongs to whoever approves, not to whoever keeps the list.
    const needed: Permission = command.action === 'debt.close' ? 'finance.approve' : 'finance.record';
    if (!coversOrgan(await liveGrants(db, actor.personId), needed)) {
      throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    }
    const organisation = context.organisationId;
    let subject: string;
    if (command.action === 'debt.record') {
      subject = await insertDebt(db, organisation, command, actor.accountId);
      const takeover = await takeoverState(db, organisation);
      // A debt that arose since NASSIJ is in use is ordinary work: it does not reopen the takeover.
      if (takeover.mode === 'existing' && (!command.incurredOn || command.incurredOn <= takeover.operatingFrom)) {
        await recordOrigin(db, organisation, { domain: 'receivables', subjectType: 'third-party-debt', subjectId: subject,
          label: command.creditor + ' · ' + command.label, originDate: command.incurredOn, provenance: command.provenance, evidence: command.reference },
        { account: actor.accountId });
      }
    } else {
      subject = command.debtId;
      if (command.closedOn > civilToday()) throw new RequestError(422, 'INVALID_DATE_RANGE');
      const [rows] = await db.execute<RowDataPacket[]>(
        'SELECT id FROM third_party_debt WHERE id=? AND organisation_id=? AND closed_on IS NULL FOR UPDATE',
        [subject, organisation]);
      if (!rows.length) throw new RequestError(404, 'NOT_FOUND');
      const [unverified] = await db.execute<RowDataPacket[]>(
        `SELECT id FROM takeover_record WHERE domain='receivables' AND subject_type='third-party-debt' AND subject_id=?
         AND status<>'verified'`, [subject]);
      if (unverified.length) throw new RequestError(409, 'TAKEOVER_INCOMPLETE');
      await db.execute('UPDATE third_party_debt SET closed_on=?,closed_reference=?,closed_account=? WHERE id=?',
        [command.closedOn, command.reference, actor.accountId, subject]);
    }
    await journalIdentity(db, context, { actor: actor.accountId, action: command.action, subject,
      reference: command.reference });
    return { id: subject };
  });
}

export type Debt = RowDataPacket & {
  id: string; creditor: string; label: string; amount: number; incurred_on: string | null; due_on: string | null; reference: string;
  closed_on: string | null; closed_reference: string | null;
};

export async function debtRegister(pool: Pool, config: AssociationConfig, session: string | undefined) {
  return transaction(pool, async (db) => {
    // Read with the security context alone: the register stays readable when the licence no longer allows writing.
    const context = await requireSecurityContext(db, config);
    const actor = await individualActor(db, session);
    const grants = await liveGrants(db, actor.personId);
    const record = coversOrgan(grants, 'finance.record');
    const close = coversOrgan(grants, 'finance.approve');
    if (!record && !close && !coversOrgan(grants, 'finance.read')) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    const [debts] = await db.execute<Debt[]>(
      `SELECT * FROM third_party_debt WHERE organisation_id=? ORDER BY closed_on IS NOT NULL,due_on IS NULL,due_on LIMIT 500`,
      [context.organisationId]);
    return { debts, record, close };
  });
}
