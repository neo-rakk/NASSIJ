// Personal access is not the organisation's archive export. The subject is resolved only from a live individual session.
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { individualActor } from './access.ts';
import { journalIdentity, requireSecurityContext } from './context.ts';

export async function personalIdentityExport(pool: Pool, config: AssociationConfig, session?: string) {
  return transaction(pool, async (db) => {
    const actor = await individualActor(db, session);
    // A privacy read remains possible under an expired commercial licence.
    const context = await requireSecurityContext(db, config);
    const [people] = await db.execute<RowDataPacket[]>(
      `SELECT p.id,p.name,c.birth_date FROM identity_person p
       LEFT JOIN person_civil c ON c.person_id=p.id WHERE p.id=? AND p.organisation_id=?`,
      [actor.personId, context.organisationId]);
    if (!people[0]) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    const [accounts] = await db.execute<RowDataPacket[]>(
      `SELECT a.email FROM account a JOIN account_person p ON p.account_id=a.id
       WHERE a.id=? AND p.person_id=?`, [actor.accountId, actor.personId]);
    const own = async (sql: string) => (await db.execute<RowDataPacket[]>(sql, [actor.personId]))[0];
    const memberships = await own('SELECT id,effective_from,ended_at,reference FROM identity_membership WHERE person_id=? ORDER BY effective_from,id');
    const civilHistory = await own('SELECT birth_date,replaced_at FROM person_civil_history WHERE person_id=? ORDER BY replaced_at,id');
    const familyRequests = await own(`SELECT id,state,submitted_at,decided_at,effective_at,applied_at
       FROM family_request WHERE person_id=? ORDER BY submitted_at,id`);
    // Neither the sealed number nor its fingerprint, collision peers, or a representative's number are exported.
    const identification = (await own('SELECT state,policy_version,recorded_at,verified_at FROM identity_nin WHERE person_id=?'))[0] ?? null;
    const consents = (await db.execute<RowDataPacket[]>(
      `SELECT c.id,c.policy_version,c.basis,c.given_by,c.given_at,c.withdrawn_at,
          p.purpose_fr,p.purpose_ar,p.purposes
       FROM identity_consent c JOIN identity_nin_policy p ON p.organisation_id=c.organisation_id AND p.version=c.policy_version
       WHERE c.person_id=? AND c.organisation_id=? AND c.subject='applicant' ORDER BY c.given_at,c.id`,
      [actor.personId, context.organisationId]))[0];
    // The application's free-text answers and household details can contain third-party data.
    const applications = await own(`SELECT a.id,o.title_fr,o.title_ar,a.state,a.submitted_at
       FROM registration_application a JOIN activity_offer o ON o.id=a.offer_id
       WHERE a.person_id=? ORDER BY a.submitted_at,a.id`);
    const documents = await own(`SELECT d.id,d.application_id,d.code,d.category,d.mime,d.size,d.uploaded_at,d.purged_at
       FROM registration_document d JOIN registration_application a ON a.id=d.application_id
       WHERE a.person_id=? ORDER BY d.uploaded_at,d.id`);
    await journalIdentity(db, context, { actor: actor.accountId, action: 'identity.personal-export', subject: actor.personId });
    return { version: 1, scope: 'personal-identity', exportedAt: new Date().toISOString(),
      person: people[0], account: accounts[0] ?? null, memberships, civilHistory, familyRequests, identification, consents,
      applications, documents };
  });
}
