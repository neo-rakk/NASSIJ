import { randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { reference, requirePerson, sqlTime } from '../identity/access.ts';
import { fingerprint } from '../publisher.ts';
import { governed, requireOrganRecord } from './context.ts';
import type { Channel, Operation } from './context.ts';
import { json, meetingRules, organRule, requireFramework } from './framework.ts';
import { addObligation, triggerObligations } from './obligations.ts';
import { addDays, electedCandidates, fromSql, quorumMet, voteOutcome } from './rules.ts';

const id = z.uuid();
const code = z.string().regex(/^[a-z][a-z0-9-]{1,39}$/);
const agendaItem = z.strictObject({
  title: z.string().trim().min(1).max(300), kind: z.enum(['information', 'decision', 'accounts', 'election']),
});
const agendaSchema = z.array(agendaItem).min(1).max(40);
const amount = z.int().min(0).max(100_000);
const commands = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('meeting.create'), organId: id, kind: z.enum(['ordinary', 'extraordinary']),
    scheduledAt: z.iso.datetime(), place: z.string().trim().min(1).max(200), agenda: agendaSchema, reference }),
  z.strictObject({ action: z.literal('meeting.recall'), meetingId: id, scheduledAt: z.iso.datetime(),
    place: z.string().trim().min(1).max(200), reference }),
  z.strictObject({ action: z.literal('meeting.convene'), meetingId: id }),
  z.strictObject({ action: z.literal('meeting.notice'), meetingId: id, personIds: z.array(id).min(1).max(2000),
    channel: z.enum(['hand', 'post', 'email', 'posting', 'other']), reference }),
  z.strictObject({ action: z.literal('meeting.acknowledge'), meetingId: id }),
  z.strictObject({ action: z.literal('meeting.open'), meetingId: id }),
  z.strictObject({ action: z.literal('meeting.attendance'), meetingId: id, entries: z.array(z.strictObject({
    personId: id, status: z.enum(['present', 'proxy', 'absent']), proxyHolderId: id.optional(),
  })).min(1).max(2000), reference }),
  z.strictObject({ action: z.literal('meeting.resolve'), meetingId: id, position: z.int().min(1).max(40),
    text: z.string().trim().min(1).max(2000), method: z.enum(['open', 'secret']),
    votesFor: amount.default(0), votesAgainst: amount.default(0), abstentions: amount.default(0),
    castingVote: z.enum(['for', 'against']).optional(),
    election: z.strictObject({ organ: code, function: code, seats: z.int().min(1).max(100),
      tallies: z.array(z.strictObject({ personId: id, votes: amount })).min(1).max(200) }).optional(),
    execution: z.strictObject({ organ: code, function: code, dueAt: z.iso.datetime(),
      evidence: z.string().trim().min(1).max(300) }).optional() }),
  z.strictObject({ action: z.literal('meeting.close'), meetingId: id }),
  z.strictObject({ action: z.literal('meeting.cancel'), meetingId: id, reference }),
  z.strictObject({ action: z.literal('minutes.save'), meetingId: id, body: z.string().trim().min(1).max(20_000) }),
  z.strictObject({ action: z.literal('minutes.approve'), meetingId: id, version: z.int().min(1) }),
]);
type Command = z.infer<typeof commands>;
type Of<A extends Command['action']> = Extract<Command, { action: A }>;

export type Meeting = RowDataPacket & {
  id: string; organ_id: string; organ_code: string; framework_version: number; kind: 'ordinary' | 'extraordinary';
  previous_id: string | null; scheduled_at: string; place: string; agenda: unknown; rules: unknown;
  state: 'draft' | 'convened' | 'open' | 'closed' | 'cancelled'; quorum_met: number | null;
};
type Elector = RowDataPacket & {
  person_id: string; voting: number; notice_at: string | null; attendance: 'present' | 'proxy' | 'absent' | null;
};

