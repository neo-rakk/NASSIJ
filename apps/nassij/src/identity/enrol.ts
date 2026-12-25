import { randomBytes, randomUUID } from 'node:crypto';
import { Secret } from 'otpauth';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { requireMutationContext } from './context.ts';
import { hashPassword, loginAttempt, tokenDigest } from '../session.ts';
import { authenticator, consumeSecondFactor, encryptFactor, readFactor } from './factor.ts';

const codeSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const invitation = z.strictObject({ invitation: codeSchema });
const activation = invitation.extend({
  password: z.string().min(15).max(128),
  otp: z.string().regex(/^\d{6}$/),
});

type Entry = RowDataPacket & { account_id: string; email: string; factor: Buffer | null };
async function invitationAccount(db: PoolConnection | Pool, token: string, lock: boolean) {
  const [rows] = await db.execute<Entry[]>(
    `SELECT c.account_id,a.email,c.factor FROM identity_credential c JOIN account a ON a.id=c.account_id
     WHERE invitation_digest=? AND invitation_until > UTC_TIMESTAMP(3) AND a.enabled=0
     ${lock ? 'FOR UPDATE' : ''}`, [tokenDigest(token)],
  );
  const state = rows[0];
  if (!state) throw new RequestError(403, 'INVITATION_INVALID');
  return state;
}

export async function issueInvitation(db: PoolConnection, record: { installationId: string; personId: string; name: string; email: string } | {
  accountId: string; technical?: boolean;
}) {
  const token = randomBytes(32).toString('base64url');
  let accountId: string;
  if ('accountId' in record) {
    accountId = record.accountId;
    const [accounts] = await db.execute<RowDataPacket[]>('SELECT id FROM account WHERE id=? AND role=? FOR UPDATE',
      [accountId, record.technical ? 'technical-admin' : 'individual']);
    if (!accounts.length) throw new RequestError(404, 'NOT_FOUND');
    await db.execute("UPDATE account SET enabled=0,password_hash='pending-enrolment' WHERE id=?", [accountId]);
    await db.execute('DELETE FROM session WHERE account_id=?', [accountId]);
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
    `INSERT INTO identity_credential (account_id,invitation_digest,invitation_until)
      VALUES (?,?,UTC_TIMESTAMP(3)+INTERVAL 1 HOUR)
     ON DUPLICATE KEY UPDATE invitation_digest=VALUES(invitation_digest),invitation_until=VALUES(invitation_until),
       factor=NULL,last_step=NULL`, [accountId, tokenDigest(token)],
  );
  return { accountId, invitation: token };
}

export async function beginEnrolment(pool: Pool, key: Buffer, body: unknown, attemptSecret: string) {
  const input = invitation.safeParse(body);
  if (!input.success) throw new RequestError(422, 'INVALID_INPUT');
  const expected = await invitationAccount(pool, input.data.invitation, false);
  await loginAttempt(pool, expected.email, attemptSecret);
  return transaction(pool, async (db) => {
    const state = await invitationAccount(db, input.data.invitation, true);
    const seed = state.factor ? readFactor(state.factor, key, state.account_id) : new Secret({ size: 20 });
    if (!state.factor) {
      await db.execute('UPDATE identity_credential SET factor=? WHERE account_id=?',
        [encryptFactor(seed, key, state.account_id), state.account_id]);
    }
    return { setupKey: seed.base32, uri: authenticator(seed, state.email).toString() };
  });
}

export async function completeEnrolment(pool: Pool, key: Buffer, body: unknown, config: AssociationConfig) {
  const input = activation.safeParse(body);
  if (!input.success) throw new RequestError(422, 'INVALID_INPUT');
  const expected = await invitationAccount(pool, input.data.invitation, false);
  await loginAttempt(pool, expected.email, config.setupSecret);
  const password = await hashPassword(input.data.password);
  await transaction(pool, async (db) => {
    await requireMutationContext(db, config);
    const state = await invitationAccount(db, input.data.invitation, true);
    await consumeSecondFactor(db, state.account_id, key, input.data.otp);
    await db.execute('UPDATE identity_credential SET invitation_digest=NULL,invitation_until=NULL WHERE account_id=?',
      [state.account_id]);
    await db.execute('UPDATE account SET enabled=1,password_hash=? WHERE id=?', [password,state.account_id]);
    await db.execute("INSERT INTO audit_event (account_id,action) VALUES (?,'identity.enrolled')", [state.account_id]);
  });
}
