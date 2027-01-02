// ED-034. A frozen edition of the annual statements and its review by the two office holders who sign the accounts
// (executive decree 15-74, statute article 34). An acceptance here is an internal step, never a legal signature.
import { createHash, randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { individualActor, liveGrants, reference } from '../identity/access.ts';
import type { Actor } from '../identity/access.ts';
import { journalIdentity, requireMutationContext } from '../identity/context.ts';
import { annualReport } from './reports.ts';

const signerRoles = ['president', 'treasurer'] as const;
export type SignerRole = (typeof signerRoles)[number];
const functions: Record<SignerRole, string[]> = { president: ['president'], treasurer: ['treasurer', 'tresorier'] };

const commands = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('edition.prepare'), exerciseId: z.uuid(), reference }),
  z.strictObject({ action: z.literal('edition.decide'), editionId: z.uuid(), role: z.enum(signerRoles),
    decision: z.enum(['accepted', 'refused']), reason: z.string().trim().max(500).optional(), reference }),
]);

// The function a person holds today in the executive organ, never a bureau of a section.
async function office(db: PoolConnection, organisation: string, person: string, role: SignerRole) {
  const [rows] = await db.execute<(RowDataPacket & { id: string })[]>(
    `SELECT o.id FROM governance_office o JOIN governance_organ g ON g.id=o.organ_id
     WHERE o.person_id=? AND g.organisation_id=? AND g.section_id IS NULL AND o.function_code IN (?,?)
       AND o.ended_at IS NULL AND o.access_suspended_at IS NULL AND o.starts_at<=UTC_TIMESTAMP(3)
       AND o.ends_at>UTC_TIMESTAMP(3) LIMIT 1`,
    [person, organisation, functions[role][0]!, functions[role][1] ?? functions[role][0]!]);
  return rows[0]?.id;
}

async function mayRead(db: PoolConnection, actor: Actor, organisation: string) {
  const grants = await liveGrants(db, actor.personId);
  if (grants.some((grant) => grant.permission.startsWith('finance.') && grant.permission !== 'finance.stats' &&
    grant.family_id === null && grant.organ_id === null)) return;
  // The office holders called to sign read what they sign.
  for (const role of signerRoles) if (await office(db, organisation, actor.personId, role)) return;
  throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
}

export async function operateEdition(
  pool: Pool, config: AssociationConfig, input: unknown, session: string | undefined,
) {
  const parsed = commands.safeParse(input);
  if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
  const command = parsed.data;
  // The statements are computed before the writing transaction, with the rights of the person preparing them.
  const report = command.action === 'edition.prepare' ? await annualReport(pool, session, command.exerciseId) : undefined;
  return transaction(pool, async (db) => {
    const context = await requireMutationContext(db, config);
    const actor = await individualActor(db, session);
    let subject: string;
    if (command.action === 'edition.prepare') {
      if (!(await liveGrants(db, actor.personId)).some((grant) => (grant.permission === 'finance.record' ||
        grant.permission === 'finance.approve') && grant.family_id === null && grant.organ_id === null)) {
        throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
      }
      const [exercise] = await db.execute<RowDataPacket[]>(
        'SELECT id FROM finance_exercise WHERE id=? AND organisation_id=? FOR UPDATE',
        [command.exerciseId, context.organisationId]);
      if (!exercise.length) throw new RequestError(404, 'NOT_FOUND');
      const [last] = await db.execute<(RowDataPacket & { number: number | null })[]>(
        'SELECT MAX(number) AS number FROM finance_edition WHERE exercise_id=?', [command.exerciseId]);
      const content = JSON.stringify(report);
      subject = randomUUID();
      await db.execute(
        `INSERT INTO finance_edition (id,organisation_id,exercise_id,number,definitive,content,sha256,account_id,reference)
         VALUES (?,?,?,?,?,?,?,?,?)`,
        [subject, context.organisationId, command.exerciseId, Number(last[0]!.number ?? 0) + 1,
          report!.period.closed, content, createHash('sha256').update(content).digest('hex'), actor.accountId,
          command.reference]);
    } else {
      subject = command.editionId;
      const [found] = await db.execute<(RowDataPacket & { definitive: number; latest: number })[]>(
        `SELECT e.definitive,e.number=(SELECT MAX(number) FROM finance_edition x WHERE x.exercise_id=e.exercise_id) AS latest
         FROM finance_edition e WHERE e.id=? AND e.organisation_id=? FOR UPDATE`, [subject, context.organisationId]);
      if (!found[0]) throw new RequestError(404, 'NOT_FOUND');
      // Only the latest edition of a closed exercise is submitted for signature.
      if (!Number(found[0].definitive) || !Number(found[0].latest)) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
      const held = await office(db, context.organisationId, actor.personId, command.role);
      if (!held) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
      const [done] = await db.execute<(RowDataPacket & { role: string; person_id: string; decision: string })[]>(
        'SELECT role,person_id,decision FROM finance_signature WHERE edition_id=?', [subject]);
      if (done.some((row) => row.decision === 'refused' || row.role === command.role)) {
        throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
      }
      if (done.some((row) => row.person_id === actor.personId)) throw new RequestError(409, 'DECIDER_CONFLICT');
      if (command.decision === 'refused' && !command.reason) throw new RequestError(422, 'INVALID_INPUT');
      await db.execute(
        `INSERT INTO finance_signature (edition_id,role,person_id,account_id,office_id,decision,reason,reference)
         VALUES (?,?,?,?,?,?,?,?)`,
        [subject, command.role, actor.personId, actor.accountId, held, command.decision, command.reason ?? null,
          command.reference]);
    }
    await journalIdentity(db, context,
      { actor: actor.accountId, action: 'finance.' + command.action, subject, reference: command.reference });
    return { id: subject };
  });
}

