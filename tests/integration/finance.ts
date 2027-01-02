// Lot 4: balanced entries, separation of duties, partial and grouped payments, restricted funds and closed periods.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import type { FastifyInstance } from 'fastify';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { chromium } from 'playwright-core';
import type { AssociationConfig } from '../../apps/nassij/src/config.ts';
import { financeAggregates } from '../../apps/nassij/src/dashboard/aggregates.ts';
import { runReminderRules } from '../../apps/nassij/src/finance/campaign.ts';
import { financeIndicators } from '../../apps/nassij/src/dashboard/indicators.ts';
import { assertWithinBudget } from '../../apps/nassij/src/finance/spending.ts';
import { civilToday } from '../../apps/nassij/src/profile.ts';
import { dinarsBigInt } from '../../apps/nassij/src/finance/money.ts';
import { harness } from './identity-consolidation.ts';

type Body = Record<string, unknown>;
const reference = 'RECETTE-FINANCE';

export async function financeScenarios(app: FastifyInstance, pool: Pool, config: AssociationConfig, expectedPro?: boolean) {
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
  const today = civilToday();
  const year = today.slice(0, 4);
  const overdueOn = new Date(Date.parse(today) - 86_400_000).toISOString().slice(0, 10);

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
    label: 'Cotisation fictive', amount, dueOn: overdueOn, receivableAccountId: debtors, revenueAccountId: revenue });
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
  // ED-033: a statement is compared with declarations; importing it reconciles nothing and re-importing adds nothing.
  const statement = (who: User, body: string, language = 'fr') => {
    const boundary = 'releve';
    const part = (name: string, value: string) => `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`;
    return app.inject({ method: 'POST', url: '/finance/bank-statement?lang=' + language, headers: { origin: config.origin,
      cookie: who.cookie, 'content-type': 'multipart/form-data; boundary=' + boundary }, payload: part('bankAccountId', bank) +
      part('reference', reference) + `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="releve.csv"\r\n` +
      `Content-Type: text/csv\r\n\r\n${body}\r\n--${boundary}--\r\n` });
  };
  const sheet = 'date;montant;référence;libellé\n' + today + ';900,00;VIR-1;Virement groupé\n' + today + ';12;INCONNU;Origine à identifier';
  const held = async () => Number((await rows('SELECT COUNT(*) AS total FROM finance_statement_line'))[0]!.total);
  assert.match(String((await statement(auditor, sheet)).headers.location), /IDENTITY_ACCESS_DENIED/);
  assert.match(String((await statement(treasurer, 'date;montant\n' + today + ';1')).headers.location), /STATEMENT_COLUMNS_MISSING/);
  assert.match(String((await statement(treasurer, sheet + '\n' + today + ';-5;FRAIS;Débit', 'ar')).headers.location),
    /lang=ar&error=STATEMENT_LINE_INVALID/);
  assert.equal(await held(), 0);
  assert.equal((await statement(treasurer, sheet)).headers.location, '/finance?lang=fr');
  assert.equal((await statement(treasurer, sheet)).headers.location, '/finance?lang=fr');
  assert.equal(await held(), 2);
  assert.equal((await rows('SELECT state FROM finance_payment WHERE id=?', grouped))[0]!.state, 'declared');
  const compared = await h.call('/finance', 'GET', undefined, president.cookie);
  assert.match(compared.body, /Correspond à un règlement déclaré/);
  assert.match(compared.body, /Aucun règlement déclaré/);
  await ok(president, { action: 'payment.reconcile', paymentId: grouped });
  await refused(president, { action: 'payment.reconcile', paymentId: grouped }, 'REQUEST_STATE_CONFLICT');
  await refused(president, { action: 'receivable.cancel', receivableId: first }, 'REQUEST_STATE_CONFLICT');
  await balanced();

  // ED-038: a live portfolio is optional, but the underlying statements remain accessible in both editions.
  const portfolioUrl = '/finance/recovery';
  const licence = (await rows('SELECT licence_token FROM installation'))[0]!.licence_token;
  const statsOnly = await user('statsrecouvrement', 'finance.stats');
  const canRecover = expectedPro ?? String((await rows('SELECT profile_code FROM organisation'))[0]!.profile_code).startsWith('csa-');
  const recovery = (who: User | undefined, query = '') => h.call(portfolioUrl + query, 'GET', undefined, who?.cookie);
  assert.equal((await recovery(undefined)).statusCode, 401);
  assert.equal((await recovery(payer)).statusCode, 403);
  assert.equal((await recovery(statsOnly)).statusCode, 403);
  assert.equal((await recovery(auditor, '?age=invalid')).statusCode, 422);
  const overview = await recovery(auditor, '?kind=contribution');
  if (canRecover) {
    assert.equal(overview.statusCode, 200, overview.body);
    assert.match(overview.body, /Enfant débiteur/);
    assert.match(overview.body, /600,50 DZD/);
    assert.match(overview.body, /0,50 DZD/);
    assert.doesNotMatch(overview.body, /Autre enfant/); // reconciled and cancelled
    assert.match((await recovery(treasurer, '?age=1-30')).body, /Enfant débiteur/);
    assert.doesNotMatch((await recovery(auditor, '?kind=activity')).body, /Enfant débiteur/);
    assert.doesNotMatch((await recovery(auditor, '?page=2')).body, /Enfant débiteur/);
    const arabic = await recovery(president, '?lang=ar');
    assert.equal(arabic.statusCode, 200, arabic.body);
    assert.match(arabic.body, /dir="rtl"/);
    await pool.execute("UPDATE installation SET licence_token='licence-invalide-de-recette' WHERE singleton=1");
    try {
      assert.equal((await recovery(auditor)).statusCode, 409);
      assert.equal((await h.call('/finance/statements/' + current, 'GET', undefined, auditor.cookie)).statusCode, 200);
    } finally {
      await pool.execute('UPDATE installation SET licence_token=? WHERE singleton=1', [licence]);
    }
  } else {
    assert.equal(overview.statusCode, 409, overview.body);
    assert.equal((await h.call('/finance/statements/' + current, 'GET', undefined, auditor.cookie)).statusCode, 200);
  }

  // ED-036: where a resource comes from and when an account of its use is due; nothing is booked by it.
  const booked = (await rows('SELECT id FROM finance_entry')).length;
  const grantFile = { action: 'funding.record', kind: 'grant', origin: 'Commune fictive', purpose: 'Matériel sportif',
    amount: '300', decidedOn: overdueOn, reportDueOn: overdueOn };
  await refused(auditor, grantFile, 'IDENTITY_ACCESS_DENIED');
  await refused(treasurer, { ...grantFile, reportDueOn: overdueOn, decidedOn: today }, 'INVALID_DATE_RANGE');
  const funding = await ok(treasurer, grantFile);
  await ok(treasurer, { action: 'funding.record', kind: 'donation', origin: 'Donatrice fictive', purpose: 'Sans condition',
    decidedOn: today });
  const financePageFor = async (lang = 'fr') => (await h.call('/finance?lang=' + lang, 'GET', undefined, treasurer.cookie)).body;
  assert.match(await financePageFor(), /Compte rendu en retard depuis le/);
  await ok(treasurer, { action: 'funding.report', fundingId: funding });
  await refused(treasurer, { action: 'funding.report', fundingId: funding }, 'REQUEST_STATE_CONFLICT');
  assert.match(await financePageFor(), /Compte rendu remis le/);
  assert.match(await financePageFor('ar'), /مصدر الموارد/);
  assert.equal((await rows('SELECT id FROM finance_entry')).length, booked);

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

  // N4-03: a manual entry has a nature, a document and a second person; it cannot replace another record.
  const reserve = await account('1000', 'other');
  const entry = (kind: string, debit: [string, string], credit: [string, string], extra: Body = {}) => ({
    action: 'entry.request', kind, entryDate: today, label: 'Écriture fictive', justification: 'Recette', proofReference: 'PIECE',
    lines: [{ accountId: debit[0], debit: debit[1] }, { accountId: credit[0], credit: credit[1] }], ...extra });
  const fees = entry('bank-adjustment', [charges, '10'], [bank, '10'], { statementReference: 'RELEVE-1' });
  await refused(treasurer, entry('bank-adjustment', [charges, '10'], [bank, '10']), 'MANUAL_ENTRY_REFUSED');
  await refused(treasurer, entry('reclassification', [charges, '10'], [bank, '10']), 'MANUAL_ENTRY_REFUSED');
  await refused(treasurer, entry('accrual', [charges, '10'], [revenue, '10']), 'MANUAL_ENTRY_REFUSED');
  await refused(treasurer, entry('accrual', [debtors, '10'], [reserve, '10']), 'MANUAL_ENTRY_REFUSED');
  const nonOpeningDay = today === year + '-01-01' ? past + '-12-31' : today;
  await refused(treasurer, entry('opening', [bank, '10'], [reserve, '10'], { entryDate: nonOpeningDay }),
    'MANUAL_ENTRY_REFUSED');
  await refused(treasurer, { ...fees, lines: [{ accountId: charges, debit: '10' }, { accountId: bank, credit: '9' }] },
    'ENTRY_UNBALANCED');
  const entries = async () => (await rows('SELECT id FROM finance_entry')).length;
  const before = await entries();
  const manual = await ok(president, fees);
  assert.equal(await entries(), before);
  await refused(president, { action: 'entry.approve', manualId: manual }, 'DECIDER_CONFLICT');
  const requested = await ok(treasurer, fees);
  await ok(president, { action: 'entry.approve', manualId: requested });
  const posted = String((await rows('SELECT entry_id FROM finance_manual WHERE id=?', requested))[0]!.entry_id);
  await ok(president, { action: 'entry.reverse', entryId: posted });
  await refused(president, { action: 'entry.reverse', entryId: posted }, 'REQUEST_STATE_CONFLICT');
  const linked = String((await rows('SELECT entry_id FROM finance_receivable WHERE id=?', first))[0]!.entry_id);
  await refused(president, { action: 'entry.reverse', entryId: linked }, 'REQUEST_STATE_CONFLICT');
  await ok(president, { action: 'payment.reverse', paymentId: grouped });
  await ok(president, { action: 'entry.reject', manualId: await ok(treasurer, fees) });
  await refused(president, { action: 'entry.approve', manualId: manual }, 'DECIDER_CONFLICT');
  await balanced();

  // N4-02: the correction of a spent subsidy is always recorded; the deficit blocks new spending until covered.
  const second250 = await ok(treasurer, request('40'));
  await ok(president, { action: 'payment.reverse', paymentId: subsidy });
  await refused(treasurer, request('1'), 'FUND_DEFICIT');
  await refused(president, { action: 'expense.approve', expenseId: second250 }, 'FUND_DEFICIT');
  const workspace = await h.call('/finance', 'GET', undefined, president.cookie);
  assert.match(workspace.body, /Fonds en déficit/);
  // Every part says what it is for, and a supporting piece is explained where it is attached.
  assert.match(workspace.body, /demande, approbation, puis paiement[\s\S]*La pièce justifie l’opération/);
  const cover = (amount: string) => ({ action: 'fund.cover.request', fundId: fund, bankAccountId: bank, amount,
    reason: 'Décision fictive du bureau' });
  await refused(treasurer, cover('251'), 'REQUEST_STATE_CONFLICT');
  const covering = await ok(president, cover('250'));
  await refused(president, { action: 'fund.cover.approve', transferId: covering }, 'DECIDER_CONFLICT');
  const otherCover = await ok(treasurer, cover('250'));
  // Unrestricted money must exist before it can be reassigned.
  await refused(president, { action: 'fund.cover.approve', transferId: otherCover }, 'FUND_EXCEEDED');
  const donation = await ok(treasurer, { action: 'payment.declare', payer: 'Donateur fictif', method: 'transfer',
    externalReference: 'DON-1', receivedOn: today, bankAccountId: bank, amount: '5000', revenueAccountId: revenue });
  await ok(president, { action: 'payment.reconcile', paymentId: donation });
  await ok(president, { action: 'fund.cover.approve', transferId: otherCover });
  await ok(president, { action: 'expense.approve', expenseId: second250 });
  await balanced();

  // Money out: a paid expense is reversed by another person; an approved budget caps what may still be authorised.
  await refused(treasurer, { action: 'expense.reverse', expenseId: expense }, 'IDENTITY_ACCESS_DENIED');
  await ok(president, { action: 'expense.reverse', expenseId: expense });
  const budget = await ok(treasurer, { action: 'budget.propose', exerciseId: current, expenseAccountId: charges, amount: '100' });
  await ok(president, { action: 'budget.approve', budgetId: budget });
  // ED-035: at 23:30 UTC on 31 December Algeria is already in the next exercise.
  // Freeze only this DB connection's SQL clock, never the server or application clock.
  const midnight = new Date(past + '-12-31T23:30:00.000Z');
  assert.equal(civilToday(midnight), year + '-01-01');
  const budgetClockDb = await pool.getConnection();
  try {
    await budgetClockDb.query('SET timestamp=?', [Math.floor(midnight.getTime() / 1000)]);
    const [clock] = await budgetClockDb.execute<RowDataPacket[]>("SELECT DATE_FORMAT(UTC_DATE(),'%Y-%m-%d') AS day");
    assert.equal(clock[0]!.day, past + '-12-31');
    const [organisation] = await budgetClockDb.execute<RowDataPacket[]>('SELECT id,profile_code,profile_version FROM organisation');
    const operation = { db: budgetClockDb, context: { organisationId: String(organisation[0]!.id),
      profile: String(organisation[0]!.profile_code), version: Number(organisation[0]!.profile_version) } };
    const overEnvelope = { expense_id: charges, section_id: null, amount: 10001 };
    await assert.rejects(assertWithinBudget(operation, overEnvelope, midnight), /BUDGET_EXCEEDED/);
    // One hour earlier the open exercise for the new budget was not yet applicable.
    await assert.doesNotReject(assertWithinBudget(operation, overEnvelope, new Date(midnight.getTime() - 3_600_000)));
  } finally {
    budgetClockDb.destroy(); // discard the session-local clock, including on an assertion failure
  }
  const plain = { ...request('90'), fundId: undefined };
  const overBudget = await ok(treasurer, plain);
  await refused(president, { action: 'expense.approve', expenseId: overBudget }, 'BUDGET_EXCEEDED');

  // N4-01: household members and payers are concerned, as are beneficiaries named by record or by name.
  const relative = await h.create('person.create', 'Proche Du Président');
  const household = await h.create('family.create', 'Foyer du président');
  const link = async (personId: string, familyId: string) => {
    const linkRequest = randomUUID();
    await pool.execute(`INSERT INTO family_request (id,version,person_id,submitted_by,to_family_id,state,reason_ref)
      VALUES (?,1,?,?,?,'applied',?)`, [linkRequest, personId, payer.personId, familyId, reference]);
    await pool.execute(
      'INSERT INTO family_link (id,person_id,family_id,request_id,started_at) VALUES (UUID(),?,?,?,UTC_TIMESTAMP(3))',
      [personId, familyId, linkRequest]);
  };
  await link(relative, household);
  await h.represent(relative, president.personId, household, 'pay');
  await refused(president, debt(relative, '10'), 'DECIDER_CONFLICT');
  const relativeDebt = await ok(treasurer, debt(relative, '10'));
  await refused(president, { action: 'receivable.cancel', receivableId: relativeDebt }, 'DECIDER_CONFLICT');
  await refused(president, { action: 'receivable.credit', receivableId: relativeDebt, amount: '1', note: 'x' }, 'DECIDER_CONFLICT');
  const byRecord = await ok(treasurer, { ...plain, amount: '1', payeePersonId: relative });
  await refused(president, { action: 'expense.approve', expenseId: byRecord }, 'DECIDER_CONFLICT');
  const byName = await ok(treasurer, { ...plain, amount: '1', payee: 'PROCHE du president' });
  await refused(president, { action: 'expense.approve', expenseId: byName }, 'DECIDER_CONFLICT');

  // Statements of the exercise: balance sheet, result, ledger, individual arrears, CSV export.
  await refused(treasurer, { action: 'account.create', code: '6999', label: 'Compte fictif', kind: 'bank' }, 'ACCOUNT_KIND_MISMATCH');
  const statementsUrl = '/finance/statements/' + current;
  const statementsScreen = await h.call(statementsUrl, 'GET', undefined, auditor.cookie);
  assert.equal(statementsScreen.statusCode, 200, statementsScreen.body);
  for (const title of [/Bilan \(classes 1 à 5\)/, /Compte de résultat/, /Impayés individuels/, /Grand livre/]) {
    assert.match(statementsScreen.body, title);
  }
  const club = String((await rows('SELECT profile_code FROM organisation'))[0]!.profile_code).startsWith('csa-');
  assert.equal(/décret 15-74/.test(statementsScreen.body), club, 'signature block: clubs only');
  const totals = await rows(`SELECT SUM(n.debit) AS debit,SUM(n.credit) AS credit FROM finance_line n
    JOIN finance_entry e ON e.id=n.entry_id WHERE e.exercise_id=?`, current);
  assert.equal(String(totals[0]!.debit), String(totals[0]!.credit));
  // ED-035: the three analytic readings of the same lines, each closed by the consolidated total.
  for (const title of [/Analytique par section/, /Analytique par activité/, /Analytique par financement/]) {
    assert.match(statementsScreen.body, title);
  }
  assert.equal(statementsScreen.body.match(/Total consolidé/g)?.length, 3);
  const csv = await h.call(statementsUrl + '/ledger.csv', 'GET', undefined, auditor.cookie);
  assert.match(String(csv.headers['content-type']), /text\/csv/);
  assert.match(csv.body, /"compte";"intitule"/);
  assert.equal((await h.call(statementsUrl, 'GET', undefined, payer.cookie)).statusCode, 403);
  assert.equal((await h.call(statementsUrl + '/ledger.csv', 'GET')).statusCode, 401);

  // ED-039: the cash outlook and the suggested matches are readings.
  assert.equal((await h.call('/finance/cash', 'GET', undefined, payer.cookie)).statusCode, 403);
  const outlook = await h.call('/finance/cash?months=12&overdue=yes', 'GET', undefined, auditor.cookie);
  if (canRecover) {
    assert.equal(outlook.statusCode, 200, outlook.body);
    assert.match(outlook.body, /Rapprochement assisté/);
    assert.match((await h.call('/finance/cash?series=incoming', 'GET', undefined, auditor.cookie)).body,
      /aria-label="Encaissements attendus"/);
    assert.equal(outlook.body.match(/<title>\d{4}-\d{2} : /g)?.length, 12);
  } else assert.match(outlook.body, /PRO_FEATURE_REQUIRED/);

  // ED-039: hypotheses must neither post an entry nor affect budget authorisations.
  const projectionUrl = statementsUrl + '/projection';
  const assumptions = { additionalRevenue: '1234567890,01', additionalExpense: '67,89' };
  assert.equal((await h.call(projectionUrl, 'GET')).statusCode, 401);
  assert.equal((await h.call(projectionUrl, 'GET', undefined, payer.cookie)).statusCode, 403);
  assert.equal((await h.call(projectionUrl, 'POST', assumptions, payer.cookie)).statusCode, 403);
  const initialProjection = await h.call(projectionUrl, 'GET', undefined, auditor.cookie);
  if (canRecover) {
    assert.equal(initialProjection.statusCode, 200, initialProjection.body);
    assert.match(initialProjection.body, /Scénarios financiers Pro/);
    assert.match(initialProjection.body, /Enveloppes approuvées/);
    assert.match(initialProjection.body, /Compte fictif 6000/);
    assert.match(initialProjection.body, /100,00 DZD/);
    assert.match(initialProjection.body, new RegExp(past + '-01-01'));
    const [actual] = await rows(`SELECT COALESCE(SUM(CASE a.kind
      WHEN 'revenue' THEN CAST(n.credit AS SIGNED)-CAST(n.debit AS SIGNED)
      WHEN 'expense' THEN CAST(n.credit AS SIGNED)-CAST(n.debit AS SIGNED) ELSE 0 END),0) AS result
      FROM finance_line n JOIN finance_entry e ON e.id=n.entry_id JOIN finance_account a ON a.id=n.ledger_id
      WHERE e.exercise_id=?`, current);
    const [before] = await rows('SELECT COUNT(*) AS count FROM finance_entry');
    const budgetBefore = await rows('SELECT id,amount,state FROM finance_budget ORDER BY id');
    const expenseBefore = await rows('SELECT id,amount,state FROM finance_expense ORDER BY id');
    const scenario = await h.call(projectionUrl + '?lang=ar', 'POST', assumptions, auditor.cookie);
    assert.equal(scenario.statusCode, 200, scenario.body);
    assert.match(scenario.body, /dir="rtl"/);
    assert.ok(scenario.body.includes(dinarsBigInt(BigInt(String(actual!.result)) + 123456789001n - 6789n)), scenario.body);
    assert.equal((await h.call(projectionUrl, 'POST', { ...assumptions, additionalExpense: '-1' }, auditor.cookie)).statusCode, 422);
    const openProjection = await h.call('/finance/statements/' + previous + '/projection', 'GET', undefined, auditor.cookie);
    assert.equal(openProjection.statusCode, 200, openProjection.body);
    assert.match(openProjection.body, /Exercice ouvert/);
    assert.equal(String((await rows('SELECT COUNT(*) AS count FROM finance_entry'))[0]!.count), String(before!.count));
    assert.deepEqual(await rows('SELECT id,amount,state FROM finance_budget ORDER BY id'), budgetBefore);
    assert.deepEqual(await rows('SELECT id,amount,state FROM finance_expense ORDER BY id'), expenseBefore);
    await balanced();
  } else {
    assert.equal(initialProjection.statusCode, 409, initialProjection.body);
    assert.equal((await h.call(projectionUrl, 'POST', assumptions, auditor.cookie)).statusCode, 409);
    assert.equal((await h.call(statementsUrl, 'GET', undefined, auditor.cookie)).statusCode, 200);
  }

  // Two records nobody has told apart are one person: their accounts cannot validate each other, and a relation
  // carried by the duplicate of the decider still counts.
  const twin = await user('recette-jumelle', 'finance.record');
  const otherTwin = await user('recette-jumeau', 'finance.approve');
  await h.local({ action: 'identity.match', personId: twin.personId, otherPersonId: otherTwin.personId, verdict: 'same',
    reference });
  const twinExpense = await ok(twin, { ...plain, amount: '1' });
  await refused(otherTwin, { action: 'expense.approve', expenseId: twinExpense }, 'DECIDER_CONFLICT');
  const duplicate = String((await h.local({ action: 'person.create', name: 'Président', reference,
    distinctReference: reference }) as { id: string }).id);
  const ward = await h.create('person.create', 'Pupille Du Doublon');
  const wardHome = await h.create('family.create', 'Foyer du doublon');
  await link(ward, wardHome);
  await h.represent(ward, duplicate, wardHome, 'pay');
  await refused(president, debt(ward, '10'), 'DECIDER_CONFLICT');

  // What finance expects from the identity engine, so that a change there cannot open a decision or a record.
  const decider = await user('decideur-cercle', 'finance.approve', 'finance.record');
  const homeOfDecider = await h.create('family.create', 'Foyer du décideur');
  await link(decider.personId, homeOfDecider);
  const namedDebt = (personId: string, label: string) => ({ ...debt(personId, '10'), label });
  const allowed = async (personId: string) => ok(decider, debt(personId, '10'));
  const blocked = async (personId: string) => refused(decider, debt(personId, '10'), 'DECIDER_CONFLICT');
  const ownPage = async () => (await h.call('/finance/mine', 'GET', undefined, decider.cookie)).body;
  // Household: concerned while the link lasts, and never a right to read.
  const housemate = await h.create('person.create', 'Colocataire Du Foyer');
  await link(housemate, homeOfDecider);
  await ok(treasurer, namedDebt(housemate, 'Dette du foyer'));
  await blocked(housemate);
  assert.doesNotMatch(await ownPage(), /Dette du foyer/);
  await pool.execute('UPDATE family_link SET ended_at=UTC_TIMESTAMP(3) WHERE person_id=?', [housemate]);
  await allowed(housemate);
  // Who pays for the decider is concerned too, until the authority is revoked.
  const sponsor = await h.create('person.create', 'Répondant Du Décideur');
  const sponsoring = await h.represent(decider.personId, sponsor, homeOfDecider, 'pay');
  await blocked(sponsor);
  await pool.execute('UPDATE family_authority SET revoked_at=UTC_TIMESTAMP(3) WHERE id=?', [sponsoring]);
  await allowed(sponsor);
  // A child now adult: representation recorded in minority no longer opens the record, but money stays refused.
  const grown = await h.create('person.create', 'Ancien Mineur');
  const grownHome = await h.create('family.create', 'Foyer de l’ancien mineur');
  await link(grown, grownHome);
  const inMinority = await h.represent(grown, decider.personId, grownHome);
  await h.represent(grown, decider.personId, grownHome, 'consult');
  await ok(treasurer, namedDebt(grown, 'Dette du majeur'));
  assert.match(await ownPage(), /Dette du majeur/);
  const yearsAgo = (years: number) => String(Number(year) - years) + '-01-01';
  await pool.execute('INSERT INTO person_civil (person_id,birth_date,reference) VALUES (?,?,?)',
    [grown, yearsAgo(21), reference]);
  await pool.execute('UPDATE family_authority SET starts_at=? WHERE person_id=?', [yearsAgo(4), grown]);
  assert.doesNotMatch(await ownPage(), /Dette du majeur/);
  await blocked(grown);
  // Payment responsibility is not ended by age: the payer still sees what they pay.
  const paying = await h.represent(grown, decider.personId, grownHome, 'pay');
  assert.match(await ownPage(), /Dette du majeur/);
  await pool.execute('UPDATE family_authority SET revoked_at=UTC_TIMESTAMP(3) WHERE id IN (?,?)', [paying, inMinority]);
  assert.doesNotMatch(await ownPage(), /Dette du majeur/);
  await allowed(grown);
  // Records: one person while nobody has told them apart or once confirmed, followed from one to the next.
  const namesake = async (name: string) => String((await h.local({ action: 'person.create', name, reference,
    distinctReference: reference }) as { id: string }).id);
  const alike = await namesake('cercle-decideur');
  await blocked(alike);
  const same = (personId: string, otherPersonId: string, verdict: 'same' | 'distinct') =>
    h.local({ action: 'identity.match', personId, otherPersonId, verdict, reference });
  await same(decider.personId, alike, 'distinct');
  await allowed(alike);
  const chained = await h.create('person.create', 'Deuxième Fiche Liée');
  const third = await h.create('person.create', 'Troisième Fiche Liée');
  await same(decider.personId, chained, 'same');
  await same(chained, third, 'same');
  await blocked(third);

  // N4-04: credit note, refund of the excess in three steps, reminder and rescheduling without penalty.
  const stage = await ok(treasurer, { ...debt(child, '100'), kind: 'stage', label: 'Stage fictif' });
  const paidStage = await ok(treasurer, payment('VIR-STAGE', [[stage, '100']]));
  await ok(president, { action: 'payment.reconcile', paymentId: paidStage });
  const refund = (amount: string) => ({ action: 'refund.request', receivableId: stage, payee: 'Parent fictif', amount,
    proofReference: 'DEMANDE' });
  await refused(treasurer, refund('1'), 'REFUND_EXCEEDED');
  await ok(president, { action: 'receivable.credit', receivableId: stage, amount: '100', note: 'Stage annulé' });
  await refused(president, { action: 'receivable.credit', receivableId: stage, amount: '1', note: 'x' }, 'OVERPAYMENT');
  const back = await ok(treasurer, refund('100'));
  await refused(treasurer, refund('1'), 'REFUND_EXCEEDED');
  await ok(president, { action: 'expense.approve', expenseId: back });
  await ok(treasurer, { action: 'expense.pay', expenseId: back, bankAccountId: bank, paidOn: today });
  await refused(treasurer, refund('1'), 'REFUND_EXCEEDED');
  await ok(treasurer, { action: 'receivable.remind', receivableId: first, note: 'Courrier fictif' });
  await refused(president, { action: 'receivable.reschedule', receivableId: first, dueOn: today, note: 'x' }, 'INVALID_DATE_RANGE');
  await ok(president, { action: 'receivable.reschedule', receivableId: first, dueOn: String(Number(year) + 1) + '-01-31',
    note: 'Plan convenu' });
  await balanced();

  // A disputed identity (same number declared for two records) stops no legitimate money: collecting, correcting,
  // reminding, refunding and reversing go on; only the deciders concerned are refused.
  const disputed = await h.create('person.create', 'Débiteur En Litige');
  const otherClaimant = await h.create('person.create', 'Autre Déclarant');
  await pool.execute('INSERT INTO identity_collision (person_a,person_b) VALUES (?,?)',
    [disputed, otherClaimant].sort());
  const contested = await ok(treasurer, { ...debt(disputed, '100'), label: 'Dette pendant le litige' });
  await ok(treasurer, { action: 'receivable.remind', receivableId: contested, note: 'Relance fictive' });
  await ok(president, { action: 'receivable.reschedule', receivableId: contested,
    dueOn: String(Number(year) + 1) + '-01-31', note: 'Plan convenu' });
  const contestedPayment = await ok(treasurer, payment('VIR-LITIGE', [[contested, '100']]));
  await ok(president, { action: 'payment.reconcile', paymentId: contestedPayment });
  await ok(president, { action: 'receivable.credit', receivableId: contested, amount: '40', note: 'Correction' });
  const contestedRefund = await ok(treasurer, { ...refund('40'), receivableId: contested });
  await ok(president, { action: 'expense.approve', expenseId: contestedRefund });
  await ok(treasurer, { action: 'expense.pay', expenseId: contestedRefund, bankAccountId: bank, paidOn: today });
  await ok(president, { action: 'expense.reverse', expenseId: contestedRefund });
  await ok(president, { action: 'payment.reverse', paymentId: contestedPayment });
  await balanced();

  // ED-038: one run reminds the late debtors who can be reached, once a day, and only in the Pro edition.
  const campaign = { action: 'receivable.remind-campaign', minDaysLate: '1', note: 'Rappel de recette' };
  if (canRecover) {
    const late = await ok(treasurer, debt(payer.personId, '50'));
    await refused(auditor, campaign, 'IDENTITY_ACCESS_DENIED');
    await ok(treasurer, campaign);
    // Also just after midnight in Algiers, still the previous day in UTC.
    await pool.execute("UPDATE finance_followup SET recorded_at=TIMESTAMP(?,'00:30:00')-INTERVAL 1 HOUR WHERE receivable_id=?",
      [today, late]);
    await ok(treasurer, campaign);
    assert.equal((await rows("SELECT id FROM finance_followup WHERE receivable_id=? AND kind='reminder'", late)).length, 1);
    assert.equal((await rows("SELECT id FROM communication_message WHERE business_kind='finance.reminder' AND business_source=?",
      late)).length, 1);
    assert.equal((await rows(`SELECT f.id FROM finance_followup f JOIN finance_receivable r ON r.id=f.receivable_id
      WHERE r.person_id=? AND f.note='Rappel de recette'`, child)).length, 0, 'nobody to reach, nothing recorded');
    // A recorded rule is carried out by the scheduled task, at most once a day and never beyond its ceiling.
    const planned = await ok(treasurer, debt(payer.personId, '20'));
    const rule = { action: 'reminder-rule.create', minDaysLate: '1', repeatDays: '7', maxReminders: '2', channel: 'inbox',
      note: 'Rappel planifié' };
    await refused(treasurer, rule, 'IDENTITY_ACCESS_DENIED');
    const ruleId = await ok(president, rule);
    const reminded = async () => (await rows(
      "SELECT id FROM finance_followup WHERE receivable_id=? AND note='Rappel planifié'", planned)).length;
    assert.ok((await runReminderRules(pool, config)).sent >= 1);
    assert.equal((await runReminderRules(pool, config)).rules, 0);
    assert.equal(await reminded(), 1);
    await pool.query('UPDATE finance_reminder_rule SET last_run_on=NULL');
    await runReminderRules(pool, config);
    assert.equal(await reminded(), 1, 'within the interval');
    await ok(president, { action: 'reminder-rule.stop', ruleId });
    await pool.query('UPDATE finance_reminder_rule SET last_run_on=NULL');
    assert.equal((await runReminderRules(pool, config)).rules, 0);
    // A plan splits exactly what is left, and moves the deadline to its last part.
    const firstDueOn = new Date(Date.parse(today) + 86_400_000).toISOString().slice(0, 10);
    const plan = { action: 'receivable.plan', receivableId: late, count: '3', firstDueOn, note: 'Accord de recette' };
    await refused(treasurer, plan, 'IDENTITY_ACCESS_DENIED');
    await refused(president, { ...plan, firstDueOn: today }, 'INVALID_DATE_RANGE');
    await ok(president, plan);
    const [parts] = await rows(`SELECT COUNT(*) AS parts,SUM(i.amount) AS total,MAX(i.due_on)=MAX(r.due_on) AS ends
      FROM finance_installment i JOIN finance_receivable r ON r.id=i.receivable_id WHERE r.id=?`, late);
    assert.deepEqual([Number(parts!.parts), Number(parts!.total), Number(parts!.ends)], [3, 5000, 1]);
    assert.match((await h.call('/finance', 'GET', undefined, president.cookie)).body, /Échéancier/);
  } else {
    await refused(treasurer, campaign, 'PRO_FEATURE_REQUIRED');
    await refused(president, { action: 'receivable.plan', receivableId: randomUUID(), count: '3', firstDueOn: year + '-12-31',
      note: 'Accord de recette' }, 'PRO_FEATURE_REQUIRED');
  }

  // Concurrent commands never pay or collect the same money twice.
  const outcomes = async (commands: [User, Body][]) =>
    (await Promise.all(commands.map(([who, command]) => send(who, command)))).map((item) => item.statusCode).sort();
  const last = await ok(treasurer, debt(child, '50'));
  assert.deepEqual(await outcomes([[treasurer, payment('VIR-A', [[last, '50']])], [president, payment('VIR-B', [[last, '50']])]]),
    [200, 409]);
  const toPay = await ok(treasurer, { ...plain, amount: '5' });
  await ok(president, { action: 'expense.approve', expenseId: toPay });
  const twice = { action: 'expense.pay', expenseId: toPay, bankAccountId: bank, paidOn: today };
  assert.deepEqual(await outcomes([[treasurer, twice], [treasurer, twice]]), [200, 409]);
  await balanced();

  // Supporting documents and receipts.
  const upload = (who: User, subject: string, data: Buffer) => {
    const boundary = 'recette';
    return app.inject({ method: 'POST', url: '/finance/documents/' + subject, payload: Buffer.concat([Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="p.pdf"\r\nContent-Type: application/pdf\r\n\r\n`),
    data, Buffer.from(`\r\n--${boundary}--\r\n`)]), headers: { origin: config.origin, cookie: who.cookie,
      'content-type': 'multipart/form-data; boundary=' + boundary } });
  };
  assert.equal((await upload(treasurer, expense, Buffer.from('%PDF-1.4 piece'))).headers.location, '/finance?lang=fr');
  assert.match(String((await upload(treasurer, expense, Buffer.from('texte'))).headers.location), /DOCUMENT_TYPE_REFUSED/);
  assert.match(String((await upload(payer, expense, Buffer.from('%PDF-1.4 x'))).headers.location), /IDENTITY_ACCESS_DENIED/);
  // The agreement or letter of a funding is kept with its dossier.
  const dossier = String((await rows("SELECT id FROM finance_funding WHERE kind='grant'"))[0]!.id);
  assert.equal((await upload(treasurer, dossier, Buffer.from('%PDF-1.4 convention'))).headers.location, '/finance?lang=fr');
  assert.equal((await rows('SELECT id FROM finance_document WHERE subject_id=?', dossier)).length, 1);
  const attached = String((await rows('SELECT id FROM finance_document WHERE subject_id=?', expense))[0]!.id);
  const download = await h.call('/finance/documents/' + attached, 'GET', undefined, auditor.cookie);
  assert.match(String(download.headers['content-disposition']), /^attachment/);
  assert.equal((await h.call('/finance/documents/' + attached, 'GET', undefined, payer.cookie)).statusCode, 403);
  // Once the licence no longer allows changes, the pieces stay readable by the same people and by them only.
  const leaseToken = String((await rows('SELECT licence_token FROM installation'))[0]!.licence_token);
  await pool.execute("UPDATE installation SET licence_token='licence-invalide-de-recette' WHERE singleton=1");
  try {
    assert.equal((await h.call('/finance/documents/' + attached, 'GET', undefined, auditor.cookie)).statusCode, 200);
    assert.equal((await h.call('/finance/documents/' + attached, 'GET', undefined, payer.cookie)).statusCode, 403);
    assert.match(String((await upload(treasurer, expense, Buffer.from('%PDF-1.4 tardive'))).headers.location),
      /LICENCE_MUTATIONS_UNAVAILABLE/);
  } finally {
    await pool.execute('UPDATE installation SET licence_token=? WHERE singleton=1', [leaseToken]);
  }

  // ED-034: the annual statements agree with each other and carry the earlier exercise.
  const accountsUrl = '/finance/accounts/' + current;
  const annual = await h.call(accountsUrl, 'GET', undefined, auditor.cookie);
  assert.equal(annual.statusCode, 200, annual.body);
  for (const title of [/Contrôles automatiques/, /Total de l’actif/, /Compte de résultat par nature/, /Flux de trésorerie/,
    /Variation des fonds propres/, /Annexe/, /Balance des comptes/, /Centralisation mensuelle/]) assert.match(annual.body, title);
  assert.doesNotMatch(annual.body, /à examiner/);
  assert.equal((await h.call(accountsUrl, 'GET', undefined, payer.cookie)).statusCode, 403);
  assert.match((await h.call(accountsUrl + '?lang=ar', 'GET', undefined, auditor.cookie)).body, /القوائم المالية/);
  const journalFile = await h.call(accountsUrl + '/journal.csv', 'GET', undefined, auditor.cookie);
  assert.match(String(journalFile.headers['content-disposition']), /journal-/);
  assert.match(journalFile.body, /"numero";"date"/);
  assert.equal((await h.call('/finance/accounts/' + randomUUID(), 'GET', undefined, auditor.cookie)).statusCode, 404);

  // Frozen editions: a provisional one is never signed; the two office holders are two different people.
  const edit = (who: User, command: Body) => h.call('/api/v1/finance/editions', 'POST', { reference, ...command }, who.cookie);
  const organ = randomUUID();
  await pool.execute('INSERT INTO governance_organ (id,organisation_id,code,label,reference) SELECT ?,id,?,?,? FROM organisation',
    [organ, 'bureau-recette', 'Bureau fictif', reference]);
  const hold = (who: User, code: string, until: string) => pool.execute(
    `INSERT INTO governance_office (id,organ_id,person_id,function_code,basis,framework_version,starts_at,ends_at,reference)
     VALUES (UUID(),?,?,?,'existing',1,'2020-01-01',?,?)`, [organ, who.personId, code, until, reference]);
  const subledger = await h.call('/finance/accounts/' + current, 'GET', undefined, auditor.cookie);
  assert.match(subledger.body, /Balance auxiliaire des débiteurs/);
  assert.match(subledger.body, /Enfant débiteur/);
  assert.match(subledger.body, /Écart à justifier/);
  await hold(president, 'president', '2099-01-01');
  await hold(president, 'tresorier', '2099-01-01');
  await hold(treasurer, 'tresorier', '2021-01-01');
  const draft = await edit(treasurer, { action: 'edition.prepare', exerciseId: current });
  assert.equal(draft.statusCode, 200, draft.body);
  assert.equal((await edit(auditor, { action: 'edition.prepare', exerciseId: current })).statusCode, 403);
  const draftId = (draft.json() as { id: string }).id;
  assert.equal((await edit(president, { action: 'edition.decide', editionId: draftId, role: 'president', decision: 'accepted' }))
    .json().error, 'REQUEST_STATE_CONFLICT');
  const frozen = await h.call('/finance/editions/' + draftId, 'GET', undefined, auditor.cookie);
  assert.equal(frozen.statusCode, 200, frozen.body);
  assert.match(frozen.body, /provisoire/);
  assert.match(frozen.body, /contenu intact/);
  assert.equal((await h.call('/finance/editions/' + draftId, 'GET', undefined, payer.cookie)).statusCode, 403);
  assert.match((await h.call('/finance/accounts/' + current + '/editions?lang=ar', 'GET', undefined, auditor.cookie)).body,
    /طبعات القوائم/);

  // The provisional chart only adds the numbers still missing, and may be applied again.
  const chart = { action: 'chart.load', model: 'SCF-ASSOCIATION-PROVISOIRE-1' };
  await refused(auditor, chart, 'IDENTITY_ACCESS_DENIED');
  await ok(treasurer, chart);
  const opened = (await rows('SELECT code FROM finance_account')).length;
  await ok(treasurer, chart);
  assert.equal((await rows('SELECT code FROM finance_account')).length, opened);
  assert.equal((await rows("SELECT code FROM finance_account WHERE code='51'")).length, 0);

  // A closed exercise accepts nothing more.
  await refused(president, { action: 'exercise.close', exerciseId: current }, 'PAYMENTS_PENDING');
  await ok(president, { action: 'exercise.close', exerciseId: previous });
  if (club) {
    const closedProjection=await h.call('/finance/statements/' + previous + '/projection','GET',undefined,auditor.cookie);
    assert.equal(closedProjection.statusCode,200,closedProjection.body);
    assert.match(closedProjection.body,/Exercice clos/);
  }
  await refused(treasurer, { ...fees, entryDate: past + '-03-01' }, 'PERIOD_CLOSED');
  const final = (await edit(treasurer, { action: 'edition.prepare', exerciseId: previous })).json() as { id: string };
  const decide = async (who: User, role: string, decision: string, extra: Body = {}) =>
    (await edit(who, { action: 'edition.decide', editionId: final.id, role, decision, ...extra })).json() as { error?: string };
  // The expired mandate of the treasurer opens nothing, and one person never signs twice.
  assert.equal((await decide(treasurer, 'treasurer', 'accepted')).error, 'IDENTITY_ACCESS_DENIED');
  assert.equal((await decide(president, 'president', 'accepted')).error, undefined);
  assert.equal((await decide(president, 'treasurer', 'accepted')).error, 'DECIDER_CONFLICT');
  await hold(treasurer, 'tresorier', '2099-01-01');
  assert.equal((await decide(treasurer, 'treasurer', 'refused')).error, 'INVALID_INPUT');
  assert.equal((await decide(treasurer, 'treasurer', 'refused', { reason: 'Rectification fictive' })).error, undefined);
  const review = await h.call('/finance/editions/' + final.id, 'GET', undefined, auditor.cookie);
  assert.match(review.body, /Rectification fictive/);
  assert.equal((await upload(treasurer, final.id, Buffer.from('%PDF-1.4 signature fictive'))).statusCode, 303);
  assert.equal((await rows('SELECT id FROM finance_document WHERE subject_id=?', final.id)).length, 1);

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
  const receipt = await h.call('/finance/receipt/' + paidStage, 'GET', undefined, payer.cookie);
  assert.equal(receipt.statusCode, 200, receipt.body);
  assert.match(receipt.body, /ni une facture ni un document fiscal/);
  assert.equal((await h.call('/finance/receipt/' + donation, 'GET', undefined, payer.cookie)).statusCode, 404);
  assert.equal((await h.call('/finance', 'GET', undefined, payer.cookie)).statusCode, 403);

  // The same commands through the forms, with a readable refusal.
  const form = await h.call('/finance/command?lang=ar', 'POST', { action: 'payment.declare', payer: 'x', method: 'transfer',
    externalReference: 'VIR-F', receivedOn: today, bankAccountId: bank, reference }, treasurer.cookie);
  assert.equal(form.statusCode, 303);
  assert.equal(form.headers.location, '/finance?lang=ar&error=INVALID_AMOUNT');

  await app.listen({ host: '127.0.0.1', port: Number(new URL(config.origin).port) });
  // Dashboard figures are the books read another way: they must agree with the workspace and the entries.
  const [[organisation]] = await pool.query<RowDataPacket[]>('SELECT id FROM organisation');
  const db = await pool.getConnection();
  try {
    const figures = await financeIndicators(db, String(organisation!.id));
    const [cash] = await rows(`SELECT SUM(CAST(n.debit AS SIGNED)-CAST(n.credit AS SIGNED)) AS total FROM finance_line n
      JOIN finance_account l ON l.id=n.ledger_id WHERE l.kind='bank'`);
    assert.equal(figures.cash, Number(cash!.total));
    assert.equal(figures.receivables.outstanding >= figures.receivables.overdue, true);
    const [declared] = await rows("SELECT COUNT(*) AS total FROM finance_payment WHERE state='declared'");
    assert.equal(figures.toReconcile.count, Number(declared!.total));
    const [fundTotal] = await rows('SELECT COUNT(*) AS total FROM finance_fund');
    assert.equal(figures.funds.length, Number(fundTotal!.total));
  } finally {
    db.release();
  }

  // D-085: the bank balance is shown beside the funds, so one small fund withholds them all. Rolled back.
  const books = await pool.getConnection();
  try {
    await books.beginTransaction();
    const org = String(organisation!.id);
    const small = randomUUID();
    await books.execute('INSERT INTO finance_fund SELECT ?,organisation_id,?,restriction_text,reference FROM finance_fund WHERE id=?',
      [small, 'Fonds à deux payeurs', fund]);
    const pays = async (label: string, target: string | null, count: number) => {
      for (let index = 0; index < count; index += 1) {
        await books.execute(`INSERT INTO finance_payment (id,organisation_id,payer,method,external_reference,amount,
          received_on,bank_id,revenue_id,fund_id,state,declared_account,reconciled_account,entry_id,reference)
          SELECT UUID(),organisation_id,?,method,?,100,?,bank_id,revenue_id,?,'reconciled',declared_account,
          reconciled_account,entry_id,reference FROM finance_payment WHERE entry_id IS NOT NULL LIMIT 1`,
          [label + index, label + index, today, target]);
      }
    };
    await pays('general', null, 5);
    await pays('large', fund, 5);
    await pays('small', small, 2);
    for (let index = 0; index < 5; index += 1) {
      await books.execute(`INSERT INTO finance_expense (id,organisation_id,label,payee,amount,expense_id,proof_reference,
        state,requested_account,reference) SELECT UUID(),organisation_id,label,?,1,expense_id,proof_reference,'paid',
        requested_account,reference FROM finance_expense LIMIT 1`, ['Fournisseur ' + index]);
    }
    const withheldFunds = await financeAggregates(books, org);
    assert.notEqual(withheldFunds.cash, null);
    assert.deepEqual(withheldFunds.funds.map((item) => item.balance), [null, null]);
    await pays('more', small, 3);
    const shown = await financeAggregates(books, org);
    assert.equal(shown.funds.every((item) => item.balance !== null), true);
  } finally {
    await books.rollback();
    books.release();
  }

  // D-085: statistics rights give figures, never a record, a document, a statement or an operation.
  const observer = await user('observateur', 'members.stats', 'finance.stats', 'activities.stats');
  for (const route of ['/finance', '/finance/receipt/' + paidStage, statementsUrl, statementsUrl + '/ledger.csv',
    '/finance/documents/' + attached, '/identity/management', '/identity/review', '/activities/applications']) {
    const response = await h.call(route, 'GET', undefined, observer.cookie);
    assert.ok([403, 404].includes(response.statusCode), route + ' ' + response.statusCode);
  }
  await refused(observer, debt(child, '10'), 'IDENTITY_ACCESS_DENIED');
  await refused(observer, { action: 'account.create', code: '6998', label: 'x', kind: 'other' }, 'IDENTITY_ACCESS_DENIED');
  const [persons] = await pool.query<RowDataPacket[]>('SELECT name FROM identity_person');
  const synthesis = async () => {
    const response = await h.call('/api/v1/dashboard', 'GET', undefined, observer.cookie);
    assert.equal(response.statusCode, 200, response.body);
    // No name, payer or payee travels with the figures.
    for (const name of [...persons.map((row) => String(row.name)), 'Fournisseur fictif']) {
      if (name !== 'observateur') assert.equal(response.body.includes(name), false, name);
    }
    return response.json();
  };
  const few = await synthesis();
  assert.deepEqual(few.detail, { books: false, members: false, sections: false });
  assert.equal(few.finance || few.people || few.activities, false);
  assert.equal(few.registry.familyRequests, undefined);
  // Only a handful of people owe or were paid: every figure that rests on them is withheld.
  assert.deepEqual(few.books.receivables,
    { due: null, paid: null, outstanding: null, overdue: null, overdueCount: null });
  assert.equal(few.books.cash, null);
  const admit = async (count: number, from: number) => {
    for (let index = from; index < from + count; index += 1) {
      const personId = await h.create('person.create', 'Membre Statistique ' + index);
      // Written directly: a club profile only admits against a settled fee, which is not what is measured here.
      await pool.execute(`INSERT INTO identity_membership (id,person_id,effective_from,reference)
        VALUES (UUID(),?,UTC_TIMESTAMP(3),?)`, [personId, reference]);
    }
  };
  const before5 = Number((await rows(`SELECT COUNT(*) AS total FROM identity_membership WHERE ended_at IS NULL
    AND effective_from<=UTC_TIMESTAMP(3)`))[0]!.total);
  assert.equal(before5, 0);
  await admit(4, 0);
  assert.equal((await synthesis()).registry.members.active, null);
  await admit(1, 4);
  assert.equal((await synthesis()).registry.members.active, 5);
  const screen = await h.call('/dashboard', 'GET', undefined, observer.cookie);
  assert.equal(screen.statusCode, 200, screen.body);
  assert.match(screen.body, /valeur masquée/);
  // Personal pages aside, nothing leads to a management screen.
  assert.doesNotMatch(screen.body, /href="\/(finance\?|activities\?|identity\/management)/);

  const browser = await chromium.launch({ executablePath: process.env.NASSIJ_TEST_CHROME, headless: true });
  try {
    for (const lang of ['fr', 'ar']) {
      if (canRecover) {
        const context = await browser.newContext({ viewport: { width: 360, height: 800 } });
        const [name, value] = auditor.cookie.split('=');
        await context.addCookies([{ name: name!, value: value!, url: config.origin }]);
        const tab = await context.newPage();
        assert.equal((await tab.goto(config.origin + projectionUrl + '?lang=' + lang))?.status(), 200);
        const report = await new AxeBuilder({ page: tab }).withTags(['wcag2a', 'wcag2aa', 'wcag22aa']).analyze();
        assert.deepEqual(report.violations.map((item) => item.id + ' ' + item.nodes[0]?.html), [], projectionUrl);
        assert.ok(await tab.evaluate('document.documentElement.scrollWidth<=window.innerWidth'), 'overflow ' + projectionUrl);
        await context.close();
      }
      for (const [who, route] of [[president, '/finance'], [treasurer, '/finance'], [payer, '/finance/mine'], [payer, '/finance/receipt/' + paidStage],
        [auditor, statementsUrl], ...(canRecover ? [[auditor, portfolioUrl] as const] : [])] as const) {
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
  // ED-042: a club's public subsidy keeps its destination; adoption precedes transmission.
  const clubSend = (who: User, command: Body) => h.call('/api/v1/finance/club', 'POST', { reference, ...command }, who.cookie);
  if (club) {
    const subsidy = await ok(treasurer, { action: 'fund.create', label: 'Subvention fictive', restriction: 'Matériel sportif' });
    await ok(treasurer, { action: 'funding.record', kind: 'grant', origin: 'Collectivité fictive', purpose: 'Matériel',
      decidedOn: today, fundId: subsidy, category: 'public-subsidy' });
    await refused(treasurer, { action: 'funding.record', kind: 'donation', origin: 'Donateur fictif', purpose: 'Don', decidedOn: today,
      category: 'foreign', currency: 'EUR' }, 'INVALID_AMOUNT');
    const spend = { action: 'expense.request', label: 'Dépense fictive', payee: 'Bénéficiaire fictif', amount: '10',
      expenseAccountId: charges, fundId: subsidy, proofReference: reference };
    await refused(treasurer, spend, 'EXPENSE_NATURE_REQUIRED');
    await refused(treasurer, { ...spend, nature: 'athlete-remuneration' }, 'SUBSIDY_USE_FORBIDDEN');
    await refused(treasurer, { ...spend, nature: 'pro-club-transfer' }, 'SUBSIDY_USE_FORBIDDEN');
    await refused(treasurer, { ...spend, nature: 'athlete-allowance' }, 'EXPENSE_NATURE_REQUIRED');
    await ok(treasurer, { ...spend, nature: 'athlete-allowance', natureNote: 'Barème vérifié, cas fictif' });
    const redirect = { action: 'fund.redirect', fundId: subsidy, restriction: 'Formation', decidedOn: today };
    assert.equal((await clubSend(president, redirect)).json().error, 'SUBSIDY_AGREEMENT_REQUIRED');
    assert.equal((await clubSend(president, { ...redirect, agreementReference: 'Accord fictif' })).statusCode, 200);
    assert.equal((await clubSend(treasurer, redirect)).statusCode, 403);
    const filing = (kind: string, extra: Body = {}) => clubSend(treasurer, { action: 'filing.record', exerciseId: previous, kind,
      decidedOn: today, ...extra });
    assert.equal((await filing('accounts-transmitted', { recipient: 'Fédération fictive' })).json().error, 'FILING_NOT_READY');
    // The refused edition does not allow the adoption; a new one accepted by both does.
    assert.equal((await filing('accounts-adopted')).json().error, 'FILING_NOT_READY');
    const again = (await edit(treasurer, { action: 'edition.prepare', exerciseId: previous })).json() as { id: string };
    for (const [who, role] of [[president, 'president'], [treasurer, 'treasurer']] as const) {
      assert.equal((await edit(who, { action: 'edition.decide', editionId: again.id, role, decision: 'accepted' })).statusCode, 200);
    }
    const adopted = await filing('accounts-adopted');
    assert.equal(adopted.statusCode, 200, adopted.body);
    assert.equal((await filing('accounts-transmitted')).json().error, 'INVALID_INPUT');
    assert.equal((await filing('accounts-transmitted', { recipient: 'Fédération fictive' })).statusCode, 200);
    assert.equal((await upload(treasurer, (adopted.json() as { id: string }).id, Buffer.from('%PDF-1.4 pv fictif'))).statusCode, 303);
    const file = await h.call('/finance/club/' + previous, 'GET', undefined, auditor.cookie);
    assert.equal(file.statusCode, 200, file.body);
    for (const title of [/Budget consolidé par section/, /Ressources par nature/, /Emploi des subventions publiques/,
      /Destination des fonds/, /Accord fictif/, /Fédération fictive/]) assert.match(file.body, title);
    assert.match((await h.call('/finance/club/' + previous + '?lang=ar', 'GET', undefined, auditor.cookie)).body, /الملف المالي للنادي/);
    assert.equal((await h.call('/finance/club/' + previous, 'GET', undefined, payer.cookie)).statusCode, 403);
  } else {
    assert.equal((await h.call('/finance/club/' + previous, 'GET', undefined, auditor.cookie)).statusCode, 404);
  }
}
