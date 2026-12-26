import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { readFile, unlink } from 'node:fs/promises';
import type { FastifyInstance } from 'fastify';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { Secret } from 'otpauth';
import type { AssociationConfig } from '../../apps/nassij/src/config.ts';
import { authenticator } from '../../apps/nassij/src/identity/factor.ts';
import { operatePeople } from '../../apps/nassij/src/identity/people.ts';
import { tokenDigest } from '../../apps/nassij/src/session.ts';
import { previousStepTimestamp } from './totp.ts';

type DatabaseConnection = { host: string; port: number; database: string; user: string; password: string };

export function harness(app: FastifyInstance, pool: Pool, config: AssociationConfig) {
  const operator = { channel: 'local', evidence: 'RECETTE-OPERATEUR' } as const;
  const local = (body: object) => operatePeople(pool, config, body, operator);
  const reference = 'RECETTE-PREUVE';
  const password = 'Phrase de recette nominative et temporaire';
  const dates = { startsAt: new Date(Date.now() - 3_600_000).toISOString(), endsAt: new Date(Date.now() + 3_600_000).toISOString() };
  let ip = 0;
  const call = (url: string, method: 'GET' | 'POST', payload?: object, cookie?: string) =>
    app.inject({ url, method, payload, remoteAddress: '192.0.2.' + (++ip % 250 + 1),
      headers: { origin: config.origin, ...(cookie ? { cookie } : {}) } });

  const create = async (action: 'person.create' | 'family.create', name: string) => {
    const result = await local({ action, name, reference });
    assert.ok('id' in result && typeof result.id === 'string');
    return result.id;
  };

  const consume = async (invitation: string, email: string) => {
    const setup = await call('/api/v1/identity/enrol/start', 'POST', { invitation });
    assert.equal(setup.statusCode, 200, setup.body);
    const totp = authenticator(Secret.fromBase32(setup.json().setupKey), email);
    const response = await call('/api/v1/identity/enrol/complete', 'POST',
      { invitation, password, otp: totp.generate({ timestamp: await previousStepTimestamp() }) });
    assert.equal(response.statusCode, 204, response.body);
    return totp;
  };

  const actor = async (name: string) => {
    const personId = await create('person.create', name);
    const email = name + '@example.invalid';
    const result = await local({ action: 'account.invite', reference, personId, email });
    assert.ok('invitation' in result && typeof result.invitation === 'string');
    return { personId, accountId: result.accountId, email, totp: await consume(result.invitation, email) };
  };

  const login = async (email: string, totp: ReturnType<typeof authenticator>, shift = 0) => {
    const reply = await call('/login', 'POST', { email, password, otp: totp.generate({ timestamp: Date.now() + shift }) });
    assert.equal(reply.statusCode, 303, reply.body);
    return String(reply.headers['set-cookie']).split(';')[0]!;
  };

  // A fixture session for authorization tests that exercise numerous successive revocations.
  const fixtureSession = async (accountId: string) => {
    const opaque = randomBytes(32).toString('base64url');
    await pool.execute('INSERT INTO session VALUES (?,?,UTC_TIMESTAMP(3)+INTERVAL 1 HOUR)', [tokenDigest(opaque), accountId]);
    return (config.origin.startsWith('https:') ? '__Host-nassij=' : 'nassij-recette-loopback=') + opaque;
  };

  const mandate = async (personId: string, permission: string, familyId?: string) => {
    const result = await local({ action: 'mandate.record', personId, permission, familyId,
      functionLabel: 'Mandat fictif', reference, ...dates });
    assert.ok('id' in result && typeof result.id === 'string');
    return result.id;
  };

  const represent = async (personId: string, agentId: string, familyId: string, kind: 'represent' | 'pay' | 'consult' = 'represent') => {
    const result = await local({ action: 'authority.record', personId, agentId, familyId, kind, reference, ...dates });
    assert.ok('id' in result && typeof result.id === 'string');
    return result.id;
  };

  const familyAction = (cookie: string, input: object) => call('/api/v1/identity/family', 'POST', { ...input, reference }, cookie);
  return { actor, call, consume, create, dates, familyAction, fixtureSession, local, login, mandate, password, represent };
}

