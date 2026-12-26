import assert from 'node:assert/strict';
import { civilToday } from '../../apps/nassij/src/profile.ts';
import AxeBuilder from '@axe-core/playwright';
import type { FastifyInstance } from 'fastify';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { chromium } from 'playwright-core';
import type { AssociationConfig } from '../../apps/nassij/src/config.ts';
import { operateGovernance } from '../../apps/nassij/src/governance/commands.ts';
import type { FrameworkRules } from '../../apps/nassij/src/governance/framework.ts';
import { identityArchive } from '../../apps/nassij/src/identity/archive.ts';
import { recetteFramework } from '../../scripts/recette-governance.ts';
import { harness } from './identity-consolidation.ts';

type Body = Record<string, unknown>;
const reference = 'RECETTE-GOUVERNANCE';
const day = 86_400_000;
const after = (days: number) => new Date(Date.now() + days * day).toISOString();

// Simulates the passing of time: the meeting is now, and its convocation happened a month earlier.
export async function elapse(pool: Pool, meetingId: string) {
  await pool.execute(`UPDATE governance_meeting SET scheduled_at=UTC_TIMESTAMP(3),
    convened_at=convened_at-INTERVAL 30 DAY WHERE id=?`, [meetingId]);
  await pool.execute(`UPDATE governance_elector SET notice_at=notice_at-INTERVAL 30 DAY,
    notice_sent_at=notice_sent_at-INTERVAL 30 DAY,notice_received_at=notice_received_at-INTERVAL 30 DAY
    WHERE meeting_id=?`, [meetingId]);
}

