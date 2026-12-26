import { randomUUID } from 'node:crypto';
import type { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { authorizeDecision, coversPermission, individualActor, liveGrants, reference, requireFamily, requireGrant,
  requirePerson, revalidateDecision, revokePersonSessions, sqlTime } from './access.ts';
import type { Database, DecisionBasis } from './access.ts';
import { familyScopes, hasFamilyConflict, recordRepresentation, representationProof, representationStillValid,
  authorisedFamilyMembers } from './representation.ts';
import { identityIndex } from './civil.ts';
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
async function currentLink(db: Database, person: string) {
  const [links] = await db.execute<Link[]>('SELECT id,family_id FROM family_link WHERE active_person=?', [person]);
  return links[0];
}

// Deciding a case that concerns oneself, under any record one may be, is a conflict of interest.
async function concernsActor(db: Database, own: ReadonlySet<string>, row: Case) {
  if (own.has(row.person_id) || own.has(row.submitted_by)) return true;
  for (const record of own) if (await hasFamilyConflict(db, row.person_id, record, row)) return true;
  return false;
}
const ownRecords = async (db: Database, person: string) => {
  const [organisations] = await db.execute<(RowDataPacket & { organisation_id: string })[]>(
    'SELECT organisation_id FROM identity_person WHERE id=?', [person]);
  return (await identityIndex(db, organisations[0]!.organisation_id)).expand([person]);
};

async function requesterStillAuthorized(db: Database, row: Case, grants?: Awaited<ReturnType<typeof liveGrants>>) {
  if (row.to_family_id && !coversPermission(grants ?? await liveGrants(db, row.submitted_by), 'family.request', [row.to_family_id])) {
    return false;
  }
  return representationStillValid(db, row);
}

async function requireCurrentRequester(db: Database, row: Case) {
  if (!await requesterStillAuthorized(db, row)) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
}

async function approvalStillValid(db: Database, row: Case) {
  if (!row.decided_by || !row.decision_grant_id) return false;
  const [approval] = await db.execute<(RowDataPacket & { basis: unknown })[]>(
    `SELECT evidence.basis FROM family_transition t
     LEFT JOIN family_transition_authorization evidence ON evidence.transition_id=t.id
     WHERE t.request_id=? AND t.next_state='approved' ORDER BY t.id DESC LIMIT 1`, [row.id],
  );
  const payload = approval[0]?.basis;
  const saved: unknown = typeof payload === 'string' ? JSON.parse(payload) : payload;
  return await revalidateDecision(db, saved, row.decided_by, 'family.decide', familyScopes(row)) &&
    !await concernsActor(db, await ownRecords(db, row.decided_by), row);
}

export async function mutateFamily(pool: Pool, config: AssociationConfig, session: string | undefined, body: unknown) {
  const parsed = familyInput.safeParse(body);
  if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
  const input = parsed.data;
  return transaction(pool, async (db) => {
    const context = await requireMutationContext(db, config);
    const actor = await individualActor(db, session);
    async function trace(id: string, previous: WorkflowState | null, next: WorkflowState, basis?: DecisionBasis, effective?: string) {
      const authority = basis?.grants[0]?.id;
      const [transition] = await db.execute<ResultSetHeader>(
        `INSERT INTO family_transition (request_id,account_id,previous_state,next_state,reference,effective_at,authority_id)
         VALUES (?,?,?,?,?,?,?)`,
        [id, actor.accountId, previous, next, input.reference, effective ?? null, authority ?? null],
      );
      if (basis) await db.execute('INSERT INTO family_transition_authorization VALUES (?,?)',
        [transition.insertId, JSON.stringify(basis)]);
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
      const proof = await representationProof(db, input.personId, actor.personId, { from_family_id: source, to_family_id: target });
      if (target) await requireGrant(db, actor.personId, 'family.request', [target]);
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
      await recordRepresentation(db, id, proof);
      await trace(id, null, 'submitted');
      return { id, state: 'submitted' };
    }

    const [rows] = await db.execute<Case[]>('SELECT * FROM family_request WHERE id=? FOR UPDATE', [input.requestId]);
    const row = rows[0];
    if (!row) throw new RequestError(404, 'NOT_FOUND');
    let basis: DecisionBasis | undefined;
    if (input.action === 'resubmit') {
      if (row.submitted_by !== actor.personId) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
      await requireCurrentRequester(db, row);
    } else {
      if (await concernsActor(db, await ownRecords(db, actor.personId), row)) {
        throw new RequestError(403, 'FAMILY_CONFLICT_OF_INTEREST');
      }
      basis = await authorizeDecision(db, actor.personId, 'family.decide', familyScopes(row));
    }
    const next = transitionRequest(row.version, row.state, input.action);
    if (input.action === 'approve') {
      const effective = sqlTime(input.effectiveAt);
      if (effective < row.submitted_at.slice(0, 23)) throw new RequestError(422, 'INVALID_EFFECTIVE_DATE');
      await requireCurrentRequester(db, row);
      await db.execute(
        `UPDATE family_request SET state=?,decided_by=?,decision_grant_id=?,decision_ref=?,
          decided_at=UTC_TIMESTAMP(3),effective_at=? WHERE id=?`,
        [next, actor.personId, basis?.grants[0]?.id ?? null, input.reference, effective, row.id],
      );
      await trace(row.id, row.state, next, basis, effective);
      return { id: row.id, state: next };
    }
    if (input.action === 'apply') {
      const current = await currentLink(db, row.person_id);
      if ((current?.id ?? null) !== row.from_link_id) throw new RequestError(409, 'FAMILY_LINK_CONFLICT');
      if (!row.effective_at || row.effective_at > sqlTime(new Date().toISOString())) {
        throw new RequestError(409, 'REQUEST_NOT_EFFECTIVE');
      }
      if (!await approvalStillValid(db, row)) throw new RequestError(409, 'DECISION_REVIEW_REQUIRED');
      await requireCurrentRequester(db, row);
      const [agents] = await db.execute<(RowDataPacket & { agent_id: string })[]>(
        'SELECT DISTINCT agent_id FROM family_authority WHERE person_id=? AND revoked_at IS NULL', [row.person_id],
      );
      if (current) {
        await db.execute('UPDATE family_link SET ended_at=UTC_TIMESTAMP(3) WHERE id=?', [current.id]);
        await db.execute(
          'UPDATE family_authority SET revoked_at=UTC_TIMESTAMP(3) WHERE person_id=? AND family_id=? AND revoked_at IS NULL',
          [row.person_id, current.family_id],
        );
      }
      if (row.to_family_id) await db.execute(
        `INSERT INTO family_link (id,person_id,family_id,request_id,started_at) VALUES (?,?,?,?,UTC_TIMESTAMP(3))`,
        [randomUUID(), row.person_id, row.to_family_id, row.id],
      );
      await db.execute('UPDATE family_request SET state=?,applied_at=UTC_TIMESTAMP(3) WHERE id=?', [next, row.id]);
      await revokePersonSessions(db, row.person_id, ...agents.map((record) => record.agent_id));
    } else {
      await db.execute('UPDATE family_request SET state=? WHERE id=?', [next, row.id]);
    }
    await trace(row.id, row.state, next, basis);
    return { id: row.id, state: next };
  });
}

export async function personalView(pool: Pool, session: string | undefined) {
  return transaction(pool, async (db) => {
    const actor = await individualActor(db, session);
    const [person] = await db.execute<(RowDataPacket & { id: string; name: string })[]>(
      'SELECT id,name FROM identity_person WHERE id=?', [actor.personId],
    );
    const [family] = await db.execute<(RowDataPacket & { id: string; label: string })[]>(
      'SELECT f.id,f.label FROM family_link l JOIN identity_family f ON l.family_id=f.id WHERE l.active_person=?', [actor.personId],
    );
    const members = await authorisedFamilyMembers(db, actor.personId);
    const [candidates] = await db.execute<Case[]>(
      `SELECT id,state,submitted_at,submitted_by,person_id,effective_at,from_family_id,to_family_id
       FROM family_request WHERE person_id=? OR submitted_by=? ORDER BY submitted_at DESC,id LIMIT 100`,
      [actor.personId, actor.personId],
    );
    const grants = await liveGrants(db, actor.personId);
    const requests = [];
    for (const row of candidates) {
      if (row.person_id !== actor.personId && !await requesterStillAuthorized(db, row, grants)) continue;
      const { id, state, submitted_at, person_id, effective_at } = row;
      requests.push({ id, state, submitted_at, person_id, effective_at,
        canResubmit: row.submitted_by === actor.personId &&
          (!row.to_family_id || coversPermission(grants, 'family.request', [row.to_family_id])) });
    }
    const ask = grants.filter((entry) => entry.permission === 'family.request');
    const where = ask.some((entry) => entry.family_id === null) ? '' : 'WHERE id IN (?)';
    const [eligible] = ask.length
      ? await db.query<(RowDataPacket & { id: string; label: string })[]>(
        'SELECT id,label FROM identity_family ' + where + ' ORDER BY label,id LIMIT 100', where ? [ask.map((entry) => entry.family_id)] : [],
      )
      : [[]];
    const [memberships] = await db.execute<(RowDataPacket & { effective_from: string; ended_at: string | null })[]>(
      'SELECT effective_from,ended_at FROM identity_membership WHERE person_id=? ORDER BY effective_from DESC LIMIT 100',
      [actor.personId],
    );
    return { person: person[0], family: family[0], members, requests, eligible, memberships };
  });
}

export async function reviewQueue(pool: Pool, session: string | undefined) {
  return transaction(pool, async (db) => {
    const actor = await individualActor(db, session);
    const reviewer = (await liveGrants(db, actor.personId)).filter((entry) => entry.permission === 'family.decide');
    if (!reviewer.length) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    const [rows] = await db.query<(Case & { name: string; from_name: string | null; to_name: string | null })[]>(
      `SELECT r.id,r.state,r.person_id,r.submitted_by,r.submitted_at,r.reason_ref,r.effective_at,r.from_family_id,r.to_family_id,
         r.decided_by,r.decision_grant_id,p.name,source.label AS from_name,target.label AS to_name
       FROM family_request r JOIN identity_person p ON p.id=r.person_id
       LEFT JOIN identity_family source ON source.id=r.from_family_id
       LEFT JOIN identity_family target ON target.id=r.to_family_id
       WHERE r.state IN ('submitted','needs-info','approved') ORDER BY r.submitted_at,r.id`,
    );
    const visible = [];
    const own = await ownRecords(db, actor.personId);
    for (const row of rows) {
      if (!coversPermission(reviewer, 'family.decide', familyScopes(row)) || await concernsActor(db, own, row)) continue;
      const representationValid = await requesterStillAuthorized(db, row);
      const reviewRequired = row.state === 'approved' && (!representationValid || !await approvalStillValid(db, row));
      const { id, state, name, from_name, to_name, submitted_at, reason_ref, effective_at } = row;
      visible.push({ id, state, name, from_name, to_name, submitted_at, reason_ref, effective_at, representationValid, reviewRequired });
      if (visible.length === 100) break;
    }
    return visible;
  });
}
