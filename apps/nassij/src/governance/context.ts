import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { grantEvidence, individualActor, liveGrants, reference, requireGrant } from '../identity/access.ts';
import type { Actor, Permission } from '../identity/access.ts';
import { journalIdentity, requireMutationContext, requireSecurityContext } from '../identity/context.ts';
import type { Context } from '../identity/context.ts';
import { civilToday } from '../profile.ts';

export type Channel = { channel: 'http'; session?: string } | { channel: 'local'; evidence: string };
export type Operation = {
  db: PoolConnection; config: AssociationConfig; context: Context; actor?: Actor; today: string;
  holds(action: Permission, organ?: string): Promise<boolean>;
  require(action: Permission, organ?: string): Promise<void>;
  // A right over families: organisation-wide, or on every family named.
  requireScoped(action: Permission, families: readonly string[]): Promise<void>;
  // Records a right that does not come from a grant, such as holding the responsible office.
  note(office: string): void;
  log(action: string, subject: string, reference?: string, details?: Record<string, unknown>): Promise<void>;
};

// Restrictive operations (ending a right) stay possible without a valid licence.
export async function governed<T>(
  pool: Pool, config: AssociationConfig, channel: Channel, restrictive: boolean, run: (operation: Operation) => Promise<T>,
) {
  return transaction(pool, async (db) => {
    const context = restrictive ? await requireSecurityContext(db, config) : await requireMutationContext(db, config);
    const actor = channel.channel === 'http' ? await individualActor(db, channel.session) : undefined;
    let operator: string | undefined;
    if (channel.channel === 'local') {
      const proof = reference.safeParse(channel.evidence);
      if (!proof.success) throw new RequestError(422, 'OPERATOR_PROOF_REQUIRED');
      operator = proof.data;
      await journalIdentity(db, context, { action: 'operator.authorized', reference: operator });
    }
    const grants: ReturnType<typeof grantEvidence>[] = [];
    const offices: string[] = [];
    const holds = async (action: Permission, organ?: string) => {
      if (!actor) return true;
      const found = (await liveGrants(db, actor.personId)).find((entry) => entry.permission === action &&
        entry.family_id === null && (entry.organ_id === null || entry.organ_id === organ));
      if (found && !grants.some((entry) => entry.id === found.id)) grants.push(grantEvidence(found));
      return Boolean(found);
    };
    return run({
      db, config, context, actor, today: civilToday(), holds,
      async require(action, organ) {
        if (!await holds(action, organ)) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
      },
      async requireScoped(action, families) {
        if (!actor) return;
        for (const found of await requireGrant(db, actor.personId, action, families)) {
          if (!grants.some((entry) => entry.id === found.id)) grants.push(grantEvidence(found));
        }
      },
      note: (office) => { offices.push(office); },
      async log(action, subject, proof, details) {
        await journalIdentity(db, context, { actor: actor?.accountId, action, subject, reference: proof });
        await db.execute(
          `INSERT INTO governance_evidence (organisation_id,subject_id,action,account_id,basis,reference)
           VALUES (?,?,?,?,?,?)`,
          [context.organisationId, subject, action, actor?.accountId ?? null, JSON.stringify({
            version: 1, person: actor?.personId ?? null, operator: operator ?? null, grants, offices, ...details,
          }), proof ?? null],
        );
      },
    });
  });
}

export type Organ = RowDataPacket & { id: string; code: string; label: string; created_at: string };

export async function requireOrganRecord(db: PoolConnection, organisation: string, organ: string) {
  const [rows] = await db.execute<Organ[]>(
    'SELECT id,code,label,created_at FROM governance_organ WHERE id=? AND organisation_id=?', [organ, organisation],
  );
  if (!rows[0]) throw new RequestError(404, 'NOT_FOUND');
  return rows[0];
}

export async function organInstances(db: PoolConnection, organisation: string, code: string) {
  const [rows] = await db.execute<Organ[]>(
    'SELECT id,code,label,created_at FROM governance_organ WHERE organisation_id=? AND code=?', [organisation, code],
  );
  return rows;
}

// A type code is not an instance: the instance is named, or there is only one.
export async function targetOrgan(db: PoolConnection, organisation: string, code: string, organ?: string) {
  if (organ) {
    const found = await requireOrganRecord(db, organisation, organ);
    if (found.code !== code) throw new RequestError(422, 'INVALID_INPUT');
    return found;
  }
  const found = await organInstances(db, organisation, code);
  if (found.length !== 1) throw new RequestError(409, 'ORGAN_INSTANCE_REQUIRED');
  return found[0]!;
}
