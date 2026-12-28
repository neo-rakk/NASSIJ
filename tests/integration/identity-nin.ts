// D-IDENTITE-001 and N3-05: numbers, consent, collisions, transitive matching and a restored backup. Fictitious numbers only.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { createConnection } from 'mysql2/promise';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { AssociationConfig } from '../../apps/nassij/src/config.ts';
import { identityArchive } from '../../apps/nassij/src/identity/archive.ts';
import { interestSet } from '../../apps/nassij/src/identity/civil.ts';
import { ninProcessing } from '../../apps/nassij/src/identity/processing.ts';
import { operateIdentifiers } from '../../apps/nassij/src/identity/nin.ts';
import { open } from '../../apps/nassij/src/identity/nin-vault.ts';
import { civilToday } from '../../apps/nassij/src/profile.ts';
import type { harness } from './identity-consolidation.ts';

type Body = Record<string, unknown>;
type User = { personId: string; accountId: string; cookie: string };
type Tools = {
  app: FastifyInstance; pool: Pool; config: AssociationConfig; h: ReturnType<typeof harness>;
  user(name: string): Promise<User>;
  ok(who: User, command: Body): Promise<{ id: string; personId: string }>;
  refused(who: User, command: Body, error: string): Promise<void>;
  submit(url: string, fields: Record<string, string>, files?: Record<string, Buffer>): Promise<{ statusCode: number; body: string }>;
  codeIn(body: string): string;
  answer(name: string, extra?: Record<string, string>): Record<string, string>;
  manager: User; secretary: User; registrar: User;
  piece: Record<string, Buffer>;
};
const reference = 'RECETTE-IDENTITE';
const numbers = { child: '001234567890123456', parent: '998877665544332211', other: '111122223333444455' };

