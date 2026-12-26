import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { coversOrgan, individualActor, liveGrants, reference } from '../identity/access.ts';
import type { Actor, Permission } from '../identity/access.ts';
import { journalIdentity, requireMutationContext, requireSecurityContext } from '../identity/context.ts';
import type { Context } from '../identity/context.ts';
import { civilToday } from '../profile.ts';

export type Channel = { channel: 'http'; session?: string } | { channel: 'local'; evidence: string };
export type Operation = {
  db: PoolConnection; context: Context; actor?: Actor; today: string;
  require(action: Permission, organ?: string): Promise<void>;
  log(action: string, subject: string, reference?: string): Promise<void>;
};

// Restrictive operations (ending a right) stay possible without a valid licence.
export async function governed<T>(
  pool: Pool, config: AssociationConfig, channel: Channel, restrictive: boolean, run: (operation: Operation) => Promise<T>,
) {
  return transaction(pool, async (db) => {
    const context = restrictive ? await requireSecurityContext(db, config) : await requireMutationContext(db, config);
    const actor = channel.channel === 'http' ? await individualActor(db, channel.session) : undefined;
    if (channel.channel === 'local') {
      const proof = reference.safeParse(channel.evidence);
      if (!proof.success) throw new RequestError(422, 'OPERATOR_PROOF_REQUIRED');
      await journalIdentity(db, context, { action: 'operator.authorized', reference: proof.data });
    }
    return run({
      db, context, actor, today: civilToday(),
      async require(action, organ) {
        if (actor && !coversOrgan(await liveGrants(db, actor.personId), action, organ)) {
          throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
        }
      },
      log: (action, subject, proof) =>
        journalIdentity(db, context, { actor: actor?.accountId, action, subject, reference: proof }),
    });
  });
}

export async function requireOrganRecord(db: PoolConnection, organisation: string, organ: string) {
  const [rows] = await db.execute<(RowDataPacket & { id: string; code: string; label: string })[]>(
    'SELECT id,code,label FROM governance_organ WHERE id=? AND organisation_id=?', [organ, organisation],
  );
  if (!rows[0]) throw new RequestError(404, 'NOT_FOUND');
  return rows[0];
}
