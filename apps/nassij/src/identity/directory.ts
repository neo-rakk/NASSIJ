import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { transaction } from '../../../../packages/shared/src/database.ts';
import type { AssociationConfig } from '../config.ts';
import { journalIdentity, requireSecurityContext } from './context.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import { individualActor, liveGrants } from './access.ts';
import { identityIndex } from './civil.ts';

export type DirectoryStatus = 'all' | 'active' | 'ended' | 'non-member';

export type DirectoryItem = {
  id: string;
  name: string;
  membershipStatus: 'active' | 'ended' | 'none';
  effectiveFrom: string | null;
  endedAt: string | null;
  hasAccount: boolean;
  documentsCount: number | null;
};

export type DuplicateVerdict = {
  personAId: string;
  personAName: string;
  personBId: string;
  personBName: string;
  verdict: 'same' | 'distinct';
  reference: string;
  decidedAt: string;
};

export type MemberDossier = {
  canReadRegistration: boolean;
  person: {
    id: string;
    name: string;
    birthDate: string | null;
    hasAccount: boolean;
    accountDisabled: boolean;
  };
  memberships: { id: string; effectiveFrom: string; endedAt: string | null; reference: string }[];
  applications: { id: string; offerTitle: string; state: string; submittedAt: string; decisionReference: string | null }[];
  documents: {
    id: string;
    applicationId: string;
    code: string;
    mime: string;
    size: number;
    sha256: string;
    uploadedAt: string;
    purgedAt: string | null;
  }[];
  verdicts: {
    otherId: string;
    otherName: string;
    verdict: 'same' | 'distinct';
    reference: string;
    decidedAt: string;
  }[];
  suspected: { otherId: string; otherName: string; otherBirthDate: string | null }[];
};

const searchQuery = z.object({
  q: z.string().trim().max(100).optional(),
  status: z.enum(['all', 'active', 'ended', 'non-member']).optional(),
  page: z.coerce.number().int().min(1).max(1000).optional(),
});

async function directoryAccess(pool: Pool | PoolConnection, session: string | undefined) {
  const actor = await individualActor(pool, session);
  const grants = await liveGrants(pool, actor.personId);
  const allowed = (permission: string) => grants.some((grant) => grant.permission === permission && grant.family_id === null && grant.organ_id === null);
  const canRead = allowed('members.read') || allowed('membership.manage') || allowed('people.manage');
  if (!canRead) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
  const [orgs] = await pool.query<(RowDataPacket & { id: string })[]>('SELECT id FROM organisation LIMIT 1');
  if (!orgs[0]) throw new RequestError(404, 'NOT_FOUND');
  return { accountId: actor.accountId, organisationId: orgs[0].id, people: allowed('people.manage'),
    membership: allowed('membership.manage'), registration: allowed('registration.decide') };
}

