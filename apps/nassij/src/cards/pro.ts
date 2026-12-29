import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { coversOrgan, individualActor, liveGrants, requireGrant, requirePerson } from '../identity/access.ts';
import { hasFeature, installedEdition, journalIdentity, requireFeature, requireMutationContext } from '../identity/context.ts';
import { operateActivities, scanFromDedicatedAccount } from '../activities/commands.ts';
import { assertApplicationSettled } from '../finance/fees.ts';
import { authorizeScannerScope } from './scanner-auth.ts';
import { configuredEventEntry,eventOpen,eventPolicy,ticketFromToken,ticketState } from './tickets.ts';
import { cardFromToken, cardState, requireScannedCard } from './service.ts';

const id = z.uuid();
const label = z.string().trim().min(1).max(120);
const qr = z.string().trim().max(100);
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const commands = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('scan-session'), target: id, code: qr }),
  z.strictObject({ action: z.literal('scan-meeting'), target: id, code: qr }),
  z.strictObject({ action: z.literal('admit-event'), target: id, code: qr }),
  z.strictObject({ action: z.literal('point.add'), label, zone: label, starts: hhmm, ends: hhmm,
    scope: z.enum(['members','person','group','offer']), target: id.optional() }),
  z.strictObject({ action: z.literal('point.close'), point: id }),
  z.strictObject({ action: z.literal('terminal.add'), point: id, label }),
  z.strictObject({ action: z.literal('terminal.revoke'), terminal: id }),
  z.strictObject({ action: z.literal('access.scan'), point: id, code: qr }),
  z.strictObject({ action: z.literal('access.manual'), point: id, person: id, reference: label }),
]);

const where = (statement: string, db: PoolConnection, values: string[]) =>
  db.execute<RowDataPacket[]>(statement, values).then(([rows]) => rows[0]);
const notFound = () => new RequestError(404, 'NOT_FOUND');
const denied = () => new RequestError(403, 'IDENTITY_ACCESS_DENIED');
const digest = (value: string) => createHash('sha256').update(value).digest();

type Point = RowDataPacket & {
  id: string; person_id: string | null; group_id: string | null; offer_id: string | null;
  starts_at: string; ends_at: string; disabled_at: string | null;
};

async function pointOf(db: PoolConnection, organisation: string, point: string) {
  const [rows] = await db.execute<Point[]>(
    'SELECT id,person_id,group_id,offer_id,starts_at,ends_at,disabled_at FROM card_access_point WHERE id=? AND organisation_id=?',
    [point, organisation]);
  if (!rows[0]) throw notFound();
  return rows[0];
}

const clock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Algiers', hour: '2-digit', minute: '2-digit',
  second: '2-digit', hourCycle: 'h23' });

async function belongsToOffer(db: PoolConnection, organisation: string, offer: string, person: string) {
  const [files]=await db.execute<(RowDataPacket & {id:string;fee_required:number})[]>(`SELECT a.id,o.fee_required
    FROM registration_application a JOIN activity_offer o ON o.id=a.offer_id
    WHERE a.offer_id=? AND a.person_id=? AND a.state='confirmed' AND o.organisation_id=? AND o.kind<>'membership'
    ORDER BY a.id`,[offer,person,organisation]);
  for(const file of files){
    if(!file.fee_required) return true;
    // Only the explicitly chargeable offer's own confirmed file can condition admission.
    // Never consult a family's or member's unrelated outstanding balance.
    try { await assertApplicationSettled(db,file.id); return true; }
    catch(error){
      if(!(error instanceof RequestError&&error.status===409&&
        ['PAYMENT_REQUIRED','PAYMENT_NOT_VERIFIED','AMOUNT_NOT_APPROVED'].includes(error.code))) throw error;
    }
  }
  // Keep the access verdict non-financial: scanners must not receive debt or payment details.
  return false;
}

async function determine(db: PoolConnection, organisation: string, point: Point, person: string | undefined) {
  if (point.disabled_at) return 'point-closed';
  if (!person) return 'invalid-card';
  const now = clock.format();
  if (now < point.starts_at || now >= point.ends_at) return 'outside-hours';
  if (!await where(`SELECT m.id FROM identity_membership m JOIN identity_person p ON p.id=m.person_id
    WHERE m.active_person=? AND m.effective_from<=UTC_TIMESTAMP(3) AND p.organisation_id=?`, db, [person, organisation])) return 'not-eligible';
  if (point.person_id && point.person_id !== person) return 'not-eligible';
  if (point.offer_id && !await belongsToOffer(db, organisation, point.offer_id, person)) return 'not-eligible';
  if (point.group_id && !await where(`SELECT a.id FROM activity_assignment a JOIN activity_group g ON g.id=a.group_id
    JOIN activity_section s ON s.id=g.section_id WHERE a.group_id=? AND a.person_id=? AND a.role='member'
    AND a.starts_at<=UTC_TIMESTAMP(3) AND a.ended_at IS NULL AND g.archived_at IS NULL AND s.archived_at IS NULL`,
  db, [point.group_id, person])) return 'not-eligible';
  return 'allowed';
}