export async function identifierScenarios(tools: Tools) {
  const { app, pool, config, h, user, ok, refused, submit, codeIn, answer, manager, secretary, registrar, piece } = tools;
  const day = (offset: number) => civilToday(new Date(Date.now() + offset * 86_400_000));
  const children = (await ok(manager, { action: 'offer.create', kind: 'activity', titleFr: 'Campagne identité',
    titleAr: 'حملة التعريف', opensOn: day(-1), closesOn: day(30), reference,
    documents: [{ code: 'certificate', fr: 'Certificat', ar: 'شهادة', required: false, category: 'medical' }] })).id;
  await ok(manager, { action: 'offer.publish', offerId: children, reference });
  const rows = async (sql: string, ...values: string[]) => (await pool.execute<RowDataPacket[]>(sql, values))[0];
  const nin = (who: User | undefined, command: Body) =>
    h.call('/api/v1/identity/identifiers', 'POST', command, who?.cookie);
  const done = async (who: User, command: Body) => {
    const response = await nin(who, command);
    assert.equal(response.statusCode, 200, response.body);
    return response.json() as { state: string };
  };
  const denied = async (who: User, command: Body, error: string) => {
    const response = await nin(who, command);
    assert.equal(response.json().error, error, command.action + response.body);
  };
  const stateOf = async (person: string) => (await rows('SELECT state FROM identity_nin WHERE person_id=?', person))[0]?.state;
  const first = await user('titulaire-un');
  const second = await user('titulaire-deux');
  const versionNow = async () =>
    Number((await rows('SELECT MAX(version) AS v FROM identity_nin_policy WHERE retired_at IS NULL'))[0]!.v);
  let version = 0;
  const declare = (who: User, value: string, extra: Body = {}) =>
    ({ action: 'nin.record', personId: who.personId, nin: value, consent: 'yes', policyVersion: version, reference, ...extra });

  // Without a key or a recorded purpose nothing is collected: the record stays provisional.
  delete config.ninKeys;
  await denied(first, declare(first, numbers.parent), 'NIN_KEY_REQUIRED');
  const oldKey = randomBytes(32);
  config.ninKeys = { active: 'k1', keys: new Map([['k1', oldKey]]) };
  await denied(first, declare(first, numbers.parent), 'NIN_COLLECTION_NOT_AUTHORIZED');
  const refusedPublic = await submit('/inscriptions/' + children, answer('Enfant Sans Base', { nin: numbers.child, ninPolicyVersion: '1' }), piece);
  assert.match(refusedPublic.body, /Aucune finalité/);
  const policy = { action: 'nin.policy', basis: 'consent', purposeFr: 'Éviter deux dossiers pour une même personne.',
    purposeAr: 'تفادي ملفين لنفس الشخص.', purposes: ['identification', 'duplicates'], reference };
  await denied(first, policy, 'IDENTITY_ACCESS_DENIED');
  await denied(registrar, { ...policy, purposes: ['advertising'] }, 'INVALID_INPUT');
  await done(registrar, policy);
  version = await versionNow();
  const formPage = await app.inject({ url: '/inscriptions/' + children });
  assert.match(formPage.body, /name="representativeNin"/);
  assert.doesNotMatch(formPage.body, /name="ninConsent" value="yes" checked/);

  // Format, consent and ownership of the declaration.
  await denied(first, declare(first, '12345'), 'NIN_FORMAT');
  await denied(first, declare(first, numbers.parent, { consent: undefined }), 'NIN_CONSENT_REQUIRED');
  await denied(first, declare(second, numbers.other), 'IDENTITY_ACCESS_DENIED');
  // Nobody consents in place of the person, and a minor does not consent alone.
  await denied(registrar, declare(second, numbers.other), 'IDENTITY_ACCESS_DENIED');
  const minor = await user('titulaire-mineur');
  await pool.execute('INSERT INTO person_civil (person_id,birth_date,reference) VALUES (?,?,?)',
    [minor.personId, day(-12 * 365), reference]);
  await denied(minor, declare(minor, numbers.other), 'NIN_CONSENT_REPRESENTATIVE');
  await denied(first, declare(first, numbers.parent, { reference: numbers.parent }), 'INVALID_INPUT');
  assert.equal((await done(first, declare(first, numbers.parent))).state, 'recorded');

  // The same number twice, concurrently and on another record: one indexed holder, and no word to the member.
  const third = await user('titulaire-trois');
  const race = await Promise.all([second, third].map((who) => done(who, declare(who, numbers.other))));
  assert.deepEqual(race.map((result) => result.state), ['recorded', 'recorded']);
  assert.deepEqual([await stateOf(second.personId), await stateOf(third.personId)].sort(), ['contested', 'declared']);
  assert.equal((await rows('SELECT COUNT(*) AS n FROM identity_nin WHERE fingerprint IS NOT NULL'))[0]!.n, 2);
  assert.equal((await rows('SELECT COUNT(*) AS n FROM identity_collision'))[0]!.n, 1);
  const management = await h.call('/identity/management', 'GET', undefined, registrar.cookie);
  assert.match(management.body, /titulaire-deux/);
  assert.match(management.body, /titulaire-trois/);

  // Verification is retyped from the document by someone the record does not concern.
  const verify = { action: 'nin.verify', personId: first.personId, nin: numbers.parent, reference };
  await denied(first, verify, 'IDENTITY_ACCESS_DENIED');
  await denied(registrar, { ...verify, nin: numbers.other }, 'NIN_MISMATCH');
  assert.equal((await done(registrar, verify)).state, 'verified');
  await denied(first, declare(first, numbers.parent), 'NIN_STATE_CONFLICT');

  // Masked everywhere, sealed at rest, absent from journals, exports and logs.
  const own = await h.call('/identity/identifiers', 'GET', undefined, first.cookie);
  assert.match(own.body, /••••••••••••••2211/);
  assert.doesNotMatch(own.body, new RegExp(numbers.parent));
  const exportUrl = '/api/v1/identity/me/export';
  assert.equal((await h.call(exportUrl, 'GET')).statusCode, 401);
  assert.equal((await h.call(exportUrl + '?personId=' + second.personId, 'GET', undefined, first.cookie)).statusCode, 422);
  const selfExport = await h.call(exportUrl, 'GET', undefined, first.cookie);
  assert.equal(selfExport.statusCode, 200, selfExport.body);
  assert.equal(selfExport.headers['cache-control'], 'no-store');
  assert.equal(selfExport.headers['x-content-type-options'], 'nosniff');
  assert.equal(selfExport.headers['x-frame-options'], 'DENY');
  assert.match(String(selfExport.headers['content-disposition']), /^attachment;/);
  assert.equal(selfExport.json().person.id, first.personId);
  assert.equal(selfExport.json().identification.state, 'verified');
  assert.ok(selfExport.json().consents.length > 0);
  assert.doesNotMatch(selfExport.body, new RegExp(second.personId + '|' + third.personId));
  assert.doesNotMatch(selfExport.body, /"sealed"|"fingerprint"|"password"|"token_digest"|"content"/);
  for (const number of Object.values(numbers)) assert.doesNotMatch(selfExport.body, new RegExp(number));
  assert.equal((await rows("SELECT id FROM identity_event WHERE action='identity.personal-export' AND subject_id=? AND account_id=?",
    first.personId, first.accountId)).length, 1);
  assert.equal((await h.call(exportUrl, 'GET', undefined, second.cookie)).json().person.id, second.personId);
  assert.match((await h.call('/identity?lang=ar', 'GET', undefined, first.cookie)).body, /\/api\/v1\/identity\/me\/export/);
  const journal = JSON.stringify(await rows('SELECT * FROM identity_event'));
  const archivist = await user('archiviste-identite');
  await h.mandate(archivist.personId, 'archives.read');
  const archive = JSON.stringify(await identityArchive(pool, archivist.cookie.split('=')[1]));
  for (const value of Object.values(numbers)) {
    assert.doesNotMatch(journal, new RegExp(value));
    assert.doesNotMatch(archive, new RegExp(value));
  }
  assert.doesNotMatch(archive, /"sealed"|"fingerprint"/);

  // A public file carries two different numbers, and its answer never says whether they are known.
  await rejectsSame();
  async function rejectsSame() {
    const same = await submit('/inscriptions/' + children,
      answer('Enfant Même', { nin: numbers.child, representativeNin: numbers.child, ninConsent: 'yes', ninPolicyVersion: String(version) }), piece);
    assert.match(same.body, /le même numéro/);
  }
  const filed = await submit('/inscriptions/' + children,
    answer('Enfant Numéroté', { nin: numbers.child, representativeNin: numbers.parent, ninConsent: 'yes', ninPolicyVersion: String(version) }), piece);
  assert.equal(filed.statusCode, 201, filed.body);
  const applicationOf = async (name: string) =>
    String((await rows('SELECT id FROM registration_application WHERE applicant_name=?', name))[0]!.id);
  const file = await applicationOf('Enfant Numéroté');
  const verifiedFile = async (id: string) => ok(secretary, { action: 'application.verify-representation', applicationId: id,
    representationReference: reference, authorizationReference: reference });
  await verifiedFile(file);
  const child = (await ok(secretary, { action: 'application.accept', applicationId: file, personId: 'new', reference })).personId;
  assert.equal(await stateOf(child), 'declared');
  await done(registrar, { action: 'nin.verify', personId: child, nin: numbers.child, reference });

  // Re-registration under another name: the verified number brings back the same record, never a second one.
  const again = await submit('/inscriptions/' + children,
    answer('Autre Orthographe', { nin: numbers.child, ninConsent: 'yes', ninPolicyVersion: String(version) }), piece);
  assert.equal(again.statusCode, 201);
  const repeat = await applicationOf('Autre Orthographe');
  await verifiedFile(repeat);
  const accept = { action: 'application.accept', applicationId: repeat, personId: 'new', reference };
  await refused(secretary, accept, 'NIN_MATCH');
  await refused(secretary, { ...accept, distinctReference: reference }, 'NIN_MATCH');
  const detail = await h.call('/activities/applications/' + repeat, 'GET', undefined, secretary.cookie);
  assert.match(detail.body, /Déjà porté par la fiche : Enfant Numéroté/);
  assert.doesNotMatch(detail.body, new RegExp(numbers.child));

  // Transitive matching: two confirmed links make one person, and no later verdict may contradict the chain.
  const [a, b, c] = await Promise.all(['chaine-a', 'chaine-b', 'chaine-c'].map(user));
  const match = (x: User, y: User, verdict: string) => h.call('/api/v1/identity/administration', 'POST',
    { action: 'identity.match', personId: x.personId, otherPersonId: y.personId, verdict, reference }, manager.cookie);
  await h.mandate(manager.personId, 'people.manage');
  assert.equal((await match(a!, b!, 'same')).statusCode, 200);
  assert.equal((await match(b!, c!, 'same')).statusCode, 200);
  assert.equal((await match(a!, c!, 'distinct')).json().error, 'VERDICT_CONTRADICTION');
  const organisation = String((await rows('SELECT id FROM organisation'))[0]!.id);
  const interested = await interestSet(pool, organisation, a!.personId);
  assert.ok(interested.has(c!.personId));

  // Withdrawal deletes the number and keeps the trace of the consent.
  await done(second, { action: 'nin.withdraw', personId: second.personId, reference });
  assert.equal(await stateOf(second.personId), undefined);
  assert.equal((await rows('SELECT id FROM identity_consent WHERE person_id=? AND withdrawn_at IS NOT NULL',
    second.personId)).length, 1);
  const tracked = await submit('/inscriptions/' + children,
    answer('Enfant Retrait', { nin: numbers.other.replace(/^1/, '2'), ninConsent: 'yes', ninPolicyVersion: String(version) }), piece);
  const withdrawn = await app.inject({ method: 'POST', url: '/inscriptions/suivi', headers: { origin: config.origin },
    payload: { token: codeIn(tracked.body) } });
  assert.match(withdrawn.body, /withdraw-consent/);
  const revoke = await submit('/inscriptions/suivi/dossier', { token: codeIn(tracked.body),
    applicationId: await applicationOf('Enfant Retrait'), action: 'withdraw-consent' });
  assert.equal(revoke.statusCode, 200, revoke.body);
  assert.equal((await rows('SELECT subject FROM registration_identifier WHERE application_id=?',
    await applicationOf('Enfant Retrait'))).length, 0);

  // Key rotation is a local act; uniqueness holds across the change.
  config.ninKeys = { active: 'k2', keys: new Map([['k1', oldKey], ['k2', randomBytes(32)]]) };
  await assert.rejects(operateIdentifiers(pool, config, { action: 'nin.rotate', reference },
    { channel: 'http', session: registrar.cookie.split('=')[1] }), /IDENTITY_ACCESS_DENIED/);
  await operateIdentifiers(pool, config, { action: 'nin.rotate', reference }, { channel: 'local', evidence: 'RECETTE-OPERATEUR' });
  assert.equal((await rows("SELECT person_id FROM identity_nin WHERE key_id<>'k2'")).length, 0);
  config.ninKeys = { active: 'k2', keys: new Map([['k2', config.ninKeys.keys.get('k2')!]]) };
  const fourth = await user('titulaire-quatre');
  await done(fourth, declare(fourth, numbers.parent));
  assert.equal(await stateOf(fourth.personId), 'contested');

  await auditScenarios({ ...tools, children, rows, nin, done, denied, stateOf, declare, versionNow, policy });
  await restoredBackup(pool, config);
}