export async function searchMembers(pool: Pool, session: string | undefined, rawQuery: unknown) {
  const access = await directoryAccess(pool, session);
  const parsed = searchQuery.safeParse(rawQuery);
  if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
  const q = parsed.data.q ?? '';
  const status: DirectoryStatus = parsed.data.status ?? 'all';
  const page = parsed.data.page ?? 1;
  const pageSize = 50;
  const offset = (page - 1) * pageSize;

  const where: string[] = ['p.organisation_id=?'];
  const params: (string | number)[] = [access.organisationId];
  // The existing register-only right never granted access to non-members.
  if (!access.people && !access.membership) where.push('EXISTS (SELECT 1 FROM identity_membership m WHERE m.person_id=p.id)');
  if (q) {
    where.push('p.name LIKE ?');
    params.push('%' + q.replace(/[%_\\]/g, '\\$&') + '%');
  }
  if (status === 'active') {
    where.push('EXISTS (SELECT 1 FROM identity_membership m WHERE m.person_id=p.id AND m.ended_at IS NULL)');
  } else if (status === 'ended') {
    where.push(
      'NOT EXISTS (SELECT 1 FROM identity_membership m WHERE m.person_id=p.id AND m.ended_at IS NULL)' +
      ' AND EXISTS (SELECT 1 FROM identity_membership m WHERE m.person_id=p.id AND m.ended_at IS NOT NULL)',
    );
  } else if (status === 'non-member') {
    where.push('NOT EXISTS (SELECT 1 FROM identity_membership m WHERE m.person_id=p.id)');
  }

  const [rows] = await pool.query<(RowDataPacket & {
    id: string;
    name: string;
    active_from: string | null;
    last_from: string | null;
    last_ended: string | null;
    has_account: number;
    docs_count: number;
  })[]>(
    `SELECT p.id, p.name,
       (SELECT MAX(m.effective_from) FROM identity_membership m WHERE m.person_id=p.id AND m.ended_at IS NULL) AS active_from,
       (SELECT MAX(m.effective_from) FROM identity_membership m WHERE m.person_id=p.id) AS last_from,
       (SELECT MAX(m.ended_at) FROM identity_membership m WHERE m.person_id=p.id AND m.ended_at IS NOT NULL) AS last_ended,
       EXISTS(SELECT 1 FROM account_person ap WHERE ap.person_id=p.id) AS has_account,
       (SELECT COUNT(*) FROM registration_document d
         JOIN registration_application a ON a.id=d.application_id
         WHERE a.person_id=p.id AND d.purged_at IS NULL) AS docs_count
     FROM identity_person p
     WHERE ${where.join(' AND ')}
     ORDER BY active_from IS NULL, p.name, p.id
     LIMIT ? OFFSET ?`,
    [...params, pageSize, offset],
  );

  const items: DirectoryItem[] = rows.map((row) => ({
    id: row.id,
    name: row.name,
    membershipStatus: row.active_from ? 'active' : row.last_ended ? 'ended' : 'none',
    effectiveFrom: row.active_from ? String(row.active_from).slice(0, 10) : row.last_from ? String(row.last_from).slice(0, 10) : null,
    endedAt: row.active_from ? null : row.last_ended ? String(row.last_ended).slice(0, 10) : null,
    hasAccount: access.people && Boolean(row.has_account),
    documentsCount: access.people && access.registration ? Number(row.docs_count) : null,
  }));
  const [counts] = await pool.query<(RowDataPacket & { total: number })[]>(
    `SELECT COUNT(*) AS total FROM identity_person p WHERE ${where.join(' AND ')}`, params);
  const total = Number(counts[0]?.total ?? 0);
  return { items, total, page, pageSize, q, status, canOpenDossier: access.people };
}

export async function listDuplicateVerdicts(pool: Pool, organisationId: string): Promise<DuplicateVerdict[]> {
  const [rows] = await pool.query<(RowDataPacket & {
    person_a: string; name_a: string; person_b: string; name_b: string;
    verdict: 'same' | 'distinct'; reference: string; decided_at: string;
  })[]>(
    `SELECT m.person_a, a.name AS name_a, m.person_b, b.name AS name_b, m.verdict, m.reference, m.decided_at
     FROM identity_match m
     JOIN identity_person a ON a.id=m.person_a
     JOIN identity_person b ON b.id=m.person_b
     WHERE a.organisation_id=?
     ORDER BY m.decided_at DESC LIMIT 50`,
    [organisationId],
  );
  return rows.map((row) => ({
    personAId: row.person_a,
    personAName: row.name_a,
    personBId: row.person_b,
    personBName: row.name_b,
    verdict: row.verdict,
    reference: row.reference,
    decidedAt: String(row.decided_at).slice(0, 10),
  }));
}

