import { randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { individualActor, requireGrant, sqlTime } from '../identity/access.ts';
import { hasFeature, installedEdition, journalIdentity, requireMutationContext, requireSecurityContext } from '../identity/context.ts';
import { issueInvitation } from '../identity/enrol.ts';
import { requireSession } from '../session.ts';
import { verifyAndJournal } from './service.ts';

const id = z.uuid();
const period = { startsAt: z.iso.datetime().optional(), endsAt: z.iso.datetime().optional() };
function periodValues({startsAt,endsAt}: {startsAt?: string | undefined; endsAt?: string | undefined}) {
  const from = startsAt ? sqlTime(startsAt) : null;
  const until = endsAt ? sqlTime(endsAt) : null;
  if (from && from < '1000-' || until && until < '1000-' || from && until && from >= until) {
    throw new RequestError(422,'INVALID_DATE_RANGE');
  }
  return [from,until] as const;
}
const inputs = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('create'), name: z.string().trim().min(1).max(120), email: z.email().max(254), ...period }),
  z.strictObject({ action: z.literal('period'), account: id, ...period }),
  z.strictObject({ action: z.literal('primary'), account: id }),
  z.strictObject({ action: z.literal('reinvite'), account: id }),
  z.strictObject({ action: z.literal('revoke'), account: id }),
  z.strictObject({ action: z.literal('identify'), account: id, enabled: z.enum(['yes','no']) }),
  z.strictObject({ action: z.literal('scope.add'), account: id, kind: scannerKind, target: id, ...period }),
  z.strictObject({ action: z.literal('scope.remove'), account: id, kind: scannerKind, target: id }),

]);
const unavailable = () => new RequestError(409, 'SCAN_ACCOUNT_LIMIT');
import { activeScanner, currentPeriod, scannerKind } from './scanner-auth.ts';
import type { Scanner, ScannerKind, ScannerPeriod } from './scanner-auth.ts';
import { operateProCard } from './pro.ts';
async function administrator(db: PoolConnection | Pool, session?: string) {
  const actor = await individualActor(db, session);
  await requireGrant(db, actor.personId, 'membership.manage');
  await requireGrant(db, actor.personId, 'access.delegate');
  return actor;
}
export async function scannerRegister(pool: Pool, config: AssociationConfig, session?: string, search = '') {
  const actor = await administrator(pool, session);
  const { rights } = await installedEdition(pool, config);
  const [rows] = await pool.execute<(Scanner & { display_name: string; email: string; enabled: number })[]>(
    `SELECT s.account_id,s.primary_slot,s.revoked_at,s.identification_enabled,s.valid_from,s.valid_until,a.display_name,a.email,a.enabled
      FROM scanner_account s JOIN account a ON a.id=s.account_id JOIN organisation o ON o.id=s.organisation_id
      WHERE o.installation_id=? ORDER BY s.revoked_at IS NOT NULL,a.display_name,a.id`, [config.installationId]);
  const [scopes] = await pool.execute<(RowDataPacket & ScannerPeriod & { account_id: string; kind: ScannerKind; target_id: string })[]>(
    `SELECT x.account_id,x.kind,x.target_id,x.valid_from,x.valid_until FROM scanner_scope x JOIN scanner_account s ON s.account_id=x.account_id
      JOIN organisation o ON o.id=s.organisation_id WHERE o.installation_id=? AND x.revoked_at IS NULL ORDER BY x.kind,x.target_id`,
    [config.installationId]);
  const {choices, limited} = rights?.edition === 'pro' ? await scopeChoices(pool, config, actor.personId,search) : {choices:[],limited:false};
  return { rows, scopes, choices, limited, search, pro: rights?.edition === 'pro', available: hasFeature(rights, 'ED-024'),
    primary: rows.some((row) => row.primary_slot === 1 && !row.revoked_at) };
}

