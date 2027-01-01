import { randomBytes, randomUUID } from 'node:crypto';
import { Secret } from 'otpauth';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError, secretMatches } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig, SecuritySettings } from '../config.ts';
import { journalIdentity, requireFeature, requireMutationContext, requireSecurityContext } from './context.ts';
import { hashPassword, loginAttempt, tokenDigest } from '../session.ts';
import { reference } from './access.ts';
import { authenticator, consumeSecondFactor, encryptFactor, readFactor } from './factor.ts';

const codeSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const invitation = z.strictObject({ invitation: codeSchema });
const activation = invitation.extend({
  password: z.string().min(15).max(128),
  otp: z.string().regex(/^\d{6}$/),
});
const recoveryInput = z.strictObject({ accountId: z.uuid(), reference });

type EnrolmentChannel = { kind: 'application'; config: AssociationConfig } |
  { kind: 'installation'; config: AssociationConfig } |
  { kind: 'local-recovery'; config: SecuritySettings };

type Entry = RowDataPacket & { account_id: string; email: string; role: string; factor: Buffer | null; recovery_reference: string | null; participant_application_id: string | null };

async function invitationAccount(db: PoolConnection | Pool, token: string, lock: boolean) {
  const [rows] = await db.execute<Entry[]>(
    `SELECT c.account_id,a.email,a.role,c.factor,r.reference AS recovery_reference,c.participant_application_id
     FROM identity_credential c JOIN account a ON a.id=c.account_id
     LEFT JOIN identity_recovery r ON r.account_id=c.account_id AND r.invitation_digest=c.invitation_digest
     WHERE c.invitation_digest=? AND c.invitation_until > UTC_TIMESTAMP(3) AND a.enabled=0
     ${lock ? 'FOR UPDATE' : ''}`, [tokenDigest(token)],
  );
  const state = rows[0];
  if (!state) throw new RequestError(403, 'INVITATION_INVALID');
  return state;
}

async function enrolmentContext(db: PoolConnection, expected: Entry, channel: EnrolmentChannel) {
  if (channel.kind === 'installation') {
    const context = await requireSecurityContext(db, channel.config);
    if (expected.role !== 'technical-admin' || await initialEnrolmentAccount(db, channel.config.installationId) !== expected.account_id) {
      throw new RequestError(403, 'INVITATION_INVALID');
    }
    return context;
  }
  if (expected.recovery_reference) return requireSecurityContext(db, channel.config);
  if (channel.kind !== 'application') throw new RequestError(403, 'INVITATION_INVALID');
  const context = await requireMutationContext(db, channel.config,
    { preparatory: expected.role === 'technical-admin' });
  if (expected.participant_application_id) {
    requireFeature(context, 'ED-053');
    const [applications] = await db.execute<RowDataPacket[]>(`SELECT a.id FROM registration_application a
      JOIN activity_offer o ON o.id=a.offer_id JOIN account_person p ON p.person_id=a.person_id
      WHERE a.id=? AND p.account_id=? AND o.organisation_id=? AND o.kind<>'membership'
        AND a.state IN ('accepted','confirmed')`, [expected.participant_application_id, expected.account_id, context.organisationId]);
    if (!applications.length) throw new RequestError(403, 'INVITATION_INVALID');
  }
  if (expected.role === 'scanner') {
    const [rows] = await db.execute<(RowDataPacket & { primary_slot: number | null })[]>(
      'SELECT primary_slot FROM scanner_account WHERE account_id=? AND organisation_id=? AND revoked_at IS NULL',
      [expected.account_id, context.organisationId]);
    if (!rows[0]) throw new RequestError(403, 'INVITATION_INVALID');
    if (context.edition !== 'pro' && rows[0].primary_slot !== 1) throw new RequestError(409, 'SCAN_ACCOUNT_LIMIT');
  }
  return context;
}

export async function initialEnrolmentAccount(db: Pool | PoolConnection, installationId: string) {
  const [rows] = await db.execute<(RowDataPacket & { id: string })[]>(
    `SELECT a.id FROM account a WHERE a.installation_id=? AND a.role='technical-admin' AND a.enabled=0
       AND EXISTS (SELECT 1 FROM audit_event e WHERE e.account_id=a.id AND e.action='installation.mfa-pending')
       AND NOT EXISTS (SELECT 1 FROM audit_event e WHERE e.account_id=a.id AND e.action='installation.mfa-completed')`,
    [installationId]);
  return rows[0]?.id;
}

