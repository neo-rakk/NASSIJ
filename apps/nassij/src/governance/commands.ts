import { randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { permission, reference, requirePerson, revokePersonSessions, sqlTime } from '../identity/access.ts';
import { insertGrant } from '../identity/people.ts';
import { fingerprint } from '../publisher.ts';
import { knownConstraints, qualifiedConstraints, violations } from './constraints.ts';
import { governed, organInstances, requireOrganRecord } from './context.ts';
import type { Channel, Operation, Organ } from './context.ts';
import { assertDecisionEvidence, decisionEvidence, recordsDigest } from './dossier.ts';
import { applyEligibility, eligibilityIssues, exercisable, running, suspendOfficeAccess }
  from './eligibility.ts';
import { attributionsOf, findFramework, frameworkRules, frameworkVersion, functionRule, json, organRule,
  requireFramework, singleInstance } from './framework.ts';
import type { Framework, FrameworkRules, FunctionRule } from './framework.ts';
import { triggerObligations } from './obligations.ts';
import { addDays, addMonths, canonical, civilDate, fromSql } from './rules.ts';

const id = z.uuid();
const code = z.string().regex(/^[a-z][a-z0-9-]{1,39}$/);
const commands = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('framework.record'), effectiveFrom: z.iso.date(), rules: z.unknown(), reference,
    appliesToPending: z.enum(['keep', 'review']).default('keep') }),
  z.strictObject({ action: z.literal('resolution.review'), resolutionId: id, reference,
    findings: z.string().trim().min(1).max(1000) }),
  z.strictObject({ action: z.literal('office.take-effect'), officeId: id, reference, reviewReference: reference.optional() }),
  z.strictObject({ action: z.literal('organ.create'), code, label: z.string().trim().min(1).max(120), reference }),
  z.strictObject({ action: z.literal('member.add'), organId: id, personId: id, category: code, reference }),
  z.strictObject({ action: z.literal('member.end'), memberId: id, reference }),
  z.strictObject({ action: z.literal('office.record'), organId: id, personId: id, functionCode: code,
    basis: z.enum(['existing', 'election', 'designation', 'interim', 'replacement']),
    startsAt: z.iso.datetime(), endsAt: z.iso.datetime(), replacesId: id.optional(), resolutionId: id.optional(),
    decidedByOfficeId: id.optional(), eligibilityReference: reference.optional(), reviewReference: reference.optional(),
    permissions: z.array(permission).max(12).optional(), reference }),
  z.strictObject({ action: z.literal('office.end'), officeId: id,
    reason: z.enum(['term', 'resignation', 'revocation', 'vacancy', 'error']), reference }),
  z.strictObject({ action: z.literal('office.review'), officeId: id,
    outcome: z.enum(['maintained', 'access-suspended', 'access-restored']), reference }),
  z.strictObject({ action: z.literal('resolution.invalidate'), resolutionId: id, reference }),
  z.strictObject({ action: z.literal('obligation.assign'), obligationId: id, organId: id, reference }),
  z.strictObject({ action: z.literal('obligation.complete'), obligationId: id, evidence: reference }),
  z.strictObject({ action: z.literal('handover.prepare'), officeId: id, items: z.string().trim().min(1).max(4000), reference }),
  z.strictObject({ action: z.literal('handover.receive'), officeId: id, incomingOfficeId: id }),
]);
type Command = z.infer<typeof commands>;
type Of<A extends Command['action']> = Extract<Command, { action: A }>;

// Rules and permission grants rest on documents checked outside the application, as lot 1 mandates do.
function localOnly(command: Command) {
  return command.action === 'framework.record' || command.action === 'resolution.invalidate' ||
    command.action === 'resolution.review' ||
    command.action === 'office.review' && command.outcome === 'access-restored' ||
    command.action === 'office.record' && (Boolean(command.permissions?.length) || command.basis === 'existing');
}

type Office = RowDataPacket & {
  id: string; organ_id: string; person_id: string; function_code: string;
  starts_at: string; ends_at: string; ended_at: string | null; end_reason: string | null; access_suspended_at: string | null;
  effect_pending: number; effect_permissions: unknown; resolution_id: string | null; basis: string;
  eligibility_reference: string | null; review_reference: string | null; framework_version: number;
};

async function requireOffice(db: PoolConnection, organisation: string, office: string) {
  const [rows] = await db.execute<(Office & { organ_code: string })[]>(
    `SELECT f.*,o.code AS organ_code FROM governance_office f JOIN governance_organ o ON o.id=f.organ_id
     WHERE f.id=? AND o.organisation_id=? FOR UPDATE`, [office, organisation],
  );
  if (!rows[0]) throw new RequestError(404, 'NOT_FOUND');
  return rows[0];
}

function assertQualified(config: AssociationConfig, operation: Operation, rules: FrameworkRules) {
  if (config.mode !== 'production') return;
  const published = config.publication?.profiles.find((item) =>
    item.code === operation.context.profile && item.version === operation.context.version);
  const laws = new Set(published?.sources.map((item) => item.code));
  if (rules.sources.some((item) => item.verification !== 'verified' || item.kind === 'law' && !laws.has(item.code))) {
    throw new RequestError(409, 'GOVERNANCE_SOURCE_UNQUALIFIED');
  }
}