export async function memberDossier(pool: Pool, config: AssociationConfig, session: string | undefined, personId: string): Promise<MemberDossier> {
  return transaction(pool, async (db) => {
    const context = await requireSecurityContext(db, config);
    const access = await directoryAccess(db, session);
    if (!access.people) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    const validId = z.uuid().safeParse(personId);
    if (!validId.success) throw new RequestError(404, 'NOT_FOUND');

    const [people] = await db.query<(RowDataPacket & {
      id: string; name: string; birth_date: string | null; has_account: number; account_disabled: number;
    })[]>(
      `SELECT p.id, p.name, c.birth_date,
         EXISTS(SELECT 1 FROM account_person ap WHERE ap.person_id=p.id) AS has_account,
         EXISTS(SELECT 1 FROM account_person ap JOIN account a ON a.id=ap.account_id
           WHERE ap.person_id=p.id AND a.enabled=FALSE) AS account_disabled
       FROM identity_person p
       LEFT JOIN person_civil c ON c.person_id=p.id
       WHERE p.id=? AND p.organisation_id=?`,
      [validId.data, access.organisationId],
    );
    const person = people[0];
    if (!person) throw new RequestError(404, 'NOT_FOUND');

    const [memberships] = await db.query<(RowDataPacket & {
      id: string; effective_from: string; ended_at: string | null; reference: string;
    })[]>(
      `SELECT id, effective_from, ended_at, reference FROM identity_membership
       WHERE person_id=? ORDER BY effective_from DESC`,
      [person.id],
    );

    const [applications] = access.registration ? await db.query<(RowDataPacket & {
      id: string; offer_title: string; state: string; submitted_at: string; decision_reference: string | null;
    })[]>(
      `SELECT a.id, o.title_fr AS offer_title, a.state, a.submitted_at, a.decision_reference
       FROM registration_application a
       JOIN activity_offer o ON o.id=a.offer_id
       WHERE a.person_id=? ORDER BY a.submitted_at DESC`,
      [person.id],
    ) : [[]];

    const [documents] = access.registration ? await db.query<(RowDataPacket & {
      id: string; application_id: string; code: string; mime: string; size: number;
      sha256: string; uploaded_at: string; purged_at: string | null;
    })[]>(
      `SELECT d.id, d.application_id, d.code, d.mime, d.size, d.sha256, d.uploaded_at, d.purged_at
       FROM registration_document d
       JOIN registration_application a ON a.id=d.application_id
       WHERE a.person_id=? ORDER BY d.uploaded_at DESC`,
      [person.id],
    ) : [[]];

    const [verdicts] = await db.query<(RowDataPacket & {
      other_id: string; other_name: string; verdict: 'same' | 'distinct'; reference: string; decided_at: string;
    })[]>(
      `SELECT CASE WHEN m.person_a=? THEN m.person_b ELSE m.person_a END AS other_id,
              CASE WHEN m.person_a=? THEN b.name ELSE a.name END AS other_name,
              m.verdict, m.reference, m.decided_at
       FROM identity_match m
       JOIN identity_person a ON a.id=m.person_a
       JOIN identity_person b ON b.id=m.person_b
       WHERE m.person_a=? OR m.person_b=?
       ORDER BY m.decided_at DESC`,
      [person.id, person.id, person.id, person.id],
    );

    const index = await identityIndex(db, access.organisationId);
    const suspected = index.suspected
      .filter((pair) => pair.first.id === person.id || pair.second.id === person.id)
      .map((pair) => {
        const other = pair.first.id === person.id ? pair.second : pair.first;
        return { otherId: other.id, otherName: other.name, otherBirthDate: other.birthDate };
      });

    await journalIdentity(db, context, { actor: access.accountId, action: 'identity.dossier-read', subject: person.id });
    return {
      canReadRegistration: access.registration,
      person: {
        id: person.id,
        name: person.name,
        birthDate: access.people && person.birth_date ? String(person.birth_date).slice(0, 10) : null,
        hasAccount: Boolean(person.has_account),
        accountDisabled: Boolean(person.account_disabled),
      },
      memberships: memberships.map((m) => ({
        id: m.id,
        effectiveFrom: String(m.effective_from).slice(0, 10),
        endedAt: m.ended_at ? String(m.ended_at).slice(0, 10) : null,
        reference: m.reference,
      })),
      applications: applications.map((a) => ({
        id: a.id,
        offerTitle: a.offer_title,
        state: a.state,
        submittedAt: String(a.submitted_at).slice(0, 10),
        decisionReference: a.decision_reference,
      })),
      documents: documents.map((d) => ({
        id: d.id,
        applicationId: d.application_id,
        code: d.code,
        mime: d.mime,
        size: Number(d.size),
        sha256: d.sha256,
        uploadedAt: String(d.uploaded_at).slice(0, 10),
        purgedAt: d.purged_at ? String(d.purged_at).slice(0, 10) : null,
      })),
      verdicts: verdicts.map((v) => ({
        otherId: v.other_id,
        otherName: v.other_name,
        verdict: v.verdict,
        reference: v.reference,
        decidedAt: String(v.decided_at).slice(0, 10),
      })),
      suspected,
    };
  });
}
