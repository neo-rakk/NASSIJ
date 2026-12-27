// The archive register: what the organisation keeps and where. It holds no file and sets no retention period.
import { randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { coversOrgan, individualActor, liveGrants, reference } from '../identity/access.ts';
import { journalIdentity, requireFeature, requireMutationContext, requireSecurityContext } from '../identity/context.ts';
import { civilToday } from '../profile.ts';
import { provenances, recordOrigin, takeoverState } from '../takeover/records.ts';

export const documentKinds = ['statutes', 'approval', 'minutes', 'correspondence', 'agreement', 'accounting', 'register',
  'other'] as const;
export type DocumentKind = (typeof documentKinds)[number];

const location = z.string().trim().min(1).max(160);
const fields = z.strictObject({
  kind: z.enum(documentKinds), title: z.string().trim().min(1).max(200), documentDate: z.iso.date().optional(),
  location, reference,
});
export type NewDocument = z.infer<typeof fields>;
const commands = z.discriminatedUnion('action', [
  fields.extend({ action: z.literal('archive.record'), provenance: z.enum(provenances).default('register') }),
  z.strictObject({ action: z.literal('archive.move'), documentId: z.uuid(), location, reference }),
]);

// Shared by the form and the takeover file.
export async function insertDocument(db: PoolConnection, organisation: string, input: NewDocument, account: string) {
  if (input.documentDate && input.documentDate > civilToday()) throw new RequestError(422, 'INVALID_DATE_RANGE');
  const id = randomUUID();
  await db.execute(
    `INSERT INTO archive_document (id,organisation_id,kind,title,document_date,location,reference,account_id)
     VALUES (?,?,?,?,?,?,?,?)`,
    [id, organisation, input.kind, input.title, input.documentDate ?? null, input.location, input.reference, account]);
  return id;
}

// The register may name people: it is kept by whoever manages the governance.
async function keeper(db: PoolConnection, session: string | undefined) {
  const actor = await individualActor(db, session);
  if (!coversOrgan(await liveGrants(db, actor.personId), 'governance.manage')) {
    throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
  }
  return actor;
}

export async function operateArchives(pool: Pool, config: AssociationConfig, session: string | undefined, input: unknown) {
  const parsed = commands.safeParse(input);
  if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
  const command = parsed.data;
  return transaction(pool, async (db) => {
    const context = await requireMutationContext(db, config);
    requireFeature(context, 'ED-005');
    const actor = await keeper(db, session);
    const organisation = context.organisationId;
    let subject: string;
    if (command.action === 'archive.record') {
      subject = await insertDocument(db, organisation, command, actor.accountId);
      const takeover = await takeoverState(db, organisation);
      if (takeover.mode === 'existing' && (!command.documentDate || command.documentDate <= takeover.operatingFrom)) {
        await recordOrigin(db, organisation, { domain: 'documents', subjectType: 'document', subjectId: subject,
          label: command.title, originDate: command.documentDate, provenance: command.provenance,
          evidence: command.reference }, { account: actor.accountId });
      }
    } else {
      subject = command.documentId;
      const [rows] = await db.execute<RowDataPacket[]>(
        'SELECT id FROM archive_document WHERE id=? AND organisation_id=? FOR UPDATE', [subject, organisation]);
      if (!rows.length) throw new RequestError(404, 'NOT_FOUND');
      await db.execute('UPDATE archive_document SET location=? WHERE id=?', [command.location, subject]);
      await db.execute('INSERT INTO archive_move (id,document_id,location,reference,account_id) VALUES (?,?,?,?,?)',
        [randomUUID(), subject, command.location, command.reference, actor.accountId]);
    }
    await journalIdentity(db, context, { actor: actor.accountId, action: command.action, subject,
      reference: command.reference });
    return { id: subject };
  });
}

export type ArchivedDocument = RowDataPacket & {
  id: string; kind: DocumentKind; title: string; document_date: string | null; location: string; reference: string;
};

export async function archiveRegister(pool: Pool, config: AssociationConfig, session: string | undefined) {
  return transaction(pool, async (db) => {
    // Read with the security context alone: the register stays readable when the licence no longer allows writing.
    const context = await requireSecurityContext(db, config);
    await keeper(db, session);
    const [documents] = await db.execute<ArchivedDocument[]>(
      'SELECT * FROM archive_document WHERE organisation_id=? ORDER BY recorded_at DESC,title LIMIT 500',
      [context.organisationId]);
    return { documents };
  });
}