function assertCompliant(operation: Operation, rules: FrameworkRules, refusal: string) {
  const constraints = qualifiedConstraints(operation.config, operation.context);
  if (violations(rules, constraints).length) throw new RequestError(409, refusal);
  return constraints;
}

async function recordFramework(operation: Operation, command: Of<'framework.record'>) {
  const { db, config, context } = operation;
  const parsed = frameworkRules.safeParse(command.rules);
  if (!parsed.success) throw new RequestError(422, 'GOVERNANCE_FRAMEWORK_INVALID');
  const [profile] = await db.execute<(RowDataPacket & { nature: FrameworkRules['natures'][number] })[]>(
    'SELECT nature FROM regulatory_profile WHERE code=?', [context.profile],
  );
  if (!profile[0] || !parsed.data.natures.includes(profile[0].nature)) {
    throw new RequestError(422, 'GOVERNANCE_PROFILE_MISMATCH');
  }
  assertQualified(config, operation, parsed.data);
  const constraints = assertCompliant(operation, parsed.data, 'GOVERNANCE_CONSTRAINT_VIOLATION');
  const [last] = await db.execute<(RowDataPacket & { version: number; effective_from: string })[]>(
    'SELECT version,effective_from FROM governance_framework WHERE organisation_id=? ORDER BY version DESC LIMIT 1',
    [context.organisationId],
  );
  if (last[0] && command.effectiveFrom < last[0].effective_from) throw new RequestError(422, 'INVALID_DATE_RANGE');
  const [used] = await db.execute<(RowDataPacket & { code: string })[]>(
    'SELECT DISTINCT code FROM governance_organ WHERE organisation_id=?', [context.organisationId],
  );
  if (used.some((organ) => !parsed.data.organs.some((item) => item.code === organ.code))) {
    throw new RequestError(409, 'GOVERNANCE_RULE_UNKNOWN');
  }
  const version = (last[0]?.version ?? 0) + 1;
  await db.execute(
    `INSERT INTO governance_framework
      (organisation_id,version,reference,effective_from,rules,digest,profile_code,profile_version,constraints_snapshot,
       publication_sequence,pending_policy) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    [context.organisationId, version, command.reference, command.effectiveFrom, JSON.stringify(parsed.data),
      fingerprint(parsed.data), context.profile, context.version, canonical(constraints), context.sequence ?? null,
      command.appliesToPending],
  );
  await operation.log('governance.framework', context.organisationId, command.reference);
  return { version };
}

async function addMember(operation: Operation, command: Of<'member.add'>) {
  const { db, context, actor, today } = operation;
  const organ = await requireOrganRecord(db, context.organisationId, command.organId);
  await operation.require('governance.manage', organ.id);
  if (actor?.personId === command.personId) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
  await requirePerson(db, context.organisationId, command.personId);
  const framework = await requireFramework(db, context.organisationId, today);
  const category = organRule(framework.rules, organ.code).categories.find((item) => item.code === command.category);
  if (!category) throw new RequestError(422, 'GOVERNANCE_RULE_UNKNOWN');
  const [members] = await db.execute<(RowDataPacket & { person_id: string; category: string })[]>(
    'SELECT person_id,category FROM governance_member WHERE organ_id=? AND ended_at IS NULL', [organ.id],
  );
  if (members.some((item) => item.person_id === command.personId)) throw new RequestError(409, 'MEMBER_EXISTS');
  if (category.voting && category.maxVoting &&
    members.filter((item) => item.category === category.code).length >= category.maxVoting) {
    throw new RequestError(409, 'SEATS_FILLED');
  }
  const member = randomUUID();
  await db.execute(
    `INSERT INTO governance_member (id,organ_id,person_id,category,voting,starts_at,reference)
     VALUES (?,?,?,?,?,UTC_TIMESTAMP(3),?)`,
    [member, organ.id, command.personId, category.code, category.voting, command.reference],
  );
  await operation.log('governance.member-added', member, command.reference);
  return { id: member };
}

async function endMember(operation: Operation, command: Of<'member.end'>) {
  const { db, context } = operation;
  const [rows] = await db.execute<(RowDataPacket & { organ_id: string; person_id: string })[]>(
    `SELECT m.organ_id,m.person_id FROM governance_member m JOIN governance_organ o ON o.id=m.organ_id
     WHERE m.id=? AND m.ended_at IS NULL AND o.organisation_id=?`, [command.memberId, context.organisationId],
  );
  const member = rows[0];
  if (!member) throw new RequestError(404, 'NOT_FOUND');
  await operation.require('governance.manage', member.organ_id);
  const [offices] = await db.execute<RowDataPacket[]>(
    `SELECT id FROM governance_office WHERE organ_id=? AND person_id=? AND ended_at IS NULL
     AND ends_at>UTC_TIMESTAMP(3)`, [member.organ_id, member.person_id],
  );
  if (offices.length) throw new RequestError(409, 'OFFICE_ACTIVE');
  await db.execute('UPDATE governance_member SET ended_at=UTC_TIMESTAMP(3),end_reference=? WHERE id=?',
    [command.reference, command.memberId]);
  await applyEligibility(db, context, operation.actor?.accountId, member.person_id, command.reference);
  await revokePersonSessions(db, member.person_id);
  await operation.log('governance.member-ended', command.memberId, command.reference);
  return { ended: true };
}

// The collective decision must be final, competent for this very instance, unused and not superseded.
async function requireDecision(
  operation: Operation, command: Of<'office.record'>, organ: Organ, rule: FunctionRule, framework: Framework,
) {
  const { db, context } = operation;
  const [rows] = await db.execute<(RowDataPacket & {
    elected: unknown; function_code: string | null; mode: 'election' | 'designation' | null; target_organ_id: string | null;
    meeting_id: string; meeting_organ: string; meeting_code: string; framework_version: number; closed_at: string;
    state: string; quorum_met: number; recorded_at: string; invalid: number; approved: number;
  })[]>(
    `SELECT r.elected,r.function_code,r.mode,r.target_organ_id,r.recorded_at,m.id AS meeting_id,m.organ_id AS meeting_organ,
       o.code AS meeting_code,m.framework_version,m.closed_at,m.state,m.quorum_met,
       EXISTS(SELECT 1 FROM governance_invalidation i WHERE i.resolution_id=r.id) AS invalid,
       EXISTS(SELECT 1 FROM governance_minutes x WHERE x.meeting_id=m.id AND x.state='approved') AS approved
     FROM governance_resolution r JOIN governance_meeting m ON m.id=r.meeting_id
     JOIN governance_organ o ON o.id=m.organ_id WHERE r.id=? AND r.outcome='adopted' AND o.organisation_id=? FOR UPDATE`,
    [command.resolutionId!, context.organisationId],
  );
  const decision = rows[0];
  const elected = z.array(id).safeParse(json(decision?.elected ?? null));
  if (!decision || decision.function_code !== organ.code + '.' + rule.code || !elected.success ||
    !elected.data.includes(command.personId)) throw new RequestError(409, 'ELECTION_MISMATCH');
  // Resolutions recorded before instances were stored only identify an organ that has a single instance.
  const target = decision.target_organ_id ??
    ((await organInstances(db, context.organisationId, organ.code)).length === 1 ? organ.id : null);
  if (target !== organ.id) throw new RequestError(409, 'ELECTION_MISMATCH');
  const mode = decision.mode ?? 'election';
  const competent = (ways: ReturnType<typeof attributionsOf>) => ways.some((way) => way.mode === mode &&
    way.organ === decision.meeting_code && (decision.meeting_code !== organ.code || decision.meeting_organ === organ.id));
  const ways = (source: FunctionRule) => command.basis === 'interim' ? source.interimBy ?? [] : attributionsOf(source);
  if ((command.basis === 'election' || command.basis === 'designation') && command.basis !== mode) {
    throw new RequestError(409, 'ATTRIBUTION_MODE_FORBIDDEN');
  }
  if (!competent(ways(rule))) throw new RequestError(409, 'ORGAN_NOT_COMPETENT');
  if (decision.invalid || decision.state !== 'closed' || !decision.quorum_met || !decision.approved) {
    throw new RequestError(409, 'DECISION_NOT_FINAL');
  }
  // A change of competence or mode since the decision requires an explicit, recorded re-examination.
  const then = await frameworkVersion(db, context.organisationId, decision.framework_version);
  if (then.version !== framework.version) {
    const former = functionRule(then.rules, organ.code, rule.code);
    if (canonical(ways(former)) !== canonical(ways(rule)) && !command.reviewReference) {
      throw new RequestError(409, 'GOVERNANCE_REVIEW_REQUIRED');
    }
  }
  const decided = civilDate(fromSql(decision.closed_at));
  const starts = new Date(command.startsAt);
  const latest = rule.effectWithinDays === undefined ? addMonths(fromSql(decision.closed_at), rule.termMonths)
    : addDays(fromSql(decision.closed_at), rule.effectWithinDays);
  if (civilDate(starts) < decided || civilDate(starts) > civilDate(latest)) {
    throw new RequestError(409, 'DECISION_DATE_MISMATCH');
  }
  const [uses] = await db.execute<RowDataPacket[]>(
    `SELECT id FROM governance_office WHERE resolution_id=? AND person_id=?
     AND (end_reason IS NULL OR end_reason<>'error')`, [command.resolutionId!, command.personId],
  );
  if (uses.length) throw new RequestError(409, 'DECISION_ALREADY_USED');
  if (rule.seats === 1) {
    const [later] = await db.execute<RowDataPacket[]>(
      `SELECT r.id FROM governance_resolution r WHERE r.target_organ_id=? AND r.function_code=? AND r.outcome='adopted'
       AND r.recorded_at>? AND NOT EXISTS(SELECT 1 FROM governance_invalidation i WHERE i.resolution_id=r.id)`,
      [organ.id, decision.function_code, decision.recorded_at],
    );
    if (later.length) throw new RequestError(409, 'DECISION_SUPERSEDED');
  }
  return { decided, meetingId: decision.meeting_id };
}

// An individual designation is taken by the current holder of the competent office, in the right instance.
async function requireDecider(operation: Operation, command: Of<'office.record'>, organ: Organ, rule: FunctionRule) {
  const { db, context, actor } = operation;
  const office = await requireOffice(db, context.organisationId, command.decidedByOfficeId!);
  if (command.basis === 'election') throw new RequestError(409, 'ATTRIBUTION_MODE_FORBIDDEN');
  const ways = command.basis === 'interim' ? rule.interimBy ?? [] : attributionsOf(rule);
  const competent = ways.some((way) => way.mode === 'designation' && way.officer?.organ === office.organ_code &&
    way.officer.function === office.function_code && (office.organ_code !== organ.code || office.organ_id === organ.id));
  if (!competent || !exercisable(office) || office.person_id === command.personId ||
    actor && actor.personId !== office.person_id) throw new RequestError(409, 'ORGAN_NOT_COMPETENT');
  operation.note(office.id);
}

async function assertSeats(db: PoolConnection, command: Of<'office.record'>, organ: Organ, rule: FunctionRule) {
  const [rows] = await db.execute<Office[]>(
    `SELECT * FROM governance_office WHERE organ_id=? AND function_code=?
     AND (end_reason IS NULL OR end_reason<>'error') ORDER BY starts_at`, [organ.id, rule.code],
  );
  const starts = new Date(command.startsAt);
  const ends = new Date(command.endsAt);
  const overlapping = rows.filter((row) => fromSql(row.starts_at) < ends && (row.ended_at
    // Ending and replacing on the same civil day is a succession, not an overlap.
    ? civilDate(starts) < civilDate(fromSql(row.ended_at)) : fromSql(row.ends_at) > starts));
  if (overlapping.length >= rule.seats || overlapping.some((row) => row.person_id === command.personId)) {
    throw new RequestError(409, 'SEATS_FILLED');
  }
  if (!rule.maxConsecutiveTerms || command.basis === 'interim') return;
  let from = starts;
  let consecutive = 0;
  for (const row of rows.filter((item) => item.person_id === command.personId && item.basis !== 'interim').reverse()) {
    if (addDays(fromSql(row.ended_at ?? row.ends_at), 1) < from) break;
    consecutive += 1;
    from = fromSql(row.starts_at);
  }
  if (consecutive >= rule.maxConsecutiveTerms) throw new RequestError(409, 'TERM_LIMIT');
}

async function assertSubstitution(operation: Operation, command: Of<'office.record'>, organ: Organ, rule: FunctionRule) {
  const { db, context } = operation;
  const previous = await requireOffice(db, context.organisationId, command.replacesId!);
  if (previous.organ_id !== organ.id || previous.function_code !== rule.code || !previous.ended_at ||
    !['resignation', 'revocation', 'vacancy'].includes(previous.end_reason ?? '')) {
    throw new RequestError(409, 'VACANCY_REQUIRED');
  }
  const vacant = fromSql(previous.ended_at);
  const limit = command.basis === 'replacement' ? fromSql(previous.ends_at)
    : rule.interimMaxDays ? addDays(vacant, rule.interimMaxDays) : undefined;
  if (!limit) throw new RequestError(422, 'GOVERNANCE_RULE_UNKNOWN');
  if (new Date(command.endsAt) > limit) throw new RequestError(422, 'TERM_EXCEEDED');
  if (civilDate(new Date(command.startsAt)) < civilDate(vacant)) throw new RequestError(422, 'INVALID_DATE_RANGE');
  if (command.basis === 'replacement') {
    const [filled] = await db.execute<RowDataPacket[]>(
      `SELECT id FROM governance_office WHERE replaces_id=? AND basis='replacement'
       AND (end_reason IS NULL OR end_reason<>'error')`, [previous.id],
    );
    if (filled.length) throw new RequestError(409, 'VACANCY_FILLED');
  }
  if (command.basis === 'interim' && rule.interimFrom) {
    const [held] = await db.execute<Office[]>(
      'SELECT * FROM governance_office WHERE organ_id=? AND person_id=? AND ended_at IS NULL', [organ.id, command.personId],
    );
    if (!held.some((office) => running(office) && rule.interimFrom!.includes(office.function_code))) {
      throw new RequestError(409, 'NOT_ELIGIBLE');
    }
  }
  return vacant;
}

// A mandate that predates the application is recorded from its proof; it is never a way to create a new one.
async function assertHistorical(command: Of<'office.record'>, organ: Organ) {
  const starts = new Date(command.startsAt);
  if (command.resolutionId || command.decidedByOfficeId || command.replacesId) throw new RequestError(422, 'INVALID_INPUT');
  if (starts >= fromSql(organ.created_at) || new Date(command.endsAt) <= new Date()) {
    throw new RequestError(409, 'HISTORICAL_OFFICE_REQUIRED');
  }
}

async function recordOffice(operation: Operation, command: Of<'office.record'>) {
  const { db, context, actor, today } = operation;
  const organ = await requireOrganRecord(db, context.organisationId, command.organId);
  await operation.require('governance.manage', organ.id);
  if (actor?.personId === command.personId) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
  const framework = await requireFramework(db, context.organisationId, today);
  const constraints = assertCompliant(operation, framework.rules, 'GOVERNANCE_REVIEW_REQUIRED');
  const rule = functionRule(framework.rules, organ.code, command.functionCode);
  const [member] = await db.execute<RowDataPacket[]>(
    'SELECT id FROM governance_member WHERE organ_id=? AND person_id=? AND ended_at IS NULL', [organ.id, command.personId],
  );
  if (!member.length) throw new RequestError(409, 'MEMBER_REQUIRED');
  const starts = new Date(command.startsAt);
  const ends = new Date(command.endsAt);
  if (ends <= starts) throw new RequestError(422, 'INVALID_DATE_RANGE');
  if (ends > addMonths(starts, rule.termMonths)) throw new RequestError(422, 'TERM_EXCEEDED');

  const substitute = command.basis === 'interim' || command.basis === 'replacement';
  if (substitute !== Boolean(command.replacesId)) throw new RequestError(422, 'INVALID_INPUT');
  let decided: string | undefined;
  let meetingId: string | undefined;
  if (command.basis === 'existing') {
    await assertHistorical(command, organ);
  } else {
    if ((command.basis === 'election' || command.basis === 'designation') &&
      !attributionsOf(rule).some((way) => way.mode === command.basis)) {
      throw new RequestError(409, 'ATTRIBUTION_MODE_FORBIDDEN');
    }
    const vacant = command.replacesId ? await assertSubstitution(operation, command, organ, rule) : undefined;
    if (Boolean(command.resolutionId) === Boolean(command.decidedByOfficeId)) {
      throw new RequestError(409, 'DECISION_REQUIRED');
    }
    if (command.resolutionId) {
      ({ decided, meetingId } = await requireDecision(operation, command, organ, rule, framework));
    }
    else await requireDecider(operation, command, organ, rule);
    // A decision taken before a seat became vacant cannot fill it.
    if (vacant && decided && decided < civilDate(vacant)) throw new RequestError(409, 'DECISION_DATE_MISMATCH');
    if ((await eligibilityIssues(db, context.organisationId, rule, organ, command.personId)).length ||
      rule.eligibility?.attestation && !command.eligibilityReference) throw new RequestError(409, 'NOT_ELIGIBLE');
  }
  await assertSeats(db, command, organ, rule);
  // Last gate before the decision produces an act: its evidence is still there and unchanged.
  const evidence = meetingId ? await assertDecisionEvidence(db, meetingId, command.resolutionId!) : undefined;
  const office = randomUUID();
  await db.execute(
    `INSERT INTO governance_office
      (id,organ_id,person_id,function_code,basis,framework_version,starts_at,ends_at,replaces_id,resolution_id,
       decision_office_id,eligibility_reference,review_reference,reference) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [office, organ.id, command.personId, rule.code, command.basis, framework.version, sqlTime(command.startsAt),
      sqlTime(command.endsAt), command.replacesId ?? null, command.resolutionId ?? null, command.decidedByOfficeId ?? null,
      command.eligibilityReference ?? null, command.reviewReference ?? null, command.reference],
  );
  // A function title grants nothing: only explicitly requested permissions that the framework allows.
  const requested = [...new Set(command.permissions)].map((permission) => {
    const allowed = rule.permissions.find((item) => item.permission === permission);
    if (!allowed) throw new RequestError(422, 'PERMISSION_NOT_ALLOWED');
    return { permission, organ: allowed.scope === 'organ' };
  });
  // Ahead of its date, nothing is issued: proofs, conditions and rights are verified when it takes effect.
  const pending = starts > new Date();
  if (pending) {
    await db.execute('UPDATE governance_office SET effect_pending=TRUE,effect_permissions=? WHERE id=?',
      [JSON.stringify(requested), office]);
  } else await issueGrants(db, office, command.personId, organ.id, rule, requested, command.startsAt, command.endsAt,
    command.reference);
  if (command.basis !== 'existing') {
    await triggerObligations(db, framework, constraints, { organisationId: context.organisationId, trigger: 'office.changed',
      organ, triggerType: 'office.started', triggerId: office, occurredAt: starts });
  }
  await operation.log('governance.office-recorded', office, command.reference,
    evidence ? { decisionEvidence: evidence } : undefined);
  return { id: office, effectPending: pending };
}

