import { randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { reference, requirePerson, sqlTime } from '../identity/access.ts';
import { journalIdentity } from '../identity/context.ts';
import { knownConstraints, qualifiedConstraints, violations } from './constraints.ts';
import { compositionIssues } from './composition.ts';
import { governed, organInstances, requireOrganRecord, targetOrgan } from './context.ts';
import type { Channel, Operation } from './context.ts';
import { buildDossier, dossierFormat, sha256 } from './dossier.ts';
import { eligibilityIssues } from './eligibility.ts';
import { attributionsOf, frameworkVersion, functionRule, json, meetingRules, organRule, requireFramework } from './framework.ts';
import type { Framework } from './framework.ts';
import { addObligation, triggerObligations } from './obligations.ts';
import { countedTwice } from '../identity/civil.ts';
import { personRecords } from './persons.ts';
import type { PersonRecords } from './persons.ts';
import { sitting } from './recount.ts';
import { addDays, electedCandidates, fromSql, quorumMet, voteOutcome } from './rules.ts';
import { assertDomainReady } from '../takeover/records.ts';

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
  z.strictObject({ action: z.literal('meeting.receipt'), meetingId: id, personId: id, receivedAt: z.iso.datetime(),
    channel: z.enum(['hand', 'post', 'email', 'posting', 'other']), reference }),
  z.strictObject({ action: z.literal('meeting.notice-rectify'), meetingId: id, personId: id, reference,
    reason: z.string().trim().min(1).max(300), sentAt: z.iso.datetime().optional(), receivedAt: z.iso.datetime().optional(),
    withdraw: z.enum(['receipt', 'notice']).optional() }),
  z.strictObject({ action: z.literal('meeting.review'), meetingId: id, reference }),
  z.strictObject({ action: z.literal('meeting.notice'), meetingId: id, personIds: z.array(id).min(1).max(2000),
    channel: z.enum(['hand', 'post', 'email', 'posting', 'other']), reference,
    sentAt: z.iso.datetime().optional(), receivedAt: z.iso.datetime().optional() }),
  z.strictObject({ action: z.literal('meeting.acknowledge'), meetingId: id }),
  z.strictObject({ action: z.literal('meeting.open'), meetingId: id }),
  z.strictObject({ action: z.literal('meeting.attendance'), meetingId: id, entries: z.array(z.strictObject({
    personId: id, status: z.enum(['present', 'proxy', 'absent']), proxyHolderId: id.optional(),
  })).min(1).max(2000), reference }),
  z.strictObject({ action: z.literal('meeting.resolve'), meetingId: id, position: z.int().min(1).max(40),
    text: z.string().trim().min(1).max(2000), method: z.enum(['open', 'secret']),
    votesFor: amount.default(0), votesAgainst: amount.default(0), abstentions: amount.default(0),
    castingVote: z.enum(['for', 'against']).optional(),
    election: z.strictObject({ organ: code, function: code, organId: id.optional(), seats: z.int().min(1).max(100),
      tallies: z.array(z.strictObject({ personId: id, votes: amount, eligibilityReference: reference.optional() }))
        .min(1).max(200) }).optional(),
    designation: z.strictObject({ organ: code, function: code, organId: id.optional(),
      people: z.array(z.strictObject({ personId: id, eligibilityReference: reference.optional() })).min(1).max(100) }).optional(),
    execution: z.strictObject({ organ: code, function: code, organId: id.optional(), dueAt: z.iso.datetime(),
      evidence: z.string().trim().min(1).max(300) }).optional() }),
  z.strictObject({ action: z.literal('meeting.close'), meetingId: id }),
  z.strictObject({ action: z.literal('meeting.cancel'), meetingId: id, reference }),
  z.strictObject({ action: z.literal('minutes.save'), meetingId: id, body: z.string().trim().min(1).max(20_000),
    reason: z.string().trim().min(1).max(300).optional() }),
  z.strictObject({ action: z.literal('minutes.approve'), meetingId: id, version: z.int().min(1) }),
]);
type Command = z.infer<typeof commands>;
type Of<A extends Command['action']> = Extract<Command, { action: A }>;

