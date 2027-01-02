// The browser journey of the acts reserved to the server operator: statutes, first mandates and taken-over rights.
// It asks for what the command line proves (the installation secret of the server), adds a second factor, and lets
// nothing take effect until another enrolled person, designated in the proposal, has countersigned. The technical
// account issues the first invitations, so the software cannot prove that two real people took part (D-135).
import { randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, RowDataPacket, ResultSetHeader } from 'mysql2/promise';
import { z } from 'zod';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError, secretMatches } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { operateGovernance } from '../governance/commands.ts';
import { frameworkRules } from '../governance/framework.ts';
import { individualActor, permission, reference, requirePerson } from '../identity/access.ts';
import { interestSet } from '../identity/civil.ts';
import { journalIdentity, requireMutationContext } from '../identity/context.ts';
import { operatePeople } from '../identity/people.ts';
import { requireTechnicalAdmin } from '../session.ts';
import { applyMandate } from '../takeover/apply.ts';
import { detailsOf, mandateDetails, sameName } from '../takeover/records.ts';

const day = z.iso.date();
const permissions = z.preprocess((value) => value === undefined ? [] : [value].flat(), z.array(permission).max(12));
const proposal = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('framework'), effectiveFrom: day, rules: z.string().min(2).max(200_000) }),
  z.object({ kind: z.literal('mandate'), personId: z.uuid(), permission, functionLabel: z.string().trim().min(1).max(100),
    startsOn: day, endsOn: day }),
  z.object({ kind: z.literal('takeover'), recordId: z.uuid(), permissions }),
  z.object({ kind: z.literal('withdrawal'), personId: z.uuid() }),
]);
const common = z.object({ secret: z.string().max(256), evidence: reference, verifierPersonId: z.uuid() });
const invitee = z.object({ secret: z.string().max(256), evidence: reference,
  name: z.string().trim().min(2).max(120), email: z.email().max(254) });

async function operator(db: PoolConnection | Pool, config: AssociationConfig, token: string | undefined) {
  if (!config.identityKey) throw new RequestError(409, 'IDENTITY_KEY_REQUIRED');
  return requireTechnicalAdmin(db, token, true);
}

function assertSecret(config: AssociationConfig, secret: string) {
  if (!secretMatches(secret, config.setupSecret)) throw new RequestError(403, 'SETUP_ACCESS_DENIED');
}

// Whoever the act gives something to, and whoever is linked to them, cannot be the one who checks it.
async function assertIndependent(db: PoolConnection, organisation: string, verifier: string,
  kind: string, command: Record<string, unknown>) {
  const own = await interestSet(db, organisation, verifier);
  if ((kind === 'mandate' || kind === 'withdrawal') && own.has(String(command.personId))) throw new RequestError(403, 'DECIDER_CONFLICT');
  if (kind !== 'takeover') return;
  const [records] = await db.execute<(RowDataPacket & { details: unknown })[]>(
    `SELECT details FROM takeover_record WHERE id=? AND organisation_id=? AND domain='governance'
     AND subject_type='mandate' AND status='verified'`, [String(command.recordId), organisation]);
  if (!records[0]) throw new RequestError(409, 'TAKEOVER_VERIFICATION_REQUIRED');
  const declared = mandateDetails.parse(detailsOf(records[0].details)).person;
  const [persons] = await db.query<(RowDataPacket & { id: string; name: string })[]>(
    'SELECT id,name FROM identity_person WHERE organisation_id=?', [organisation]);
  if (persons.some((person) => own.has(person.id) && sameName(declared, person.name))) {
    throw new RequestError(403, 'DECIDER_CONFLICT');
  }
}

// The first accounts: nobody holds the right to open them yet, so the server operator does.
export async function inviteVerifier(pool: Pool, config: AssociationConfig, token: string | undefined, input: unknown) {
  await operator(pool, config, token);
  const parsed = invitee.safeParse(input);
  if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
  const { secret, evidence, name, email } = parsed.data;
  assertSecret(config, secret);
  const channel = { channel: 'local', evidence } as const;
  const person = await operatePeople(pool, config, { action: 'person.create', name, reference: evidence }, channel);
  if (!('id' in person) || typeof person.id !== 'string') throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  const invitation = await operatePeople(pool, config,
    { action: 'account.invite', personId: person.id, email, reference: evidence }, channel);
  if (!('invitation' in invitation) || typeof invitation.invitation !== 'string') {
    throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  }
  return invitation.invitation;
}

