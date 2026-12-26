// One view of what concerns an account: its own record and the ones it may act on. It reads the existing records of
// identity, activities and finance and adds none. Each block follows the right held today on that person.
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { myActivities } from '../activities/queries.ts';
import { documentList, json } from '../activities/rules.ts';
import { myAccount } from '../finance/queries.ts';
import { individualActor } from '../identity/access.ts';
import { ageOn, civilMajority } from '../identity/civil.ts';
import { authorisedFamilyMembers } from '../identity/representation.ts';
import { civilToday } from '../profile.ts';

type FileView = {
  id: string; offer: { fr: string; ar: string }; state: string; documents: ReturnType<typeof documentList.parse>;
  pieces: string[]; events: { state: string; message: string | null; at: string }[];
};
type Member = {
  id: string; name: string; self: boolean; represent: boolean; consult: boolean; family: string | null;
  minor: boolean; majorityOn: string | null;
  memberships: { effective_from: string; ended_at: string | null }[]; files: FileView[];
};

// The nineteenth birthday, when representation recorded during minority ends.
function majority(birthDate: string) {
  const date = new Date(birthDate + 'T00:00:00Z');
  date.setUTCFullYear(date.getUTCFullYear() + civilMajority);
  return date.toISOString().slice(0, 10);
}

async function members(pool: Pool, session: string | undefined) {
  return transaction(pool, async (db) => {
    const actor = await individualActor(db, session);
    const linked = await authorisedFamilyMembers(db, actor.personId);
    const people = [{ id: actor.personId, self: true, canRepresent: false, canConsult: true },
      ...linked.filter((item) => item.id !== actor.personId).map((item) => ({ ...item, self: false }))];
    const result: Member[] = [];
    for (const person of people) {
      const [record] = await db.execute<(RowDataPacket & { name: string; birth_date: string | null; family: string | null })[]>(
        `SELECT p.name,c.birth_date,f.label AS family FROM identity_person p
         LEFT JOIN person_civil c ON c.person_id=p.id LEFT JOIN family_link l ON l.active_person=p.id
         LEFT JOIN identity_family f ON f.id=l.family_id WHERE p.id=?`, [person.id]);
      const found = record[0]!;
      const minor = Boolean(found.birth_date) && ageOn(found.birth_date!, civilToday()) < civilMajority;
      const represent = person.canRepresent || person.self && !minor;
      const [memberships] = await db.execute<(RowDataPacket & { effective_from: string; ended_at: string | null })[]>(
        'SELECT effective_from,ended_at FROM identity_membership WHERE person_id=? ORDER BY effective_from DESC', [person.id]);
      const [applications] = await db.execute<(RowDataPacket & {
        id: string; state: string; title_fr: string; title_ar: string; documents: unknown;
      })[]>(
        `SELECT a.id,a.state,o.title_fr,o.title_ar,o.documents FROM registration_application a
         JOIN activity_offer o ON o.id=a.offer_id WHERE a.person_id=? ORDER BY a.submitted_at DESC LIMIT 50`, [person.id]);
      const files: FileView[] = [];
      for (const file of applications) {
        const [events] = await db.execute<(RowDataPacket & { state: string; message: string | null; occurred_at: string })[]>(
          'SELECT state,message,occurred_at FROM registration_event WHERE application_id=? ORDER BY id', [file.id]);
        const [pieces] = await db.execute<(RowDataPacket & { code: string })[]>(
          'SELECT DISTINCT code FROM registration_document WHERE application_id=?', [file.id]);
        files.push({ id: file.id, offer: { fr: file.title_fr, ar: file.title_ar }, state: file.state,
          documents: documentList.parse(json(file.documents)), pieces: pieces.map((piece) => piece.code),
          // Consultation shows where a file stands, not what was written about it.
          events: events.map((event) => ({ state: event.state, message: represent ? event.message : null,
            at: event.occurred_at })) });
      }
      result.push({ id: person.id, name: found.name, self: person.self, represent, consult: person.canConsult,
        family: found.family, minor, majorityOn: minor ? majority(found.birth_date!) : null, memberships, files });
    }
    const [requests] = await db.execute<(RowDataPacket & { id: string })[]>(
      "SELECT id FROM family_request WHERE submitted_by=? AND state='needs-info'", [actor.personId]);
    return { people: result, familyComplements: requests.length };
  });
}

export async function familySpace(pool: Pool, session: string | undefined) {
  const space = await members(pool, session);
  return { ...space, activities: await myActivities(pool, session), accounts: await myAccount(pool, session) };
}
