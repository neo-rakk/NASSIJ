// Staff operations of lot 3. Every command is authorised server-side and journalled; histories are closed, never erased.
import { randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { individualActor, liveGrants, reference, requirePerson, sqlTime } from '../identity/access.ts';
import type { Permission } from '../identity/access.ts';
import { admitMember, latestMembership } from '../identity/admission.ts';
import { issueInvitation } from '../identity/enrol.ts';
import { assertSingleAccount } from '../identity/people.ts';
import { hasFeature, journalIdentity, requireFeature, requireMutationContext, requireSecurityContext } from '../identity/context.ts';
import type { Context, Rights } from '../identity/context.ts';
import { admissionBlock, ageOn, civilMajority, identityIndex, interestSet, nameKey } from '../identity/civil.ts';
import { assertApplicationSettled, assertGroupFee } from '../finance/fees.ts';
import { belongsToOffer,eventOpen,eventPolicy,issueConfiguredTicket,ticketFromToken,ticketState } from '../cards/tickets.ts';
import { requireScannedCard } from '../cards/service.ts';
import { authorizeScannerScope } from '../cards/scanner-auth.ts';
import { civilToday } from '../profile.ts';
import { claimPerson,sameClaimPerson } from './claims.ts';
import { codeStillRepresents } from './public.ts';
import { campaignAudience, checkCampaignPerson, storedAudience } from './audience.ts';
import type { AudienceRow } from './audience.ts';
import { ageRefusals, conditionList, documentCategory, documentList, fieldList, isSportsClub, offerKind, requireRegistration, seatsTaken, unmetCriteria } from './rules.ts';
import type { ApplicationState, GroupCriteria } from './rules.ts';
import { declare, holderOf, numberOf } from '../identity/nin.ts';
import { open, requireKeys } from '../identity/nin-vault.ts';
import type { NinKeys } from '../identity/nin-vault.ts';
import { recordRetention } from '../identity/retention.ts';
import { representationChangedSince } from '../identity/representation.ts';

const id = z.uuid();
const name = z.string().trim().min(1).max(120);
const age = z.number().int().min(0).max(120);
const capacity = z.number().int().min(1).max(10_000);
const criteria = {
  minAge: age.optional(), maxAge: age.optional(), capacity: capacity.optional(),
  ageRule: z.enum(['mandatory', 'indicative']).default('mandatory'),
  requiredDiscipline: z.string().trim().max(80).optional(), requiredGrade: z.string().trim().max(80).optional(),
  membersRequired: z.boolean().default(false),
  enrolmentRequired: z.boolean().default(false),
  requiredCategory: z.string().trim().max(80).optional(), requiredLevel: z.string().trim().max(80).optional(),
  requiredConditions: z.array(z.string().trim().min(1).max(80)).max(5).default([]),
};
const commands = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('section.create'), label: name, discipline: z.string().trim().max(80).optional(), reference }),
  z.strictObject({ action: z.literal('section.archive'), sectionId: id, reference }),
  z.strictObject({ action: z.literal('group.create'), sectionId: id, label: name, season: z.string().trim().min(1).max(40),
    level: z.string().trim().max(80).optional(), ...criteria, reference }),
  z.strictObject({ action: z.literal('group.update'), groupId: id, label: name, level: z.string().trim().max(80).optional(),
    ...criteria, reference }),
  z.strictObject({ action: z.literal('group.archive'), groupId: id, reference }),
  z.strictObject({ action: z.literal('assignment.start'), groupId: id, personId: id, role: z.enum(['member', 'coach']),
    derogationReference: reference.optional(), reference }),
  z.strictObject({ action: z.literal('person.birth-date'), personId: id, birthDate: z.iso.date(), reference }),
  z.strictObject({ action: z.literal('assignment.end'), assignmentId: id, reference }),
  z.strictObject({ action: z.literal('assignment.transfer'), assignmentId: id, groupId: id,
    derogationReference: reference.optional(), reference }),
  z.strictObject({ action: z.literal('batch.transfer'), groupId: id, targetId: id, runOn: z.iso.date().optional(), reference }),
  z.strictObject({ action: z.literal('batch.cancel'), batchId: id, reference }),
  z.strictObject({ action: z.literal('session.plan'), groupId: id, startsAt: z.iso.datetime(), endsAt: z.iso.datetime(),
    place: z.string().trim().min(1).max(160), weeks: z.number().int().min(1).max(52).default(1), reference }),
  z.strictObject({ action: z.literal('session.plan-advanced'), groupId: id, startsAt: z.iso.datetime(), endsAt: z.iso.datetime(),
    place: z.string().trim().min(1).max(160), occurrences: z.number().int().min(1).max(52),
    intervalDays: z.number().int().min(1).max(90), weekdays: z.array(z.number().int().min(0).max(6)).max(7).optional(),
    skip: z.array(z.iso.date()).max(60).optional(), reference }),
  z.strictObject({ action: z.literal('resource.create'), label: z.string().trim().min(1).max(160), reference }),
  z.strictObject({ action: z.literal('resource.archive'), resourceId: id, reference }),
  z.strictObject({ action: z.literal('resource.close'), resourceId: id, startsAt: z.iso.datetime(), endsAt: z.iso.datetime(),
    reference }),
  z.strictObject({ action: z.literal('session.substitute'), sessionId: id, personId: id, reference }),
  z.strictObject({ action: z.literal('session.offer'), sessionId: id, offerId: id, reference }),
  z.strictObject({ action: z.literal('session.cancel'), sessionId: id, reference }),
  z.strictObject({ action: z.literal('attendance.scan'), sessionId: id, code: z.string().trim().max(100) }),
  z.strictObject({ action: z.literal('attendance.record'), sessionId: id,
    entries: z.array(z.strictObject({ personId: id, status: z.enum(['present', 'absent', 'excused']) })).min(1).max(500) }),
  z.strictObject({ action: z.literal('offer.create'), kind: offerKind, titleFr: z.string().trim().min(1).max(160),
    titleAr: z.string().trim().min(1).max(160), opensOn: z.iso.date(), closesOn: z.iso.date(), groupId: id.optional(),
    capacity: capacity.optional(), minAge: age.optional(), maxAge: age.optional(), membersOnly: z.boolean().default(false),
    feeRequired: z.boolean().default(false), renewal: z.boolean().default(false), audience: campaignAudience.optional(), fields: fieldList.default([]), documents: documentList.default([]), reference }),
  z.strictObject({ action: z.literal('offer.publish'), offerId: id, reference }),
  z.strictObject({ action: z.literal('offer.close'), offerId: id, reference }),
  z.strictObject({ action: z.literal('application.request-info'), applicationId: id, message: z.string().trim().min(1).max(1000) }),
  z.strictObject({ action: z.literal('application.reject'), applicationId: id, message: z.string().trim().min(1).max(1000),
    reference }),
  z.strictObject({ action: z.literal('application.waitlist'), applicationId: id, reference }),
  z.strictObject({ action: z.literal('application.claim.approve'), applicationId:id,claimId:id,distinctReference:reference.optional(),reference }),
  z.strictObject({ action: z.literal('application.claim.reject'), applicationId:id,claimId:id,reference }),
  z.strictObject({ action: z.literal('application.accept'), applicationId: id, personId: z.union([id, z.literal('new')]),
    distinctReference: reference.optional(), reference }),
  z.strictObject({ action: z.literal('application.verify-representation'), applicationId: id,
    representationReference: reference, authorizationReference: reference }),
  z.strictObject({ action: z.literal('application.confirm'), applicationId: id,
    derogationReference: reference.optional(), reference }),
  z.strictObject({ action: z.literal('application.invite-participant'), applicationId: id,
    email: z.email().max(254).transform((value) => value.toLowerCase()).optional(), reference }),
  z.strictObject({ action: z.literal('application.purge-documents'), applicationId: id,
    scope: z.enum(['all', 'due']).default('all'), reference }),
  z.strictObject({ action: z.literal('retention.set'), category: documentCategory,
    days: z.number().int().min(1).max(36_500).optional(), reference }),
  z.strictObject({ action: z.literal('grade.record'), personId: id, discipline: z.string().trim().min(1).max(80),
    grade: z.string().trim().min(1).max(80), awardedOn: z.iso.date(), authority: z.string().trim().min(1).max(160), reference }),
  z.strictObject({ action: z.literal('grade.withdraw'), gradeId: id, reference }),
  z.strictObject({ action: z.literal('qualification.record'), personId: id, kind: z.enum(['category', 'level', 'condition']),
    label: z.string().trim().min(1).max(80), validUntil: z.iso.date().optional(), reference }),
  z.strictObject({ action: z.literal('qualification.withdraw'), qualificationId: id, reference }),
]);
export type ActivityCommand = z.infer<typeof commands>;
type Of<A extends ActivityCommand['action']> = Extract<ActivityCommand, { action: A }>;

// The writers of sections, groups and grades: commands and takeover imports check rights, then call these.
export async function insertSection(
  db: PoolConnection, organisation: string, input: { label: string; discipline?: string | undefined; reference: string },
) {
  const [same] = await db.execute<RowDataPacket[]>('SELECT id FROM activity_section WHERE organisation_id=? AND label=?',
    [organisation, input.label]);
  if (same.length) throw new RequestError(409, 'ALREADY_EXISTS');
  const section = randomUUID();
  await db.execute('INSERT INTO activity_section (id,organisation_id,label,discipline,reference) VALUES (?,?,?,?,?)',
    [section, organisation, input.label, input.discipline ?? null, input.reference]);
  return section;
}

