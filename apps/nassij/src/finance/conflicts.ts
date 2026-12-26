// N4-01. Nobody decides on money that concerns them: their own records, their household, the people they represent or
// pay for, and those who represent or pay for them.
import type { RowDataPacket } from 'mysql2/promise';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import { identityIndex, interests, nameKey } from '../identity/civil.ts';
import type { Operation } from './ledger.ts';

const marks = (values: readonly unknown[]) => values.map(() => '?').join();

async function concernedPersons(operation: Operation) {
  const { index, ids } = await interests(operation.db, operation.context.organisationId, operation.personId, true);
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

// Two accounts are two people only if their records are: a second account of one person validates nothing.
export async function assertSecondPerson(operation: Operation, ...accounts: (string | null)[]) {
  const others = accounts.filter((account) => account !== null);
  if (others.includes(operation.accountId)) throw new RequestError(403, 'DECIDER_CONFLICT');
  if (!others.length) return;
  const [rows] = await operation.db.execute<(RowDataPacket & { person_id: string })[]>(
    `SELECT person_id FROM account_person WHERE account_id IN (${marks(others)})`, others);
  const self = (await identityIndex(operation.db, operation.context.organisationId)).expand([operation.personId]);
  if (rows.some((row) => self.has(row.person_id))) throw new RequestError(403, 'DECIDER_CONFLICT');
}