export async function recoveryConsolidation(
  app: FastifyInstance, pool: Pool, config: AssociationConfig, database: DatabaseConnection, root: string,
  expiredLicence: string,
) {
  const h = harness(app, pool, config);
  const valid = await h.actor('recette-valide');
  const expired = await h.actor('recette-expiree');
  const invalid = await h.actor('recette-invalidee');
  const missing = await h.actor('recette-publication');
  const manager = await h.actor('recette-gestion');
  const unregistered = await h.create('person.create', 'Dossier fictif sans compte actif');
  const invitationOnly = await h.local({ action: 'account.invite', personId: unregistered,
    email: 'invitation-seule@example.invalid', reference: 'RECETTE-INVITATION' });
  assert.ok('invitation' in invitationOnly);
  for (const user of [valid, expired, invalid, missing]) await h.mandate(user.personId, 'archives.read');
  await h.mandate(manager.personId, 'people.manage');
  const managerSession = await h.fixtureSession(manager.accountId);
  const [installed] = await pool.query<(RowDataPacket & { licence_token: string })[]>(
    'SELECT licence_token FROM installation WHERE singleton=1',
  );
  assert.ok(installed[0]?.licence_token);
  const local = (accountId: string) => h.local({ action: 'account.recover', accountId, reference: 'RECETTE-RECUPERATION' });

  assert.equal((await h.call('/api/v1/identity/administration', 'POST',
    { action: 'account.recover', accountId: valid.accountId, reference: 'RECETTE-PREUVE' }, managerSession)).statusCode, 403);
  await assert.rejects(operatePeople(pool, config, { action: 'account.recover', accountId: valid.accountId, reference: 'RECETTE' },
    { channel: 'local', evidence: '' }), /OPERATOR_PROOF_REQUIRED/);

  const results = [
    { user: valid, token: undefined },
    { user: expired, token: expiredLicence },
    { user: invalid, token: 'licence-invalide-de-recette' },
  ];
  for (const { user, token } of results) {
    if (token) await pool.execute('UPDATE installation SET licence_token=? WHERE singleton=1', [token]);
    const formerSession = await h.fixtureSession(user.accountId);
    const first = await local(user.accountId);
    const fresh = await local(user.accountId);
    assert.ok('invitation' in first && 'invitation' in fresh);
    assert.equal((await h.call('/api/v1/identity/me', 'GET', undefined, formerSession)).statusCode, 401);
    assert.equal((await h.call('/api/v1/identity/enrol/start', 'POST', { invitation: first.invitation })).statusCode, 403);
    const newFactor = await h.consume(fresh.invitation, user.email);
    assert.notEqual(newFactor.secret.base32, user.totp.secret.base32);
    const obsoleteCode = user.totp.generate();
    assert.equal((await h.call('/login', 'POST', { email: user.email, password: h.password, otp: obsoleteCode })).statusCode, 401);
    const recovered = await h.login(user.email, newFactor);
    assert.equal((await h.call('/api/v1/identity/me', 'GET', undefined, recovered)).json().person.id, user.personId);
    assert.equal((await h.call('/api/v1/identity/archive', 'POST', {}, recovered)).statusCode, 200);
    if (token) {
      const mutation = await h.call('/api/v1/identity/administration', 'POST',
        { action: 'person.create', name: 'RECETTE-REFUS', reference: 'RECETTE-PREUVE' }, managerSession);
      assert.equal(mutation.statusCode, 409);
      assert.equal(mutation.json().error, 'LICENCE_MUTATIONS_UNAVAILABLE');
    }
    const [grants] = await pool.execute<(RowDataPacket & { permission: string })[]>(
      'SELECT permission FROM identity_grant WHERE person_id=?', [user.personId],
    );
    assert.deepEqual(grants.map((grant) => grant.permission), ['archives.read']);
  }

  await h.local({ action: 'account.disable', accountId: valid.accountId, reference: 'RECETTE-SUSPENDU' });
  await assert.rejects(local(valid.accountId), /RECOVERY_ACCOUNT_UNAVAILABLE/);

  const cli = async (payload: object) => {
    const command = spawn(process.execPath, ['dist/apps/nassij/src/identity/operate.js'], {
      cwd: root, env: {
        ...process.env, NASSIJ_DB_HOST: database.host, NASSIJ_DB_PORT: String(database.port), NASSIJ_DB_NAME: database.database,
        NASSIJ_DB_USER: database.user, NASSIJ_DB_PASSWORD: database.password, NASSIJ_MODE: config.mode,
        NASSIJ_IDENTITY_KEY: config.identityKey?.toString('base64url'), NASSIJ_INSTALLATION_ID: config.installationId,
        NASSIJ_PRIVATE_STORAGE: config.privateStorage, NASSIJ_SETUP_SECRET: config.setupSecret,
        NASSIJ_TRUST_FILE: '/recette/publication-absente', NASSIJ_REGULATORY_FILE: '/recette/referentiel-inaccessible',
      },
    });
    let output = '';
    let failure = '';
    command.stdout.on('data', (data: Buffer) => { output += data.toString(); });
    command.stderr.on('data', (data: Buffer) => { failure += data.toString(); });
    command.stdin.end(JSON.stringify(payload));
    const [code] = await once(command, 'close');
    return { code, output: output.trim(), failure: failure.trim() };
  };

  // A valid licence cannot restore mutation access when the publisher checkpoint has advanced
  // beyond the files available to this process. The command below has no readable publications.
  await pool.execute('UPDATE installation SET licence_token=? WHERE singleton=1', [installed[0].licence_token]);
  await pool.execute("UPDATE publisher_checkpoint SET sequence=2 WHERE purpose='nassij-regulatory-v1'");
  const blocked = await h.call('/api/v1/identity/administration', 'POST',
    { action: 'person.create', name: 'RECETTE-ANCIEN-PROCESSUS', reference: 'RECETTE-PREUVE' }, managerSession);
  assert.equal(blocked.statusCode, 409);
  assert.equal(blocked.json().error, 'REGULATORY_CONTEXT_STALE');
  const initial = await cli({ mode: 'recover-start', invitation: invitationOnly.invitation });
  assert.equal(initial.failure, 'INVITATION_INVALID');
  assert.equal((await cli({ mode: 'recover', accountId: invitationOnly.accountId,
    reference: 'RECETTE', operatorEvidence: 'RECETTE' })).failure, 'RECOVERY_ACCOUNT_UNAVAILABLE');
  const existing = await h.fixtureSession(missing.accountId);
  const issue = await cli({ mode: 'recover', accountId: missing.accountId, reference: 'RECETTE-SINISTRE', operatorEvidence: 'RECETTE' });
  assert.equal(issue.code, 0, issue.failure);
  const invitation = JSON.parse(issue.output).invitation;
  assert.equal((await h.call('/api/v1/identity/me', 'GET', undefined, existing)).statusCode, 401);
  const factor = await cli({ mode: 'recover-start', invitation });
  assert.equal(factor.code, 0, factor.failure);
  const totp = authenticator(Secret.fromBase32(JSON.parse(factor.output).setupKey), missing.email);
  const final = await cli({ mode: 'recover-complete', invitation, password: h.password,
    otp: totp.generate({ timestamp: await previousStepTimestamp() }) });
  assert.equal(final.code, 0, final.failure);
  assert.equal((await cli({ mode: 'recover-start', invitation })).failure, 'INVITATION_INVALID');
  const archive = await cli({ mode: 'archive', incident: 'RECETTE-SINISTRE',
    credentials: { email: missing.email, password: h.password, otp: totp.generate() } });
  assert.equal(archive.code, 0, archive.failure);
  try {
    const document = JSON.parse(await readFile(archive.output, 'utf8'));
    assert.ok(document.events.some((event: { action: string; reference: string }) =>
      event.action === 'identity.recovered' && event.reference === 'RECETTE-SINISTRE'));
    assert.ok(document.events.some((event: { action: string }) => event.action === 'identity.archive-recovery'));
  } finally {
    await unlink(archive.output);
  }
}

