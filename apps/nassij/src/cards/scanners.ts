import { randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { individualActor, requireGrant } from '../identity/access.ts';
import { hasFeature, installedEdition, journalIdentity, requireMutationContext, requireSecurityContext } from '../identity/context.ts';
import type { Rights } from '../identity/context.ts';
import { issueInvitation } from '../identity/enrol.ts';
import { requireSession } from '../session.ts';
import { inspectCard } from './service.ts';

const id = z.uuid();
const inputs = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('create'), name: z.string().trim().min(1).max(120), email: z.email().max(254) }),
  z.strictObject({ action: z.literal('primary'), account: id }),
  z.strictObject({ action: z.literal('reinvite'), account: id }),
  z.strictObject({ action: z.literal('revoke'), account: id }),
]);
const unavailable = () => new RequestError(409, 'SCAN_ACCOUNT_LIMIT');
type Scanner = RowDataPacket & { account_id: string; primary_slot: number | null; revoked_at: string | null };
async function administrator(db: PoolConnection | Pool, session?: string) {
  const actor = await individualActor(db, session);
  await requireGrant(db, actor.personId, 'membership.manage');
  await requireGrant(db, actor.personId, 'access.delegate');
  return actor;
}
export async function scannerRegister(pool: Pool, config: AssociationConfig, session?: string) {
  await administrator(pool, session);
  const { rights } = await installedEdition(pool, config);
  const [rows] = await pool.execute<(Scanner & { display_name: string; email: string; enabled: number })[]>(
    `SELECT s.account_id,s.primary_slot,s.revoked_at,a.display_name,a.email,a.enabled
      FROM scanner_account s JOIN account a ON a.id=s.account_id JOIN organisation o ON o.id=s.organisation_id
      WHERE o.installation_id=? ORDER BY s.revoked_at IS NOT NULL,a.display_name,a.id`, [config.installationId]);
  return { rows, pro: rights?.edition === 'pro', available: hasFeature(rights, 'ED-024'),
    primary: rows.some((row) => row.primary_slot === 1 && !row.revoked_at) };
}

export async function operateScanner(pool: Pool, config: AssociationConfig, session: string | undefined, input: unknown) {
  const parsed = inputs.safeParse(input);
  if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
  const command = parsed.data;
  return transaction(pool, async (db) => {
    // The common installation lock serializes quota changes and licence transitions.
    const context = command.action === 'revoke' ? await requireSecurityContext(db, config) : await requireMutationContext(db, config);
    const pro = 'edition' in context && context.edition === 'pro';
    const actor = await administrator(db, session);
    const log = (subject: string) => journalIdentity(db, context,
      { actor: actor.accountId, action: 'scanner.' + command.action, subject });
    const [selected] = await db.execute<Scanner[]>(
      'SELECT account_id,primary_slot,revoked_at FROM scanner_account WHERE organisation_id=? AND primary_slot=1 FOR UPDATE',
      [context.organisationId]);
    if (command.action === 'create') {
      if (!pro && selected.length) throw unavailable();
      const email = command.email.toLowerCase();
      const [existing] = await db.execute<RowDataPacket[]>('SELECT id FROM account WHERE email=? FOR UPDATE', [email]);
      if (existing.length) throw new RequestError(409, 'ACCOUNT_EXISTS');
      const accountId = randomUUID();
      await db.execute(
        "INSERT INTO account (id,installation_id,display_name,email,password_hash,role,enabled) VALUES (?,?,?,?,'pending-enrolment','scanner',0)",
        [accountId, config.installationId, command.name, email]);
      await db.execute('INSERT INTO scanner_account (account_id,organisation_id,primary_slot) VALUES (?,?,?)',
        [accountId, context.organisationId, selected.length ? null : 1]);
      const result = await issueInvitation(db, { accountId, scanner: true });
      await log(accountId);
      return result;
    }
    const [rows] = await db.execute<Scanner[]>(
      'SELECT account_id,primary_slot,revoked_at FROM scanner_account WHERE organisation_id=? AND account_id=? FOR UPDATE',
      [context.organisationId, command.account]);
    const account = rows[0];
    if (!account || account.revoked_at) throw new RequestError(404, 'NOT_FOUND');
    if (command.action === 'primary') {
      await db.execute('UPDATE scanner_account SET primary_slot=NULL WHERE organisation_id=? AND primary_slot=1',
        [context.organisationId]);
      await db.execute('UPDATE scanner_account SET primary_slot=1 WHERE account_id=?', [account.account_id]);
    } else if (command.action === 'reinvite') {
      if (!pro && account.primary_slot !== 1) throw unavailable();
      const result = await issueInvitation(db, { accountId: account.account_id, scanner: true });
      await log(account.account_id);
      return result;
    } else {
      await db.execute('UPDATE scanner_account SET revoked_at=UTC_TIMESTAMP(3),primary_slot=NULL WHERE account_id=?', [account.account_id]);
      await db.execute("UPDATE account SET enabled=0,password_hash='pending-enrolment' WHERE id=?", [account.account_id]);
      await db.execute('DELETE FROM session WHERE account_id=?', [account.account_id]);
      await db.execute('UPDATE identity_credential SET invitation_digest=NULL,invitation_until=NULL,factor=NULL,last_step=NULL WHERE account_id=?',
        [account.account_id]);
    }
    await log(account.account_id);
    return { done: true };
  });
}

async function activeScanner(db: PoolConnection | Pool, config: AssociationConfig, session: string | undefined, rights: Rights | undefined) {
  const account = await requireSession(db, session);
  if (account.role !== 'scanner') throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
  if (!hasFeature(rights, 'ED-024')) throw new RequestError(409, 'LICENCE_MUTATIONS_UNAVAILABLE');
  const [rows] = await db.execute<Scanner[]>(
    `SELECT s.account_id,s.primary_slot,s.revoked_at FROM scanner_account s JOIN organisation o ON o.id=s.organisation_id
      WHERE s.account_id=? AND o.installation_id=? AND s.revoked_at IS NULL`, [account.id, config.installationId]);
  const scanner = rows[0];
  if (!scanner) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
  if (rights?.edition !== 'pro' && scanner.primary_slot !== 1) throw unavailable();
  return scanner;
}

export async function scannerDesk(pool: Pool, config: AssociationConfig, session?: string) {
  return activeScanner(pool, config, session, (await installedEdition(pool, config)).rights);
}

export async function scannerVerify(pool: Pool, config: AssociationConfig, session: string | undefined, input: unknown) {
  const parsed = z.strictObject({ code: z.string().trim().max(100) }).safeParse(input);
  if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
  const account = await requireSession(pool, session);
  if (account.role !== 'scanner') throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
  return transaction(pool, async (db) => {
    const context = await requireMutationContext(db, config);
    await activeScanner(db, config, session, context);
    // Same minimal verification read model: no individual dossier, no attendance or access decision.
    return inspectCard(db, config, parsed.data.code);
  });
}
