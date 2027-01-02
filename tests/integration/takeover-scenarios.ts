import assert from 'node:assert/strict';
import type { FastifyInstance } from 'fastify';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { AssociationConfig } from '../../apps/nassij/src/config.ts';
import { operateGovernance } from '../../apps/nassij/src/governance/commands.ts';
import type { FrameworkRules } from '../../apps/nassij/src/governance/framework.ts';
import { applyMandate } from '../../apps/nassij/src/takeover/apply.ts';
import { recetteFramework } from '../../scripts/recette-governance.ts';
import { operateTakeover } from '../../apps/nassij/src/takeover/commands.ts';
import { assertDomainReady, takeoverState } from '../../apps/nassij/src/takeover/records.ts';
import { civilToday } from '../../apps/nassij/src/profile.ts';
import { harness } from './identity-consolidation.ts';

type Body = Record<string, unknown>;

type Send = (cookie: string, command: Body) => ReturnType<ReturnType<typeof harness>['call']>;
type Local = (command: Body, evidence?: string) => ReturnType<typeof operateTakeover>;

// The organisation installs NASSIJ in the middle of its bureau's term: the president elected last year keeps the real
// dates, receives rights only once the mandate is verified, and a late obligation stays late.
async function mandatesInProgress(
  pool: Pool, config: AssociationConfig, organisation: string, technical: string, send: Send, local: Local,
) {
  const sport = await pool.query<(RowDataPacket & { nature: string })[]>(
    'SELECT p.nature FROM regulatory_profile p JOIN organisation o ON o.profile_code=p.code').then(([rows]) => rows[0]!.nature);
  const operator = { channel: 'local', evidence: 'RECETTE-OPERATEUR' } as const;
  const reference = 'RECETTE-REPRISE';
  const day = 86_400_000;
  const on = (offset: number) => civilToday(new Date(Date.now() + offset * day));
  const rules = recetteFramework(sport as FrameworkRules['natures'][number]);
  await operateGovernance(pool, config, { action: 'framework.record', effectiveFrom: '2025-01-01', rules, reference }, operator);

  const declaration = {
    action: 'takeover.mandate', person: 'Présidente fictive', organ: 'bureau', function: 'president',
    electedOn: on(-400), startsOn: on(-399), endsOn: on(300), provenance: 'certified-copy', evidence: 'PV-ELECTION',
  };
  const response = await send(technical, declaration);
  assert.equal(response.statusCode, 200, response.body);
  const recordId = (response.json() as { id: string }).id;
  const rights = ['governance.manage', 'meeting.manage'];
  const apply = { recordId, permissions: rights, organLabel: 'Bureau fictif', category: rules.organs
    .find((organ) => organ.code === 'bureau')!.categories[0]!.code, reference };
  await assert.rejects(applyMandate(pool, config, apply, 'RECETTE-OPERATEUR'), /TAKEOVER_VERIFICATION_REQUIRED/);
  const count = async (table: string) =>
    Number((await pool.query<(RowDataPacket & { total: number })[]>('SELECT COUNT(*) AS total FROM ' + table))[0][0]!.total);
  assert.equal(await count('governance_office'), 0);
  assert.equal(await count('identity_grant'), 0);

  await local({ action: 'takeover.verify', recordId, verdict: 'verified', reference: 'CONTROLE-PV' });
  const { officeId } = await applyMandate(pool, config, apply, 'RECETTE-OPERATEUR');
  const [offices] = await pool.query<(RowDataPacket & { starts_at: string; ends_at: string; basis: string })[]>(
    'SELECT starts_at,ends_at,basis FROM governance_office');
  assert.equal(offices[0]!.basis, 'existing');
  assert.equal(offices[0]!.starts_at.slice(0, 10), declaration.startsOn);
  assert.equal(offices[0]!.ends_at.slice(0, 10), declaration.endsOn);
  const [grants] = await pool.query<(RowDataPacket & { permission: string; ends_at: string })[]>(
    'SELECT permission,ends_at FROM identity_grant ORDER BY permission');
  assert.deepEqual(grants.map((grant) => grant.permission), rights);
  assert.ok(grants.every((grant) => grant.ends_at.slice(0, 10) === declaration.endsOn));
  // Nothing was given to the technical account, and the same mandate is never applied or empowered twice.
  await assert.rejects(applyMandate(pool, config, apply, 'RECETTE-OPERATEUR'), /REQUEST_STATE_CONFLICT/);

  // A seat left vacant before NASSIJ keeps its real date.
  await operateGovernance(pool, config,
    { action: 'office.end', officeId, reason: 'vacancy', endedOn: on(-30), reference }, operator);
  const [ended] = await pool.query<(RowDataPacket & { ended_at: string })[]>('SELECT ended_at FROM governance_office');
  assert.equal(ended[0]!.ended_at.slice(0, 10), on(-30));

  // An obligation already late at installation stays late: its due date is the original one.
  const late = { action: 'takeover.obligation', title: 'Déposer le rapport annuel (fictif)', organ: 'bureau',
    function: 'president', dueOn: on(-90), provenance: 'register', evidence: 'ECHEANCIER' };
  const lateId = ((await local(late)) as { id: string }).id;
  // Unverified, it stays in the takeover register and does not enter the obligations.
  assert.equal(await count('governance_obligation WHERE trigger_type=\'takeover\''), 0);
  await local({ action: 'takeover.verify', recordId: lateId, verdict: 'verified', reference: 'CONTROLE-ECH' },
    'RECETTE-CONTROLEUR');
  const [obligations] = await pool.query<(RowDataPacket & { due_at: string; state: string; organ_id: string | null })[]>(
    "SELECT due_at,state,organ_id FROM governance_obligation WHERE trigger_type='takeover'");
  assert.equal(obligations[0]!.due_at.slice(0, 10), late.dueOn);
  assert.equal(obligations[0]!.state, 'pending');
  assert.ok(obligations[0]!.organ_id);

  // A mandate is applied to the person it names, and contesting it suspends the rights issued on it.
  const second = { ...declaration, person: 'Secrétaire fictif', function: 'secretaire', evidence: 'PV-TRESORIER' };
  const secondId = ((await local(second)) as { id: string }).id;
  await local({ action: 'takeover.verify', recordId: secondId, verdict: 'verified', reference: 'CONTROLE-PV-2' },
    'RECETTE-CONTROLEUR');
  const [president] = await pool.query<(RowDataPacket & { person_id: string })[]>('SELECT person_id FROM governance_office');
  const secondApply = { ...apply, recordId: secondId, permissions: ['meeting.manage'] };
  await assert.rejects(applyMandate(pool, config, { ...secondApply, personId: president[0]!.person_id }, 'RECETTE-OPERATEUR'),
    /TAKEOVER_MISMATCH/);
  const applied = await applyMandate(pool, config, secondApply, 'RECETTE-OPERATEUR');
  const live = () => count(`identity_grant g JOIN governance_office_grant l ON l.grant_id=g.id
    WHERE l.office_id='${applied.officeId}' AND g.revoked_at IS NULL`);
  assert.equal(await live(), 1);
  await local({ action: 'takeover.verify', recordId: secondId, verdict: 'disputed', reference: 'CONTESTATION' });
  assert.equal(await live(), 0);
  await assert.rejects(operateGovernance(pool, config,
    { action: 'office.review', officeId: applied.officeId, outcome: 'access-restored', reference }, operator),
  /TAKEOVER_VERIFICATION_REQUIRED/);
  await assert.rejects(local({ action: 'takeover.record', domain: 'governance', subjectType: 'mandate',
    label: 'Trace sans détails', provenance: 'register', evidence: 'X' }), /INVALID_INPUT/);
  // Set aside for good, so that the governance can be closed later.
  await local({ action: 'takeover.verify', recordId: secondId, verdict: 'rejected', reference: 'ECART' });
  await assert.rejects(assertDomainReady(pool, organisation, 'governance'), /TAKEOVER_INCOMPLETE/);
}