async function issueGrants(
  db: PoolConnection, office: string, person: string, organ: string, rule: FunctionRule,
  requested: readonly { permission: string; organ: boolean }[], startsAt: string, endsAt: string, proof: string,
) {
  for (const entry of requested) {
    const grant = randomUUID();
    await insertGrant(db, { id: grant, personId: person, parent: null, functionLabel: rule.label.fr.slice(0, 100),
      permission: entry.permission, familyId: null, organId: entry.organ ? organ : null,
      startsAt: sqlTime(startsAt), endsAt: sqlTime(endsAt), reference: proof });
    await db.execute('INSERT INTO governance_office_grant VALUES (?,?)', [office, grant]);
  }
}

// What the rules in force still allow for the function, never more widely than first requested.
function stillAllowed(rule: FunctionRule, requested: readonly { permission: string; organ: boolean }[]) {
  const allowed = requested.filter((entry) => rule.permissions.some((item) =>
    item.permission === entry.permission && (item.scope === 'organisation' || entry.organ)));
  return { allowed, refused: requested.filter((entry) => !allowed.includes(entry)).map((entry) => entry.permission) };
}

// The effect of a mandate recorded ahead of time: everything it rests on is checked again that day.
async function takeEffect(operation: Operation, command: Of<'office.take-effect'>) {
  const { db, context, actor, today } = operation;
  const office = await requireOffice(db, context.organisationId, command.officeId);
  await operation.require('governance.manage', office.organ_id);
  if (actor?.personId === office.person_id) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
  if (!office.effect_pending || office.access_suspended_at) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  if (office.ended_at || fromSql(office.ends_at) <= new Date()) throw new RequestError(409, 'OFFICE_ENDED');
  if (fromSql(office.starts_at) > new Date()) throw new RequestError(409, 'REQUEST_NOT_EFFECTIVE');
  const requested = z.array(z.object({ permission: z.string(), organ: z.boolean() }))
    .parse(json(office.effect_permissions ?? '[]'));
  if (actor && requested.length) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
  const framework = await requireFramework(db, context.organisationId, today);
  assertCompliant(operation, framework.rules, 'GOVERNANCE_REVIEW_REQUIRED');
  const rule = functionRule(framework.rules, office.organ_code, office.function_code);
  const organ = { id: office.organ_id, code: office.organ_code };
  const [member] = await db.execute<RowDataPacket[]>(
    'SELECT id FROM governance_member WHERE organ_id=? AND person_id=? AND ended_at IS NULL', [organ.id, office.person_id],
  );
  if (!member.length) throw new RequestError(409, 'MEMBER_REQUIRED');
  if ((await eligibilityIssues(db, context.organisationId, rule, organ, office.person_id)).length ||
    rule.eligibility?.attestation && !office.eligibility_reference) throw new RequestError(409, 'NOT_ELIGIBLE');
  // A change of the ways of attributing the function since the recording needs its own recorded re-examination.
  const then = functionRule((await frameworkVersion(db, context.organisationId, office.framework_version)).rules,
    office.organ_code, office.function_code);
  const ways = (source: FunctionRule) => office.basis === 'interim' ? source.interimBy ?? [] : attributionsOf(source);
  if (canonical(ways(then)) !== canonical(ways(rule)) && !command.reviewReference) {
    throw new RequestError(409, 'GOVERNANCE_REVIEW_REQUIRED');
  }
  const evidence = office.resolution_id ? await executable(operation, office.resolution_id) : undefined;
  const { allowed, refused } = stillAllowed(rule, requested);
  await issueGrants(db, office.id, office.person_id, office.organ_id, rule, allowed,
    fromSql(office.starts_at).toISOString(), fromSql(office.ends_at).toISOString(), command.reference);
  await db.execute(
    `UPDATE governance_office SET effect_pending=FALSE,effect_checked_at=UTC_TIMESTAMP(3),
     review_reference=COALESCE(?,review_reference) WHERE id=?`, [command.reviewReference ?? null, office.id],
  );
  await operation.log('governance.office-effective', office.id, command.reference, {
    frameworkVersion: framework.version, issued: allowed.map((entry) => entry.permission), refused,
    ...(evidence ? { decisionEvidence: evidence } : {}),
  });
  return { done: true, refused };
}

