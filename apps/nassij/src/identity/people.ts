import { randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import { transaction } from '../../../../packages/shared/src/database.ts';
import type { AssociationConfig } from '../config.ts';
import { dateRange, individualActor, liveGrants, organPermissions, sectionPermissions, permission, reference, requireFamily, requireGrant,
  requirePerson, revokePersonSessions, sqlTime } from './access.ts';
import { applyEligibility } from '../governance/eligibility.ts';
import { admitMember } from './admission.ts';
import { journalIdentity, requireMutationContext, requireSecurityContext } from './context.ts';
import { admissionBlock, identityIndex, interestSet } from './civil.ts';
import { issueInvitation, recoverAccount } from './enrol.ts';

const personId = z.uuid();
const familyId = z.uuid();
const name = z.string().trim().min(1).max(120);
const email = z.email().max(254).transform((value) => value.toLowerCase());
const grant = {
  personId, permission, familyId: familyId.optional(), organId: z.uuid().optional(), functionLabel: z.string().trim().min(1).max(100),
  ...dateRange, reference,
};
const commands = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('person.create'), name, distinctReference: reference.optional(), reference }),
  z.strictObject({ action: z.literal('identity.match'), personId, otherPersonId: z.uuid(),
    verdict: z.enum(['same', 'distinct']), reference }),
  z.strictObject({ action: z.literal('account.invite'), personId, email, reference }),
  z.strictObject({ action: z.literal('account.recover'), accountId: z.uuid(), reference }),
  z.strictObject({ action: z.literal('technical.enrol'), email, reference }),
  z.strictObject({ action: z.literal('account.disable'), accountId: z.uuid(), reference }),
  z.strictObject({ action: z.literal('membership.admit'), personId, reference }),
  z.strictObject({ action: z.literal('membership.end'), personId, reference }),
  z.strictObject({ action: z.literal('family.create'), name, reference }),
  z.strictObject({ action: z.literal('authority.record'), personId, agentId: personId, familyId,
    kind: z.enum(['represent', 'pay', 'consult']), ...dateRange, reference }),
  z.strictObject({ action: z.literal('authority.withdraw'), authorityId: z.uuid(), reference }),
  z.strictObject({ action: z.literal('mandate.record'), ...grant }),
  z.strictObject({ action: z.literal('delegation.record'), ...grant, mandateId: z.uuid() }),
  z.strictObject({ action: z.literal('grant.withdraw'), grantId: z.uuid(), reference }),
  z.strictObject({ action: z.literal('access.revoke'), personId, reference }),
]);

const capabilities = {
  'person.create': 'people.manage', 'identity.match': 'people.manage', 'account.invite': 'people.manage',
  'account.disable': 'people.manage', 'technical.enrol': 'people.manage', 'membership.admit': 'membership.manage', 'membership.end': 'membership.manage',
  'family.create': 'family.manage', 'authority.record': 'family.manage', 'authority.withdraw': 'family.manage',
  'delegation.record': 'access.delegate', 'grant.withdraw': 'access.delegate',
} as const;
const localOnly = ['technical.enrol', 'mandate.record', 'access.revoke'];

