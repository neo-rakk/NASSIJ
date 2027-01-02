import type { Pool, RowDataPacket } from 'mysql2/promise';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import { collectBaseRecords } from '../records.ts';
import { outsideSportDocuments, outsideSportFiles } from '../archives/scope.ts';
import { individualActor, reference, requireGrant } from './access.ts';

const governanceTables = [
  ['framework', 'organisation_id,version'], ['organ', 'id'], ['member', 'id'], ['office', 'id'],
  ['office_grant', 'office_id,grant_id'], ['meeting', 'id'], ['elector', 'meeting_id,person_id'], ['resolution', 'id'],
  ['minutes', 'meeting_id,version'], ['obligation', 'id'], ['handover', 'office_id'],
  ['dependency', 'office_id,subject_type,subject_id'], ['proposal', 'id'], ['evidence', 'id'], ['dossier', 'meeting_id,minutes_version'], ['invalidation', 'resolution_id'],
] as const;

const table = (name: string, order = 'id') => [name, `SELECT * FROM ${name} ORDER BY ${order}`] as const;
const activityRecords = [
  table('activity_section'), table('activity_group'), table('activity_assignment'), table('activity_session'), table('activity_resource'), table('activity_resource_closure'),
  table('activity_session_substitute', 'session_id'), table('activity_batch'),
  table('activity_session_offer','session_id'), table('activity_attendance', 'session_id,person_id'), table('activity_grade'),
  ['activity_offer', `SELECT id,organisation_id,group_id,kind,title_fr,title_ar,opens_on,closes_on,capacity,min_age,max_age,renewal,
    members_only,fee_required,fields,documents,state,reference,created_at,audience_kind,
    IF(audience_kind='invited',NULL,audience_value) AS audience_value FROM activity_offer ORDER BY id`],
  table('member_card'), table('card_print_template','organisation_id'),
  ['scanner_account', `SELECT s.account_id,s.organisation_id,s.primary_slot,s.revoked_at,s.identification_enabled,s.valid_from,s.valid_until,a.display_name,a.email,a.enabled
    FROM scanner_account s JOIN account a ON a.id=s.account_id ORDER BY s.account_id`],
  ['member_card_photo', 'SELECT person_id,decision,reason,updated_at FROM member_card_photo ORDER BY person_id'],
  table('card_event_admission', 'offer_id,person_id'), table('card_meeting_arrival', 'meeting_id,person_id'), table('card_access_point'),
  table('scanner_scope','account_id,kind,target_id'),
  table('card_reader_equipment'),
  ['card_access_terminal', 'SELECT id,point_id,label,revoked_at,diagnostic_at FROM card_access_terminal ORDER BY id'],
  ['card_access_decision', `SELECT id,point_id,terminal_id,account_id,person_id,allowed,reason,manual_reference,occurred_at
    FROM card_access_decision ORDER BY id`],
  table('activity_qualification'), table('person_civil', 'person_id'), table('person_civil_history'),
  table('identity_match', 'person_a,person_b'), table('identity_collision', 'person_a,person_b'),
  table('identity_nin_policy', 'organisation_id,version'), table('identity_consent'),
  table('document_retention', 'organisation_id,category'),
  // Numbers are not exported, only what was done with them.
  ['identity_nin', `SELECT person_id,state,policy_version,evidence_reference,verified_by,verified_at,recorded_at
     FROM identity_nin ORDER BY person_id`],
  ['registration_household', 'SELECT id,email,phone,created_at FROM registration_household ORDER BY id'],
  table('registration_application'), table('registration_claim'), table('activity_attestation'), table('registration_event'), table('ticket_policy','offer_id'), table('activity_ticket'), table('ticket_event_entry','offer_id,person_id,slot_key'),
  ['registration_document',
    'SELECT id,application_id,code,category,mime,size,sha256,uploaded_at FROM registration_document ORDER BY id'],
  table('finance_account'), table('finance_exercise'), table('finance_fund'), table('finance_entry'),
  table('finance_line', 'entry_id,position'), table('finance_receivable'), table('finance_payment'),
  table('finance_allocation', 'payment_id,receivable_id'), table('finance_expense'),
  table('finance_manual'), table('finance_manual_line', 'manual_id,position'), table('finance_fund_transfer'),
  table('finance_budget'), table('finance_followup'), table('finance_filing'), table('finance_fund_change'), table('finance_edition'), table('finance_signature', 'edition_id'), table('finance_statement_line'), table('operator_request'), table('finance_funding'), table('finance_installment', 'plan_id,position'), table('finance_reminder_rule'),
  table('document_model'), table('document_series', 'organisation_id,prefix,year'), table('document_issued'),
  table('asset'), table('asset_event'), table('asset_use'), table('asset_use_return'), table('asset_reservation'), table('asset_reservation_event'),
  table('third_party_debt'), table('takeover_record'), table('takeover_import_mapping'),
  ['archive_document', `SELECT * FROM archive_document d WHERE ${outsideSportDocuments} ORDER BY id`], table('archive_move'),
  ['archive_file', `SELECT id,document_id,mime,size,sha256,account_id,uploaded_at FROM archive_file f WHERE ${outsideSportFiles} ORDER BY id`],
  table('request_catalog'), table('workflow_request'), table('workflow_request_event'),
  ['workflow_request_file', 'SELECT id,request_id,mime,size,sha256,account_id,uploaded_at FROM workflow_request_file ORDER BY id'],
  table('sport_discipline'), table('sport_category'), table('sport_season'),
  table('sport_section', 'section_id'), table('sport_group', 'group_id'), table('sport_group_history'),
  table('sport_record_requirement', 'discipline_id,kind'),
  ['finance_document',
    'SELECT id,subject_id,mime,size,sha256,account_id,uploaded_at FROM finance_document ORDER BY id'],
  ['site_listing', 'SELECT * FROM site_listing ORDER BY source_id'],
  ['site_draft', 'SELECT * FROM site_draft ORDER BY organisation_id'],
  ['site_setting', 'SELECT * FROM site_setting ORDER BY organisation_id,version'],
  table('site_page'), table('site_post'), table('site_section', 'section_id'),
  ['site_settings_draft', `SELECT organisation_id,settings,account_id,updated_at FROM site_settings_draft`],
  ['site_media', `SELECT id,mime,size,sha256,alt_fr,alt_ar,consent_reference,account_id,created_at,removed_at
     FROM site_media ORDER BY id`],
  table('communication_message'), table('communication_campaign'), table('data_request'), table('communication_delivery', 'message_id,account_id'), table('contact_request'),
] as const;