type Decision = { point: Point; person?: string; request: string; account?: string; terminal?: string; proof?: string; hash?: Buffer };
async function recordDecision(db: PoolConnection, config: AssociationConfig, organisation: string, decision: Decision) {
  const retention = config.cardAccessRetentionDays ?? (config.mode === 'recette' ? 30 : undefined);
  if (!retention) throw new RequestError(409, 'CARD_ACCESS_POLICY_REQUIRED');
  await db.execute('DELETE FROM card_access_decision WHERE occurred_at<UTC_TIMESTAMP(3)-INTERVAL ? DAY LIMIT 1000', [retention]);
  const reason = await determine(db, organisation, decision.point, decision.person);
  const allowed = reason === 'allowed';
  await db.execute(`INSERT INTO card_access_decision
    (id,point_id,terminal_id,account_id,request_id,input_digest,person_id,allowed,reason,manual_reference)
    VALUES (?,?,?,?,?,?,?,?,?,?)`, [randomUUID(), decision.point.id, decision.terminal ?? null, decision.account ?? null,
    decision.request, decision.hash ?? null, allowed ? decision.person ?? null : null, allowed, reason, decision.proof ?? null]);
  return { allowed, reason, replayed: false };
}

export async function operateProCard(pool: Pool, config: AssociationConfig, session: string | undefined, input: unknown, dedicated = false) {
  const parsed = commands.safeParse(input);
  if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
  const command = parsed.data;
  if (dedicated && command.action !== 'scan-session' && command.action !== 'admit-event' && command.action !== 'access.scan') throw denied();
  if (command.action === 'scan-session') {
    if (dedicated) return scanFromDedicatedAccount(pool,config,session,command.target,command.code);
    return operateActivities(pool, config, { action: 'attendance.scan', sessionId: command.target, code: command.code }, session);
  }
  return transaction(pool, async (db) => {
    const context = await requireMutationContext(db, config);
    requireFeature(context, 'ED-025');
    const scanner = dedicated && (command.action === 'admit-event' || command.action === 'access.scan')
      ? await authorizeScannerScope(db,config,session,context,command.action === 'admit-event' ? 'event' : 'access',
        command.action === 'admit-event' ? command.target : command.point) : undefined;
    const actor = scanner ? {accountId:scanner.account_id,personId:''} : await individualActor(db, session);
    const organisation = context.organisationId;
    const log = (subject: string, proof?: string) => journalIdentity(db, context, {
      action: 'card.' + command.action, subject, actor: actor.accountId, reference: proof,
    });
    switch (command.action) {
      case 'admit-event': {
        if (!scanner) await requireGrant(db, actor.personId, 'registration.decide');
        const policy=await eventPolicy(db,organisation,command.target);
        if(command.code.startsWith('NASSIJT1:')){
          requireFeature(context,'ED-053');
          const ticket=await ticketFromToken(db,config,command.code);
          if(!ticket||ticket.organisation_id!==organisation||ticket.offer_id!==command.target||!policy||
            await ticketState(db,ticket)!=='active')throw new RequestError(409,'NOT_ENTITLED');
          const result=await configuredEventEntry(db,policy,command.target,ticket.person_id,actor.accountId,{ticket:ticket.id});
          if(result.allowed)await log(command.target);
          return result;
        }
        const card = await requireScannedCard(db, config, organisation, command.code);
        if(policy){
          if(!eventOpen(policy)||!await belongsToOffer(db,organisation,command.target,card.person_id))throw new RequestError(409,'NOT_ENTITLED');
          const result=await configuredEventEntry(db,policy,command.target,card.person_id,actor.accountId,{card:card.id});
          if(result.allowed)await log(command.target);
          return result;
        }
        const event = await where(`SELECT id,state,closes_on FROM activity_offer WHERE id=? AND organisation_id=?
          AND kind<>'membership' AND state='published' AND DATE(UTC_TIMESTAMP()+INTERVAL 1 HOUR) BETWEEN opens_on AND closes_on`, db, [command.target, organisation]);
        if (!event || !await belongsToOffer(db, organisation, command.target, card.person_id)) {
          throw new RequestError(409, 'NOT_ENTITLED');
        }
        if (await where('SELECT person_id FROM card_event_admission WHERE offer_id=? AND person_id=?',
          db, [command.target, card.person_id])) return { allowed: false, reason: 'already-entered' };
        await db.execute('INSERT INTO card_event_admission (offer_id,person_id,card_id,account_id) VALUES (?,?,?,?)',
          [command.target, card.person_id, card.id, actor.accountId]);
        await log(command.target);
        return { allowed: true, reason: 'allowed' };
      }
      case 'scan-meeting': {
        const meeting = await where(`SELECT m.id,m.organ_id FROM governance_meeting m JOIN governance_organ o ON o.id=m.organ_id
          WHERE m.id=? AND o.organisation_id=? AND m.state='open'`, db, [command.target, organisation]);
        if (!meeting) throw notFound();
        if (!coversOrgan(await liveGrants(db, actor.personId), 'meeting.record', String(meeting.organ_id))) throw denied();
        const card = await requireScannedCard(db, config, organisation, command.code);
        if (!await where('SELECT person_id FROM governance_elector WHERE meeting_id=? AND person_id=?',
          db, [command.target, card.person_id])) throw new RequestError(409, 'NOT_ENTITLED');
        const duplicate = await where('SELECT person_id FROM card_meeting_arrival WHERE meeting_id=? AND person_id=?',
          db, [command.target, card.person_id]);
        if (duplicate) return { done: true, alreadyRecorded: true };
        // This queue is separate from statutory presence, proxies and quorum.
        await db.execute('INSERT INTO card_meeting_arrival (meeting_id,person_id,account_id) VALUES (?,?,?)',
          [command.target, card.person_id, actor.accountId]);
        await log(command.target);
        return { done: true, provisional: true };
      }
      case 'point.add': {
        await requireGrant(db, actor.personId, 'cards.access.manage');
        if (command.starts >= command.ends || (command.scope === 'members') === Boolean(command.target)) {
          throw new RequestError(422, 'INVALID_INPUT');
        }
        const person = command.scope === 'person' ? command.target! : null;
        const group = command.scope === 'group' ? command.target! : null;
        const offer = command.scope === 'offer' ? command.target! : null;
        if (person) await requirePerson(db, organisation, person);
        if (group && !await where(`SELECT g.id FROM activity_group g JOIN activity_section s ON s.id=g.section_id
          WHERE g.id=? AND s.organisation_id=? AND g.archived_at IS NULL AND s.archived_at IS NULL`, db, [group, organisation])) throw notFound();
        if (offer && !await where("SELECT id FROM activity_offer WHERE id=? AND organisation_id=? AND kind<>'membership'",
          db, [offer, organisation])) throw notFound();
        const point = randomUUID();
        await db.execute(`INSERT INTO card_access_point
          (id,organisation_id,label,zone,starts_at,ends_at,person_id,group_id,offer_id) VALUES (?,?,?,?,?,?,?,?,?)`,
        [point, organisation, command.label, command.zone, command.starts, command.ends, person, group, offer]);
        await log(point);
        return { id: point };
      }
      case 'point.close': {
        await requireGrant(db, actor.personId, 'cards.access.manage');
        await pointOf(db, organisation, command.point);
        await db.execute('UPDATE card_access_point SET disabled_at=COALESCE(disabled_at,UTC_TIMESTAMP(3)) WHERE id=?', [command.point]);
        await log(command.point);
        return { done: true };
      }
      case 'terminal.add': {
        await requireGrant(db, actor.personId, 'cards.access.manage');
        const point = await pointOf(db, organisation, command.point);
        if (point.disabled_at) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
        const terminal = randomUUID();
        const secret = randomBytes(32).toString('base64url');
        await db.execute('INSERT INTO card_access_terminal (id,point_id,label,token_digest) VALUES (?,?,?,?)',
          [terminal, point.id, command.label, digest(secret)]);
        await log(terminal);
        return { id: terminal, secret };
      }
      case 'terminal.revoke': {
        await requireGrant(db, actor.personId, 'cards.access.manage');
        const [change] = await db.execute<ResultSetHeader>(`UPDATE card_access_terminal t
           JOIN card_access_point p ON p.id=t.point_id SET t.revoked_at=COALESCE(t.revoked_at,UTC_TIMESTAMP(3))
           WHERE t.id=? AND p.organisation_id=?`, [command.terminal, organisation]);
        if (!change.affectedRows) throw notFound();
        await log(command.terminal);
        return { done: true };
      }
      default: {
        if (!scanner) await requireGrant(db, actor.personId, 'cards.access.check');
        const point = await pointOf(db, organisation, command.point);
        let person: string | undefined;
        let proof: string | undefined;
        if (command.action === 'access.manual') {
          await requirePerson(db, organisation, command.person);
          person = command.person;
          proof = command.reference;
        } else {
          const card = await cardFromToken(db, config, command.code);
          if (card?.organisation_id === organisation && cardState(card) === 'active') person = card.person_id;
        }
        return recordDecision(db, config, organisation, { point, person, proof, request: randomUUID(), account: actor.accountId });
      }
    }
  });
}

