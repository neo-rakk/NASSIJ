// N4-01. Nobody decides on money that concerns them: their own records, their household, the people they represent or
// pay for, and those who represent or pay for them.
import type { RowDataPacket } from 'mysql2/promise';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import { identityIndex, nameKey } from '../identity/civil.ts';
import type { Operation } from './ledger.ts';

const live = `a.kind IN ('represent','pay') AND a.starts_at<=UTC_TIMESTAMP(3) AND a.ends_at>UTC_TIMESTAMP(3)
  AND a.revoked_at IS NULL`;

async function concernedPersons(operation: Operation) {
  const self = operation.personId;
  const [rows] = await operation.db.execute<(RowDataPacket & { id: string })[]>(
    `SELECT p.id FROM identity_person p WHERE p.id=?
       OR p.id IN (SELECT a.person_id FROM family_authority a WHERE a.agent_id=? AND ${live})
       OR p.id IN (SELECT a.agent_id FROM family_authority a WHERE a.person_id=? AND ${live})
       OR p.id IN (SELECT other.person_id FROM family_link mine JOIN family_link other ON other.family_id=mine.family_id
         WHERE mine.person_id=? AND mine.ended_at IS NULL AND other.ended_at IS NULL)`, [self, self, self, self]);
  // Records nobody has told apart count as the same person, so a duplicate is no way around.
  const index = await identityIndex(operation.db, operation.context.organisationId);
  const ids = index.expand(rows.map((row) => row.id));
  return { ids, keys: new Set(index.persons.filter((person) => ids.has(person.id)).map((person) => nameKey(person.name))) };
}

// Persons are matched by record; a free-text payer or payee is also matched by name, so typing a name is no bypass.
export async function assertDisinterested(
  operation: Operation, persons: readonly (string | null)[], names: readonly string[] = [],
) {
  const { ids, keys } = await concernedPersons(operation);
  if (persons.some((person) => person !== null && ids.has(person)) || names.some((name) => keys.has(nameKey(name)))) {
    throw new RequestError(403, 'DECIDER_CONFLICT');
  }
}

export function assertSecondPerson(operation: Operation, ...accounts: (string | null)[]) {
  if (accounts.includes(operation.accountId)) throw new RequestError(403, 'DECIDER_CONFLICT');
}
