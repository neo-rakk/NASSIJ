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
  // With no tariff configured, the amount counts only once a second person has approved it.
  const raise = async (personId: string) => {
    const { record, approve, send, debtors, revenue } = await (books ??= open());
    const receivableId = await send(record, { action: 'receivable.create', personId, kind: 'membership',
      label: 'Cotisation fictive', amount: '1500', dueOn: year + '-12-31', receivableAccountId: debtors,
      revenueAccountId: revenue });
    await send(approve, { action: 'receivable.approve-amount', receivableId, note: 'Montant décidé par le bureau' });
    return receivableId;
  };
  const collect = async (receivableId: string, amount = '1500') => {
    const { record, approve, send, bank } = await (books ??= open());
    const paymentId = await send(record, { action: 'payment.declare', payer: 'Adhérent fictif', method: 'transfer',
      externalReference: 'COT-' + randomUUID().slice(0, 12), receivedOn: civilToday(), bankAccountId: bank,
      allocations: [{ receivableId, amount }] });
    await send(approve, { action: 'payment.reconcile', paymentId });
    return paymentId;
  };
  const command = async (who: 'record' | 'approve', body: Record<string, unknown>) => {
    const opened = await (books ??= open());
    return opened.send(opened[who], body);
  };
  const pay = async (personId: string) => { await collect(await raise(personId)); };
  // A membership debt exactly as typed, with no approval; returns the refusal code when there is one.
  const claim = async (personId: string, amount: string, note?: string) => {
    const { record, debtors, revenue } = await (books ??= open());
    const response = await h.call('/api/v1/finance/commands', 'POST', { action: 'receivable.create', personId,
      kind: 'membership', label: 'Cotisation fictive', amount, note, dueOn: year + '-12-31',
      receivableAccountId: debtors, revenueAccountId: revenue, reference }, record);
    return response.json() as { id?: string; error?: string };
  };
  const workspace = async () => (await h.call('/finance', 'GET', undefined, (await (books ??= open())).approve)).body;
  // The organisation decides that every membership owes a contribution, or goes back to what its campaigns charge.
  const require = async (value: 0 | 1, expectedVersion: number) => {
    const { approve } = await (books ??= open());
    const response = await h.call('/api/v1/configuration/commands', 'POST', { action: 'setting.change',
      parameter: 'membership-fee-required', value, expectedVersion, reference }, approve);
    assert.equal(response.statusCode, 200, response.body);
  };
  return { pay, raise, collect, command, claim, workspace, require };
}
