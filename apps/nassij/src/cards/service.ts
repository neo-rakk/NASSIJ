import { randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { individualActor, liveGrants, requireGrant, requirePerson } from '../identity/access.ts';
import type { Actor, Database } from '../identity/access.ts';
import { ageOn, civilMajority } from '../identity/civil.ts';
import { hasFeature, installedEdition, journalIdentity, requireFeature, requireMutationContext, requireSecurityContext } from '../identity/context.ts';
import type { Context } from '../identity/context.ts';
import { authorisedFamilyMembers } from '../identity/representation.ts';
import { civilToday } from '../profile.ts';
import { enablePhotos, normalisePhoto } from './photo.ts';
import { ticketFromToken,ticketState } from './tickets.ts';
import { decodeCard } from './token.ts';

const notFound = () => new RequestError(404, 'NOT_FOUND');
const denied = () => new RequestError(403, 'IDENTITY_ACCESS_DENIED');
export const memberId = z.uuid();

const personState = (db: Database, person: string) => db.execute<(RowDataPacket & {
  name: string; birth_date: string | null; membership_id: string | null;
})[]>(`SELECT p.name,c.birth_date,m.id AS membership_id FROM identity_person p LEFT JOIN person_civil c ON c.person_id=p.id
    LEFT JOIN identity_membership m ON m.active_person=p.id AND m.effective_from<=UTC_TIMESTAMP(3) WHERE p.id=?`, [person])
  .then(([rows]) => rows[0]);

async function mayView(db: Database, actor: Actor, person: string) {
  if (actor.personId === person) return true;
  if ((await authorisedFamilyMembers(db, actor.personId)).some((member) => member.id === person && member.canRepresent)) return true;
  return (await liveGrants(db, actor.personId)).some((grant) => grant.permission === 'membership.manage' &&
    grant.family_id === null && grant.organ_id === null);
}

async function maySubmit(db: Database, actor: Actor, person: string) {
  const target = await personState(db, person);
  if (!target?.membership_id) return false;
  if (actor.personId === person) return Boolean(target.birth_date && ageOn(target.birth_date, civilToday()) >= civilMajority);
  return (await authorisedFamilyMembers(db, actor.personId)).some((member) => member.id === person && member.canRepresent) ||
    (await liveGrants(db, actor.personId)).some((grant) => grant.permission === 'membership.manage' &&
      grant.family_id === null && grant.organ_id === null);
}

export type Card = RowDataPacket & {
  id: string; person_id: string; name: string; organisation_id: string; issued_at: string; expires_on: string;
  state: 'issued' | 'replaced' | 'lost' | 'revoked'; membership_id: string; active_membership: number; has_photo: number;
};

const cards = `SELECT k.id,k.person_id,p.name,p.organisation_id,k.issued_at,k.expires_on,k.state,k.membership_id,
  (m.active_person=p.id AND m.effective_from<=UTC_TIMESTAMP(3)) AS active_membership,
  (ph.approved IS NOT NULL) AS has_photo
  FROM member_card k JOIN identity_person p ON p.id=k.person_id JOIN identity_membership m ON m.id=k.membership_id
  LEFT JOIN member_card_photo ph ON ph.person_id=p.id`;

export function cardState(card: Card) {
  return card.state !== 'issued' ? card.state : card.expires_on < civilToday() ? 'expired' :
    !card.active_membership ? 'membership-ended' : 'active';
}

export async function cardDesk(pool: Database, token?: string) {
  const actor = await individualActor(pool, token);
  const grants = await liveGrants(pool, actor.personId);
  const broad = (permission: string) => grants.some((grant) => grant.permission === permission &&
    grant.organ_id === null && grant.family_id === null);
  return { actor, manage: broad('membership.manage'), scanAdmin: broad('membership.manage') && broad('access.delegate'), verify: broad('membership.manage') || broad('cards.verify') };
}

export async function cardPeople(pool: Pool, actor: Actor, manage: boolean) {
  if (manage) {
    const [rows] = await pool.query<(RowDataPacket & { id: string; name: string; pending: number })[]>(
      `SELECT DISTINCT p.id,p.name,COALESCE(ph.pending IS NOT NULL,0) AS pending FROM identity_person p
       LEFT JOIN identity_membership m ON m.active_person=p.id LEFT JOIN member_card_photo ph ON ph.person_id=p.id
       WHERE m.id IS NOT NULL OR EXISTS (SELECT 1 FROM member_card k WHERE k.person_id=p.id)
       ORDER BY pending DESC,p.name,p.id LIMIT 200`);
    return rows;
  }
  const own = await personState(pool, actor.personId);
  const family = await authorisedFamilyMembers(pool, actor.personId);
  return [...(own ? [{ id: actor.personId, name: own.name, pending: 0 }] : []),
    ...family.filter((person) => person.canRepresent && person.id !== actor.personId)
      .map((person) => ({ id: person.id, name: person.name, pending: 0 }))];
}

export async function cardPerson(pool: Pool, actor: Actor, person: string) {
  if (!await mayView(pool, actor, person)) throw notFound();
  const state = await personState(pool, person);
  if (!state) throw notFound();
  const [rows] = await pool.execute<Card[]>(cards + ' WHERE k.person_id=? ORDER BY k.issued_at DESC,k.id LIMIT 20', [person]);
  const [photos] = await pool.execute<(RowDataPacket & {
    pending: number; approved: number; decision: string; reason: string | null; version_id: string | null;
  })[]>(`SELECT pending IS NOT NULL AS pending,approved IS NOT NULL AS approved,decision,reason,version_id
    FROM member_card_photo WHERE person_id=?`, [person]);
  return { name: state.name, active: Boolean(state.membership_id), cards: rows, photo: photos[0],
    submit: await maySubmit(pool, actor, person) };
}

export async function readCard(pool: Pool, actor: Actor, id: string) {
  const [rows] = await pool.execute<Card[]>(cards + ' WHERE k.id=?', [id]);
  if (!rows[0] || !await mayView(pool, actor, rows[0].person_id)) throw notFound();
  return rows[0];
}

export async function readPhoto(pool: Pool, actor: Actor, person: string, pending: boolean, staff: boolean) {
  if (pending ? !staff : !await mayView(pool, actor, person)) throw notFound();
  const [rows] = await pool.execute<(RowDataPacket & { content: Buffer | null })[]>(
    'SELECT ' + (pending ? 'pending' : 'approved') + ' AS content FROM member_card_photo WHERE person_id=?', [person]);
  if (!rows[0]?.content) throw notFound();
  return rows[0].content;
}

export async function submitPhoto(pool: Pool, config: AssociationConfig, token: string | undefined, person: string,
  picture: Buffer, x: number, y: number) {
  enablePhotos(config);
  if (!await maySubmit(pool, await individualActor(pool, token), person)) throw denied();
  const photo = await normalisePhoto(picture, x, y);
  return transaction(pool, async (db) => {
    const context = await requireMutationContext(db, config);
    requireFeature(context, 'ED-024');
    const actor = await individualActor(db, token);
    if (!await maySubmit(db, actor, person)) throw denied();
    await db.execute(`INSERT INTO member_card_photo (person_id,pending,version_id,decision) VALUES (?,?,?,'pending')
      ON DUPLICATE KEY UPDATE pending=VALUES(pending),version_id=VALUES(version_id),decision='pending',reason=NULL`,
    [person, photo, randomUUID()]);
    await journalIdentity(db, context, { actor: actor.accountId, action: 'card.photo-submitted', subject: person });
  });
}

const commands = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('issue'), person: memberId, end: z.iso.date() }),
  z.strictObject({ action: z.enum(['lost', 'revoke']), person: memberId, card: memberId,
    reason: z.string().trim().min(1).max(120) }),
  z.strictObject({ action: z.literal('photo-decision'), person: memberId, version: memberId,
    decision: z.enum(['approved','rejected','resubmit']), reason: z.string().trim().max(300).optional() }),
  z.strictObject({ action: z.literal('photo-remove'), person: memberId, reason: z.string().trim().min(1).max(120) }),
]);