type NewGroup = Pick<Of<'group.create'>, 'sectionId' | 'label' | 'season' | 'reference'> & Partial<Of<'group.create'>>;
export async function insertGroup(db: PoolConnection, input: NewGroup) {
  const [same] = await db.execute<RowDataPacket[]>(
    'SELECT id FROM activity_group WHERE section_id=? AND season=? AND label=?', [input.sectionId, input.season, input.label]);
  if (same.length) throw new RequestError(409, 'ALREADY_EXISTS');
  const group = randomUUID();
  await db.execute(
    `INSERT INTO activity_group (id,section_id,label,season,level,min_age,max_age,capacity,age_rule,
       required_discipline,required_grade,members_required,reference,required_category,required_level,required_conditions,
       enrolment_required)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [group, input.sectionId, input.label, input.season, input.level ?? null, input.minAge ?? null,
      input.maxAge ?? null, input.capacity ?? null, input.ageRule ?? 'mandatory', input.requiredDiscipline || null,
      input.requiredGrade || null, input.membersRequired ?? false, input.reference, input.requiredCategory || null,
      input.requiredLevel || null, JSON.stringify(input.requiredConditions ?? []), input.enrolmentRequired ?? false]);
  return group;
}

export async function insertGrade(
  db: PoolConnection, input: Omit<Of<'grade.record'>, 'action'>, account: string,
) {
  const grade = randomUUID();
  await db.execute(
    `INSERT INTO activity_grade (id,person_id,discipline,grade,awarded_on,authority,reference,account_id)
     VALUES (?,?,?,?,?,?,?,?)`,
    [grade, input.personId, input.discipline, input.grade, input.awardedOn, input.authority, input.reference, account]);
  return grade;
}

export async function insertQualification(
  db: PoolConnection, input: Omit<Of<'qualification.record'>, 'action'>, account: string,
) {
  const qualification = randomUUID();
  await db.execute(
    `INSERT INTO activity_qualification (id,person_id,kind,label,valid_until,reference,account_id)
     VALUES (?,?,?,?,?,?,?)`,
    [qualification, input.personId, input.kind, input.label, input.validUntil ?? null, input.reference, account]);
  return qualification;
}

type Operation = {
  db: PoolConnection; context: Context & Partial<Rights>; personId: string; accountId: string; ninKeys: NinKeys | undefined;
  scannerSession?: string;
  demand(permission: Permission): Promise<void>;
  holds(permission: Permission): Promise<boolean>;
  log(subject: string, proof?: string): Promise<void>;
};

async function one<T extends RowDataPacket>(db: PoolConnection, sql: string, values: (string | number)[]) {
  const [rows] = await db.execute<T[]>(sql, values);
  if (!rows[0]) throw new RequestError(404, 'NOT_FOUND');
  return rows[0];
}

type Group = RowDataPacket & GroupCriteria & {
  section_id: string; capacity: number | null; age_rule: 'mandatory' | 'indicative'; archived_at: string | null;
  section_archived: string | null;
};
const requireGroup = (operation: Pick<Operation, 'db' | 'context'>, group: string) => one<Group>(operation.db,
  `SELECT g.id,g.section_id,g.min_age,g.max_age,g.capacity,g.age_rule,g.required_discipline,g.required_grade,
     g.members_required,g.enrolment_required,g.required_category,g.required_level,g.required_conditions,g.archived_at,
     s.archived_at AS section_archived
   FROM activity_group g JOIN activity_section s ON s.id=g.section_id WHERE g.id=? AND s.organisation_id=? FOR UPDATE`,
  [group, operation.context.organisationId]);

function assertRange(min?: number, max?: number) {
  if (min !== undefined && max !== undefined && min > max) throw new RequestError(422, 'INVALID_INPUT');
}

function assertCriteria(operation: Operation, command: Of<'group.create'> | Of<'group.update'>) {
  assertRange(command.minAge, command.maxAge);
  if (Boolean(command.requiredDiscipline) !== Boolean(command.requiredGrade)) throw new RequestError(422, 'INVALID_INPUT');
  if (command.requiredGrade) requireFeature(operation.context, 'ED-030');
}

// Every way of putting someone in a group passes here: direct assignment, transfer and confirmation of a file.
// Assignments already in force are never re-examined. A dispute over a number stops only what it could make wrong.
type Placement = { derogation?: string | undefined; enrolled?: boolean };
async function assertAssignable(
  operation: Operation, group: Group, person: string, role: 'member' | 'coach', { derogation, enrolled }: Placement,
) {
  const { db, context } = operation;
  if (group.archived_at || group.section_archived) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  await requirePerson(db, context.organisationId, person);
  if (role === 'coach') {
    // Supervising is a sensitive function, not a registration: the group's entry conditions do not apply to it, but
    // whoever takes it up must be identified without an open dispute.
    const blocked = await admissionBlock(db, context.organisationId, person);
    if (blocked) throw new RequestError(409, blocked);
    return;
  }
  const [current] = await db.execute<(RowDataPacket & { person_id: string })[]>(
    "SELECT person_id FROM activity_assignment WHERE group_id=? AND role='member' AND ended_at IS NULL", [group.id],
  );
  const records = (await identityIndex(db, context.organisationId)).expand([person]);
  if (current.some((row) => row.person_id === person)) throw new RequestError(409, 'ALREADY_ASSIGNED');
  // One person under two records would hold two places.
  if (current.some((row) => records.has(row.person_id))) throw new RequestError(409, 'DUPLICATE_SUSPECTED');
  if (group.capacity !== null && current.length >= group.capacity) throw new RequestError(409, 'GROUP_FULL');
  // Only an age the structure itself declared indicative can be derogated from, with a recorded reason.
  const unmet = (await unmetCriteria(db, group, person, enrolled))
    .filter((code) => !(group.age_rule === 'indicative' && derogation && ageRefusals.includes(code)));
  if (unmet[0]) throw new RequestError(409, unmet[0]);
  // A confirmed file is checked with its own debt; any other way into a charged group is checked here.
  if (!enrolled) await assertGroupFee(db, context.organisationId, group.id, person);
}

async function requireMember(operation: Operation, person: string) {
  const [membership] = await operation.db.execute<RowDataPacket[]>(
    'SELECT id FROM identity_membership WHERE active_person=?', [person]);
  if (!membership.length) throw new RequestError(409, 'MEMBERSHIP_REQUIRED');
}

// Optional conflict enforcement depends on the active commercial rights, never merely the legal profile.
function checksSchedule({ edition, nature }: Partial<Rights>) {
  return edition !== undefined && nature !== undefined && hasFeature({ edition, nature }, 'ED-026');
}

// A new assignment starts now; reject only overlapping active/coaching intervals it would introduce.
// Transfers close the old assignment in the same transaction, so an unsuccessful transfer is rolled back.
async function assertCoachSchedule(operation: Operation, groupId: string, personId: string) {
  const [conflicts] = await operation.db.execute<RowDataPacket[]>(
    `SELECT own_session.id FROM activity_session own_session
     JOIN activity_assignment a ON a.person_id=? AND a.role='coach' AND a.group_id<>?
     JOIN activity_session other_session ON other_session.group_id=a.group_id
     JOIN activity_group g ON g.id=other_session.group_id
     JOIN activity_section s ON s.id=g.section_id
     WHERE own_session.group_id=? AND s.organisation_id=?
       AND own_session.cancelled_at IS NULL AND other_session.cancelled_at IS NULL
       AND GREATEST(own_session.starts_at,other_session.starts_at,a.starts_at,UTC_TIMESTAMP(3))
           < LEAST(own_session.ends_at,other_session.ends_at,COALESCE(a.ended_at,other_session.ends_at))
     LIMIT 1`, [personId, groupId, groupId, operation.context.organisationId]);
  if (conflicts.length) throw new RequestError(409, 'SCHEDULE_CONFLICT');
}

async function assign(
  operation: Operation, group: Group, person: string, role: 'member' | 'coach', proof: string, placement: Placement = {},
) {
  await assertAssignable(operation, group, person, role, placement);
  if (role === 'coach' && checksSchedule(operation.context)) await assertCoachSchedule(operation, group.id, person);
  const assignment = randomUUID();
  await operation.db.execute('INSERT INTO activity_assignment (id,group_id,person_id,role,reference) VALUES (?,?,?,?,?)',
    [assignment, group.id, person, role, proof]);
  await operation.log(assignment, placement.derogation ?? proof);
  return assignment;
}

type Assignment = RowDataPacket & { id: string; group_id: string; person_id: string; role: 'member' | 'coach' };
async function endAssignment(operation: Operation, assignment: string, proof: string) {
  const current = await one<Assignment>(operation.db,
    `SELECT a.id,a.group_id,a.person_id,a.role FROM activity_assignment a JOIN activity_group g ON g.id=a.group_id
     JOIN activity_section s ON s.id=g.section_id WHERE a.id=? AND s.organisation_id=? AND a.ended_at IS NULL FOR UPDATE`,
    [assignment, operation.context.organisationId]);
  await operation.db.execute('UPDATE activity_assignment SET ended_at=UTC_TIMESTAMP(3),end_reference=? WHERE id=?',
    [proof, current.id]);
  await operation.log(current.id, proof);
  return current;
}

// Each person goes through the ordinary end and assignment rules; whoever is refused stays where they were.
async function transferMembers(operation: Operation, from: string, to: string, proof: string) {
  if (from === to) throw new RequestError(422, 'INVALID_INPUT');
  await requireGroup(operation, from);
  const target = await requireGroup(operation, to);
  const [members] = await operation.db.execute<(RowDataPacket & { id: string; person_id: string; name: string })[]>(
    `SELECT a.id,a.person_id,p.name FROM activity_assignment a JOIN identity_person p ON p.id=a.person_id
     WHERE a.group_id=? AND a.role='member' AND a.ended_at IS NULL ORDER BY p.name,p.id`, [from]);
  const moved: string[] = [];
  const refused: { name: string; code: string }[] = [];
  for (const member of members) {
    await operation.db.query('SAVEPOINT batch_member');
    try {
      await endAssignment(operation, member.id, proof);
      await assign(operation, target, member.person_id, 'member', proof);
      moved.push(member.name);
    } catch (error) {
      if (!(error instanceof RequestError)) throw error;
      await operation.db.query('ROLLBACK TO SAVEPOINT batch_member');
      refused.push({ name: member.name, code: error.code });
    }
  }
  return { moved, refused };
}

async function prepareBatch(operation: Operation, command: Of<'batch.transfer'>) {
  const { db, context } = operation;
  requireFeature(context, 'ED-012');
  if (!command.runOn) {
    const result = await transferMembers(operation, command.groupId, command.targetId, command.reference);
    await operation.log(command.targetId, command.reference);
    return result;
  }
  if (command.runOn < civilToday()) throw new RequestError(422, 'INVALID_DATE_RANGE');
  if (command.groupId === command.targetId) throw new RequestError(422, 'INVALID_INPUT');
  await requireGroup(operation, command.groupId);
  await requireGroup(operation, command.targetId);
  const batch = randomUUID();
  await db.execute(`INSERT INTO activity_batch (id,organisation_id,source_group_id,target_group_id,run_on,reference,account_id)
    VALUES (?,?,?,?,?,?,?)`,
  [batch, context.organisationId, command.groupId, command.targetId, command.runOn, command.reference, operation.accountId]);
  await operation.log(batch, command.reference);
  return { id: batch };
}

async function cancelBatch(operation: Operation, command: Of<'batch.cancel'>) {
  const [result] = await operation.db.execute<ResultSetHeader>(`UPDATE activity_batch SET cancelled_at=UTC_TIMESTAMP(3)
    WHERE id=? AND organisation_id=? AND executed_at IS NULL AND cancelled_at IS NULL`,
  [command.batchId, operation.context.organisationId]);
  if (!result.affectedRows) throw new RequestError(404, 'NOT_FOUND');
  await operation.log(command.batchId, command.reference);
  return { done: true };
}

const week = 7 * 86_400_000;
async function planSessions(operation: Operation, command: Of<'session.plan'> | Of<'session.plan-advanced'>) {
  const advanced = command.action === 'session.plan-advanced';
  if (advanced) requireFeature(operation.context, 'ED-026');
  const starts = Date.parse(command.startsAt);
  const length = Date.parse(command.endsAt) - starts;
  const count = advanced ? command.occurrences : command.weeks;
  const interval = advanced ? command.intervalDays * 86_400_000 : week;
  if (length <= 0 || length > 86_400_000 || advanced && (count - 1) * interval > 730 * 86_400_000) {
    throw new RequestError(422, 'INVALID_DATE_RANGE');
  }
  // Chosen weekdays replace the interval; an excluded date is passed over and the series still has its full count.
  const weekdays = advanced ? command.weekdays ?? [] : [];
  const skipped = new Set(advanced ? command.skip ?? [] : []);
  const step = weekdays.length ? 86_400_000 : interval;
  const occurrences: { from: string; to: string }[] = [];
  for (let from = starts; occurrences.length < count; from += step) {
    if (from - starts > 730 * 86_400_000) throw new RequestError(422, 'INVALID_DATE_RANGE');
    const civil = new Date(from + 3_600_000);
    if (weekdays.length && !weekdays.includes(civil.getUTCDay()) || skipped.has(civil.toISOString().slice(0, 10))) continue;
    occurrences.push({ from: sqlTime(new Date(from).toISOString()), to: sqlTime(new Date(from + length).toISOString()) });
  }
  const id = await insertSessions(operation, command.groupId, occurrences, command.place, command.reference);
  await operation.log(command.groupId, command.reference);
  return { id };
}

// Both the planning commands and standard takeover imports must use this writer under the mutation lock.
export async function insertSessions(operation: Pick<Operation, 'db' | 'context'>, groupId: string,
  occurrences: readonly { from: string; to: string }[], place: string, proof: string) {
  const group = await requireGroup(operation, groupId);
  if (group.archived_at || group.section_archived) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  // The mutation context already serialises writers via installation_guard.
  // Check all occurrences before inserting any; the shared writer remains the source of truth.
  // Basic planning remains available in Gratuit; in Pro it enforces precisely the same invariants.
  if (checksSchedule(operation.context)) {
    for (const occurrence of occurrences) {
      const [closed] = await operation.db.execute<RowDataPacket[]>(
        `SELECT c.id FROM activity_resource_closure c JOIN activity_resource r ON r.id=c.resource_id
         WHERE r.organisation_id=? AND r.label=? AND c.starts_at<? AND c.ends_at>? LIMIT 1`,
        [operation.context.organisationId, place, occurrence.to, occurrence.from]);
      const [replacing] = await operation.db.execute<RowDataPacket[]>(
        `SELECT x.id FROM activity_session_substitute u JOIN activity_session x ON x.id=u.session_id
         JOIN activity_assignment a ON a.person_id=u.person_id AND a.group_id=? AND a.role='coach' AND a.ended_at IS NULL
         WHERE x.cancelled_at IS NULL AND x.starts_at<? AND x.ends_at>? LIMIT 1`, [group.id, occurrence.to, occurrence.from]);
      if (closed.length || replacing.length) throw new RequestError(409, 'SCHEDULE_CONFLICT');
      const [conflicts] = await operation.db.execute<RowDataPacket[]>(
        `SELECT x.id FROM activity_session x JOIN activity_group g ON g.id=x.group_id
         JOIN activity_section s ON s.id=g.section_id
         WHERE s.organisation_id=? AND x.cancelled_at IS NULL AND x.starts_at<? AND x.ends_at>?
         AND (x.group_id=? OR x.place=? OR EXISTS (
           SELECT 1 FROM activity_assignment own_assignment
           JOIN activity_assignment other_assignment ON other_assignment.person_id=own_assignment.person_id
           WHERE own_assignment.group_id=? AND own_assignment.role='coach'
             AND other_assignment.group_id=x.group_id AND other_assignment.role='coach'
             AND GREATEST(TIMESTAMP(?),x.starts_at,own_assignment.starts_at,other_assignment.starts_at)
                 < LEAST(TIMESTAMP(?),x.ends_at,COALESCE(own_assignment.ended_at,x.ends_at),
                   COALESCE(other_assignment.ended_at,x.ends_at))
         )) LIMIT 1`, [operation.context.organisationId, occurrence.to, occurrence.from,
          group.id, place, group.id, occurrence.from, occurrence.to]);
      if (conflicts.length) throw new RequestError(409, 'SCHEDULE_CONFLICT');
    }
  }
  let first: string | undefined;
  for (const occurrence of occurrences) {
    const session = randomUUID();
    first ??= session;
    await operation.db.execute(
      'INSERT INTO activity_session (id,group_id,starts_at,ends_at,place,reference) VALUES (?,?,?,?,?,?)',
      [session, group.id, occurrence.from, occurrence.to, place, proof]);
  }
  return first!;
}

// A coach of the group records its attendance; activity managers can record any.
type AttendanceSession=RowDataPacket&{group_id:string;starts_at:string;ends_at:string;cancelled_at:string|null;offer_id:string|null;offer_group:string|null};
const attendanceSession=(operation:Operation,id:string)=>one<AttendanceSession>(operation.db,
  `SELECT x.group_id,x.starts_at,x.ends_at,x.cancelled_at,l.offer_id,o.group_id AS offer_group
    FROM activity_session x JOIN activity_group g ON g.id=x.group_id JOIN activity_section s ON s.id=g.section_id
    LEFT JOIN activity_session_offer l ON l.session_id=x.id LEFT JOIN activity_offer o ON o.id=l.offer_id
    WHERE x.id=? AND s.organisation_id=? FOR UPDATE`,[id,operation.context.organisationId]);
const civilDateOfSql=(value:string)=>civilToday(new Date(value.replace(' ','T')+'Z'));
const neutralCampaignGroup=(group:Group)=>!group.members_required&&!group.enrolment_required&&group.capacity===null&&
  group.min_age===null&&group.max_age===null&&!group.required_grade&&!group.required_category&&!group.required_level&&!conditionList(group.required_conditions).length;
async function linkSessionOffer(operation:Operation,command:Of<'session.offer'>){
  const {db,context}=operation;
  requireFeature(context,'ED-025');requireFeature(context,'ED-053');
  const session=await attendanceSession(operation,command.sessionId);
  const offer=await one<RowDataPacket&{group_id:string|null}>(db,`SELECT group_id FROM activity_offer
    WHERE id=? AND organisation_id=? AND kind<>'membership' AND state<>'draft' FOR UPDATE`,[command.offerId,context.organisationId]);
  const policy=await eventPolicy(db,context.organisationId,command.offerId);
  if(session.cancelled_at||session.offer_id||!policy||policy.cancelled_at||
    civilDateOfSql(session.starts_at)<policy.starts_on||civilDateOfSql(session.ends_at)>policy.ends_on||
    offer.group_id&&offer.group_id!==session.group_id)throw new RequestError(409,'REQUEST_STATE_CONFLICT');
  const group=await requireGroup(operation,session.group_id);
  if(group.archived_at||group.section_archived)throw new RequestError(409,'REQUEST_STATE_CONFLICT');
  // An ungrouped campaign can use a neutral timetable group, never evade a restricted group's placement rules.
  if(!offer.group_id&&!neutralCampaignGroup(group))
    throw new RequestError(409,'REQUEST_STATE_CONFLICT');
  const [[prior]]=await db.execute<RowDataPacket[]>('SELECT person_id FROM activity_attendance WHERE session_id=? LIMIT 1',[command.sessionId]);
  if(prior)throw new RequestError(409,'REQUEST_STATE_CONFLICT');
  await db.execute('INSERT INTO activity_session_offer(session_id,offer_id,reference,account_id) VALUES (?,?,?,?)',
    [command.sessionId,command.offerId,command.reference,operation.accountId]);
  await operation.log(command.sessionId,command.reference);
  return {done:true};
}

async function substitute(operation: Operation, command: Of<'session.substitute'>) {
  const { db, context } = operation;
  requireFeature(context, 'ED-026');
  const session = await attendanceSession(operation, command.sessionId);
  if (session.cancelled_at || session.ends_at <= sqlTime(new Date().toISOString())) {
    throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  }
  const blocked = await admissionBlock(db, context.organisationId, command.personId);
  if (blocked) throw new RequestError(409, blocked);
  const [busy] = await db.execute<RowDataPacket[]>(
    `SELECT x.id FROM activity_session x WHERE x.id<>? AND x.cancelled_at IS NULL AND x.starts_at<? AND x.ends_at>?
     AND (EXISTS (SELECT 1 FROM activity_assignment a WHERE a.group_id=x.group_id AND a.person_id=? AND a.role='coach'
         AND a.ended_at IS NULL) AND NOT EXISTS (SELECT 1 FROM activity_session_substitute r WHERE r.session_id=x.id)
       OR EXISTS (SELECT 1 FROM activity_session_substitute u WHERE u.session_id=x.id AND u.person_id=?)) LIMIT 1`,
    [command.sessionId, session.ends_at, session.starts_at, command.personId, command.personId]);
  if (busy.length) throw new RequestError(409, 'SCHEDULE_CONFLICT');
  await db.execute(`INSERT INTO activity_session_substitute (session_id,person_id,reference,recorded_at)
    VALUES (?,?,?,UTC_TIMESTAMP(3)) ON DUPLICATE KEY UPDATE person_id=VALUES(person_id),reference=VALUES(reference),
    recorded_at=UTC_TIMESTAMP(3)`, [command.sessionId, command.personId, command.reference]);
  await operation.log(command.sessionId, command.reference);
  return { done: true };
}

async function operateResource(
  operation: Operation, command: Of<'resource.create'> | Of<'resource.archive'> | Of<'resource.close'>,
) {
  const { db, context } = operation;
  requireFeature(context, 'ED-026');
  if (command.action === 'resource.create') {
    const created = randomUUID();
    const [result] = await db.execute<ResultSetHeader>(
      'INSERT IGNORE INTO activity_resource (id,organisation_id,label,reference) VALUES (?,?,?,?)',
      [created, context.organisationId, command.label, command.reference]);
    if (!result.affectedRows) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
    await operation.log(created, command.reference);
    return { id: created };
  }
  const resource = await one<RowDataPacket & { id: string }>(db,
    'SELECT id FROM activity_resource WHERE id=? AND organisation_id=? AND archived_at IS NULL FOR UPDATE',
    [command.resourceId, context.organisationId]);
  if (command.action === 'resource.archive') {
    await db.execute('UPDATE activity_resource SET archived_at=UTC_TIMESTAMP(3) WHERE id=?', [resource.id]);
  } else {
    if (command.endsAt <= command.startsAt) throw new RequestError(422, 'INVALID_DATE_RANGE');
    // Sessions already planned are not moved or cancelled: the manager decides.
    await db.execute('INSERT INTO activity_resource_closure (id,resource_id,starts_at,ends_at,reference) VALUES (?,?,?,?,?)',
      [randomUUID(), resource.id, sqlTime(command.startsAt), sqlTime(command.endsAt), command.reference]);
  }
  await operation.log(resource.id, command.reference);
  return { done: true };
}

async function recordAttendance(operation: Operation, command: Of<'attendance.record'>, fromCard = false,ticketOffer?:string) {
  const { db, context } = operation;
  const session=await attendanceSession(operation,command.sessionId);
  if (!(fromCard && operation.scannerSession === command.sessionId) && !await operation.holds('activities.manage')) {
    const [coach] = await db.execute<RowDataPacket[]>(
      "SELECT id FROM activity_assignment WHERE group_id=? AND person_id=? AND role='coach' AND ended_at IS NULL",
      [session.group_id, operation.personId]);
    const [replacement] = await db.execute<RowDataPacket[]>(
      'SELECT session_id FROM activity_session_substitute WHERE session_id=? AND person_id=?',
      [command.sessionId, operation.personId]);
    if (!coach.length && !replacement.length) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
  }
  if (session.cancelled_at || session.starts_at > sqlTime(new Date().toISOString())) {
    throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  }
  if(ticketOffer&&session.offer_id!==ticketOffer)throw new RequestError(409,'NOT_ENTITLED');
  const policy=session.offer_id?await eventPolicy(db,context.organisationId,session.offer_id):undefined;
  if(fromCard&&session.offer_id){
    requireFeature(context,'ED-053');
    if(!policy||!eventOpen(policy)||session.ends_at<=sqlTime(new Date().toISOString()))
      throw new RequestError(409,'NOT_ENTITLED');
  }
  for (const entry of command.entries) {
    // Ordinary sessions retain historical group membership; linked sessions have explicit campaign entitlement.
    const [member] = await db.execute<RowDataPacket[]>(
      `SELECT id FROM activity_assignment WHERE group_id=? AND person_id=? AND role='member' AND starts_at<=?
       AND (ended_at IS NULL OR ended_at>=?)`, [session.group_id, entry.personId, session.starts_at, session.starts_at]);
    const [existing]=await db.execute<RowDataPacket[]>('SELECT status FROM activity_attendance WHERE session_id=? AND person_id=?',[command.sessionId,entry.personId]);
    if(session.offer_id){
      // Existing manual corrections remain possible; scans always re-check today's entitlement.
      if(fromCard||!existing.length){
        if(!policy||policy.cancelled_at||civilDateOfSql(session.starts_at)<policy.starts_on||civilDateOfSql(session.ends_at)>policy.ends_on)
          throw new RequestError(409,'NOT_ENTITLED');
        if(session.offer_group&&!member.length)throw new RequestError(409,'NOT_IN_GROUP');
        if(!await belongsToOffer(db,context.organisationId,session.offer_id,entry.personId))throw new RequestError(409,'NOT_ENTITLED');
        const group=await requireGroup(operation,session.group_id);
        if(!session.offer_group&&!neutralCampaignGroup(group))throw new RequestError(409,'NOT_IN_GROUP');
        if(group.members_required){
          const [[active]]=await db.execute<RowDataPacket[]>('SELECT id FROM identity_membership WHERE active_person=? AND effective_from<=UTC_TIMESTAMP(3)',[entry.personId]);
          if(!active)throw new RequestError(409,'NOT_ENTITLED');
        }
      }
    }else if(!member.length)throw new RequestError(409,'NOT_IN_GROUP');
    if(fromCard&&existing.length)return {done:true,alreadyRecorded:true};
    await db.execute(
      `INSERT INTO activity_attendance (session_id,person_id,status,account_id) VALUES (?,?,?,?)
       ON DUPLICATE KEY UPDATE status=VALUES(status),account_id=VALUES(account_id),recorded_at=UTC_TIMESTAMP(3)`,
      [command.sessionId, entry.personId, entry.status, operation.accountId]);
  }
  await operation.log(command.sessionId);
  return { done: true };
}

async function createOffer(operation: Operation, command: Of<'offer.create'>) {
  assertRange(command.minAge, command.maxAge);
  if (command.closesOn < command.opensOn) throw new RequestError(422, 'INVALID_DATE_RANGE');
  requireRegistration(operation.context, command.kind);
  if (command.groupId) {
    if (command.kind === 'membership') throw new RequestError(422, 'INVALID_INPUT');
    await requireGroup(operation, command.groupId);
  }
  if (command.renewal && (command.kind !== 'membership' || command.membersOnly)) {
    throw new RequestError(422, 'INVALID_INPUT');
  }
  if (command.audience && (command.kind === 'membership' || command.membersOnly)) {
    throw new RequestError(422, 'INVALID_INPUT');
  }
  const audienceValue = await storedAudience(operation.db, operation.context.organisationId, command.audience);
  const offer = randomUUID();
  await operation.db.execute(
    `INSERT INTO activity_offer (id,organisation_id,group_id,kind,title_fr,title_ar,opens_on,closes_on,capacity,
       min_age,max_age,members_only,fee_required,fields,documents,reference,audience_kind,audience_value,renewal)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [offer, operation.context.organisationId, command.groupId ?? null, command.kind, command.titleFr, command.titleAr,
      command.opensOn, command.closesOn, command.capacity ?? null, command.minAge ?? null, command.maxAge ?? null,
      command.membersOnly, command.feeRequired, JSON.stringify(command.fields), JSON.stringify(command.documents),
      command.reference, command.audience?.kind ?? null, audienceValue, command.renewal]);
  await operation.log(offer, command.reference);
  return { id: offer };
}

