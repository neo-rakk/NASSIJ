import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { transaction } from '../../../packages/shared/src/database.ts';
import { RequestError } from '../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from './config.ts';
import { readLease } from '../../../packages/contracts/src/licence-v3.ts';
import { assessLicence, editorKeys, licenceServesNature } from './licensing.ts';
import type { Verified } from './licensing.ts';
import type { Nature } from '../../../packages/contracts/src/editions.ts';
import { publisherCheckpoint } from './publisher.ts';
import { requireTechnicalAdmin } from './session.ts';

const renewalInput = z.strictObject({ licence: z.string().min(1).max(6000) });

export async function renewLicence(pool: Pool, config: AssociationConfig, token: string | undefined, input: unknown) {
  const parsed = renewalInput.safeParse(input);
  if (!parsed.success) throw new RequestError(422, 'LICENCE_INVALID');
  await transaction(pool, async (db) => {
    const actor = await requireTechnicalAdmin(db, token, Boolean(config.identityKey));
    await db.query('SELECT singleton FROM installation_guard WHERE singleton=1 FOR UPDATE');
    if (config.mode === 'production') await publisherCheckpoint(db, 'nassij-licence-trust-v1', config.trust, false);
    const [rows] = await db.query<(RowDataPacket & Current)[]>(
      'SELECT licence_id,licence_token,released_at FROM installation WHERE singleton=1 FOR UPDATE',
    );
    const result = await assessLicence(parsed.data.licence, config);
    if (result.state !== 'valid' && result.state !== 'expiring') throw new RequestError(422, 'LICENCE_INVALID');
    await applyLicence(db, config, parsed.data.licence, result.claims, rows[0]!);
    await db.execute('INSERT INTO audit_event (account_id,action) VALUES (?,?)', [actor, 'licence.renewed']);
  });
}

type Current = { licence_id: string; licence_token: string; released_at?: string | null };

async function heldLease(token: string, config: AssociationConfig) {
  return readLease(token, config.installationId, config.mode, editorKeys(config)).catch(() => undefined);
}

// A version 2 renewal names the licence it replaces. A lease follows its title: never older, never a silent downgrade.
async function assertSuccessor(config: AssociationConfig, claims: Verified, current: Current) {
  if (claims.version === 2) {
    if (claims.change?.kind === 'renewal' && claims.change.previousLicenceId === current.licence_id) return;
  } else if (claims.version === 3) {
    // Read without the domain and key binding: after a move the lease in place no longer matches the instance.
    const held = await heldLease(current.licence_token, config);
    // Another title of the same holder is applied on purpose, so Pro may give way to Essentiel (D-111). The same
    // title never comes back older, nor with a lesser edition.
    if (!held || held.holderId === claims.holderId && (held.holderNature === undefined || claims.holderNature !== undefined) &&
      claims.iat >= held.iat && (held.titleId !== claims.titleId ||
      claims.generation >= held.generation && !(held.edition === 'pro' && claims.edition !== 'pro'))) return;
  }
  throw new RequestError(409, 'LICENCE_RENEWAL_CONFLICT');
}

export async function applyLicence(
  db: PoolConnection, config: AssociationConfig, token: string, claims: Verified, current: Current,
) {
  await assertSuccessor(config, claims, current);
  // A withdrawn instance is reopened only by a lease signed after the withdrawal.
  const stopped = current.released_at ? Math.floor(Date.parse(current.released_at.replace(' ', 'T') + 'Z') / 1000) : 0;
  if (claims.iat < stopped) throw new RequestError(409, 'LICENCE_RENEWAL_CONFLICT');
  const [nature] = await db.query<(RowDataPacket & { nature: Nature })[]>(
    'SELECT p.nature FROM organisation o JOIN regulatory_profile p ON p.code=o.profile_code');
  if (!licenceServesNature(claims, nature[0]!.nature)) throw new RequestError(409, 'LICENCE_EDITION_INCOMPATIBLE');
  const [applied] = await db.execute<RowDataPacket[]>('SELECT id FROM licence_history WHERE id=?', [claims.jti]);
  if (applied.length) throw new RequestError(409, 'LICENCE_RENEWAL_CONFLICT');
  await db.execute('INSERT INTO licence_history (id,installation_id,replaces_id,action) VALUES (?,?,?,?)',
    [claims.jti, config.installationId, current.licence_id, 'renewed']);
  await db.execute('UPDATE installation SET licence_id=?,licence_token=?,released_at=NULL WHERE singleton=1',
    [claims.jti, token]);
}

export async function collectBaseRecords(db: PoolConnection) {
  const [installation] = await db.query<RowDataPacket[]>('SELECT id,mode,installed_at FROM installation WHERE singleton=1');
  const [organisations] = await db.query<RowDataPacket[]>(
    `SELECT o.id, o.profile_code, o.profile_version, o.statutory_object, o.object_category, o.territory,
      a.legal_name, a.seat, a.registration_ref, a.approval_ref, c.accent, c.disciplines
     FROM organisation o JOIN administrative_identity a ON a.organisation_id=o.id
     JOIN organisation_configuration c ON c.organisation_id=o.id`,
  );
  const [context] = await db.query<RowDataPacket[]>(
    `SELECT v.profile_code,v.version,v.qualification,v.effective_from,v.effective_until,v.evidence,
      v.policy,s.snapshot AS publisher_snapshot
      FROM organisation o JOIN profile_version v ON v.profile_code=o.profile_code AND v.version=o.profile_version
      LEFT JOIN regulatory_snapshot s ON s.profile_code=v.profile_code AND s.profile_version=v.version`,
  );
  const [rules] = await db.query<RowDataPacket[]>(
    `SELECT r.rule_code,r.verification,r.provision,s.citation,s.official_url
      FROM organisation o JOIN profile_rule r ON r.profile_code=o.profile_code AND r.profile_version=o.profile_version
      JOIN legal_source s ON s.code=r.source_code ORDER BY r.rule_code`,
  );
  const [statutes] = await db.query<RowDataPacket[]>('SELECT version,reference,effective_from FROM statutes_version ORDER BY version');
  const [periods] = await db.query<RowDataPacket[]>('SELECT kind,starts_on,ends_on FROM organisation_period ORDER BY starts_on,kind');
  const [licences] = await db.query<RowDataPacket[]>('SELECT id,replaces_id,action,recorded_at FROM licence_history ORDER BY recorded_at,id');
  const [audit] = await db.query<RowDataPacket[]>('SELECT id,action,occurred_at FROM audit_event ORDER BY id');
  const json = (value: unknown) => typeof value === 'string' ? JSON.parse(value) as unknown : value;
  return {
    version: 1, installation: installation[0],
    organisations: organisations.map((row) => ({ ...row, disciplines: json(row.disciplines) })),
    context: context.map((row) => ({ ...row, policy: json(row.policy), publisher_snapshot: json(row.publisher_snapshot) })),
    rules, statutes, periods, licences, audit,
  };
}

export async function exportRecords(pool: Pool, token: string | undefined, requireFactor = false) {
  return transaction(pool, async (db) => {
    const actor = await requireTechnicalAdmin(db, token, requireFactor);
    await db.execute('INSERT INTO audit_event (account_id,action) VALUES (?,?)', [actor, 'export.created']);
    return collectBaseRecords(db);
  });
}
