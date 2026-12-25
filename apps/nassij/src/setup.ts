import { randomUUID } from 'node:crypto';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { verifyLicence } from '../../../packages/contracts/src/licence-v1.ts';
import { transaction } from '../../../packages/shared/src/database.ts';
import { RequestError, secretMatches } from '../../../packages/shared/src/runtime.ts';
import type { associationConfig } from './config.ts';
import { hashPassword } from './session.ts';
import { civilToday, installationInput, listProfiles, validatePolicy } from './profile.ts';

type Config = Awaited<ReturnType<typeof associationConfig>>;
type Installation = RowDataPacket & { id: string; mode: Config['mode']; licence_token: string };

export async function installed(pool: Pool) {
  const [rows] = await pool.query<Installation[]>('SELECT id, mode, licence_token FROM installation WHERE singleton=1');
  return rows[0];
}

export async function setup(pool: Pool, config: Config, secret: string | undefined, input: unknown) {
  if (!secretMatches(secret, config.setupSecret)) throw new RequestError(403, 'SETUP_ACCESS_DENIED');
  if (await installed(pool)) throw new RequestError(409, 'ALREADY_INSTALLED');
  const parsed = installationInput.safeParse(input);
  if (!parsed.success) throw new RequestError(422, 'INVALID_INSTALLATION');
  const data = parsed.data;
  const today = civilToday();
  const licence = await verifyLicence(data.licence, config.installationId, config.mode, config.keys)
    .catch(() => { throw new RequestError(422, 'LICENCE_INVALID'); });
  const passwordHash = await hashPassword(data.password);
  const organisationId = randomUUID();
  const accountId = randomUUID();

  await transaction(pool, async (db) => {
    await db.query('SELECT singleton FROM installation_guard WHERE singleton=1 FOR UPDATE');
    const [existing] = await db.query<RowDataPacket[]>('SELECT singleton FROM installation WHERE singleton=1 FOR UPDATE');
    if (existing.length) throw new RequestError(409, 'ALREADY_INSTALLED');
    const profile = (await listProfiles(db, today, config.mode)).find((row) => row.code === data.profile);
    if (!profile) throw new RequestError(422, 'PROFILE_UNQUALIFIED');
    validatePolicy(profile, data, licence.capabilities, today);
    await db.execute('INSERT INTO installation (singleton,id,mode,licence_id,licence_token) VALUES (1,?,?,?,?)',
      [config.installationId, config.mode, licence.jti, data.licence]);
    await db.execute(
      `INSERT INTO organisation (id,installation_id,profile_code,profile_version,statutory_object,object_category,territory)
       VALUES (?,?,?,?,?,?,?)`,
      [organisationId, config.installationId, profile.code, profile.version, data.statutoryObject, data.purpose, data.territory],
    );
    await db.execute('INSERT INTO administrative_identity VALUES (?,?,?,?,?)',
      [organisationId, data.legalName, data.seat, data.registration, data.approval ?? null]);
    await db.execute('INSERT INTO statutes_version VALUES (?,1,?,?)', [organisationId, data.statutes, data.statutesDate]);
    await db.execute('INSERT INTO organisation_configuration VALUES (?,?,?)',
      [organisationId, data.accent, JSON.stringify(data.disciplines)]);
    for (const capability of profile.policy.capabilities) {
      await db.execute('INSERT INTO capability_activation VALUES (?,?,?)',
        [organisationId, capability, data.capabilities.includes(capability)]);
    }
    for (const [kind, period] of [['season', data.season], ['fiscal-year', data.fiscalYear]] as const) {
      if (period) {
        await db.execute('INSERT INTO organisation_period VALUES (?,?,?,?,?)',
          [randomUUID(), organisationId, kind, period.start, period.end]);
      }
    }
    await db.execute('INSERT INTO account (id,installation_id,display_name,email,password_hash,role) VALUES (?,?,?,?,?,?)',
      [accountId, config.installationId, data.administrator, data.email, passwordHash, 'technical-admin']);
    await db.execute('INSERT INTO audit_event (account_id, action) VALUES (?,?)',
      [accountId, 'installation.completed']);
  });
}
