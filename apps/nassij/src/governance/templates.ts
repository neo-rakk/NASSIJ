// ED-015 / ED-016: bilingual statutory templates, handover dossier and obligation reminders.
// Working drafts and checklists only: never a qualified electronic signature or official filing.
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { outsideSportDocuments } from '../archives/scope.ts';
import { enqueueBusinessNotice } from '../communication/business.ts';
import { coversOrgan, individualActor, liveGrants } from '../identity/access.ts';
import { requireMutationContext } from '../identity/context.ts';
import { civilToday } from '../profile.ts';
import { findFramework, json } from './framework.ts';

type IdentityRow = RowDataPacket & {
  id: string; profile_code: string; statutory_object: string; territory: string;
  legal_name: string; seat: string; registration_ref: string | null; approval_ref: string | null;
};
type OfficerRow = RowDataPacket & {
  id: string; organ_id: string; organ_label: string; organ_code: string;
  function_code: string; person_id: string; person_name: string; starts_at: string; ends_at: string;
};
type ObligationSummary = RowDataPacket & {
  id: string; title: unknown; due_at: string; state: 'pending' | 'done';
  organ_code: string; function_code: string; organ_id: string | null; evidence_expected: string; evidence_ref: string | null;
};
type HandoverRow = RowDataPacket & {
  office_id: string; items: string; reference: string; prepared_at: string;
  incoming_office_id: string | null; received_at: string | null;
};
type ArchiveSummary = RowDataPacket & {
  id: string; kind: string; title: string; document_date: string | null; location: string; reference: string;
};

type TemplateCode = 'minutes' | 'moral-report' | 'financial-report' | 'correspondence' | 'transmission-dossier';

export async function governanceTemplates(pool: Pool, session: string | undefined) {
  return transaction(pool, async (db) => {
    const actor = await individualActor(db, session);
    const grants = await liveGrants(db, actor.personId);
    if (!coversOrgan(grants, 'governance.read') && !coversOrgan(grants, 'governance.manage')) {
      throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    }
    const [identities] = await db.execute<IdentityRow[]>(
      `SELECT o.id,o.profile_code,o.statutory_object,o.territory,a.legal_name,a.seat,a.registration_ref,a.approval_ref
       FROM organisation o JOIN administrative_identity a ON a.organisation_id=o.id LIMIT 1`);
    const identity = identities[0];
    if (!identity) throw new RequestError(409, 'INSTALLATION_REQUIRED');
    const framework = await findFramework(db, identity.id, civilToday());
    const [officers] = await db.execute<OfficerRow[]>(
      `SELECT f.id,f.organ_id,o.label AS organ_label,o.code AS organ_code,f.function_code,f.person_id,p.name AS person_name,
         f.starts_at,f.ends_at
       FROM governance_office f JOIN governance_organ o ON o.id=f.organ_id JOIN identity_person p ON p.id=f.person_id
       WHERE o.organisation_id=? AND f.ended_at IS NULL AND f.starts_at<=UTC_TIMESTAMP(3) AND f.ends_at>UTC_TIMESTAMP(3)
       ORDER BY o.code,f.function_code,p.name LIMIT 100`, [identity.id]);
    const [obligations] = await db.execute<ObligationSummary[]>(
      `SELECT id,title,due_at,state,organ_code,function_code,organ_id,evidence_expected,evidence_ref
       FROM governance_obligation WHERE organisation_id=? ORDER BY state,due_at,id LIMIT 100`, [identity.id]);
    const [archives] = await db.execute<ArchiveSummary[]>(
      `SELECT id,kind,title,document_date,location,reference FROM archive_document d
       WHERE organisation_id=? AND ${outsideSportDocuments} ORDER BY recorded_at DESC,id LIMIT 50`, [identity.id]);
    const [exercises] = await db.execute<(RowDataPacket & { id: string; starts_on: string; ends_on: string; closed_at: string | null })[]>(
      'SELECT id,starts_on,ends_on,closed_at FROM finance_exercise WHERE organisation_id=? ORDER BY starts_on DESC LIMIT 5',
      [identity.id]);
    return {
      today: civilToday(),
      identity,
      club: identity.profile_code.startsWith('csa-'),
      frameworkVersion: framework?.version ?? null,
      officers,
      obligations: obligations.map((item) => ({ ...item, title: json(item.title) as { fr: string; ar: string } })),
      archives,
      exercises,
      templates: ['minutes', 'moral-report', 'financial-report', 'correspondence', 'transmission-dossier'] as TemplateCode[],
    };
  });
}

