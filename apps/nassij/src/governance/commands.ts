import { randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, RowDataPacket, ResultSetHeader } from 'mysql2/promise';
import { z } from 'zod';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { coversOrgan, liveGrants, permission, reference, requirePerson, revokePersonSessions, sqlTime }
  from '../identity/access.ts';
import { identityIndex } from '../identity/civil.ts';
import { insertGrant } from '../identity/people.ts';
import { fingerprint } from '../publisher.ts';
import { knownConstraints, qualifiedConstraints, violations } from './constraints.ts';
import { assertReviewed, dependencyPerimeter, interested } from './dependencies.ts';
import { governed, organInstances, requireOrganRecord } from './context.ts';
import type { Channel, Operation } from './context.ts';
import { assertDecisionEvidence, decisionEvidence, recordsDigest } from './dossier.ts';
import { assertAttribution, requireOffice } from './attribution.ts';
import type { Office } from './attribution.ts';
import { applyEligibility, eligibilityIssues, exercisable, suspendOfficeAccess } from './eligibility.ts';
import { findFramework, frameworkRules, functionRule, json, organRule, requireFramework, singleInstance }
  from './framework.ts';
import type { FrameworkRules, FunctionRule } from './framework.ts';
import { triggerObligations } from './obligations.ts';
import { parameters, readParameter, withParameter } from './parameters.ts';
import type { Parameter } from './parameters.ts';
import { personRecords } from './persons.ts';
import { adoptedResolution, assertCountStands, suspension } from './recount.ts';
import { canonical, civilDate, fromSql } from './rules.ts';
import { takeoverState, detailsOf, mandateDetails, sameName } from '../takeover/records.ts';

const id = z.uuid();
const code = z.string().regex(/^[a-z][a-z0-9-]{1,39}$/);
const commands = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('framework.record'), effectiveFrom: z.iso.date(), rules: z.unknown(), reference,
    appliesToPending: z.enum(['keep', 'review']).default('keep') }),
  z.strictObject({ action: z.literal('rule.propose'), organCode: code, functionCode: code.optional(),
    parameter: z.enum(parameters), value: z.string().trim().min(1).max(20), resolutionId: id, effectiveFrom: z.iso.date(),
    justification: z.string().trim().min(1).max(1000), reference }),
  z.strictObject({ action: z.literal('rule.decide'), proposalId: id, outcome: z.enum(['approved', 'rejected']), reference }),
  z.strictObject({ action: z.literal('rule.apply'), proposalId: id, reference }),
  z.strictObject({ action: z.literal('rule.take-effect'), proposalId: id, reference }),
  z.strictObject({ action: z.literal('rule.cancel'), proposalId: id, reference }),
  z.strictObject({ action: z.literal('resolution.review'), resolutionId: id, reference,
    findings: z.string().trim().min(1).max(1000) }),
  z.strictObject({ action: z.literal('office.take-effect'), officeId: id, reference, reviewReference: reference.optional() }),
  z.strictObject({ action: z.literal('dependency.review'), officeId: id,
    subjectType: z.enum(['office', 'resolution', 'act', 'family-transition']), subjectId: z.string().min(1).max(40),
    finding: z.enum(['confirmed', 'contested']), reference }),
  z.strictObject({ action: z.literal('organ.create'), code, label: z.string().trim().min(1).max(120), reference }),
  z.strictObject({ action: z.literal('organ.link-section'), organId: id, sectionId: id, reference }),
  z.strictObject({ action: z.literal('member.add'), organId: id, personId: id, category: code, reference }),
  z.strictObject({ action: z.literal('member.end'), memberId: id, reference }),
  z.strictObject({ action: z.literal('office.record'), organId: id, personId: id, functionCode: code,
    basis: z.enum(['existing', 'election', 'designation', 'interim', 'replacement']),
    startsAt: z.iso.datetime(), endsAt: z.iso.datetime(), replacesId: id.optional(), resolutionId: id.optional(),
    decidedByOfficeId: id.optional(), eligibilityReference: reference.optional(), reviewReference: reference.optional(),
    permissions: z.array(permission).max(12).optional(), reference }),
  z.strictObject({ action: z.literal('office.end'), officeId: id,
    reason: z.enum(['term', 'resignation', 'revocation', 'vacancy', 'error']), endedOn: z.iso.date().optional(), reference }),
  z.strictObject({ action: z.literal('office.habilitate'), officeId: id, permissions: z.array(permission).min(1).max(12),
    reference }),
  z.strictObject({ action: z.literal('office.review'), officeId: id,
    outcome: z.enum(['maintained', 'access-suspended', 'access-restored']), reference }),
  z.strictObject({ action: z.literal('resolution.recount'), resolutionId: id, reference,
    findings: z.string().trim().min(1).max(1000) }),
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
  return command.action === 'framework.record' || command.action === 'rule.apply' ||
    command.action === 'resolution.invalidate' || command.action === 'office.habilitate' ||
    command.action === 'organ.link-section' ||
    command.action === 'office.end' && command.endedOn !== undefined ||
    command.action === 'resolution.review' || command.action === 'resolution.recount' ||
    command.action === 'office.review' && command.outcome === 'access-restored' ||
    command.action === 'office.record' && (Boolean(command.permissions?.length) || command.basis === 'existing');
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
  // Nothing statutory is left to apply by itself: a later date goes through a proposal and a human validation.
  if (command.effectiveFrom > operation.today) throw new RequestError(422, 'GOVERNANCE_SCHEDULE_FORBIDDEN');
  const [last] = await db.execute<(RowDataPacket & { version: number | null; effective_from: string | null })[]>(
    `SELECT MAX(version) AS version,MAX(IF(effect_state='effective',effective_from,NULL)) AS effective_from
     FROM governance_framework WHERE organisation_id=?`, [context.organisationId],
  );
  if (last[0]?.effective_from && command.effectiveFrom < last[0].effective_from) {
    throw new RequestError(422, 'INVALID_DATE_RANGE');
  }
  const [used] = await db.execute<(RowDataPacket & { code: string })[]>(
    'SELECT DISTINCT code FROM governance_organ WHERE organisation_id=?', [context.organisationId],
  );
  if (used.some((organ) => !parsed.data.organs.some((item) => item.code === organ.code))) {
    throw new RequestError(409, 'GOVERNANCE_RULE_UNKNOWN');
  }
  const version = Number(last[0]?.version ?? 0) + 1;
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

