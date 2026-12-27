import assert from 'node:assert/strict';
import type { FastifyInstance } from 'fastify';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { AssociationConfig } from '../../apps/nassij/src/config.ts';
import { operateTakeover } from '../../apps/nassij/src/takeover/commands.ts';
import { assertDomainReady, takeoverState } from '../../apps/nassij/src/takeover/records.ts';
import { civilToday } from '../../apps/nassij/src/profile.ts';
import { harness } from './identity-consolidation.ts';

type Body = Record<string, unknown>;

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

  const state = await takeoverState(pool, organisation);
  assert.equal(state.mode, 'existing');
  assert.equal(state.foundedOn, '2014-03-10');
  assert.equal(state.operatingFrom, civilToday());
  await assert.rejects(assertDomainReady(pool, organisation, 'governance'), /TAKEOVER_INCOMPLETE/);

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
    'SELECT subject_id,origin_date,recorded_at FROM takeover_record ORDER BY subject_id');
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
