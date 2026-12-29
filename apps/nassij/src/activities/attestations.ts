// Explicitly deposited individual attestations, stored in the existing private archive.
import { createHash, randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import { insertArchiveFile, insertDocument } from '../archives/commands.ts';
import type { AssociationConfig } from '../config.ts';
import { interestSet } from '../identity/civil.ts';
import { individualActor, requireGrant, reference } from '../identity/access.ts';
import { hasFeature, installedEdition, journalIdentity, requireMutationContext, requireSecurityContext } from '../identity/context.ts';
import { authorisedFamilyMembers } from '../identity/representation.ts';
import { civilToday } from '../profile.ts';
import { scanUploads, sniff } from './public.ts';
import { requireRegistration } from './rules.ts';

type Application = RowDataPacket & { id: string; person_id: string | null; state: string; name: string | null;
  kind: string; title_fr: string; title_ar: string };
type Attestation = RowDataPacket & { id: string; application_id: string; name: string; title_fr: string; title_ar: string;
  offer_fr: string; offer_ar: string; issued_on: string; issued_reference: string; withdrawn_at: string | null };

const entries = `SELECT a.id,a.application_id,p.name,a.title_fr,a.title_ar,o.title_fr AS offer_fr,o.title_ar AS offer_ar,
  a.issued_on,a.issued_reference,a.withdrawn_at FROM activity_attestation a
  JOIN identity_person p ON p.id=a.person_id AND p.organisation_id=a.organisation_id
  JOIN registration_application r ON r.id=a.application_id AND r.person_id=a.person_id
  JOIN activity_offer o ON o.id=r.offer_id AND o.organisation_id=a.organisation_id`;
async function application(db: PoolConnection, organisation: string, id: string, lock = false) {
  const [rows] = await db.execute<Application[]>(`SELECT r.id,r.person_id,r.state,p.name,o.kind,o.title_fr,o.title_ar
    FROM registration_application r JOIN activity_offer o ON o.id=r.offer_id
    LEFT JOIN identity_person p ON p.id=r.person_id AND p.organisation_id=o.organisation_id
    WHERE r.id=? AND o.organisation_id=? AND o.kind<>'membership'${lock ? ' FOR UPDATE' : ''}`, [id, organisation]);
  if (!rows[0]) throw new RequestError(404, 'NOT_FOUND');
  return rows[0];
}

async function reader(db: PoolConnection, session: string | undefined) {
  const actor = await individualActor(db, session);
  const allowed = new Set([actor.personId, ...(await authorisedFamilyMembers(db, actor.personId))
    .filter(p => p.canConsult || p.canRepresent).map(p => p.id)]);
  return { actor, allowed };
}

export async function myAttestations(pool: Pool, config: AssociationConfig, session: string | undefined) {
  return transaction(pool, async db => {
    const context = await requireSecurityContext(db, config);
    const { allowed } = await reader(db, session);
    const persons = [...allowed];
    const [rows] = await db.execute<Attestation[]>(entries +
      ` WHERE a.organisation_id=? AND a.person_id IN (${persons.map(() => '?').join(',')})
        ORDER BY a.issued_on DESC,a.id`, [context.organisationId, ...persons]);
    return rows;
  });
}

export async function attestationDesk(pool: Pool, config: AssociationConfig, session: string | undefined, applicationId: string) {
  return transaction(pool, async db => {
    const context = await requireSecurityContext(db, config);
    const actor = await individualActor(db, session);
    await requireGrant(db, actor.personId, 'registration.decide');
    const file = await application(db, context.organisationId, applicationId);
    const { rights } = await installedEdition(db, config);
    const available = hasFeature(rights, 'ED-053') && (file.kind !== 'grade-exam' || hasFeature(rights, 'ED-030'));
    const [records] = await db.execute<Attestation[]>(entries +
      ' WHERE a.organisation_id=? AND a.application_id=? ORDER BY a.issued_on DESC,a.id', [context.organisationId, file.id]);
    return { file, records, available };
  });
}

const issueInput = z.strictObject({
  titleFr: z.string().trim().min(1).max(160),
  titleAr: z.string().trim().min(1).max(160),
  issuedOn: z.iso.date(), reference,
  confirm: z.literal('yes'),
});

export async function issueAttestation(pool: Pool, config: AssociationConfig, session: string | undefined,
  applicationId: string, fields: unknown, data: Buffer) {
  const input = issueInput.safeParse(fields);
  if (!input.success) throw new RequestError(422, 'INVALID_INPUT');
  return transaction(pool, async db => {
    const context = await requireMutationContext(db, config);
    const actor = await individualActor(db, session);
    const [grant] = await requireGrant(db, actor.personId, 'registration.decide');
    const file = await application(db, context.organisationId, applicationId, true);
    requireRegistration(context, file.kind);
    if (file.state !== 'confirmed' || !file.person_id || !file.name) throw new RequestError(409, 'ATTESTATION_NOT_ELIGIBLE');
    if ((await interestSet(db, context.organisationId, actor.personId)).has(file.person_id)) throw new RequestError(403, 'DECIDER_CONFLICT');
    if (input.data.issuedOn > civilToday()) throw new RequestError(422, 'INVALID_DATE_RANGE');
    if (sniff(data) !== 'application/pdf') throw new RequestError(422, 'ATTESTATION_PDF_REQUIRED');
    await scanUploads(config, [{ code: 'attestation', data }]);
    const [same] = await db.execute<RowDataPacket[]>(
      'SELECT a.id FROM activity_attestation a JOIN archive_file f ON f.id=a.file_id WHERE a.organisation_id=? AND f.sha256=?',
      [context.organisationId, createHash('sha256').update(data).digest('hex')]);
    if (same.length) throw new RequestError(409, 'ALREADY_EXISTS');
    const document = await insertDocument(db, context.organisationId, { kind: 'other', title: input.data.titleFr,
      documentDate: input.data.issuedOn, reference: input.data.reference, location: 'NASSIJ — attestation individuelle' }, actor.accountId);
    const stored = await insertArchiveFile(db, config, context.organisationId, document, data, actor.accountId);
    const id = randomUUID();
    await db.execute(`INSERT INTO activity_attestation
      (id,organisation_id,application_id,person_id,file_id,title_fr,title_ar,issued_on,issued_reference,recorded_by)
      VALUES (?,?,?,?,?,?,?,?,?,?)`, [id, context.organisationId, file.id, file.person_id, stored.id,
      input.data.titleFr, input.data.titleAr, input.data.issuedOn, input.data.reference, actor.accountId]);
    await journalIdentity(db, context, { actor: actor.accountId, authority: grant?.id, action: 'activity.attestation.record',
      subject: id, reference: input.data.reference });
    return { id };
  });
}

export async function withdrawAttestation(pool: Pool, config: AssociationConfig, session: string | undefined,
  applicationId: string, attestationId: string, input: unknown) {
  const checked = z.strictObject({ reference }).safeParse(input);
  if (!checked.success) throw new RequestError(422, 'INVALID_INPUT');
  return transaction(pool, async db => {
    const context = await requireMutationContext(db, config);
    const actor = await individualActor(db, session);
    const [grant] = await requireGrant(db, actor.personId, 'registration.decide');
    const file = await application(db, context.organisationId, applicationId, true);
    requireRegistration(context, file.kind);
    if (file.person_id && (await interestSet(db, context.organisationId, actor.personId)).has(file.person_id)) throw new RequestError(403, 'DECIDER_CONFLICT');
    const [prior] = await db.execute<(RowDataPacket & { withdrawn_at: string | null })[]>(
      'SELECT withdrawn_at FROM activity_attestation WHERE id=? AND application_id=? AND organisation_id=? FOR UPDATE',
      [attestationId, applicationId, context.organisationId]);
    if (!prior[0]) throw new RequestError(404, 'NOT_FOUND');
    if (prior[0].withdrawn_at) return { id: attestationId };
    await db.execute(`UPDATE activity_attestation SET withdrawn_at=UTC_TIMESTAMP(3),withdrawn_by=?,withdrawal_reference=?
      WHERE id=?`, [actor.accountId, checked.data.reference, attestationId]);
    await journalIdentity(db, context, { actor: actor.accountId, authority: grant?.id, action: 'activity.attestation.withdraw',
      subject: attestationId, reference: checked.data.reference });
    return { id: attestationId };
  });
}

// This exact file, not the general archive and not the application's own uploaded medical/identity evidence.
export async function readAttestation(pool: Pool, config: AssociationConfig, session: string | undefined, id: string) {
  return transaction(pool, async db => {
    const context = await requireSecurityContext(db, config);
    const { actor, allowed } = await reader(db, session);
    const [rows] = await db.execute<(RowDataPacket & { person_id: string; content: Buffer; file_id: string })[]>(
      `SELECT a.person_id,f.content,a.file_id FROM activity_attestation a
       JOIN archive_file f ON f.id=a.file_id AND f.organisation_id=a.organisation_id
       JOIN registration_application r ON r.id=a.application_id AND r.person_id=a.person_id
       JOIN activity_offer o ON o.id=r.offer_id AND o.organisation_id=a.organisation_id
       WHERE a.id=? AND a.organisation_id=? AND a.withdrawn_at IS NULL AND f.mime='application/pdf'`, [id, context.organisationId]);
    const item = rows[0];
    if (!item) throw new RequestError(404, 'NOT_FOUND');
    if (!allowed.has(item.person_id)) {
      // Staff with the existing registration-decision mandate can retrieve the individual issued document.
      await requireGrant(db, actor.personId, 'registration.decide').catch(() => { throw new RequestError(404, 'NOT_FOUND'); });
    }
    await journalIdentity(db, context, { actor: actor.accountId, action: 'activity.attestation.read', subject: id });
    return item.content;
  });
}
