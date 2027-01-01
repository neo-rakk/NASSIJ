import { randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { assessLicence, licenceServesNature } from './licensing.ts';
import { publisherCheckpoint } from './publisher.ts';
import { transaction } from '../../../packages/shared/src/database.ts';
import { RequestError, secretMatches } from '../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from './config.ts';
import { hashPassword } from './session.ts';
import { civilToday, installationInput, listProfiles, validatePolicy } from './profile.ts';
import type { Nature } from '../../../packages/contracts/src/editions.ts';
import { issueInvitation } from './identity/enrol.ts';

type Config = AssociationConfig;
type Installation = RowDataPacket & { id: string; mode: Config['mode']; licence_id: string; licence_token: string };

export async function bindInstallationMode(db: PoolConnection, mode: Config['mode']) {
  await db.query('SELECT singleton FROM installation_guard WHERE singleton=1 FOR UPDATE');
  await db.execute('INSERT IGNORE INTO association_environment VALUES (1,?)', [mode]);
  const [environment] = await db.query<(RowDataPacket & { mode: string })[]>(
    'SELECT mode FROM association_environment WHERE singleton=1',
  );
  if (environment[0]?.mode !== mode) throw new Error('INSTALLATION_MODE_MISMATCH');
}

export async function installed(pool: Pool) {
  const [rows] = await pool.query<Installation[]>('SELECT id, mode, licence_id, licence_token FROM installation WHERE singleton=1');
  return rows[0];
}

const installationDetails = installationInput.omit({ licence: true });
const guidedInvitation = { signed: installationInput.omit({ password: true }),
  withKey: installationDetails.omit({ password: true }) };

export async function setup(pool: Pool, config: Config, secret: string | undefined, input: unknown,
  { obtainLicence, initialMfa = false }: { obtainLicence?: (nature: Nature) => Promise<string>; initialMfa?: boolean } = {}) {
  if (!secretMatches(secret, config.setupSecret)) throw new RequestError(403, 'SETUP_ACCESS_DENIED');
  if (await installed(pool)) throw new RequestError(409, 'ALREADY_INSTALLED');
  const schema = initialMfa ? (obtainLicence ? guidedInvitation.withKey : guidedInvitation.signed)
    : (obtainLicence ? installationDetails : installationInput);
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new RequestError(422, 'INVALID_INSTALLATION');
  const data = parsed.data;
  const providedLicence = 'licence' in data && typeof data.licence === 'string' ? data.licence : undefined;
  if (!obtainLicence) {
    const result = await assessLicence(providedLicence, config);
    if ((result.state !== 'valid' && result.state !== 'expiring') ||
      result.claims.version === 2 && result.claims.change?.kind === 'renewal') throw new RequestError(422, 'LICENCE_INVALID');
  }
  const today = civilToday();
  const passwordHash = 'password' in data && typeof data.password === 'string' ? await hashPassword(data.password) : 'pending-enrolment';
  const organisationId = randomUUID();
  const accountId = randomUUID();

  return transaction(pool, async (db) => {
    await db.query('SELECT singleton FROM installation_guard WHERE singleton=1 FOR UPDATE');
    const [existing] = await db.query<RowDataPacket[]>('SELECT singleton FROM installation WHERE singleton=1 FOR UPDATE');
    if (existing.length) throw new RequestError(409, 'ALREADY_INSTALLED');
    if (config.mode === 'production') {
      await publisherCheckpoint(db, 'nassij-licence-trust-v1', config.trust, false);
      await publisherCheckpoint(db, 'nassij-regulatory-v1', config.publication, false);
    }
    const profile = (await listProfiles(db, today, config.mode, config.publication)).find((row) => row.code === data.profile);
    if (!profile) throw new RequestError(422, 'PROFILE_UNQUALIFIED');
    validatePolicy(profile, data, today);
    const takeover = data.takeover;
    if (takeover && (takeover.operatingFrom > today || takeover.foundedOn > takeover.operatingFrom ||
      (takeover.approvedOn ?? today) > today)) throw new RequestError(422, 'INVALID_DATE_RANGE');
    const licenceToken = obtainLicence ? await obtainLicence(profile.nature) : providedLicence;
    const currentLicence = await assessLicence(licenceToken, config);
    if (!licenceToken || currentLicence.state !== 'valid' && currentLicence.state !== 'expiring') {
      throw new RequestError(422, 'LICENCE_INVALID');
    }
    const licence = currentLicence.claims;
    if (licence.version === 2 && licence.change?.kind === 'renewal') throw new RequestError(422, 'LICENCE_INVALID');
    if (!licenceServesNature(licence, profile.nature)) {
      throw new RequestError(422, 'LICENCE_EDITION_INCOMPATIBLE');
    }
    await db.execute('INSERT INTO installation (singleton,id,mode,licence_id,licence_token) VALUES (1,?,?,?,?)',
      [config.installationId, config.mode, licence.jti, licenceToken]);
    await db.execute(
      `INSERT INTO organisation (id,installation_id,profile_code,profile_version,statutory_object,object_category,territory)
       VALUES (?,?,?,?,?,?,?)`,
      [organisationId, config.installationId, profile.code, profile.version, data.statutoryObject, data.purpose, data.territory],
    );
    await db.execute('INSERT INTO administrative_identity VALUES (?,?,?,?,?)',
      [organisationId, data.legalName, data.seat, data.registration ?? null, data.approval ?? null]);
    await db.execute('INSERT INTO takeover (organisation_id,mode,founded_on,approved_on,operating_from) VALUES (?,?,?,?,?)',
      [organisationId, takeover ? 'existing' : 'new', takeover?.foundedOn ?? null, takeover?.approvedOn ?? null,
        takeover?.operatingFrom ?? today]);
    if (!data.preparing) {
      await db.execute('INSERT INTO statutes_version VALUES (?,1,?,?)',
        [organisationId, data.statutes!, data.statutesDate!]);
    }
    await db.execute('INSERT INTO organisation_configuration VALUES (?,?,?)',
      [organisationId, data.accent, JSON.stringify(data.disciplines)]);
    const transfer = licence.version === 2 && licence.change?.kind === 'transfer' ? licence.change : undefined;
    await db.execute('INSERT INTO licence_history (id,installation_id,replaces_id,action) VALUES (?,?,?,?)',
      [licence.jti, config.installationId, transfer?.previousLicenceId ?? null, transfer ? 'transferred-in' : 'activated']);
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
    if (data.preparing) {
      await db.execute('INSERT INTO audit_event (account_id,action) VALUES (?,?)', [accountId, 'installation.preparatory']);
    }
    if (initialMfa) {
      await db.execute('INSERT INTO audit_event (account_id,action) VALUES (?,?)', [accountId, 'installation.mfa-pending']);
      return issueInvitation(db, { accountId, technical: true });
    }
  });
}