type Application = RowDataPacket & AudienceRow & {
  id: string; offer_id: string; household_id: string; state: ApplicationState; applicant_name: string; birth_date: string;
  person_id: string | null; decision_reference: string | null; kind: string; capacity: number | null;
  group_id: string | null; members_only: number; fee_required: number; documents: unknown;
  representation_verified_at: string | null; renewal: number; renewal_membership_id: string | null;
};
const requireApplication = (operation: Operation, application: string) => one<Application>(operation.db,
  `SELECT a.id,a.offer_id,a.household_id,a.state,a.applicant_name,a.birth_date,a.person_id,a.decision_reference,o.kind,o.capacity,
     o.group_id,o.members_only,o.fee_required,o.documents,o.audience_kind,o.audience_value
   ,a.representation_verified_at,a.renewal_membership_id,o.renewal FROM registration_application a JOIN activity_offer o ON o.id=a.offer_id
   WHERE a.id=? AND o.organisation_id=? FOR UPDATE`, [application, operation.context.organisationId]);

const undecided: ApplicationState[] = ['submitted', 'needs-info', 'waitlisted'];

async function transition(
  operation: Operation, application: Application, state: ApplicationState, message?: string, proof?: string,
) {
  await operation.db.execute('UPDATE registration_application SET state=? WHERE id=?', [state, application.id]);
  if(state==='rejected')await operation.db.execute("UPDATE registration_claim SET state='superseded',decided_at=UTC_TIMESTAMP(3),decided_by=?,reference=? WHERE application_id=? AND state='pending'",
    [operation.accountId,proof??null,application.id]);
  await operation.db.execute('INSERT INTO registration_event (application_id,state,account_id,message) VALUES (?,?,?,?)',
    [application.id, state, operation.accountId, message ?? null]);
  await operation.log(application.id, proof);
  return { done: true, state };
}

