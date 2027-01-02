// D-135: the acts of the server operator, proposed from the browser and countersigned by the designated person.
import assert from 'node:assert/strict';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { FastifyInstance } from 'fastify';
import { Secret } from 'otpauth';
import type { AssociationConfig } from '../../apps/nassij/src/config.ts';
import { authenticator } from '../../apps/nassij/src/identity/factor.ts';
import { insertGrant, operatePeople } from '../../apps/nassij/src/identity/people.ts';
import { civilToday } from '../../apps/nassij/src/profile.ts';
import { operateTakeover } from '../../apps/nassij/src/takeover/commands.ts';
import { recetteFramework } from '../../scripts/recette-governance.ts';
import { baseInstallation } from '../scenarios.ts';
import { previousStepTimestamp } from './totp.ts';

export async function operatorScenarios(app: FastifyInstance, pool: Pool, config: AssociationConfig) {
  const password = 'Phrase fictive de test, suffisamment longue';
  const channel = { channel: 'local', evidence: 'RECETTE-OPERATEUR' } as const;
  let ip = 1;
  const post = (url: string, fields: Record<string, string>, cookie?: string) => app.inject({
    method: 'POST', url, remoteAddress: '198.51.100.' + (ip++ % 240 + 1), payload: new URLSearchParams(fields).toString(),
    headers: { origin: config.origin, 'content-type': 'application/x-www-form-urlencoded', ...(cookie ? { cookie } : {}) },
  });
  const get = (url: string, cookie?: string) => app.inject({ url, headers: cookie ? { cookie } : {} });
  const reason = (response: Awaited<ReturnType<typeof post>>) =>
    /error=([A-Z_]+)/.exec(String(response.headers.location))?.[1];
  const signedIn = async (email: string, used: string, invitation: string) => {
    const start = await app.inject({ method: 'POST', url: '/api/v1/identity/enrol/start',
      headers: { origin: config.origin }, payload: { invitation } });
    assert.equal(start.statusCode, 200, start.body);
    const totp = authenticator(Secret.fromBase32(start.json().setupKey), email);
    const done = await app.inject({ method: 'POST', url: '/api/v1/identity/enrol/complete',
      headers: { origin: config.origin },
      payload: { invitation, password: used, otp: totp.generate({ timestamp: await previousStepTimestamp() }) } });
    assert.equal(done.statusCode, 204, done.body);
    const login = await app.inject({ method: 'POST', url: '/login', headers: { origin: config.origin },
      payload: { email, password: used, otp: totp.generate() } });
    assert.equal(login.statusCode, 303, login.body);
    return String(login.headers['set-cookie']).split(';')[0]!;
  };
  const count = async (table: string) => Number((await pool.query<(RowDataPacket & { total: number })[]>(
    'SELECT COUNT(*) AS total FROM ' + table))[0][0]!.total);

  const technical = await operatePeople(pool, config,
    { action: 'technical.enrol', email: baseInstallation.email, reference: 'RECETTE' }, channel);
  assert.ok('invitation' in technical && typeof technical.invitation === 'string');
  const admin = await signedIn(baseInstallation.email, baseInstallation.password, technical.invitation);

  assert.equal((await get('/operator')).statusCode, 401);
  const proof = { secret: config.setupSecret, evidence: 'PV-FICTIF' };
  const invite = { ...proof, name: 'Vérificatrice fictive', email: 'verificatrice@example.invalid' };
  assert.equal(reason(await post('/operator/invite', { ...invite, secret: 'inexact' }, admin)), 'SETUP_ACCESS_DENIED');
  const invited = await post('/operator/invite', invite, admin);
  assert.equal(invited.statusCode, 200, invited.body);
  const verifier = await signedIn(invite.email, password, /<code dir="ltr">([A-Za-z0-9_-]{43})<\/code>/.exec(invited.body)![1]!);
  assert.equal((await get('/operator', verifier)).statusCode, 403);
  const personId = async (name: string) => (await pool.query<(RowDataPacket & { id: string })[]>(
    'SELECT id FROM identity_person WHERE name=?', [name]))[0][0]!.id;
  const verifierPersonId = await personId(invite.name);
  const beneficiary = await operatePeople(pool, config,
    { action: 'person.create', name: 'Bénéficiaire fictive', reference: 'RECETTE' }, channel);
  assert.ok('id' in beneficiary && typeof beneficiary.id === 'string');

  const day = 86_400_000;
  const on = (offset: number) => civilToday(new Date(Date.now() + offset * day));
  const mandate = { ...proof, kind: 'mandate', verifierPersonId, personId: beneficiary.id, permission: 'people.manage',
    functionLabel: 'Désignation de recette', startsOn: on(-1), endsOn: on(30) };
  assert.equal(reason(await post('/operator/propose', { ...mandate, personId: verifierPersonId }, admin)),
    'DECIDER_CONFLICT');
  assert.equal(reason(await post('/operator/propose', { ...mandate, secret: '' }, admin)), 'SETUP_ACCESS_DENIED');
  const framework = { ...proof, kind: 'framework', verifierPersonId, effectiveFrom: '2025-01-01',
    rules: JSON.stringify(recetteFramework('association')) };
  // The statutory framework is chosen as a file: nothing is typed or pasted.
  const withFile = () => {
    const { rules, ...fields } = framework;
    const body = Object.entries(fields).map(([name, value]) =>
      '--recette\r\nContent-Disposition: form-data; name="' + name + '"\r\n\r\n' + value + '\r\n').join('') +
      '--recette\r\nContent-Disposition: form-data; name="rules"; filename="referentiel.json"\r\n' +
      'Content-Type: application/json\r\n\r\n' + rules + '\r\n--recette--\r\n';
    return app.inject({ method: 'POST', url: '/operator/propose', payload: body,
      headers: { origin: config.origin, cookie: admin, 'content-type': 'multipart/form-data; boundary=recette' } });
  };
  for (const send of [() => post('/operator/propose', mandate, admin), withFile]) {
    const proposed = await send();
    assert.equal(proposed.statusCode, 303, proposed.body);
    assert.equal(reason(proposed), undefined);
  }
  const ids = async () => (await pool.query<(RowDataPacket & { id: string; kind: string })[]>(
    "SELECT id,kind FROM operator_request WHERE state='proposed'"))[0];
  const proposed = await ids();
  const idOf = (kind: string) => proposed.find((request) => request.kind === kind)!.id;
  const grants = await count('identity_grant');
  const frameworks = await count('governance_framework');

  // Nothing has taken effect, and the technical account cannot countersign its own proposal.
  assert.equal((await post('/countersign', { id: idOf('mandate'), verdict: 'apply', checked: 'yes' }, admin)).statusCode, 403);
  assert.match((await get('/countersign', verifier)).body, /Bénéficiaire fictive/);
  assert.equal(reason(await post('/countersign', { id: idOf('mandate'), verdict: 'apply' }, verifier)), 'INVALID_INPUT');
  assert.equal(await count('identity_grant'), grants);
  for (const kind of ['mandate', 'framework']) {
    assert.equal(reason(await post('/countersign', { id: idOf(kind), verdict: 'apply', checked: 'yes' }, verifier)), undefined);
  }
  assert.equal(await count('identity_grant'), grants + 1);
  assert.equal(await count('governance_framework'), frameworks + 1);
  assert.equal(reason(await post('/countersign', { id: idOf('mandate'), verdict: 'apply', checked: 'yes' }, verifier)),
    'REQUEST_STATE_CONFLICT');
  assert.equal(await count('identity_grant'), grants + 1);

  // The same framework typed from the statutes, without any file: refused values come back, then another person checks.
  const typed: Record<string, string> = { ...proof, verifierPersonId, effectiveFrom: '2025-06-01', nature: 'association',
    statutes: 'Statuts fictifs saisis', law: 'Loi 12-06', bureau_fn1_way: 'election', bureau_fn1_seats: '1',
    bureau_fn1_term: '48', 'bureau_fn1_governance-manage': 'yes', 'bureau_fn1_meeting-manage': 'yes',
    bureau_fn1_fr: 'Président', bureau_fn1_ar: 'الرئيس' };
  for (const [key, fr, ar] of [['ag', 'Assemblée générale', 'الجمعية العامة'], ['bureau', 'Bureau', 'المكتب']] as const) {
    Object.assign(typed, { [key + '_fr']: fr, [key + '_ar']: ar, [key + '_article']: '9', [key + '_ordinary']: '15',
      [key + '_extraordinary']: '8', [key + '_num']: '1', [key + '_den']: '2', [key + '_majority']: 'votes-cast',
      [key + '_proxies']: '1' });
  }
  const blank = await get('/operator/framework', admin);
  assert.equal(blank.statusCode, 200, blank.body);
  assert.doesNotMatch(blank.body, /type="file"|value="15"/);
  assert.equal((await get('/operator/framework', verifier)).statusCode, 403);
  const incomplete = await post('/operator/framework', { ...typed, bureau_num: '' }, admin);
  assert.equal(incomplete.statusCode, 422, incomplete.body);
  assert.match(incomplete.body, /value="Statuts fictifs saisis"/);
  assert.equal(incomplete.body.includes(config.setupSecret), false);
  const sent = await post('/operator/framework', typed, admin);
  assert.equal(sent.statusCode, 303, sent.body);
  const [written] = await ids();
  assert.match((await get('/countersign', verifier)).body, /Président[\s\S]*Statuts fictifs saisis/);
  assert.equal(reason(await post('/countersign', { id: written!.id, verdict: 'apply', checked: 'yes' }, verifier)), undefined);
  assert.equal(await count('governance_framework'), frameworks + 2);

  // Succession without handover and without any reachable holder: the operator proposes, someone else countersigns,
  // and the former holder's rights, delegations and sessions end.
  const record = async (command: Record<string, unknown>) => {
    const result = await operatePeople(pool, config, { ...command, reference: 'RECETTE' }, channel);
    return result as { id?: string; invitation?: string };
  };
  const former = (await record({ action: 'person.create', name: 'Ancien trésorier injoignable' })).id!;
  const deputy = (await record({ action: 'person.create', name: 'Adjoint délégataire fictif' })).id!;
  const oldCookie = await signedIn('ancien@example.invalid', password,
    (await record({ action: 'account.invite', personId: former, email: 'ancien@example.invalid' })).invitation!);
  const held = (await record({ action: 'mandate.record', personId: former, permission: 'people.manage',
    functionLabel: 'Ancienne désignation', startsAt: on(-10) + 'T00:00:00.000Z', endsAt: on(200) + 'T00:00:00.000Z' })).id!;
  const db = await pool.getConnection();
  try {
    await insertGrant(db, { id: '00000000-0000-4000-8000-000000000078', personId: deputy, parent: held,
      functionLabel: 'Délégation fictive', permission: 'people.manage', familyId: null, organId: null,
      startsAt: on(-5) + ' 00:00:00', endsAt: on(100) + ' 00:00:00', reference: 'RECETTE' });
  } finally {
    db.release();
  }
  const live = async () => Number((await pool.query<(RowDataPacket & { total: number })[]>(
    'SELECT COUNT(*) AS total FROM identity_grant WHERE person_id IN (?,?) AND revoked_at IS NULL',
    [former, deputy]))[0][0]!.total);
  assert.equal((await get('/identity', oldCookie)).statusCode, 200);
  const withdrawal = { ...proof, kind: 'withdrawal', verifierPersonId, personId: former };
  assert.equal(reason(await post('/operator/propose', { ...withdrawal, personId: verifierPersonId }, admin)),
    'DECIDER_CONFLICT');
  assert.equal(reason(await post('/operator/propose', withdrawal, admin)), undefined);
  const [pending] = await ids();
  assert.equal(await live(), 2);
  const review = (await get('/countersign', verifier)).body;
  assert.match(review, /Ancien trésorier injoignable/);
  assert.doesNotMatch(review, /access\.revoke|personId&quot;|<pre/);
  assert.equal(reason(await post('/countersign', { id: pending!.id, verdict: 'apply', checked: 'yes' }, oldCookie)), 'NOT_FOUND');
  assert.equal(reason(await post('/countersign', { id: pending!.id, verdict: 'apply', checked: 'yes' }, verifier)), undefined);
  assert.equal(await live(), 0);
  const closed = await get('/identity', oldCookie);
  assert.equal(closed.statusCode, 303, closed.body);
  assert.equal(closed.headers.location, '/?lang=fr');
  const before = await count('identity_grant');
  await assert.rejects(operatePeople(pool, config, { action: 'access.revoke', personId: former, reference: 'RECETTE' },
    { channel: 'http', session: verifier.split('=')[1]! }), /IDENTITY_ACCESS_DENIED/);
  assert.equal(await count('identity_grant'), before);

  // A mandate taken over: rights follow its verification, then the same countersignature.
  await operateTakeover(pool, config, { action: 'takeover.declare', operatingFrom: on(0), reference: 'RECETTE' }, channel);
  const declared = await operateTakeover(pool, config, { action: 'takeover.mandate', person: 'Présidente fictive',
    organ: 'bureau', function: 'president', electedOn: on(-400), startsOn: on(-399), endsOn: on(300),
    provenance: 'certified-copy', evidence: 'PV-ELECTION' }, channel);
  assert.ok(declared && 'id' in declared && typeof declared.id === 'string');
  const takeover = { ...proof, kind: 'takeover', verifierPersonId, recordId: declared.id, permissions: 'governance.manage' };
  assert.equal(reason(await post('/operator/propose', takeover, admin)), 'TAKEOVER_VERIFICATION_REQUIRED');
  await operateTakeover(pool, config,
    { action: 'takeover.verify', recordId: declared.id, verdict: 'verified', reference: 'CONTROLE-PV' },
    { channel: 'local', evidence: 'RECETTE-CONTROLEUR' });
  assert.equal(reason(await post('/operator/propose', takeover, admin)), undefined);
  const [waiting] = await ids();
  assert.equal(await count('governance_office'), 0);
  assert.equal(reason(await post('/countersign', { id: waiting!.id, verdict: 'apply', checked: 'yes' }, verifier)), undefined);
  assert.equal(await count('governance_office'), 1);
  assert.equal(await count('identity_grant'), before + 1);

  // A refusal leaves no trace in the registers it would have changed.
  assert.equal(reason(await post('/operator/propose', mandate, admin)), undefined);
  const [refused] = await ids();
  assert.equal(reason(await post('/countersign', { id: refused!.id, verdict: 'reject' }, verifier)), undefined);
  assert.equal(await count('identity_grant'), before + 1);
  assert.match((await get('/operator?lang=ar', admin)).body, /مرفوضة/);
}
