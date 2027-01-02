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
  // The workspace explains where to go and never shows an empty heading.
  const guided = (await h.call('/governance', 'GET', undefined, viewer.cookie)).body;
  assert.match(guided, /Consulter et préparer[\s\S]*href="\/governance\/organs\?lang=fr">Organes<\/a><br>/);
  assert.doesNotMatch(guided, /Rien à signaler/);
  // Organ and meeting pages say what to do next; the agenda is chosen in lists, never typed as codes.
  const organ = (await h.call('/governance/organs/' + bureau, 'GET', undefined, viewer.cookie)).body;
  assert.match(organ, /Que voulez-vous faire \?[\s\S]*name="agenda_kind_1"/);
  assert.doesNotMatch(organ, /decision\||information\|/);
  const sitting = (await h.call('/governance/meetings/' + again, 'GET', undefined, viewer.cookie)).body;
  assert.match(sitting, /class="nj-steps"[\s\S]*Prochaine étape/);
  const outsider = await user('externe');
  assert.equal((await h.call('/governance/meetings/' + again, 'GET', undefined, outsider.cookie)).statusCode, 404);
  assert.equal((await h.call('/governance/organs/' + bureau, 'GET', undefined, outsider.cookie)).statusCode, 404);
  const submit = (fields: Record<string, string>) => app.inject({ method: 'POST', url: '/governance/command?lang=fr',
    headers: { origin: config.origin, cookie: viewer.cookie, 'content-type': 'application/x-www-form-urlencoded' },
    payload: new URLSearchParams(fields).toString() });
  const posted = await submit({ action: 'meeting.create', returnTo: '/governance/organs/' + ag, organId: ag, kind: 'ordinary',
    scheduledAt: after(30).slice(0, 16), place: 'قاعة وهمية', agenda_title_1: 'تقرير وهمي', agenda_kind_1: 'accounts', agenda_title_2: 'Programme fictif', reference });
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
  // FR and AR at phone width: accessibility rules, no sideways scrolling, right-to-left for Arabic.
  const inspect = async (who: User, route: string, shot: string) => {
    const visual = await chromium.launch({ executablePath: process.env.NASSIJ_TEST_CHROME, headless: true });
    try {
      for (const lang of ['fr', 'ar']) {
        const context = await visual.newContext({ viewport: { width: 360, height: 800 } });
        const [cookieName, cookieValue] = who.cookie.split('=');
        await context.addCookies([{ name: cookieName!, value: cookieValue!, url: config.origin }]);
        const tab = await context.newPage();
        assert.equal((await tab.goto(config.origin + route + '?lang=' + lang))?.status(), 200);
        const found = await new AxeBuilder({ page: tab }).withTags(['wcag2a', 'wcag2aa', 'wcag22aa']).analyze();
        assert.deepEqual(found.violations.map((item) => item.id + ' ' + item.nodes[0]?.html), []);
        assert.ok(await tab.evaluate('document.documentElement.scrollWidth<=window.innerWidth'), 'overflow ' + route);
        assert.equal(await tab.evaluate('document.documentElement.dir'), lang === 'ar' ? 'rtl' : 'ltr');
        if (process.env.NASSIJ_SHOTS) {
          await tab.screenshot({ path: `${process.env.NASSIJ_SHOTS}/${shot}-${lang}.png`, fullPage: true });
        }
        await context.close();
      }
    } finally {
      await visual.close();
    }
  };
  // NC-01: a scheduled change waits for its date and then for a person who re-examines it.
  const currentValue = async () => {
    const [rows] = await pool.query<(RowDataPacket & { rules: string | object })[]>(
      "SELECT rules FROM governance_framework WHERE effect_state='effective' ORDER BY version DESC LIMIT 1");
    const raw = rows[0]!.rules;
    return typeof raw === 'string' ? JSON.parse(raw) as FrameworkRules : raw as FrameworkRules;
  };
  const versions = () => count('SELECT COUNT(*) AS total FROM governance_framework');
  const newManager = async (name: string) => {
    const who = await user(name);
    await h.mandate(who.personId, 'governance.manage');
    who.cookie = await h.fixtureSession(who.accountId);
    return who;
  };
  controller.cookie = await h.fixtureSession(controller.accountId);
  approverTwo.cookie = await h.fixtureSession(approverTwo.accountId);
  const later = civilToday(new Date(Date.now() + 5 * day));
  const scheduled = async (value: string, approver = approverTwo) => {
    const item = (await ok(controller, { ...propose, value, effectiveFrom: later })).id;
    await ok(approver, { ...approve, proposalId: item });
    await local({ action: 'rule.apply', proposalId: item, reference });
    return item;
  };
  const due = (proposalId: string) =>
    pool.execute('UPDATE governance_proposal SET effective_from=? WHERE id=?', [civilToday(), proposalId]);
  const effect = (proposalId: string) => ({ action: 'rule.take-effect', proposalId, reference });
  await assert.rejects(local({ ...framework, rules: await currentValue(), effectiveFrom: later }),
    /GOVERNANCE_SCHEDULE_FORBIDDEN/);

  const held = await versions();
  const first22 = await scheduled('22');
  assert.equal(await count("SELECT COUNT(*) AS total FROM governance_proposal WHERE id=? AND state='scheduled'", first22), 1);
  assert.equal(await versions(), held);
  await refused(approverTwo, effect(first22), 'RULE_NOT_DUE');
  await refused(controller, effect(first22), 'DECIDER_CONFLICT');
  await refused(outsider, effect(first22), 'IDENTITY_ACCESS_DENIED');
  await due(first22);
  // Reaching the date changes nothing by itself.
  assert.equal(await versions(), held);
  assert.equal((await currentValue()).organs.find((item) => item.code === 'ag')!.meetings.ordinaryNoticeDays, 21);
  config.recetteConstraints = [{ code: 'preavis-fictif', organ: 'assembly', parameter: 'notice-ordinary-days', min: 30,
    source: 'source-fictive', article: 'art. fictif', proof: 'https://example.invalid/texte' }];
  await refused(approverTwo, effect(first22), 'GOVERNANCE_CONSTRAINT_VIOLATION');
  config.recetteConstraints = undefined;
  const rulesDue = await h.call('/governance/rules?lang=fr', 'GET', undefined, approverTwo.cookie);
  assert.match(rulesDue.body, /rule\.take-effect/);

  const other = await newManager('controle-troisieme');
  const race2 = await Promise.all([approverTwo, other].map((who) => send(who, effect(first22))));
  assert.deepEqual(race2.map((response) => response.statusCode).sort(), [200, 409]);
  assert.equal(await versions(), held + 1);

  const lapsing = await newManager('controle-revoque');
  const orphan = await scheduled('23', lapsing);
  await pool.execute('UPDATE identity_grant SET revoked_at=UTC_TIMESTAMP(3) WHERE person_id=?', [lapsing.personId]);
  await due(orphan);
  await refused(approverTwo, effect(orphan), 'APPROVAL_LAPSED');
  await ok(controller, { action: 'rule.cancel', proposalId: orphan, reference });
  await refused(approverTwo, effect(orphan), 'REQUEST_STATE_CONFLICT');

  const stale = await scheduled('24');
  await local({ ...framework, rules: await currentValue(), effectiveFrom: civilToday() });
  await due(stale);
  await refused(approverTwo, effect(stale), 'GOVERNANCE_REVIEW_REQUIRED');
  await ok(approverTwo, { action: 'rule.cancel', proposalId: stale, reference });

  const older = await scheduled('25');
  const newer = (await ok(controller, { ...propose, value: '26', effectiveFrom: later })).id;
  await ok(other, { ...approve, proposalId: newer });
  await due(older);
  await refused(approverTwo, effect(older), 'DECISION_SUPERSEDED');
  await ok(approverTwo, { action: 'rule.cancel', proposalId: newer, reference });

  await local({ action: 'resolution.invalidate', resolutionId: decided.id, reference });
  approverTwo.cookie = await h.fixtureSession(approverTwo.accountId);
  await refused(approverTwo, effect(older), 'DECISION_REQUIRED');
  await inspect(approverTwo, '/governance/rules', 'rules');

  // Reminders and alerts: computed for those entitled to see them; reading changes nothing.
  const agenda = async (who: User) => (await h.call('/api/v1/governance/agenda', 'GET', undefined, who.cookie)).json() as {
    lead: number; items: { kind: string; state: string; day: string | null }[];
  };
  const frozen = await versions();
  const seen = await agenda(approverTwo);
  assert.equal(seen.lead, 30);
  assert.ok(seen.items.some((item) => item.kind === 'rule-due'), JSON.stringify(seen.items));
  assert.equal(await versions(), frozen);
  assert.equal((await agenda(outsider)).items.length, 0);
  assert.equal((await h.call('/governance/history', 'GET', undefined, outsider.cookie)).statusCode, 403);
  const history = await h.call('/governance/history?lang=fr', 'GET', undefined, approverTwo.cookie);
  assert.equal(history.statusCode, 200, history.body);
  assert.match(history.body, /Décision citée/);
  const reminder = { action: 'setting.change', parameter: 'reminder-lead-days', value: 7, expectedVersion: 0, reference };
  const tooMany = await h.call('/api/v1/configuration/commands', 'POST', { ...reminder, value: 365 }, approverTwo.cookie);
  assert.equal(tooMany.json().error, 'CONFIGURATION_OUT_OF_BOUNDS');
  assert.equal((await h.call('/api/v1/configuration/commands', 'POST', reminder, outsider.cookie)).statusCode, 403);
  assert.equal((await h.call('/api/v1/configuration/commands', 'POST', reminder, approverTwo.cookie)).statusCode, 200);
  assert.equal((await agenda(approverTwo)).lead, 7);
  // The NIN purposes are shown in the hierarchy and are not changed from here.
  const shown = await h.call('/configuration?lang=fr', 'GET', undefined, approverTwo.cookie);
  assert.match(shown.body, /aucun numéro national n’est collecté/);
  assert.doesNotMatch(shown.body, /identity\/identifiers/);
  const locked = await h.call('/api/v1/configuration/commands', 'POST',
    { ...reminder, parameter: 'nin-purposes' }, approverTwo.cookie);
  assert.equal(locked.json().error, 'CONFIGURATION_LOCKED');
  await inspect(approverTwo, '/governance/agenda', 'agenda');
  await inspect(approverTwo, '/governance/history', 'history');
  await inspect(approverTwo, '/governance', 'workspace');
  await ok(approverTwo, { action: 'rule.cancel', proposalId: older, reference });

  // NC-02: the configurable is changed from the administration; what is imposed above cannot be.
  const registrar = await user('responsable-inscriptions');
  await h.mandate(registrar.personId, 'activities.manage');
  registrar.cookie = await h.fixtureSession(registrar.accountId);
  const change = (who: User, body: Body) => h.call('/api/v1/configuration/commands', 'POST', body, who.cookie);
  const setting = { action: 'setting.change', parameter: 'household-document-quota', value: 30, expectedVersion: 0, reference };
  const denied = async (who: User, body: Body, error: string) => {
    const response = await change(who, body);
    assert.equal(response.json().error, error, response.body);
  };
  approverTwo.cookie = await h.fixtureSession(approverTwo.accountId);
  await denied(approverTwo, setting, 'IDENTITY_ACCESS_DENIED');
  await denied(registrar, { ...setting, parameter: 'civil-majority', value: 16 }, 'CONFIGURATION_LOCKED');
  await denied(registrar, { ...setting, parameter: 'maximum-file-size' }, 'CONFIGURATION_LOCKED');
  await denied(registrar, { ...setting, parameter: 'quorum' }, 'DECISION_REQUIRED');
  await denied(registrar, { ...setting, value: 9 }, 'CONFIGURATION_OUT_OF_BOUNDS');
  await denied(registrar, { ...setting, parameter: 'installation-document-quota', value: 5000 }, 'CONFIGURATION_OUT_OF_BOUNDS');
  const both = await Promise.all([change(registrar, setting), change(registrar, { ...setting, value: 40 })]);
  assert.deepEqual(both.map((response) => response.statusCode).sort(), [200, 409]);
  await denied(registrar, setting, 'REQUEST_STATE_CONFLICT');
  assert.equal(await count("SELECT COUNT(*) AS total FROM configuration_value WHERE parameter LIKE '%quota'"), 1);
  const byForm = await h.call('/configuration/command?lang=ar', 'POST', { action: 'setting.change',
    parameter: 'installation-document-quota', value: '500', expectedVersion: '0', reference }, registrar.cookie);
  assert.equal(byForm.headers.location, '/configuration?lang=ar');
  assert.equal((await h.call('/configuration', 'GET', undefined, outsider.cookie)).statusCode, 403);
  const reader = await h.call('/configuration', 'GET', undefined, approverTwo.cookie);
  assert.equal(reader.statusCode, 200, reader.body);
  assert.doesNotMatch(reader.body, /value="household-document-quota"/);
  assert.match(reader.body, /value="reminder-lead-days"/);
  registrar.cookie = await h.fixtureSession(registrar.accountId);
  await inspect(registrar, '/configuration', 'config');

  await h.mandate(viewer.personId, 'archives.read');
  const archive = await identityArchive(pool, viewer.cookie.split('=')[1]);
  // Only a mandate that was never verified leaves something to review; the N2-15 scenario covers it.
  assert.ok(Object.entries(archive.governance).every(([name, rows]) => name === 'dependency' || rows.length > 0));
}