async function endOffice(operation: Operation, command: Of<'office.end'>) {
  const { db, config, context, today } = operation;
  const office = await requireOffice(db, context.organisationId, command.officeId);
  await operation.require('governance.manage', office.organ_id);
  if (office.ended_at) throw new RequestError(409, 'OFFICE_ENDED');
  await db.execute(
    'UPDATE governance_office SET ended_at=UTC_TIMESTAMP(3),end_reason=?,end_reference=? WHERE id=?',
    [command.reason, command.reference, office.id],
  );
  const [delegates] = await db.execute<(RowDataPacket & { person_id: string })[]>(
    `SELECT g.person_id FROM identity_grant g JOIN governance_office_grant l ON g.parent_id=l.grant_id
     WHERE l.office_id=? AND g.revoked_at IS NULL`, [office.id],
  );
  await db.execute(
    `UPDATE identity_grant g JOIN governance_office_grant l ON l.grant_id=g.id OR l.grant_id=g.parent_id
     SET g.revoked_at=UTC_TIMESTAMP(3) WHERE l.office_id=? AND g.revoked_at IS NULL`, [office.id],
  );
  await revokePersonSessions(db, office.person_id, ...delegates.map((item) => item.person_id));
  const framework = await findFramework(db, context.organisationId, today);
  if (framework && command.reason !== 'error') {
    await triggerObligations(db, framework, knownConstraints(config, context), { organisationId: context.organisationId,
      trigger: 'office.changed', organ: { id: office.organ_id, code: office.organ_code }, triggerType: 'office.ended',
      triggerId: office.id, occurredAt: new Date() });
  }
  await operation.log('governance.office-ended', office.id, command.reference);
  return { ended: true };
}