export async function manageCard(pool: Pool, config: AssociationConfig, token: string | undefined, input: unknown) {
  const parsed = commands.safeParse(input);
  if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
  const command = parsed.data;
  return transaction(pool, async (db) => {
    const context = await requireMutationContext(db, config);
    requireFeature(context, 'ED-024');
    const actor = await individualActor(db, token);
    await requireGrant(db, actor.personId, 'membership.manage');
    await requirePerson(db, context.organisationId, command.person);
    if (command.action === 'issue') {
      if (!config.identityKey) throw new RequestError(409, 'CARD_KEY_REQUIRED');
      const state = await personState(db, command.person);
      if (!state?.membership_id) throw new RequestError(409, 'MEMBERSHIP_REQUIRED');
      if (command.end < civilToday()) throw new RequestError(422, 'INVALID_DATE_RANGE');
      await db.execute("UPDATE member_card SET state='replaced',ended_at=UTC_TIMESTAMP(3) WHERE active_person=?", [command.person]);
      const id = randomUUID();
      await db.execute('INSERT INTO member_card (id,person_id,membership_id,expires_on) VALUES (?,?,?,?)',
        [id, command.person, state.membership_id, command.end]);
      await journalIdentity(db, context, { actor: actor.accountId, action: 'card.issued', subject: id });
      return command.person;
    }
    if (command.action === 'photo-decision') {
      enablePhotos(config);
      if (command.decision !== 'approved' && !command.reason) throw new RequestError(422, 'INVALID_INPUT');
      const [changed] = await db.execute<import('mysql2/promise').ResultSetHeader>(
        `UPDATE member_card_photo SET approved=IF(?='approved',pending,approved),pending=NULL,decision=?,reason=?
         WHERE person_id=? AND version_id=? AND pending IS NOT NULL`,
        [command.decision, command.decision, command.reason ?? null, command.person, command.version]);
      if (!changed.affectedRows) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
    } else if (command.action === 'photo-remove') {
      await db.execute("UPDATE member_card_photo SET approved=NULL,pending=NULL,decision='removed',reason=? WHERE person_id=?",
        [command.reason, command.person]);
    } else {
      const [changed] = await db.execute<import('mysql2/promise').ResultSetHeader>(
        "UPDATE member_card SET state=?,ended_at=UTC_TIMESTAMP(3) WHERE id=? AND person_id=? AND state='issued'",
        [command.action === 'lost' ? 'lost' : 'revoked', command.card, command.person]);
      if (!changed.affectedRows) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
    }
    await journalIdentity(db, context, { actor: actor.accountId, action: command.action === 'photo-decision'
      ? 'card.photo-' + command.decision : 'card.' + command.action, subject: 'card' in command ? command.card : command.person,
    reference: command.reason?.slice(0, 120) });
    return command.person;
  });
}