async function authenticatedTerminal(db:PoolConnection,organisation:string,authorization:string) {
  const [terminals]=await db.execute<(RowDataPacket & {id:string;point_id:string})[]>(
    `SELECT t.id,t.point_id FROM card_access_terminal t JOIN card_access_point p ON p.id=t.point_id
     WHERE t.token_digest=? AND t.revoked_at IS NULL AND p.disabled_at IS NULL AND p.organisation_id=?`,[digest(authorization.slice(7)),organisation]);
  if(!terminals[0]) throw denied();
  return terminals[0];
}
export async function readerDiagnostic(pool:Pool,config:AssociationConfig,authorization:string|undefined,input:unknown) {
  if(!authorization||!/^Bearer [A-Za-z0-9_-]{43}$/.test(authorization)) throw new RequestError(401,'SESSION_REQUIRED');
  const parsed=z.strictObject({at:z.iso.datetime()}).safeParse(input);
  if(!parsed.success||Math.abs(Date.now()-Date.parse(parsed.data.at))>90_000) throw new RequestError(422,'INVALID_INPUT');
  return transaction(pool,async db=>{
    const context=await requireMutationContext(db,config);
    requireFeature(context,'ED-025');
    const terminal=await authenticatedTerminal(db,context.organisationId,authorization);
    await db.execute('UPDATE card_access_terminal SET diagnostic_at=UTC_TIMESTAMP(3) WHERE id=?',[terminal.id]);
    // Never return a positive access decision or create a person/attendance record.
    return {diagnostic:true,protocol:'nassij-reader-v1',allowed:false};
  });
}
const readerRequest = z.strictObject({ requestId: id, at: z.iso.datetime(), code: qr });

