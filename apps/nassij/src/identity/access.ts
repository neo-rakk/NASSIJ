import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import { requireSession } from '../session.ts';

export const permission = z.enum([
  'people.manage', 'membership.manage', 'cards.verify', 'cards.access.manage', 'cards.access.check', 'family.manage', 'family.request', 'family.decide',
  'access.delegate', 'archives.read', 'activities.manage', 'registration.decide', 'finance.read', 'finance.record', 'finance.approve', 'governance.read', 'governance.manage', 'meeting.manage', 'meeting.record', 'meeting.certify',
  'site.edit', 'site.publish', 'communication.send',
  // Reading records without managing them (D-085).
  'members.read', 'activities.read',
  // Aggregated figures only: never a person, a record or an operation (D-085).
  'members.stats', 'finance.stats', 'activities.stats',
]);
export const statsPermissions = ['members.stats', 'finance.stats', 'activities.stats'] as const;
// The only records and figures a right held over one section's bureau can reach, within that section.
export const sectionPermissions = ['activities.read', 'activities.stats'] as const;
export const organPermissions = ['governance.read', 'governance.manage', 'meeting.manage', 'meeting.record', 'meeting.certify'] as const;
export type Permission = z.infer<typeof permission>;
export type Actor = { accountId: string; personId: string };
export type Database = Pool | PoolConnection;
const mandateSnapshot = z.strictObject({
  id: z.uuid(), personId: z.uuid(), permission, familyId: z.uuid().nullable(),
  functionLabel: z.string(), reference: z.string(), startsAt: z.string(), endsAt: z.string(),
});
const grantSnapshot = mandateSnapshot.extend({
  kind: z.enum(['mandate', 'delegation']),
  parentMandate: mandateSnapshot.nullable(),
});
const decisionBasis = z.strictObject({
  version: z.literal(1),
  permission,
  requiredScopes: z.array(z.uuid()),
  grants: z.array(grantSnapshot).min(1),
});
export type DecisionBasis = z.infer<typeof decisionBasis>;
type Grant = RowDataPacket & {
  id: string; person_id: string; permission: Permission; kind: 'mandate' | 'delegation';
  family_id: string | null; organ_id: string | null; starts_at: string; ends_at: string;
  function_label: string; reference: string;
  parent_id: string | null; parent_person_id: string | null; parent_permission: Permission | null;
  parent_family_id: string | null; parent_function_label: string | null; parent_reference: string | null;
  parent_starts_at: string | null; parent_ends_at: string | null;
};

export async function individualActor(db: Database, token?: string): Promise<Actor> {
  const account = await requireSession(db, token);
  if (account.role !== 'individual') throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
  const [rows] = await db.execute<(RowDataPacket & { person_id: string })[]>(
    'SELECT person_id FROM account_person WHERE account_id=?', [account.id],
  );
  const personId = rows[0]?.person_id;
  if (!personId) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
  return { accountId: account.id, personId };
}

const grantsQuery = `
  SELECT g.id,g.person_id,g.permission,g.kind,g.family_id,g.organ_id,g.starts_at,g.ends_at,g.function_label,g.reference,
    p.id AS parent_id,p.person_id AS parent_person_id,p.permission AS parent_permission,p.family_id AS parent_family_id,
    p.function_label AS parent_function_label,p.reference AS parent_reference,
    p.starts_at AS parent_starts_at,p.ends_at AS parent_ends_at
  FROM identity_grant g LEFT JOIN identity_grant p ON p.id=g.parent_id
  WHERE g.person_id=? AND g.starts_at <= UTC_TIMESTAMP(3) AND g.ends_at > UTC_TIMESTAMP(3)
    AND g.revoked_at IS NULL
    AND (g.kind='mandate' OR (p.kind='mandate' AND p.revoked_at IS NULL AND p.starts_at <= UTC_TIMESTAMP(3)
      AND p.ends_at > UTC_TIMESTAMP(3) AND p.permission=g.permission
      AND (p.family_id IS NULL OR p.family_id=g.family_id)
      AND (p.organ_id IS NULL OR p.organ_id=g.organ_id))) ORDER BY g.id`;

export async function liveGrants(db: Database, personId: string) {
  const [rows] = await db.execute<Grant[]>(grantsQuery, [personId]);
  return rows;
}

