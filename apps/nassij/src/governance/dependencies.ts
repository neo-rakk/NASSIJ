// N2-15 — what rests on a mandate that was never verified waits for a human look before it is relied on again.
// N2-16 — that look requires authority over every organ concerned, and no interest in the matter.
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import { familyScopes, hasFamilyConflict } from '../identity/representation.ts';
import { identityIndex } from '../identity/civil.ts';

export type DependencyType = 'office' | 'resolution' | 'act' | 'family-transition';

// A decision also waits for the acts recorded on it or on its meeting (convocation, votes, minutes). A mandate has its
// own dependency line and a full verification on its date: its recording is not asked twice.
export async function assertReviewed(db: PoolConnection, type: DependencyType, subject: string) {
  const resolution = type === 'resolution' ? subject : null;
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT d.office_id FROM governance_dependency d
     LEFT JOIN governance_evidence v ON d.subject_type='act' AND v.id=CAST(d.subject_id AS UNSIGNED)
     WHERE (d.finding IS NULL OR d.finding='contested') AND (d.subject_type=? AND d.subject_id=?
       OR v.subject_id IN (?,(SELECT r.meeting_id FROM governance_resolution r WHERE r.id=?))) LIMIT 1`,
    [type, subject, resolution, resolution],
  );
  if (rows.length) throw new RequestError(409, 'DEPENDENCY_REVIEW_REQUIRED');
}

export type Perimeter = {
  // Organs whose authority is required; null stands for the whole organisation.
  organs: (string | null)[];
  // People and accounts whose own matter this is.
  persons: string[];
  accounts: string[];
  family?: { person: string; from_family_id: string | null; to_family_id: string | null; scopes: string[] };
};

type Source = { organ_id: string; person_id: string };
type Row = RowDataPacket & Record<string, string | null>;
const tallies = (value: unknown): string[] => {
  const list: unknown = typeof value === 'string' ? JSON.parse(value) : value;
  return Array.isArray(list) ? list.map((item: { personId?: string }) => String(item.personId)) : [];
};

async function first(db: PoolConnection, sql: string, values: string[]) {
  const [rows] = await db.execute<Row[]>(sql, values);
  return rows[0];
}

async function resolutionPerimeter(db: PoolConnection, organisation: string, id: string) {
  const found = await first(db,
    `SELECT m.id AS meeting,m.organ_id,r.target_organ_id,r.tallies FROM governance_resolution r
     JOIN governance_meeting m ON m.id=r.meeting_id JOIN governance_organ o ON o.id=m.organ_id
     WHERE r.id=? AND o.organisation_id=?`, [id, organisation]);
  if (!found) return undefined;
  const [present] = await db.execute<Row[]>(
    "SELECT person_id FROM governance_elector WHERE meeting_id=? AND attendance IN ('present','represented')",
    [found['meeting']!],
  );
  return {
    organs: [found['organ_id']!, ...found['target_organ_id'] ? [found['target_organ_id']] : []],
    persons: [...present.map((row) => row['person_id']!), ...tallies(found['tallies'])],
    accounts: [],
  };
}

async function officePerimeter(db: PoolConnection, organisation: string, id: string) {
  const found = await first(db,
    `SELECT f.organ_id,f.person_id FROM governance_office f JOIN governance_organ o ON o.id=f.organ_id
     WHERE f.id=? AND o.organisation_id=?`, [id, organisation]);
  return found && { organs: [found['organ_id']!], persons: [found['person_id']!], accounts: [] };
}

// The object of an act says whose it is; an object that belongs to no organ is the organisation's.
async function actPerimeter(db: PoolConnection, organisation: string, id: string): Promise<Perimeter | undefined> {
  const act = await first(db,
    'SELECT subject_id,account_id FROM governance_evidence WHERE id=? AND organisation_id=?', [id, organisation]);
  if (!act) return undefined;
  const subject = act['subject_id']!;
  const accounts = act['account_id'] ? [act['account_id']] : [];
  const found = await officePerimeter(db, organisation, subject) ?? await resolutionPerimeter(db, organisation, subject);
  if (found) return { ...found, accounts };
  const owner = await first(db,
    `SELECT id AS organ_id,NULL AS person_id FROM governance_organ WHERE id=?
     UNION SELECT organ_id,NULL FROM governance_meeting WHERE id=?
     UNION SELECT organ_id,NULL FROM governance_obligation WHERE id=?
     UNION SELECT organ_id,person_id FROM governance_member WHERE id=? LIMIT 1`,
    [subject, subject, subject, subject]);
  return { organs: [owner?.['organ_id'] ?? null], persons: owner?.['person_id'] ? [owner['person_id']] : [], accounts };
}

async function familyPerimeter(db: PoolConnection, organisation: string, id: string): Promise<Perimeter | undefined> {
  const found = await first(db,
    `SELECT r.person_id,r.submitted_by,r.decided_by,r.from_family_id,r.to_family_id,t.account_id
     FROM family_transition t JOIN family_request r ON r.id=t.request_id
     JOIN identity_person p ON p.id=r.person_id WHERE t.id=? AND p.organisation_id=?`, [id, organisation]);
  if (!found) return undefined;
  const scope = { from_family_id: found['from_family_id'] ?? null, to_family_id: found['to_family_id'] ?? null };
  return {
    organs: [],
    persons: [found['person_id'], found['submitted_by'], found['decided_by']].filter((item): item is string => Boolean(item)),
    accounts: [found['account_id']!],
    family: { person: found['person_id']!, ...scope, scopes: familyScopes(scope) },
  };
}

const perimeters = { office: officePerimeter, resolution: resolutionPerimeter, act: actPerimeter,
  'family-transition': familyPerimeter } satisfies Record<DependencyType,
    (db: PoolConnection, organisation: string, id: string) => Promise<Perimeter | undefined>>;

// The source mandate's organ is always part of the perimeter, and its holder always interested.
export async function dependencyPerimeter(
  db: PoolConnection, organisation: string, source: Source, type: DependencyType, id: string,
): Promise<Perimeter> {
  const found: Perimeter | undefined = await perimeters[type](db, organisation, id);
  if (!found) throw new RequestError(404, 'NOT_FOUND');
  return { ...found, organs: [...new Set([source.organ_id, ...found.organs])],
    persons: [...new Set([source.person_id, ...found.persons])] };
}

export async function interested(db: PoolConnection, perimeter: Perimeter, actor: { personId: string; accountId: string }) {
  const [organisations] = await db.execute<(RowDataPacket & { organisation_id: string })[]>(
    'SELECT organisation_id FROM identity_person WHERE id=?', [actor.personId]);
  const own = (await identityIndex(db, organisations[0]!.organisation_id)).expand([actor.personId]);
  if (perimeter.persons.some((person) => own.has(person)) || perimeter.accounts.includes(actor.accountId)) return true;
  if (perimeter.family) {
    for (const record of own) {
      if (await hasFamilyConflict(db, perimeter.family.person, record, perimeter.family)) return true;
    }
  }
  return false;
}