export type Meeting = RowDataPacket & {
  id: string; organ_id: string; organ_code: string; framework_version: number; kind: 'ordinary' | 'extraordinary';
  previous_id: string | null; scheduled_at: string; place: string; agenda: unknown; rules: unknown;
  state: 'draft' | 'convened' | 'open' | 'closed' | 'cancelled'; quorum_met: number | null;
  reviewed_version: number | null; convened_at: string | null;
};
type Elector = RowDataPacket & {
  person_id: string; voting: number; notice_at: string | null; notice_sent_at: string | null;
  notice_received_at: string | null; attendance: 'present' | 'proxy' | 'absent' | null;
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
    `SELECT person_id,voting,notice_at,notice_sent_at,notice_received_at,attendance
     FROM governance_elector WHERE meeting_id=?`, [meeting],
  );
  return rows;
}

export function attendanceCount(
  list: readonly { person_id: string; voting: number; attendance: string | null }[], persons: PersonRecords,
) {
  const voting = list.filter((entry) => entry.voting);
  const count = (entries: typeof voting) => new Set(entries.map((entry) => persons.key(entry.person_id))).size;
  return { electors: count(voting),
    represented: count(voting.filter((entry) => entry.attendance === 'present' || entry.attendance === 'proxy')) };
}

function hasQuorum(meeting: Meeting, count: ReturnType<typeof attendanceCount>) {
  const rules = meetingRules.parse(json(meeting.rules));
  const second = meeting.previous_id ? rules.secondCall : undefined;
  return quorumMet(count.represented, count.electors, second?.quorum ?? rules.quorum, Boolean(second?.quorumWaived));
}

