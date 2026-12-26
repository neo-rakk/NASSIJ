import { randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { coversOrgan, liveGrants, permission, reference, requirePerson, revokePersonSessions,
  sqlTime } from '../identity/access.ts';
import { insertGrant } from '../identity/people.ts';
import { fingerprint } from '../publisher.ts';
import { governed, requireOrganRecord } from './context.ts';
import type { Channel, Operation } from './context.ts';
import { findFramework, frameworkRules, json, organRule, requireFramework } from './framework.ts';
import type { FrameworkRules } from './framework.ts';
import { triggerObligations } from './obligations.ts';
import { addDays, addMonths, fromSql } from './rules.ts';

const id = z.uuid();
const code = z.string().regex(/^[a-z][a-z0-9-]{1,39}$/);
const commands = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('framework.record'), effectiveFrom: z.iso.date(), rules: z.unknown(), reference }),
  z.strictObject({ action: z.literal('organ.create'), code, label: z.string().trim().min(1).max(120), reference }),
  z.strictObject({ action: z.literal('member.add'), organId: id, personId: id, category: code, reference }),
  z.strictObject({ action: z.literal('member.end'), memberId: id, reference }),
  z.strictObject({ action: z.literal('office.record'), organId: id, personId: id, functionCode: code,
    basis: z.enum(['existing', 'election', 'designation', 'interim', 'replacement']),
    startsAt: z.iso.datetime(), endsAt: z.iso.datetime(), replacesId: id.optional(), resolutionId: id.optional(),
    permissions: z.array(permission).max(12).optional(), reference }),
  z.strictObject({ action: z.literal('office.end'), officeId: id,
    reason: z.enum(['term', 'resignation', 'revocation', 'vacancy', 'error']), reference }),
  z.strictObject({ action: z.literal('obligation.complete'), obligationId: id, evidence: reference }),
  z.strictObject({ action: z.literal('handover.prepare'), officeId: id, items: z.string().trim().min(1).max(4000), reference }),
  z.strictObject({ action: z.literal('handover.receive'), officeId: id, incomingOfficeId: id }),
]);
type Command = z.infer<typeof commands>;
type Of<A extends Command['action']> = Extract<Command, { action: A }>;

// Rules and permission grants rest on documents checked outside the application, as lot 1 mandates do.
function localOnly(command: Command) {
  return command.action === 'framework.record' || command.action === 'office.record' &&
    (Boolean(command.permissions?.length) || command.basis === 'existing');
}