export async function editionList(pool: Pool, session: string | undefined, exercise: string) {
  return transaction(pool, async (db) => {
    const actor = await individualActor(db, session);
    const [found] = await db.execute<(RowDataPacket & { organisation_id: string })[]>(
      'SELECT organisation_id FROM finance_exercise WHERE id=?', [exercise]);
    if (!found[0]) throw new RequestError(404, 'NOT_FOUND');
    await mayRead(db, actor, found[0].organisation_id);
    const [editions] = await db.execute<RowDataPacket[]>(
      `SELECT e.id,e.number,e.definitive,e.created_at,e.sha256,
         (SELECT COUNT(*) FROM finance_signature s WHERE s.edition_id=e.id AND s.decision='accepted') AS accepted,
         (SELECT COUNT(*) FROM finance_signature s WHERE s.edition_id=e.id AND s.decision='refused') AS refused
       FROM finance_edition e WHERE e.exercise_id=? ORDER BY e.number DESC`, [exercise]);
    return { exercise, editions };
  });
}

export async function editionDetail(pool: Pool, session: string | undefined, edition: string) {
  return transaction(pool, async (db) => {
    const actor = await individualActor(db, session);
    const [found] = await db.execute<(RowDataPacket & {
      organisation_id: string; exercise_id: string; number: number; definitive: number; content: string; sha256: string;
      created_at: string;
    })[]>('SELECT * FROM finance_edition WHERE id=?', [edition]);
    const row = found[0];
    if (!row) throw new RequestError(404, 'NOT_FOUND');
    await mayRead(db, actor, row.organisation_id);
    const [signatures] = await db.execute<RowDataPacket[]>(
      `SELECT s.role,s.decision,s.reason,s.decided_at,p.name FROM finance_signature s
       JOIN identity_person p ON p.id=s.person_id WHERE s.edition_id=? ORDER BY s.decided_at`, [edition]);
    const [proofs] = await db.execute<RowDataPacket[]>(
      'SELECT id FROM finance_document WHERE subject_id=? ORDER BY uploaded_at', [edition]);
    const roles: SignerRole[] = [];
    for (const role of signerRoles) if (await office(db, row.organisation_id, actor.personId, role)) roles.push(role);
    return {
      id: edition, exercise: row.exercise_id, number: Number(row.number), definitive: Boolean(Number(row.definitive)),
      createdAt: String(row.created_at), sha256: row.sha256,
      intact: createHash('sha256').update(row.content).digest('hex') === row.sha256,
      report: JSON.parse(row.content) as Awaited<ReturnType<typeof annualReport>>, signatures, proofs, roles,
    };
  });
}
