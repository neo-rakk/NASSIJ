// Lot 4: balanced entries, separation of duties, partial and grouped payments, restricted funds and closed periods.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import type { FastifyInstance } from 'fastify';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { chromium } from 'playwright-core';
import type { AssociationConfig } from '../../apps/nassij/src/config.ts';
import { civilToday } from '../../apps/nassij/src/profile.ts';
import { harness } from './identity-consolidation.ts';

type Body = Record<string, unknown>;
const reference = 'RECETTE-FINANCE';

export async function financeScenarios(app: FastifyInstance, pool: Pool, config: AssociationConfig) {
  const h = harness(app, pool, config);
  const user = async (name: string, ...permissions: string[]) => {
    const account = await h.actor(name);
    for (const permission of permissions) await h.mandate(account.personId, permission);
    return { ...account, cookie: await h.fixtureSession(account.accountId) };
  };
  type User = Awaited<ReturnType<typeof user>>;
  const send = (who: User | undefined, command: Body) =>
    h.call('/api/v1/finance/commands', 'POST', { reference, ...command }, who?.cookie);
  const ok = async (who: User, command: Body) => {
    const response = await send(who, command);
    assert.equal(response.statusCode, 200, JSON.stringify(command) + response.body);
    return (response.json() as { id: string }).id;
  };
  const refused = async (who: User, command: Body, error: string) => {
    const response = await send(who, command);
    assert.equal(response.json().error, error, JSON.stringify(command) + response.body);
  };
  const rows = async (sql: string, ...values: string[]) => (await pool.execute<RowDataPacket[]>(sql, values))[0];
  const balanced = async () => {
    assert.equal((await rows('SELECT entry_id FROM finance_line GROUP BY entry_id HAVING SUM(debit)<>SUM(credit)')).length, 0);
  };

  const treasurer = await user('tresorier', 'finance.record');
  const president = await user('president', 'finance.approve', 'finance.record');
  const auditor = await user('commissaire', 'finance.read');
  const payer = await user('parent');
  const year = civilToday().slice(0, 4);
  const today = civilToday();

  // Fictive chart: real numbers are validated by a professional.
  const account = (code: string, kind: string) => ok(treasurer, { action: 'account.create', code, label: 'Compte fictif ' + code, kind });
  const bank = await account('5120', 'bank');
  const debtors = await account('4110', 'receivable');
  const revenue = await account('7000', 'revenue');
  const charges = await account('6000', 'expense');
  assert.equal((await send(undefined, { action: 'account.create', code: '10', label: 'x', kind: 'other' })).statusCode, 401);
  await refused(auditor, { action: 'account.create', code: '10', label: 'x', kind: 'other' }, 'IDENTITY_ACCESS_DENIED');

  const child = await h.create('person.create', 'Enfant débiteur');
  const sibling = await h.create('person.create', 'Autre enfant');
  const debt = (personId: string, amount: string) => ({ action: 'receivable.create', personId, kind: 'contribution',
    label: 'Cotisation fictive', amount, dueOn: year + '-01-31', receivableAccountId: debtors, revenueAccountId: revenue });
  // Nothing is posted outside an open exercise.
  await refused(treasurer, debt(child, '1000'), 'PERIOD_CLOSED');
  await refused(treasurer, { action: 'exercise.open', startsOn: year + '-01-01', endsOn: year + '-12-31' }, 'IDENTITY_ACCESS_DENIED');
  const past = String(Number(year) - 1);
  const previous = await ok(president, { action: 'exercise.open', startsOn: past + '-01-01', endsOn: past + '-12-31' });
  const current = await ok(president, { action: 'exercise.open', startsOn: year + '-01-01', endsOn: year + '-12-31' });
  await refused(president, { action: 'exercise.open', startsOn: year + '-06-01', endsOn: year + '-07-01' }, 'ALREADY_EXISTS');
  await refused(treasurer, debt(child, '0'), 'INVALID_AMOUNT');
  await refused(treasurer, { ...debt(child, '10'), receivableAccountId: bank }, 'ACCOUNT_KIND_MISMATCH');
  const first = await ok(treasurer, debt(child, '1000,50'));
  const second = await ok(treasurer, debt(sibling, '500'));
  const mistake = await ok(treasurer, debt(sibling, '70'));
  await ok(president, { action: 'receivable.cancel', receivableId: mistake });
  await balanced();

  // Grouped and partial payment: pending until another person reconciles it.
  const payment = (externalReference: string, shares: [string, string][]) => ({ action: 'payment.declare', payer: 'Parent fictif',
    method: 'transfer', externalReference, receivedOn: today, bankAccountId: bank,
    allocations: shares.map(([receivableId, amount]) => ({ receivableId, amount })) });
  await refused(treasurer, { ...payment('CASH', [[first, '1']]), method: 'cash' }, 'INVALID_INPUT');
  await refused(treasurer, payment('VIR-0', [[first, '2000']]), 'OVERPAYMENT');
  const grouped = await ok(treasurer, payment('VIR-1', [[first, '400'], [second, '500']]));
  await refused(treasurer, payment('VIR-1', [[first, '1']]), 'DUPLICATE_PAYMENT');
  await refused(treasurer, payment('VIR-2', [[first, '700']]), 'OVERPAYMENT');
  await refused(treasurer, { action: 'payment.reconcile', paymentId: grouped }, 'IDENTITY_ACCESS_DENIED');
  const own = await ok(president, payment('VIR-3', [[first, '0,50']]));
  await refused(president, { action: 'payment.reconcile', paymentId: own }, 'DECIDER_CONFLICT');
  await ok(president, { action: 'payment.declare', payer: 'x', method: 'ccp', externalReference: 'CCP-9', receivedOn: today,
    bankAccountId: bank, amount: '1', revenueAccountId: revenue }).then(async (id) => {
    await refused(president, { action: 'payment.reject', paymentId: id }, 'DECIDER_CONFLICT');
  });
  await ok(president, { action: 'payment.reconcile', paymentId: grouped });
  await refused(president, { action: 'payment.reconcile', paymentId: grouped }, 'REQUEST_STATE_CONFLICT');
  await refused(president, { action: 'receivable.cancel', receivableId: first }, 'REQUEST_STATE_CONFLICT');
  await balanced();

  // A restricted subsidy cannot pay more than it received; requester, approver and payer are separated.
  const fund = await ok(treasurer, { action: 'fund.create', label: 'Subvention fictive', restriction: 'Matériel uniquement' });
  const subsidy = await ok(treasurer, { action: 'payment.declare', payer: 'Commune fictive', method: 'transfer',
    externalReference: 'SUB-1', receivedOn: today, bankAccountId: bank, amount: '300', revenueAccountId: revenue, fundId: fund });
  const request = (amount: string) => ({ action: 'expense.request', label: 'Matériel', payee: 'Fournisseur fictif', amount,
    expenseAccountId: charges, fundId: fund, proofReference: 'FACTURE-FICTIVE' });
  const expense = await ok(treasurer, request('250'));
  const pay = { action: 'expense.pay', expenseId: expense, bankAccountId: bank, paidOn: today };
  await refused(treasurer, pay, 'REQUEST_STATE_CONFLICT');
  await ok(president, { action: 'expense.approve', expenseId: expense });
  await refused(president, pay, 'DECIDER_CONFLICT');
  await refused(treasurer, pay, 'FUND_EXCEEDED');
  await ok(president, { action: 'payment.reconcile', paymentId: subsidy });
  await ok(treasurer, pay);
  await refused(president, { action: 'payment.reverse', paymentId: randomUUID() }, 'NOT_FOUND');
  const selfRequested = await ok(president, request('10'));
  await refused(president, { action: 'expense.approve', expenseId: selfRequested }, 'DECIDER_CONFLICT');

  // Manual entries balance and are corrected by reversal only.
  const lines = (debit: string, credit: string) => ({ action: 'entry.record', entryDate: today, label: 'Écriture fictive',
    lines: [{ accountId: charges, debit }, { accountId: bank, credit }] });
  await refused(treasurer, lines('10', '9'), 'ENTRY_UNBALANCED');
  const manual = await ok(treasurer, lines('10', '10'));
  await ok(president, { action: 'entry.reverse', entryId: manual });
  await refused(president, { action: 'entry.reverse', entryId: manual }, 'REQUEST_STATE_CONFLICT');
  const linked = String((await rows('SELECT entry_id FROM finance_receivable WHERE id=?', first))[0]!.entry_id);
  await refused(president, { action: 'entry.reverse', entryId: linked }, 'REQUEST_STATE_CONFLICT');
  await ok(president, { action: 'payment.reverse', paymentId: grouped });
  await balanced();

  // A closed exercise accepts nothing more.
  await refused(president, { action: 'exercise.close', exerciseId: current }, 'PAYMENTS_PENDING');
  await ok(president, { action: 'exercise.close', exerciseId: previous });
  await refused(treasurer, { ...lines('5', '5'), entryDate: past + '-03-01' }, 'PERIOD_CLOSED');

  // A family payer sees only the persons they are authorised for.
  const family = await h.create('family.create', 'Famille payeuse');
  const linkRequest = randomUUID();
  await pool.execute(`INSERT INTO family_request (id,version,person_id,submitted_by,to_family_id,state,reason_ref)
    VALUES (?,1,?,?,?,'applied',?)`, [linkRequest, child, payer.personId, family, reference]);
  await pool.execute(
    'INSERT INTO family_link (id,person_id,family_id,request_id,started_at) VALUES (UUID(),?,?,?,UTC_TIMESTAMP(3))',
    [child, family, linkRequest]);
  await h.represent(child, payer.personId, family, 'pay');
  payer.cookie = await h.fixtureSession(payer.accountId);
  const mine = await h.call('/finance/mine', 'GET', undefined, payer.cookie);
  assert.equal(mine.statusCode, 200, mine.body);
  assert.match(mine.body, /Enfant débiteur/);
  assert.doesNotMatch(mine.body, /Autre enfant/);
  assert.equal((await h.call('/finance', 'GET', undefined, payer.cookie)).statusCode, 403);

  // The same commands through the forms, with a readable refusal.
  const form = await h.call('/finance/command?lang=ar', 'POST', { action: 'payment.declare', payer: 'x', method: 'transfer',
    externalReference: 'VIR-F', receivedOn: today, bankAccountId: bank, reference }, treasurer.cookie);
  assert.equal(form.statusCode, 303);
  assert.equal(form.headers.location, '/finance?lang=ar&error=INVALID_AMOUNT');

  await app.listen({ host: '127.0.0.1', port: Number(new URL(config.origin).port) });
  const browser = await chromium.launch({ executablePath: process.env.NASSIJ_TEST_CHROME, headless: true });
  try {
    for (const lang of ['fr', 'ar']) {
      for (const [who, route] of [[president, '/finance'], [treasurer, '/finance'], [payer, '/finance/mine']] as const) {
        const context = await browser.newContext({ viewport: { width: 360, height: 800 } });
        const [name, value] = who.cookie.split('=');
        await context.addCookies([{ name: name!, value: value!, url: config.origin }]);
        const tab = await context.newPage();
        assert.equal((await tab.goto(config.origin + route + '?lang=' + lang))?.status(), 200);
        await tab.evaluate("document.querySelectorAll('details').forEach((item) => { item.open = true; })");
        const report = await new AxeBuilder({ page: tab }).withTags(['wcag2a', 'wcag2aa', 'wcag22aa']).analyze();
        assert.deepEqual(report.violations.map((item) => item.id + ' ' + item.nodes[0]?.html), [], route);
        assert.ok(await tab.evaluate('document.documentElement.scrollWidth<=window.innerWidth'), 'overflow ' + route);
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
}
