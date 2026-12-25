import { randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { individualActor, liveGrants, reference, requireFamily, requireGrant, requirePerson, revokePersonSessions, sqlTime } from './access.ts';
import { journalIdentity, requireMutationContext } from './context.ts';
import { transitionRequest } from './workflow.ts';
import type { WorkflowState } from './workflow.ts';

const requestId = z.uuid();
const familyInput = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('submit'), personId: z.uuid(), targetFamilyId: z.uuid().optional(), reference }),
  z.strictObject({ action: z.literal('resubmit'), requestId, reference }),
  z.strictObject({ action: z.literal('request-info'), requestId, reference }),
  z.strictObject({ action: z.literal('reject'), requestId, reference }),
  z.strictObject({ action: z.literal('approve'), requestId, reference, effectiveAt: z.iso.datetime() }),
  z.strictObject({ action: z.literal('apply'), requestId, reference }),
]);

type Case = RowDataPacket & {
  id: string; version: number; person_id: string; submitted_by: string;
  from_family_id: string | null; from_link_id: string | null; to_family_id: string | null;
  state: WorkflowState; decided_by: string | null; decision_grant_id: string | null;
  effective_at: string | null; submitted_at: string;
};
type Link = RowDataPacket & { id: string; family_id: string };
type Database = Pool | PoolConnection;
const scopes = (row: Pick<Case, 'from_family_id' | 'to_family_id'>) => [row.from_family_id, row.to_family_id]
  .filter((value): value is string => value !== null);

async function currentLink(db: Database, person: string) {
  const [links] = await db.execute<Link[]>('SELECT id,family_id FROM family_link WHERE active_person=?', [person]);
  return links[0];
}

async function relevantAuthorities(db: Database, person: string, agent: string, families: string[]) {
  const [rows] = await db.execute<(RowDataPacket & { family_id: string; kind: string })[]>(
    `SELECT family_id,kind FROM family_authority WHERE person_id=? AND agent_id=?
      AND starts_at<=UTC_TIMESTAMP(3) AND ends_at>UTC_TIMESTAMP(3) AND revoked_at IS NULL`, [person, agent],
  );
  return rows.filter((row) => families.includes(row.family_id));
}

async function mayRequest(db: Database, actor: string, person: string, source: string | null, target: string | null) {
  if (actor !== person) {
    const affected = scopes({ from_family_id: source, to_family_id: target });
    const authorizations = await relevantAuthorities(db, person, actor, affected);
    if (affected.some((family) => !authorizations.some((row) => row.family_id === family && row.kind === 'represent'))) {
      throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    }
  }
  if (target) await requireGrant(db, actor, 'family.request', [target]);
}