// Why a pending procedure may not go on under the version it holds.
export async function reviewReason(
  db: PoolConnection, meeting: Meeting, organisation: string, today: string,
  constraints: Parameters<typeof violations>[1],
) {
  if (meeting.state === 'closed' || meeting.state === 'cancelled') return undefined;
  const held = await frameworkVersion(db, organisation, meeting.framework_version);
  if (violations(held.rules, constraints).length) return 'inapplicable' as const;
  const current = await requireFramework(db, organisation, today);
  const seen = Math.max(meeting.framework_version, meeting.reviewed_version ?? 0);
  if (current.version <= seen) return undefined;
  // Nothing has been issued for a draft: it is always brought up to date.
  if (meeting.state === 'draft') return 'draft' as const;
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT version FROM governance_framework WHERE organisation_id=? AND version>? AND version<=?
     AND pending_policy='review' AND effective_from<=? AND effect_state='effective'`, [organisation, seen, current.version, today],
  );
  return rows.length ? 'superseded' as const : undefined;
}

async function assertApplicable(operation: Operation, meeting: Meeting) {
  const { db, config, context, today } = operation;
  const constraints = qualifiedConstraints(config, context);
  if (await reviewReason(db, meeting, context.organisationId, today, constraints)) {
    throw new RequestError(409, 'GOVERNANCE_REVIEW_REQUIRED');
  }
}

// A procedure keeps one version from start to end; adopting or keeping one is an explicit, recorded act.
async function review(operation: Operation, meeting: Meeting) {
  expect(meeting, 'draft', 'convened', 'open');
  const { db, config, context, today } = operation;
  const current = await requireFramework(db, context.organisationId, today);
  const constraints = qualifiedConstraints(config, context);
  if (meeting.state === 'draft') {
    if (violations(current.rules, constraints).length) throw new RequestError(409, 'GOVERNANCE_CONSTRAINT_VIOLATION');
    const rules = organRule(current.rules, meeting.organ_code).meetings;
    await db.execute('UPDATE governance_meeting SET framework_version=?,reviewed_version=?,rules=? WHERE id=?',
      [current.version, current.version, JSON.stringify(rules), meeting.id]);
    return;
  }
  const held = await frameworkVersion(db, context.organisationId, meeting.framework_version);
  // Inapplicable rules cannot be confirmed: the meeting is cancelled and convened again.
  if (violations(held.rules, constraints).length) throw new RequestError(409, 'GOVERNANCE_CONSTRAINT_VIOLATION');
  await db.execute('UPDATE governance_meeting SET reviewed_version=? WHERE id=?', [current.version, meeting.id]);
}

function expect(meeting: Meeting, ...states: Meeting['state'][]) {
  if (!states.includes(meeting.state)) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
}

async function create(operation: Operation, command: Of<'meeting.create'>) {
  const { db, context, today } = operation;
  const organ = await requireOrganRecord(db, context.organisationId, command.organId);
  await operation.require('meeting.manage', organ.id);
  const framework = await requireFramework(db, context.organisationId, today);
  if (violations(framework.rules, qualifiedConstraints(operation.config, context)).length) {
    throw new RequestError(409, 'GOVERNANCE_REVIEW_REQUIRED');
  }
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
  if (new Date(command.scheduledAt) > addDays(fromSql(meeting.scheduled_at), rules.secondCall.maxDays)) {
    throw new RequestError(409, 'SECOND_CALL_EXPIRED');
  }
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

function noticeDays(meeting: Meeting) {
  const rules = meetingRules.parse(json(meeting.rules));
  if (meeting.previous_id) return rules.secondCall?.noticeDays ?? 0;
  return meeting.kind === 'ordinary' ? rules.ordinaryNoticeDays : rules.extraordinaryNoticeDays;
}

// The second meeting itself, planned or actually opened, stays within the delay after the first one.
async function assertSecondCall(db: PoolConnection, meeting: Meeting, now: Date) {
  if (!meeting.previous_id) return;
  const [previous] = await db.execute<(RowDataPacket & { scheduled_at: string })[]>(
    'SELECT scheduled_at FROM governance_meeting WHERE id=?', [meeting.previous_id],
  );
  const limit = addDays(fromSql(previous[0]!.scheduled_at), meetingRules.parse(json(meeting.rules)).secondCall!.maxDays);
  if (now > limit || fromSql(meeting.scheduled_at) > limit) throw new RequestError(409, 'SECOND_CALL_EXPIRED');
}

// Delays are counted in elapsed days from the event that the recorded rules retain.
async function assertNotified(db: PoolConnection, meeting: Meeting) {
  const rules = meetingRules.parse(json(meeting.rules));
  const scheduled = fromSql(meeting.scheduled_at);
  for (const entry of await electors(db, meeting.id)) {
    const event = rules.noticeFrom === 'receipt' ? entry.notice_received_at : entry.notice_sent_at ?? entry.notice_at;
    if (!entry.notice_at || !event) throw new RequestError(409, 'NOTICE_PROOF_MISSING');
    if (addDays(fromSql(event), noticeDays(meeting)) > scheduled) throw new RequestError(409, 'NOTICE_PERIOD');
  }
}

type Proof = RowDataPacket & {
  notice_at: string | null; notice_sent_at: string | null; notice_received_at: string | null;
  notice_channel: string | null; notice_ref: string | null; notice_received_channel: string | null;
  notice_received_ref: string | null;
};

async function requireProof(db: PoolConnection, meeting: string, person: string) {
  const [rows] = await db.execute<Proof[]>(
    `SELECT notice_at,notice_sent_at,notice_received_at,notice_channel,notice_ref,notice_received_channel,
      notice_received_ref FROM governance_elector WHERE meeting_id=? AND person_id=? FOR UPDATE`, [meeting, person],
  );
  if (!rows[0]) throw new RequestError(409, 'NOT_ENTITLED');
  return rows[0];
}

// A declared date never precedes the convocation, the sending, nor follows its recording.
function assertNoticeDates(meeting: Meeting, sent: Date, received?: Date) {
  const now = new Date();
  if (sent > now || sent < fromSql(meeting.convened_at!) || received && (received > now || received < sent)) {
    throw new RequestError(422, 'NOTICE_DATE_INVALID');
  }
}

async function notice(operation: Operation, meeting: Meeting, command: Of<'meeting.notice'>) {
  expect(meeting, 'convened');
  const sent = command.sentAt ? new Date(command.sentAt) : new Date();
  const received = command.receivedAt ? new Date(command.receivedAt) : undefined;
  assertNoticeDates(meeting, sent, received);
  const persons = [...new Set(command.personIds)];
  for (const person of persons) {
    if ((await requireProof(operation.db, meeting.id, person)).notice_at) {
      throw new RequestError(409, 'NOTICE_ALREADY_RECORDED');
    }
    await operation.db.execute(
      `UPDATE governance_elector SET notice_at=UTC_TIMESTAMP(3),notice_sent_at=?,notice_received_at=?,
       notice_channel=?,notice_ref=? WHERE meeting_id=? AND person_id=?`,
      [sqlTime(sent.toISOString()), received ? sqlTime(received.toISOString()) : null, command.channel,
        command.reference, meeting.id, person],
    );
  }
  await operation.log('governance.meeting-notice', meeting.id, command.reference, { personIds: persons,
    sentAt: sent.toISOString(), receivedAt: received?.toISOString() ?? null, channel: command.channel });
  return { id: meeting.id };
}

// The proofs are frozen once minutes are approved on them.
async function assertProofsOpen(db: PoolConnection, meeting: Meeting) {
  const [rows] = await db.execute<RowDataPacket[]>(
    "SELECT version FROM governance_minutes WHERE meeting_id=? AND state='approved' LIMIT 1", [meeting.id],
  );
  if (rows.length) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
}

// Completes a sending proof with its receipt, days later if need be. Nothing already recorded changes.
async function receipt(operation: Operation, meeting: Meeting, command: Of<'meeting.receipt'>) {
  expect(meeting, 'convened', 'open', 'closed');
  await assertProofsOpen(operation.db, meeting);
  const proof = await requireProof(operation.db, meeting.id, command.personId);
  const sent = proof.notice_sent_at ?? proof.notice_at;
  if (!sent) throw new RequestError(409, 'NOTICE_PROOF_MISSING');
  if (proof.notice_received_at) throw new RequestError(409, 'NOTICE_ALREADY_RECORDED');
  const received = new Date(command.receivedAt);
  assertNoticeDates(meeting, fromSql(sent), received);
  await operation.db.execute(
    `UPDATE governance_elector SET notice_received_at=?,notice_received_channel=?,notice_received_ref=?,
     notice_received_recorded_at=UTC_TIMESTAMP(3) WHERE meeting_id=? AND person_id=?`,
    [sqlTime(command.receivedAt), command.channel, command.reference, meeting.id, command.personId],
  );
  await operation.log('governance.meeting-receipt', meeting.id, command.reference,
    { personId: command.personId, receivedAt: command.receivedAt, channel: command.channel });
  return { id: meeting.id };
}

// An entry error is corrected before the meeting opens, with a reason; the former values stay in the history.
async function rectifyNotice(operation: Operation, meeting: Meeting, command: Of<'meeting.notice-rectify'>) {
  expect(meeting, 'convened');
  const { db } = operation;
  const proof = await requireProof(db, meeting.id, command.personId);
  if (!proof.notice_at) throw new RequestError(409, 'NOTICE_PROOF_MISSING');
  const changes = Boolean(command.sentAt) || Boolean(command.receivedAt);
  if (changes === Boolean(command.withdraw)) throw new RequestError(422, 'INVALID_INPUT');
  if (command.withdraw === 'notice') {
    await db.execute(
      `UPDATE governance_elector SET notice_at=NULL,notice_sent_at=NULL,notice_channel=NULL,notice_ref=NULL,
       notice_received_at=NULL,notice_received_channel=NULL,notice_received_ref=NULL,notice_received_recorded_at=NULL
       WHERE meeting_id=? AND person_id=?`, [meeting.id, command.personId],
    );
  } else if (command.withdraw === 'receipt') {
    if (!proof.notice_received_at) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
    await db.execute(
      `UPDATE governance_elector SET notice_received_at=NULL,notice_received_channel=NULL,notice_received_ref=NULL,
       notice_received_recorded_at=NULL WHERE meeting_id=? AND person_id=?`, [meeting.id, command.personId],
    );
  } else {
    if (command.receivedAt && !proof.notice_received_at) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
    const sent = command.sentAt ? new Date(command.sentAt) : fromSql(proof.notice_sent_at ?? proof.notice_at);
    const received = command.receivedAt ? new Date(command.receivedAt)
      : proof.notice_received_at ? fromSql(proof.notice_received_at) : undefined;
    assertNoticeDates(meeting, sent, received);
    await db.execute(
      'UPDATE governance_elector SET notice_sent_at=?,notice_received_at=? WHERE meeting_id=? AND person_id=?',
      [sqlTime(sent.toISOString()), received ? sqlTime(received.toISOString()) : null, meeting.id, command.personId],
    );
  }
  await operation.log('governance.meeting-notice-rectify', meeting.id, command.reference, {
    personId: command.personId, reason: command.reason, withdraw: command.withdraw ?? null,
    sentAt: command.sentAt ?? null, receivedAt: command.receivedAt ?? null, former: { ...proof },
  });
  return { id: meeting.id };
}

async function assertOneVoicePerPerson(operation: Operation, list: readonly Elector[]) {
  const voting = list.filter((entry) => entry.voting).map((entry) => entry.person_id);
  if (await countedTwice(operation.db, operation.context.organisationId, voting)) {
    throw new RequestError(409, 'DUPLICATE_SUSPECTED');
  }
}

async function convene(operation: Operation, meeting: Meeting) {
  expect(meeting, 'draft');
  await assertApplicable(operation, meeting);
  const { db, context } = operation;
  // The list of those entitled to sit is frozen here: it must rest on a verified composition.
  await assertDomainReady(db, context.organisationId, 'governance');
  const now = new Date();
  const scheduled = fromSql(meeting.scheduled_at);
  await assertSecondCall(db, meeting, now);
  if (scheduled <= now || scheduled < addDays(now, noticeDays(meeting))) throw new RequestError(409, 'NOTICE_PERIOD');
  // Only a new convocation is checked. Previous snapshots are never reclassified under later rules.
  const framework = await frameworkVersion(db, context.organisationId, meeting.framework_version);
  const rule = organRule(framework.rules, meeting.organ_code);
  const [members] = await db.execute<(RowDataPacket & { category: string; voting: number; ended_at: string | null })[]>(
    'SELECT category,voting,ended_at FROM governance_member WHERE organ_id=? AND ended_at IS NULL FOR UPDATE', [meeting.organ_id]);
  if (compositionIssues(rule, members).length) throw new RequestError(409, 'GOVERNANCE_COMPOSITION_REVIEW_REQUIRED');
  // The list of entitled members is frozen at convocation.
  const [result] = await db.execute<ResultSetHeader>(
    `INSERT INTO governance_elector (meeting_id,person_id,category,voting)
     SELECT ?,person_id,category,voting FROM governance_member WHERE organ_id=? AND ended_at IS NULL`,
    [meeting.id, meeting.organ_id],
  );
  if (!result.affectedRows || !(await electors(db, meeting.id)).some((entry) => entry.voting)) {
    throw new RequestError(409, 'MEMBER_REQUIRED');
  }
  await assertOneVoicePerPerson(operation, await electors(db, meeting.id));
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
  const persons = await personRecords(db, operation.context.organisationId);
  const [proxies] = await db.execute<(RowDataPacket & {
    person_id: string; proxy_holder: string; voting: number; holder_voting: number | null;
    holder_attendance: string | null;
  })[]>(
    `SELECT e.person_id,e.proxy_holder,e.voting,h.voting AS holder_voting,h.attendance AS holder_attendance
     FROM governance_elector e LEFT JOIN governance_elector h
       ON h.meeting_id=e.meeting_id AND h.person_id=e.proxy_holder
     WHERE e.meeting_id=? AND e.attendance='proxy'`, [meeting.id],
  );
  // The limit is per person, whichever of their records holds the proxies.
  const held = new Map<string, Set<string>>();
  for (const entry of proxies) {
    const holder = persons.key(entry.proxy_holder);
    held.set(holder, (held.get(holder) ?? new Set()).add(persons.key(entry.person_id)));
  }
  if (proxies.some((entry) => !entry.voting || !entry.holder_voting || entry.holder_attendance !== 'present') ||
    [...held.values()].some((principals) => principals.size > rules.maxProxiesPerHolder)) {
    throw new RequestError(422, 'PROXY_INVALID');
  }
}

async function chairPresent(db: PoolConnection, meeting: Meeting, chair: { organ: string; function: string }) {
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT f.id FROM governance_office f JOIN governance_organ o ON o.id=f.organ_id
     JOIN governance_elector e ON e.person_id=f.person_id AND e.meeting_id=?
     WHERE o.code=? AND f.function_code=? AND (o.code<>? OR o.id=?) AND f.ended_at IS NULL
     AND e.attendance='present' AND e.voting=1 AND f.effect_pending=FALSE
     AND f.starts_at<=UTC_TIMESTAMP(3) AND f.ends_at>UTC_TIMESTAMP(3)`,
    [meeting.id, chair.organ, chair.function, meeting.organ_code, meeting.organ_id],
  );
  return rows.length > 0;
}

