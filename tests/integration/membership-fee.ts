// Settles a membership contribution through the finance controls: raised, declared, then reconciled by another person.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { AssociationConfig } from '../../apps/nassij/src/config.ts';
import { civilToday } from '../../apps/nassij/src/profile.ts';
import { harness } from './identity-consolidation.ts';

export function membershipFees(app: FastifyInstance, pool: Pool, config: AssociationConfig) {
  const h = harness(app, pool, config);
  const reference = 'RECETTE-COTISATION';
  const year = civilToday().slice(0, 4);
  const first = async (sql: string, value?: string) =>
    (await pool.execute<RowDataPacket[]>(sql, value === undefined ? [] : [value]))[0][0]?.id as string | undefined;
  const open = async () => {
    const user = async (permission: string) => {
      const account = await h.actor('cotisation-' + randomUUID().slice(0, 8));
      await h.mandate(account.personId, permission);
      return h.fixtureSession(account.accountId);
    };
    const record = await user('finance.record');
    const approve = await user('finance.approve');
    const send = async (cookie: string, command: Record<string, unknown>) => {
      const response = await h.call('/api/v1/finance/commands', 'POST', { reference, ...command }, cookie);
      assert.equal(response.statusCode, 200, JSON.stringify(command) + response.body);
      return (response.json() as { id: string }).id;
    };
    const account = async (code: string, kind: string) =>
      await first('SELECT id FROM finance_account WHERE code=?', code) ??
      send(record, { action: 'account.create', code, label: 'Compte fictif ' + code, kind });
    const bank = await account('5129', 'bank');
    const debtors = await account('4119', 'receivable');
    const revenue = await account('7009', 'revenue');
    if (!await first('SELECT id FROM finance_exercise WHERE ? BETWEEN starts_on AND ends_on', civilToday())) {
      await send(approve, { action: 'exercise.open', startsOn: year + '-01-01', endsOn: year + '-12-31' });
    }
    return { record, approve, send, bank, debtors, revenue };
  };
  let books: ReturnType<typeof open> | undefined;
  const raise = async (personId: string) => {
    const { record, send, debtors, revenue } = await (books ??= open());
    return send(record, { action: 'receivable.create', personId, kind: 'membership', label: 'Cotisation fictive',
      amount: '1500', dueOn: year + '-12-31', receivableAccountId: debtors, revenueAccountId: revenue });
  };
  const collect = async (receivableId: string, amount = '1500') => {
    const { record, approve, send, bank } = await (books ??= open());
    const paymentId = await send(record, { action: 'payment.declare', payer: 'Adhérent fictif', method: 'transfer',
      externalReference: 'COT-' + randomUUID().slice(0, 12), receivedOn: civilToday(), bankAccountId: bank,
      allocations: [{ receivableId, amount }] });
    await send(approve, { action: 'payment.reconcile', paymentId });
  };
  const command = async (who: 'record' | 'approve', body: Record<string, unknown>) => {
    const opened = await (books ??= open());
    return opened.send(opened[who], body);
  };
  const pay = async (personId: string) => collect(await raise(personId));
  return { pay, raise, collect, command };
}
