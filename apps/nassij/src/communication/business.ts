// Internal transactional producer; deliberately NOT a route or an arbitrary-recipient communication command.
import { randomUUID } from 'node:crypto';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { liveGrants } from '../identity/access.ts';
import { journalIdentity, requireFeature } from '../identity/context.ts';
import type { Context, Rights } from '../identity/context.ts';

const businessNotice = z.strictObject({
  kind: z.enum(['finance.reminder', 'governance.reminder']), sourceId: z.uuid(),
  occurrenceKey: z.string().regex(/^[a-zA-Z0-9_.:-]{1,100}$/),
  authorAccountId: z.uuid(),
  mail: z.boolean().optional(),
  recipientAccountIds: z.array(z.uuid()).min(1).max(100),
});
export type BusinessNoticeInput = Omit<z.infer<typeof businessNotice>, 'recipientAccountIds'> & {
  recipientAccountIds: readonly string[];
};

async function enabledIndividuals(db: PoolConnection, organisation: string, accounts: readonly string[]) {
  const [rows] = await db.execute<(RowDataPacket & { account_id: string; person_id: string })[]>(
    `SELECT a.id AS account_id,p.person_id FROM account a JOIN account_person p ON p.account_id=a.id
     JOIN identity_person i ON i.id=p.person_id WHERE a.enabled=1 AND a.role='individual'
     AND i.organisation_id=? AND a.id IN (${accounts.map(() => '?').join(',')})`, [organisation, ...accounts]);
  return rows;
}

/**
 * The producer must call this inside its requireMutationContext transaction and compute the authorised accounts
 * from its own live domain records. For a reminder, finance checks source, debt, payer and representatives;
 * no family association alone grants access. The rule owner must hold finance.record (or governance.manage for
 * statutory reminders). The occurrence key is stable across retries; a previous occurrence never creates
 * additional deliveries. Mail is opt-in by the producer, after channel qualification; default is in-app only.
 * Only a generic notice goes to the existing inbox, without a name, amount, due date or debt identifier.
 */
export async function enqueueBusinessNotice(
  db: PoolConnection, config: AssociationConfig, context: Context & Rights, input: BusinessNoticeInput,
): Promise<{ id: string; created: boolean }> {
  const parsed = businessNotice.safeParse(input);
  if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
  const notice = parsed.data;
  const feature = notice.kind === 'finance.reminder' ? 'ED-038' : 'ED-015';
  const permission = notice.kind === 'finance.reminder' ? 'finance.record' : 'governance.manage';
  const author = (await enabledIndividuals(db, context.organisationId, [notice.authorAccountId]))[0];
  if (!author || !(await liveGrants(db, author.person_id)).some((grant) =>
    grant.permission === permission && grant.family_id === null && grant.organ_id === null)) {
    throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
  }
  requireFeature(context, feature);
  const [existing] = await db.execute<(RowDataPacket & { id: string })[]>(
    `SELECT id FROM communication_message WHERE organisation_id=? AND business_kind=? AND business_source=?
     AND business_occurrence=? FOR UPDATE`, [context.organisationId, notice.kind, notice.sourceId, notice.occurrenceKey]);
  if (existing[0]) return { id: existing[0].id, created: false };
  if (notice.mail === true && !config.mail) throw new RequestError(422, 'INVALID_INPUT');
  const recipients = [...new Set(notice.recipientAccountIds)];
  if ((await enabledIndividuals(db, context.organisationId, recipients)).length !== recipients.length) {
    throw new RequestError(409, 'NO_RECIPIENT');
  }
  const id = randomUUID();
  await db.execute(`INSERT INTO communication_message (id,organisation_id,subject_fr,subject_ar,body_fr,body_ar,audience,
    unreached,account_id,business_kind,business_source,business_occurrence) VALUES (?,?,?,?,?,?,'business',0,?,?,?,?)`,
  [id, context.organisationId, 'Information à consulter', 'معلومات للاطلاع',
    'Une information est à votre disposition dans votre espace. Consultez les informations auxquelles vous êtes habilité.',
    'توجد معلومات في فضائكم. يرجى الاطلاع على المعلومات التي يسمح لكم بالوصول إليها.',
    notice.authorAccountId, notice.kind, notice.sourceId, notice.occurrenceKey]);
  for (const account of recipients) {
    await db.execute('INSERT INTO communication_delivery (message_id,account_id,mail_state) VALUES (?,?,?)',
      [id, account, notice.mail === true && config.mail ? 'queued' : 'none']);
  }
  // The author is the authorised owner of the business rule, not a simulated interactive session.
  await journalIdentity(db, context, { actor: notice.authorAccountId, action: 'communication.business.enqueue',
    subject: id, reference: notice.occurrenceKey });
  return { id, created: true };
}