export async function operateScanner(pool: Pool, config: AssociationConfig, session: string | undefined, input: unknown) {
  const parsed = inputs.safeParse(input);
  if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
  const command = parsed.data;
  return transaction(pool, async (db) => {
    // The common installation lock serializes quota changes and licence transitions.
    const context = (command.action === 'revoke' || command.action === 'scope.remove') ? await requireSecurityContext(db, config) : await requireMutationContext(db, config);
    const pro = 'edition' in context && context.edition === 'pro';
    const actor = await administrator(db, session);
    const log = (subject: string) => journalIdentity(db, context,
      { actor: actor.accountId, action: 'scanner.' + command.action, subject });
    const [selected] = await db.execute<Scanner[]>(
      'SELECT account_id,primary_slot,revoked_at FROM scanner_account WHERE organisation_id=? AND primary_slot=1 FOR UPDATE',
      [context.organisationId]);
    if (command.action === 'create') {
      if (!pro && selected.length) throw unavailable();
      const [from,until] = periodValues(command);
      const email = command.email.toLowerCase();
      const [existing] = await db.execute<RowDataPacket[]>('SELECT id FROM account WHERE email=? FOR UPDATE', [email]);
      if (existing.length) throw new RequestError(409, 'ACCOUNT_EXISTS');
      const accountId = randomUUID();
      await db.execute(
        "INSERT INTO account (id,installation_id,display_name,email,password_hash,role,enabled) VALUES (?,?,?,?,'pending-enrolment','scanner',0)",
        [accountId, config.installationId, command.name, email]);
      await db.execute('INSERT INTO scanner_account (account_id,organisation_id,primary_slot,valid_from,valid_until) VALUES (?,?,?,?,?)',
        [accountId, context.organisationId, selected.length ? null : 1,from,until]);
      const result = await issueInvitation(db, { accountId, scanner: true });
      await journalIdentity(db,context,{actor:actor.accountId,action:'scanner.create',subject:accountId,reference:JSON.stringify([from,until])});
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
    } else if (command.action === 'period') {
      const [from,until] = periodValues(command);
      await db.execute('UPDATE scanner_account SET valid_from=?,valid_until=? WHERE account_id=?',[from,until,account.account_id]);
      await journalIdentity(db,context,{actor:actor.accountId,action:'scanner.period',subject:account.account_id,reference:JSON.stringify([from,until])});
      return {done:true};
    } else if (command.action === 'identify') {
      if (!pro) throw new RequestError(409,'PRO_FEATURE_REQUIRED');
      await db.execute('UPDATE scanner_account SET identification_enabled=? WHERE account_id=?',
        [command.enabled === 'yes',account.account_id]);
    } else if (command.action === 'scope.add') {
      if (!pro) throw new RequestError(409,'PRO_FEATURE_REQUIRED');
      await requireGrant(db,actor.personId,scopePermission[command.kind]);
      await validateScope(db,context.organisationId,command.kind,command.target);
      const [from,until] = periodValues(command);
      await db.execute(`INSERT INTO scanner_scope (account_id,kind,target_id,created_by,valid_from,valid_until)
        VALUES (?,?,?,?,?,?) ON DUPLICATE KEY UPDATE revoked_at=NULL,created_by=VALUES(created_by),created_at=UTC_TIMESTAMP(3),valid_from=VALUES(valid_from),valid_until=VALUES(valid_until)`,
        [account.account_id,command.kind,command.target,actor.accountId,from,until]);
      await journalIdentity(db,context,{ actor: actor.accountId, action:'scanner.scope.add', subject:account.account_id, reference:JSON.stringify([command.kind,command.target,from,until]) });
      return {done:true};
    } else if (command.action === 'scope.remove') {
      const [changed] = await db.execute<ResultSetHeader>(
        'UPDATE scanner_scope SET revoked_at=UTC_TIMESTAMP(3) WHERE account_id=? AND kind=? AND target_id=? AND revoked_at IS NULL',
        [account.account_id,command.kind,command.target]);
      if (!changed.affectedRows) throw new RequestError(404,'NOT_FOUND');
      await journalIdentity(db,context,{ actor: actor.accountId, action:'scanner.scope.remove', subject:account.account_id, reference:command.kind+':'+command.target });
      return {done:true};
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

export async function scannerDesk(pool: Pool, config: AssociationConfig, session?: string) {
  const {rights} = await installedEdition(pool,config);
  const scanner = await activeScanner(pool,config,session,rights);
  const scopes = rights?.edition === 'pro' ? await visibleScopes(pool,scanner.account_id) : [];
  return { identify: rights?.edition !== 'pro' || Boolean(scanner.identification_enabled), scopes };

}

export async function scannerVerify(pool: Pool, config: AssociationConfig, session: string | undefined, input: unknown) {
  const parsed = z.strictObject({ code: z.string().trim().max(100) }).safeParse(input);
  if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
  const account = await requireSession(pool, session);
  if (account.role !== 'scanner') throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
  return transaction(pool, async (db) => {
    const context = await requireMutationContext(db, config);
    const scanner = await activeScanner(db, config, session, context);
    if (context.edition === 'pro' && !scanner.identification_enabled) throw new RequestError(403,'IDENTITY_ACCESS_DENIED');
    // Same minimal verification read model: no individual dossier, no attendance or access decision.
    return verifyAndJournal(db,config,context,scanner.account_id,'dedicated',parsed.data.code);
  });
}

const scopePermission = { access:'cards.access.manage', session:'activities.manage', event:'registration.decide' } as const;
const scopeSource = {
  access: { query: 'SELECT p.id,CONCAT(p.zone,\' · \',p.label) AS label,CONCAT(p.zone,\' · \',p.label) AS label_ar FROM card_access_point p WHERE p.organisation_id=? AND p.disabled_at IS NULL', id:'p.id' },
  session: { query: `SELECT x.id,CONCAT(g.label,' · ',DATE_FORMAT(x.starts_at+INTERVAL 1 HOUR,'%Y-%m-%d %H:%i')) AS label,CONCAT(g.label,' · ',DATE_FORMAT(x.starts_at+INTERVAL 1 HOUR,'%Y-%m-%d %H:%i')) AS label_ar
    FROM activity_session x JOIN activity_group g ON g.id=x.group_id JOIN activity_section s ON s.id=g.section_id
    WHERE s.organisation_id=? AND x.cancelled_at IS NULL`, id:'x.id' },
  event: { query: "SELECT o.id,o.title_fr AS label,o.title_ar AS label_ar FROM activity_offer o WHERE o.organisation_id=? AND o.kind<>'membership' AND (o.state<>'closed' OR EXISTS(SELECT 1 FROM ticket_policy b WHERE b.offer_id=o.id AND b.cancelled_at IS NULL))", id:'o.id' },
} as const;
type Choice = { kind: ScannerKind; id: string; label: string; labelAr: string };
async function validateScope(db: PoolConnection, organisation: string, kind: ScannerKind, target: string) {
  const source = scopeSource[kind];
  const [rows] = await db.execute<RowDataPacket[]>(source.query+' AND '+source.id+'=?',[organisation,target]);
  if (!rows.length) throw new RequestError(404,'NOT_FOUND');
}
async function scopeChoices(pool: Pool, config: AssociationConfig, person: string, search: string) {
  const [org] = await pool.execute<(RowDataPacket & {id:string})[]>('SELECT id FROM organisation WHERE installation_id=?',[config.installationId]);
  if (!org[0]) return {choices:[],limited:false};
  const result: Choice[] = [];
  let limited = false;
  for (const kind of scannerKind.options) {
    try { await requireGrant(pool,person,scopePermission[kind]); }
    catch (error) { if (error instanceof RequestError && error.status === 403) continue; throw error; }
    const [rows] = await pool.execute<(RowDataPacket & {id:string;label:string;label_ar:string})[]>('SELECT * FROM ('+scopeSource[kind].query+') AS target_choices WHERE (?=\'\' OR LOCATE(?,label)>0 OR LOCATE(?,label_ar)>0 OR id=?) ORDER BY label,id LIMIT 101',
      [org[0].id,search,search,search,search]);
    limited ||= rows.length > 100;
    result.push(...rows.slice(0,100).map(({id,label,label_ar})=>({kind,id,label,labelAr:label_ar})));
  }
  return {choices:result,limited};
}
async function visibleScopes(pool: Pool, account: string) {
  const [org] = await pool.execute<(RowDataPacket & {organisation_id:string})[]>('SELECT organisation_id FROM scanner_account WHERE account_id=?',[account]);
  if (!org[0]) return [];
  const result: Choice[] = [];
  for (const kind of scannerKind.options) {
    const source = scopeSource[kind];
    const [rows] = await pool.execute<(RowDataPacket & {id:string;label:string;label_ar:string})[]>(
      source.query+' AND '+source.id+' IN (SELECT x.target_id FROM scanner_scope x WHERE x.account_id=? AND x.kind=? AND x.revoked_at IS NULL AND '+currentPeriod('x')+')',
      [org[0].organisation_id,account,kind]);
    result.push(...rows.map(({id,label,label_ar})=>({kind,id,label,labelAr:label_ar})));
  }
  return result;
}

export async function scannerAdvanced(pool: Pool, config: AssociationConfig, session: string | undefined, input: unknown) {
  const parsed = z.strictObject({ scope: z.string().regex(/^(access|session|event):[0-9a-f-]{36}$/i), code:z.string().trim().max(100) }).safeParse(input);
  if (!parsed.success) throw new RequestError(422,'INVALID_INPUT');
  const [kind,target] = parsed.data.scope.split(':');
  if (!scannerKind.safeParse(kind).success || !id.safeParse(target).success) throw new RequestError(422,'INVALID_INPUT');
  const code = parsed.data.code;
  return operateProCard(pool, config, session, kind === 'access' ? {action:'access.scan',point:target,code}
    : {action:kind === 'session' ? 'scan-session' : 'admit-event',target,code}, true);
}
