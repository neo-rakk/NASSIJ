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
import { journalIdentity, requireFeature, requireMutationContext, requireSecurityContext } from '../identity/context.ts';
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
    targetId: z.uuid().optional(),
    // Local time in Algiers, as a date and time field gives it.
    sendAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/).optional() }),
  z.strictObject({ action: z.literal('campaign.cancel'), campaignId: z.uuid() }),
  z.strictObject({ action: z.literal('message.purge'), before: z.iso.date(), reference: text(140), confirm: z.literal('yes') }),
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

// Algeria is UTC+1 throughout the year.
const instant = (local: string) => {
  const at = Date.parse(local + ':00Z') - 3_600_000;
  if (Number.isNaN(at) || at <= Date.now()) throw new RequestError(422, 'INVALID_DATE_RANGE');
  return new Date(at).toISOString().slice(0, 19).replace('T', ' ');
};

type Content = Omit<Send, 'action' | 'sendAt'>;

async function post(db: PoolConnection, config: AssociationConfig, organisation: string, author: string, command: Content) {
  const to = await recipients(db, organisation, { ...command, action: 'message.send' });
  const id = randomUUID();
  await db.execute(`INSERT INTO communication_message (id,organisation_id,subject_fr,subject_ar,body_fr,body_ar,audience,
    target_id,unreached,account_id) VALUES (?,?,?,?,?,?,?,?,?,?)`,
  [id, organisation, command.subjectFr, command.subjectAr ?? null, command.bodyFr, command.bodyAr ?? null,
    command.audience, command.targetId ?? null, to.unreached, author]);
  for (const account of to.accounts) {
    await db.execute('INSERT INTO communication_delivery (message_id,account_id,mail_state) VALUES (?,?,?)',
      [id, account, config.mail ? 'queued' : 'none']);
  }
  return id;
}

type Campaign = RowDataPacket & {
  id: string; subject_fr: string; subject_ar: string | null; body_fr: string; body_ar: string | null;
  audience: Send['audience']; target_id: string | null; account_id: string;
};

// Sends what is due. Whoever prepared it must still be allowed to send when it leaves; otherwise it is marked and kept.
export async function runCampaigns(pool: Pool, config: AssociationConfig) {
  const [due] = await pool.query<Campaign[]>(`SELECT * FROM communication_campaign
    WHERE message_id IS NULL AND cancelled_at IS NULL AND failure IS NULL AND send_at<=UTC_TIMESTAMP(3)
    ORDER BY send_at,id LIMIT 20`);
  let sent = 0;
  for (const campaign of due) {
    try {
      sent += await transaction(pool, async (db) => {
        const context = await requireMutationContext(db, config);
        requireFeature(context, 'ED-045');
        const [claim] = await db.execute<RowDataPacket[]>(`SELECT id FROM communication_campaign
          WHERE id=? AND organisation_id=? AND message_id IS NULL AND cancelled_at IS NULL FOR UPDATE`,
        [campaign.id, context.organisationId]);
        if (!claim.length) return 0;
        const [people] = await db.execute<(RowDataPacket & { person_id: string })[]>(
          `SELECT p.person_id FROM account_person p JOIN account a ON a.id=p.account_id AND a.enabled=1 WHERE a.id=?`,
          [campaign.account_id]);
        if (!people[0] || !(await liveGrants(db, people[0].person_id)).some((grant) =>
          grant.permission === 'communication.send' && grant.family_id === null && grant.organ_id === null)) {
          throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
        }
        const message = await post(db, config, context.organisationId, campaign.account_id, {
          subjectFr: campaign.subject_fr, subjectAr: campaign.subject_ar ?? undefined, bodyFr: campaign.body_fr,
          bodyAr: campaign.body_ar ?? undefined, audience: campaign.audience, targetId: campaign.target_id ?? undefined });
        await db.execute('UPDATE communication_campaign SET message_id=? WHERE id=?', [message, campaign.id]);
        await journalIdentity(db, context, { actor: campaign.account_id, action: 'communication.campaign.send', subject: campaign.id });
        return 1;
      });
    } catch (error) {
      if (!(error instanceof RequestError)) throw error;
      // A suspended licence is temporary; the other refusals need a person.
      if (error.code !== 'LICENCE_REQUIRED') {
        await pool.execute('UPDATE communication_campaign SET failure=? WHERE id=? AND message_id IS NULL',
          [error.code.slice(0, 50), campaign.id]);
      }
    }
  }
  return sent;
}

