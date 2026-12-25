import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import { requireSession } from '../session.ts';

export const permission = z.enum([
  'people.manage', 'membership.manage', 'family.manage', 'family.request', 'family.decide',
  'access.delegate', 'archives.read',
]);
export type Permission = z.infer<typeof permission>;
export type Actor = { accountId: string; personId: string };
type Database = Pool | PoolConnection;
type Grant = RowDataPacket & {
  id: string; person_id: string; permission: Permission; kind: 'mandate' | 'delegation';
  family_id: string | null; starts_at: string; ends_at: string;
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
  SELECT g.id,g.person_id,g.permission,g.kind,g.family_id,g.starts_at,g.ends_at
  FROM identity_grant g LEFT JOIN identity_grant p ON p.id=g.parent_id
  WHERE g.person_id=? AND g.starts_at <= UTC_TIMESTAMP(3) AND g.ends_at > UTC_TIMESTAMP(3)
    AND g.revoked_at IS NULL
    AND (g.kind='mandate' OR (p.kind='mandate' AND p.revoked_at IS NULL AND p.starts_at <= UTC_TIMESTAMP(3)
      AND p.ends_at > UTC_TIMESTAMP(3) AND p.permission=g.permission
      AND (p.family_id IS NULL OR p.family_id=g.family_id)))`;

export async function liveGrants(db: Database, personId: string) {
  const [rows] = await db.execute<Grant[]>(grantsQuery, [personId]);
  return rows;
}

export async function requireGrant(db: Database, person: string, action: Permission, scopes: readonly string[] = []) {
  const grants = (await liveGrants(db, person)).filter((entry) => entry.permission === action);
  const broad = grants.find((entry) => entry.family_id === null);
  if (broad) return [broad];
  if (!scopes.length) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
  return [...new Set(scopes)].map((scope) => {
    const grant = grants.find((entry) => entry.family_id === scope);
    if (!grant) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    return grant;
  });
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