function scopedGrants(grants: readonly Grant[], action: Permission, scopes: readonly string[]) {
  const permitted = grants.filter((entry) => entry.permission === action && entry.organ_id === null);
  const broad = permitted.find((entry) => entry.family_id === null);
  if (broad) return [broad];
  if (!scopes.length) return undefined;
  const specific = [...new Set(scopes)].sort().map((scope) => permitted.find((entry) => entry.family_id === scope));
  return specific.every((entry) => entry !== undefined) ? specific : undefined;
}

// A grant limited to one organ never satisfies an organisation-wide check.
export function coversOrgan(grants: readonly Grant[], action: Permission, organ?: string) {
  return grants.some((entry) => entry.permission === action && entry.family_id === null &&
    (entry.organ_id === null || entry.organ_id === organ));
}

export function coversPermission(grants: readonly Grant[], action: Permission, scopes: readonly string[]) {
  return scopedGrants(grants, action, scopes) !== undefined;
}

export async function requireGrant(db: Database, person: string, action: Permission, scopes: readonly string[] = []) {
  const grants = scopedGrants(await liveGrants(db, person), action, scopes);
  if (!grants) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
  return grants;
}

export function grantEvidence(grant: Grant): z.infer<typeof grantSnapshot> {
  return {
    id: grant.id, personId: grant.person_id, permission: grant.permission, familyId: grant.family_id,
    kind: grant.kind, functionLabel: grant.function_label, reference: grant.reference,
    startsAt: grant.starts_at, endsAt: grant.ends_at,
    parentMandate: grant.parent_id ? mandateSnapshot.parse({
      id: grant.parent_id, personId: grant.parent_person_id, permission: grant.parent_permission,
      familyId: grant.parent_family_id, functionLabel: grant.parent_function_label, reference: grant.parent_reference,
      startsAt: grant.parent_starts_at, endsAt: grant.parent_ends_at,
    }) : null,
  };
}

export async function authorizeDecision(db: Database, person: string, action: Permission, scopes: readonly string[]) {
  const grants = await requireGrant(db, person, action, scopes);
  return { version: 1 as const, permission: action, requiredScopes: [...new Set(scopes)].sort(), grants: grants.map(grantEvidence) };
}

export async function revalidateDecision(
  db: Database, saved: unknown, person: string, action: Permission, scopes: readonly string[],
) {
  const basis = decisionBasis.safeParse(saved);
  const required = [...new Set(scopes)].sort();
  if (!basis.success || basis.data.permission !== action ||
    JSON.stringify(basis.data.requiredScopes) !== JSON.stringify(required)) return false;
  const original = new Map(basis.data.grants.map((grant) => [grant.id, grant]));
  // Compare the original grants, even if a new grant would now be selected for these scopes.
  const sameGrants = (await liveGrants(db, person)).filter((grant) => {
    const prior = original.get(grant.id);
    return prior !== undefined &&
      JSON.stringify(grantSnapshot.parse(grantEvidence(grant))) === JSON.stringify(prior);
  });
  return sameGrants.length === original.size && sameGrants.length === basis.data.grants.length &&
    coversPermission(sameGrants, action, required);
}

export async function revokePersonSessions(db: PoolConnection, ...persons: string[]) {
  for (const person of new Set(persons)) {
    const [rows] = await db.execute<(RowDataPacket & { account_id: string })[]>(
      'SELECT a.id AS account_id FROM account a JOIN account_person p ON a.id=p.account_id WHERE p.person_id=? FOR UPDATE',
      [person],
    );
    if (rows[0]) await db.execute('DELETE FROM session WHERE account_id=?', [rows[0].account_id]);
  }
}

export async function requirePerson(db: Database, organisation: string, person: string) {
  const [rows] = await db.execute<(RowDataPacket & { name: string })[]>(
    'SELECT name FROM identity_person WHERE id=? AND organisation_id=?', [person, organisation],
  );
  if (!rows[0]) throw new RequestError(404, 'NOT_FOUND');
  return rows[0];
}
export async function requireFamily(db: Database, organisation: string, family: string) {
  const [rows] = await db.execute<RowDataPacket[]>(
    'SELECT id FROM identity_family WHERE id=? AND organisation_id=?', [family, organisation],
  );
  if (!rows.length) throw new RequestError(404, 'NOT_FOUND');
}

export const sqlTime = (date: string) => new Date(date).toISOString().slice(0, 23).replace('T', ' ');
export const reference = z.string().trim().min(1).max(120);
export const dateRange = {
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime(),
};