export async function requireMeeting(db: PoolConnection, organisation: string, meeting: string) {
  const [rows] = await db.execute<Meeting[]>(
    `SELECT m.*,o.code AS organ_code FROM governance_meeting m JOIN governance_organ o ON o.id=m.organ_id
     WHERE m.id=? AND o.organisation_id=? FOR UPDATE`, [meeting, organisation],
  );
  if (!rows[0]) throw new RequestError(404, 'NOT_FOUND');
  return rows[0];
}

async function electors(db: PoolConnection, meeting: string) {
  const [rows] = await db.execute<Elector[]>(
    'SELECT person_id,voting,notice_at,attendance FROM governance_elector WHERE meeting_id=?', [meeting],
  );
  return rows;
}

export function attendanceCount(list: readonly { voting: number; attendance: string | null }[]) {
  const voting = list.filter((entry) => entry.voting);
  return { electors: voting.length,
    represented: voting.filter((entry) => entry.attendance === 'present' || entry.attendance === 'proxy').length };
}

function hasQuorum(meeting: Meeting, list: readonly Elector[]) {
  const rules = meetingRules.parse(json(meeting.rules));
  const count = attendanceCount(list);
  const waived = Boolean(meeting.previous_id && rules.secondCall?.quorumWaived);
  return quorumMet(count.represented, count.electors, rules.quorum, waived);
}

function expect(meeting: Meeting, ...states: Meeting['state'][]) {
  if (!states.includes(meeting.state)) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
}

async function create(operation: Operation, command: Of<'meeting.create'>) {
  const { db, context, today } = operation;
  const organ = await requireOrganRecord(db, context.organisationId, command.organId);
  await operation.require('meeting.manage', organ.id);
  const framework = await requireFramework(db, context.organisationId, today);
  const meeting = randomUUID();
  await db.execute(
    `INSERT INTO governance_meeting
      (id,organ_id,framework_version,kind,scheduled_at,place,agenda,rules,state,reference)
     VALUES (?,?,?,?,?,?,?,?,'draft',?)`,
    [meeting, organ.id, framework.version, command.kind, sqlTime(command.scheduledAt), command.place,
      JSON.stringify(command.agenda), JSON.stringify(organRule(framework.rules, organ.code).meetings), command.reference],
  );
  await operation.log('governance.meeting-created', meeting, command.reference);
  return { id: meeting };
}

// A second call keeps the agenda and rules of the meeting that failed to reach quorum.
async function recall(operation: Operation, meeting: Meeting, command: Of<'meeting.recall'>) {
  const rules = meetingRules.parse(json(meeting.rules));
  if (meeting.state !== 'closed' || meeting.quorum_met || meeting.previous_id || !rules.secondCall) {
    throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  }
  const [existing] = await operation.db.execute<RowDataPacket[]>(
    'SELECT id FROM governance_meeting WHERE previous_id=?', [meeting.id],
  );
  if (existing.length) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  if (sqlTime(command.scheduledAt) <= meeting.scheduled_at) throw new RequestError(422, 'INVALID_DATE_RANGE');
  const next = randomUUID();
  await operation.db.execute(
    `INSERT INTO governance_meeting
      (id,organ_id,framework_version,kind,previous_id,scheduled_at,place,agenda,rules,state,reference)
     VALUES (?,?,?,?,?,?,?,?,?,'draft',?)`,
    [next, meeting.organ_id, meeting.framework_version, meeting.kind, meeting.id, sqlTime(command.scheduledAt),
      command.place, JSON.stringify(json(meeting.agenda)), JSON.stringify(rules), command.reference],
  );
  await operation.log('governance.meeting-recalled', next, command.reference);
  return { id: next };
}