async function reviewOffice(operation: Operation, command: Of<'office.review'>) {
  const { db, context, actor, today } = operation;
  const office = await requireOffice(db, context.organisationId, command.officeId);
  await operation.require('governance.manage', office.organ_id);
  if (actor?.personId === office.person_id) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
  if (office.ended_at) throw new RequestError(409, 'OFFICE_ENDED');
  let details: Record<string, unknown> | undefined;
  let refused: string[] | undefined;
  if (command.outcome === 'access-suspended') {
    if (office.access_suspended_at) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
    details = { cause: ['decision'], revoked: await suspendOfficeAccess(db, office, command.reference) };
  } else if (command.outcome === 'access-restored') {
    if (!office.access_suspended_at) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
    if (fromSql(office.ends_at) <= new Date()) throw new RequestError(409, 'OFFICE_ENDED');
    const framework = await requireFramework(db, context.organisationId, today);
    assertCompliant(operation, framework.rules, 'GOVERNANCE_REVIEW_REQUIRED');
    const rule = functionRule(framework.rules, office.organ_code, office.function_code);
    const organ = { id: office.organ_id, code: office.organ_code };
    if ((await eligibilityIssues(db, context.organisationId, rule, organ, office.person_id)).length) {
      throw new RequestError(409, 'NOT_ELIGIBLE');
    }
    // Suspended grants stay revoked in history; identical new ones are issued with the new proof.
    const [grants] = await db.execute<(RowDataPacket & {
      permission: string; organ_id: string | null; starts_at: string; ends_at: string;
    })[]>(
      `SELECT g.permission,g.organ_id,g.starts_at,g.ends_at FROM identity_grant g
       JOIN governance_office_grant l ON l.grant_id=g.id
       WHERE l.office_id=? AND g.revoked_at>=? AND g.ends_at>UTC_TIMESTAMP(3)`,
      [office.id, office.access_suspended_at],
    );
    // Only what the rules in force still allow for this function comes back.
    const restored: string[] = [];
    refused = [];
    for (const entry of grants) {
      const { allowed, refused: denied } = stillAllowed(rule,
        [{ permission: entry.permission, organ: entry.organ_id !== null }]);
      refused.push(...denied);
      restored.push(...allowed.map((item) => item.permission));
      await issueGrants(db, office.id, office.person_id, office.organ_id, rule, allowed,
        fromSql(entry.starts_at).toISOString(), fromSql(entry.ends_at).toISOString(), command.reference);
    }
    await db.execute('UPDATE governance_office SET access_suspended_at=NULL,suspension_reference=NULL WHERE id=?', [office.id]);
    details = { frameworkVersion: framework.version, restored, refused };
  }
  await db.execute('UPDATE governance_office SET review_reference=? WHERE id=?', [command.reference, office.id]);
  await operation.log('governance.office-' + command.outcome, office.id, command.reference, details);
  return { done: true, ...(refused ? { refused } : {}) };
}