// A statutory change rests on an adopted decision of the assembly, evidenced by its approved minutes.
async function requireAssemblyDecision(operation: Operation, resolutionId: string) {
  const { db, context } = operation;
  const [rows] = await db.execute<(RowDataPacket & { meeting_id: string; code: string; invalid: number; approved: number })[]>(
    `SELECT m.id AS meeting_id,o.code,
       EXISTS(SELECT 1 FROM governance_invalidation i WHERE i.resolution_id=r.id) AS invalid,
       EXISTS(SELECT 1 FROM governance_minutes x WHERE x.meeting_id=m.id AND x.state='approved') AS approved
     FROM governance_resolution r JOIN governance_meeting m ON m.id=r.meeting_id
     JOIN governance_organ o ON o.id=m.organ_id WHERE r.id=? AND r.outcome='adopted' AND o.organisation_id=? FOR UPDATE`,
    [resolutionId, context.organisationId],
  );
  const decision = rows[0];
  const current = await requireFramework(db, context.organisationId, operation.today);
  if (!decision || decision.invalid || !decision.approved ||
    organRule(current.rules, decision.code).kind !== 'assembly') throw new RequestError(409, 'DECISION_REQUIRED');
  await assertDecisionEvidence(db, decision.meeting_id, resolutionId);
  await assertReviewed(db, 'resolution', resolutionId);
  await assertCountStands(db, context.organisationId, resolutionId);
  return current;
}

async function latestVersion(operation: Operation) {
  const [rows] = await operation.db.execute<(RowDataPacket & { version: number | null })[]>(
    "SELECT MAX(version) AS version FROM governance_framework WHERE organisation_id=? AND effect_state='effective'",
    [operation.context.organisationId],
  );
  return rows[0]!.version;
}