async function convene(operation: Operation, meeting: Meeting) {
  expect(meeting, 'draft');
  const { db } = operation;
  const rules = meetingRules.parse(json(meeting.rules));
  const scheduled = fromSql(meeting.scheduled_at);
  const now = new Date();
  if (meeting.previous_id) {
    const [previous] = await db.execute<(RowDataPacket & { scheduled_at: string })[]>(
      'SELECT scheduled_at FROM governance_meeting WHERE id=?', [meeting.previous_id],
    );
    if (now > addDays(fromSql(previous[0]!.scheduled_at), rules.secondCall!.maxDays)) {
      throw new RequestError(409, 'SECOND_CALL_EXPIRED');
    }
    if (scheduled <= now) throw new RequestError(409, 'NOTICE_PERIOD');
  } else {
    const days = meeting.kind === 'ordinary' ? rules.ordinaryNoticeDays : rules.extraordinaryNoticeDays;
    if (scheduled < addDays(now, days)) throw new RequestError(409, 'NOTICE_PERIOD');
  }
  // The list of entitled members is frozen at convocation.
  const [result] = await db.execute<ResultSetHeader>(
    `INSERT INTO governance_elector (meeting_id,person_id,category,voting)
     SELECT ?,person_id,category,voting FROM governance_member WHERE organ_id=? AND ended_at IS NULL`,
    [meeting.id, meeting.organ_id],
  );
  if (!result.affectedRows || !(await electors(db, meeting.id)).some((entry) => entry.voting)) {
    throw new RequestError(409, 'MEMBER_REQUIRED');
  }
  await db.execute("UPDATE governance_meeting SET state='convened',convened_at=UTC_TIMESTAMP(3) WHERE id=?", [meeting.id]);
}

async function attendance(operation: Operation, meeting: Meeting, command: Of<'meeting.attendance'>) {
  expect(meeting, 'open');
  const { db } = operation;
  const [voted] = await db.execute<RowDataPacket[]>('SELECT id FROM governance_resolution WHERE meeting_id=?', [meeting.id]);
  if (voted.length) throw new RequestError(409, 'ATTENDANCE_FROZEN');
  const list = await electors(db, meeting.id);
  const known = new Map(list.map((entry) => [entry.person_id, entry]));
  const rules = meetingRules.parse(json(meeting.rules));
  if (new Set(command.entries.map((entry) => entry.personId)).size !== command.entries.length) {
    throw new RequestError(422, 'INVALID_INPUT');
  }
  for (const entry of command.entries) {
    if (!known.has(entry.personId)) throw new RequestError(409, 'NOT_ENTITLED');
    await db.execute(
      `UPDATE governance_elector SET attendance=?,proxy_holder=?,attendance_ref=? WHERE meeting_id=? AND person_id=?`,
      [entry.status, entry.status === 'proxy' ? entry.proxyHolderId ?? null : null, command.reference,
        meeting.id, entry.personId],
    );
  }
  const [proxies] = await db.execute<(RowDataPacket & {
    voting: number; holder_voting: number | null; holder_attendance: string | null; total: number;
  })[]>(
    `SELECT e.voting,h.voting AS holder_voting,h.attendance AS holder_attendance,
       (SELECT COUNT(*) FROM governance_elector x WHERE x.meeting_id=e.meeting_id AND x.proxy_holder=e.proxy_holder) AS total
     FROM governance_elector e LEFT JOIN governance_elector h
       ON h.meeting_id=e.meeting_id AND h.person_id=e.proxy_holder
     WHERE e.meeting_id=? AND e.attendance='proxy'`, [meeting.id],
  );
  if (proxies.some((entry) => !entry.voting || !entry.holder_voting || entry.holder_attendance !== 'present' ||
    Number(entry.total) > rules.maxProxiesPerHolder)) throw new RequestError(422, 'PROXY_INVALID');
}

