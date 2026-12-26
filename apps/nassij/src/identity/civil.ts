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

// Existing records that may be the same person. A name alone never merges anything: a person decides.
export async function similarPersons(db: Database, organisation: string, name: string, birthDate?: string) {
  const [rows] = await db.execute<(RowDataPacket & { id: string; name: string; birth_date: string | null })[]>(
    `SELECT p.id,p.name,c.birth_date FROM identity_person p LEFT JOIN person_civil c ON c.person_id=p.id
     WHERE p.organisation_id=?`, [organisation]);
  const key = nameKey(name);
  return rows.filter((row) => nameKey(row.name) === key && (!birthDate || !row.birth_date || row.birth_date === birthDate))
    .map((row) => row.id);
}