export async function identityArchive(pool: Pool, session: string | undefined, incident?: string) {
  const evidence = incident === undefined ? undefined : reference.safeParse(incident);
  if (evidence && !evidence.success) throw new RequestError(422, 'INVALID_INPUT');
  return transaction(pool, async (db) => {
    const actor = await individualActor(db, session);
    const [grant] = await requireGrant(db, actor.personId, 'archives.read');
    const [records] = await db.query<(RowDataPacket & { profile_code: string; profile_version: number })[]>(
      'SELECT profile_code,profile_version FROM organisation',
    );
    const context = records[0];
    if (!context) throw new RequestError(409, 'INSTALLATION_REQUIRED');
    const action = evidence ? 'identity.archive-recovery' : 'identity.archive';
    await db.execute(
      `INSERT INTO identity_event (account_id,action,authority_id,profile_code,profile_version,reference)
       VALUES (?,?,?,?,?,?)`,
      [actor.accountId, action, grant?.id ?? null, context.profile_code, context.profile_version, evidence?.data ?? null],
    );
    await db.execute('INSERT INTO audit_event (account_id,action) VALUES (?,?)', [actor.accountId, action]);
    const base = await collectBaseRecords(db);
    const [persons] = await db.query<RowDataPacket[]>('SELECT id,organisation_id,name FROM identity_person ORDER BY id');
    const [accounts] = await db.query<RowDataPacket[]>(
      'SELECT a.id,p.person_id,a.email,a.enabled FROM account a JOIN account_person p ON p.account_id=a.id ORDER BY a.id',
    );
    const [memberships] = await db.query<RowDataPacket[]>('SELECT * FROM identity_membership ORDER BY id');
    const [families] = await db.query<RowDataPacket[]>('SELECT * FROM identity_family ORDER BY id');
    const [links] = await db.query<RowDataPacket[]>('SELECT * FROM family_link ORDER BY id');
    const [authorities] = await db.query<RowDataPacket[]>('SELECT * FROM family_authority ORDER BY id');
    const [grants] = await db.query<RowDataPacket[]>('SELECT * FROM identity_grant ORDER BY id');
    const [requests] = await db.query<RowDataPacket[]>('SELECT * FROM family_request ORDER BY id');
    const [transitions] = await db.query<RowDataPacket[]>('SELECT * FROM family_transition ORDER BY id');
    const [requestRepresentation] = await db.query<RowDataPacket[]>(
      'SELECT request_id,family_id,authority_id FROM family_request_representation ORDER BY request_id,family_id',
    );
    const [transitionAuthorization] = await db.query<(RowDataPacket & { basis: string | object })[]>(
      'SELECT transition_id,basis FROM family_transition_authorization ORDER BY transition_id',
    );
    const decisionEvidence = transitionAuthorization.map((row) => ({
      transition_id: row.transition_id, basis: typeof row.basis === 'string' ? JSON.parse(row.basis) as unknown : row.basis,
    }));
    const [events] = await db.query<RowDataPacket[]>('SELECT * FROM identity_event ORDER BY id');
    const governance: Record<string, unknown[]> = {};
    for (const [name, order] of governanceTables) {
      const [rows] = await db.query<RowDataPacket[]>(`SELECT * FROM governance_${name} ORDER BY ${order}`);
      governance[name] = rows;
    }
    // Document contents are not exported; their digest identifies them.
    const activities: Record<string, unknown[]> = {};
    for (const [name, query] of activityRecords) {
      const [rows] = await db.query<RowDataPacket[]>(query);
      activities[name] = rows;
    }
    const [configuration] = await db.query<RowDataPacket[]>(
      'SELECT * FROM configuration_value ORDER BY organisation_id,parameter,version');
    return { version: 1, activities, configuration, governance, base, persons, accounts, memberships, families, links, authorities, grants, requests, transitions, requestRepresentation, decisionEvidence, events };
  });
}