// Nobody decides a file concerning themselves, a person they represent or one they pay for, under any record that
// may be theirs.
async function assertNoInterest(operation: Operation, ...persons: string[]) {
  const own = await interestSet(operation.db, operation.context.organisationId, operation.personId);
  if (persons.some((person) => own.has(person))) throw new RequestError(403, 'DECIDER_CONFLICT');
}

// Records that may be the applicant, whatever record the decision names: interest is assessed on all of them, except
// those someone independent has since told apart from the applicant's record.
async function candidatesOf(operation: Operation, application: Application) {
  const index = await identityIndex(operation.db, operation.context.organisationId);
  const person = application.person_id;
  const similar = index.resembling(application.applicant_name, application.birth_date)
    .filter((candidate) => !person || index.verdictOf(candidate, person) !== 'distinct');
  // Whoever already holds the applicant's number is concerned by the decision too.
  const identifier = operation.ninKeys ? await applicantNumber(operation, application.id) : undefined;
  const holder = identifier
    ? await holderOf(operation.db, identifier.keys, operation.context.organisationId, identifier.nin) : undefined;
  await assertNoInterest(operation, ...similar, ...(person ? [person] : []), ...(holder ? [holder] : []));
  return similar;
}

async function verifyRepresentation(operation: Operation, command: Of<'application.verify-representation'>) {
  const application = await requireApplication(operation, command.applicationId);
  requireRegistration(operation.context, application.kind);
  // An accepted file is checked again when the representation changed before its confirmation.
  if (![...undecided, 'accepted'].includes(application.state) || ageOn(application.birth_date, civilToday()) >= civilMajority) {
    throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  }
  await candidatesOf(operation, application);
  await operation.db.execute(
    `UPDATE registration_application SET representation_reference=?,authorization_reference=?,
       representation_verified_by=?,representation_verified_at=UTC_TIMESTAMP(3) WHERE id=?`,
    [command.representationReference, command.authorizationReference, operation.personId, application.id]);
  await operation.log(application.id, command.representationReference);
  return { done: true };
}