type Office = RowDataPacket & {
  id: string; organ_id: string; person_id: string; function_code: string; basis: string;
  starts_at: string; ends_at: string; ended_at: string | null; end_reason: string | null;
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

async function recordFramework(config: AssociationConfig, operation: Operation, command: Of<'framework.record'>) {
  const { db, context } = operation;
  const parsed = frameworkRules.safeParse(command.rules);
  if (!parsed.success) throw new RequestError(422, 'GOVERNANCE_FRAMEWORK_INVALID');
  const [profile] = await db.execute<(RowDataPacket & { nature: FrameworkRules['natures'][number] })[]>(
    'SELECT nature FROM regulatory_profile WHERE code=?', [context.profile],
  );
  if (!profile[0] || !parsed.data.natures.includes(profile[0].nature)) {
    throw new RequestError(422, 'GOVERNANCE_PROFILE_MISMATCH');
  }
  assertQualified(config, operation, parsed.data);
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
      (organisation_id,version,reference,effective_from,rules,digest,profile_code,profile_version) VALUES (?,?,?,?,?,?,?,?)`,
    [context.organisationId, version, command.reference, command.effectiveFrom, JSON.stringify(parsed.data),
      fingerprint(parsed.data), context.profile, context.version],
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
  await revokePersonSessions(db, member.person_id);
  await operation.log('governance.member-ended', command.memberId, command.reference);
  return { ended: true };
}

async function recordOffice(operation: Operation, command: Of<'office.record'>) {
  const { db, context, actor, today } = operation;
  const organ = await requireOrganRecord(db, context.organisationId, command.organId);
  await operation.require('governance.manage', organ.id);
  if (actor?.personId === command.personId) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
  const framework = await requireFramework(db, context.organisationId, today);
  const rule = organRule(framework.rules, organ.code).functions.find((item) => item.code === command.functionCode);
  if (!rule) throw new RequestError(422, 'GOVERNANCE_RULE_UNKNOWN');
  const [member] = await db.execute<RowDataPacket[]>(
    'SELECT id FROM governance_member WHERE organ_id=? AND person_id=? AND ended_at IS NULL', [organ.id, command.personId],
  );
  if (!member.length) throw new RequestError(409, 'MEMBER_REQUIRED');
  const starts = new Date(command.startsAt);
  const ends = new Date(command.endsAt);
  if (ends <= starts) throw new RequestError(422, 'INVALID_DATE_RANGE');
  if (ends > addMonths(starts, rule.termMonths)) throw new RequestError(422, 'TERM_EXCEEDED');

  if (command.basis === 'election' && !command.resolutionId) throw new RequestError(409, 'ELECTION_MISMATCH');
  const substitute = command.basis === 'interim' || command.basis === 'replacement';
  if (substitute !== Boolean(command.replacesId)) throw new RequestError(422, 'INVALID_INPUT');
  if (command.replacesId) {
    const previous = await requireOffice(db, context.organisationId, command.replacesId);
    if (previous.organ_id !== organ.id || previous.function_code !== rule.code || !previous.ended_at ||
      !['resignation', 'revocation', 'vacancy'].includes(previous.end_reason ?? '')) {
      throw new RequestError(409, 'VACANCY_REQUIRED');
    }
    const limit = command.basis === 'replacement' ? fromSql(previous.ends_at)
      : rule.interimMaxDays ? addDays(fromSql(previous.ended_at), rule.interimMaxDays) : undefined;
    if (!limit) throw new RequestError(422, 'GOVERNANCE_RULE_UNKNOWN');
    if (ends > limit) throw new RequestError(422, 'TERM_EXCEEDED');
  }
  if (command.resolutionId) {
    const [rows] = await db.execute<(RowDataPacket & { elected: unknown; function_code: string | null })[]>(
      `SELECT r.elected,r.function_code FROM governance_resolution r
       JOIN governance_meeting m ON m.id=r.meeting_id JOIN governance_organ o ON o.id=m.organ_id
       WHERE r.id=? AND r.outcome='adopted' AND o.organisation_id=?`, [command.resolutionId, context.organisationId],
    );
    const elected = z.array(id).safeParse(json(rows[0]?.elected ?? null));
    if (rows[0]?.function_code !== organ.code + '.' + rule.code || !elected.success ||
      !elected.data.includes(command.personId)) throw new RequestError(409, 'ELECTION_MISMATCH');
  }
  const [holders] = await db.execute<(RowDataPacket & { person_id: string })[]>(
    `SELECT person_id FROM governance_office WHERE organ_id=? AND function_code=? AND ended_at IS NULL
     AND starts_at<? AND ends_at>?`,
    [organ.id, rule.code, sqlTime(command.endsAt), sqlTime(command.startsAt)],
  );
  if (holders.length >= rule.seats || holders.some((item) => item.person_id === command.personId)) {
    throw new RequestError(409, 'SEATS_FILLED');
  }
  const office = randomUUID();
  await db.execute(
    `INSERT INTO governance_office
      (id,organ_id,person_id,function_code,basis,framework_version,starts_at,ends_at,replaces_id,resolution_id,reference)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    [office, organ.id, command.personId, rule.code, command.basis, framework.version, sqlTime(command.startsAt),
      sqlTime(command.endsAt), command.replacesId ?? null, command.resolutionId ?? null, command.reference],
  );
  // A function title grants nothing: only explicitly requested permissions that the framework allows.
  for (const requested of new Set(command.permissions)) {
    const allowed = rule.permissions.find((item) => item.permission === requested);
    if (!allowed) throw new RequestError(422, 'PERMISSION_NOT_ALLOWED');
    const grant = randomUUID();
    await insertGrant(db, { id: grant, personId: command.personId, parent: null, functionLabel: rule.label.fr.slice(0, 100),
      permission: requested, familyId: null, organId: allowed.scope === 'organ' ? organ.id : null,
      startsAt: sqlTime(command.startsAt), endsAt: sqlTime(command.endsAt), reference: command.reference });
    await db.execute('INSERT INTO governance_office_grant VALUES (?,?)', [office, grant]);
  }
  if (command.basis !== 'existing') {
    await triggerObligations(db, framework.rules, { organisationId: context.organisationId, trigger: 'office.changed',
      organ: organ.code, triggerType: 'office.started', triggerId: office, occurredAt: starts });
  }
  await operation.log('governance.office-recorded', office, command.reference);
  return { id: office };
}