export async function insertGrant(db: PoolConnection, grant: {
  id: string; personId: string; parent: string | null; functionLabel: string; permission: string;
  familyId: string | null; organId: string | null; startsAt: string; endsAt: string; reference: string;
}) {
  await db.execute(
    `INSERT INTO identity_grant
      (id,person_id,kind,function_label,permission,family_id,parent_id,starts_at,ends_at,reference,organ_id)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    [grant.id, grant.personId, grant.parent ? 'delegation' : 'mandate', grant.functionLabel, grant.permission,
      grant.familyId, grant.parent, grant.startsAt, grant.endsAt, grant.reference, grant.organId],
  );
}

async function requireOrgan(db: PoolConnection, organisation: string, organ: string) {
  const [rows] = await db.execute<(RowDataPacket & { section_id: string | null })[]>(
    'SELECT section_id FROM governance_organ WHERE id=? AND organisation_id=?', [organ, organisation],
  );
  if (!rows[0]) throw new RequestError(404, 'NOT_FOUND');
  return rows[0];
}

async function affectedPerson(db: PoolConnection, account: string) {
  const [rows] = await db.execute<(RowDataPacket & { person_id: string })[]>(
    "SELECT p.person_id FROM account_person p JOIN account a ON a.id=p.account_id WHERE a.role='individual' AND a.id=? FOR UPDATE",
    [account],
  );
  if (!rows[0]) throw new RequestError(404, 'NOT_FOUND');
  return rows[0].person_id;
}

// A second record of someone already a member would count twice wherever members are counted. A confirmed duplicate
// can never be admitted; a resemblance nobody has settled needs a recorded verification.

// Every record the actor may be: rules about "oneself" apply to all of them.
async function recordsOf(db: PoolConnection, organisation: string, person: string) {
  return (await identityIndex(db, organisation)).expand([person]);
}

// Telling two records apart, or not, decides which rules bind whom: nobody rules on their own records or on those of
// someone they represent or pay for.
async function matchRecords(db: PoolConnection, organisation: string, command: { personId: string; otherPersonId: string;
  verdict: 'same' | 'distinct'; reference: string }, actor?: { personId: string; accountId: string }) {
  const [first, second] = [command.personId, command.otherPersonId].sort();
  if (first === second) throw new RequestError(422, 'INVALID_INPUT');
  await requirePerson(db, organisation, command.otherPersonId);
  if (actor) {
    const own = await interestSet(db, organisation, actor.personId);
    if (own.has(first!) || own.has(second!)) throw new RequestError(403, 'DECIDER_CONFLICT');
  }
  if ((await identityIndex(db, organisation)).contradicts(first!, second!, command.verdict)) {
    throw new RequestError(409, 'VERDICT_CONTRADICTION');
  }
  await db.execute(
    `INSERT INTO identity_match (person_a,person_b,verdict,reference,account_id) VALUES (?,?,?,?,?)
     ON DUPLICATE KEY UPDATE verdict=VALUES(verdict),reference=VALUES(reference),account_id=VALUES(account_id),
       decided_at=UTC_TIMESTAMP(3)`,
    [first!, second!, command.verdict, command.reference, actor?.accountId ?? null]);
}

// One person, one access: none is opened beside the one another record of theirs may already have.
export async function assertSingleAccount(db: PoolConnection, organisation: string, person: string) {
  for (const other of (await identityIndex(db, organisation)).expand([person])) {
    if (other === person) continue;
    const [held] = await db.execute<RowDataPacket[]>('SELECT account_id FROM account_person WHERE person_id=?', [other]);
    if (held.length) throw new RequestError(409, 'DUPLICATE_SUSPECTED');
  }
}

export async function operatePeople(pool: Pool, config: AssociationConfig, input: unknown, actorContext: {
  channel: 'http'; session?: string;
} | { channel: 'local'; evidence: string }) {
  const parsed = commands.safeParse(input);
  if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
  const command = parsed.data;
  if (command.action === 'account.recover') {
    if (actorContext.channel !== 'local') throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    return recoverAccount(pool, config, { accountId: command.accountId, reference: command.reference }, actorContext.evidence);
  }
  if ('startsAt' in command && sqlTime(command.startsAt) >= sqlTime(command.endsAt)) {
    throw new RequestError(422, 'INVALID_DATE_RANGE');
  }
  return transaction(pool, async (db) => {
    const restricting = ['account.disable', 'authority.withdraw', 'grant.withdraw', 'access.revoke'].includes(command.action);
    const context = restricting ? await requireSecurityContext(db, config) : await requireMutationContext(db, config,
      { preparatory: command.action === 'technical.enrol' });
    const actor = actorContext.channel === 'http' ? await individualActor(db, actorContext.session) : undefined;
    if (actor && localOnly.includes(command.action)) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    let authority = actor && command.action !== 'mandate.record' && command.action !== 'authority.withdraw' && command.action !== 'grant.withdraw' &&
      command.action !== 'access.revoke'
      ? (await requireGrant(db, actor.personId, capabilities[command.action],
        'familyId' in command && command.familyId ? [command.familyId] : []))[0]?.id : undefined;
    const log = (subject?: string, grantId?: string) => journalIdentity(db, context, {
      actor: actor?.accountId, action: command.action, subject, authority: authority ?? grantId, reference: command.reference,
    });
    if (actorContext.channel === 'local') {
      const proof = reference.safeParse(actorContext.evidence);
      if (!proof.success) throw new RequestError(422, 'OPERATOR_PROOF_REQUIRED');
      await journalIdentity(db, context, { action: 'operator.authorized', reference: proof.data });
    }
    if ('personId' in command) await requirePerson(db, context.organisationId, command.personId);
    if ('familyId' in command && command.familyId) await requireFamily(db, context.organisationId, command.familyId);

    switch (command.action) {
      case 'person.create': {
        const similar = (await identityIndex(db, context.organisationId)).resembling(command.name);
        if (similar.length && !command.distinctReference) throw new RequestError(409, 'DUPLICATE_SUSPECTED');
        const id = randomUUID();
        await db.execute('INSERT INTO identity_person VALUES (?,?,?)', [id, context.organisationId, command.name]);
        await log(id);
        return { id };
      }
      case 'identity.match': {
        await matchRecords(db, context.organisationId, command, actor);
        await log(command.personId);
        await log(command.otherPersonId);
        return { verdict: command.verdict };
      }
      case 'family.create': {
        const id = randomUUID();
        await db.execute('INSERT INTO identity_family VALUES (?,?,?)', [id, context.organisationId, command.name]);
        await log(id);
        return { id };
      }
      case 'account.invite': {
        if (!config.identityKey) throw new RequestError(409, 'IDENTITY_KEY_REQUIRED');
        const person = await requirePerson(db, context.organisationId, command.personId);
        await assertSingleAccount(db, context.organisationId, command.personId);
        const invitation = await issueInvitation(db, {
          installationId: config.installationId, personId: command.personId, email: command.email, name: person.name,
        });
        await log(command.personId);
        return invitation;
      }
      case 'technical.enrol': {
        if (!config.identityKey) throw new RequestError(409, 'IDENTITY_KEY_REQUIRED');
        const [rows] = await db.execute<(RowDataPacket & { id: string })[]>(
          "SELECT id FROM account WHERE email=? AND role='technical-admin' FOR UPDATE", [command.email],
        );
        if (!rows[0]) throw new RequestError(404, 'NOT_FOUND');
        const invitation = await issueInvitation(db, { accountId: rows[0].id, technical: true });
        await log(rows[0].id);
        return invitation;
      }
      case 'account.disable': {
        const subject = await affectedPerson(db, command.accountId);
        if (actor?.personId === subject) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
        await db.execute('UPDATE account SET enabled=0 WHERE id=?', [command.accountId]);
        await db.execute('DELETE FROM identity_recovery WHERE account_id=?', [command.accountId]);
        await db.execute('UPDATE identity_credential SET invitation_digest=NULL,invitation_until=NULL,factor=NULL,last_step=NULL,participant_application_id=NULL WHERE account_id=?',
          [command.accountId]);
        await revokePersonSessions(db, subject);
        await log(subject);
        return { disabled: true };
      }
      case 'membership.admit': {
        const id = await admitMember(db, context, {
          person: command.personId, reference: command.reference,
          decider: actor && { person: actor.personId, account: actor.accountId },
        });
        if (!id) throw new RequestError(409, 'MEMBERSHIP_EXISTS');
        await log(command.personId);
        return { id };
      }
      case 'membership.end': {
        const [result] = await db.execute<ResultSetHeader>(
          'UPDATE identity_membership SET ended_at=UTC_TIMESTAMP(3) WHERE active_person=?', [command.personId],
        );
        if (!result.affectedRows) throw new RequestError(404, 'NOT_FOUND');
        // Only a function whose recorded rules require it loses its computer access here.
        await applyEligibility(db, context, actor?.accountId, command.personId, command.reference);
        await revokePersonSessions(db, command.personId);
        await log(command.personId);
        return { ended: true };
      }
      case 'authority.record': {
        if (command.agentId === command.personId ||
          actor && (await recordsOf(db, context.organisationId, actor.personId)).has(command.agentId)) {
          throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
        }
        await requirePerson(db, context.organisationId, command.agentId);
        const id = randomUUID();
        await db.execute(
          'INSERT INTO family_authority VALUES (?,?,?,?,?,?,?,?,?)',
          [id, command.personId, command.agentId, command.familyId, command.kind, sqlTime(command.startsAt),
            sqlTime(command.endsAt), null, command.reference],
        );
        await log(command.personId, id);
        return { id };
      }
      case 'authority.withdraw': {
        const [rows] = await db.execute<(RowDataPacket & { person_id: string; agent_id: string; family_id: string })[]>(
          'SELECT person_id,agent_id,family_id FROM family_authority WHERE id=? AND revoked_at IS NULL', [command.authorityId],
        );
        const record = rows[0];
        if (!record) throw new RequestError(404, 'NOT_FOUND');
        if (actor) authority = (await requireGrant(db, actor.personId, 'family.manage', [record.family_id]))[0]?.id;
        await db.execute('UPDATE family_authority SET revoked_at=UTC_TIMESTAMP(3) WHERE id=?', [command.authorityId]);
        await revokePersonSessions(db, record.person_id, record.agent_id);
        await log(record.person_id, command.authorityId);
        return { revoked: true };
      }
      case 'delegation.record':
      case 'mandate.record': {
        const id = randomUUID();
        // A new function is not given to someone whose identification is in dispute; those held are kept.
        const blocked = await admissionBlock(db, context.organisationId, command.personId);
        if (blocked) throw new RequestError(409, blocked);
        let parent: string | null = null;
        let organ = command.organId ?? null;
        const ofSection = (sectionPermissions as readonly string[]).includes(command.permission);
        if (organ && (!ofSection && !(organPermissions as readonly string[]).includes(command.permission) || command.familyId)) {
          throw new RequestError(422, 'INVALID_INPUT');
        }
        if (organ) {
          const found = await requireOrgan(db, context.organisationId, organ);
          // A section right over an organ that follows no section would reach nothing.
          if (ofSection && !found.section_id) throw new RequestError(422, 'INVALID_INPUT');
        }
        if (command.action === 'delegation.record') {
          if (!actor || (await recordsOf(db, context.organisationId, actor.personId)).has(command.personId) || ['access.delegate', 'archives.read'].includes(command.permission)) {
            throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
          }
          const source = (await liveGrants(db, actor.personId)).find((entry) => entry.id === command.mandateId);
          if (source?.kind !== 'mandate' || source.permission !== command.permission ||
            source.family_id && source.family_id !== command.familyId ||
            source.organ_id && command.organId && source.organ_id !== command.organId ||
            source.starts_at > sqlTime(command.startsAt) || source.ends_at < sqlTime(command.endsAt)) {
            throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
          }
          parent = source.id;
          organ = source.organ_id ?? organ;
        }
        await insertGrant(db, { id, personId: command.personId, parent, functionLabel: command.functionLabel,
          permission: command.permission, familyId: command.familyId ?? null, organId: organ,
          startsAt: sqlTime(command.startsAt), endsAt: sqlTime(command.endsAt), reference: command.reference });
        await log(command.personId, parent ?? id);
        return { id };
      }
      case 'access.revoke': {
        // Every right of the former holder and every right delegated from them ends; the statutory registers,
        // the account and the membership are left as they are.
        const [held] = await db.execute<(RowDataPacket & { person_id: string })[]>(
          `SELECT g.person_id FROM identity_grant g LEFT JOIN identity_grant p ON p.id=g.parent_id
           WHERE g.revoked_at IS NULL AND (g.person_id=? OR p.person_id=?) FOR UPDATE`,
          [command.personId, command.personId],
        );
        if (!held.length) throw new RequestError(404, 'NOT_FOUND');
        await db.execute(
          `UPDATE identity_grant g LEFT JOIN identity_grant p ON p.id=g.parent_id SET g.revoked_at=UTC_TIMESTAMP(3)
           WHERE g.revoked_at IS NULL AND (g.person_id=? OR p.person_id=?)`,
          [command.personId, command.personId],
        );
        await revokePersonSessions(db, command.personId, ...held.map((entry) => entry.person_id));
        await log(command.personId);
        return { revoked: true };
      }
      case 'grant.withdraw': {
        const [rows] = await db.execute<(RowDataPacket & { person_id: string; issuer: string | null; family_id: string | null })[]>(
          `SELECT g.person_id,g.family_id,p.person_id AS issuer FROM identity_grant g LEFT JOIN identity_grant p ON p.id=g.parent_id
           WHERE g.id=? AND g.revoked_at IS NULL`, [command.grantId],
        );
        const record = rows[0];
        if (!record) throw new RequestError(404, 'NOT_FOUND');
        if (actor) {
          if (record.issuer !== actor.personId) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
          authority = (await requireGrant(db, actor.personId, 'access.delegate', record.family_id ? [record.family_id] : []))[0]?.id;
        }
        const [delegates] = await db.execute<(RowDataPacket & { person_id: string })[]>(
          'SELECT person_id FROM identity_grant WHERE parent_id=? AND revoked_at IS NULL', [command.grantId],
        );
        await db.execute('UPDATE identity_grant SET revoked_at=UTC_TIMESTAMP(3) WHERE id=? OR parent_id=?',
          [command.grantId, command.grantId]);
        await revokePersonSessions(db, record.person_id, ...delegates.map((entry) => entry.person_id));
        await log(record.person_id, command.grantId);
        return { revoked: true };
      }
    }
  });
}
