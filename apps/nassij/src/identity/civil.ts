// Civil identity used by decision rules: date of birth, majority and detection of probable duplicates.
import type { RowDataPacket } from 'mysql2/promise';
import type { Database } from './access.ts';

// Civil code (ordinance 75-58), article 40: full civil capacity at nineteen. To be confirmed by the legal review.
export const civilMajority = 19;

export function ageOn(birthDate: string, day: string) {
  const age = Number(day.slice(0, 4)) - Number(birthDate.slice(0, 4));
  return day.slice(5) < birthDate.slice(5) ? age - 1 : age;
}

// Same person written differently: case, accents, spacing, order of the names and common Arabic letter variants.
export const nameKey = (name: string) => name.normalize('NFKD').replace(/\p{M}|ـ/gu, '').replace(/ٱ/g, 'ا').replace(/ة/g, 'ه')
  .replace(/ى/g, 'ي').toLocaleLowerCase('fr').split(/[^\p{L}\p{N}]+/u).filter(Boolean).sort().join(' ');

export type PersonRecord = { id: string; name: string; birthDate: string | null };
export type Suspicion = { first: PersonRecord; second: PersonRecord };
const pairKey = (first: string, second: string) => first < second ? first + '|' + second : second + '|' + first;

// What is known about records that may describe one person. Nothing is merged: a verdict is a human decision.
export async function identityIndex(db: Database, organisation: string) {
  const [rows] = await db.execute<(RowDataPacket & { id: string; name: string; birth_date: string | null })[]>(
    `SELECT p.id,p.name,c.birth_date FROM identity_person p LEFT JOIN person_civil c ON c.person_id=p.id
     WHERE p.organisation_id=? ORDER BY p.name,p.id`, [organisation]);
  const [verdicts] = await db.execute<(RowDataPacket & { person_a: string; person_b: string; verdict: 'same' | 'distinct' })[]>(
    `SELECT m.person_a,m.person_b,m.verdict FROM identity_match m JOIN identity_person p ON p.id=m.person_a
     WHERE p.organisation_id=?`, [organisation]);
  const [numbers] = await db.execute<(RowDataPacket & { person_id: string })[]>(
    `SELECT n.person_id FROM identity_nin n JOIN identity_person p ON p.id=n.person_id
     WHERE p.organisation_id=? AND n.state='verified'`, [organisation]);
  const [collisions] = await db.execute<(RowDataPacket & { person_a: string; person_b: string })[]>(
    `SELECT c.person_a,c.person_b FROM identity_collision c JOIN identity_person p ON p.id=c.person_a
     WHERE p.organisation_id=?`, [organisation]);
  // Two verified numbers are unique, hence different people: a shared name no longer suggests anything.
  const verified = new Set(numbers.map((row) => row.person_id));
  const persons = rows.map((row) => ({ id: row.id, name: row.name, birthDate: row.birth_date }));
  const decided = new Map(verdicts.map((row) => [pairKey(row.person_a, row.person_b), row.verdict]));
  const byName = new Map<string, PersonRecord[]>();
  for (const person of persons) byName.set(nameKey(person.name), [...byName.get(nameKey(person.name)) ?? [], person]);

  const links = new Map<string, string[]>();
  const link = (first: string, second: string) => {
    links.set(first, [...links.get(first) ?? [], second]);
    links.set(second, [...links.get(second) ?? [], first]);
  };
  for (const row of verdicts) if (row.verdict === 'same') link(row.person_a, row.person_b);
  const suspected: Suspicion[] = [];
  const byId = new Map(persons.map((person) => [person.id, person]));
  const seen = new Set<string>();
  const suspect = (first: PersonRecord, second: PersonRecord) => {
    const key = pairKey(first.id, second.id);
    if (decided.has(key) || seen.has(key)) return;
    seen.add(key);
    suspected.push({ first, second });
    link(first.id, second.id);
  };
  // The same number declared for two records: a private matter for whoever keeps the records.
  for (const row of collisions) suspect(byId.get(row.person_a)!, byId.get(row.person_b)!);
  for (const group of byName.values()) {
    group.forEach((first, index) => group.slice(index + 1).forEach((second) => {
      const compatible = !first.birthDate || !second.birthDate || first.birthDate === second.birthDate;
      if (compatible && !(verified.has(first.id) && verified.has(second.id))) suspect(first, second);
    }));
  }

  // The records to treat as one person with these: confirmed duplicates and those nobody has yet told apart.
  const expand = (ids: readonly string[]) => {
    const found = new Set(ids);
    for (const id of found) for (const other of links.get(id) ?? []) found.add(other);
    return found;
  };
  // Records that resemble a name, typed for a person who has no record yet.
  const resembling = (name: string, birthDate?: string) => (byName.get(nameKey(name)) ?? [])
    .filter((person) => !birthDate || !person.birthDate || person.birthDate === birthDate).map((person) => person.id);
  const verdictOf = (first: string, second: string) => decided.get(pairKey(first, second));
  // Confirmed duplicates only, followed from record to record.
  const sameAs = (id: string, ignored?: [string, string]) => {
    const found = new Set([id]);
    for (const current of found) {
      for (const row of verdicts) {
        if (row.verdict !== 'same' || ignored && pairKey(row.person_a, row.person_b) === pairKey(...ignored)) continue;
        if (row.person_a === current) found.add(row.person_b);
        if (row.person_b === current) found.add(row.person_a);
      }
    }
    return found;
  };
  // A verdict may not contradict the others through a chain of records.
  const contradicts = (first: string, second: string, verdict: 'same' | 'distinct') => {
    if (verdict === 'distinct') return sameAs(first, [first, second]).has(second);
    const merged = new Set([...sameAs(first, [first, second]), ...sameAs(second, [first, second])]);
    // The whole group would be one person: two verified numbers, or two records told apart, cannot be in it.
    return incoherent(merged, pairKey(first, second));
  };
  const incoherent = (group: Set<string>, ignored?: string) => [...group].filter((id) => verified.has(id)).length > 1 ||
    verdicts.some((row) => row.verdict === 'distinct' && pairKey(row.person_a, row.person_b) !== ignored &&
      group.has(row.person_a) && group.has(row.person_b));
  return { expand, resembling, verdictOf, contradicts, sameAs, incoherent, suspected, persons };
}

