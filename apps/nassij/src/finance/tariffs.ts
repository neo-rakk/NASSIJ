// Tariffs: proposed by one person, approved by another. The one in force for an offer prevails over the kind's.
import { randomUUID } from 'node:crypto';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import { assertSecondPerson } from './conflicts.ts';
import type { Operation } from './ledger.ts';
import { centimes } from './money.ts';

type Tariff = RowDataPacket & {
  id: string; kind: string; offer_id: string | null; amount: number; state: string; proposed_account: string;
};

export async function tariffInForce(db: PoolConnection, organisation: string, kind: string, offer: string | null) {
  const [rows] = await db.execute<Tariff[]>(
    `SELECT id,amount FROM finance_tariff WHERE organisation_id=? AND state='approved'
     AND (offer_id=? OR offer_id IS NULL AND kind=?) ORDER BY offer_id IS NULL LIMIT 1`, [organisation, offer, kind]);
  return rows[0];
}

export async function proposeTariff(
  operation: Operation, command: { kind: string; offerId?: string | undefined; amount: string; reference: string },
) {
  let kind = command.kind;
  if (command.offerId) {
    const [offers] = await operation.db.execute<(RowDataPacket & { kind: string })[]>(
      'SELECT kind FROM activity_offer WHERE id=? AND organisation_id=?', [command.offerId, operation.context.organisationId]);
    if (!offers[0]) throw new RequestError(404, 'NOT_FOUND');
    // The tariff of an offer carries the kind of its debts.
    kind = ['membership', 'training', 'stage', 'grade-exam'].includes(offers[0].kind) ? offers[0].kind : 'activity';
  }
  const tariff = randomUUID();
  await operation.db.execute(
    `INSERT INTO finance_tariff (id,organisation_id,kind,offer_id,amount,proposed_account,reference) VALUES (?,?,?,?,?,?,?)`,
    [tariff, operation.context.organisationId, kind, command.offerId ?? null, centimes(command.amount), operation.accountId,
      command.reference]);
  return tariff;
}

export async function decideTariff(
  operation: Operation, command: { action: 'tariff.approve' | 'tariff.reject'; tariffId: string },
) {
  const [rows] = await operation.db.execute<Tariff[]>(
    'SELECT kind,offer_id,state,proposed_account FROM finance_tariff WHERE id=? AND organisation_id=? FOR UPDATE',
    [command.tariffId, operation.context.organisationId]);
  const tariff = rows[0];
  if (!tariff) throw new RequestError(404, 'NOT_FOUND');
  if (tariff.state !== 'proposed') throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  await assertSecondPerson(operation, tariff.proposed_account);
  if (command.action === 'tariff.approve') {
    // The previous tariff stays in the history; debts already raised keep the amount they were raised with.
    await operation.db.execute(
      `UPDATE finance_tariff SET state='replaced' WHERE organisation_id=? AND state='approved' AND offer_id<=>?
       AND (offer_id IS NOT NULL OR kind=?)`, [operation.context.organisationId, tariff.offer_id, tariff.kind]);
  }
  await operation.db.execute('UPDATE finance_tariff SET state=?,decided_account=? WHERE id=?',
    [command.action === 'tariff.approve' ? 'approved' : 'rejected', operation.accountId, command.tariffId]);
  return command.tariffId;
}