type Scenario = Tools & {
  children: string; policy: Body;
  rows(sql: string, ...values: string[]): Promise<RowDataPacket[]>;
  nin(who: User | undefined, command: Body): PromiseLike<{ statusCode: number; body: string }>;
  done(who: User, command: Body): Promise<{ state: string }>;
  denied(who: User, command: Body, error: string): Promise<void>;
  stateOf(person: string): Promise<unknown>;
  declare(who: User, value: string, extra?: Body): Body;
  versionNow(): Promise<number>;
};

// The five findings of the independent audit of 26 December 2026, N3-07 to N3-11.
async function auditScenarios(t: Scenario) {
  const { app, pool, config, h, user, ok, refused, submit, codeIn, children, answer, manager, secretary, registrar, piece,
    rows, done, denied, stateOf, versionNow, policy } = t;
  let version = await versionNow();
  const declare = (who: User, value: string, extra: Body = {}) =>
    t.declare(who, value, { policyVersion: version, ...extra });
  const organisation = String((await rows('SELECT id FROM organisation'))[0]!.id);
  const grounds = async (person: string) => (await rows(
    'SELECT id FROM identity_consent WHERE person_id=? AND withdrawn_at IS NULL', person)).map((row) => String(row.id));
  const publish = async (extra: Body) => {
    await done(registrar, { ...policy, ...extra });
    version = await versionNow();
  };
  const applicationOf = async (name: string) =>
    String((await rows('SELECT id FROM registration_application WHERE applicant_name=?', name))[0]!.id);
  const file = async (name: string, extra: Record<string, string> = {}) => {
    const response = await submit('/inscriptions/' + children, answer(name, extra), piece);
    assert.equal(response.statusCode, 201, response.body);
    const id = await applicationOf(name);
    await ok(secretary, { action: 'application.verify-representation', applicationId: id,
      representationReference: reference, authorizationReference: reference });
    return { id, code: codeIn(response.body) };
  };
  const withNumber = (nin: string) => ({ nin, ninConsent: 'yes', ninPolicyVersion: String(version) });
  const accept = (id: string, extra: Body = {}) =>
    ({ action: 'application.accept', applicationId: id, personId: 'new', reference, ...extra });
  const confirm = (id: string) => ({ action: 'application.confirm', applicationId: id, reference });
  const number = (n: number) => String(n).padStart(18, '0');

  // N3-07: the agreement is bound to the text displayed; a change between opening and sending is refused.
  const opened = await app.inject({ url: '/inscriptions/' + children });
  assert.match(opened.body, new RegExp('name="ninPolicyVersion" value="' + version + '"'));
  const stale = withNumber(number(701));
  const holder = await user('audit-version');
  const oldCommand = declare(holder, number(702));
  await publish({ purposeFr: 'Texte corrigé sans changement de finalité.', change: 'editorial' });
  const late = await submit('/inscriptions/' + children, answer('Enfant Texte Ancien', stale), piece);
  assert.match(late.body, /a changé/);
  assert.equal((await rows("SELECT id FROM registration_application WHERE applicant_name='Enfant Texte Ancien'")).length, 0);
  await denied(holder, oldCommand, 'NIN_POLICY_CHANGED');
  await done(holder, declare(holder, number(702)));
  const mine = async (who: User) => (await h.call('/identity/identifiers', 'GET', undefined, who.cookie)).body;
  await publish({ change: 'editorial' });
  assert.doesNotMatch(await mine(holder), /value="nin.consent"/);
  await publish({ purposes: ['identification', 'conflict-of-interest'], change: 'editorial' });
  assert.match(await mine(holder), /value="nin.consent"/);
  await denied(holder, { action: 'nin.consent', personId: holder.personId, consent: 'yes', policyVersion: version - 1,
    reference }, 'NIN_POLICY_CHANGED');
  await done(holder, { action: 'nin.consent', personId: holder.personId, consent: 'yes', policyVersion: version, reference });
  assert.doesNotMatch(await mine(holder), /value="nin.consent"/);
  const history = await ninProcessing(pool, organisation);
  assert.equal(history.current?.qualification, 'unqualified');
  assert.equal(history.current?.consentVersion, version);
  assert.ok(history.history.length >= 4);
  const traced = await rows(
    `SELECT p.purpose_fr,p.purposes,c.given_at,c.account_id FROM identity_consent c JOIN identity_nin_policy p
     ON p.version=c.policy_version WHERE c.person_id=?`, holder.personId);
  assert.equal(traced.length, 2);
  assert.ok(traced.every((row) => row.purpose_fr && row.purposes && row.given_at && row.account_id === holder.accountId));

  // N3-08: each agreement is withdrawn on its own; what another ground still justifies is kept.
  const [older, newer] = await grounds(holder.personId);
  assert.equal((await done(holder, { action: 'nin.withdraw', personId: holder.personId, consentId: older, reference })).state,
    'retained');
  assert.equal(await stateOf(holder.personId), 'declared');
  assert.equal((await done(holder, { action: 'nin.withdraw', personId: holder.personId, consentId: newer, reference })).state,
    'absent');
  assert.equal(await stateOf(holder.personId), undefined);
  const separate = await file('Enfant Deux Accords', { ...withNumber(number(801)), representativeNin: number(802) });
  const follow = async (code: string) => (await app.inject({ method: 'POST', url: '/inscriptions/suivi',
    headers: { origin: config.origin }, payload: { token: code } })).body;
  const act = (code: string, id: string, action: string) =>
    submit('/inscriptions/suivi/dossier', { token: code, applicationId: id, action });
  const identifiers = async (id: string) => (await rows(
    'SELECT subject FROM registration_identifier WHERE application_id=? ORDER BY subject', id)).map((row) => row.subject);
  assert.equal((await act(separate.code, separate.id, 'withdraw-representative-consent')).statusCode, 200);
  assert.deepEqual(await identifiers(separate.id), ['applicant']);
  assert.match(await follow(separate.code), /value="withdraw-consent"/);
  // The purpose moves to a legal basis: the agreement given earlier can still be withdrawn, licence expired or not.
  const before = await user('audit-base');
  await done(before, declare(before, number(803)));
  await publish({ basis: 'legal', purposeFr: 'Obligation fictive de recette, à qualifier.' });
  const [installation] = await rows('SELECT licence_token FROM installation');
  await pool.execute("UPDATE installation SET licence_token='invalide' WHERE singleton=1");
  assert.equal((await done(before, { action: 'nin.withdraw', personId: before.personId, reference })).state, 'absent');
  assert.equal((await act(separate.code, separate.id, 'withdraw-consent')).statusCode, 200);
  assert.deepEqual(await identifiers(separate.id), []);
  await pool.execute('UPDATE installation SET licence_token=? WHERE singleton=1', [String(installation!.licence_token)]);
  const legal = await user('audit-obligation');
  await done(registrar, declare(legal, number(804)));
  await denied(legal, { action: 'nin.withdraw', personId: legal.personId, reference }, 'NIN_LEGAL_BASIS');
  await publish({});

  // N3-09: the family code no longer acts once the person is of age or the representation has changed.
  const grown = await file('Enfant Devenu Majeur');
  await pool.execute('UPDATE registration_application SET birth_date=?,submitted_at=UTC_TIMESTAMP(3)-INTERVAL 2 YEAR WHERE id=?',
    [civilToday(new Date(Date.now() - 20 * 365.25 * 86_400_000)), grown.id]);
  const lapsed = await follow(grown.code);
  assert.match(lapsed, /ne prouve plus la représentation/);
  assert.doesNotMatch(lapsed, /value="withdraw"/);
  assert.match((await act(grown.code, grown.id, 'withdraw')).body, /ne prouve plus/);
  assert.equal((await rows('SELECT state FROM registration_application WHERE id=?', grown.id))[0]!.state, 'submitted');
  const ward = await file('Enfant Représenté');
  const child = (await ok(secretary, accept(ward.id))).personId;
  const family = await h.create('family.create', 'Famille Audit');
  const [linkRequest, link] = [randomUUID(), randomUUID()];
  await pool.execute(
    `INSERT INTO family_request (id,version,person_id,to_family_id,submitted_by,state,reason_ref,applied_at)
     VALUES (?,1,?,?,?,'applied','RECETTE',UTC_TIMESTAMP(3))`, [linkRequest, child, family, manager.personId]);
  await pool.execute('INSERT INTO family_link (id,person_id,family_id,request_id,started_at) VALUES (?,?,?,?,UTC_TIMESTAMP(3))',
    [link, child, family, linkRequest]);
  const parent = await user('audit-parent');
  const authority = await h.represent(child, parent.personId, family);
  await h.local({ action: 'authority.withdraw', authorityId: authority, reference });
  // The withdrawal closed their sessions; signed in again, they still represent nobody.
  const back = { ...parent, cookie: await h.fixtureSession(parent.accountId) };
  await denied(back, declare({ ...back, personId: child }, number(901)), 'IDENTITY_ACCESS_DENIED');
  assert.match((await act(ward.code, ward.id, 'withdraw')).body, /ne prouve plus/);
  await refused(secretary, confirm(ward.id), 'REPRESENTATION_UNVERIFIED');
  await ok(secretary, { action: 'application.verify-representation', applicationId: ward.id,
    representationReference: reference, authorizationReference: reference });
  await ok(secretary, confirm(ward.id));

  // N3-10: a number still disputed stops the admission; no written reference lifts it.
  const declared = await user('audit-titulaire');
  await done(declared, declare(declared, number(1001)));
  const disputed = await file('Enfant Litige', withNumber(number(1001)));
  await refused(secretary, accept(disputed.id), 'NIN_MATCH');
  const contested = (await ok(secretary, accept(disputed.id, { distinctReference: reference }))).personId;
  assert.equal(await stateOf(contested), 'contested');
  await refused(secretary, confirm(disputed.id), 'NIN_COLLISION_UNRESOLVED');
  await h.mandate(registrar.personId, 'membership.manage');
  const admit = await h.call('/api/v1/identity/administration', 'POST', { action: 'membership.admit', personId: contested,
    reference }, registrar.cookie);
  assert.equal(admit.json().error, 'NIN_COLLISION_UNRESOLVED', admit.body);
  // While the number is disputed, no new function; ordinary activity goes on.
  await assert.rejects(h.mandate(contested, 'activities.manage'), /NIN_COLLISION_UNRESOLVED/);
  const section = String((await rows('SELECT id FROM activity_section WHERE archived_at IS NULL LIMIT 1'))[0]!.id);
  const group = (await ok(manager, { action: 'group.create', sectionId: section, label: 'Litige', season: '2026-2027',
    reference })).id;
  const place = { action: 'assignment.start', groupId: group, personId: contested, reference };
  await refused(manager, { ...place, role: 'coach' }, 'NIN_COLLISION_UNRESOLVED');
  await ok(manager, { ...place, role: 'member' });
  const settle = await h.call('/api/v1/identity/administration', 'POST', { action: 'identity.match', personId: contested,
    otherPersonId: declared.personId, verdict: 'distinct', reference }, registrar.cookie);
  assert.equal(settle.statusCode, 200, settle.body);
  await refused(secretary, confirm(disputed.id), 'NIN_COLLISION_UNRESOLVED');
  // The holder had typed it wrongly: contesting frees the number for the person it belongs to.
  await done(registrar, { action: 'nin.contest', personId: declared.personId, reference });
  await publish({ basis: 'legal' });
  await done(registrar, declare({ ...registrar, personId: contested }, number(1001)));
  assert.equal(await stateOf(contested), 'declared');
  await publish({});
  await ok(secretary, confirm(disputed.id));
  // A file whose holder is someone the decider pays or represents, or themselves, is not theirs to decide.
  await done(secretary, declare(secretary, number(1002)));
  const sent = await submit('/inscriptions/' + children, answer('Enfant Du Décideur', withNumber(number(1002))), piece);
  assert.equal(sent.statusCode, 201, sent.body);
  const own = await applicationOf('Enfant Du Décideur');
  await refused(secretary, { action: 'application.verify-representation', applicationId: own,
    representationReference: reference, authorizationReference: reference }, 'DECIDER_CONFLICT');
  await refused(secretary, accept(own, { distinctReference: reference }), 'DECIDER_CONFLICT');

  // N3-11: a whole group of linked records is checked, through chains and cycles.
  const [a, b, c, d] = await Promise.all(['audit-a', 'audit-b', 'audit-c', 'audit-d'].map(user));
  const match = async (x: User, y: User, verdict: string) => (await h.call('/api/v1/identity/administration', 'POST',
    { action: 'identity.match', personId: x.personId, otherPersonId: y.personId, verdict, reference }, registrar.cookie))
    .json() as { error?: string };
  const verify = (who: User, nin: string) => ({ action: 'nin.verify', personId: who.personId, nin, reference });
  await done(a!, declare(a!, number(1101)));
  await done(c!, declare(c!, number(1103)));
  await done(registrar, verify(a!, number(1101)));
  await done(registrar, verify(c!, number(1103)));
  assert.equal((await match(a!, b!, 'same')).error, undefined);
  assert.equal((await match(b!, c!, 'same')).error, 'VERDICT_CONTRADICTION');
  assert.equal((await match(b!, d!, 'same')).error, undefined);
  assert.equal((await match(d!, a!, 'same')).error, undefined);
  assert.equal((await match(a!, d!, 'distinct')).error, 'VERDICT_CONTRADICTION');
  await done(d!, declare(d!, number(1104)));
  await denied(registrar, verify(d!, number(1104)), 'VERDICT_CONTRADICTION');
  assert.equal(await stateOf(d!.personId), 'declared');

  // A missing key is named, never guessed around.
  const keys = config.ninKeys!;
  config.ninKeys = { active: 'k9', keys: new Map([['k9', randomBytes(32)]]) };
  const diagnosis = await operateIdentifiers(pool, config, { action: 'nin.diagnose', reference },
    { channel: 'local', evidence: 'RECETTE-OPERATEUR' }) as { missing: string[] };
  assert.deepEqual(diagnosis.missing, ['k2']);
  await denied(a!, declare(a!, number(1105)), 'NIN_STATE_CONFLICT');
  config.ninKeys = keys;
}