function commandOf(data: z.infer<typeof proposal>, evidence: string) {
  if (data.kind === 'framework') {
    let rules: unknown;
    try { rules = JSON.parse(data.rules); } catch { throw new RequestError(422, 'GOVERNANCE_FRAMEWORK_INVALID'); }
    if (!frameworkRules.safeParse(rules).success) throw new RequestError(422, 'GOVERNANCE_FRAMEWORK_INVALID');
    return { action: 'framework.record', effectiveFrom: data.effectiveFrom, reference: evidence, rules };
  }
  if (data.kind === 'mandate') {
    if (data.startsOn >= data.endsOn) throw new RequestError(422, 'INVALID_DATE_RANGE');
    return { action: 'mandate.record', personId: data.personId, permission: data.permission,
      functionLabel: data.functionLabel, startsAt: data.startsOn + 'T00:00:00.000Z',
      endsAt: data.endsOn + 'T22:59:59.000Z', reference: evidence };
  }
  if (data.kind === 'withdrawal') return { action: 'access.revoke', personId: data.personId, reference: evidence };
  return { recordId: data.recordId, permissions: data.permissions, reference: evidence };
}

export async function proposeOperation(pool: Pool, config: AssociationConfig, token: string | undefined, input: unknown) {
  await operator(pool, config, token);
  const base = common.safeParse(input);
  const parsed = proposal.safeParse(input);
  if (!base.success || !parsed.success) throw new RequestError(422, 'INVALID_INPUT');
  const { secret, evidence, verifierPersonId } = base.data;
  assertSecret(config, secret);
  const command = commandOf(parsed.data, evidence);
  return transaction(pool, async (db) => {
    const actor = await operator(db, config, token);
    const context = await requireMutationContext(db, config);
    await requirePerson(db, context.organisationId, verifierPersonId);
    const [accounts] = await db.execute<RowDataPacket[]>(
      'SELECT account_id FROM account_person WHERE person_id=?', [verifierPersonId]);
    if (!accounts.length) throw new RequestError(404, 'NOT_FOUND');
    if ('personId' in command) await requirePerson(db, context.organisationId, String(command.personId));
    await assertIndependent(db, context.organisationId, verifierPersonId, parsed.data.kind, command);
    const id = randomUUID();
    await db.execute(
      `INSERT INTO operator_request (id,organisation_id,kind,command,evidence,verifier_person,proposed_account)
       VALUES (?,?,?,?,?,?,?)`,
      [id, context.organisationId, parsed.data.kind, JSON.stringify(command), evidence, verifierPersonId, actor]);
    await journalIdentity(db, context, { actor, action: 'operator.proposed', subject: id, reference: evidence });
    return id;
  });
}

type Request = RowDataPacket & {
  id: string; kind: 'framework' | 'mandate' | 'takeover' | 'withdrawal'; command: unknown; evidence: string; verifier_person: string;
  state: string; proposed_at: string; verifier: string;
};
const listed = `SELECT r.id,r.kind,r.command,r.evidence,r.verifier_person,r.state,r.proposed_at,p.name AS verifier
  FROM operator_request r JOIN identity_person p ON p.id=r.verifier_person`;
const parsedCommand = (value: unknown) =>
  (typeof value === 'string' ? JSON.parse(value) : value) as Record<string, unknown>;

export async function operatorWorkspace(pool: Pool, config: AssociationConfig, token: string | undefined) {
  await operator(pool, config, token);
  const [requests] = await pool.query<Request[]>(listed + ' ORDER BY r.proposed_at DESC LIMIT 50');
  const [persons] = await pool.query<(RowDataPacket & { id: string; name: string; invited: number })[]>(
    `SELECT p.id,p.name,a.account_id IS NOT NULL AS invited FROM identity_person p
     LEFT JOIN account_person a ON a.person_id=p.id ORDER BY p.name LIMIT 500`);
  const [records] = await pool.query<(RowDataPacket & { id: string; details: unknown })[]>(
    `SELECT id,details FROM takeover_record WHERE domain='governance' AND subject_type='mandate'
     AND status='verified' ORDER BY id LIMIT 200`);
  return {
    requests, persons,
    records: records.map((record) => {
      const details = mandateDetails.safeParse(detailsOf(record.details));
      return { id: record.id, label: details.success ? details.data.person + ' · ' + details.data.function : record.id };
    }),
  };
}