export async function handoverDossier(pool: Pool, session: string | undefined, officeId: string) {
  return transaction(pool, async (db) => {
    const actor = await individualActor(db, session);
    const grants = await liveGrants(db, actor.personId);
    const [offices] = await db.execute<OfficerRow[]>(
      `SELECT f.id,f.organ_id,o.label AS organ_label,o.code AS organ_code,f.function_code,f.person_id,p.name AS person_name,
         f.starts_at,f.ends_at
       FROM governance_office f JOIN governance_organ o ON o.id=f.organ_id JOIN identity_person p ON p.id=f.person_id
       WHERE f.id=?`, [officeId]);
    const office = offices[0];
    if (!office) throw new RequestError(404, 'NOT_FOUND');
    const [handovers] = await db.execute<HandoverRow[]>(
      'SELECT office_id,items,reference,prepared_at,incoming_office_id,received_at FROM governance_handover WHERE office_id=?',
      [officeId]);
    const handover = handovers[0] ?? null;
    const isIncoming = handover?.incoming_office_id
      ? (await db.execute<RowDataPacket[]>('SELECT id FROM governance_office WHERE id=? AND person_id=?',
        [handover.incoming_office_id, actor.personId]))[0].length > 0
      : false;
    const isSameFunctionHolder = (await db.execute<RowDataPacket[]>(
      `SELECT id FROM governance_office WHERE organ_id=? AND function_code=? AND person_id=? AND ended_at IS NULL`,
      [office.organ_id, office.function_code, actor.personId]))[0].length > 0;
    if (!coversOrgan(grants, 'governance.manage', office.organ_id) &&
      office.person_id !== actor.personId && !isIncoming && !isSameFunctionHolder) {
      throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    }
    const [identities] = await db.execute<IdentityRow[]>(
      `SELECT o.id,o.profile_code,o.statutory_object,o.territory,a.legal_name,a.seat,a.registration_ref,a.approval_ref
       FROM organisation o JOIN administrative_identity a ON a.organisation_id=o.id
       JOIN governance_organ g ON g.organisation_id=o.id WHERE g.id=? LIMIT 1`, [office.organ_id]);
    const identity = identities[0]!;
    const [obligations] = await db.execute<ObligationSummary[]>(
      `SELECT id,title,due_at,state,organ_code,function_code,organ_id,evidence_expected,evidence_ref
       FROM governance_obligation WHERE organisation_id=? AND organ_code=? AND function_code=? AND state='pending'
       ORDER BY due_at,id LIMIT 100`, [identity.id, office.organ_code, office.function_code]);
    const [dependencies] = await db.execute<(RowDataPacket & { subject_type: string; subject_id: string; finding: string | null })[]>(
      'SELECT subject_type,subject_id,finding FROM governance_dependency WHERE office_id=? ORDER BY subject_type,subject_id LIMIT 100',
      [officeId]);
    const [archives] = await db.execute<ArchiveSummary[]>(
      `SELECT id,kind,title,document_date,location,reference FROM archive_document d
       WHERE organisation_id=? AND ${outsideSportDocuments} ORDER BY recorded_at DESC,id LIMIT 50`, [identity.id]);
    return {
      today: civilToday(),
      identity,
      office,
      handover,
      obligations: obligations.map((item) => ({ ...item, title: json(item.title) as { fr: string; ar: string } })),
      dependencies,
      archives,
    };
  });
}

// Dispatches an idempotent internal statutory reminder for one pending obligation via the PR #69 transactional outbox.
export async function remindObligation(
  pool: Pool, config: AssociationConfig, session: string | undefined, obligationId: string,
) {
  return transaction(pool, async (db) => {
    const context = await requireMutationContext(db, config);
    const actor = await individualActor(db, session);
    const grants = await liveGrants(db, actor.personId);
    if (!coversOrgan(grants, 'governance.manage')) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    const [rows] = await db.execute<(RowDataPacket & {
      id: string; state: string; organ_id: string | null; function_code: string;
    })[]>(
      'SELECT id,state,organ_id,function_code FROM governance_obligation WHERE id=? AND organisation_id=? FOR UPDATE',
      [obligationId, context.organisationId]);
    const item = rows[0];
    if (!item) throw new RequestError(404, 'NOT_FOUND');
    if (item.state !== 'pending') throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
    const [holders] = item.organ_id
      ? await db.execute<(RowDataPacket & { account_id: string })[]>(
        `SELECT DISTINCT ap.account_id FROM governance_office f JOIN account_person ap ON ap.person_id=f.person_id
         JOIN account a ON a.id=ap.account_id WHERE f.organ_id=? AND f.function_code=? AND f.ended_at IS NULL
         AND f.starts_at<=UTC_TIMESTAMP(3) AND f.ends_at>UTC_TIMESTAMP(3) AND a.enabled=1 AND a.role='individual'`,
        [item.organ_id, item.function_code])
      : [[]];
    const recipients = holders.length ? holders.map((h) => h.account_id) : [actor.accountId];
    return enqueueBusinessNotice(db, config, context, {
      kind: 'governance.reminder',
      sourceId: item.id,
      occurrenceKey: `obligation:${item.id}:${civilToday()}`,
      authorAccountId: actor.accountId,
      recipientAccountIds: recipients,
    });
  });
}