export async function readerAccess(pool: Pool, config: AssociationConfig, authorization: string | undefined, input: unknown) {
  if (!authorization || !/^Bearer [A-Za-z0-9_-]{43}$/.test(authorization)) throw new RequestError(401, 'SESSION_REQUIRED');
  const parsed = readerRequest.safeParse(input);
  if (!parsed.success || Math.abs(Date.now() - Date.parse(parsed.data.at)) > 90_000) throw new RequestError(422, 'INVALID_INPUT');
  const { requestId, code } = parsed.data;
  return transaction(pool, async (db) => {
    const context = await requireMutationContext(db, config);
    requireFeature(context, 'ED-025');
    const terminal = await authenticatedTerminal(db,context.organisationId,authorization);
    const hash = digest(code);
    const [previous] = await db.execute<(RowDataPacket & { input_digest: Buffer; reason: string })[]>(
      'SELECT input_digest,reason FROM card_access_decision WHERE terminal_id=? AND request_id=?', [terminal.id, requestId]);
    if (previous[0]) {
      if (!timingSafeEqual(previous[0].input_digest, hash)) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
      return { allowed: false, reason: previous[0].reason, replayed: true };
    }
    const point = await pointOf(db, context.organisationId, terminal.point_id);
    const card = await cardFromToken(db, config, code);
    const person = card?.organisation_id === context.organisationId && cardState(card) === 'active' ? card.person_id : undefined;
    return recordDecision(db, config, context.organisationId, { point, person, request: requestId, terminal: terminal.id, hash });
  });
}