type ObligationRecord = RowDataPacket & {
  organ_code: string; function_code: string; organ_id: string | null; state: string;
  trigger_type: string; trigger_id: string;
};

async function requireObligation(db: PoolConnection, organisation: string, obligation: string) {
  const [rows] = await db.execute<ObligationRecord[]>(
    `SELECT organ_code,function_code,organ_id,state,trigger_type,trigger_id FROM governance_obligation
     WHERE id=? AND organisation_id=? FOR UPDATE`, [obligation, organisation],
  );
  if (!rows[0]) throw new RequestError(404, 'NOT_FOUND');
  return rows[0];
}

async function assignObligation(operation: Operation, command: Of<'obligation.assign'>) {
  const { db, context } = operation;
  await operation.require('governance.manage');
  const obligation = await requireObligation(db, context.organisationId, command.obligationId);
  const organ = await requireOrganRecord(db, context.organisationId, command.organId);
  if (obligation.organ_id || obligation.state !== 'pending' || organ.code !== obligation.organ_code) {
    throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  }
  await db.execute('UPDATE governance_obligation SET organ_id=? WHERE id=?', [organ.id, command.obligationId]);
  await operation.log('governance.obligation-assigned', command.obligationId, command.reference);
  return { done: true };
}

// Executing a decision needs it to be final, not invalidated and still provable.
async function executable(operation: Operation, resolutionId: string) {
  const { db } = operation;
  const [rows] = await db.execute<(RowDataPacket & { meeting_id: string; approved: number; invalid: number })[]>(
    `SELECT r.meeting_id,EXISTS(SELECT 1 FROM governance_invalidation i WHERE i.resolution_id=r.id) AS invalid,
      EXISTS(SELECT 1 FROM governance_minutes x WHERE x.meeting_id=r.meeting_id AND x.state='approved') AS approved
     FROM governance_resolution r WHERE r.id=?`, [resolutionId],
  );
  const decision = rows[0];
  if (!decision || decision.invalid || !decision.approved) throw new RequestError(409, 'DECISION_NOT_FINAL');
  return assertDecisionEvidence(db, decision.meeting_id, resolutionId);
}

