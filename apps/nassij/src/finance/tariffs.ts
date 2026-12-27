// Tariffs: proposed by one person, approved by another. The one in force for an offer prevails over the kind's.
import { randomUUID } from 'node:crypto';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import { assertSecondPerson } from './conflicts.ts';
import type { Operation } from './ledger.ts';
import { requireFeature } from '../identity/context.ts';
import type { Rights } from '../identity/context.ts';
import { centimes } from './money.ts';

export type ParticipantRate = 'member' | 'external';

type Tariff = RowDataPacket & {
  id: string; kind: string; offer_id: string | null; amount: number; state: string; proposed_account: string; participant_rate: ParticipantRate | 'standard';
};

export async function tariffInForce(db: PoolConnection, organisation: string, kind: string, offer: string | null, participant?: ParticipantRate) {
  const [rows] = await db.execute<Tariff[]>(
    `SELECT id,amount FROM finance_tariff WHERE organisation_id=? AND state='approved'
     AND (offer_id=? OR offer_id IS NULL AND kind=?) AND participant_rate IN ('standard',?)
     ORDER BY offer_id IS NULL,participant_rate='standard' LIMIT 1`, [organisation, offer, kind, participant ?? 'standard']);
  return rows[0];
}

export async function proposeTariff(
  operation: Operation & { context: Rights }, command: {
    kind: string; offerId?: string | undefined; amount: string; reference: string; participantRate?: ParticipantRate | undefined;
  },
) {
  if (command.participantRate) {
    requireFeature(operation.context, 'ED-053');
    if (!command.offerId) throw new RequestError(422, 'INVALID_INPUT');
  }
  let kind = command.kind;
  if (command.offerId) {
    const [offers] = await operation.db.execute<(RowDataPacket & { kind: string; fee_required: number })[]>(
      'SELECT kind,fee_required FROM activity_offer WHERE id=? AND organisation_id=?', [command.offerId, operation.context.organisationId]);
    if (!offers[0]) throw new RequestError(404, 'NOT_FOUND');
    if (command.participantRate && (offers[0].kind === 'membership' || !offers[0].fee_required)) {
      throw new RequestError(422, 'INVALID_INPUT');
    }
    // The tariff of an offer carries the kind of its debts.
    kind = ['membership', 'training', 'stage', 'grade-exam'].includes(offers[0].kind) ? offers[0].kind : 'activity';
  }
  const tariff = randomUUID();
  await operation.db.execute(
    `INSERT INTO finance_tariff (id,organisation_id,kind,offer_id,amount,proposed_account,reference,participant_rate) VALUES (?,?,?,?,?,?,?,?)`,
    [tariff, operation.context.organisationId, kind, command.offerId ?? null, centimes(command.amount), operation.accountId,
      command.reference, command.participantRate ?? 'standard']);
  return tariff;
}

export async function decideTariff(
  operation: Operation & { context: Rights }, command: { action: 'tariff.approve' | 'tariff.reject'; tariffId: string },
) {
  const [rows] = await operation.db.execute<Tariff[]>(
    'SELECT kind,offer_id,state,proposed_account,participant_rate FROM finance_tariff WHERE id=? AND organisation_id=? FOR UPDATE',
    [command.tariffId, operation.context.organisationId]);
  const tariff = rows[0];
  if (!tariff) throw new RequestError(404, 'NOT_FOUND');
  if (tariff.state !== 'proposed') throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  await assertSecondPerson(operation, tariff.proposed_account);
  if (command.action === 'tariff.approve') {
    if (tariff.participant_rate !== 'standard') requireFeature(operation.context, 'ED-053');
    // The previous tariff stays in the history; debts already raised keep the amount they were raised with.
    await operation.db.execute(
      `UPDATE finance_tariff SET state='replaced' WHERE organisation_id=? AND state='approved' AND offer_id<=>?
       AND (offer_id IS NOT NULL OR kind=?) AND participant_rate=?`,
      [operation.context.organisationId, tariff.offer_id, tariff.kind, tariff.participant_rate]);
  }
  await operation.db.execute('UPDATE finance_tariff SET state=?,decided_account=? WHERE id=?',
    [command.action === 'tariff.approve' ? 'approved' : 'rejected', operation.accountId, command.tariffId]);
  return command.tariffId;
}
