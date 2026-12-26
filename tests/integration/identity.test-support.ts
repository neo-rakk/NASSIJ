import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile, stat, unlink } from 'node:fs/promises';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { FastifyInstance } from 'fastify';
import { chromium } from 'playwright-core';
import { Secret } from 'otpauth';
import type { AssociationConfig } from '../../apps/nassij/src/config.ts';
import { authenticator } from '../../apps/nassij/src/identity/factor.ts';
import { operatePeople } from '../../apps/nassij/src/identity/people.ts';
import { previousStepTimestamp } from './totp.ts';

type Reply = Awaited<ReturnType<FastifyInstance['inject']>>;

export async function identityScenarios(app: FastifyInstance, pool: Pool, config: AssociationConfig, database: {
  host: string; port: number; database: string; user: string; password: string;
}, root: string) {
  const channel = { channel: 'local', evidence: 'DEMO-PV-1' } as const;
  const creates = async (name: string) => {
    const result = await operatePeople(pool, config, { action: 'person.create', name, reference: 'DEMO-DOSSIER' }, channel);
    assert.ok('id' in result && typeof result.id === 'string');
    return result.id;
  };
  const family = async (name: string) => {
    const result = await operatePeople(pool, config, { action: 'family.create', name, reference: 'DEMO-FAMILLE' }, channel);
    assert.ok('id' in result && typeof result.id === 'string');
    return result.id;
  };
  const owner = await creates('Noor Fictive');
  const ward = await creates('Rami Fictif');
  const other = await creates('Meriem Fictive');
  const reviewer = await creates('Sami Fictif');
  const delegate = await creates('Leïla Fictive');
  const outsider = await creates('Yanis Fictif');
  const first = await family('Espace A fictif');
  const second = await family('Espace B fictif');
  const term = { startsAt: new Date(Date.now() - 3600000).toISOString(), endsAt: new Date(Date.now() + 3600000).toISOString() };
  const mandate = async (personId: string, permission: string, familyId?: string) => {
    const result = await operatePeople(pool, config, { action: 'mandate.record', personId, permission, familyId,
      functionLabel: 'Désignation de recette', ...term, reference: 'DEMO-MANDAT' }, channel);
    assert.ok('id' in result && typeof result.id === 'string');
    return result.id;
  };
  const reviewGrant = await mandate(reviewer, 'family.decide');
  await mandate(reviewer, 'access.delegate');
  await mandate(reviewer, 'archives.read');
  await mandate(reviewer, 'membership.manage');
  await mandate(delegate, 'family.request', first);
  await mandate(owner, 'family.request', first);
  await mandate(owner, 'family.request', second);
  await mandate(ward, 'family.request', second);
  await mandate(outsider, 'family.decide', second);
  const password = 'Phrase fictive de test, suffisamment longue';
  let ip = 1;
  const call = async (url: string, method: 'GET' | 'POST', payload?: object, cookie?: string, origin = config.origin): Promise<Reply> =>
    app.inject({ url, method, remoteAddress: '192.0.2.' + (ip++ % 240 + 1), payload,
      headers: { origin, ...(cookie ? { cookie } : {}) } });

  const enroll = async (personId: string, label: string, preissued?: string) => {
    const email = label + '@example.invalid';
    const result = preissued ? { invitation: preissued } :
      await operatePeople(pool, config, { action: 'account.invite', personId, email, reference: 'DEMO-INVITATION' }, channel);
    assert.ok('invitation' in result && typeof result.invitation === 'string');
    const invitation = result.invitation;
    const setup = await call('/api/v1/identity/enrol/start', 'POST', { invitation });
    assert.equal(setup.statusCode, 200, setup.body);
    const totp = authenticator(Secret.fromBase32(setup.json().setupKey), label);
    const activated = await call('/api/v1/identity/enrol/complete', 'POST', {
      invitation, password, otp: totp.generate({ timestamp: await previousStepTimestamp() }),
    });
    assert.equal(activated.statusCode, 204, activated.body);
    assert.equal((await call('/api/v1/identity/enrol/start', 'POST', { invitation })).statusCode, 403);
    return { email, totp };
  };
  const signIn = async (account: Awaited<ReturnType<typeof enroll>>, offset = 0) => {
    const result = await call('/login', 'POST', { email: account.email, password,
      otp: account.totp.generate({ timestamp: Date.now() + offset }) });
    assert.equal(result.statusCode, 303, result.body);
    return String(result.headers['set-cookie']).split(';')[0]!;
  };
  const a = await enroll(owner, 'noor');
  const b = await enroll(ward, 'rami');
  const c = await enroll(reviewer, 'sami');
  const d = await enroll(delegate, 'leila');
  const e = await enroll(outsider, 'yanis');
  const r = await signIn(c);
  const o = await signIn(a);
  const w = await signIn(b);
  const delegated = await signIn(d);
  const out = await signIn(e);
  assert.equal((await call('/login', 'POST', { email: e.email, password })).statusCode, 401);
  assert.equal((await call('/login', 'POST', { email: e.email, password, otp: e.totp.generate() })).statusCode, 401);
  assert.equal((await call('/private/audit', 'GET', undefined, r)).statusCode, 403);
  assert.equal((await call('/private/export', 'POST', {}, r)).statusCode, 403);
  const administration = (body: object, cookie = r) => call('/api/v1/identity/administration', 'POST', body, cookie);
  const familyMutation = (body: object, cookie = o) => call('/api/v1/identity/family', 'POST', body, cookie);
  const request = { action: 'submit', personId: ward, targetFamilyId: first, reference: 'DEMO-DEMANDE' };
  assert.equal((await familyMutation(request)).statusCode, 403);
  const authority = async (kind: 'represent' | 'pay', familyId: string) =>
    operatePeople(pool, config, { action: 'authority.record', kind, personId: ward, agentId: owner, familyId, ...term,
      reference: 'DEMO-PREUVE' }, channel);
  await authority('pay', first);
  assert.equal((await familyMutation(request)).statusCode, 403);
  const representation = await authority('represent', first);
  assert.ok('id' in representation && typeof representation.id === 'string');
  await authority('represent', second);

  assert.equal((await administration({ action: 'mandate.record', permission: 'archives.read', personId: owner,
    functionLabel: 'Fictif', ...term, reference: 'DEMO' })).statusCode, 403);
  assert.equal((await administration({ action: 'membership.admit', personId: ward, paymentReference: 'RECETTE-COTISATION', reference: 'DEMO-ADH' })).statusCode, 200);
  assert.equal((await administration({ action: 'membership.admit', personId: ward, paymentReference: 'RECETTE-COTISATION', reference: 'DEMO-ADH' })).statusCode, 409);
  assert.equal((await administration({ action: 'delegation.record', mandateId: reviewGrant, permission: 'family.decide',
    personId: delegate, functionLabel: 'Délégation fictive', familyId: first, ...term, reference: 'DEMO-DELEG' })).statusCode, 200);
  assert.equal((await administration({ action: 'delegation.record', mandateId: reviewGrant, permission: 'family.decide',
    personId: reviewer, functionLabel: 'Délégation fictive', familyId: first, ...term, reference: 'DEMO-DELEG' })).statusCode, 403);

  assert.equal((await administration({ action: 'authority.withdraw', authorityId: representation.id, reference: 'DEMO-RETRAIT' })).statusCode, 403);

  const submissions = await Promise.all([familyMutation(request), familyMutation(request)]);
  assert.deepEqual(submissions.map((res) => res.statusCode).sort(), [200, 409]);
  const id = submissions.find((res) => res.statusCode === 200)?.json().id as string;
  assert.ok(id);
  assert.equal((await call('/api/v1/identity/me', 'GET', undefined, o)).json().members.length, 0);
  assert.equal((await call('/api/v1/identity/review', 'GET', undefined, out)).json().length, 0);
  const review = { action: 'approve', requestId: id, effectiveAt: new Date(Date.now() + 3000).toISOString(), reference: 'DEMO-DECISION' };
  assert.equal((await familyMutation(review, out)).statusCode, 403);
  assert.equal((await familyMutation(review, o)).statusCode, 403);
  assert.equal((await familyMutation({ action: 'apply', requestId: id, reference: 'DEMO-EFFET' }, r)).statusCode, 409);
  assert.equal((await familyMutation({ action: 'request-info', requestId: id, reference: 'DEMO-COMPLEMENT' }, r)).statusCode, 200);
  assert.equal((await familyMutation({ action: 'resubmit', requestId: id, reference: 'DEMO-PREUVE2' }, out)).statusCode, 403);
  assert.equal((await familyMutation({ action: 'resubmit', requestId: id, reference: 'DEMO-PREUVE2' })).statusCode, 200);
  assert.equal((await familyMutation(review, delegated)).statusCode, 200);
  assert.equal((await familyMutation({ action: 'apply', requestId: id, reference: 'DEMO-EFFET' }, r)).statusCode, 409);
  await new Promise((resolve) => setTimeout(resolve, 3100));
  const applied = await Promise.all([r, delegated].map((cookie) =>
    familyMutation({ action: 'apply', requestId: id, reference: 'DEMO-EFFET' }, cookie)));
  assert.deepEqual(applied.map((res) => res.statusCode).sort(), [200, 409]);
  assert.equal((await call('/api/v1/identity/me', 'GET', undefined, w)).statusCode, 401);
  assert.equal((await call('/api/v1/identity/me', 'GET', undefined, o)).statusCode, 401);
  const ownerNew = await signIn(a, 30000);
  const wardNew = await signIn(b, 30000);
  assert.equal((await call('/api/v1/identity/me', 'GET', undefined, ownerNew)).json().members[0].id, ward);
  assert.equal((await call('/api/v1/identity/me', 'GET', undefined, wardNew)).json().memberships.length, 1);
  assert.equal((await call('/api/v1/identity/me', 'GET', undefined, out)).json().members.length, 0);
  const transferDraft = { action: 'submit', personId: ward, targetFamilyId: second, reference: 'DEMO-TRANSFERT' };
  const refusedId = (await familyMutation(transferDraft, wardNew)).json().id;
  assert.ok(refusedId);
  assert.equal((await familyMutation({ action: 'reject', requestId: refusedId, reference: 'DEMO-REFUS' }, r)).statusCode, 200);
  assert.equal((await call('/api/v1/identity/me', 'GET', undefined, wardNew)).json().family.id, first);
  const transferId = (await familyMutation(transferDraft, wardNew)).json().id;
  assert.ok(transferId);
  const transferApproval = { ...review, requestId: transferId, effectiveAt: new Date(Date.now() + 100).toISOString() };
  assert.equal((await familyMutation(transferApproval, delegated)).statusCode, 403);
  assert.equal((await familyMutation(transferApproval, r)).statusCode, 200);
  await new Promise((resolve) => setTimeout(resolve, 130));
  assert.equal((await familyMutation({ action: 'apply', requestId: transferId, reference: 'DEMO-EFFET' }, r)).statusCode, 200);
  assert.equal((await call('/api/v1/identity/me', 'GET', undefined, wardNew)).statusCode, 401);
  const [retiredAuthority] = await pool.execute<(RowDataPacket & { revoked_at: string | null })[]>(
    'SELECT revoked_at FROM family_authority WHERE id=?', [representation.id],
  );
  assert.ok(retiredAuthority[0]?.revoked_at, 'Le départ retire automatiquement le droit sur la famille d’origine');
  assert.equal((await call('/api/v1/identity/me', 'GET', undefined, ownerNew)).statusCode, 401);
  // The previously pending transfer is refused even if the applicant cites an old authorization.
  assert.equal((await familyMutation({ ...request, targetFamilyId: second }, o)).statusCode, 401);
  await operatePeople(pool, config, { action: 'grant.withdraw', grantId: reviewGrant, reference: 'DEMO-FIN-MANDAT' }, channel);
  assert.equal((await call('/api/v1/identity/review', 'GET', undefined, delegated)).statusCode, 401);
  assert.equal((await call('/api/v1/identity/review', 'GET', undefined, r)).statusCode, 401);
  const reviewerSession = await signIn(c, 30000);
  assert.equal((await call('/api/v1/identity/review', 'GET', undefined, reviewerSession)).statusCode, 403);
  const [records] = await pool.execute<(RowDataPacket & { id: string; member: string; history: number })[]>(
    `SELECT p.id,m.person_id AS member,(SELECT COUNT(*) FROM family_transition WHERE request_id=?) AS history
     FROM identity_person p JOIN identity_membership m ON p.id=m.person_id WHERE p.id=?`, [id, ward],
  );
  assert.equal(records[0]?.id, ward);
  assert.equal(records[0]?.member, ward);
  assert.equal(Number(records[0]?.history), 5);
  assert.equal((await call('/api/v1/identity/archive', 'POST', {}, reviewerSession, 'https://other.example.invalid')).statusCode, 403);
  const archived = await call('/api/v1/identity/archive', 'POST', {}, reviewerSession);
  assert.equal(archived.statusCode, 200);
  const data = archived.json();
  assert.equal(data.persons.length, 6);
  assert.equal(data.links.length, 2);
  assert.equal(data.links.find((link: { ended_at: string | null }) => link.ended_at === null).family_id, second);
  assert.doesNotMatch(archived.body, /password_hash|last_step|nassij-login-attempt|invitation_digest/);

  const recovery = await operatePeople(pool, config, { action: 'account.recover', accountId: data.accounts.find(
    (account: { person_id: string }) => account.person_id === ward).id, reference: 'DEMO-RECOUVREMENT' }, channel);
  assert.ok('invitation' in recovery && typeof recovery.invitation === 'string');
  const recovered = await enroll(ward, 'rami', recovery.invitation);
  assert.notEqual(recovered.totp.secret.base32, b.totp.secret.base32);
  assert.equal((await call('/login', 'POST', { email: b.email, password, otp: b.totp.generate() })).statusCode, 401);
  assert.equal((await call('/api/v1/identity/me', 'GET', undefined, await signIn(recovered))).json().person.id, ward);

  const archivee = await enroll(other, 'meriem');
  await mandate(other, 'archives.read');
  const command = spawn(process.execPath, ['dist/apps/nassij/src/identity/operate.js'], {
    cwd: root, env: {
      ...process.env, NASSIJ_DB_HOST: database.host, NASSIJ_DB_PORT: String(database.port), NASSIJ_DB_NAME: database.database,
      NASSIJ_DB_USER: database.user, NASSIJ_DB_PASSWORD: database.password, NASSIJ_MODE: 'recette',
      NASSIJ_IDENTITY_KEY: config.identityKey?.toString('base64url'), NASSIJ_INSTALLATION_ID: config.installationId,
      NASSIJ_PRIVATE_STORAGE: config.privateStorage, NASSIJ_SETUP_SECRET: config.setupSecret,
      NASSIJ_TRUST_FILE: '/fictif/publication-indisponible', NASSIJ_REGULATORY_FILE: '/fictif/fichier-corrompu',
    },
  });
  let output = '';
  command.stdout.on('data', (data: Buffer) => { output += data.toString(); });
  command.stderr.resume();
  command.stdin.end(JSON.stringify({ mode: 'archive', incident: 'DEMO-INCIDENT',
    credentials: { email: archivee.email, password, otp: archivee.totp.generate() } }));
  const [exitCode] = await once(command, 'close');
  assert.equal(exitCode, 0);
  const path = output.trim();
  try {
    assert.equal((await stat(path)).mode & 0o777, 0o600);
    const recoveredData = JSON.parse(await readFile(path, 'utf8'));
    assert.ok(recoveredData.events.some((event: { action: string }) => event.action === 'identity.archive-recovery'));
  } finally {
    await unlink(path);
  }

  // Verify localized HTML through Chromium with the actual HTTP server.
  const port = await app.listen({ port: Number(new URL(config.origin).port), host: '127.0.0.1' });
  const browser = await chromium.launch({ executablePath: process.env.NASSIJ_TEST_CHROME, headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 375, height: 760 } });
    const fragment = reviewerSession.split('=');
    await context.addCookies([{ name: fragment[0]!, value: fragment[1]!, url: port }]);
    const page = await context.newPage();
    await page.goto(port + '/identity?lang=ar');
    assert.equal(await page.locator('html').getAttribute('dir'), 'rtl');
    await page.getByRole('heading', { name: 'ملفي' }).waitFor({ timeout: 5000 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.getByRole('link', { name: 'Français' }).click();
    await page.getByRole('heading', { name: 'Mon dossier' }).waitFor({ timeout: 5000 });
    await page.getByRole('button', { name: 'Se déconnecter' }).click();
    await page.getByRole('heading', { name: 'Connexion' }).waitFor({ timeout: 5000 });
  } finally {
    await browser.close();
  }
}
