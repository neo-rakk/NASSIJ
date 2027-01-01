import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig, SecuritySettings } from '../config.ts';
import { assessLicence, editionOf, licenceServesNature } from '../licensing.ts';
import { featureAvailable } from '../../../../packages/contracts/src/editions.ts';
import type { Edition, FeatureId, Nature } from '../../../../packages/contracts/src/editions.ts';
import { civilToday, listProfiles } from '../profile.ts';
import { publisherCheckpoint } from '../publisher.ts';

export type Context = {
  organisationId: string;
  profile: string;
  version: number;
  sequence?: number;
};

async function lockedInstallation(db: PoolConnection, config: SecuritySettings) {
  await db.query('SELECT singleton FROM installation_guard WHERE singleton=1 FOR UPDATE');
  const [rows] = await db.query<(RowDataPacket & {
    organisation_id: string; profile_code: string; profile_version: number;
    installation_id: string; mode: string; licence_token: string; released_at: string | null; seen_at: string | null; preparatory: number;
  })[]>(`SELECT o.id AS organisation_id,o.profile_code,o.profile_version,
      i.id AS installation_id,i.mode,i.licence_token,i.released_at,i.seen_at,
       a.registration_ref IS NULL AS preparatory
     FROM organisation o JOIN installation i ON i.id=o.installation_id
     JOIN administrative_identity a ON a.organisation_id=o.id FOR UPDATE`);
  const organisation = rows[0];
  if (!organisation || organisation.installation_id !== config.installationId || organisation.mode !== config.mode) {
    throw new RequestError(409, 'INSTALLATION_REQUIRED');
  }
  return organisation;
}

export async function requireSecurityContext(db: PoolConnection, config: SecuritySettings): Promise<Context> {
  const organisation = await lockedInstallation(db, config);
  const [registry] = await db.query<(RowDataPacket & { sequence: number })[]>(
    "SELECT sequence FROM publisher_checkpoint WHERE purpose='nassij-regulatory-v1'",
  );
  return { organisationId: organisation.organisation_id, profile: organisation.profile_code,
    version: organisation.profile_version, sequence: registry[0]?.sequence };
}

// The single server-side gate of EDITIONS-001: an operation of class P or S names its function here.
export type Rights = { edition: Edition; nature: Nature };
// Local, read-only summary. The transaction guard remains authoritative for mutations.
export async function installedEdition(db: Pool | PoolConnection, config: AssociationConfig) {
  const [rows] = await db.execute<(RowDataPacket & {
    licence_token: string; released_at: string | null; nature: Nature; profile_code: string; profile_version: number;
  })[]>(`SELECT i.licence_token,i.released_at,p.nature,o.profile_code,o.profile_version FROM installation i
    JOIN organisation o ON o.installation_id=i.id JOIN regulatory_profile p ON p.code=o.profile_code
    WHERE i.id=? AND i.mode=?`, [config.installationId, config.mode]);
  const installed = rows[0];
  const licence = await assessLicence(installed?.licence_token, config);
  const claims = 'claims' in licence ? licence.claims : undefined;
  const edition = claims ? editionOf(claims) : undefined;
  const state = installed?.released_at ? 'released' : licence.state;
  const profile = edition && installed && (state === 'valid' || state === 'expiring')
    ? (await listProfiles(db, civilToday(), config.mode, config.publication))
      .find((candidate) => candidate.code === installed.profile_code && candidate.version === installed.profile_version &&
        candidate.available)
    : undefined;
  const rights = edition && claims && profile && licenceServesNature(claims, profile.nature) ? { edition, nature: profile.nature } : undefined;
  return { edition, state, rights, nature: installed?.nature,
    expiresAt: 'claims' in licence && licence.claims ? licence.claims.exp : undefined };
}

export function hasFeature(rights: Rights | undefined, feature: FeatureId) {
  return Boolean(rights && featureAvailable(feature, rights.edition, rights.nature));
}

// Fail closed: a context obtained without the licence carries no right to any optional function.
export function requireFeature({ edition, nature }: Partial<Rights>, feature: FeatureId) {
  if (!edition || !nature || !featureAvailable(feature, edition, nature)) throw new RequestError(409, featureAvailable(feature, 'pro', 'association') && !featureAvailable(feature, 'essentiel', 'association') ? 'PRO_FEATURE_REQUIRED' : 'PROFILE_ACTIVITY_FORBIDDEN');
}

// A structure in constitution is refused every mutation except the few that name themselves `preparatory`.
export async function requireMutationContext(db: PoolConnection, config: AssociationConfig,
  { preparatory = false }: { preparatory?: boolean } = {}): Promise<Context & Rights> {
  const organisation = await lockedInstallation(db, config);
  if (config.mode === 'production') {
    try {
      await publisherCheckpoint(db, 'nassij-licence-trust-v1', config.trust, false);
      await publisherCheckpoint(db, 'nassij-regulatory-v1', config.publication, false);
    } catch (error) {
      if (error instanceof Error && ['EDITOR_RELEASE_NOT_CURRENT', 'EDITOR_RELEASE_ROLLBACK'].includes(error.message)) {
        throw new RequestError(409, 'REGULATORY_CONTEXT_STALE');
      }
      throw error;
    }
  }
  const profile = (await listProfiles(db, civilToday(), config.mode, config.publication))
    .find((candidate) => candidate.code === organisation.profile_code);
  if (!profile?.available || profile.version !== organisation.profile_version) {
    throw new RequestError(409, 'REGULATORY_CONTEXT_STALE');
  }
  const licence = await assessLicence(organisation.licence_token, config);
  if (organisation.released_at || licence.state !== 'valid' && licence.state !== 'expiring') {
    throw new RequestError(409, 'LICENCE_MUTATIONS_UNAVAILABLE');
  }
  const edition = editionOf(licence.claims);
  if (!licenceServesNature(licence.claims, profile.nature)) throw new RequestError(409, 'LICENCE_EDITION_INCOMPATIBLE');
  await assertClock(db, organisation.seen_at);
  if (organisation.preparatory && !preparatory) throw new RequestError(409, 'STRUCTURE_IN_CONSTITUTION');
  return {
    organisationId: organisation.organisation_id, profile: profile.code, version: profile.version,
    sequence: config.publication?.sequence, edition, nature: profile.nature,
  };
}

// A clock set back would stretch a lease: an instance that already saw a later day refuses to change anything.
async function assertClock(db: PoolConnection, seen: string | null) {
  const last = seen ? new Date(seen.replace(' ', 'T') + 'Z').getTime() : 0;
  if (Date.now() < last - 86_400_000) throw new RequestError(409, 'LICENCE_CLOCK_ROLLBACK');
  if (Date.now() > last + 3_600_000) await db.query('UPDATE installation SET seen_at=UTC_TIMESTAMP(3) WHERE singleton=1');
}

export async function journalIdentity(db: PoolConnection, context: Context, event: {
  actor?: string; action: string; subject?: string; authority?: string; reference?: string;
}) {
  await db.execute(
    `INSERT INTO identity_event (account_id,action,subject_id,authority_id,profile_code,profile_version,publication_sequence,reference)
     VALUES (?,?,?,?,?,?,?,?)`,
    [event.actor ?? null, event.action, event.subject ?? null, event.authority ?? null, context.profile,
      context.version, context.sequence ?? null, event.reference ?? null],
  );
  await db.execute('INSERT INTO audit_event (account_id, action) VALUES (?,?)', [event.actor ?? null, event.action]);
}