export async function takeoverScenarios(app: FastifyInstance, pool: Pool, config: AssociationConfig) {
  const h = harness(app, pool, config);
  const local = (command: Body, evidence = 'RECETTE-OPERATEUR') =>
    operateTakeover(pool, config, command, { channel: 'local', evidence });
  const [admins] = await pool.query<(RowDataPacket & { id: string })[]>("SELECT id FROM account WHERE role='technical-admin'");
  const [organisations] = await pool.query<(RowDataPacket & { id: string })[]>('SELECT id FROM organisation');
  const organisation = organisations[0]!.id;
  // The technical account of a configured instance has a second factor.
  await pool.execute('INSERT INTO identity_credential (account_id,factor) VALUES (?,?)', [admins[0]!.id, Buffer.alloc(8)]);
  const technical = await h.fixtureSession(admins[0]!.id);
  const user = async (name: string) => {
    const account = await h.actor(name);
    return { ...account, cookie: await h.fixtureSession(account.accountId) };
  };
  const send = (cookie: string, command: Body) => h.call('/api/v1/takeover/commands', 'POST', command, cookie);
  const ok = async (cookie: string, command: Body) => {
    const response = await send(cookie, command);
    assert.equal(response.statusCode, 200, JSON.stringify(command) + response.body);
    return response.json() as { id: string };
  };
  const refused = async (cookie: string, command: Body, error: string) => {
    const response = await send(cookie, command);
    assert.equal(response.json().error, error, JSON.stringify(command) + response.body);
  };

  await mandatesInProgress(pool, config, organisation, technical, send, local);

  const state = await takeoverState(pool, organisation);
  assert.equal(state.mode, 'existing');
  assert.equal(state.foundedOn, '2014-03-10');
  assert.equal(state.operatingFrom, civilToday());
  await assert.rejects(assertDomainReady(pool, organisation, 'governance'), /TAKEOVER_INCOMPLETE/);
  // The form names the function as the statutes do; no code is typed.
  const offered = (await h.call('/takeover?lang=fr&domain=governance', 'GET', undefined, technical)).body;
  assert.match(offered, /<select id="mandate-office" name="office" required>[\s\S]*value="bureau\|president">/);
  assert.doesNotMatch(offered, /name="organ"|name="function"/);

  // The technical account prepares governance: it declares, and can neither verify, close nor touch another domain.
  const election = {
    action: 'takeover.record', domain: 'governance', subjectType: 'minutes', subjectId: 'ag-2025',
    label: 'PV de l’assemblée élective (fictif)', originDate: '2025-01-15', provenance: 'certified-copy', evidence: 'PV-2025-01',
  };
  const declared = (await ok(technical, election)).id;
  await refused(technical, election, 'DUPLICATE_SUSPECTED');
  await refused(technical, { ...election, subjectId: 'futur', originDate: '2999-01-01' }, 'INVALID_DATE_RANGE');
  await refused(technical, { ...election, domain: 'members' }, 'IDENTITY_ACCESS_DENIED');
  const verify = { action: 'takeover.verify', recordId: declared, verdict: 'verified', reference: 'CONTROLE-1' };
  await refused(technical, verify, 'IDENTITY_ACCESS_DENIED');
  const close = { action: 'takeover.domain', domain: 'governance', state: 'complete', reference: 'CLOTURE-1' };
  await refused(technical, close, 'IDENTITY_ACCESS_DENIED');
  await assert.rejects(local(close), /TAKEOVER_INCOMPLETE/);

  // The date is not established: it stays empty rather than being set to the installation day.
  const unknown = await local({ ...election, subjectId: 'registre', label: 'Registre ancien (fictif)', originDate: undefined }) as
    { id: string };
  await assert.rejects(local({ ...verify, recordId: unknown.id }), /TAKEOVER_SELF_VERIFICATION/);
  await local({ ...verify, recordId: unknown.id }, 'RECETTE-CONTROLEUR');
  await local(verify);
  const [rows] = await pool.query<(RowDataPacket & { subject_id: string; origin_date: string | null; recorded_at: string })[]>(
    "SELECT subject_id,origin_date,recorded_at FROM takeover_record WHERE subject_id IN ('ag-2025','registre') ORDER BY subject_id");
  assert.deepEqual(rows.map((row) => row.origin_date), ['2025-01-15', null]);
  assert.ok(rows.every((row) => row.recorded_at.startsWith(civilToday().slice(0, 4))));
  await local(close);
  await assertDomainReady(pool, organisation, 'governance');
  await refused(technical, { ...election, subjectId: 'apres' }, 'IDENTITY_ACCESS_DENIED');

  // Nominal officers take over their own domain; nobody verifies their own declaration.
  const secretary = await user('secretaire');
  const controller = await user('controleur');
  await h.mandate(secretary.personId, 'people.manage');
  await h.mandate(secretary.personId, 'membership.manage');
  await h.mandate(controller.personId, 'membership.manage');
  const member = {
    action: 'takeover.record', domain: 'members', subjectType: 'register', label: 'Registre des adhérents (fictif)',
    originDate: '2019-09-01', provenance: 'register', evidence: 'REG-ADH',
  };
  await refused(controller.cookie, member, 'IDENTITY_ACCESS_DENIED');
  const record = (await ok(secretary.cookie, member)).id;
  await refused(secretary.cookie, { ...verify, recordId: record }, 'TAKEOVER_SELF_VERIFICATION');
  await ok(controller.cookie, { ...verify, recordId: record });
  await ok(controller.cookie, { ...close, domain: 'members' });
  await assertDomainReady(pool, organisation, 'members');
  await assert.rejects(assertDomainReady(pool, organisation, 'receivables'), /TAKEOVER_INCOMPLETE/);
  // Contesting a verified element afterwards reopens the closed domain.
  await ok(controller.cookie, { ...verify, recordId: record, verdict: 'disputed' });
  await assert.rejects(assertDomainReady(pool, organisation, 'members'), /TAKEOVER_INCOMPLETE/);
  await ok(controller.cookie, { ...verify, recordId: record });
  await ok(controller.cookie, { ...close, domain: 'members' });
  await assertDomainReady(pool, organisation, 'members');
  // Something unverified arriving later reopens the domain.
  await ok(secretary.cookie, { ...member, label: 'Feuille retrouvée (fictive)' });
  await assert.rejects(assertDomainReady(pool, organisation, 'members'), /TAKEOVER_INCOMPLETE/);

  // The centre: the technical account never reads another domain; pages render in both languages.
  const view = await h.call('/api/v1/takeover?domain=members', 'GET', undefined, technical);
  assert.equal(view.json().records.length, 0, view.body);
  for (const lang of ['fr', 'ar']) {
    const page = await h.call('/takeover?lang=' + lang + '&domain=members', 'GET', undefined, secretary.cookie);
    assert.equal(page.statusCode, 200, page.body);
    assert.match(page.body, lang === 'fr' ? /Reprise de l’existant/ : /استلام الوضع القائم/);
    assert.match(page.body, /Registre des adhérents \(fictif\)/);
  }
  const stranger = await user('adherent');
  assert.equal((await h.call('/takeover', 'GET', undefined, stranger.cookie)).statusCode, 403);
}