export async function mutateFamily(pool: Pool, config: AssociationConfig, session: string | undefined, body: unknown) {
  const parsed = familyInput.safeParse(body);
  if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
  const input = parsed.data;
  return transaction(pool, async (db) => {
    const context = await requireMutationContext(db, config);
    const actor = await individualActor(db, session);
    async function trace(id: string, previous: WorkflowState | null, next: WorkflowState, authority?: string, effective?: string) {
      await db.execute(
        `INSERT INTO family_transition (request_id,account_id,previous_state,next_state,reference,effective_at,authority_id)
         VALUES (?,?,?,?,?,?,?)`,
        [id, actor.accountId, previous, next, input.reference, effective ?? null, authority ?? null],
      );
      await journalIdentity(db, context, {
        actor: actor.accountId, action: 'family.' + next, subject: id, authority, reference: input.reference,
      });
    }
    if (input.action === 'submit') {
      await requirePerson(db, context.organisationId, input.personId);
      const previous = await currentLink(db, input.personId);
      const target = input.targetFamilyId ?? null;
      const source = previous?.family_id ?? null;
      if (source === target) throw new RequestError(409, 'FAMILY_LINK_CONFLICT');
      if (target) await requireFamily(db, context.organisationId, target);
      await mayRequest(db, actor.personId, input.personId, source, target);
      const [pending] = await db.execute<RowDataPacket[]>(
        "SELECT id FROM family_request WHERE person_id=? AND state IN ('submitted','needs-info','approved')",
        [input.personId],
      );
      if (pending.length) throw new RequestError(409, 'FAMILY_REQUEST_EXISTS');
      const id = randomUUID();
      await db.execute(
        `INSERT INTO family_request
          (id,version,person_id,submitted_by,from_family_id,from_link_id,to_family_id,state,reason_ref)
         VALUES (?,1,?,?,?,?,?,'submitted',?)`,
        [id, input.personId, actor.personId, source, previous?.id ?? null, target, input.reference],
      );
      await trace(id, null, 'submitted');
      return { id, state: 'submitted' };
    }

    const [rows] = await db.execute<Case[]>('SELECT * FROM family_request WHERE id=? FOR UPDATE', [input.requestId]);
    const row = rows[0];
    if (!row) throw new RequestError(404, 'NOT_FOUND');
    let authority: string | undefined;
    if (input.action === 'resubmit') {
      if (row.submitted_by !== actor.personId) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
      await mayRequest(db, actor.personId, row.person_id, row.from_family_id, row.to_family_id);
    } else {
      const affected = scopes(row);
      if (actor.personId === row.person_id || actor.personId === row.submitted_by ||
        (await relevantAuthorities(db, row.person_id, actor.personId, affected)).length) {
        throw new RequestError(403, 'FAMILY_CONFLICT_OF_INTEREST');
      }
      authority = (await requireGrant(db, actor.personId, 'family.decide', affected))[0]?.id;
    }
    const next = transitionRequest(row.version, row.state, input.action);
    if (input.action === 'approve') {
      const effective = sqlTime(input.effectiveAt);
      if (effective < row.submitted_at.slice(0, 23)) throw new RequestError(422, 'INVALID_EFFECTIVE_DATE');
      await mayRequest(db, row.submitted_by, row.person_id, row.from_family_id, row.to_family_id);
      await db.execute(
        `UPDATE family_request SET state=?,decided_by=?,decision_grant_id=?,decision_ref=?,
          decided_at=UTC_TIMESTAMP(3),effective_at=? WHERE id=?`,
        [next, actor.personId, authority ?? null, input.reference, effective, row.id],
      );
      await trace(row.id, row.state, next, authority, effective);
      return { id: row.id, state: next };
    }
    if (input.action === 'apply') {
      const current = await currentLink(db, row.person_id);
      if ((current?.id ?? null) !== row.from_link_id) throw new RequestError(409, 'FAMILY_LINK_CONFLICT');
      if (!row.effective_at || row.effective_at > sqlTime(new Date().toISOString())) {
        throw new RequestError(409, 'REQUEST_NOT_EFFECTIVE');
      }
      if (!row.decided_by || !row.decision_grant_id) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
      const validApproval = (await requireGrant(db, row.decided_by, 'family.decide', scopes(row)))
        .some((entry) => entry.id === row.decision_grant_id);
      if (!validApproval || (await relevantAuthorities(db, row.person_id, row.decided_by, scopes(row))).length) {
        throw new RequestError(409, 'DECISION_REVIEW_REQUIRED');
      }
      await mayRequest(db, row.submitted_by, row.person_id, row.from_family_id, row.to_family_id);
      if (current) await db.execute('UPDATE family_link SET ended_at=UTC_TIMESTAMP(3) WHERE id=?', [current.id]);
      if (row.to_family_id) await db.execute(
        `INSERT INTO family_link (id,person_id,family_id,request_id,started_at) VALUES (?,?,?,?,UTC_TIMESTAMP(3))`,
        [randomUUID(), row.person_id, row.to_family_id, row.id],
      );
      await db.execute('UPDATE family_request SET state=?,applied_at=UTC_TIMESTAMP(3) WHERE id=?', [next, row.id]);
      const [agents] = await db.execute<(RowDataPacket & { agent_id: string })[]>(
        'SELECT DISTINCT agent_id FROM family_authority WHERE person_id=? AND revoked_at IS NULL', [row.person_id],
      );
      await revokePersonSessions(db, row.person_id, ...agents.map((record) => record.agent_id));
    } else {
      await db.execute('UPDATE family_request SET state=? WHERE id=?', [next, row.id]);
    }
    await trace(row.id, row.state, next, authority);
    return { id: row.id, state: next };
  });
}