// No retention period is presumed: the person responsible chooses the date and states the decision it rests on.
// A business notice keeps its empty shell, which is what stops the same event from being announced twice.
async function purge(db: PoolConnection, organisation: string, before: string) {
  if (before > civilToday()) throw new RequestError(422, 'INVALID_DATE_RANGE');
  // Midnight in Algiers, UTC+1.
  const limit = new Date(Date.parse(before + 'T00:00:00Z') - 3_600_000).toISOString().slice(0, 19).replace('T', ' ');
  await db.execute(`DELETE d FROM communication_delivery d JOIN communication_message m ON m.id=d.message_id
    WHERE m.organisation_id=? AND m.created_at<?`, [organisation, limit]);
  await db.execute(`DELETE FROM communication_campaign WHERE organisation_id=? AND created_at<?
    AND (message_id IS NOT NULL OR cancelled_at IS NOT NULL)`, [organisation, limit]);
  await db.execute(`UPDATE communication_message SET subject_fr='',subject_ar=NULL,body_fr='',body_ar=NULL
    WHERE organisation_id=? AND created_at<? AND audience='business'`, [organisation, limit]);
  await db.execute(`DELETE FROM communication_message WHERE organisation_id=? AND created_at<? AND audience<>'business'`,
    [organisation, limit]);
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
      const { sendAt, subjectFr, subjectAr, bodyFr, bodyAr, audience, targetId } = command;
      const content = { subjectFr, subjectAr, bodyFr, bodyAr, audience, targetId };
      if (!sendAt) id = await post(db, config, context.organisationId, actor.accountId, content);
      else {
        requireFeature(await requireMutationContext(db, config), 'ED-045');
        // The audience must make sense now; who is in it is decided when it leaves.
        await recipients(db, context.organisationId, command);
        id = randomUUID();
        await db.execute(`INSERT INTO communication_campaign (id,organisation_id,subject_fr,subject_ar,body_fr,body_ar,audience,
          target_id,send_at,account_id,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,UTC_TIMESTAMP(3))`,
        [id, context.organisationId, content.subjectFr, content.subjectAr ?? null, content.bodyFr, content.bodyAr ?? null,
          content.audience, content.targetId ?? null, instant(sendAt), actor.accountId]);
      }
    } else if (command.action === 'message.purge') {
      await purge(db, context.organisationId, command.before);
      id = randomUUID();
    } else if (command.action === 'campaign.cancel') {
      id = command.campaignId;
      const [result] = await db.execute<ResultSetHeader>(`UPDATE communication_campaign SET cancelled_at=UTC_TIMESTAMP(3)
        WHERE id=? AND organisation_id=? AND message_id IS NULL AND cancelled_at IS NULL`, [id, context.organisationId]);
      if (!result.affectedRows) throw new RequestError(404, 'NOT_FOUND');
    } else {
      id = command.requestId;
      const [result] = await db.execute<ResultSetHeader>(command.action === 'contact.erase'
        ? 'DELETE FROM contact_request WHERE id=? AND organisation_id=?'
        : 'UPDATE contact_request SET handled_at=UTC_TIMESTAMP(3),handled_by=? WHERE id=? AND organisation_id=? AND handled_at IS NULL',
      command.action === 'contact.erase' ? [id, context.organisationId] : [actor.accountId, id, context.organisationId]);
      if (!result.affectedRows) throw new RequestError(404, 'NOT_FOUND');
    }
    await journalIdentity(db, context, { actor: actor.accountId, action: 'communication.' + command.action, subject: id,
      ...command.action === 'message.purge' ? { reference: command.before + ' · ' + command.reference } : {} });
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