export async function proCardDesk(pool: Pool, config: AssociationConfig, session: string | undefined) {
  const actor = await individualActor(pool, session);
  const { rights } = await installedEdition(pool, config);
  if (!hasFeature(rights, 'ED-025')) throw new RequestError(409, 'PRO_FEATURE_REQUIRED');
  const grants = await liveGrants(pool, actor.personId);
  const broad = (permission: string) => grants.some((grant) => grant.permission === permission &&
    grant.organ_id === null && grant.family_id === null);
  const manage = broad('cards.access.manage');
  const check = broad('cards.access.check');
  const admissions = broad('registration.decide');
  const activities = broad('activities.manage');
  const meetings = grants.some((grant) => grant.permission === 'meeting.record' && !grant.family_id);
  const coach = Boolean((await pool.execute<RowDataPacket[]>(
    "SELECT id FROM activity_assignment WHERE person_id=? AND role='coach' AND ended_at IS NULL LIMIT 1",
    [actor.personId]))[0].length);
  if (!manage && !check && !admissions && !activities && !meetings && !coach) throw denied();
  const points = manage || check ? (await pool.query<(RowDataPacket & { id: string; label: string; zone: string; disabled_at: string | null })[]>(
    'SELECT id,label,zone,disabled_at FROM card_access_point ORDER BY label,id LIMIT 200'))[0] : [];
  const terminals = manage ? (await pool.query<(RowDataPacket & { id: string; label: string; point: string; revoked_at: string | null })[]>(
    'SELECT t.id,t.label,p.label AS point,t.revoked_at FROM card_access_terminal t JOIN card_access_point p ON p.id=t.point_id ORDER BY p.label,t.label LIMIT 250'))[0] : [];
  type Choice = RowDataPacket & { id: string; label: string };
  const sessions = activities || coach ? (await pool.execute<Choice[]>(`SELECT x.id,
      CONCAT(s.label,' · ',g.label,' · ',DATE_FORMAT(x.starts_at+INTERVAL 1 HOUR,'%Y-%m-%d %H:%i')) AS label
    FROM activity_session x JOIN activity_group g ON g.id=x.group_id JOIN activity_section s ON s.id=g.section_id
    WHERE x.cancelled_at IS NULL AND x.starts_at<=UTC_TIMESTAMP(3)
    AND (? OR EXISTS (SELECT 1 FROM activity_assignment a WHERE a.group_id=g.id
      AND a.person_id=? AND a.role='coach' AND a.ended_at IS NULL))
    ORDER BY x.starts_at DESC LIMIT 100`, [activities,actor.personId]))[0] : [];
  const events = admissions || manage ? (await pool.query<Choice[]>(`SELECT id,title_fr AS label FROM activity_offer
    WHERE kind<>'membership' AND (state='published' OR (state='closed' AND EXISTS(SELECT 1 FROM ticket_policy b WHERE b.offer_id=activity_offer.id AND b.cancelled_at IS NULL))) ORDER BY closes_on DESC,title_fr LIMIT 150`))[0] : [];
  const groups = manage ? (await pool.query<Choice[]>(`SELECT g.id,CONCAT(s.label,' · ',g.label) AS label
    FROM activity_group g JOIN activity_section s ON s.id=g.section_id
    WHERE g.archived_at IS NULL AND s.archived_at IS NULL ORDER BY s.label,g.label LIMIT 200`))[0] : [];
  const people = manage || check ? (await pool.query<Choice[]>(`SELECT p.id,p.name AS label FROM identity_person p
    JOIN identity_membership m ON m.active_person=p.id ORDER BY p.name LIMIT 200`))[0] : [];
  const openMeetings = meetings ? (await pool.query<(Choice & { organ_id: string })[]>(`SELECT m.id,m.organ_id,
    CONCAT(o.label,' · ',DATE_FORMAT(m.scheduled_at+INTERVAL 1 HOUR,'%Y-%m-%d %H:%i')) AS label
    FROM governance_meeting m JOIN governance_organ o ON o.id=m.organ_id
    WHERE m.state='open' ORDER BY m.scheduled_at DESC LIMIT 100`))[0]
    .filter((meeting) => coversOrgan(grants,'meeting.record',meeting.organ_id)) : [];
  const arrivals = openMeetings.length ? (await pool.execute<(RowDataPacket & { meeting_id: string; name: string; minute: string })[]>(
    `SELECT a.meeting_id,p.name,DATE_FORMAT(a.arrived_at+INTERVAL 1 HOUR,'%H:%i') AS minute FROM card_meeting_arrival a
      JOIN identity_person p ON p.id=a.person_id WHERE a.meeting_id IN (${openMeetings.map(() => '?').join(',')})
      ORDER BY a.arrived_at DESC LIMIT 100`, openMeetings.map((meeting) => meeting.id)))[0] : [];
  return { manage, check, admissions, points, terminals, sessions, events, groups, people, openMeetings, arrivals };
}
