import type { Pool, RowDataPacket } from 'mysql2/promise';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import { collectBaseRecords } from '../records.ts';
import { individualActor, reference, requireGrant } from './access.ts';

const governanceTables = [
  ['framework', 'organisation_id,version'], ['organ', 'id'], ['member', 'id'], ['office', 'id'],
  ['office_grant', 'office_id,grant_id'], ['meeting', 'id'], ['elector', 'meeting_id,person_id'], ['resolution', 'id'],
  ['minutes', 'meeting_id,version'], ['obligation', 'id'], ['handover', 'office_id'],
  ['dependency', 'office_id,subject_type,subject_id'], ['evidence', 'id'], ['dossier', 'meeting_id,minutes_version'], ['invalidation', 'resolution_id'],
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
    return { version: 1, governance, base, persons, accounts, memberships, families, links, authorities, grants, requests, transitions, requestRepresentation, decisionEvidence, events };
  });
}