async function purgeDocuments(operation: Operation, command: Of<'application.purge-documents'>) {
  const application = await requireApplication(operation, command.applicationId);
  if (!['rejected', 'withdrawn'].includes(application.state)) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  await candidatesOf(operation, application);
  // The content goes; size, fingerprint and dates stay as the trace of what was held.
  const [purged] = await operation.db.execute<ResultSetHeader>(
    "UPDATE registration_document d SET d.content='',d.purged_at=UTC_TIMESTAMP(3) WHERE d.application_id=? AND d.purged_at IS NULL" +
    (command.scope === 'due' ? ` AND EXISTS (SELECT 1 FROM document_retention r
       WHERE r.organisation_id=? AND r.category=d.category AND
         (SELECT MAX(e.occurred_at) FROM registration_event e WHERE e.application_id=d.application_id AND e.state=?)
           <=UTC_TIMESTAMP(3)-INTERVAL r.days DAY)` : ''),
    command.scope === 'due' ? [application.id, operation.context.organisationId, application.state] : [application.id]);
  if (command.scope === 'all') {
    await operation.db.execute('DELETE FROM registration_identifier WHERE application_id=?', [application.id]);
  } else if (!purged.affectedRows) throw new RequestError(409, 'RETENTION_NOT_DUE');
  await operation.log(application.id, command.reference);
  return { done: true };
}

// The duration of each category is the structure's recorded decision, with its reference.
async function setRetention(operation: Operation, command: Of<'retention.set'>) {
  const organisation = operation.context.organisationId;
  await recordRetention(operation.db, organisation, operation.accountId, command.category, command.reference, command.days);
  await operation.log(organisation, command.reference);
  return { done: true };
}

async function decideClaim(operation:Operation,command:Of<'application.claim.approve'>|Of<'application.claim.reject'>){
  const {db,context}=operation,application=await requireApplication(operation,command.applicationId);
  if(application.kind==='membership')throw new RequestError(404,'NOT_FOUND');
  const claim=await one<RowDataPacket&{requester_account_id:string;person_id:string;state:string;requester_person:string}>(db,
    `SELECT c.requester_account_id,c.person_id,c.state,c.requester_person_id AS requester_person FROM registration_claim c
    WHERE c.id=? AND c.application_id=? FOR UPDATE`,[command.claimId,application.id]);
  if(claim.state!=='pending')throw new RequestError(409,'REQUEST_STATE_CONFLICT');
  await assertNoInterest(operation,claim.person_id,claim.requester_person);
  const similar=await candidatesOf(operation,application);
  if(command.action==='application.claim.approve'){
    requireFeature(context,'ED-053');requireRegistration(context,application.kind);
    if(application.person_id||!undecided.includes(application.state)||!await codeStillRepresents(db,application.id))
      throw new RequestError(409,'REQUEST_STATE_CONFLICT');
    const [[account]]=await db.execute<RowDataPacket[]>('SELECT a.id FROM account a JOIN account_person p ON p.account_id=a.id WHERE a.id=? AND a.role=\'individual\' AND a.enabled=1 AND p.person_id=?',[claim.requester_account_id,claim.requester_person]);
    const person=await claimPerson(db,context.organisationId,claim.requester_person,claim.person_id);
    if(!account||!person||!sameClaimPerson(person,application))throw new RequestError(409,'REQUEST_STATE_CONFLICT');
    if(ageOn(application.birth_date,civilToday())<civilMajority&&!application.representation_verified_at)
      throw new RequestError(409,'REPRESENTATION_UNVERIFIED');
    await assertRepresentationCurrent(operation,application,person.id);
    const identifier=await applicantNumber(operation,application.id);
    if(identifier){
      const holder=await holderOf(db,identifier.keys,context.organisationId,identifier.nin);
      const held=await numberOf(db,identifier.keys,person.id);
      if(holder&&holder!==person.id||held&&held.nin!==identifier.nin)throw new RequestError(409,'NIN_MISMATCH');
    }
    if(similar.some(candidate=>candidate!==person.id)&&!command.distinctReference)throw new RequestError(409,'DUPLICATE_SUSPECTED');
    const [[twin]]=await db.execute<RowDataPacket[]>(`SELECT id FROM registration_application WHERE offer_id=? AND person_id=? AND id<>?
      AND state NOT IN ('rejected','withdrawn')`,[application.offer_id,person.id,application.id]);
    if(twin)throw new RequestError(409,'ALREADY_REGISTERED');
    await db.execute('UPDATE registration_application SET person_id=? WHERE id=?',[person.id,application.id]);
    // Alternative pending claims no longer have any effect; preserve decisions and the reference.
    await db.execute(`UPDATE registration_claim SET state='superseded',decided_at=UTC_TIMESTAMP(3),decided_by=?,reference=?
      WHERE application_id=? AND id<>? AND state='pending'`,[operation.accountId,command.reference,application.id,command.claimId]);
    if(command.distinctReference)await journalIdentity(db,context,{actor:operation.accountId,action:'application.claim-distinct',subject:command.claimId,reference:command.distinctReference});
  }
  await db.execute('UPDATE registration_claim SET state=?,decided_at=UTC_TIMESTAMP(3),decided_by=?,reference=? WHERE id=?',
    [command.action==='application.claim.approve'?'approved':'rejected',operation.accountId,command.reference,command.claimId]);
  await operation.log(command.claimId,command.reference);
  return {done:true};
}

