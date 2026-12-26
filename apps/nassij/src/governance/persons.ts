// One person is never counted twice, even under several records. This counts them; refusing a convocation, a vote or a
// new attribution rests on countedTwice and admissionBlock. Nothing already recorded is changed or withdrawn.
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { identityIndex } from '../identity/civil.ts';

export async function personRecords(db: PoolConnection, organisation: string) {
  const index = await identityIndex(db, organisation);
  const [collisions] = await db.execute<(RowDataPacket & { person_a: string; person_b: string })[]>(
    'SELECT person_a,person_b FROM identity_collision');
  const unsettled = collisions.filter((row) => index.verdictOf(row.person_a, row.person_b) === undefined);
  // One key per person: confirmed duplicates, and records sharing a number that nobody has settled.
  const key = (record: string) => {
    const group = index.sameAs(record);
    for (const id of group) {
      for (const row of unsettled) {
        const other = row.person_a === id ? row.person_b : row.person_b === id ? row.person_a : undefined;
        if (other) for (const same of index.sameAs(other)) group.add(same);
      }
    }
    return [...group].sort()[0]!;
  };
  // The actor's own records, confirmed or not: nobody attributes a function to themselves through a second record.
  const concerns = (record: string, actor: string) => index.expand([record]).has(actor);
  return { key, concerns };
}
export type PersonRecords = Awaited<ReturnType<typeof personRecords>>;
