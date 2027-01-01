// ED-047: document models of the organisation, numbered issuance and its register. Internal documents: issuing one is
// not a qualified signature, an official filing or a proof that a legal formality was met.
import { randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { individualActor, liveGrants } from '../identity/access.ts';
import type { Permission } from '../identity/access.ts';
import { journalIdentity, requireMutationContext, requireSecurityContext } from '../identity/context.ts';
import { civilToday } from '../profile.ts';

export const placeholders = ['organisation', 'siege', 'numero', 'date', 'personne', 'objet'] as const;
const marker = /\{\{([a-z]+)\}\}/g;

const title = z.string().trim().min(1).max(160);
const body = z.string().trim().min(1).max(4000);
const commands = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('document.model'), code: z.string().regex(/^[a-z0-9-]{2,40}$/),
    prefix: z.string().regex(/^[A-Z0-9-]{2,12}$/), titleFr: title, titleAr: title, bodyFr: body, bodyAr: body }),
  z.strictObject({ action: z.literal('document.issue'), operationId: z.uuid(), modelId: z.uuid(),
    personId: z.uuid().optional(), subject: z.string().trim().min(1).max(200).optional() }),
  z.strictObject({ action: z.literal('document.cancel'), documentId: z.uuid(), reason: z.string().trim().min(1).max(300) }),
]);

type Grants = Awaited<ReturnType<typeof liveGrants>>;
// These documents speak for the whole organisation: a right limited to one organ or family does not carry them.
const holds = (grants: Grants, permissions: Permission[]) => grants.some((grant) =>
  permissions.includes(grant.permission) && grant.family_id === null && grant.organ_id === null);
const readers: Permission[] = ['governance.read', 'governance.manage'];
const people: Permission[] = ['members.read', 'people.manage', 'membership.manage'];

export async function operateDocuments(pool: Pool, config: AssociationConfig, session: string | undefined, input: unknown) {
  const parsed = commands.safeParse(input);
  if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
  const command = parsed.data;
  return transaction(pool, async (db) => {
    const context = await requireMutationContext(db, config);
    const actor = await individualActor(db, session);
    const grants = await liveGrants(db, actor.personId);
    if (!holds(grants, ['governance.manage'])) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    const organisation = context.organisationId;
    let subject: string;
    if (command.action === 'document.model') {
      const used = [command.bodyFr, command.bodyAr].flatMap((text) => [...text.matchAll(marker)].map((m) => m[1]!));
      if (used.some((name) => !(placeholders as readonly string[]).includes(name))) {
        throw new RequestError(422, 'DOCUMENT_PLACEHOLDER');
      }
      const [last] = await db.execute<(RowDataPacket & { version: number })[]>(
        'SELECT COALESCE(MAX(version),0) AS version FROM document_model WHERE organisation_id=? AND code=? FOR UPDATE',
        [organisation, command.code]);
      subject = randomUUID();
      await db.execute(
        `INSERT INTO document_model (id,organisation_id,code,version,prefix,title_fr,title_ar,body_fr,body_ar,account_id,
           created_at) VALUES (?,?,?,?,?,?,?,?,?,?,UTC_TIMESTAMP(3))`,
        [subject, organisation, command.code, Number(last[0]!.version) + 1, command.prefix, command.titleFr,
          command.titleAr, command.bodyFr, command.bodyAr, actor.accountId]);
    } else if (command.action === 'document.issue') {
      // A repeated submission of the same form gives back the same document and burns no number.
      const [same] = await db.execute<RowDataPacket[]>(
        'SELECT id FROM document_issued WHERE id=? AND organisation_id=? AND model_id=?',
        [command.operationId, organisation, command.modelId]);
      if (same.length) return { id: command.operationId };
      subject = await issue(db, organisation, actor.accountId, grants, command);
    } else {
      const [done] = await db.execute(
        `UPDATE document_issued SET cancelled_at=UTC_TIMESTAMP(3),cancel_reason=?,cancelled_by=?
           WHERE id=? AND organisation_id=? AND cancelled_at IS NULL`,
        [command.reason, actor.accountId, command.documentId, organisation]);
      if (!(done as { affectedRows: number }).affectedRows) throw new RequestError(404, 'NOT_FOUND');
      subject = command.documentId;
    }
    await journalIdentity(db, context, { actor: actor.accountId, action: command.action, subject });
    return { id: subject };
  });
}