// A decision approved before evidence files existed is re-examined on documents, without rebuilding any.
async function reviewDecision(operation: Operation, command: Of<'resolution.review'>) {
  const { db, context } = operation;
  const [rows] = await db.execute<(RowDataPacket & { meeting_id: string })[]>(
    `SELECT r.meeting_id FROM governance_resolution r JOIN governance_meeting m ON m.id=r.meeting_id
     JOIN governance_organ o ON o.id=m.organ_id WHERE r.id=? AND o.organisation_id=? AND r.outcome='adopted' FOR UPDATE`,
    [command.resolutionId, context.organisationId],
  );
  if (!rows[0]) throw new RequestError(404, 'NOT_FOUND');
  const status = (await decisionEvidence(db, rows[0].meeting_id, command.resolutionId)).status;
  // Contradicting records are never cleared by a review: the decision is invalidated and taken again.
  if (status === 'inconsistent') throw new RequestError(409, 'DECISION_EVIDENCE_INCONSISTENT');
  if (status !== 'review-required') throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  await operation.log('governance.resolution-reviewed', command.resolutionId, command.reference,
    { recordsDigest: await recordsDigest(db, rows[0].meeting_id), findings: command.findings });
  return { done: true };
}

async function completeObligation(operation: Operation, command: Of<'obligation.complete'>) {
  const { db, context, actor } = operation;
  const obligation = await requireObligation(db, context.organisationId, command.obligationId);
  if (actor) {
    const [held] = obligation.organ_id ? await db.execute<Office[]>(
      'SELECT * FROM governance_office WHERE person_id=? AND organ_id=? AND function_code=? AND ended_at IS NULL',
      [actor.personId, obligation.organ_id, obligation.function_code],
    ) : [[]];
    const office = held.find(exercisable);
    if (office) operation.note(office.id);
    else await operation.require('governance.manage', obligation.organ_id ?? undefined);
  }
  if (obligation.state !== 'pending') throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  const evidence = obligation.trigger_type === 'resolution' ? await executable(operation, obligation.trigger_id) : undefined;
  await db.execute(
    `UPDATE governance_obligation SET state='done',evidence_ref=?,completed_account=?,completed_at=UTC_TIMESTAMP(3)
     WHERE id=?`, [command.evidence, actor?.accountId ?? null, command.obligationId],
  );
  await operation.log('governance.obligation-done', command.obligationId, command.evidence,
    evidence ? { decisionEvidence: evidence } : undefined);
  return { done: true };
}