async function proposeRule(operation: Operation, command: Of<'rule.propose'>) {
  const { db, context, actor } = operation;
  await operation.require('governance.manage');
  const current = await requireAssemblyDecision(operation, command.resolutionId);
  // A version already scheduled would be silently overridden by a change computed from today's rules.
  if (await latestVersion(operation) !== current.version) throw new RequestError(409, 'GOVERNANCE_REVIEW_REQUIRED');
  if (command.effectiveFrom < operation.today) throw new RequestError(422, 'INVALID_DATE_RANGE');
  const functionCode = command.functionCode ?? null;
  const previous = readParameter(current.rules, command.organCode, functionCode, command.parameter);
  const next = withParameter(current.rules, command.organCode, functionCode, command.parameter, command.value);
  if (!frameworkRules.safeParse(next).success) throw new RequestError(422, 'GOVERNANCE_FRAMEWORK_INVALID');
  assertCompliant(operation, next, 'GOVERNANCE_CONSTRAINT_VIOLATION');
  if (previous === undefined || previous === command.value) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  const proposal = randomUUID();
  await db.execute(
    `INSERT INTO governance_proposal (id,organisation_id,base_version,organ_code,function_code,parameter,previous_value,
       value,justification,resolution_id,effective_from,proposed_account,reference) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [proposal, context.organisationId, current.version, command.organCode, functionCode, command.parameter, previous,
      command.value, command.justification, command.resolutionId, command.effectiveFrom, actor?.accountId ?? null,
      command.reference],
  );
  await operation.log('governance.rule-proposed', proposal, command.reference);
  return { id: proposal };
}

type Proposal = RowDataPacket & {
  base_version: number; organ_code: string; function_code: string | null; parameter: Parameter; previous_value: string;
  value: string; resolution_id: string; effective_from: string; state: string; proposed_account: string | null;
  decided_account: string | null; proposed_at: string; decided_at: string;
};
async function requireProposal(operation: Operation, proposal: string, ...states: string[]) {
  const [rows] = await operation.db.execute<Proposal[]>(
    `SELECT base_version,organ_code,function_code,parameter,previous_value,value,resolution_id,effective_from,state,
       proposed_account,decided_account,decided_at FROM governance_proposal WHERE id=? AND organisation_id=? FOR UPDATE`,
    [proposal, operation.context.organisationId],
  );
  if (!rows[0]) throw new RequestError(404, 'NOT_FOUND');
  if (!states.includes(rows[0].state)) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  return rows[0];
}

const sameTarget = 'organisation_id=? AND organ_code=? AND function_code<=>? AND parameter=?';
const targetOf = (operation: Operation, proposal: Proposal) =>
  [operation.context.organisationId, proposal.organ_code, proposal.function_code, proposal.parameter];

async function decideRule(operation: Operation, command: Of<'rule.decide'>) {
  const { db, actor } = operation;
  await operation.require('governance.manage');
  const proposal = await requireProposal(operation, command.proposalId, 'submitted');
  if (actor && proposal.proposed_account === actor.accountId) throw new RequestError(403, 'DECIDER_CONFLICT');
  if (command.outcome === 'approved') await requireAssemblyDecision(operation, proposal.resolution_id);
  await db.execute('UPDATE governance_proposal SET state=?,decided_account=?,decided_at=UTC_TIMESTAMP(3) WHERE id=?',
    [command.outcome, actor?.accountId ?? null, command.proposalId]);
  await operation.log('governance.rule-' + command.outcome, command.proposalId, command.reference);
  return { done: true };
}

// An approval given by someone who has since lost the right does not carry a change that has not taken effect.
async function assertApprovalHolds(operation: Operation, proposal: Proposal) {
  if (!proposal.decided_account) return;
  const [rows] = await operation.db.execute<(RowDataPacket & { person_id: string })[]>(
    `SELECT p.person_id FROM account a JOIN account_person p ON p.account_id=a.id WHERE a.id=? AND a.enabled=1`,
    [proposal.decided_account],
  );
  if (!rows[0] || !coversOrgan(await liveGrants(operation.db, rows[0].person_id), 'governance.manage')) {
    throw new RequestError(409, 'APPROVAL_LAPSED');
  }
}

// Everything the change rests on is read again on the day it is used: source decision, rules, limits and rights.
async function reexamine(operation: Operation, proposalId: string, proposal: Proposal) {
  const { db } = operation;
  const current = await requireAssemblyDecision(operation, proposal.resolution_id);
  await assertApprovalHolds(operation, proposal);
  const [newer] = await db.execute<RowDataPacket[]>(
    `SELECT id FROM governance_proposal WHERE ${sameTarget} AND id<>? AND state IN ('approved','scheduled','applied')
     AND decided_at>(SELECT decided_at FROM governance_proposal WHERE id=?) LIMIT 1`,
    [...targetOf(operation, proposal), proposalId, proposalId],
  );
  if (newer.length) throw new RequestError(409, 'DECISION_SUPERSEDED');
  // Statutes recorded anew since the proposal, or another value in force, mean the assembly decided on something else.
  const [rewritten] = await db.execute<RowDataPacket[]>(
    `SELECT f.version FROM governance_framework f WHERE f.organisation_id=? AND f.version>? AND f.effect_state='effective'
     AND NOT EXISTS(SELECT 1 FROM governance_proposal p
       WHERE p.organisation_id=f.organisation_id AND p.applied_version=f.version) LIMIT 1`,
    [operation.context.organisationId, proposal.base_version],
  );
  if (rewritten.length || await latestVersion(operation) !== current.version ||
    readParameter(current.rules, proposal.organ_code, proposal.function_code, proposal.parameter) !== proposal.previous_value) {
    throw new RequestError(409, 'GOVERNANCE_REVIEW_REQUIRED');
  }
  return current;
}

async function putIntoEffect(operation: Operation, proposalId: string, proposal: Proposal, evidence: string,
  effectiveFrom: string) {
  const { db, actor } = operation;
  const current = await reexamine(operation, proposalId, proposal);
  const result = await recordFramework(operation, {
    action: 'framework.record', effectiveFrom, reference: evidence, appliesToPending: 'review',
    rules: withParameter(current.rules, proposal.organ_code, proposal.function_code, proposal.parameter, proposal.value),
  });
  await db.execute(
    `UPDATE governance_proposal SET state='applied',applied_version=?,effected_account=?,effected_at=UTC_TIMESTAMP(3)
     WHERE id=?`, [result.version, actor?.accountId ?? null, proposalId]);
  await db.execute(
    `UPDATE governance_proposal SET state='superseded' WHERE ${sameTarget} AND id<>?
     AND state IN ('approved','scheduled')`, [...targetOf(operation, proposal), proposalId]);
  return result;
}

// The operator registers an approved change once its documents are checked. A later date only schedules it.
async function applyRule(operation: Operation, command: Of<'rule.apply'>) {
  const proposal = await requireProposal(operation, command.proposalId, 'approved');
  if (proposal.effective_from < operation.today) throw new RequestError(422, 'INVALID_DATE_RANGE');
  if (proposal.effective_from > operation.today) {
    await reexamine(operation, command.proposalId, proposal);
    await operation.db.execute(
      "UPDATE governance_proposal SET state='scheduled',scheduled_at=UTC_TIMESTAMP(3) WHERE id=?", [command.proposalId]);
    await operation.log('governance.rule-scheduled', command.proposalId, command.reference);
    return { done: true };
  }
  const result = await putIntoEffect(operation, command.proposalId, proposal, command.reference, operation.today);
  await operation.log('governance.rule-applied', command.proposalId, command.reference);
  return result;
}

// NC-01: on or after its date, a person re-examines a scheduled change and validates it, or nothing changes.
async function takeRuleEffect(operation: Operation, command: Of<'rule.take-effect'>) {
  const { actor } = operation;
  await operation.require('governance.manage');
  const proposal = await requireProposal(operation, command.proposalId, 'scheduled');
  if (actor && proposal.proposed_account === actor.accountId) throw new RequestError(403, 'DECIDER_CONFLICT');
  if (proposal.effective_from > operation.today) throw new RequestError(409, 'RULE_NOT_DUE');
  // The version starts the day it is validated: nothing that happened in between is read again.
  const result = await putIntoEffect(operation, command.proposalId, proposal, command.reference, operation.today);
  await operation.log('governance.rule-effective', command.proposalId, command.reference);
  return result;
}

// Ending a change that has not taken effect removes no right and stays possible at any time.
async function cancelRule(operation: Operation, command: Of<'rule.cancel'>) {
  await operation.require('governance.manage');
  await requireProposal(operation, command.proposalId, 'submitted', 'approved', 'scheduled');
  await operation.db.execute("UPDATE governance_proposal SET state='cancelled' WHERE id=?", [command.proposalId]);
  await operation.log('governance.rule-cancelled', command.proposalId, command.reference);
  return { done: true };
}

async function addMember(operation: Operation, command: Of<'member.add'>) {
  const { db, context, actor, today } = operation;
  const organ = await requireOrganRecord(db, context.organisationId, command.organId);
  await operation.require('governance.manage', organ.id);
  await requirePerson(db, context.organisationId, command.personId);
  const records = (await identityIndex(db, context.organisationId)).expand([command.personId]);
  if (actor && records.has(actor.personId)) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
  const framework = await requireFramework(db, context.organisationId, today);
  const category = organRule(framework.rules, organ.code).categories.find((item) => item.code === command.category);
  if (!category) throw new RequestError(422, 'GOVERNANCE_RULE_UNKNOWN');
  const [members] = await db.execute<(RowDataPacket & { person_id: string; category: string })[]>(
    'SELECT person_id,category FROM governance_member WHERE organ_id=? AND ended_at IS NULL', [organ.id],
  );
  if (members.some((item) => item.person_id === command.personId)) throw new RequestError(409, 'MEMBER_EXISTS');
  // A second record of a member would give one person two votes.
  if (members.some((item) => records.has(item.person_id))) throw new RequestError(409, 'DUPLICATE_SUSPECTED');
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

async function recordOffice(operation: Operation, command: Of<'office.record'>) {
  const { db, context, actor, today } = operation;
  const organ = await requireOrganRecord(db, context.organisationId, command.organId);
  await operation.require('governance.manage', organ.id);
  if (actor && (await personRecords(db, context.organisationId)).concerns(command.personId, actor.personId)) {
    throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
  }
  const framework = await requireFramework(db, context.organisationId, today);
  const constraints = assertCompliant(operation, framework.rules, 'GOVERNANCE_REVIEW_REQUIRED');
  const rule = functionRule(framework.rules, organ.code, command.functionCode);
  const evidence = await assertAttribution(operation, command, organ, rule, framework);
  const starts = new Date(command.startsAt);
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
  const requested = requestedRights(rule, command.permissions);
  // In a taken-over organisation, rights on a prior mandate only follow its verification (office.habilitate).
  if (requested.length && command.basis === 'existing' &&
    (await takeoverState(db, context.organisationId)).mode === 'existing') {
    throw new RequestError(409, 'TAKEOVER_VERIFICATION_REQUIRED');
  }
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

async function mandateRecords(db: PoolConnection, organisation: string, officeId: string) {
  const [rows] = await db.execute<(RowDataPacket & { status: string; details: unknown })[]>(
    `SELECT status,details FROM takeover_record WHERE organisation_id=? AND domain='governance'
     AND subject_type='mandate' AND subject_id=?`, [organisation, officeId],
  );
  return rows;
}

function requestedRights(rule: FunctionRule, permissions: readonly string[] | undefined) {
  return [...new Set(permissions)].map((permission) => {
    const allowed = rule.permissions.find((item) => item.permission === permission);
    if (!allowed) throw new RequestError(422, 'PERMISSION_NOT_ALLOWED');
    return { permission, organ: allowed.scope === 'organ' };
  });
}

// Initial rights of a mandate that predates the application: verified against its proof by someone else first, limited
// to what the framework allows the function, to its organ, and ending with the mandate.
async function habilitate(operation: Operation, command: Of<'office.habilitate'>) {
  const { db, context, today } = operation;
  const office = await requireOffice(db, context.organisationId, command.officeId);
  if (office.ended_at || fromSql(office.ends_at) <= new Date()) throw new RequestError(409, 'OFFICE_ENDED');
  if (office.basis !== 'existing' || office.effect_pending || office.access_suspended_at) {
    throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  }
  const mandate = (await mandateRecords(db, context.organisationId, office.id))
    .find((record) => record.status === 'verified');
  if (!mandate) throw new RequestError(409, 'TAKEOVER_VERIFICATION_REQUIRED');
  const declared = mandateDetails.safeParse(detailsOf(mandate.details));
  const [persons] = await db.execute<(RowDataPacket & { name: string })[]>(
    'SELECT name FROM identity_person WHERE id=?', [office.person_id],
  );
  const day = (value: string) => fromSql(value).toISOString().slice(0, 10);
  if (!declared.success || !sameName(declared.data.person, persons[0]?.name ?? '') ||
    declared.data.organ !== office.organ_code || declared.data.function !== office.function_code ||
    declared.data.startsOn !== day(office.starts_at) || declared.data.endsOn !== day(office.ends_at)) {
    throw new RequestError(409, 'TAKEOVER_MISMATCH');
  }
  const [held] = await db.execute<RowDataPacket[]>(
    'SELECT grant_id FROM governance_office_grant WHERE office_id=?', [office.id],
  );
  if (held.length) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  const framework = await requireFramework(db, context.organisationId, today);
  assertCompliant(operation, framework.rules, 'GOVERNANCE_REVIEW_REQUIRED');
  const rule = functionRule(framework.rules, office.organ_code, office.function_code);
  // As when a prior mandate is recorded, eligibility is not judged again from registers that may not be taken over yet.
  const requested = requestedRights(rule, command.permissions);
  await issueGrants(db, office.id, office.person_id, office.organ_id, rule, requested,
    fromSql(office.starts_at).toISOString(), fromSql(office.ends_at).toISOString(), command.reference);
  await operation.log('governance.office-habilitated', office.id, command.reference,
    { frameworkVersion: framework.version, issued: requested.map((entry) => entry.permission) });
  return { done: true };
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
  if (actor && (await personRecords(db, context.organisationId)).concerns(office.person_id, actor.personId)) {
    throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
  }
  if (!office.effect_pending || office.access_suspended_at) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  if (office.ended_at || fromSql(office.ends_at) <= new Date()) throw new RequestError(409, 'OFFICE_ENDED');
  if (fromSql(office.starts_at) > new Date()) throw new RequestError(409, 'REQUEST_NOT_EFFECTIVE');
  const requested = z.array(z.object({ permission: z.string(), organ: z.boolean() }))
    .parse(json(office.effect_permissions ?? '[]'));
  if (actor && requested.length) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
  await assertReviewed(db, 'office', office.id);
  const framework = await requireFramework(db, context.organisationId, today);
  assertCompliant(operation, framework.rules, 'GOVERNANCE_REVIEW_REQUIRED');
  const rule = functionRule(framework.rules, office.organ_code, office.function_code);
  const organ = await requireOrganRecord(db, context.organisationId, office.organ_id);
  // Everything the recording required is required again, under the rules in force on the day of effect.
  const evidence = await assertAttribution(operation, {
    personId: office.person_id, basis: office.basis, startsAt: fromSql(office.starts_at).toISOString(),
    endsAt: fromSql(office.ends_at).toISOString(), replacesId: office.replaces_id ?? undefined,
    resolutionId: office.resolution_id ?? undefined, decidedByOfficeId: office.decision_office_id ?? undefined,
    eligibilityReference: office.eligibility_reference ?? undefined,
    reviewReference: command.reviewReference ?? office.review_reference ?? undefined,
  }, organ, rule, framework, {
    officeId: office.id, frameworkVersion: office.framework_version, reviewReference: command.reviewReference,
  });
  const { allowed, refused } = stillAllowed(rule, requested);
  await issueGrants(db, office.id, office.person_id, office.organ_id, rule, allowed,
    fromSql(office.starts_at).toISOString(), fromSql(office.ends_at).toISOString(), command.reference);
  await db.execute(
    `UPDATE governance_office SET effect_pending=FALSE,effect_checked_at=UTC_TIMESTAMP(3),
     review_reference=COALESCE(?,review_reference) WHERE id=?`, [command.reviewReference ?? null, office.id],
  );
  await operation.log('governance.office-effective', office.id, command.reference, {
    frameworkVersion: framework.version, issued: allowed.map((entry) => entry.permission), refused,
    resolutionId: office.resolution_id, decidedByOfficeId: office.decision_office_id,
    ...(evidence ? { decisionEvidence: evidence } : {}),
  });
  return { done: true, refused };
}

async function endOffice(operation: Operation, command: Of<'office.end'>) {
  const { db, config, context, today } = operation;
  const office = await requireOffice(db, context.organisationId, command.officeId);
  await operation.require('governance.manage', office.organ_id);
  if (office.ended_at) throw new RequestError(409, 'OFFICE_ENDED');
  let endedAt: string | null = null;
  // A vacancy that predates the application keeps its real date instead of the day it is typed in.
  if (command.endedOn) {
    if (office.basis !== 'existing' || (await takeoverState(db, context.organisationId)).mode !== 'existing' ||
      command.endedOn > today || command.endedOn < civilDate(fromSql(office.starts_at))) {
      throw new RequestError(422, 'INVALID_DATE_RANGE');
    }
    endedAt = sqlTime(command.endedOn + 'T12:00:00Z');
  }
  await db.execute(
    'UPDATE governance_office SET ended_at=COALESCE(?,UTC_TIMESTAMP(3)),end_reason=?,end_reference=? WHERE id=?',
    [endedAt, command.reason, command.reference, office.id],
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
  if (actor && (await personRecords(db, context.organisationId)).concerns(office.person_id, actor.personId)) {
    throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
  }
  if (office.ended_at) throw new RequestError(409, 'OFFICE_ENDED');
  let details: Record<string, unknown> | undefined;
  let refused: string[] | undefined;
  if (command.outcome === 'access-suspended') {
    if (office.access_suspended_at) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
    details = { cause: ['decision'], revoked: await suspendOfficeAccess(db, office, command.reference) };
  } else if (command.outcome === 'access-restored') {
    if (!office.access_suspended_at) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
    const mandates = await mandateRecords(db, context.organisationId, office.id);
    if (mandates.length && !mandates.some((record) => record.status === 'verified')) {
      throw new RequestError(409, 'TAKEOVER_VERIFICATION_REQUIRED');
    }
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
       WHERE l.office_id=? AND g.revoked_at>=? AND g.ends_at>UTC_TIMESTAMP(3) AND ?=0`,
      // A mandate whose effect is still to be verified gets its rights from that verification only.
      [office.id, office.access_suspended_at, office.effect_pending],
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
  await assertReviewed(db, 'resolution', resolutionId);
  await assertCountStands(db, operation.context.organisationId, resolutionId);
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

// The examiner records what the documents show. A contested act stays unusable until it is invalidated or ended.
async function reviewDependency(operation: Operation, command: Of<'dependency.review'>) {
  const { db, context, actor } = operation;
  const source = await requireOffice(db, context.organisationId, command.officeId);
  await operation.require('governance.manage', source.organ_id);
  const perimeter = await dependencyPerimeter(db, context.organisationId, source, command.subjectType, command.subjectId);
  for (const organ of perimeter.organs) await operation.require('governance.manage', organ ?? undefined);
  if (perimeter.family) await operation.requireScoped('family.decide', perimeter.family.scopes);
  if (actor && await interested(db, perimeter, actor)) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
  const [open] = await db.execute<RowDataPacket[]>(
    `SELECT finding FROM governance_dependency WHERE office_id=? AND subject_type=? AND subject_id=?
     AND (finding IS NULL OR finding='contested') FOR UPDATE`,
    [source.id, command.subjectType, command.subjectId],
  );
  if (!open.length) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  const previous: unknown = open[0]!['finding'];
  await db.execute(
    `UPDATE governance_dependency SET finding=?,reviewed_at=UTC_TIMESTAMP(3),reviewed_account=?,reference=?
     WHERE office_id=? AND subject_type=? AND subject_id=?`,
    [command.finding, actor?.accountId ?? null, command.reference, source.id, command.subjectType, command.subjectId],
  );
  await operation.log('governance.dependency-reviewed', source.id, command.reference,
    { subjectType: command.subjectType, subjectId: command.subjectId, finding: command.finding,
      previous, organs: perimeter.organs });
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
    if (actor && (actor.personId !== office.person_id || office.access_suspended_at || office.effect_pending)) {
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
    incoming.ended_at || incoming.effect_pending || incoming.person_id === office.person_id) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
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

// Sets what the rights held over a section bureau reach. Set once, from a proof: moving it would move those rights.
async function linkSection(operation: Operation, command: Of<'organ.link-section'>) {
  const { db, context, today } = operation;
  await operation.require('governance.manage');
  const organ = await requireOrganRecord(db, context.organisationId, command.organId);
  const framework = await requireFramework(db, context.organisationId, today);
  if (organRule(framework.rules, organ.code).kind !== 'section-bureau') throw new RequestError(422, 'INVALID_INPUT');
  const [section] = await db.execute<RowDataPacket[]>(
    'SELECT id FROM activity_section WHERE id=? AND organisation_id=? AND archived_at IS NULL',
    [command.sectionId, context.organisationId]);
  if (!section.length) throw new RequestError(404, 'NOT_FOUND');
  const [linked] = await db.execute<ResultSetHeader>(
    'UPDATE governance_organ SET section_id=? WHERE id=? AND section_id IS NULL', [command.sectionId, organ.id]);
  if (!linked.affectedRows) throw new RequestError(409, 'ORGAN_EXISTS');
  await operation.log('governance.organ-section-linked', organ.id, command.reference, { section: command.sectionId });
  return { done: true };
}

// A documented re-examination keeps a suspended decision only when one person counted once leads to the same result.
// Otherwise the decision is invalidated and taken again in a new meeting.
async function recountDecision(operation: Operation, command: Of<'resolution.recount'>) {
  const { db, context } = operation;
  const resolution = await adoptedResolution(db, command.resolutionId);
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT m.id FROM governance_meeting m JOIN governance_organ o ON o.id=m.organ_id
     WHERE m.id=? AND o.organisation_id=? FOR UPDATE`, [resolution?.meeting_id ?? '', context.organisationId],
  );
  if (!resolution || !rows.length) throw new RequestError(404, 'NOT_FOUND');
  const state = await suspension(db, command.resolutionId, await personRecords(db, context.organisationId));
  if (!state || state.confirmed) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  if (!state.holds) throw new RequestError(409, 'DECISION_SUSPENDED');
  await operation.log('governance.resolution-recounted', command.resolutionId, command.reference, {
    signature: state.signature, electors: state.electors, represented: state.represented, doubled: state.doubled,
    findings: command.findings,
  });
  return { done: true };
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
    command.action === 'resolution.invalidate' || command.action === 'rule.cancel' ||
    command.action === 'office.review' && command.outcome === 'access-suspended';
  return governed(pool, config, channel, restrictive, async (operation): Promise<
    { id: string } | { version: number } | { ended: boolean } | { done: boolean } | { prepared: boolean } | { received: boolean }
  > => {
    switch (command.action) {
      case 'framework.record': return recordFramework(operation, command);
      case 'rule.propose': return proposeRule(operation, command);
      case 'rule.decide': return decideRule(operation, command);
      case 'rule.apply': return applyRule(operation, command);
      case 'rule.take-effect': return takeRuleEffect(operation, command);
      case 'rule.cancel': return cancelRule(operation, command);
      case 'organ.create': return createOrgan(operation, command);
      case 'organ.link-section': return linkSection(operation, command);
      case 'member.add': return addMember(operation, command);
      case 'member.end': return endMember(operation, command);
      case 'office.record': return recordOffice(operation, command);
      case 'office.end': return endOffice(operation, command);
      case 'office.review': return reviewOffice(operation, command);
      case 'office.take-effect': return takeEffect(operation, command);
      case 'office.habilitate': return habilitate(operation, command);
      case 'resolution.invalidate': return invalidate(operation, command);
      case 'dependency.review': return reviewDependency(operation, command);
      case 'resolution.review': return reviewDecision(operation, command);
      case 'resolution.recount': return recountDecision(operation, command);
      case 'obligation.assign': return assignObligation(operation, command);
      case 'obligation.complete': return completeObligation(operation, command);
      case 'handover.prepare':
      case 'handover.receive': return handover(operation, command);
    }
  });
}