async function endOffice(operation: Operation, command: Of<'office.end'>) {
  const { db, context, today } = operation;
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
    await triggerObligations(db, framework.rules, { organisationId: context.organisationId, trigger: 'office.changed',
      organ: office.organ_code, triggerType: 'office.ended', triggerId: office.id, occurredAt: new Date() });
  }
  await operation.log('governance.office-ended', office.id, command.reference);
  return { ended: true };
}

async function holdsFunction(db: PoolConnection, person: string, organCode: string, functionCode: string) {
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT f.id FROM governance_office f JOIN governance_organ o ON o.id=f.organ_id
     WHERE f.person_id=? AND o.code=? AND f.function_code=? AND f.ended_at IS NULL
     AND f.starts_at<=UTC_TIMESTAMP(3) AND f.ends_at>UTC_TIMESTAMP(3)`, [person, organCode, functionCode],
  );
  return rows.length > 0;
}

async function manages(operation: Operation, organ?: string) {
  return !operation.actor ||
    coversOrgan(await liveGrants(operation.db, operation.actor.personId), 'governance.manage', organ);
}

async function completeObligation(operation: Operation, command: Of<'obligation.complete'>) {
  const { db, context, actor } = operation;
  const [rows] = await db.execute<(RowDataPacket & { organ_code: string; function_code: string; state: string })[]>(
    'SELECT organ_code,function_code,state FROM governance_obligation WHERE id=? AND organisation_id=? FOR UPDATE',
    [command.obligationId, context.organisationId],
  );
  const obligation = rows[0];
  if (!obligation) throw new RequestError(404, 'NOT_FOUND');
  if (actor && !await holdsFunction(db, actor.personId, obligation.organ_code, obligation.function_code) &&
    !await manages(operation)) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
  if (obligation.state !== 'pending') throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  await db.execute(
    `UPDATE governance_obligation SET state='done',evidence_ref=?,completed_account=?,completed_at=UTC_TIMESTAMP(3)
     WHERE id=?`, [command.evidence, actor?.accountId ?? null, command.obligationId],
  );
  await operation.log('governance.obligation-done', command.obligationId, command.evidence);
  return { done: true };
}

async function handover(operation: Operation, command: Of<'handover.prepare'> | Of<'handover.receive'>) {
  const { db, context, actor } = operation;
  const office = await requireOffice(db, context.organisationId, command.officeId);
  if (command.action === 'handover.prepare') {
    if (actor && actor.personId !== office.person_id && !await manages(operation, office.organ_id)) {
      throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    }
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
  if (actor && actor.personId !== incoming.person_id) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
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

export async function operateGovernance(pool: Pool, config: AssociationConfig, input: unknown, channel: Channel) {
  const parsed = commands.safeParse(input);
  if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
  const command = parsed.data;
  if (channel.channel === 'http' && localOnly(command)) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
  const restrictive = command.action === 'office.end' || command.action === 'member.end';
  return governed(pool, config, channel, restrictive, async (operation): Promise<
    { id: string } | { version: number } | { ended: boolean } | { done: boolean } | { prepared: boolean } | { received: boolean }
  > => {
    switch (command.action) {
      case 'framework.record': return recordFramework(config, operation, command);
      case 'organ.create': {
        const { db, context, today } = operation;
        await operation.require('governance.manage');
        const framework = await requireFramework(db, context.organisationId, today);
        const rule = organRule(framework.rules, command.code);
        const [same] = await db.execute<(RowDataPacket & { label: string })[]>(
          'SELECT label FROM governance_organ WHERE organisation_id=? AND code=?', [context.organisationId, rule.code],
        );
        const single = rule.kind === 'assembly' || rule.kind === 'executive';
        if (same.some((item) => single || item.label === command.label)) throw new RequestError(409, 'ORGAN_EXISTS');
        const organ = randomUUID();
        await db.execute('INSERT INTO governance_organ (id,organisation_id,code,label,reference) VALUES (?,?,?,?,?)',
          [organ, context.organisationId, rule.code, command.label, command.reference]);
        await operation.log('governance.organ-created', organ, command.reference);
        return { id: organ };
      }
      case 'member.add': return addMember(operation, command);
      case 'member.end': return endMember(operation, command);
      case 'office.record': return recordOffice(operation, command);
      case 'office.end': return endOffice(operation, command);
      case 'obligation.complete': return completeObligation(operation, command);
      case 'handover.prepare':
      case 'handover.receive': return handover(operation, command);
    }
  });
}