type Target = { organ: string; function: string; organId?: string };
type Candidate = { personId: string; eligibilityReference?: string };

// Only the competent organ, for the very instance concerned, attributes a function; candidates must be eligible.
async function attributionTarget(
  operation: Operation, meeting: Meeting, framework: Framework, mode: 'election' | 'designation',
  target: Target, candidates: readonly Candidate[],
) {
  const { db, context } = operation;
  const rule = functionRule(framework.rules, target.organ, target.function);
  if (!attributionsOf(rule).some((way) => way.mode === mode && way.organ === meeting.organ_code)) {
    throw new RequestError(409, attributionsOf(rule).some((way) => way.mode === mode)
      ? 'ORGAN_NOT_COMPETENT' : 'ATTRIBUTION_MODE_FORBIDDEN');
  }
  const organ = target.organ === meeting.organ_code && !target.organId
    ? await requireOrganRecord(db, context.organisationId, meeting.organ_id)
    : await targetOrgan(db, context.organisationId, target.organ, target.organId);
  if (target.organ === meeting.organ_code && organ.id !== meeting.organ_id) {
    throw new RequestError(409, 'ORGAN_NOT_COMPETENT');
  }
  if (new Set(candidates.map((entry) => entry.personId)).size !== candidates.length) {
    throw new RequestError(422, 'INVALID_INPUT');
  }
  // Two records of one person would give them two candidacies or two seats.
  if (await countedTwice(db, context.organisationId, candidates.map((entry) => entry.personId))) {
    throw new RequestError(409, 'DUPLICATE_SUSPECTED');
  }
  for (const entry of candidates) {
    await requirePerson(db, context.organisationId, entry.personId);
    if ((await eligibilityIssues(db, context.organisationId, rule, organ, entry.personId)).length ||
      rule.eligibility?.attestation && !entry.eligibilityReference) throw new RequestError(409, 'NOT_ELIGIBLE');
  }
  return { rule, organ };
}

