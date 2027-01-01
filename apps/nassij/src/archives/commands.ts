// The archive register: what the organisation keeps, where, and optional private scanned copies.
import { createHash, randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import { scanUploads, sniff } from '../activities/public.ts';
import type { AssociationConfig } from '../config.ts';
import { quotaBytes } from '../configuration/settings.ts';
import { coversOrgan, individualActor, liveGrants, reference } from '../identity/access.ts';
import { journalIdentity, requireFeature, requireMutationContext, requireSecurityContext } from '../identity/context.ts';
import { civilToday } from '../profile.ts';
import { provenances, recordOrigin, takeoverState } from '../takeover/records.ts';
import { outsideSportDocuments, outsideSportFiles } from './scope.ts';

export const documentKinds = ['statutes', 'approval', 'minutes', 'correspondence', 'agreement', 'accounting', 'register',
  'other'] as const;
export type DocumentKind = (typeof documentKinds)[number];

const perDocument = 5;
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
    const actor = await keeper(db, session);
    requireFeature(context, 'ED-005');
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
        `SELECT id FROM archive_document d WHERE id=? AND organisation_id=? AND ${outsideSportDocuments}
         AND NOT EXISTS (SELECT 1 FROM archive_file f JOIN activity_attestation a ON a.file_id=f.id WHERE f.document_id=d.id) FOR UPDATE`, [subject, organisation]);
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

export async function attachArchiveFile(
  pool: Pool, config: AssociationConfig, documentId: string, data: Buffer, session: string | undefined,
) {
  await scanUploads(config, [{ code: 'archive', data }]);
  return transaction(pool, async (db) => {
    const context = await requireMutationContext(db, config);
    const actor = await keeper(db, session);
    requireFeature(context, 'ED-005');
    const result = await insertArchiveFile(db, config, context.organisationId, documentId, data, actor.accountId);
    await journalIdentity(db, context, { actor: actor.accountId, action: 'archive.file.add', subject: result.id });
    return result;
  });
}

// Shared private file storage. Callers must establish mutation context, rights and scanUploads first.
export async function insertArchiveFile(
  db: PoolConnection, config: AssociationConfig, organisation: string, documentId: string, data: Buffer, accountId: string,
) {
  const [found] = await db.execute<RowDataPacket[]>(
    `SELECT id FROM archive_document d WHERE id=? AND organisation_id=? AND ${outsideSportDocuments}
     AND NOT EXISTS (SELECT 1 FROM archive_file f JOIN activity_attestation a ON a.file_id=f.id WHERE f.document_id=d.id) FOR UPDATE`, [documentId, organisation]);
  if (!found.length) throw new RequestError(404, 'NOT_FOUND');
  const mime = sniff(data);
  const [used] = await db.execute<(RowDataPacket & { doc: number; total: string })[]>(
    `SELECT (SELECT COUNT(*) FROM archive_file WHERE document_id=?) AS doc,
       (SELECT COALESCE(SUM(size),0) FROM archive_file)+
       (SELECT COALESCE(SUM(size),0) FROM workflow_request_file)+
       (SELECT COALESCE(SUM(size),0) FROM finance_document)+
       (SELECT COALESCE(SUM(size),0) FROM registration_document WHERE purged_at IS NULL)+
       (SELECT COALESCE(SUM(size),0) FROM site_media WHERE removed_at IS NULL) AS total`, [documentId]);
  if (Number(used[0]!.doc) >= perDocument) throw new RequestError(409, 'DOCUMENT_LIMIT');
  if (Number(used[0]!.total) + data.length > (await quotaBytes(db, config, organisation)).installation) {
    throw new RequestError(409, 'DOCUMENT_QUOTA');
  }
  const id = randomUUID();
  const sha256 = createHash('sha256').update(data).digest('hex');
  await db.execute(
    `INSERT INTO archive_file (id,organisation_id,document_id,mime,size,sha256,content,account_id)
     VALUES (?,?,?,?,?,?,?,?)`,
    [id, organisation, documentId, mime, data.length, sha256, data, accountId]);
  return { id, sha256 };
}

// Read with the security context alone: scanned archive files remain accessible even when the licence expires.
export async function readArchiveFile(
  pool: Pool, config: AssociationConfig, fileId: string, session: string | undefined,
) {
  return transaction(pool, async (db) => {
    const context = await requireSecurityContext(db, config);
    const actor = await keeper(db, session);
    const [rows] = await db.execute<(RowDataPacket & { mime: string; content: Buffer; sha256: string })[]>(
      `SELECT mime,content,sha256 FROM archive_file f WHERE id=? AND organisation_id=? AND ${outsideSportFiles}
       AND NOT EXISTS (SELECT 1 FROM activity_attestation a WHERE a.file_id=f.id)`, [fileId, context.organisationId]);
    if (!rows[0]) throw new RequestError(404, 'NOT_FOUND');
    await journalIdentity(db, context, { actor: actor.accountId, action: 'archive.file.read', subject: fileId });
    return rows[0];
  });
}

export type ArchivedDocument = RowDataPacket & {
  id: string; kind: DocumentKind; title: string; document_date: string | null; location: string; reference: string;
};
export type ArchivedFile = RowDataPacket & {
  id: string; document_id: string; mime: string; size: number; sha256: string; uploaded_at: string;
};

export async function archiveRegister(pool: Pool, config: AssociationConfig, session: string | undefined) {
  return transaction(pool, async (db) => {
    // Read with the security context alone: the register stays readable when the licence no longer allows writing.
    const context = await requireSecurityContext(db, config);
    await keeper(db, session);
    const [documents] = await db.execute<ArchivedDocument[]>(
      `SELECT * FROM archive_document d WHERE organisation_id=? AND ${outsideSportDocuments}
       AND NOT EXISTS (SELECT 1 FROM archive_file f JOIN activity_attestation a ON a.file_id=f.id) ORDER BY recorded_at DESC,title LIMIT 500`,
      [context.organisationId]);
    const [files] = await db.execute<ArchivedFile[]>(
      `SELECT id,document_id,mime,size,sha256,uploaded_at FROM archive_file f
       WHERE organisation_id=? AND ${outsideSportFiles}
         AND NOT EXISTS (SELECT 1 FROM activity_attestation a WHERE a.file_id=f.id) ORDER BY uploaded_at DESC,id LIMIT 1000`,
      [context.organisationId]);
    return { documents, files };
  });
}