async function chairPresent(db: PoolConnection, meeting: Meeting, chair: { organ: string; function: string }) {
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT f.id FROM governance_office f JOIN governance_organ o ON o.id=f.organ_id
     JOIN governance_elector e ON e.person_id=f.person_id AND e.meeting_id=?
     WHERE o.code=? AND f.function_code=? AND f.ended_at IS NULL AND e.attendance='present' AND e.voting=1
     AND f.starts_at<=UTC_TIMESTAMP(3) AND f.ends_at>UTC_TIMESTAMP(3)`,
    [meeting.id, chair.organ, chair.function],
  );
  return rows.length > 0;
}

async function resolve(operation: Operation, meeting: Meeting, command: Of<'meeting.resolve'>) {
  expect(meeting, 'open');
  const { db, context, today } = operation;
  const rules = meetingRules.parse(json(meeting.rules));
  const list = await electors(db, meeting.id);
  if (!hasQuorum(meeting, list)) throw new RequestError(409, 'QUORUM_NOT_MET');
  const item = agendaSchema.parse(json(meeting.agenda))[command.position - 1];
  if (!item || item.kind === 'information' || (item.kind === 'election') !== Boolean(command.election)) {
    throw new RequestError(422, 'INVALID_INPUT');
  }
  if (rules.secretKinds.includes(item.kind) && command.method !== 'secret') {
    throw new RequestError(422, 'SECRET_BALLOT_REQUIRED');
  }
  const count = attendanceCount(list);
  let outcome: 'adopted' | 'rejected' | 'inconclusive';
  let elected: string[] | undefined;
  if (command.election) {
    const { tallies, seats, organ, function: target } = command.election;
    const framework = await requireFramework(db, context.organisationId, today);
    const rule = organRule(framework.rules, organ).functions.find((entry) => entry.code === target);
    // Only the organ that the recorded rules make competent can fill the function.
    if (rule?.electedBy !== meeting.organ_code) throw new RequestError(409, 'ORGAN_NOT_COMPETENT');
    if (seats > rule.seats || new Set(tallies.map((entry) => entry.personId)).size !== tallies.length) {
      throw new RequestError(422, 'INVALID_INPUT');
    }
    for (const entry of tallies) await requirePerson(db, context.organisationId, entry.personId);
    if (tallies.some((entry) => entry.votes > count.represented) || command.castingVote ||
      tallies.reduce((sum, entry) => sum + entry.votes, 0) > count.represented * seats) {
      throw new RequestError(422, 'VOTE_COUNT_INVALID');
    }
    elected = electedCandidates(tallies, seats);
    outcome = elected ? 'adopted' : 'inconclusive';
  } else {
    const { votesFor, votesAgainst, abstentions, castingVote, method } = command;
    if (votesFor + votesAgainst + abstentions > count.represented || votesFor + votesAgainst + abstentions === 0) {
      throw new RequestError(422, 'VOTE_COUNT_INVALID');
    }
    if (castingVote) {
      const base = rules.majority === 'members-present' ? count.represented : count.electors;
      const tied = rules.majority === 'votes-cast' ? votesFor === votesAgainst : votesFor * 2 === base;
      if (!tied || !rules.castingVote || method === 'secret' || !await chairPresent(db, meeting, rules.chair)) {
        throw new RequestError(422, 'CASTING_VOTE_INVALID');
      }
    }
    outcome = voteOutcome({ for: votesFor, against: votesAgainst, casting: castingVote },
      count.represented, count.electors, rules.majority);
  }
  const [existing] = await db.execute<RowDataPacket[]>(
    'SELECT id FROM governance_resolution WHERE meeting_id=? AND position=?', [meeting.id, command.position],
  );
  if (existing.length) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  const resolution = randomUUID();
  await db.execute(
    `INSERT INTO governance_resolution (id,meeting_id,position,text,method,votes_for,votes_against,abstentions,
      casting_vote,function_code,tallies,elected,outcome) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [resolution, meeting.id, command.position, command.text, command.method, command.votesFor, command.votesAgainst,
      command.abstentions, command.castingVote ?? null,
      command.election ? command.election.organ + '.' + command.election.function : null,
      command.election ? JSON.stringify(command.election.tallies) : null,
      elected ? JSON.stringify(elected) : null, outcome],
  );
  if (command.execution && outcome === 'adopted') {
    const { organ, function: target, dueAt, evidence } = command.execution;
    const framework = await requireFramework(db, context.organisationId, today);
    if (!organRule(framework.rules, organ).functions.some((entry) => entry.code === target)) {
      throw new RequestError(422, 'GOVERNANCE_RULE_UNKNOWN');
    }
    const title = command.text.slice(0, 250);
    await addObligation(db, { organisationId: context.organisationId, code: 'decision', trigger: 'resolution',
      triggerId: resolution, title: { fr: title, ar: title }, source: { kind: 'decision', resolution },
      responsible: { organ, function: target }, dueAt: new Date(dueAt), evidence });
  }
  await operation.log('governance.resolution', resolution);
  return { id: resolution, outcome };
}