async function accept(operation: Operation, command: Of<'application.accept'>) {
  const { db, context } = operation;
  const application = await requireApplication(operation, command.applicationId);
  requireRegistration(context, application.kind);
  if (!undecided.includes(application.state)) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  // The offer row serialises concurrent decisions on the last places.
  await db.execute('SELECT id FROM activity_offer WHERE id=? FOR UPDATE', [application.offer_id]);
  if (application.capacity !== null && await seatsTaken(db, application.offer_id) >= application.capacity) {
    throw new RequestError(409, 'OFFER_FULL');
  }
  const [files] = await db.execute<(RowDataPacket & { code: string })[]>(
    'SELECT code FROM registration_document WHERE application_id=?', [application.id]);
  const pieces = documentList.parse(JSON.parse(String(typeof application.documents === 'string'
    ? application.documents : JSON.stringify(application.documents))));
  if (pieces.some((piece) => piece.required && !files.some((file) => file.code === piece.code))) {
    throw new RequestError(409, 'DOCUMENT_MISSING');
  }
  const candidates = await candidatesOf(operation, application);
  if (ageOn(application.birth_date, civilToday()) < civilMajority && !application.representation_verified_at) {
    throw new RequestError(409, 'REPRESENTATION_UNVERIFIED');
  }
  // A file filed from an account designates its person: the decision cannot attach it to another one.
  if (application.person_id && command.personId !== application.person_id) {
    throw new RequestError(409, 'APPLICANT_DESIGNATED');
  }
  let person = command.personId;
  const identifier = await applicantNumber(operation, application.id);
  if (identifier) {
    const holder = await holderOf(db, identifier.keys, context.organisationId, identifier.nin);
    if (holder && holder !== person) {
      // A verified number designates its record. An unverified one may be a mistake: a justified decision keeps both.
      const [state] = await db.execute<(RowDataPacket & { state: string })[]>(
        'SELECT state FROM identity_nin WHERE person_id=?', [holder]);
      if (state[0]?.state === 'verified' || !command.distinctReference) throw new RequestError(409, 'NIN_MATCH');
    }
  }
  // Another accepted file of this campaign may already be the same applicant under another household code.
  const [namesakes] = await db.execute<(RowDataPacket & { applicant_name: string })[]>(
    `SELECT applicant_name FROM registration_application WHERE offer_id=? AND birth_date=? AND id<>?
     AND state IN ('accepted','confirmed')`, [application.offer_id, application.birth_date, application.id]);
  const suspected = person === 'new'
    ? candidates.length > 0 || namesakes.some((row) => nameKey(row.applicant_name) === nameKey(application.applicant_name))
    : candidates.some((candidate) => candidate !== person);
  if (suspected && !command.distinctReference) throw new RequestError(409, 'DUPLICATE_SUSPECTED');
  if (person === 'new') {
    if (application.renewal) throw new RequestError(409, 'MEMBERSHIP_HISTORY_REQUIRED');
    if (application.members_only) throw new RequestError(409, 'MEMBERSHIP_REQUIRED');
    person = randomUUID();
    await db.execute('INSERT INTO identity_person VALUES (?,?,?)', [person, context.organisationId, application.applicant_name]);
  } else await requirePerson(db, context.organisationId, person);
  await assertNoInterest(operation, person);
  await assertRepresentationCurrent(operation, application, person);
  if (identifier) await attachNumber(operation, identifier, person, application.id);
  const [membership] = await db.execute<RowDataPacket[]>(
    'SELECT id FROM identity_membership WHERE active_person=?', [person]);
  if (application.members_only && !membership.length) throw new RequestError(409, 'MEMBERSHIP_REQUIRED');
  await checkCampaignPerson(db, application, person);
  const previous = application.renewal ? await latestMembership(db, person) : undefined;
  if (application.renewal && !previous) throw new RequestError(409, 'MEMBERSHIP_HISTORY_REQUIRED');
  const [civil] = await db.execute<(RowDataPacket & { birth_date: string })[]>(
    'SELECT birth_date FROM person_civil WHERE person_id=?', [person]);
  if (civil[0] && civil[0].birth_date !== application.birth_date) throw new RequestError(409, 'BIRTH_DATE_MISMATCH');
  if (!civil[0]) {
    await db.execute('INSERT INTO person_civil (person_id,birth_date,reference) VALUES (?,?,?)',
      [person, application.birth_date, command.reference]);
  }
  const [twin] = await db.execute<RowDataPacket[]>(
    "SELECT id FROM registration_application WHERE offer_id=? AND person_id=? AND id<>? AND state IN ('accepted','confirmed')",
    [application.offer_id, person, application.id]);
  if (twin.length) throw new RequestError(409, 'ALREADY_REGISTERED');
  await db.execute(`UPDATE registration_application SET person_id=?,decision_reference=?,distinct_reference=?,
      member_at_acceptance=?,renewal_membership_id=? WHERE id=?`,
    [person, command.reference, command.distinctReference ?? null,
      application.kind === 'membership' ? null : Boolean(membership.length), previous?.id ?? null, application.id]);
  await db.execute("UPDATE registration_claim SET state='superseded',decided_at=UTC_TIMESTAMP(3),decided_by=?,reference=? WHERE application_id=? AND state='pending'",
    [operation.accountId,command.reference,application.id]);
  return { ...await transition(operation, application, 'accepted', undefined, command.reference), personId: person };
}

type Applicant = { keys: NinKeys; nin: string; policyVersion: number };
async function applicantNumber(operation: Operation, application: string): Promise<Applicant | undefined> {
  const [rows] = await operation.db.execute<(RowDataPacket & { key_id: string; sealed: Buffer; policy_version: number })[]>(
    "SELECT key_id,sealed,policy_version FROM registration_identifier WHERE application_id=? AND subject='applicant'",
    [application]);
  if (!rows[0]) return undefined;
  const keys = requireKeys(operation.ninKeys);
  return { keys, nin: open(keys, rows[0].key_id, rows[0].sealed, application + ':applicant'), policyVersion: rows[0].policy_version };
}

// The number follows the applicant to their record as declared. A record that already has another one is not theirs.
async function attachNumber(operation: Operation, identifier: Applicant, person: string, application: string) {
  const held = await numberOf(operation.db, identifier.keys, person);
  if (held && held.nin !== identifier.nin) throw new RequestError(409, 'NIN_MISMATCH');
  if (!held) {
    await declare(operation.db, identifier.keys, operation.context.organisationId, person, identifier.nin,
      identifier.policyVersion);
  }
  await operation.db.execute("UPDATE identity_consent SET person_id=? WHERE application_id=? AND subject='applicant'",
    [person, application]);
}

// The representation checked for a minor's file no longer counts once the recorded one has changed since.
async function assertRepresentationCurrent(operation: Operation, application: Application, person: string) {
  if (ageOn(application.birth_date, civilToday()) >= civilMajority) return;
  const since = application.representation_verified_at;
  if (since && await representationChangedSince(operation.db, person, String(since))) {
    throw new RequestError(409, 'REPRESENTATION_UNVERIFIED');
  }
}

// Acceptance is not membership, payment or assignment. Confirmation records what each of them requires.
async function confirm(operation: Operation, command: Of<'application.confirm'>) {
  const { db, context } = operation;
  const application = await requireApplication(operation, command.applicationId);
  requireRegistration(context, application.kind);
  if (application.state !== 'accepted' || !application.person_id) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  await candidatesOf(operation, application);
  await assertRepresentationCurrent(operation, application, application.person_id);
  // A collision or a contradiction still open is settled before anything becomes final.
  const blocked = await admissionBlock(db, context.organisationId, application.person_id);
  if (blocked) throw new RequestError(409, blocked);
  const club = isSportsClub(context.profile);
  // N3-04: a paying offer, or joining a club, needs money reconciled by the finance controls.
  if (application.fee_required || application.kind === 'membership' && club) await assertApplicationSettled(db, application.id);
  if (application.kind === 'membership') {
    if (application.renewal && !application.renewal_membership_id) throw new RequestError(409, 'MEMBERSHIP_HISTORY_REQUIRED');
    await admitMember(db, context, {
      person: application.person_id, reference: command.reference, application: application.id,
      decider: { person: operation.personId, account: operation.accountId },
      representationVerified: Boolean(application.representation_verified_at),
      renewFrom: application.renewal_membership_id ?? undefined,
    });
  }
  // The membership that opened this offer at acceptance may have ended since.
  if (application.members_only) await requireMember(operation, application.person_id);
  await checkCampaignPerson(db, application, application.person_id);
  if (application.group_id) {
    const group = await requireGroup(operation, application.group_id);
    const [member] = await db.execute<RowDataPacket[]>(
      "SELECT id FROM activity_assignment WHERE group_id=? AND person_id=? AND role='member' AND ended_at IS NULL",
      [group.id, application.person_id]);
    if (!member.length) {
      await assign(operation, group, application.person_id, 'member', command.reference,
        { derogation: command.derogationReference, enrolled: true });
    }
  }
  const result=await transition(operation, application, 'confirmed', undefined, command.reference);
  if(application.kind!=='membership')await issueConfiguredTicket(db,context,application.id,operation.accountId,command.reference);
  return result;
}

async function decide(
  operation: Operation, command: Of<'application.request-info'> | Of<'application.reject'> | Of<'application.waitlist'>,
) {
  const application = await requireApplication(operation, command.applicationId);
  if (command.action !== 'application.reject') requireRegistration(operation.context, application.kind);
  await candidatesOf(operation, application);
  // An accepted file that is never confirmed can still be refused, which frees its place.
  const releasable = command.action === 'application.reject' && application.state === 'accepted';
  if (!undecided.includes(application.state) && !releasable) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  if (command.action === 'application.request-info') return transition(operation, application, 'needs-info', command.message);
  if (command.action === 'application.reject') {
    return transition(operation, application, 'rejected', command.message, command.reference);
  }
  return transition(operation, application, 'waitlisted', undefined, command.reference);
}

