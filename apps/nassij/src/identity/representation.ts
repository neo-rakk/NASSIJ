import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { Database } from './access.ts';
import { civilMajority } from './civil.ts';

type FamilyScope = { from_family_id: string | null; to_family_id: string | null };
type Representation = { id: string; family_id: string; kind: 'represent' | 'pay' | 'consult' };
// Representation and consultation recorded during minority lapse at majority; those recorded afterwards stand on their
// own proof. Payment responsibility is a separate matter and is not ended by age.
const lapsed = `EXISTS (SELECT 1 FROM person_civil c WHERE c.person_id=a.person_id AND a.kind IN ('represent','consult')
  AND c.birth_date<=DATE(UTC_TIMESTAMP()+INTERVAL 1 HOUR)-INTERVAL ${civilMajority} YEAR AND a.starts_at<c.birth_date+INTERVAL ${civilMajority} YEAR)`;
const active = 'a.starts_at<=UTC_TIMESTAMP(3) AND a.ends_at>UTC_TIMESTAMP(3) AND a.revoked_at IS NULL AND NOT ' + lapsed;

export function familyScopes(row: FamilyScope) {
  return [...new Set([row.from_family_id, row.to_family_id].filter((value): value is string => value !== null))].sort();
}

async function currentAuthorities(db: Database, person: string, agent: string) {
  const [rows] = await db.execute<(RowDataPacket & Representation)[]>(
    `SELECT a.id,a.family_id,a.kind FROM family_authority a WHERE a.person_id=? AND a.agent_id=?
      AND ${active} ORDER BY a.id`, [person, agent],
  );
  return rows;
}

export async function hasFamilyConflict(db: Database, person: string, agent: string, scope: FamilyScope) {
  const affected = familyScopes(scope);
  return (await currentAuthorities(db, person, agent)).some((entry) => entry.kind !== 'consult' && affected.includes(entry.family_id));
}

export async function representationProof(db: Database, person: string, agent: string, scope: FamilyScope) {
  if (agent === person) return [];
  const live = await currentAuthorities(db, person, agent);
  const required = familyScopes(scope);
  const proof = required.map((family) => live.find((row) => row.family_id === family && row.kind === 'represent'));
  if (!required.length || !proof.every((entry) => entry !== undefined)) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
  return proof;
}

export async function recordRepresentation(db: PoolConnection, request: string, proof: readonly Representation[]) {
  for (const entry of proof) {
    await db.execute('INSERT INTO family_request_representation VALUES (?,?,?)', [request, entry.family_id, entry.id]);
  }
}

type FamilyCase = FamilyScope & { id: string; person_id: string; submitted_by: string };

export async function representationStillValid(db: Database, request: FamilyCase) {
  if (request.person_id === request.submitted_by) return true;
  const required = familyScopes(request);
  const [original] = await db.execute<(RowDataPacket & { authority_id: string; family_id: string })[]>(
    'SELECT authority_id,family_id FROM family_request_representation WHERE request_id=?', [request.id],
  );
  if (!required.length || original.length !== required.length) return false;
  const live = await currentAuthorities(db, request.person_id, request.submitted_by);
  return required.every((family) => original.some((prior) =>
    prior.family_id === family && live.some((row) => row.kind === 'represent' && row.id === prior.authority_id &&
      row.family_id === family)));
}

export async function authorisedFamilyMembers(db: Database, agent: string) {
  const [rows] = await db.execute<(RowDataPacket & {
    id: string; name: string; family: string; canRepresent: number; canConsult: number;
  })[]>(
    `SELECT p.id,p.name,f.label AS family,MAX(a.kind='represent') AS canRepresent,MAX(a.kind='consult') AS canConsult
     FROM family_authority a
     JOIN family_link l ON l.active_person=a.person_id AND l.family_id=a.family_id
     JOIN identity_person p ON p.id=l.person_id JOIN identity_family f ON f.id=l.family_id
     WHERE a.agent_id=? AND a.kind IN ('represent','consult') AND ${active}
     GROUP BY p.id,p.name,f.label ORDER BY p.name,p.id`, [agent],
  );
  return rows.map(({ id, name, family, canRepresent, canConsult }) =>
    ({ id, name, family, canRepresent: Boolean(canRepresent), canConsult: Boolean(canConsult) }));
}

// A representation recorded for this person ended or was withdrawn after that instant: a change of family, a
// separation, a replacement or a withdrawal. Whatever rested on it has to be checked again.
export async function representationChangedSince(db: Database, person: string, since: string) {
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT id FROM family_authority WHERE person_id=? AND kind='represent'
     AND (revoked_at>? OR revoked_at IS NULL AND ends_at>? AND ends_at<=UTC_TIMESTAMP(3)) LIMIT 1`, [person, since, since]);
  return rows.length > 0;
}

// Who may currently act for each of these persons, inside the family they are in today.
export async function representativesOf(db: Database, persons: readonly string[]) {
  const found = new Map<string, string[]>();
  if (!persons.length) return found;
  const [rows] = await db.query<(RowDataPacket & { person_id: string; agent_id: string })[]>(
    `SELECT DISTINCT a.person_id,a.agent_id FROM family_authority a
     JOIN family_link l ON l.active_person=a.person_id AND l.family_id=a.family_id
     WHERE a.kind='represent' AND a.person_id IN (?) AND ${active}`, [persons]);
  for (const row of rows) found.set(row.person_id, [...found.get(row.person_id) ?? [], row.agent_id]);
  return found;
}