export async function resumeInitialEnrolment(pool: Pool, config: AssociationConfig, code: string | undefined) {
  if (!config.guidedSetup || !config.identityKey || !secretMatches(code, config.setupSecret)) {
    throw new RequestError(403, 'SETUP_ACCESS_DENIED');
  }
  return transaction(pool, async (db) => {
    await requireSecurityContext(db, config);
    const accountId = await initialEnrolmentAccount(db, config.installationId);
    if (!accountId) throw new RequestError(409, 'ALREADY_INSTALLED');
    return issueInvitation(db, { accountId, technical: true });
  });
}

export async function issueInvitation(db: PoolConnection, record: { installationId: string; personId: string; name: string; email: string; participantApplicationId?: string } | {
  accountId: string; technical?: boolean; scanner?: boolean; participantApplicationId?: string;
}) {
  const token = randomBytes(32).toString('base64url');
  let accountId: string;
  if ('accountId' in record) {
    accountId = record.accountId;
    const [accounts] = await db.execute<RowDataPacket[]>('SELECT id FROM account WHERE id=? AND role=? FOR UPDATE',
      [accountId, record.scanner ? 'scanner' : record.technical ? 'technical-admin' : 'individual']);
    if (!accounts.length) throw new RequestError(404, 'NOT_FOUND');
    if (record.participantApplicationId) {
      const [pending] = await db.execute<RowDataPacket[]>(`SELECT a.id FROM account a
        JOIN identity_credential c ON c.account_id=a.id
        LEFT JOIN identity_recovery r ON r.account_id=a.id
        WHERE a.id=? AND a.role='individual' AND a.enabled=0 AND a.password_hash='pending-enrolment'
          AND c.invitation_digest IS NOT NULL AND c.participant_application_id=? AND r.account_id IS NULL
        FOR UPDATE`, [accountId, record.participantApplicationId]);
      if (!pending.length) throw new RequestError(409, 'ACCOUNT_EXISTS');
    }
    await db.execute("UPDATE account SET enabled=0,password_hash='pending-enrolment' WHERE id=?", [accountId]);
    await db.execute('DELETE FROM session WHERE account_id=?', [accountId]);
    if (!record.participantApplicationId) await db.execute('DELETE FROM identity_recovery WHERE account_id=?', [accountId]);
  } else {
    accountId = randomUUID();
    const [existing] = await db.execute<RowDataPacket[]>(
      'SELECT id FROM account WHERE email=? UNION SELECT account_id FROM account_person WHERE person_id=?',
      [record.email, record.personId],
    );
    if (existing.length) throw new RequestError(409, 'ACCOUNT_EXISTS');
    await db.execute(
      `INSERT INTO account (id,installation_id,display_name,email,password_hash,role,enabled)
       VALUES (?,?,?,?,'pending-enrolment','individual',0)`,
      [accountId, record.installationId, record.name, record.email],
    );
    await db.execute('INSERT INTO account_person VALUES (?,?)', [accountId, record.personId]);
  }
  await db.execute(
    `INSERT INTO identity_credential (account_id,invitation_digest,invitation_until,participant_application_id)
      VALUES (?,?,UTC_TIMESTAMP(3)+INTERVAL 1 HOUR,?)
     ON DUPLICATE KEY UPDATE invitation_digest=VALUES(invitation_digest),invitation_until=VALUES(invitation_until),
       factor=NULL,last_step=NULL,participant_application_id=VALUES(participant_application_id)`, [accountId, tokenDigest(token), record.participantApplicationId ?? null],
  );
  return { accountId, invitation: token };
}