async function close(operation: Operation, meeting: Meeting) {
  expect(meeting, 'open');
  const { db, context, today } = operation;
  const met = hasQuorum(meeting, await electors(db, meeting.id));
  await db.execute("UPDATE governance_meeting SET state='closed',quorum_met=?,closed_at=UTC_TIMESTAMP(3) WHERE id=?",
    [met, meeting.id]);
  if (met) {
    const framework = await requireFramework(db, context.organisationId, today);
    await triggerObligations(db, framework.rules, { organisationId: context.organisationId, trigger: 'meeting.closed',
      organ: meeting.organ_code, triggerType: 'meeting.closed', triggerId: meeting.id, occurredAt: new Date() });
  }
  return { id: meeting.id, quorumMet: met };
}

async function saveMinutes(operation: Operation, meeting: Meeting, body: string) {
  expect(meeting, 'closed');
  const { db, actor } = operation;
  if (!actor) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
  const [rows] = await db.execute<(RowDataPacket & { version: number; state: string })[]>(
    'SELECT version,state FROM governance_minutes WHERE meeting_id=? ORDER BY version DESC LIMIT 1', [meeting.id],
  );
  const last = rows[0];
  // An approved version is immutable: a correction is a new version.
  const version = last?.state === 'draft' ? last.version : (last?.version ?? 0) + 1;
  await db.execute(
    `INSERT INTO governance_minutes (meeting_id,version,body,state,author_account) VALUES (?,?,?,'draft',?)
     ON DUPLICATE KEY UPDATE body=VALUES(body),author_account=VALUES(author_account)`,
    [meeting.id, version, body, actor.accountId],
  );
  await operation.log('governance.minutes-saved', meeting.id);
  return { version };
}

async function approveMinutes(operation: Operation, meeting: Meeting, version: number) {
  const { db, context, actor, today } = operation;
  if (!actor) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
  const [rows] = await db.execute<(RowDataPacket & { body: string; state: string; author_account: string })[]>(
    'SELECT body,state,author_account FROM governance_minutes WHERE meeting_id=? AND version=? FOR UPDATE',
    [meeting.id, version],
  );
  const minutes = rows[0];
  if (!minutes) throw new RequestError(404, 'NOT_FOUND');
  if (minutes.state !== 'draft') throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  if (minutes.author_account === actor.accountId) throw new RequestError(403, 'SELF_APPROVAL');
  const [resolutions] = await db.execute<RowDataPacket[]>(
    `SELECT position,text,method,votes_for,votes_against,abstentions,casting_vote,elected,outcome
     FROM governance_resolution WHERE meeting_id=? ORDER BY position`, [meeting.id],
  );
  const digest = fingerprint({ body: minutes.body, resolutions: resolutions.map((row) => ({ ...row })) });
  await db.execute(
    `UPDATE governance_minutes SET state='approved',digest=?,approver_account=?,approved_at=UTC_TIMESTAMP(3)
     WHERE meeting_id=? AND version=?`, [digest, actor.accountId, meeting.id, version],
  );
  if (meeting.quorum_met) {
    const framework = await requireFramework(db, context.organisationId, today);
    await triggerObligations(db, framework.rules, { organisationId: context.organisationId, trigger: 'minutes.approved',
      organ: meeting.organ_code, triggerType: 'minutes.approved', triggerId: meeting.id, occurredAt: new Date() });
  }
  await operation.log('governance.minutes-approved', meeting.id);
  return { digest };
}