export async function cardFromToken(db: PoolConnection | Pool, config: AssociationConfig, value: string) {
  const id = decodeCard(config.identityKey, config.installationId, value);
  if (!id) return undefined;
  const [rows] = await db.execute<Card[]>(cards + ' WHERE k.id=?', [id]);
  return rows[0];
}

export async function requireScannedCard(db: PoolConnection, config: AssociationConfig, organisation: string, value: string) {
  const card = await cardFromToken(db, config, value);
  if (card?.organisation_id !== organisation || cardState(card) !== 'active') {
    throw new RequestError(409, 'CARD_NOT_ACTIVE');
  }
  return card;
}

export async function verifyCard(pool: Pool, config: AssociationConfig, token: string | undefined, value: string) {
  return transaction(pool,async db=>{
    const context=await requireSecurityContext(db,config);
    const desk=await cardDesk(db,token);
    if(!desk.verify) throw denied();
    if(!hasFeature((await installedEdition(db,config)).rights,'ED-024')) throw new RequestError(409,'LICENCE_MUTATIONS_UNAVAILABLE');
    return verifyAndJournal(db,config,context,desk.actor.accountId,'ordinary',value);
  });
}

// Shared minimal verification audit. Neither the presented token nor the card/person identifier
// or name may reach the audit journal, even when identification succeeds.
export async function verifyAndJournal(db:PoolConnection,config:AssociationConfig,context:Context,account:string,
  source:'ordinary'|'dedicated',value:string) {
  if(value.startsWith('NASSIJT1:')){
    const rights=(await installedEdition(db,config)).rights;
    const ticket=hasFeature(rights,'ED-025')&&hasFeature(rights,'ED-053')?await ticketFromToken(db,config,value):undefined;
    const state=ticket?.organisation_id===context.organisationId?await ticketState(db,ticket):'invalid';
    await journalIdentity(db,context,{actor:account,action:'ticket.simple-verified',reference:source+':'+state});
    return state==='active'&&ticket?{state,kind:'ticket' as const,name:ticket.name,expiresOn:ticket.ends_on}:{state,kind:'ticket' as const};
  }
  const presented=await cardFromToken(db,config,value);
  const card=presented?.organisation_id===context.organisationId ? presented : undefined;
  const state=card ? cardState(card) : 'invalid';
  await journalIdentity(db,context,{actor:account,action:'card.simple-verified',reference:source+':'+state});
  return state==='active'&&card ? {state,name:card.name,expiresOn:card.expires_on} : {state};
}
