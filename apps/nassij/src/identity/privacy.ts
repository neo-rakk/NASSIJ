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
    // What the other parts of the application hold about the person. Internal accounts and notes about others stay out.
    const assignments = await own(`SELECT g.label,g.season,a.role,a.starts_at,a.ended_at FROM activity_assignment a
       JOIN activity_group g ON g.id=a.group_id WHERE a.person_id=? ORDER BY a.starts_at,a.id`);
    const attendance = await own(`SELECT x.starts_at,x.place,t.status FROM activity_attendance t
       JOIN activity_session x ON x.id=t.session_id WHERE t.person_id=? ORDER BY x.starts_at`);
    const grades = await own('SELECT discipline,grade,awarded_on,withdrawn_at FROM activity_grade WHERE person_id=? ORDER BY awarded_on,id');
    const qualifications = await own('SELECT kind,label,valid_until,withdrawn_at FROM activity_qualification WHERE person_id=? ORDER BY recorded_at,id');
    const receivables = await own('SELECT kind,label,amount,due_on,cancelled_at FROM finance_receivable WHERE person_id=? ORDER BY due_on,id');
    const cards = await own('SELECT issued_at,expires_on,state,ended_at FROM member_card WHERE person_id=? ORDER BY issued_at,id');
    const loans = await own('SELECT kind,quantity,remaining,due_on,purpose,opened_at FROM asset_use WHERE borrower_person_id=? ORDER BY opened_at,id');
    const reservations = await own('SELECT quantity,starts_on,due_on,purpose FROM asset_reservation WHERE borrower_person_id=? ORDER BY starts_on,id');
    const attestations = await own('SELECT title_fr,title_ar,issued_on,withdrawn_at FROM activity_attestation WHERE person_id=? ORDER BY issued_on,id');
    const examResults = await own('SELECT outcome,decided_on,withdrawn_at FROM sport_exam_result WHERE person_id=? ORDER BY decided_on,id');
    const issuedDocuments = await own(`SELECT number,title_fr,title_ar,body_fr,body_ar,issued_on,cancelled_at FROM document_issued
       WHERE person_id=? ORDER BY issued_on,number`);
    const [messages] = await db.execute<RowDataPacket[]>(
      `SELECT m.subject_fr,m.subject_ar,m.created_at,d.read_at FROM communication_delivery d
       JOIN communication_message m ON m.id=d.message_id WHERE d.account_id=? ORDER BY m.created_at,m.id`, [actor.accountId]);
    const dataRequests = await own('SELECT kind,details,submitted_at,outcome,answer,answered_at FROM data_request WHERE person_id=? ORDER BY submitted_at,id');
    await journalIdentity(db, context, { actor: actor.accountId, action: 'identity.personal-export', subject: actor.personId });
    return { version: 1, scope: 'personal-identity', exportedAt: new Date().toISOString(),
      person: people[0], account: accounts[0] ?? null, memberships, civilHistory, familyRequests, identification, consents,
      applications, documents, assignments, attendance, grades, qualifications, receivables, cards, loans, reservations,
      attestations, examResults, issuedDocuments, messages, dataRequests };
  });
}