export async function operateMeeting(pool: Pool, config: AssociationConfig, input: unknown, channel: Channel) {
  const parsed = commands.safeParse(input);
  if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
  const command = parsed.data;
  return governed(pool, config, channel, false, async (operation): Promise<
    { id: string; outcome?: string; quorumMet?: boolean } | { version: number } | { digest: string } | { done: true }
  > => {
    if (command.action === 'meeting.create') return create(operation, command);
    const { db, context, actor } = operation;
    const meeting = await requireMeeting(db, context.organisationId, command.meetingId);
    if (command.action === 'meeting.acknowledge') {
      // Reading a convocation is not proof that it was transmitted.
      if (!actor) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
      expect(meeting, 'convened', 'open');
      const [result] = await db.execute<ResultSetHeader>(
        `UPDATE governance_elector SET acknowledged_at=COALESCE(acknowledged_at,UTC_TIMESTAMP(3))
         WHERE meeting_id=? AND person_id=?`, [meeting.id, actor.personId],
      );
      if (!result.affectedRows) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
      return { done: true };
    }
    await operation.require(command.action === 'minutes.approve' ? 'meeting.certify' : 'meeting.manage', meeting.organ_id);
    switch (command.action) {
      case 'meeting.recall': return recall(operation, meeting, command);
      case 'meeting.resolve': return resolve(operation, meeting, command);
      case 'meeting.close': {
        const result = await close(operation, meeting);
        await operation.log('governance.meeting-closed', meeting.id);
        return result;
      }
      case 'minutes.save': return saveMinutes(operation, meeting, command.body);
      case 'minutes.approve': return approveMinutes(operation, meeting, command.version);
      case 'meeting.convene': await convene(operation, meeting); break;
      case 'meeting.attendance': await attendance(operation, meeting, command); break;
      case 'meeting.notice': {
        expect(meeting, 'convened');
        for (const person of new Set(command.personIds)) {
          const [result] = await db.execute<ResultSetHeader>(
            `UPDATE governance_elector SET notice_at=UTC_TIMESTAMP(3),notice_channel=?,notice_ref=?
             WHERE meeting_id=? AND person_id=? AND notice_at IS NULL`,
            [command.channel, command.reference, meeting.id, person],
          );
          if (!result.affectedRows) throw new RequestError(409, 'NOT_ENTITLED');
        }
        break;
      }
      case 'meeting.open': {
        expect(meeting, 'convened');
        if (fromSql(meeting.scheduled_at) > new Date()) throw new RequestError(409, 'REQUEST_NOT_EFFECTIVE');
        if ((await electors(db, meeting.id)).some((entry) => !entry.notice_at)) {
          throw new RequestError(409, 'NOTICE_PROOF_MISSING');
        }
        await db.execute("UPDATE governance_meeting SET state='open',opened_at=UTC_TIMESTAMP(3) WHERE id=?", [meeting.id]);
        break;
      }
      case 'meeting.cancel': {
        expect(meeting, 'draft', 'convened');
        await db.execute("UPDATE governance_meeting SET state='cancelled' WHERE id=?", [meeting.id]);
        break;
      }
    }
    await operation.log('governance.' + command.action.replace('.', '-'), meeting.id,
      'reference' in command ? command.reference : undefined);
    return { id: meeting.id };
  });
}
