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
  for (const group of byName.values()) {
    group.forEach((first, index) => group.slice(index + 1).forEach((second) => {
      const compatible = !first.birthDate || !second.birthDate || first.birthDate === second.birthDate;
      if (!compatible || decided.has(pairKey(first.id, second.id))) return;
      suspected.push({ first, second });
      link(first.id, second.id);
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
  return { expand, resembling, verdictOf, suspected, persons };
}