export async function recoverAccount(pool: Pool, config: SecuritySettings, body: unknown, operatorEvidence: unknown) {
  const input = recoveryInput.safeParse(body);
  const proof = reference.safeParse(operatorEvidence);
  if (!input.success) throw new RequestError(422, 'INVALID_INPUT');
  if (!proof.success) throw new RequestError(422, 'OPERATOR_PROOF_REQUIRED');
  if (!config.identityKey) throw new RequestError(409, 'IDENTITY_KEY_REQUIRED');
  const { accountId, reference: caseReference } = input.data;
  return transaction(pool, async (db) => {
    const context = await requireSecurityContext(db, config);
    const [accounts] = await db.execute<(RowDataPacket & { person_id: string | null; role: string })[]>(
      `SELECT p.person_id,a.role FROM account a LEFT JOIN account_person p ON p.account_id=a.id
       LEFT JOIN identity_person i ON i.id=p.person_id
       JOIN identity_credential c ON c.account_id=a.id
       LEFT JOIN identity_recovery r ON r.account_id=a.id AND r.invitation_digest=c.invitation_digest
       WHERE a.id=? AND a.installation_id=?
         AND ((a.role='individual' AND i.organisation_id=?) OR (a.role='technical-admin' AND p.account_id IS NULL))
         AND ((a.enabled=1 AND c.factor IS NOT NULL) OR (a.enabled=0 AND r.account_id IS NOT NULL)
           OR (a.enabled=0 AND a.role='individual' AND a.password_hash='pending-enrolment'
             AND c.invitation_digest IS NOT NULL
             AND EXISTS (SELECT 1 FROM identity_event e WHERE e.subject_id=p.person_id
               AND e.action='application.invite-participant')))
       FOR UPDATE`,
      [accountId, config.installationId, context.organisationId],
    );
    const account = accounts[0];
    if (!account) throw new RequestError(409, 'RECOVERY_ACCOUNT_UNAVAILABLE');
    const ticket = await issueInvitation(db, { accountId, technical: account.role === 'technical-admin' });
    await db.execute('INSERT INTO identity_recovery VALUES (?,?,?)', [accountId, tokenDigest(ticket.invitation), caseReference]);
    await journalIdentity(db, context, { action: 'operator.authorized', subject: account.person_id ?? accountId, reference: proof.data });
    await journalIdentity(db, context, { action: 'account.recover', subject: account.person_id ?? accountId, reference: caseReference });
    return ticket;
  });
}

export async function beginEnrolment(pool: Pool, key: Buffer, body: unknown, channel: EnrolmentChannel) {
  const input = invitation.safeParse(body);
  if (!input.success) throw new RequestError(422, 'INVALID_INPUT');
  const expected = await invitationAccount(pool, input.data.invitation, false);
  await loginAttempt(pool, expected.email, channel.config.setupSecret);
  return transaction(pool, async (db) => {
    await enrolmentContext(db, expected, channel);
    const state = await invitationAccount(db, input.data.invitation, true);
    const seed = state.factor ? readFactor(state.factor, key, state.account_id) : new Secret({ size: 20 });
    if (!state.factor) {
      await db.execute('UPDATE identity_credential SET factor=? WHERE account_id=?',
        [encryptFactor(seed, key, state.account_id), state.account_id]);
    }
    return { setupKey: seed.base32, uri: authenticator(seed, state.email).toString() };
  });
}

export async function completeEnrolment(pool: Pool, key: Buffer, body: unknown, channel: EnrolmentChannel) {
  const input = activation.safeParse(body);
  if (!input.success) throw new RequestError(422, 'INVALID_INPUT');
  const expected = await invitationAccount(pool, input.data.invitation, false);
  await loginAttempt(pool, expected.email, channel.config.setupSecret);
  const password = await hashPassword(input.data.password);
  await transaction(pool, async (db) => {
    const context = await enrolmentContext(db, expected, channel);
    const state = await invitationAccount(db, input.data.invitation, true);
    const initial = state.role === 'technical-admin' &&
      await initialEnrolmentAccount(db, channel.config.installationId) === state.account_id;
    await consumeSecondFactor(db, state.account_id, key, input.data.otp);
    await db.execute('DELETE FROM identity_recovery WHERE account_id=?', [state.account_id]);
    await db.execute('UPDATE identity_credential SET invitation_digest=NULL,invitation_until=NULL,participant_application_id=NULL WHERE account_id=?',
      [state.account_id]);
    await db.execute('UPDATE account SET enabled=1,password_hash=? WHERE id=?', [password,state.account_id]);
    if (initial) await db.execute('INSERT INTO audit_event (account_id,action) VALUES (?,?)',
      [state.account_id, 'installation.mfa-completed']);
    await journalIdentity(db, context, { actor: state.account_id, subject: state.account_id,
      action: state.recovery_reference ? 'identity.recovered' : 'identity.enrolled', reference: state.recovery_reference ?? undefined });
  });
}
