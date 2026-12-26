// A message is sent by a person holding communication.send. Recipients are computed by the server from the
// records; the sender never chooses accounts. What is sent is not rewritten afterwards.
import { randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { individualActor, liveGrants } from '../identity/access.ts';
import { ageOn, civilMajority } from '../identity/civil.ts';
import { journalIdentity, requireMutationContext, requireSecurityContext } from '../identity/context.ts';
import { representativesOf } from '../identity/representation.ts';
import { civilToday } from '../profile.ts';

export async function sender(db: Pool | PoolConnection, session: string | undefined) {
  const actor = await individualActor(db, session);
  const grants = await liveGrants(db, actor.personId);
  if (!grants.some((grant) => grant.permission === 'communication.send' && grant.family_id === null && grant.organ_id === null)) {
    throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
  }
  return actor;
}

const text = (max: number) => z.string().trim().min(1).max(max);
const commands = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('message.send'), subjectFr: text(160), subjectAr: text(160).optional(),
    bodyFr: text(4000), bodyAr: text(4000).optional(), audience: z.enum(['members', 'section', 'group']),
    targetId: z.uuid().optional() }),
  z.strictObject({ action: z.literal('contact.handle'), requestId: z.uuid() }),
  z.strictObject({ action: z.literal('contact.erase'), requestId: z.uuid() }),
]);
type Send = Extract<z.infer<typeof commands>, { action: 'message.send' }>;

const audiences = {
  members: 'SELECT person_id FROM identity_membership WHERE effective_from<=UTC_TIMESTAMP(3) AND (ended_at IS NULL OR ended_at>UTC_TIMESTAMP(3))',
  section: `SELECT a.person_id FROM activity_assignment a JOIN activity_group g ON g.id=a.group_id
    WHERE a.ended_at IS NULL AND g.section_id=?`,
  group: 'SELECT person_id FROM activity_assignment WHERE ended_at IS NULL AND group_id=?',
};

async function recipients(db: PoolConnection, organisation: string, command: Send) {
  if ((command.audience === 'members') !== !command.targetId) throw new RequestError(422, 'INVALID_INPUT');
  if (command.targetId) {
    const [found] = await db.execute<RowDataPacket[]>(command.audience === 'section'
      ? 'SELECT id FROM activity_section WHERE id=? AND organisation_id=?'
      : 'SELECT g.id FROM activity_group g JOIN activity_section s ON s.id=g.section_id WHERE g.id=? AND s.organisation_id=?',
    [command.targetId, organisation]);
    if (!found.length) throw new RequestError(404, 'NOT_FOUND');
  }
  const [persons] = await db.execute<(RowDataPacket & { person_id: string; birth_date: string | null })[]>(
    `SELECT DISTINCT t.person_id,c.birth_date FROM (${audiences[command.audience]}) t
     LEFT JOIN person_civil c ON c.person_id=t.person_id`, command.targetId ? [command.targetId] : []);
  if (!persons.length) throw new RequestError(409, 'NO_RECIPIENT');
  const [accounts] = await db.query<(RowDataPacket & { account_id: string; person_id: string })[]>(
    'SELECT p.account_id,p.person_id FROM account_person p JOIN account a ON a.id=p.account_id WHERE a.enabled=1');
  const accountOf = new Map(accounts.map((row) => [row.person_id, row.account_id]));
  const representatives = await representativesOf(db, persons.map((row) => row.person_id));
  const reached = new Set<string>();
  let unreached = 0;
  const today = civilToday();
  for (const person of persons) {
    // A minor's legal representatives are written to as well as the minor, never instead of an adult.
    const minor = person.birth_date !== null && ageOn(person.birth_date, today) < civilMajority;
    const people = [person.person_id, ...minor ? representatives.get(person.person_id) ?? [] : []];
    const found = people.map((id) => accountOf.get(id)).filter((id) => id !== undefined);
    if (!found.length || minor && !found.some((id) => id !== accountOf.get(person.person_id))) unreached += 1;
    for (const id of found) reached.add(id);
  }
  return { accounts: [...reached], unreached };
}

export async function operateCommunication(
  pool: Pool, config: AssociationConfig, input: unknown, session: string | undefined,
) {
  const parsed = commands.safeParse(input);
  if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
  const command = parsed.data;
  return transaction(pool, async (db) => {
    // Sending is a change the licence governs; handling what visitors wrote, and erasing it, is always possible.
    const context = command.action === 'message.send'
      ? await requireMutationContext(db, config) : await requireSecurityContext(db, config);
    const actor = await sender(db, session);
    let id: string;
    if (command.action === 'message.send') {
      const to = await recipients(db, context.organisationId, command);
      id = randomUUID();
      await db.execute(`INSERT INTO communication_message (id,organisation_id,subject_fr,subject_ar,body_fr,body_ar,audience,
        target_id,unreached,account_id) VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [id, context.organisationId, command.subjectFr, command.subjectAr ?? null, command.bodyFr, command.bodyAr ?? null,
        command.audience, command.targetId ?? null, to.unreached, actor.accountId]);
      for (const account of to.accounts) {
        await db.execute('INSERT INTO communication_delivery (message_id,account_id,mail_state) VALUES (?,?,?)',
          [id, account, config.mail ? 'queued' : 'none']);
      }
    } else {
      id = command.requestId;
      const [result] = await db.execute<ResultSetHeader>(command.action === 'contact.erase'
        ? 'DELETE FROM contact_request WHERE id=? AND organisation_id=?'
        : 'UPDATE contact_request SET handled_at=UTC_TIMESTAMP(3),handled_by=? WHERE id=? AND organisation_id=? AND handled_at IS NULL',
      command.action === 'contact.erase' ? [id, context.organisationId] : [actor.accountId, id, context.organisationId]);
      if (!result.affectedRows) throw new RequestError(404, 'NOT_FOUND');
    }
    await journalIdentity(db, context, { actor: actor.accountId, action: 'communication.' + command.action, subject: id });
    return { id };
  });
}

const contact = z.object({
  name: text(120), email: z.email().max(254), subject: text(160), body: text(3000), consent: z.literal('yes'),
});
// Bounds against flooding: the inbox of one address, and of the organisation.
const maxPerAddress = 3;
const maxWaiting = 200;

export async function writeContact(pool: Pool, config: AssociationConfig, form: unknown) {
  const parsed = contact.safeParse(form);
  if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
  const { name, email, subject, body } = parsed.data;
  await transaction(pool, async (db) => {
    const context = await requireSecurityContext(db, config);
    const [counts] = await db.execute<(RowDataPacket & { total: number; mine: string })[]>(
      `SELECT COUNT(*) AS total,COALESCE(SUM(email=? AND created_at>UTC_TIMESTAMP(3)-INTERVAL 1 DAY),0) AS mine
       FROM contact_request WHERE organisation_id=? AND handled_at IS NULL`, [email.toLowerCase(), context.organisationId]);
    if (Number(counts[0]!.total) >= maxWaiting || Number(counts[0]!.mine) >= maxPerAddress) {
      throw new RequestError(429, 'CONTACT_LIMIT');
    }
    await db.execute('INSERT INTO contact_request (id,organisation_id,name,email,subject,body) VALUES (?,?,?,?,?,?)',
      [randomUUID(), context.organisationId, name, email.toLowerCase(), subject, body]);
  });
}
