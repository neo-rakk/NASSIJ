import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { transaction } from '../../../packages/shared/src/database.ts';
import { RequestError } from '../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from './config.ts';
import { assessLicence } from './licensing.ts';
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
    const [rows] = await db.query<(RowDataPacket & { licence_id: string })[]>(
      'SELECT licence_id FROM installation WHERE singleton=1 FOR UPDATE',
    );
    const result = await assessLicence(parsed.data.licence, config);
    if (result.state !== 'valid' && result.state !== 'expiring') throw new RequestError(422, 'LICENCE_INVALID');
    const claims = result.claims;
    if (claims.version !== 2 || claims.change?.kind !== 'renewal' ||
      claims.change.previousLicenceId !== rows[0]?.licence_id) throw new RequestError(409, 'LICENCE_RENEWAL_CONFLICT');
    const [applied] = await db.execute<RowDataPacket[]>('SELECT id FROM licence_history WHERE id=?', [claims.jti]);
    if (applied.length) throw new RequestError(409, 'LICENCE_RENEWAL_CONFLICT');
    await db.execute('INSERT INTO licence_history (id,installation_id,replaces_id,action) VALUES (?,?,?,?)',
      [claims.jti, config.installationId, claims.change.previousLicenceId, 'renewed']);
    await db.execute('UPDATE installation SET licence_id=?,licence_token=? WHERE singleton=1',
      [claims.jti, parsed.data.licence]);
    await db.execute('INSERT INTO audit_event (account_id,action) VALUES (?,?)', [actor, 'licence.renewed']);
  });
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