async function handover(operation: Operation, command: Of<'handover.prepare'> | Of<'handover.receive'>) {
  const { db, context, actor } = operation;
  const office = await requireOffice(db, context.organisationId, command.officeId);
  if (command.action === 'handover.prepare') {
    if (actor && (actor.personId !== office.person_id || office.access_suspended_at)) {
      await operation.require('governance.manage', office.organ_id);
    } else operation.note(office.id);
    const [existing] = await db.execute<RowDataPacket[]>(
      'SELECT office_id FROM governance_handover WHERE office_id=?', [office.id],
    );
    if (existing.length) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
    await db.execute('INSERT INTO governance_handover (office_id,items,prepared_account,reference) VALUES (?,?,?,?)',
      [office.id, command.items, actor?.accountId ?? null, command.reference]);
    await operation.log('governance.handover-prepared', office.id, command.reference);
    return { prepared: true };
  }
  const incoming = await requireOffice(db, context.organisationId, command.incomingOfficeId);
  if (incoming.id === office.id || incoming.organ_id !== office.organ_id || incoming.function_code !== office.function_code ||
    incoming.ended_at || incoming.person_id === office.person_id) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  if (actor && (actor.personId !== incoming.person_id || !exercisable(incoming))) {
    throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
  }
  operation.note(incoming.id);
  const [pending] = await db.execute<RowDataPacket[]>(
    'SELECT office_id FROM governance_handover WHERE office_id=? AND received_at IS NULL FOR UPDATE', [office.id],
  );
  if (!pending.length) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  await db.execute(
    `UPDATE governance_handover SET incoming_office_id=?,received_account=?,received_at=UTC_TIMESTAMP(3)
     WHERE office_id=?`, [incoming.id, actor?.accountId ?? null, office.id],
  );
  await operation.log('governance.handover-received', office.id);
  return { received: true };
}

async function createOrgan(operation: Operation, command: Of<'organ.create'>) {
  const { db, context, today } = operation;
  await operation.require('governance.manage');
  const framework = await requireFramework(db, context.organisationId, today);
  const rule = organRule(framework.rules, command.code);
  const same = await organInstances(db, context.organisationId, rule.code);
  if (same.some((item) => singleInstance(rule.kind) || item.label === command.label)) {
    throw new RequestError(409, 'ORGAN_EXISTS');
  }
  const organ = randomUUID();
  await db.execute('INSERT INTO governance_organ (id,organisation_id,code,label,reference) VALUES (?,?,?,?,?)',
    [organ, context.organisationId, rule.code, command.label, command.reference]);
  await operation.log('governance.organ-created', organ, command.reference);
  return { id: organ };
}

async function invalidate(operation: Operation, command: Of<'resolution.invalidate'>) {
  const { db, context } = operation;
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT r.id FROM governance_resolution r JOIN governance_meeting m ON m.id=r.meeting_id
     JOIN governance_organ o ON o.id=m.organ_id WHERE r.id=? AND o.organisation_id=?`,
    [command.resolutionId, context.organisationId],
  );
  if (!rows.length) throw new RequestError(404, 'NOT_FOUND');
  await db.execute('INSERT IGNORE INTO governance_invalidation (resolution_id,reference) VALUES (?,?)',
    [command.resolutionId, command.reference]);
  await operation.log('governance.resolution-invalidated', command.resolutionId, command.reference);
  return { done: true };
}

export async function operateGovernance(pool: Pool, config: AssociationConfig, input: unknown, channel: Channel) {
  const parsed = commands.safeParse(input);
  if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
  const command = parsed.data;
  if (channel.channel === 'http' && localOnly(command)) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
  const restrictive = command.action === 'office.end' || command.action === 'member.end' ||
    command.action === 'resolution.invalidate' ||
    command.action === 'office.review' && command.outcome === 'access-suspended';
  return governed(pool, config, channel, restrictive, async (operation): Promise<
    { id: string } | { version: number } | { ended: boolean } | { done: boolean } | { prepared: boolean } | { received: boolean }
  > => {
    switch (command.action) {
      case 'framework.record': return recordFramework(operation, command);
      case 'organ.create': return createOrgan(operation, command);
      case 'member.add': return addMember(operation, command);
      case 'member.end': return endMember(operation, command);
      case 'office.record': return recordOffice(operation, command);
      case 'office.end': return endOffice(operation, command);
      case 'office.review': return reviewOffice(operation, command);
      case 'office.take-effect': return takeEffect(operation, command);
      case 'resolution.invalidate': return invalidate(operation, command);
      case 'resolution.review': return reviewDecision(operation, command);
      case 'obligation.assign': return assignObligation(operation, command);
      case 'obligation.complete': return completeObligation(operation, command);
      case 'handover.prepare':
      case 'handover.receive': return handover(operation, command);
    }
  });
}