async function resolve(operation: Operation, meeting: Meeting, command: Of<'meeting.resolve'>) {
  expect(meeting, 'open');
  await assertApplicable(operation, meeting);
  const { db, context } = operation;
  const rules = meetingRules.parse(json(meeting.rules));
  const framework = await frameworkVersion(db, context.organisationId, meeting.framework_version);
  const list = await electors(db, meeting.id);
  const count = attendanceCount(list, await personRecords(db, context.organisationId));
  if (!hasQuorum(meeting, count)) throw new RequestError(409, 'QUORUM_NOT_MET');
  // Only those present or represented vote: a duplicate that does not sit changes the count, not the vote.
  await assertOneVoicePerPerson(operation, list.filter((entry) => entry.attendance === 'present' || entry.attendance === 'proxy'));
  const item = agendaSchema.parse(json(meeting.agenda))[command.position - 1];
  if (!item || item.kind === 'information' || (item.kind === 'election') !== Boolean(command.election) ||
    command.designation && item.kind !== 'decision') throw new RequestError(422, 'INVALID_INPUT');
  if (rules.secretKinds.includes(item.kind) && command.method !== 'secret') {
    throw new RequestError(422, 'SECRET_BALLOT_REQUIRED');
  }
  let outcome: 'adopted' | 'rejected' | 'inconclusive';
  let attributed: { mode: 'election' | 'designation'; organ: string; function: string; candidates: readonly Candidate[] } | undefined;
  let elected: string[] | undefined;
  if (command.election) {
    const { tallies, seats } = command.election;
    const { rule, organ } = await attributionTarget(operation, meeting, framework, 'election', command.election, tallies);
    if (seats > rule.seats) throw new RequestError(422, 'INVALID_INPUT');
    if (tallies.some((entry) => entry.votes > count.represented) || command.castingVote ||
      tallies.reduce((sum, entry) => sum + entry.votes, 0) > count.represented * seats) {
      throw new RequestError(422, 'VOTE_COUNT_INVALID');
    }
    elected = electedCandidates(tallies, seats);
    outcome = elected ? 'adopted' : 'inconclusive';
    attributed = { mode: 'election', organ: organ.id, function: command.election.organ + '.' + rule.code, candidates: tallies };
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
    if (command.designation) {
      const { people } = command.designation;
      const { rule, organ } = await attributionTarget(operation, meeting, framework, 'designation', command.designation, people);
      if (people.length > rule.seats) throw new RequestError(422, 'INVALID_INPUT');
      if (outcome === 'adopted') elected = people.map((entry) => entry.personId);
      attributed = { mode: 'designation', organ: organ.id, function: command.designation.organ + '.' + rule.code, candidates: people };
    }
  }
  const [existing] = await db.execute<RowDataPacket[]>(
    'SELECT id FROM governance_resolution WHERE meeting_id=? AND position=?', [meeting.id, command.position],
  );
  if (existing.length) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  const resolution = randomUUID();
  const attestations = attributed?.candidates.flatMap((entry) => entry.eligibilityReference
    ? [{ personId: entry.personId, reference: entry.eligibilityReference }] : []);
  await db.execute(
    `INSERT INTO governance_resolution (id,meeting_id,position,text,method,votes_for,votes_against,abstentions,
      casting_vote,function_code,tallies,elected,outcome,mode,target_organ_id,eligibility)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [resolution, meeting.id, command.position, command.text, command.method, command.votesFor, command.votesAgainst,
      command.abstentions, command.castingVote ?? null, attributed?.function ?? null,
      command.election ? JSON.stringify(command.election.tallies.map(({ personId, votes }) => ({ personId, votes }))) : null,
      elected ? JSON.stringify(elected) : null, outcome, attributed?.mode ?? null, attributed?.organ ?? null,
      attestations?.length ? JSON.stringify(attestations) : null],
  );
  if (command.execution && outcome === 'adopted') {
    const { organ, function: target, dueAt, evidence } = command.execution;
    functionRule(framework.rules, organ, target);
    const instances = await organInstances(db, context.organisationId, organ);
    const responsible = organ === meeting.organ_code && !command.execution.organId ? meeting.organ_id
      : command.execution.organId || instances.length > 1
        ? (await targetOrgan(db, context.organisationId, organ, command.execution.organId)).id : instances[0]?.id ?? null;
    const title = command.text.slice(0, 250);
    await addObligation(db, { organisationId: context.organisationId, code: 'decision', trigger: 'resolution',
      triggerId: resolution, title: { fr: title, ar: title }, source: { kind: 'decision', resolution },
      responsible: { organ, function: target, organId: responsible }, frameworkVersion: meeting.framework_version,
      dueAt: new Date(dueAt), evidence });
  }
  await operation.log('governance.resolution', resolution);
  return { id: resolution, outcome };
}

// Events of a meeting create the obligations of the version that the meeting holds, within the law in force.
async function meetingObligations(operation: Operation, meeting: Meeting, trigger: 'meeting.closed' | 'minutes.approved') {
  const { db, config, context } = operation;
  const framework = await frameworkVersion(db, context.organisationId, meeting.framework_version);
  await triggerObligations(db, framework, knownConstraints(config, context), { organisationId: context.organisationId, trigger,
    organ: { id: meeting.organ_id, code: meeting.organ_code }, triggerType: trigger, triggerId: meeting.id,
    occurredAt: new Date() });
}

async function close(operation: Operation, meeting: Meeting) {
  expect(meeting, 'open');
  const { db } = operation;
  const persons = await personRecords(db, operation.context.organisationId);
  const counted = await sitting(db, meeting.id, persons);
  const met = counted.quorum;
  await db.execute("UPDATE governance_meeting SET state='closed',quorum_met=?,closed_at=UTC_TIMESTAMP(3) WHERE id=?",
    [met, meeting.id]);
  if (counted.doubled) {
    await operation.log('governance.meeting-duplicate', meeting.id, undefined,
      { doubled: counted.doubled, electors: counted.electors, represented: counted.represented, quorumMet: met });
  }
  if (met) await meetingObligations(operation, meeting, 'meeting.closed');
  return { id: meeting.id, quorumMet: met };
}

async function saveMinutes(operation: Operation, meeting: Meeting, command: Of<'minutes.save'>) {
  expect(meeting, 'closed');
  const { db, actor } = operation;
  if (!actor) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
  const [rows] = await db.execute<(RowDataPacket & { version: number; state: string })[]>(
    'SELECT version,state FROM governance_minutes WHERE meeting_id=? ORDER BY version DESC LIMIT 2', [meeting.id],
  );
  const last = rows[0];
  // An approved version is immutable: a correction is a new, motivated version that names the one it corrects.
  const approved = rows.find((row) => row.state === 'approved');
  if (approved && !command.reason) throw new RequestError(422, 'CORRECTION_REASON_REQUIRED');
  const version = last?.state === 'draft' ? last.version : (last?.version ?? 0) + 1;
  await db.execute(
    `INSERT INTO governance_minutes (meeting_id,version,body,state,author_account,rectifies_version,correction_reason)
     VALUES (?,?,?,'draft',?,?,?) ON DUPLICATE KEY UPDATE body=VALUES(body),author_account=VALUES(author_account),
     correction_reason=VALUES(correction_reason)`,
    [meeting.id, version, command.body, actor.accountId, approved?.version ?? null, approved ? command.reason! : null],
  );
  await operation.log('governance.minutes-saved', meeting.id);
  return { version };
}

async function approveMinutes(operation: Operation, meeting: Meeting, version: number) {
  const { db, context, actor } = operation;
  if (!actor) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
  const [rows] = await db.execute<(RowDataPacket & { state: string; author_account: string })[]>(
    'SELECT state,author_account FROM governance_minutes WHERE meeting_id=? AND version=? FOR UPDATE',
    [meeting.id, version],
  );
  const minutes = rows[0];
  if (!minutes) throw new RequestError(404, 'NOT_FOUND');
  if (minutes.state !== 'draft') throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  if (minutes.author_account === actor.accountId) throw new RequestError(403, 'SELF_APPROVAL');
  await db.execute(
    `UPDATE governance_minutes SET state='approved',approver_account=?,approved_at=UTC_TIMESTAMP(3)
     WHERE meeting_id=? AND version=?`, [actor.accountId, meeting.id, version],
  );
  await operation.log('governance.minutes-approval', meeting.id);
  const content = await buildDossier(db, meeting.id, version);
  const digest = sha256(content);
  await db.execute('INSERT INTO governance_dossier (meeting_id,minutes_version,format,content,digest) VALUES (?,?,?,?,?)',
    [meeting.id, version, dossierFormat, content, digest]);
  await db.execute('UPDATE governance_minutes SET digest=? WHERE meeting_id=? AND version=?', [digest, meeting.id, version]);
  if (meeting.quorum_met) await meetingObligations(operation, meeting, 'minutes.approved');
  await journalIdentity(db, context, { actor: actor.accountId, action: 'governance.minutes-approved', subject: meeting.id,
    reference: digest });
  return { digest };
}

const permissions = {
  'meeting.recall': 'meeting.manage', 'meeting.convene': 'meeting.manage', 'meeting.notice': 'meeting.manage',
  'meeting.cancel': 'meeting.manage', 'meeting.open': 'meeting.manage', 'meeting.review': 'meeting.certify',
  'meeting.receipt': 'meeting.manage', 'meeting.notice-rectify': 'meeting.certify',
  'meeting.attendance': 'meeting.record', 'meeting.resolve': 'meeting.record', 'meeting.close': 'meeting.record',
  'minutes.save': 'meeting.record', 'minutes.approve': 'meeting.certify',
} as const;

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
    await operation.require(permissions[command.action], meeting.organ_id);
    switch (command.action) {
      case 'meeting.recall': return recall(operation, meeting, command);
      case 'meeting.resolve': return resolve(operation, meeting, command);
      case 'meeting.close': {
        const result = await close(operation, meeting);
        await operation.log('governance.meeting-closed', meeting.id);
        return result;
      }
      case 'minutes.save': return saveMinutes(operation, meeting, command);
      case 'minutes.approve': return approveMinutes(operation, meeting, command.version);
      case 'meeting.convene': await convene(operation, meeting); break;
      case 'meeting.review': await review(operation, meeting); break;
      case 'meeting.attendance': await attendance(operation, meeting, command); break;
      case 'meeting.notice': return notice(operation, meeting, command);
      case 'meeting.receipt': return receipt(operation, meeting, command);
      case 'meeting.notice-rectify': return rectifyNotice(operation, meeting, command);
      case 'meeting.open': {
        expect(meeting, 'convened');
        await assertApplicable(operation, meeting);
        const now = new Date();
        if (fromSql(meeting.scheduled_at) > now) throw new RequestError(409, 'REQUEST_NOT_EFFECTIVE');
        await assertSecondCall(db, meeting, now);
        await assertNotified(db, meeting);
        await db.execute("UPDATE governance_meeting SET state='open',opened_at=UTC_TIMESTAMP(3) WHERE id=?", [meeting.id]);
        break;
      }
      case 'meeting.cancel': {
        expect(meeting, 'draft', 'convened');
        await db.execute(
          "UPDATE governance_meeting SET state='cancelled',cancelled_at=UTC_TIMESTAMP(3),cancel_reference=? WHERE id=?",
          [command.reference, meeting.id],
        );
        break;
      }
    }
    await operation.log('governance.' + command.action.replace('.', '-'), meeting.id,
      'reference' in command ? command.reference : undefined);
    return { id: meeting.id };
  });
}