// Guided account invitation for an adult external participant whose dossier already designates their unique person record.
// Never creates a duplicate person/account or an implicit membership; minors remain accessed via their legal representative.
async function inviteParticipant(
  operation: Operation, command: Of<'application.invite-participant'>, config: AssociationConfig,
) {
  const { db, context } = operation;
  await operation.demand('people.manage');
  requireFeature(context, 'ED-053');
  if (!config.identityKey) throw new RequestError(409, 'IDENTITY_KEY_REQUIRED');
  const application = await requireApplication(operation, command.applicationId);
  if (application.kind === 'membership') throw new RequestError(404, 'NOT_FOUND');
  if (!application.person_id || !['accepted', 'confirmed'].includes(application.state)) {
    throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  }
  await assertNoInterest(operation, application.person_id);
  const [[person]] = await db.execute<(RowDataPacket & { name: string; birth_date: string | null })[]>(
    `SELECT p.name,c.birth_date FROM identity_person p LEFT JOIN person_civil c ON c.person_id=p.id
     WHERE p.id=? AND p.organisation_id=? FOR UPDATE`, [application.person_id, context.organisationId]);
  if (!person) throw new RequestError(404, 'NOT_FOUND');
  const birth = person.birth_date ?? application.birth_date;
  if (ageOn(birth, civilToday()) < civilMajority) throw new RequestError(409, 'MINOR_ACCOUNT_FORBIDDEN');
  await assertSingleAccount(db, context.organisationId, application.person_id);
  const [[existing]] = await db.execute<(RowDataPacket & {
    id: string; enabled: number; password_hash: string; role: string; email: string;
  })[]>(
    `SELECT a.id,a.enabled,a.password_hash,a.role,a.email FROM account_person ap JOIN account a ON a.id=ap.account_id
     WHERE ap.person_id=? FOR UPDATE`, [application.person_id]);
  let invitation: { accountId: string; invitation: string };
  if (existing) {
    if (existing.enabled || existing.password_hash !== 'pending-enrolment' || existing.role !== 'individual') {
      throw new RequestError(409, 'ACCOUNT_EXISTS');
    }
    if (command.email && command.email !== existing.email) throw new RequestError(409, 'ACCOUNT_EXISTS');
    invitation = await issueInvitation(db, { accountId: existing.id, participantApplicationId: application.id });
  } else {
    const [[household]] = await db.execute<(RowDataPacket & { email: string })[]>(
      'SELECT email FROM registration_household WHERE id=?', [application.household_id]);
    const email = (command.email ?? household?.email ?? '').trim().toLowerCase();
    if (!z.email().max(254).safeParse(email).success) throw new RequestError(422, 'INVALID_INPUT');
    invitation = await issueInvitation(db, {
      installationId: config.installationId, personId: application.person_id, name: person.name, email, participantApplicationId: application.id,
    });
  }
  await operation.log(application.person_id, command.reference);
  return invitation;
}

async function run(operation: Operation, command: ActivityCommand, config: AssociationConfig) {
  const { db, context } = operation;
  switch (command.action) {
    case 'section.create': {
      const section = await insertSection(db, context.organisationId, command);
      await operation.log(section, command.reference);
      return { id: section };
    }
    case 'section.archive': {
      const [open] = await db.execute<RowDataPacket[]>(
        'SELECT id FROM activity_group WHERE section_id=? AND archived_at IS NULL', [command.sectionId]);
      if (open.length) throw new RequestError(409, 'GROUPS_ACTIVE');
      const [result] = await db.execute<ResultSetHeader>(
        'UPDATE activity_section SET archived_at=UTC_TIMESTAMP(3) WHERE id=? AND organisation_id=? AND archived_at IS NULL',
        [command.sectionId, context.organisationId]);
      if (!result.affectedRows) throw new RequestError(404, 'NOT_FOUND');
      await operation.log(command.sectionId, command.reference);
      return { done: true };
    }
    case 'person.birth-date': {
      await requirePerson(db, context.organisationId, command.personId);
      await assertNoInterest(operation, command.personId);
      const [known] = await db.execute<(RowDataPacket & { birth_date: string; reference: string })[]>(
        'SELECT birth_date,reference FROM person_civil WHERE person_id=?', [command.personId]);
      // Changing a recorded date moves age and majority: it needs the authority over records, and the old value stays.
      if (known[0] && known[0].birth_date !== command.birthDate) {
        await operation.demand('people.manage');
        await db.execute('INSERT INTO person_civil_history (person_id,birth_date,reference,replaced_by) VALUES (?,?,?,?)',
          [command.personId, known[0].birth_date, known[0].reference, operation.accountId]);
      }
      if (command.birthDate > civilToday() || ageOn(command.birthDate, civilToday()) > 120) {
        throw new RequestError(422, 'INVALID_INPUT');
      }
      await db.execute(
        `INSERT INTO person_civil (person_id,birth_date,reference) VALUES (?,?,?)
         ON DUPLICATE KEY UPDATE birth_date=VALUES(birth_date),reference=VALUES(reference),recorded_at=UTC_TIMESTAMP(3)`,
        [command.personId, command.birthDate, command.reference]);
      await operation.log(command.personId, command.reference);
      return { done: true };
    }
    case 'group.create': {
      assertCriteria(operation, command);
      await one(db, 'SELECT id FROM activity_section WHERE id=? AND organisation_id=? AND archived_at IS NULL',
        [command.sectionId, context.organisationId]);
      const group = await insertGroup(db, command);
      await operation.log(group, command.reference);
      return { id: group };
    }
    case 'group.update': {
      assertCriteria(operation, command);
      await requireGroup(operation, command.groupId);
      await db.execute(
        `UPDATE activity_group SET label=?,level=?,min_age=?,max_age=?,capacity=?,age_rule=?,required_discipline=?,
           required_grade=?,members_required=?,reference=?,required_category=?,required_level=?,required_conditions=?,
           enrolment_required=?
         WHERE id=?`,
        [command.label, command.level ?? null, command.minAge ?? null, command.maxAge ?? null, command.capacity ?? null,
          command.ageRule, command.requiredDiscipline || null, command.requiredGrade || null, command.membersRequired,
          command.reference, command.requiredCategory || null, command.requiredLevel || null,
          JSON.stringify(command.requiredConditions), command.enrolmentRequired, command.groupId]);
      await operation.log(command.groupId, command.reference);
      return { done: true };
    }
    case 'group.archive': {
      // Archiving closes current assignments; sessions, attendance and registrations remain.
      await requireGroup(operation, command.groupId);
      await db.execute('UPDATE activity_assignment SET ended_at=UTC_TIMESTAMP(3),end_reference=? WHERE group_id=? AND ended_at IS NULL',
        [command.reference, command.groupId]);
      await db.execute('UPDATE activity_session SET cancelled_at=UTC_TIMESTAMP(3) WHERE group_id=? AND starts_at>UTC_TIMESTAMP(3)',
        [command.groupId]);
      await db.execute('UPDATE activity_group SET archived_at=UTC_TIMESTAMP(3) WHERE id=? AND archived_at IS NULL',
        [command.groupId]);
      await operation.log(command.groupId, command.reference);
      return { done: true };
    }
    case 'assignment.start':
      return { id: await assign(operation, await requireGroup(operation, command.groupId), command.personId, command.role,
        command.reference, { derogation: command.derogationReference }) };
    case 'assignment.end':
      await endAssignment(operation, command.assignmentId, command.reference);
      return { done: true };
    case 'assignment.transfer': {
      const previous = await endAssignment(operation, command.assignmentId, command.reference);
      if (previous.group_id === command.groupId) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
      return { id: await assign(operation, await requireGroup(operation, command.groupId), previous.person_id, previous.role,
        command.reference, { derogation: command.derogationReference }) };
    }
    case 'batch.transfer': return prepareBatch(operation, command);
    case 'batch.cancel': return cancelBatch(operation, command);
    case 'session.plan':
    case 'session.plan-advanced': return planSessions(operation, command);
    case 'session.offer': return linkSessionOffer(operation,command);
    case 'session.substitute': return substitute(operation, command);
    case 'resource.create':
    case 'resource.archive':
    case 'resource.close': return operateResource(operation, command);
    case 'session.cancel': {
      const [result] = await db.execute<ResultSetHeader>(
        `UPDATE activity_session x JOIN activity_group g ON g.id=x.group_id JOIN activity_section s ON s.id=g.section_id
         SET x.cancelled_at=UTC_TIMESTAMP(3) WHERE x.id=? AND s.organisation_id=? AND x.cancelled_at IS NULL
         AND x.starts_at>UTC_TIMESTAMP(3)`, [command.sessionId, context.organisationId]);
      if (!result.affectedRows) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
      await operation.log(command.sessionId, command.reference);
      return { done: true };
    }
    case 'attendance.record': return recordAttendance(operation, command);
    case 'attendance.scan': {
      requireFeature(context, 'ED-025');
      if(command.code.startsWith('NASSIJT1:')){
        requireFeature(context,'ED-053');
        const ticket=await ticketFromToken(db,config,command.code);
        if(!ticket||ticket.organisation_id!==context.organisationId||await ticketState(db,ticket)!=='active')
          throw new RequestError(409,'NOT_ENTITLED');
        return recordAttendance(operation,{action:'attendance.record',sessionId:command.sessionId,
          entries:[{personId:ticket.person_id,status:'present'}]},true,ticket.offer_id);
      }
      const card = await requireScannedCard(db, config, context.organisationId, command.code);
      return recordAttendance(operation, { action: 'attendance.record', sessionId: command.sessionId,
        entries: [{ personId: card.person_id, status: 'present' }] }, true);
    }
    case 'offer.create': return createOffer(operation, command);
    case 'offer.publish':
    case 'offer.close': {
      if (command.action === 'offer.publish') {
        const offer = await one<RowDataPacket & { kind: string }>(db,
          'SELECT kind FROM activity_offer WHERE id=? AND organisation_id=? FOR UPDATE', [command.offerId, context.organisationId]);
        requireRegistration(context, offer.kind);
      }
      const [from, to] = command.action === 'offer.publish' ? ['draft', 'published'] : ['published', 'closed'];
      const [result] = await db.execute<ResultSetHeader>(
        'UPDATE activity_offer SET state=? WHERE id=? AND organisation_id=? AND state=?',
        [to!, command.offerId, context.organisationId, from!]);
      if (!result.affectedRows) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
      await operation.log(command.offerId, command.reference);
      return { done: true };
    }
    case 'application.claim.approve':
    case 'application.claim.reject': return decideClaim(operation,command);
    case 'application.accept': return accept(operation, command);
    case 'application.verify-representation': return verifyRepresentation(operation, command);
    case 'application.purge-documents': return purgeDocuments(operation, command);
    case 'retention.set': return setRetention(operation, command);
    case 'application.confirm': return confirm(operation, command);
    case 'application.invite-participant': return inviteParticipant(operation, command, config);
    case 'application.request-info':
    case 'application.reject':
    case 'application.waitlist': return decide(operation, command);
    case 'grade.record': {
      // Passing an exam never awards a grade: the awarding authority and its proof are recorded separately.
      requireFeature(context, 'ED-030');
      await requirePerson(db, context.organisationId, command.personId);
      if (command.awardedOn > civilToday()) throw new RequestError(422, 'INVALID_DATE_RANGE');
      await assertNoInterest(operation, command.personId);
      const grade = await insertGrade(db, command, operation.accountId);
      await operation.log(grade, command.reference);
      return { id: grade };
    }
    case 'qualification.record': {
      await requirePerson(db, context.organisationId, command.personId);
      await assertNoInterest(operation, command.personId);
      if (command.validUntil && command.validUntil < civilToday()) throw new RequestError(422, 'INVALID_DATE_RANGE');
      const qualification = await insertQualification(db, command, operation.accountId);
      await operation.log(qualification, command.reference);
      return { id: qualification };
    }
    case 'qualification.withdraw': {
      const found = await one<RowDataPacket & { person_id: string }>(db,
        `SELECT q.person_id FROM activity_qualification q JOIN identity_person p ON p.id=q.person_id
         WHERE q.id=? AND p.organisation_id=? AND q.withdrawn_at IS NULL FOR UPDATE`,
        [command.qualificationId, context.organisationId]);
      await assertNoInterest(operation, found.person_id);
      await db.execute('UPDATE activity_qualification SET withdrawn_at=UTC_TIMESTAMP(3),withdraw_reference=? WHERE id=?',
        [command.reference, command.qualificationId]);
      await operation.log(command.qualificationId, command.reference);
      return { done: true };
    }
    case 'grade.withdraw': {
      const [result] = await db.execute<ResultSetHeader>(
        `UPDATE activity_grade g JOIN identity_person p ON p.id=g.person_id
         SET g.withdrawn_at=UTC_TIMESTAMP(3),g.withdraw_reference=?
         WHERE g.id=? AND p.organisation_id=? AND g.withdrawn_at IS NULL`,
        [command.reference, command.gradeId, context.organisationId]);
      if (!result.affectedRows) throw new RequestError(404, 'NOT_FOUND');
      await operation.log(command.gradeId, command.reference);
      return { done: true };
    }
  }
}