// Every record that concerns the actor: their own, those they represent or pay for, and all records linked to these.
// One rule for conflicts of interest, shared by activities and finance.
export async function interestSet(
  db: Database, organisation: string, actor: string, { circle = false }: { circle?: boolean } = {},
) {
  return (await interests(db, organisation, actor, circle)).ids;
}

// The index is returned too: a caller that also matches by name reads the persons once. The wider circle serves money
// decisions only: who represents or pays the actor, and their household, count as well. It never opens a record.
export async function interests(db: Database, organisation: string, actor: string, circle: boolean) {
  const index = await identityIndex(db, organisation);
  const own = [...index.expand([actor])];
  const marks = own.map(() => '?').join();
  const live = `kind IN ('represent','pay') AND revoked_at IS NULL AND starts_at<=UTC_TIMESTAMP(3)
    AND ends_at>UTC_TIMESTAMP(3)`;
  const wider = circle ? ` UNION SELECT agent_id FROM family_authority WHERE person_id IN (${marks}) AND ${live}
    UNION SELECT other.person_id FROM family_link mine JOIN family_link other ON other.family_id=mine.family_id
    WHERE mine.person_id IN (${marks}) AND mine.ended_at IS NULL AND other.ended_at IS NULL` : '';
  const [rows] = await db.execute<(RowDataPacket & { person_id: string })[]>(
    `SELECT person_id FROM family_authority WHERE agent_id IN (${marks}) AND ${live}${wider}`,
    circle ? [...own, ...own, ...own] : own);
  return { index, ids: index.expand([...own, ...rows.map((row) => row.person_id)]) };
}

// Why an admission of this person cannot become final, if it cannot. Confirmed duplicates are followed: a contradiction
// or a number still in dispute anywhere in the group counts. A written reference lifts none of these.
export async function admissionBlock(db: Database, organisation: string, person: string) {
  const index = await identityIndex(db, organisation);
  const group = index.sameAs(person);
  if (index.incoherent(group)) return 'VERDICT_CONTRADICTION' as const;
  const [numbers] = await db.execute<(RowDataPacket & { person_id: string; state: string })[]>(
    `SELECT n.person_id,n.state FROM identity_nin n JOIN identity_person p ON p.id=n.person_id WHERE p.organisation_id=?`,
    [organisation]);
  // A disputed duplicate of a record whose number is verified is settled by that record.
  const settled = numbers.some((row) => group.has(row.person_id) && row.state === 'verified');
  const disputed = !settled && numbers.some((row) => group.has(row.person_id) && row.state === 'contested');
  const [collisions] = await db.execute<(RowDataPacket & { person_a: string; person_b: string })[]>(
    'SELECT person_a,person_b FROM identity_collision');
  const open = collisions.some((row) => (group.has(row.person_a) || group.has(row.person_b)) &&
    index.verdictOf(row.person_a, row.person_b) === undefined);
  return disputed || open ? 'NIN_COLLISION_UNRESOLVED' as const : undefined;
}

// Whether some of these records may be one person counted twice: confirmed duplicates, or a shared number that nobody
// has settled. Records that merely share a name are not concerned.
export async function countedTwice(db: Database, organisation: string, persons: readonly string[]) {
  const index = await identityIndex(db, organisation);
  const listed = new Set(persons);
  if (persons.some((person) => [...index.sameAs(person)].some((other) => other !== person && listed.has(other)))) {
    return true;
  }
  const [collisions] = await db.execute<(RowDataPacket & { person_a: string; person_b: string })[]>(
    'SELECT person_a,person_b FROM identity_collision');
  return collisions.some((row) => listed.has(row.person_a) && listed.has(row.person_b) &&
    index.verdictOf(row.person_a, row.person_b) === undefined);
}