export async function governanceScenarios(
  app: FastifyInstance, pool: Pool, config: AssociationConfig, nature: FrameworkRules['natures'][number], expired: string,
) {
  const h = harness(app, pool, config);
  const sport = nature !== 'association';
  const operator = { channel: 'local', evidence: 'RECETTE-OPERATEUR' } as const;
  const local = async (command: Body) => await operateGovernance(pool, config, command, operator) as { id: string };

  const user = async (name: string) => {
    const account = await h.actor(name);
    return { ...account, cookie: await h.fixtureSession(account.accountId) };
  };
  type User = Awaited<ReturnType<typeof user>>;
  const send = (who: User, command: Body) => h.call('/api/v1/governance/commands', 'POST', command, who.cookie);
  const ok = async (who: User, command: Body) => {
    const response = await send(who, command);
    assert.equal(response.statusCode, 200, JSON.stringify(command) + response.body);
    return response.json() as { id: string; version: number; outcome: string; quorumMet: boolean; digest: string };
  };
  const refused = async (who: User, command: Body, error: string) => {
    const response = await send(who, command);
    assert.equal(response.json().error, error, JSON.stringify(command) + response.body);
  };
  const count = async (sql: string, ...values: string[]) => {
    const [rows] = await pool.execute<(RowDataPacket & { total: number })[]>(sql, values);
    return Number(rows[0]!.total);
  };

  const manager = await user('gestionnaire');
  const president = await user('president');
  const secretary = await user('secretaire');
  const treasurer = await user('tresorier');
  const first = await user('adherent-un');
  const second = await user('adherent-deux');
  for (const permission of ['governance.manage', 'meeting.manage', 'meeting.record', 'meeting.certify']) {
    await h.mandate(manager.personId, permission);
  }

  const rules = recetteFramework(nature);
  const framework = { action: 'framework.record', effectiveFrom: '2026-01-01', rules, reference };
  await refused(manager, { action: 'organ.create', code: 'ag', label: 'AG', reference }, 'GOVERNANCE_FRAMEWORK_REQUIRED');
  await refused(manager, framework, 'IDENTITY_ACCESS_DENIED');
  await assert.rejects(local({ ...framework, rules: recetteFramework(sport ? 'association' : 'csa-unisport') }),
    /GOVERNANCE_PROFILE_MISMATCH/);
  await assert.rejects(local({ ...framework, rules: { ...rules, sources: [] } }), /GOVERNANCE_FRAMEWORK_INVALID/);
  await local(framework);

  await refused(treasurer, { action: 'organ.create', code: 'ag', label: 'AG', reference }, 'IDENTITY_ACCESS_DENIED');
  const ag = (await ok(manager, { action: 'organ.create', code: 'ag', label: 'Assemblée fictive', reference })).id;
  const bureau = (await ok(manager, { action: 'organ.create', code: 'bureau', label: 'Bureau fictif', reference })).id;
  await refused(manager, { action: 'organ.create', code: 'ag', label: 'Seconde assemblée', reference }, 'ORGAN_EXISTS');

  const member = (organId: string, who: User, category: string) =>
    ok(manager, { action: 'member.add', organId, personId: who.personId, category, reference });
  await refused(manager, { action: 'member.add', organId: ag, personId: manager.personId, category: 'adherent', reference },
    'IDENTITY_ACCESS_DENIED');
  for (const who of [president, secretary, treasurer, first, second]) await member(ag, who, 'adherent');
  for (const who of [president, secretary, first]) await member(bureau, who, 'elu');
  const treasurerSeat = await member(bureau, treasurer, 'elu');

  const office = (who: User, functionCode: string, extra: Body = {}) => ({
    action: 'office.record', organId: bureau, personId: who.personId, functionCode, basis: 'designation',
    startsAt: after(-1), endsAt: after(365), reference, ...extra,
  });
  const existing = (who: User, functionCode: string, extra: Body = {}) =>
    office(who, functionCode, { basis: 'existing', ...extra });
  await refused(manager, office(president, 'president', { permissions: ['governance.manage'] }), 'IDENTITY_ACCESS_DENIED');
  const presidency = (await local(existing(president, 'president',
    { permissions: ['governance.manage', 'meeting.manage', 'meeting.record', 'meeting.certify'] }))).id;
  await assert.rejects(local(existing(second, 'secretaire')), /MEMBER_REQUIRED/);
  const secretariat = (await local(existing(secretary, 'secretaire'))).id;
  await local(existing(treasurer, 'tresorier'));
  await refused(manager, office(first, 'president'), 'ATTRIBUTION_MODE_FORBIDDEN');
  await assert.rejects(local(existing(first, 'president')), /SEATS_FILLED/);
  // Two simultaneous records cannot both take the last seat.
  const race = await Promise.allSettled([first, secretary].map((who) => local(existing(who, 'vice-president'))));
  assert.deepEqual(race.map((result) => result.status).sort(), ['fulfilled', 'rejected']);
  const winner = race.find((result) => result.status === 'fulfilled')!.value;
  await ok(manager, { action: 'office.end', officeId: winner.id, reason: 'error', reference });
  // Ending an office, even a mistaken one, closes the holder's sessions.
  for (const who of [first, secretary]) who.cookie = await h.fixtureSession(who.accountId);
  await refused(manager, office(first, 'vice-president', { endsAt: after(2000) }), 'TERM_EXCEEDED');
  await refused(manager, office(first, 'president', { basis: 'election' }), 'DECISION_REQUIRED');
  await assert.rejects(local(existing(first, 'tresorier', { permissions: ['meeting.certify'] })), /SEATS_FILLED/);
  await assert.rejects(local(existing(first, 'vice-president', { permissions: ['meeting.manage'] })), /PERMISSION_NOT_ALLOWED/);
  assert.equal(await count('SELECT COUNT(*) AS total FROM governance_office WHERE person_id=? AND ended_at IS NULL', first.personId), 0);
  await refused(manager, { action: 'member.end', memberId: treasurerSeat.id, reference }, 'OFFICE_ACTIVE');

  // A title alone grants nothing.
  const meeting = (organId: string, extra: Body = {}) => ({
    action: 'meeting.create', organId, kind: 'ordinary', scheduledAt: after(20), place: 'Salle fictive',
    agenda: [{ title: 'Rapports fictifs', kind: 'accounts' }, { title: 'Président, tour unique', kind: 'election' },
      { title: 'Élection du président', kind: 'election' }, { title: 'Programme fictif', kind: 'decision' }],
    reference, ...extra,
  });
  await refused(secretary, meeting(ag), 'IDENTITY_ACCESS_DENIED');

  // An organ-scoped mandate stays inside its organ.
  const delegate = await user('delegue-ag');
  await h.local({ action: 'mandate.record', personId: delegate.personId, permission: 'meeting.manage', organId: ag,
    functionLabel: 'Mandat fictif limité', reference, ...h.dates });
  await refused(delegate, meeting(bureau), 'IDENTITY_ACCESS_DENIED');
  await ok(delegate, { action: 'meeting.cancel', meetingId: (await ok(delegate, meeting(ag))).id, reference });
  await assert.rejects(h.local({ action: 'mandate.record', personId: delegate.personId, permission: 'archives.read',
    organId: ag, functionLabel: 'Mandat fictif', reference, ...h.dates }), /INVALID_INPUT/);

  const short = (await ok(president, meeting(ag, { scheduledAt: after(10) }))).id;
  await refused(president, { action: 'meeting.convene', meetingId: short }, 'NOTICE_PERIOD');
  const assembly = (await ok(president, meeting(ag))).id;
  await ok(president, { action: 'meeting.convene', meetingId: assembly });
  const late = await user('adherent-tardif');
  await member(ag, late, 'adherent');
  assert.equal(await count('SELECT COUNT(*) AS total FROM governance_elector WHERE meeting_id=?', assembly), 5);

  const hold = async (meetingId: string) => {
    await refused(president, { action: 'meeting.open', meetingId }, 'REQUEST_NOT_EFFECTIVE');
    await pool.execute('UPDATE governance_meeting SET scheduled_at=UTC_TIMESTAMP(3) WHERE id=?', [meetingId]);
    await refused(president, { action: 'meeting.open', meetingId }, 'NOTICE_PROOF_MISSING');
    await ok(first, { action: 'meeting.acknowledge', meetingId });
    await refused(president, { action: 'meeting.open', meetingId }, 'NOTICE_PROOF_MISSING');
    await ok(president, { action: 'meeting.notice', meetingId, channel: 'hand', reference,
      personIds: [president, secretary, treasurer, first, second].map((who) => who.personId) });
    // Transmitted after the fact: recording a date never cures a late convocation.
    await refused(president, { action: 'meeting.open', meetingId }, 'NOTICE_PERIOD');
    await elapse(pool, meetingId);
    await ok(president, { action: 'meeting.open', meetingId });
  };
  const sheet = (meetingId: string, entries: [User, string, User?][]) => ({
    action: 'meeting.attendance', meetingId, reference,
    entries: entries.map(([who, status, holder]) => ({ personId: who.personId, status, proxyHolderId: holder?.personId })),
  });
  const vote = (meetingId: string, position: number, extra: Body) =>
    ({ action: 'meeting.resolve', meetingId, position, text: 'Résolution fictive ' + position, method: 'secret', ...extra });

  await hold(assembly);
  await refused(president, sheet(assembly, [[late, 'present']]), 'NOT_ENTITLED');
  await refused(president, sheet(assembly, [[president, 'present'], [second, 'proxy', treasurer]]), 'PROXY_INVALID');
  await refused(president, sheet(assembly,
    [[president, 'present'], [first, 'proxy', president], [second, 'proxy', president]]), 'PROXY_INVALID');
  await ok(president, sheet(assembly, [[president, 'present'], [first, 'absent'], [second, 'absent']]));
  await refused(president, vote(assembly, 1, { votesFor: 1 }), 'QUORUM_NOT_MET');
  assert.equal((await ok(president, { action: 'meeting.close', meetingId: assembly })).quorumMet, false);
  assert.equal(await count('SELECT COUNT(*) AS total FROM governance_obligation WHERE trigger_id=?', assembly), 0);

  // Second call: same agenda, within the statutory delay, quorum waived by the recorded rule.
  const recall = { action: 'meeting.recall', meetingId: assembly, scheduledAt: after(3), place: 'Salle fictive', reference };
  const again = (await ok(president, recall)).id;
  await refused(president, recall, 'REQUEST_STATE_CONFLICT');
  await ok(president, { action: 'meeting.convene', meetingId: again });
  // The late member joined before the second call and is therefore entitled to it.
  await member(bureau, second, 'consultatif');
  await ok(president, { action: 'meeting.notice', meetingId: again, channel: 'posting', reference,
    personIds: [president, secretary, treasurer, first, second, late].map((who) => who.personId) });
  await elapse(pool, again);
  await ok(president, { action: 'meeting.open', meetingId: again });
  await ok(president, sheet(again, [[president, 'present'], [first, 'present'], [second, 'proxy', first]]));
  await refused(president, vote(again, 1, { method: 'open', votesFor: 2 }), 'SECRET_BALLOT_REQUIRED');
  await refused(president, vote(again, 1, { votesFor: 4 }), 'VOTE_COUNT_INVALID');
  await refused(president, vote(again, 4, { votesFor: 1, votesAgainst: 1, castingVote: 'for' }), 'CASTING_VOTE_INVALID');
  assert.equal((await ok(president, vote(again, 1, { votesFor: 3 }))).outcome, 'adopted');
  await refused(president, sheet(again, [[first, 'absent']]), 'ATTENDANCE_FROZEN');
  const election = (votes: [User, number][]) => ({ election: { organ: 'bureau', function: 'president', seats: 1,
    tallies: votes.map(([who, total]) => ({ personId: who.personId, votes: total })) } });
  assert.equal((await ok(president, vote(again, 2, election([[first, 1], [second, 1]])))).outcome, 'inconclusive');
  const chosen = await ok(president, vote(again, 3, election([[first, 2], [second, 1]])));
  assert.equal(chosen.outcome, 'adopted');
  const decided = await ok(president, vote(again, 4, { method: 'open', votesFor: 1, votesAgainst: 1, castingVote: 'for',
    execution: { organ: 'bureau', function: 'secretaire', dueAt: after(-1), evidence: 'Compte rendu d’exécution' } }));
  assert.equal(decided.outcome, 'adopted');
  assert.equal((await ok(president, { action: 'meeting.close', meetingId: again })).quorumMet, true);

  // Minutes: drafted by one person, approved by another, immutable afterwards.
  await ok(manager, { action: 'minutes.save', meetingId: again, body: 'Projet fictif' });
  await refused(manager, { action: 'minutes.approve', meetingId: again, version: 1 }, 'SELF_APPROVAL');
  await refused(secretary, { action: 'minutes.approve', meetingId: again, version: 1 }, 'IDENTITY_ACCESS_DENIED');
  assert.match((await ok(president, { action: 'minutes.approve', meetingId: again, version: 1 })).digest, /^[0-9a-f]{64}$/);
  await refused(manager, { action: 'minutes.save', meetingId: again, body: 'Rectificatif fictif' }, 'CORRECTION_REASON_REQUIRED');
  assert.equal((await ok(manager, { action: 'minutes.save', meetingId: again, body: 'Rectificatif fictif',
    reason: 'Erreur matérielle fictive' })).version, 2);
  assert.equal(await count("SELECT COUNT(*) AS total FROM governance_minutes WHERE state='approved' AND body='Projet fictif'"), 1);
  assert.equal(await count('SELECT COUNT(*) AS total FROM governance_obligation WHERE trigger_id=?', again), 1);

  // Only the competent organ elects.
  const small = (await ok(president, meeting(bureau, {
    agenda: [{ title: 'Élection hors compétence', kind: 'election' }] }))).id;
  await ok(president, { action: 'meeting.convene', meetingId: small });
  await hold(small);
  await ok(president, sheet(small, [[president, 'present'], [secretary, 'present'], [treasurer, 'present']]));
  await refused(president, vote(small, 1, { election: { organ: 'bureau', function: 'president', seats: 1,
    tallies: [{ personId: first.personId, votes: 2 }] } }), 'ORGAN_NOT_COMPETENT');

  // Ending an office revokes its grants, its delegations and the sessions.
  await h.mandate(president.personId, 'access.delegate');
  const [source] = await pool.execute<(RowDataPacket & { id: string })[]>(
    "SELECT id FROM identity_grant WHERE person_id=? AND permission='meeting.manage' AND revoked_at IS NULL", [president.personId]);
  const delegation = await h.call('/api/v1/identity/administration', 'POST', { action: 'delegation.record', mandateId: source[0]!.id,

    personId: treasurer.personId, permission: 'meeting.manage', functionLabel: 'Délégation fictive', reference,
    ...h.dates }, president.cookie);
  assert.equal(delegation.statusCode, 200, delegation.body);
  await ok(treasurer, { action: 'meeting.cancel', meetingId: (await ok(treasurer, meeting(ag))).id, reference });
  await ok(president, { action: 'meeting.cancel', meetingId: (await ok(president, meeting(bureau))).id, reference });
  const [installed] = await pool.query<(RowDataPacket & { licence_token: string })[]>(
    'SELECT licence_token FROM installation WHERE singleton=1');
  await pool.execute('UPDATE installation SET licence_token=? WHERE singleton=1', [expired]);
  await refused(manager, office(first, 'vice-president'), 'LICENCE_MUTATIONS_UNAVAILABLE');
  // Ending a right stays possible without a valid licence.
  await ok(manager, { action: 'office.end', officeId: presidency, reason: 'resignation', reference });
  await pool.execute('UPDATE installation SET licence_token=? WHERE singleton=1', [installed[0]!.licence_token]);
  assert.equal((await h.call('/api/v1/governance/workspace', 'GET', undefined, president.cookie)).statusCode, 401);
  // The independent delegation mandate stays; everything derived from the office is revoked.
  assert.equal(await count(`SELECT COUNT(*) AS total FROM identity_grant WHERE person_id=? AND revoked_at IS NULL
    AND permission<>'access.delegate'`, president.personId), 0);
  assert.equal(await count('SELECT COUNT(*) AS total FROM identity_grant WHERE person_id=? AND revoked_at IS NULL',
    treasurer.personId), 0);
  await refused(manager, { action: 'office.end', officeId: presidency, reason: 'term', reference }, 'OFFICE_ENDED');

  // Vacancy, bounded interim, then the elected successor.
  const interim = (extra: Body) => office(first, 'president', { basis: 'interim', replacesId: presidency, ...extra });
  await refused(manager, interim({ endsAt: after(200) }), 'TERM_EXCEEDED');
  await refused(manager, office(first, 'president', { basis: 'interim' }), 'INVALID_INPUT');
  await refused(manager, interim({ startsAt: after(0), endsAt: after(40) }), 'DECISION_REQUIRED');
  // Only the competent holder takes the individual designation, never a third party in their name.
  await refused(manager, interim({ startsAt: after(0), endsAt: after(40), decidedByOfficeId: secretariat }),
    'ORGAN_NOT_COMPETENT');
  const temporary = (await local(interim({ startsAt: after(0), endsAt: after(40), decidedByOfficeId: secretariat }))).id;
  await ok(manager, { action: 'office.end', officeId: temporary, reason: 'term', reference });
  await refused(manager, office(second, 'president', { basis: 'election', resolutionId: chosen.id }), 'ELECTION_MISMATCH');
  const successor = (await ok(manager,
    office(first, 'president', { basis: 'election', resolutionId: chosen.id, startsAt: after(0) }))).id;

  const refreshed = async (who: User) => ({ ...who, cookie: await h.fixtureSession(who.accountId) });
  const former = await refreshed(president);
  const elected = await refreshed(first);
  // The delegate lost the derived right and its sessions too.
  assert.equal((await h.call('/api/v1/governance/workspace', 'GET', undefined, treasurer.cookie)).statusCode, 401);
  treasurer.cookie = await h.fixtureSession(treasurer.accountId);
  await refused(treasurer, { action: 'handover.prepare', officeId: presidency, items: 'Dossiers fictifs', reference },
    'IDENTITY_ACCESS_DENIED');
  await ok(former, { action: 'handover.prepare', officeId: presidency, items: 'Registre fictif et clés', reference });
  const receipt = { action: 'handover.receive', officeId: presidency, incomingOfficeId: successor };
  await refused(manager, receipt, 'IDENTITY_ACCESS_DENIED');
  const workspace = async (who: User) => (await h.call('/api/v1/governance/workspace', 'GET', undefined, who.cookie)).json() as {
    offices: { code: string }[]; toReceive: unknown[];
    obligations: { id: string; state: string; overdue: boolean; function: string; holder: string | null; source: { article: string } }[];
  };
  assert.equal((await workspace(elected)).toReceive.length, 1);
  await ok(elected, receipt);
  await refused(elected, receipt, 'REQUEST_STATE_CONFLICT');

  // The officer sees the real obligations of the function held, with source, deadline and evidence.
  const duties = (await workspace(secretary)).obligations;
  assert.ok(duties.length >= 3, JSON.stringify(duties));
  assert.ok(duties.every((item) => item.function === 'secretaire' && item.holder === 'secretaire'));
  assert.ok(duties.some((item) => item.overdue));
  assert.ok(duties.some((item) => item.source.article === (sport ? 'art. 4' : 'art. 18')));
  assert.equal((await workspace(treasurer)).obligations.length, 0);
  assert.deepEqual((await workspace(treasurer)).offices.map((item) => item.code), ['tresorier']);
  const completion = { action: 'obligation.complete', obligationId: duties[0]!.id, evidence: 'RECETTE-ACCUSE' };
  await refused(treasurer, completion, 'IDENTITY_ACCESS_DENIED');
  await ok(secretary, completion);
  await refused(secretary, completion, 'REQUEST_STATE_CONFLICT');

  // Server-rendered journeys, in both languages, with real forms.
  const viewer = await refreshed(manager);
  for (const route of ['/governance', '/governance/organs', '/governance/organs/' + bureau,
    '/governance/meetings/' + again]) {
    const arabic = await h.call(route + '?lang=ar', 'GET', undefined, viewer.cookie);
    assert.equal(arabic.statusCode, 200, arabic.body);
    assert.match(arabic.body, /lang="ar" dir="rtl"/);
    assert.equal((await h.call(route, 'GET')).statusCode, 401);
  }
  const outsider = await user('externe');
  assert.equal((await h.call('/governance/meetings/' + again, 'GET', undefined, outsider.cookie)).statusCode, 404);
  assert.equal((await h.call('/governance/organs/' + bureau, 'GET', undefined, outsider.cookie)).statusCode, 404);
  const submit = (fields: Record<string, string>) => app.inject({ method: 'POST', url: '/governance/command?lang=fr',
    headers: { origin: config.origin, cookie: viewer.cookie, 'content-type': 'application/x-www-form-urlencoded' },
    payload: new URLSearchParams(fields).toString() });
  const posted = await submit({ action: 'meeting.create', returnTo: '/governance/organs/' + ag, organId: ag, kind: 'ordinary',
    scheduledAt: after(30).slice(0, 16), place: 'قاعة وهمية', agenda: 'accounts|تقرير وهمي\nProgramme fictif', reference });
  assert.equal(posted.statusCode, 303, posted.body);
  assert.equal(posted.headers.location, '/governance/organs/' + ag + '?lang=fr');
  const rejected = await submit({ action: 'organ.create', returnTo: 'https://example.invalid', code: 'ag', label: 'X', reference });
  assert.equal(rejected.headers.location, '/governance?lang=fr&error=ORGAN_EXISTS');

  // Statutory parameters: proposed on an assembly decision, approved by someone else, applied by the operator.
  const controller = await user('controle-regles');
  await h.mandate(controller.personId, 'governance.manage');
  controller.cookie = await h.fixtureSession(controller.accountId);
  const propose = { action: 'rule.propose', organCode: 'ag', parameter: 'notice-ordinary-days', value: '21',
    resolutionId: decided.id, effectiveFrom: civilToday(), justification: 'Modification statutaire fictive', reference };
  president.cookie = await h.fixtureSession(president.accountId);
  await refused(president, propose, 'IDENTITY_ACCESS_DENIED');
  await refused(controller, { ...propose, effectiveFrom: '2020-01-01' }, 'INVALID_DATE_RANGE');
  await refused(controller, { ...propose, parameter: 'term-months' }, 'GOVERNANCE_RULE_UNKNOWN');
  const proposal = (await ok(controller, propose)).id;
  const approve = { action: 'rule.decide', proposalId: proposal, outcome: 'approved', reference };
  await refused(controller, approve, 'DECIDER_CONFLICT');
  const approverTwo = await user('controle-second');
  await h.mandate(approverTwo.personId, 'governance.manage');
  approverTwo.cookie = await h.fixtureSession(approverTwo.accountId);
  await assert.rejects(local({ action: 'rule.apply', proposalId: proposal, reference }), /REQUEST_STATE_CONFLICT/);
  await ok(approverTwo, approve);
  await refused(approverTwo, { action: 'rule.apply', proposalId: proposal, reference }, 'IDENTITY_ACCESS_DENIED');
  const rulesPage = await h.call('/governance/rules?lang=ar', 'GET', undefined, controller.cookie);
  assert.equal(rulesPage.statusCode, 200, rulesPage.body);
  assert.equal((await h.call('/governance/rules', 'GET', undefined, outsider.cookie)).statusCode, 403);

  await app.listen({ host: '127.0.0.1', port: Number(new URL(config.origin).port) });
  const browser = await chromium.launch({ executablePath: process.env.NASSIJ_TEST_CHROME, headless: true });
  try {
    const [name, value] = viewer.cookie.split('=');
    for (const lang of ['fr', 'ar']) {
      const context = await browser.newContext({ viewport: { width: 360, height: 800 } });
      await context.addCookies([{ name: name!, value: value!, url: config.origin }]);
      const tab = await context.newPage();
      for (const route of ['/governance', '/governance/organs', '/governance/organs/' + bureau,
        '/governance/meetings/' + again]) {
        await tab.goto(config.origin + route + '?lang=' + lang);
        const report = await new AxeBuilder({ page: tab }).withTags(['wcag2a', 'wcag2aa', 'wcag22aa']).analyze();
        assert.deepEqual(report.violations.map((item) => item.id + ' ' + item.nodes[0]?.html), [], route);
        assert.ok(await tab.evaluate('document.documentElement.scrollWidth<=window.innerWidth'), 'overflow ' + route);
      }
      await context.close();
      const administration = await browser.newContext({ viewport: { width: 360, height: 800 } });
      const [cookieName, cookieValue] = controller.cookie.split('=');
      await administration.addCookies([{ name: cookieName!, value: cookieValue!, url: config.origin }]);
      const rules = await administration.newPage();
      assert.equal((await rules.goto(config.origin + '/governance/rules?lang=' + lang))?.status(), 200);
      const found = await new AxeBuilder({ page: rules }).withTags(['wcag2a', 'wcag2aa', 'wcag22aa']).analyze();
      assert.deepEqual(found.violations.map((item) => item.id + ' ' + item.nodes[0]?.html), []);
      assert.ok(await rules.evaluate('document.documentElement.scrollWidth<=window.innerWidth'), 'overflow rules');
      await administration.close();
    }
  } finally {
    await browser.close();
  }

  await local({ action: 'rule.apply', proposalId: proposal, reference });
  assert.equal(await count("SELECT COUNT(*) AS total FROM governance_proposal WHERE id=? AND state='applied'", proposal), 1);
  await assert.rejects(local({ action: 'rule.apply', proposalId: proposal, reference }), /REQUEST_STATE_CONFLICT/);
  await local({ action: 'resolution.invalidate', resolutionId: decided.id, reference });
  await h.mandate(viewer.personId, 'archives.read');
  const archive = await identityArchive(pool, viewer.cookie.split('=')[1]);
  // Only a mandate that was never verified leaves something to review; the N2-15 scenario covers it.
  assert.ok(Object.entries(archive.governance).every(([name, rows]) => name === 'dependency' || rows.length > 0));
}
