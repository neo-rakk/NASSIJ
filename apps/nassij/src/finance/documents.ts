// Supporting documents of money out, manual entries, fund covers, settlements and funding dossiers.
import { createHash, randomUUID } from 'node:crypto';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import { scanUploads, sniff } from '../activities/public.ts';
import { quotaBytes } from '../configuration/settings.ts';
import type { AssociationConfig } from '../config.ts';
import { individualActor, liveGrants } from '../identity/access.ts';
import type { Permission } from '../identity/access.ts';
import { journalIdentity, requireMutationContext, requireSecurityContext } from '../identity/context.ts';

const perSubject = 5;
const subjects = `SELECT id FROM finance_expense WHERE id=? AND organisation_id=?
  UNION ALL SELECT id FROM finance_manual WHERE id=? AND organisation_id=?
  UNION ALL SELECT id FROM finance_payment WHERE id=? AND organisation_id=?
  UNION ALL SELECT t.id FROM finance_fund_transfer t JOIN finance_fund f ON f.id=t.fund_id WHERE t.id=? AND f.organisation_id=?
  UNION ALL SELECT id FROM finance_funding WHERE id=? AND organisation_id=?
  UNION ALL SELECT id FROM finance_edition WHERE id=? AND organisation_id=?
  UNION ALL SELECT id FROM finance_filing WHERE id=? AND organisation_id=?`;

export async function attachDocument(
  pool: Pool, config: AssociationConfig, subject: string, data: Buffer, session: string | undefined,
) {
  await scanUploads(config, [{ code: 'finance', data }]);
  return transaction(pool, async (db) => {
    const context = await requireMutationContext(db, config);
    const actor = await individualActor(db, session);
    requireAny(await liveGrants(db, actor.personId), ['finance.record', 'finance.approve']);
    const [found] = await db.execute<RowDataPacket[]>(subjects,
      Array.from({ length: 7 }, () => [subject, context.organisationId]).flat());
    if (!found.length) throw new RequestError(404, 'NOT_FOUND');
    const mime = sniff(data);
    const [used] = await db.execute<(RowDataPacket & { subject: number; total: string })[]>(
      `SELECT (SELECT COUNT(*) FROM finance_document WHERE subject_id=?) AS subject,
         (SELECT COALESCE(SUM(size),0) FROM archive_file)+
         (SELECT COALESCE(SUM(size),0) FROM workflow_request_file)+
         (SELECT COALESCE(SUM(size),0) FROM finance_document)+
         (SELECT COALESCE(SUM(size),0) FROM registration_document WHERE purged_at IS NULL)+
         (SELECT COALESCE(SUM(size),0) FROM site_media WHERE removed_at IS NULL) AS total`, [subject]);
    if (Number(used[0]!.subject) >= perSubject) throw new RequestError(409, 'DOCUMENT_LIMIT');
    if (Number(used[0]!.total) + data.length > (await quotaBytes(db, config, context.organisationId)).installation) {
      throw new RequestError(409, 'DOCUMENT_QUOTA');
    }
    const id = randomUUID();
    await db.execute(
      'INSERT INTO finance_document (id,organisation_id,subject_id,mime,size,sha256,content,account_id) VALUES (?,?,?,?,?,?,?,?)',
      [id, context.organisationId, subject, mime, data.length, createHash('sha256').update(data).digest('hex'), data,
        actor.accountId]);
    await journalIdentity(db, context, { actor: actor.accountId, action: 'finance.document.add', subject: id });
    return { id };
  });
}

export async function readDocument(pool: Pool, config: AssociationConfig, document: string, session: string | undefined) {
  return transaction(pool, async (db) => {
    // Reading a piece changes nothing: it stays possible after the licence ends, under the same permissions.
    const context = await requireSecurityContext(db, config);
    const actor = await individualActor(db, session);
    requireAny(await liveGrants(db, actor.personId), ['finance.record', 'finance.approve', 'finance.read']);
    const [rows] = await db.execute<(RowDataPacket & { mime: string; content: Buffer })[]>(
      'SELECT mime,content FROM finance_document WHERE id=? AND organisation_id=?', [document, context.organisationId]);
    if (!rows[0]) throw new RequestError(404, 'NOT_FOUND');
    await journalIdentity(db, context, { actor: actor.accountId, action: 'finance.document.read', subject: document });
    return rows[0];
  });
}

function requireAny(grants: Awaited<ReturnType<typeof liveGrants>>, permissions: Permission[]) {
  if (!grants.some((grant) => permissions.includes(grant.permission) && grant.family_id === null && grant.organ_id === null)) {
    throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
  }
}