// A backup taken with the standard tool restores pieces bit for bit and numbers readable only with the local keys.
async function restoredBackup(pool: Pool, config: AssociationConfig) {
  const password = process.env.NASSIJ_TEST_DB_PASSWORD!;
  const container = process.env.NASSIJ_TEST_DB_CONTAINER ?? 'nassij-ci-db';
  const run = async (args: string[], input?: Buffer) => {
    const child = spawn('docker', ['exec', '-i', '-e', 'MYSQL_PWD', container, ...args],
      { env: { ...process.env, MYSQL_PWD: password } });
    const output: Buffer[] = [];
    const errors: Buffer[] = [];
    child.stdout.on('data', (part: Buffer) => output.push(part));
    child.stderr.on('data', (part: Buffer) => errors.push(part));
    child.stdin.end(input);
    const [code] = await once(child, 'close') as [number];
    assert.equal(code, 0, Buffer.concat(errors).toString());
    return Buffer.concat(output);
  };
  const user = process.env.NASSIJ_TEST_DB_USER ?? 'root';
  const [[current]] = await pool.query<(RowDataPacket & { name: string })[]>('SELECT DATABASE() AS name');
  const source = current!.name;
  const target = 'nassij_restore_' + randomUUID().slice(0, 8);
  const dump = await run(['mariadb-dump', '-u', user, '--single-transaction', '--hex-blob', source]);
  for (const value of Object.values(numbers)) assert.equal(dump.includes(value), false);
  const admin = await createConnection({ host: process.env.NASSIJ_TEST_DB_HOST ?? '127.0.0.1',
    port: Number(process.env.NASSIJ_TEST_DB_PORT ?? 3306), user, password });
  try {
    await admin.query('CREATE DATABASE ?? CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci', [target]);
    await run(['mariadb', '-u', user, target], dump);
    const [pieces] = await admin.query<RowDataPacket[]>(
      'SELECT size,sha256,content FROM ??.registration_document WHERE purged_at IS NULL', [target]);
    assert.ok(pieces.length > 0);
    const intact = pieces.filter((piece) => (piece.content as Buffer).length === Number(piece.size) &&
      createHash('sha256').update(piece.content as Buffer).digest('hex') === piece.sha256);
    const [original] = await pool.query<RowDataPacket[]>(
      'SELECT id FROM registration_document WHERE purged_at IS NULL AND LENGTH(content)=size AND SHA2(content,256)=sha256');
    assert.equal(intact.length, original.length);
    const [held] = await admin.query<(RowDataPacket & { person_id: string; key_id: string; sealed: Buffer })[]>(
      'SELECT person_id,key_id,sealed FROM ??.identity_nin', [target]);
    assert.ok(held.length > 0);
    for (const row of held) {
      assert.match(open(config.ninKeys!, row.key_id, row.sealed, row.person_id), /^\d{18}$/);
      const wrong = { active: row.key_id, keys: new Map([[row.key_id, randomBytes(32)]]) };
      assert.throws(() => open(wrong, row.key_id, row.sealed, row.person_id));
    }
  } finally {
    await admin.query('DROP DATABASE IF EXISTS ??', [target]);
    await admin.end();
  }
}