async function issue(db: PoolConnection, organisation: string, account: string, grants: Grants,
  command: { operationId: string; modelId: string; personId?: string | undefined; subject?: string | undefined }) {
  const [models] = await db.execute<Model[]>(
    `SELECT * FROM document_model m WHERE id=? AND organisation_id=? AND version=(SELECT MAX(version) FROM document_model n
       WHERE n.organisation_id=m.organisation_id AND n.code=m.code)`, [command.modelId, organisation]);
  const model = models[0];
  if (!model) throw new RequestError(404, 'NOT_FOUND');
  const needs = (name: string) => (model.body_fr + model.body_ar).includes('{{' + name + '}}');
  if ((needs('personne') && !command.personId) || (needs('objet') && !command.subject)) {
    throw new RequestError(422, 'DOCUMENT_FIELD_REQUIRED');
  }
  let person: string | null = null;
  if (command.personId) {
    if (!holds(grants, people)) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    const [found] = await db.execute<(RowDataPacket & { name: string })[]>(
      'SELECT name FROM identity_person WHERE id=? AND organisation_id=?', [command.personId, organisation]);
    if (!found[0]) throw new RequestError(404, 'NOT_FOUND');
    person = found[0].name;
  }
  const [identities] = await db.execute<(RowDataPacket & { legal_name: string; seat: string })[]>(
    'SELECT legal_name,seat FROM administrative_identity WHERE organisation_id=?', [organisation]);
  if (!identities[0]) throw new RequestError(409, 'INSTALLATION_REQUIRED');
  const today = civilToday();
  const year = Number(today.slice(0, 4));
  await db.execute(
    `INSERT INTO document_series (organisation_id,prefix,year,last_number) VALUES (?,?,?,1)
       ON DUPLICATE KEY UPDATE last_number=last_number+1`, [organisation, model.prefix, year]);
  const [series] = await db.execute<(RowDataPacket & { last_number: number })[]>(
    'SELECT last_number FROM document_series WHERE organisation_id=? AND prefix=? AND year=?',
    [organisation, model.prefix, year]);
  const number = model.prefix + '/' + year + '/' + String(series[0]!.last_number).padStart(4, '0');
  const values: Record<(typeof placeholders)[number], string> = { organisation: identities[0].legal_name,
    siege: identities[0].seat, numero: number, date: today, personne: person ?? '', objet: command.subject ?? '' };
  const fill = (text: string) => text.replace(marker, (_, name: keyof typeof values) => values[name]);
  await db.execute(
    `INSERT INTO document_issued (id,organisation_id,model_id,number,person_id,title_fr,title_ar,body_fr,body_ar,issued_on,
       account_id,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,UTC_TIMESTAMP(3))`,
    [command.operationId, organisation, model.id, number, command.personId ?? null, model.title_fr, model.title_ar,
      fill(model.body_fr), fill(model.body_ar), today, account]);
  return command.operationId;
}

type Model = RowDataPacket & {
  id: string; code: string; version: number; prefix: string; title_fr: string; title_ar: string;
  body_fr: string; body_ar: string;
};
export type Issued = RowDataPacket & {
  id: string; number: string; title_fr: string; title_ar: string; body_fr: string; body_ar: string; issued_on: string;
  person: string | null; cancelled_at: string | null; cancel_reason: string | null; version: number;
};
const issuedQuery = `SELECT d.id,d.number,d.title_fr,d.title_ar,d.body_fr,d.body_ar,d.issued_on,d.cancelled_at,
    d.cancel_reason,m.version,p.name AS person
  FROM document_issued d JOIN document_model m ON m.id=d.model_id LEFT JOIN identity_person p ON p.id=d.person_id
  WHERE d.organisation_id=?`;

async function reader(db: PoolConnection, config: AssociationConfig, session: string | undefined) {
  const context = await requireSecurityContext(db, config);
  const actor = await individualActor(db, session);
  const grants = await liveGrants(db, actor.personId);
  if (!holds(grants, readers)) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
  return { context, actor, grants, named: holds(grants, people) };
}

export async function documentRegister(pool: Pool, config: AssociationConfig, session: string | undefined, query: unknown) {
  const search = z.object({ q: z.string().trim().max(100).optional() }).safeParse(query).data?.q ?? '';
  return transaction(pool, async (db) => {
    const { context, grants, named } = await reader(db, config, session);
    const manage = holds(grants, ['governance.manage']);
    const [models] = await db.execute<Model[]>(
      `SELECT * FROM document_model m WHERE organisation_id=? AND version=(SELECT MAX(version) FROM document_model n
         WHERE n.organisation_id=m.organisation_id AND n.code=m.code) ORDER BY code LIMIT 200`, [context.organisationId]);
    // A document naming a person is shown only to who may already read people.
    const like = '%' + search.replace(/[\\%_]/g, '\\$&') + '%';
    const [issued] = await db.execute<Issued[]>(
      issuedQuery + (named ? '' : ' AND d.person_id IS NULL') +
      " AND (d.number LIKE ? OR d.title_fr LIKE ? OR d.title_ar LIKE ? OR COALESCE(p.name,'') LIKE ?)" +
      ' ORDER BY d.created_at DESC,d.number DESC LIMIT 500', [context.organisationId, like, like, like, like]);
    const [persons] = manage && named ? await db.execute<(RowDataPacket & { id: string; name: string })[]>(
      'SELECT id,name FROM identity_person WHERE organisation_id=? ORDER BY name,id LIMIT 2000',
      [context.organisationId]) : [[]];
    return { manage, search, models, issued, persons };
  });
}

export async function issuedDocument(pool: Pool, config: AssociationConfig, session: string | undefined, id: string) {
  return transaction(pool, async (db) => {
    const { context, actor, grants, named } = await reader(db, config, session);
    const [rows] = await db.execute<Issued[]>(issuedQuery + ' AND d.id=?' + (named ? '' : ' AND d.person_id IS NULL'),
      [context.organisationId, id]);
    if (!rows[0]) throw new RequestError(404, 'NOT_FOUND');
    if (rows[0].person !== null) {
      await journalIdentity(db, context, { actor: actor.accountId, action: 'document.read', subject: id });
    }
    return { document: rows[0], manage: holds(grants, ['governance.manage']) };
  });
}