export async function personalView(pool: Pool, session: string | undefined) {
  const actor = await individualActor(pool, session);
  const [[person], [family], [members], [requests], [eligible], [memberships]] = await Promise.all([
    pool.execute<(RowDataPacket & { id: string; name: string })[]>('SELECT id,name FROM identity_person WHERE id=?', [actor.personId]),
    pool.execute<(RowDataPacket & { id: string; label: string })[]>(
      'SELECT f.id,f.label FROM family_link l JOIN identity_family f ON l.family_id=f.id WHERE l.active_person=?', [actor.personId],
    ),
    pool.execute<(RowDataPacket & { id: string; name: string; family: string })[]>(
      `SELECT DISTINCT p.id,p.name,f.label AS family FROM family_authority a
       JOIN family_link l ON l.active_person=a.person_id AND l.family_id=a.family_id
       JOIN identity_person p ON p.id=l.person_id JOIN identity_family f ON f.id=l.family_id
       WHERE a.agent_id=? AND a.kind='represent' AND a.starts_at<=UTC_TIMESTAMP(3)
          AND a.ends_at>UTC_TIMESTAMP(3) AND a.revoked_at IS NULL ORDER BY p.name,p.id`,
      [actor.personId],
    ),
    pool.execute<(RowDataPacket & Pick<Case, 'id' | 'state' | 'submitted_at' | 'submitted_by' | 'person_id' | 'effective_at'>)[]>(
      `SELECT id,state,submitted_at,submitted_by,person_id,effective_at FROM family_request
       WHERE person_id=? OR (submitted_by=? AND EXISTS (
         SELECT 1 FROM family_authority a WHERE a.agent_id=family_request.submitted_by
           AND a.person_id=family_request.person_id AND a.kind='represent'
           AND a.starts_at<=UTC_TIMESTAMP(3) AND a.ends_at>UTC_TIMESTAMP(3) AND a.revoked_at IS NULL
           AND (a.family_id=family_request.to_family_id OR (family_request.to_family_id IS NULL
                AND a.family_id=family_request.from_family_id))
           AND (family_request.state IN ('submitted','needs-info','approved') OR EXISTS (
             SELECT 1 FROM family_link l WHERE l.active_person=a.person_id AND l.family_id=a.family_id
           ))
       )) ORDER BY submitted_at DESC,id LIMIT 100`,
      [actor.personId, actor.personId],
    ),
    liveGrants(pool, actor.personId).then(async (grants) => {
      const ask = grants.filter((entry) => entry.permission === 'family.request');
      if (!ask.length) return [[] as (RowDataPacket & { id: string; label: string })[]];
      const where = ask.some((entry) => !entry.family_id) ? '' : 'WHERE id IN (?)';
      return pool.query<(RowDataPacket & { id: string; label: string })[]>(
        'SELECT id,label FROM identity_family ' + where + ' ORDER BY label,id LIMIT 100', where ? [ask.map((entry) => entry.family_id)] : [],
      );
    }),
    pool.execute<(RowDataPacket & { effective_from: string; ended_at: string | null })[]>(
      'SELECT effective_from,ended_at FROM identity_membership WHERE person_id=? ORDER BY effective_from DESC LIMIT 100',
      [actor.personId],
    ),
  ]);
  return { person: person[0], family: family[0], members, requests, eligible, memberships };
}

export async function reviewQueue(pool: Pool, session: string | undefined) {
  const actor = await individualActor(pool, session);
  const reviewer = (await liveGrants(pool, actor.personId)).filter((entry) => entry.permission === 'family.decide');
  if (!reviewer.length) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
  const [rows] = await pool.query<(RowDataPacket & Case & { name: string; from_name: string | null; to_name: string | null })[]>(
    `SELECT r.id,r.state,r.person_id,r.submitted_by,r.submitted_at,r.reason_ref,r.effective_at,r.from_family_id,r.to_family_id,
       p.name,source.label AS from_name,target.label AS to_name
     FROM family_request r JOIN identity_person p ON p.id=r.person_id
     LEFT JOIN identity_family source ON source.id=r.from_family_id
     LEFT JOIN identity_family target ON target.id=r.to_family_id
     WHERE r.state IN ('submitted','needs-info','approved') ORDER BY r.submitted_at,r.id`,
  );
  const scoped = rows.filter((row) => row.person_id !== actor.personId && row.submitted_by !== actor.personId &&
    (reviewer.some((entry) => !entry.family_id) || scopes(row).every((scope) => reviewer.some((entry) => entry.family_id === scope))))
      const visible = [];
  for (const row of scoped) {
    if ((await relevantAuthorities(pool, row.person_id, actor.personId, scopes(row))).length) continue;
    const { id, state, name, from_name, to_name, submitted_at, reason_ref, effective_at } = row;
    visible.push({ id, state, name, from_name, to_name, submitted_at, reason_ref, effective_at });
    if (visible.length === 100) break;
  }
  return visible;
}