// What the designated person is asked to check: nothing of it is shown to anybody else.
export async function countersignQueue(pool: Pool, token: string | undefined) {
  const actor = await individualActor(pool, token);
  const [requests] = await pool.execute<Request[]>(
    listed + " WHERE r.verifier_person=? AND r.state='proposed' ORDER BY r.proposed_at", [actor.personId]);
  const [persons] = await pool.query<(RowDataPacket & { id: string; name: string })[]>(
    'SELECT id,name FROM identity_person LIMIT 5000');
  const [records] = await pool.query<(RowDataPacket & { id: string; details: unknown })[]>(
    "SELECT id,details FROM takeover_record WHERE domain='governance' AND subject_type='mandate' LIMIT 500");
  return requests.map((request) => {
    const command = parsedCommand(request.command);
    const record = records.find((item) => item.id === command.recordId);
    const details = record && mandateDetails.safeParse(detailsOf(record.details));
    return { ...request, command, person: persons.find((item) => item.id === command.personId)?.name,
      mandate: details?.success ? details.data : undefined,
      framework: request.kind === 'framework' ? frameworkRules.parse(command.rules) : undefined };
  });
}

const decision = z.object({ id: z.uuid(), verdict: z.enum(['apply', 'reject']), checked: z.literal('yes').optional() });

export async function decideOperation(pool: Pool, config: AssociationConfig, token: string | undefined, input: unknown) {
  const parsed = decision.safeParse(input);
  if (!parsed.success || parsed.data.verdict === 'apply' && !parsed.data.checked) {
    throw new RequestError(422, 'INVALID_INPUT');
  }
  const { id, verdict } = parsed.data;
  const held = await transaction(pool, async (db) => {
    const actor = await individualActor(db, token);
    const context = await requireMutationContext(db, config);
    const [rows] = await db.execute<Request[]>(listed + ' WHERE r.id=? AND r.organisation_id=? FOR UPDATE',
      [id, context.organisationId]);
    const request = rows[0];
    if (!request || request.verifier_person !== actor.personId) throw new RequestError(404, 'NOT_FOUND');
    if (request.state !== 'proposed') throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
    const command = parsedCommand(request.command);
    if (verdict === 'apply') {
      await assertIndependent(db, context.organisationId, actor.personId, request.kind, command);
    }
    // Claimed first: the act runs in its own transactions and must not be applied twice.
    await db.execute<ResultSetHeader>(
      'UPDATE operator_request SET state=?,decided_account=?,decided_at=UTC_TIMESTAMP(3) WHERE id=?',
      [verdict === 'apply' ? 'applying' : 'rejected', actor.accountId, id]);
    await journalIdentity(db, context, { actor: actor.accountId,
      action: verdict === 'apply' ? 'operator.countersigned' : 'operator.refused', subject: id,
      reference: request.evidence });
    return { kind: request.kind, evidence: request.evidence, command };
  });
  if (verdict === 'reject') return;
  const channel = { channel: 'local', evidence: held.evidence } as const;
  try {
    if (held.kind === 'framework') await operateGovernance(pool, config, held.command, channel);
    else if (held.kind === 'mandate' || held.kind === 'withdrawal') await operatePeople(pool, config, held.command, channel);
    else await applyMandate(pool, config, held.command, held.evidence);
  } catch (error) {
    // Each step of the act is the ordinary command with its own controls: a refused one can be checked again.
    await pool.execute("UPDATE operator_request SET state='proposed' WHERE id=? AND state='applying'", [id]);
    throw error;
  }
  await pool.execute("UPDATE operator_request SET state='applied' WHERE id=?", [id]);
}