export async function familyAndDecisionConsolidation(app: FastifyInstance, pool: Pool, config: AssociationConfig) {
  const h = harness(app, pool, config);
  const subject = await h.actor('dossier-consolide');
  const firstAgent = await h.actor('mandataire-consolide');
  const otherAgent = await h.actor('autre-mandataire');
  const global = await h.actor('decideur-global');
  const scoped = await h.actor('decideur-scopes');
  const a = await h.create('family.create', 'RECETTE-ORIGINE');
  const b = await h.create('family.create', 'RECETTE-DESTINATION');
  const globalBasis = await h.mandate(global.personId, 'family.decide');
  await h.mandate(global.personId, 'access.delegate');
  await h.mandate(global.personId, 'archives.read');
  for (const family of [a, b]) await h.mandate(subject.personId, 'family.request', family);
  for (const agent of [firstAgent, otherAgent]) await h.mandate(agent.personId, 'family.request', b);
  const globalCookie = await h.fixtureSession(global.accountId);
  const firstCookie = await h.login(firstAgent.email, firstAgent.totp);
  const otherCookie = await h.fixtureSession(otherAgent.accountId);
  let subjectCookie = await h.fixtureSession(subject.accountId);
  let scopedCookie = await h.fixtureSession(scoped.accountId);
  const submit = async (cookie: string, targetFamilyId: string) => {
    const reply = await h.familyAction(cookie, { action: 'submit', personId: subject.personId, targetFamilyId });
    assert.equal(reply.statusCode, 200, reply.body);
    return reply.json().id as string;
  };
  const act = (cookie: string, requestId: string, action: string) => h.familyAction(cookie, { action, requestId,
    ...(action === 'approve' ? { effectiveAt: new Date(Date.now() + 25).toISOString() } : {}) });
  const apply = async (cookie: string, id: string) => {
    await new Promise((resolve) => setTimeout(resolve, 60));
    return act(cookie, id, 'apply');
  };
  const requests = async (cookie: string) => {
    const reply = await h.call('/api/v1/identity/me', 'GET', undefined, cookie);
    assert.equal(reply.statusCode, 200, reply.body);
    return reply.json().requests.map((item: { id: string }) => item.id) as string[];
  };
  const approvals = async (id: string) => {
    const [evidence] = await pool.execute<(RowDataPacket & { basis: string | object })[]>(
      `SELECT evidence.basis FROM family_transition t JOIN family_transition_authorization evidence ON evidence.transition_id=t.id
       WHERE t.request_id=? AND t.next_state='approved' ORDER BY t.id`, [id],
    );
    return evidence.map((row) => (typeof row.basis === 'string' ? JSON.parse(row.basis) : row.basis) as {
      requiredScopes: string[];
      grants: { id: string; familyId: string | null; reference: string; permission: string; parentMandate: { id: string } | null }[];
    });
  };
  const join = await submit(subjectCookie, a);
  assert.equal((await act(globalCookie, join, 'approve')).statusCode, 200);
  assert.equal((await apply(globalCookie, join)).statusCode, 200);
  assert.deepEqual((await approvals(join))[0]?.grants.map((grant) => grant.id), [globalBasis]);
  subjectCookie = await h.fixtureSession(subject.accountId);
  const origin = await h.represent(subject.personId, firstAgent.personId, a);
  const destination = await h.represent(subject.personId, firstAgent.personId, b);
  await h.represent(subject.personId, otherAgent.personId, a, 'pay');
  await h.represent(subject.personId, otherAgent.personId, b);
  assert.equal((await h.call('/api/v1/identity/me', 'GET', undefined, otherCookie)).json().members.length, 0);
  await h.represent(subject.personId, otherAgent.personId, a, 'consult');
  const consultation = (await h.call('/api/v1/identity/me', 'GET', undefined, otherCookie)).json().members[0];
  assert.equal(consultation.id, subject.personId);
  assert.equal(consultation.canRepresent, false);
  assert.equal(consultation.canConsult, true);
  assert.equal((await h.familyAction(otherCookie, { action: 'submit', personId: subject.personId, targetFamilyId: b })).statusCode, 403);

  const pending = await submit(firstCookie, b);
  assert.ok((await requests(firstCookie)).includes(pending));
  assert.match((await h.call('/identity?lang=fr', 'GET', undefined, firstCookie)).body, /Soumise/);
  await pool.execute('UPDATE family_authority SET ends_at=UTC_TIMESTAMP(3)-INTERVAL 1 SECOND WHERE id=?', [destination]);
  assert.ok(!(await requests(firstCookie)).includes(pending));
  assert.doesNotMatch((await h.call('/identity?lang=ar', 'GET', undefined, firstCookie)).body, /تم الإرسال/);
  assert.equal((await act(globalCookie, pending, 'approve')).statusCode, 403);
  await h.represent(subject.personId, firstAgent.personId, b);
  assert.ok(!(await requests(firstCookie)).includes(pending), 'Une nouvelle preuve ne réactive pas la demande précédente');
  assert.ok((await requests(subjectCookie)).includes(pending));
  assert.equal((await act(globalCookie, pending, 'reject')).statusCode, 200);

  const revoked = await submit(firstCookie, b);
  assert.equal((await act(globalCookie, revoked, 'approve')).statusCode, 200);
  await h.local({ action: 'authority.withdraw', authorityId: origin, reference: 'RECETTE-RETRAIT' });
  assert.equal((await h.call('/api/v1/identity/me', 'GET', undefined, firstCookie)).statusCode, 401);
  const signedAgain = await h.login(firstAgent.email, firstAgent.totp, 30000);
  assert.ok(!(await requests(signedAgain)).includes(revoked));
  const page = await h.call('/identity?lang=ar', 'GET', undefined, signedAgain);
  assert.match(page.body, /dir="rtl"/);
  assert.doesNotMatch(page.body, /تمت الموافقة/);
  assert.equal((await apply(globalCookie, revoked)).statusCode, 403);
  subjectCookie = await h.fixtureSession(subject.accountId);
  assert.ok((await requests(subjectCookie)).includes(revoked));
  assert.equal((await act(globalCookie, revoked, 'reject')).statusCode, 200);

  const sourceMandate = await h.mandate(scoped.personId, 'family.decide', a);
  const transfer = await submit(subjectCookie, b);
  assert.equal((await act(scopedCookie, transfer, 'approve')).statusCode, 403);
  const delegated = await h.call('/api/v1/identity/administration', 'POST',
    { action: 'delegation.record', mandateId: globalBasis, personId: scoped.personId, permission: 'family.decide',
      functionLabel: 'Fictif', familyId: b, ...h.dates, reference: 'RECETTE-DELEGATION' }, globalCookie);
  assert.equal(delegated.statusCode, 200, delegated.body);
  const dependent = delegated.json().id as string;
  assert.equal((await act(scopedCookie, transfer, 'approve')).statusCode, 200);
  let choices = await approvals(transfer);
  assert.deepEqual(choices[0]?.requiredScopes, [a, b].sort());
  assert.deepEqual(new Set(choices[0]?.grants.map((row) => row.id)), new Set([sourceMandate, dependent]));
  assert.equal(choices[0]?.grants.find((row) => row.id === dependent)?.parentMandate?.id, globalBasis);
  assert.equal(choices[0]?.grants.find((row) => row.id === dependent)?.reference, 'RECETTE-DELEGATION');

  await pool.execute('UPDATE identity_grant SET ends_at=UTC_TIMESTAMP(3)-INTERVAL 1 SECOND WHERE id=?', [dependent]);
  const replacement = await h.mandate(scoped.personId, 'family.decide', b);
  const mustReview = await apply(globalCookie, transfer);
  assert.equal(mustReview.statusCode, 409);
  assert.equal(mustReview.json().error, 'DECISION_REVIEW_REQUIRED');
  const reader = await h.call('/api/v1/identity/review', 'GET', undefined, globalCookie);
  assert.equal(reader.json().find((row: { id: string }) => row.id === transfer).reviewRequired, true);
  assert.match((await h.call('/identity/review?lang=fr', 'GET', undefined, globalCookie)).body, /doit être réexaminée/);

  assert.equal((await act(globalCookie, transfer, 'request-info')).statusCode, 200);
  assert.equal((await act(subjectCookie, transfer, 'resubmit')).statusCode, 200);
  assert.equal((await act(scopedCookie, transfer, 'approve')).statusCode, 200);
  choices = await approvals(transfer);
  assert.equal(choices.length, 2);
  assert.deepEqual(new Set(choices[1]?.grants.map((row) => row.id)), new Set([sourceMandate, replacement]));

  await h.local({ action: 'grant.withdraw', grantId: sourceMandate, reference: 'RECETTE-RETRAIT' });
  const newSource = await h.mandate(scoped.personId, 'family.decide', a);
  assert.equal((await apply(globalCookie, transfer)).json().error, 'DECISION_REVIEW_REQUIRED');
  assert.equal((await act(globalCookie, transfer, 'request-info')).statusCode, 200);
  assert.equal((await act(subjectCookie, transfer, 'resubmit')).statusCode, 200);
  scopedCookie = await h.fixtureSession(scoped.accountId);
  assert.equal((await act(scopedCookie, transfer, 'approve')).statusCode, 200);
  const automaticRetirement = await h.represent(subject.personId, otherAgent.personId, a);
  const execution = await Promise.all([apply(globalCookie, transfer), apply(scopedCookie, transfer)]);
  assert.deepEqual(execution.map((reply) => reply.statusCode).sort(), [200, 409]);
  assert.deepEqual(new Set((await approvals(transfer))[2]?.grants.map((row) => row.id)), new Set([newSource, replacement]));
  const [closed] = await pool.execute<(RowDataPacket & { revoked_at: string | null })[]>(
    'SELECT revoked_at FROM family_authority WHERE id=?', [automaticRetirement],
  );
  assert.ok(closed[0]?.revoked_at);
  subjectCookie = await h.fixtureSession(subject.accountId);

  const returned = await submit(subjectCookie, a);
  assert.equal((await act(globalCookie, returned, 'approve')).statusCode, 200);
  assert.equal((await apply(globalCookie, returned)).statusCode, 200);
  const postReturn = await h.call('/api/v1/identity/me', 'GET', undefined, await h.fixtureSession(otherAgent.accountId));
  assert.equal(postReturn.json().members.length, 0, 'Le retour ne réactive pas les anciennes preuves');
  const archive = await h.call('/api/v1/identity/archive', 'POST', {}, globalCookie);
  assert.equal(archive.statusCode, 200);
  assert.ok(archive.json().decisionEvidence.some((entry: { basis: { grants: { id: string }[] } }) =>
    entry.basis.grants.some((grant) => grant.id === dependent)), 'La délégation expirée reste dans les preuves');
  assert.equal(archive.json().links.filter((row: { ended_at: string | null; request_id: string }) =>
    row.request_id === transfer).length, 1);
}