export async function operateActivities(pool: Pool, config: AssociationConfig, input: unknown, session?: string) {
  const parsed = commands.safeParse(input);
  if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
  const command = parsed.data;
  return transaction(pool, async (db) => {
    // Deleting what has reached its term does not depend on the licence; the same authorities are required.
    const context = command.action === 'application.purge-documents' || command.action === 'retention.set' || command.action === 'application.claim.reject'
      ? await requireSecurityContext(db, config) : await requireMutationContext(db, config);
    const actor = await individualActor(db, session);
    const grants = await liveGrants(db, actor.personId);
    const holds = async (permission: Permission) => grants.some((grant) => grant.permission === permission &&
      grant.family_id === null && grant.organ_id === null);
    const demand = async (permission: Permission) => {
      if (!await holds(permission)) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    };
    if (/^(application)\./.test(command.action)) await demand('registration.decide');
    else if (command.action !== 'attendance.record' && command.action !== 'attendance.scan') await demand('activities.manage');
    return run({ db, context, personId: actor.personId, accountId: actor.accountId, ninKeys: config.ninKeys, holds, demand,
      log: (subject, proof) => journalIdentity(db, context,
        { actor: actor.accountId, action: command.action, subject, reference: proof }),
    }, command, config);
  });
}


async function batchOperation(
  db: PoolConnection, config: AssociationConfig, context: Operation['context'], account: string, person: string,
): Promise<Operation> {
  const grants = await liveGrants(db, person);
  const holds = async (permission: Permission) => grants.some((grant) => grant.permission === permission &&
    grant.family_id === null && grant.organ_id === null);
  const demand = async (permission: Permission) => {
    if (!await holds(permission)) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
  };
  await demand('activities.manage');
  requireFeature(context, 'ED-012');
  return { db, context, personId: person, accountId: account, ninKeys: config.ninKeys, holds, demand,
    log: (subject, proof) => journalIdentity(db, context, { actor: account, action: 'batch.transfer', subject, reference: proof }) };
}

// What applying now would do. Everything is undone before the transaction ends.
export async function simulateBatch(
  pool: Pool, config: AssociationConfig, session: string | undefined, from: string, to: string,
) {
  return transaction(pool, async (db) => {
    const context = await requireMutationContext(db, config);
    const actor = await individualActor(db, session);
    const operation = await batchOperation(db, config, context, actor.accountId, actor.personId);
    await db.query('SAVEPOINT batch_simulation');
    const result = await transferMembers(operation, from, to, 'simulation');
    await db.query('ROLLBACK TO SAVEPOINT batch_simulation');
    return result;
  });
}

// Runs what is due, under the authority its author still holds on that day.
export async function runBatches(pool: Pool, config: AssociationConfig) {
  const [due] = await pool.query<(RowDataPacket & {
    id: string; source_group_id: string; target_group_id: string; reference: string; account_id: string;
  })[]>(`SELECT id,source_group_id,target_group_id,reference,account_id FROM activity_batch
    WHERE executed_at IS NULL AND cancelled_at IS NULL AND failure IS NULL AND run_on<=? ORDER BY run_on,id LIMIT 10`,
  [civilToday()]);
  let done = 0;
  for (const batch of due) {
    try {
      done += await transaction(pool, async (db) => {
        const context = await requireMutationContext(db, config);
        const [claim] = await db.execute<RowDataPacket[]>(
          'SELECT id FROM activity_batch WHERE id=? AND executed_at IS NULL AND cancelled_at IS NULL FOR UPDATE', [batch.id]);
        if (!claim.length) return 0;
        const [authors] = await db.execute<(RowDataPacket & { person_id: string })[]>(
          'SELECT p.person_id FROM account_person p JOIN account a ON a.id=p.account_id AND a.enabled=1 WHERE a.id=?',
          [batch.account_id]);
        if (!authors[0]) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
        const operation = await batchOperation(db, config, context, batch.account_id, authors[0].person_id);
        const result = await transferMembers(operation, batch.source_group_id, batch.target_group_id, batch.reference);
        await db.execute('UPDATE activity_batch SET executed_at=UTC_TIMESTAMP(3),moved=?,refused=? WHERE id=?',
          [result.moved.length, result.refused.length, batch.id]);
        await operation.log(batch.id, batch.reference);
        return 1;
      });
    } catch (error) {
      if (!(error instanceof RequestError)) throw error;
      // A suspended licence is temporary; the other refusals need a person.
      if (error.code !== 'LICENCE_MUTATIONS_UNAVAILABLE') {
        await pool.execute('UPDATE activity_batch SET failure=? WHERE id=? AND executed_at IS NULL',
          [error.code.slice(0, 50), batch.id]);
      }
    }
  }
  return done;
}

// The restricted scanner path has no personal identity or broad activity permission.
// Only the already-authorized session may use the existing QR attendance writer.
export async function scanFromDedicatedAccount(pool: Pool, config: AssociationConfig, session: string | undefined,
  target: string, code: string) {
  return transaction(pool, async (db) => {
    const context = await requireMutationContext(db,config);
    const scanner = await authorizeScannerScope(db,config,session,context,'session',target);
    return run({
      db,context,personId:'',accountId:scanner.account_id,ninKeys:config.ninKeys,scannerSession:target,
      holds: async () => false,
      demand: async () => { throw new RequestError(403,'IDENTITY_ACCESS_DENIED'); },
      log: (subject,proof) => journalIdentity(db,context,{actor:scanner.account_id,action:'attendance.scan',subject,reference:proof}),
    }, {action:'attendance.scan',sessionId:target,code},config);
  });
}
