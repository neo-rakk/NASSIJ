// Acceptance of the independent audit anomalies N2-04 to N2-09, on several instances of the same organ type.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import type { FastifyInstance } from 'fastify';
import type { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { chromium } from 'playwright-core';
import type { AssociationConfig } from '../../apps/nassij/src/config.ts';
import { operateGovernance } from '../../apps/nassij/src/governance/commands.ts';
import type { FrameworkRules } from '../../apps/nassij/src/governance/framework.ts';
import { identityArchive } from '../../apps/nassij/src/identity/archive.ts';
import { operatePeople } from '../../apps/nassij/src/identity/people.ts';
import type { GovernanceConstraint } from '../../apps/nassij/src/regulatory.ts';
import { recetteFramework } from '../../scripts/recette-governance.ts';
import { elapse } from './governance-consolidation.ts';
import { harness } from './identity-consolidation.ts';
import { membershipFees } from './membership-fee.ts';

type Body = Record<string, unknown>;
const reference = 'RECETTE-AUDIT';
const day = 86_400_000;
const after = (days: number) => new Date(Date.now() + days * day).toISOString();
const grounding = { source: 'fiction-droit', article: 'Test', proof: 'https://example.invalid/recette' };
const floor: GovernanceConstraint[] = [
  { ...grounding, code: 'preavis', parameter: 'notice-ordinary-days', organ: 'assembly', min: 15 },
  { ...grounding, code: 'quorum', parameter: 'quorum', organ: 'assembly', min: { num: 1, den: 2 } },
  { ...grounding, code: 'mandat', parameter: 'term-months', organ: 'executive', function: 'president', max: 48 },
  { ...grounding, code: 'elu', parameter: 'attribution', organ: 'executive', function: 'president', required: 'election' },
  { ...grounding, code: 'seconde', parameter: 'second-call-days', organ: 'assembly', max: 15 },
];

export async function governanceAudit(
  app: FastifyInstance, pool: Pool, config: AssociationConfig, nature: FrameworkRules['natures'][number],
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
  const refresh = async (...people: User[]) => {
    for (const who of people) who.cookie = await h.fixtureSession(who.accountId);
  };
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
  const rows = async (sql: string, ...values: string[]) => (await pool.execute<RowDataPacket[]>(sql, values))[0];

  const manager = await user('gestionnaire');
  const approver = await user('approbateur');
  const president = await user('president');
  const challenger = await user('candidat');
  const secretary = await user('secretaire');
  const treasurer = await user('tresorier');
  const chiefA = await user('chef-a');
  const chiefB = await user('chef-b');
  const stranger = await user('honoraire');
  const everyone = [manager, approver, president, challenger, secretary, treasurer, chiefA, chiefB, stranger];
  for (const permission of ['governance.manage', 'meeting.manage', 'meeting.record', 'meeting.certify']) {
    await h.mandate(manager.personId, permission);
  }
  await h.mandate(approver.personId, 'meeting.certify');

  const rules = recetteFramework(nature);
  const record = (change?: (next: FrameworkRules) => void, extra: Body = {}) => {
    const next = structuredClone(rules);
    change?.(next);
    return local({ action: 'framework.record', effectiveFrom: '2026-01-01', rules: next, reference, ...extra });
  };
  const fn = (next: FrameworkRules, organ: string, code: string) =>
    next.organs.find((item) => item.code === organ)!.functions.find((item) => item.code === code)!;
  const meetingsOf = (next: FrameworkRules, organ: string) => next.organs.find((item) => item.code === organ)!.meetings;

  // N2-06 — mandatory limits come from the publication (fictive here), not from a local "verified" mark.
  config.recetteConstraints = floor;
  const verified = (change: (next: FrameworkRules) => void) => record((next) => {
    for (const source of next.sources) source.verification = 'verified';
    change(next);
  });
  for (const change of [
    (next: FrameworkRules) => { meetingsOf(next, 'ag').ordinaryNoticeDays = 10; },
    (next: FrameworkRules) => { meetingsOf(next, 'ag').quorum = { num: 1, den: 4 }; },
    (next: FrameworkRules) => { fn(next, 'bureau', 'president').termMonths = 60; },
    (next: FrameworkRules) => {
      Object.assign(fn(next, 'bureau', 'president'),
        { attributions: [{ mode: 'designation', organ: 'bureau' }], interimBy: undefined });
    },
    (next: FrameworkRules) => { meetingsOf(next, 'ag').secondCall = { maxDays: 30, quorumWaived: true }; },
  ]) await assert.rejects(verified(change), /GOVERNANCE_CONSTRAINT_VIOLATION/);
  // A statute may be stricter than the minimum. No statutory function opens identity or archive rights.
  await assert.rejects(record((next) => {
    Object.assign(fn(next, 'bureau', 'president'), { permissions: [{ permission: 'access.delegate', scope: 'organisation' }] });
  }), /GOVERNANCE_FRAMEWORK_INVALID/);
  await assert.rejects(record((next) => {
    fn(next, 'section', 'chef').permissions = [{ permission: 'governance.manage', scope: 'organisation' }];
  }), /GOVERNANCE_FRAMEWORK_INVALID/);
  await record();

  const organ = async (code: string, label: string) =>
    (await ok(manager, { action: 'organ.create', code, label, reference })).id;
  const ag = await organ('ag', 'Assemblée fictive');
  const bureau = await organ('bureau', 'Bureau fictif');
  const commissionA = await organ('commission', 'Commission A');
  const commissionB = await organ('commission', 'Commission B');
  const sectionA = await organ('section', 'Section A');
  const sectionB = await organ('section', 'Section B');
  const seats = new Map<string, User[]>();
  const join = async (organId: string, category: string, ...people: User[]) => {
    for (const who of people) await ok(manager, { action: 'member.add', organId, personId: who.personId, category, reference });
    seats.set(organId, [...seats.get(organId) ?? [], ...people]);
  };
  const members = [president, challenger, secretary, treasurer, chiefA, chiefB];
  await join(ag, 'adherent', ...members);
  await join(ag, 'consultatif', stranger);
  // N3-01: a second record of a member cannot obtain a second seat, hence a second vote, until someone tells them apart.
  const shadow = await h.local({ action: 'person.create', name: 'president', distinctReference: reference, reference });
  const shadowSeat = { action: 'member.add', organId: ag, personId: (shadow as { id: string }).id, category: 'adherent', reference };
  await refused(manager, shadowSeat, 'DUPLICATE_SUSPECTED');
  await join(bureau, 'elu', president, challenger, secretary, treasurer, stranger);
  await join(commissionA, 'membre', chiefA, secretary);
  await join(commissionB, 'membre', chiefB, secretary);
  await join(sectionA, 'membre', chiefA, secretary);
  await join(sectionB, 'membre', chiefB, secretary);
  const fees = membershipFees(app, pool, config);
  for (const who of [chiefA, chiefB]) {
    if (nature !== 'association') await fees.pay(who.personId);
    await operatePeople(pool, config, { action: 'membership.admit', personId: who.personId, reference }, operator);
  }

  const create = async (organId: string, agenda: string[], days = 20, extra: Body = {}) => (await ok(manager, {
    action: 'meeting.create', organId, kind: 'ordinary', scheduledAt: after(days), place: 'Salle fictive',
    agenda: agenda.map((kind, index) => ({ title: 'Point fictif ' + (index + 1), kind })), reference, ...extra,
  })).id;
  const notify = (meetingId: string, organId: string, extra: Body = {}) => ok(manager, {
    action: 'meeting.notice', meetingId, channel: 'hand', reference,
    personIds: seats.get(organId)!.map((who) => who.personId), ...extra,
  });
  const attend = (meetingId: string, organId: string) => ok(manager, { action: 'meeting.attendance', meetingId, reference,
    entries: seats.get(organId)!.map((who) => ({ personId: who.personId, status: 'present' })) });
  const hold = async (organId: string, agenda: string[]) => {
    const meetingId = await create(organId, agenda);
    await ok(manager, { action: 'meeting.convene', meetingId });
    await notify(meetingId, organId);
    await elapse(pool, meetingId);
    await ok(manager, { action: 'meeting.open', meetingId });
    await attend(meetingId, organId);
    return meetingId;
  };
  const approve = async (meetingId: string) => {
    await ok(manager, { action: 'meeting.close', meetingId });
    await ok(manager, { action: 'minutes.save', meetingId, body: 'Procès-verbal fictif' });
    return (await ok(approver, { action: 'minutes.approve', meetingId, version: 1 })).digest;
  };
  const vote = (meetingId: string, extra: Body) =>
    ({ action: 'meeting.resolve', meetingId, position: 1, text: 'Résolution fictive', method: 'secret', ...extra });
  const election = (organCode: string, role: string, candidates: [User, number][], extra: Body = {}) => ({
    election: { organ: organCode, function: role, seats: 1,
      tallies: candidates.map(([who, votes]) => ({ personId: who.personId, votes })), ...extra },
  });
  const designation = (organCode: string, role: string, who: User, extra: Body = {}) => ({
    designation: { organ: organCode, function: role, people: [{ personId: who.personId }], ...extra },
    method: 'open', votesFor: 4,
  });
  const elect = async (organCode: string, role: string, who: User, extra: Body = {}) => {
    const meetingId = await hold(ag, ['election']);
    const id = (await ok(manager, vote(meetingId, election(organCode, role, [[who, 3]], extra)))).id;
    await approve(meetingId);
    return { id, meetingId };
  };
  const office = (organId: string, who: User, functionCode: string, basis: string, extra: Body = {}) => ({
    action: 'office.record', organId, personId: who.personId, functionCode, basis,
    startsAt: new Date().toISOString(), endsAt: after(365), reference, ...extra,
  });
  const end = (officeId: string, reason = 'resignation') => ok(manager, { action: 'office.end', officeId, reason, reference });

  // N2-04 — the mode, the competent organ, eligibility and the finality of the decision are imposed.
  await refused(manager, office(bureau, president, 'president', 'designation'), 'ATTRIBUTION_MODE_FORBIDDEN');
  await refused(manager, office(bureau, president, 'president', 'election'), 'DECISION_REQUIRED');
  await refused(manager, office(bureau, president, 'president', 'existing'), 'IDENTITY_ACCESS_DENIED');
  await assert.rejects(local(office(bureau, president, 'president', 'existing', { startsAt: after(0) })),
    /HISTORICAL_OFFICE_REQUIRED/);
  await ok(manager, { action: 'member.add', organId: bureau, personId: approver.personId, category: 'elu', reference });
  await refused(approver, office(bureau, president, 'president', 'election'), 'IDENTITY_ACCESS_DENIED');
  seats.set(bureau, [...seats.get(bureau)!, approver]);

  const incompetent = await hold(bureau, ['election', 'decision']);
  await refused(manager, vote(incompetent, election('bureau', 'president', [[president, 2]])), 'ORGAN_NOT_COMPETENT');
  await refused(manager, { ...vote(incompetent, designation('bureau', 'president', president)), position: 2 },
    'ATTRIBUTION_MODE_FORBIDDEN');
  await ok(manager, { action: 'meeting.close', meetingId: incompetent });

  const ballot = await hold(ag, ['election']);
  await refused(manager, vote(ballot, election('bureau', 'president', [[stranger, 2]])), 'NOT_ELIGIBLE');
  const first = (await ok(manager, vote(ballot, election('bureau', 'president', [[president, 4], [challenger, 1]])))).id;
  const firstRecord = () => office(bureau, president, 'president', 'election', { resolutionId: first });
  await refused(manager, firstRecord(), 'DECISION_NOT_FINAL');
  const ballotDigest = await approve(ballot);
  await refused(manager, { ...firstRecord(), personId: challenger.personId }, 'ELECTION_MISMATCH');
  await refused(manager, { ...firstRecord(), startsAt: after(-3) }, 'DECISION_DATE_MISMATCH');
  const presidency = (await local({ ...firstRecord(),
    permissions: ['governance.manage', 'meeting.manage', 'meeting.record', 'meeting.certify'] })).id;
  await refused(manager, firstRecord(), 'DECISION_ALREADY_USED');
  await refresh(president);

  // A second referential: individual designation in the sports fixture, collective decision in the association one.
  let secretariat: string;
  if (sport) {
    await refused(manager, office(bureau, secretary, 'secretaire', 'designation', { decidedByOfficeId: presidency }),
      'ORGAN_NOT_COMPETENT');
    secretariat = (await ok(president, office(bureau, secretary, 'secretaire', 'designation',
      { decidedByOfficeId: presidency }))).id;
  } else {
    const meetingId = await hold(bureau, ['decision']);
    const id = (await ok(manager, vote(meetingId, designation('bureau', 'secretaire', secretary)))).id;
    await approve(meetingId);
    secretariat = (await ok(manager, office(bureau, secretary, 'secretaire', 'designation', { resolutionId: id }))).id;
  }
  const [proof] = await rows(
    'SELECT resolution_id,decision_office_id FROM governance_office WHERE id=?', secretariat);
  assert.ok(proof!.resolution_id || proof!.decision_office_id);

  // A later election supersedes the earlier one; a mandate never overlaps another for a single seat.
  const rival = await elect('bureau', 'president', challenger);
  await refused(manager, office(bureau, challenger, 'president', 'election', { resolutionId: rival.id }), 'SEATS_FILLED');
  const stale = await elect('bureau', 'president', treasurer);
  await refused(manager, office(bureau, challenger, 'president', 'election', { resolutionId: rival.id }), 'DECISION_SUPERSEDED');
  await pool.execute('UPDATE governance_meeting SET closed_at=closed_at-INTERVAL 10 DAY WHERE id=?', [stale.meetingId]);

  // Vacancy, interim and replacement.
  const [termEnd] = await rows('SELECT ends_at FROM governance_office WHERE id=?', presidency);
  const presidencyEnd = new Date(String(termEnd!.ends_at).replace(' ', 'T') + 'Z').toISOString();
  await end(presidency);
  await refresh(president, approver);
  const replacement = (who: User, resolutionId: string) =>
    office(bureau, who, 'president', 'replacement', { replacesId: presidency, resolutionId, endsAt: presidencyEnd });
  await refused(manager, replacement(treasurer, stale.id), 'DECISION_DATE_MISMATCH');
  const interim = office(bureau, challenger, 'president', 'interim', { replacesId: presidency, endsAt: after(30) });
  await refused(manager, interim, 'DECISION_REQUIRED');
  await refused(manager, { ...interim, endsAt: after(90), decidedByOfficeId: secretariat }, 'TERM_EXCEEDED');
  const acting = (await local({ ...interim, decidedByOfficeId: secretariat })).id;
  await end(acting, 'term');
  const successor = await elect('bureau', 'president', challenger);
  const replaced = (await ok(manager, replacement(challenger, successor.id))).id;
  const another = await elect('bureau', 'president', treasurer);
  await refused(manager, replacement(treasurer, another.id), 'VACANCY_FILLED');
  await local({ action: 'resolution.invalidate', resolutionId: another.id, reference });
  await end(replaced, 'error');
  await refused(manager, office(bureau, treasurer, 'president', 'election', { resolutionId: another.id }), 'DECISION_NOT_FINAL');

  // N2-08 — two instances of one type share codes, never members, rights, meetings, duties or minutes.
  const designateResponsible = async (commission: string, who: User) => {
    const meetingId = await hold(bureau, ['decision']);
    const named = designation('commission', 'responsable', who, { organId: commission });
    named.designation.people = [{ personId: who.personId, eligibilityReference: 'RECETTE-ATTESTATION' } as never];
    await refused(manager, vote(meetingId, { ...named, designation: { ...named.designation, organId: undefined } }),
      'ORGAN_INSTANCE_REQUIRED');
    const id = (await ok(manager, vote(meetingId, named))).id;
    await approve(meetingId);
    return id;
  };
  const designationA = await designateResponsible(commissionA, chiefA);
  const designationB = await designateResponsible(commissionB, chiefB);
  const responsible = (commission: string, who: User, resolutionId: string) => office(commission, who, 'responsable',
    'designation', { resolutionId, eligibilityReference: 'RECETTE-ATTESTATION' });
  await refused(manager, responsible(commissionB, chiefA, designationA), 'MEMBER_REQUIRED');
  await join(commissionB, 'membre', chiefA);
  await refused(manager, responsible(commissionB, chiefA, designationA), 'ELECTION_MISMATCH');
  const rights = ['governance.read', 'governance.manage', 'meeting.manage', 'meeting.record', 'meeting.certify'];
  const officeA = (await local({ ...responsible(commissionA, chiefA, designationA), permissions: rights })).id;
  await local({ ...responsible(commissionB, chiefB, designationB), permissions: rights });
  await refresh(chiefA, chiefB);

  const agenda = [{ title: 'Travaux fictifs', kind: 'decision' }];
  const meetingCommand = (organId: string) => ({ action: 'meeting.create', organId, kind: 'ordinary', scheduledAt: after(5),
    place: 'Salle fictive', agenda, reference });
  await refused(chiefA, meetingCommand(commissionB), 'IDENTITY_ACCESS_DENIED');
  await refused(chiefA, { action: 'member.add', organId: commissionB, personId: treasurer.personId, category: 'membre', reference },
    'IDENTITY_ACCESS_DENIED');
  await ok(chiefA, { action: 'meeting.cancel', meetingId: (await ok(chiefA, meetingCommand(commissionA))).id, reference });
  const sessionA = await hold(commissionA, ['decision']);
  const sessionB = await hold(commissionB, ['decision']);
  await refused(chiefA, { action: 'meeting.close', meetingId: sessionB }, 'IDENTITY_ACCESS_DENIED');
  await ok(manager, { action: 'meeting.close', meetingId: sessionA });
  await ok(manager, { action: 'meeting.close', meetingId: sessionB });
  await ok(manager, { action: 'minutes.save', meetingId: sessionB, body: 'Travaux de la commission B' });
  await refused(chiefA, { action: 'minutes.approve', meetingId: sessionB, version: 1 }, 'IDENTITY_ACCESS_DENIED');
  await ok(chiefB, { action: 'minutes.approve', meetingId: sessionB, version: 1 });

  const workspace = async (who: User) => (await h.call('/api/v1/governance/workspace', 'GET', undefined, who.cookie)).json() as {
    obligations: { id: string; organId: string | null; function: string; holder: string | null }[];
    reviews: { id: string; suspended: boolean }[];
  };
  const dutiesA = (await workspace(chiefA)).obligations;
  const dutiesB = (await workspace(chiefB)).obligations;
  assert.deepEqual([...new Set(dutiesA.map((item) => item.organId))], [commissionA]);
  assert.deepEqual([...new Set(dutiesB.map((item) => item.organId))], [commissionB]);
  assert.ok(dutiesA.every((item) => item.holder === 'chef-a'));
  const done = (obligationId: string) => ({ action: 'obligation.complete', obligationId, evidence: 'RECETTE-ACCUSE' });
  await refused(chiefA, done(dutiesB[0]!.id), 'IDENTITY_ACCESS_DENIED');
  await ok(chiefA, done(dutiesA[0]!.id));
  // An explicitly organisation-wide holder keeps access to every instance.
  await ok(manager, done(dutiesB[0]!.id));

  const read = (who: User, path: string) => h.call(path, 'GET', undefined, who.cookie);
  // Membership alone shows the meeting of an organ, never its evidence file.
  assert.equal((await read(chiefB, '/api/v1/governance/meetings/' + sessionA)).statusCode, 404);
  assert.equal((await read(chiefA, '/api/v1/governance/meetings/' + sessionB + '/dossier?version=1')).statusCode, 404);
  assert.equal((await read(chiefB, '/api/v1/governance/meetings/' + sessionB + '/dossier?version=1')).statusCode, 200);
  assert.equal((await read(manager, '/api/v1/governance/meetings/' + sessionB)).statusCode, 200);

  // Section offices: the same codes in two sections stay apart, including individual designations.
  const chiefElection = await elect('section', 'chef', chiefA, { organId: sectionA });
  const chiefElectionB = await elect('section', 'chef', chiefB, { organId: sectionB });
  await refused(manager, office(sectionB, secretary, 'chef', 'election', { resolutionId: chiefElection.id }), 'ELECTION_MISMATCH');
  const headA = (await local({ ...office(sectionA, chiefA, 'chef', 'election', { resolutionId: chiefElection.id }),
    permissions: ['governance.manage'] })).id;
  await local({ ...office(sectionB, chiefB, 'chef', 'election', { resolutionId: chiefElectionB.id }),
    permissions: ['governance.manage'] });
  await refresh(chiefA, chiefB);
  await refused(chiefA, office(sectionB, secretary, 'adjoint', 'designation', { decidedByOfficeId: headA }),
    'IDENTITY_ACCESS_DENIED');
  await refused(manager, office(sectionB, secretary, 'adjoint', 'designation', { decidedByOfficeId: headA }), 'ORGAN_NOT_COMPETENT');
  const deputy = (await ok(chiefA, office(sectionA, secretary, 'adjoint', 'designation', { decidedByOfficeId: headA }))).id;
  await end(deputy);
  await ok(manager, { action: 'handover.prepare', officeId: deputy, items: 'Dossiers de la section A', reference });
  const [otherDeputy] = await rows("SELECT id FROM governance_office WHERE organ_id=? AND function_code='chef'", sectionB);
  await refused(manager, { action: 'handover.receive', officeId: deputy, incomingOfficeId: String(otherDeputy!.id) },
    'REQUEST_STATE_CONFLICT');

  // Losing a condition suspends computer access where the rule says so; the mandate itself remains.
  await operatePeople(pool, config, { action: 'membership.end', personId: chiefA.personId, reference }, operator);
  const [suspended] = await rows('SELECT ended_at,access_suspended_at FROM governance_office WHERE id=?', officeA);
  assert.equal(suspended!.ended_at, null);
  assert.ok(suspended!.access_suspended_at);
  await refresh(chiefA);
  await refused(chiefA, meetingCommand(commissionA), 'IDENTITY_ACCESS_DENIED');
  assert.ok((await workspace(manager)).reviews.some((item) => item.id === officeA && item.suspended));
  const restore = { action: 'office.review', officeId: officeA, outcome: 'access-restored', reference };
  await refused(manager, restore, 'IDENTITY_ACCESS_DENIED');
  await assert.rejects(local(restore), /NOT_ELIGIBLE/);
  if (nature !== 'association') await fees.pay(chiefA.personId);
  await operatePeople(pool, config, { action: 'membership.admit', personId: chiefA.personId, reference }, operator);
  await local(restore);
  await refresh(chiefA);
  await ok(chiefA, { action: 'meeting.cancel', meetingId: (await ok(chiefA, meetingCommand(commissionA))).id, reference });

  // N2-05 — delays are checked against the actual transmission, and the second meeting itself.
  const advance = async (meetingId: string, days: number) => {
    await pool.execute(`UPDATE governance_meeting SET scheduled_at=scheduled_at-INTERVAL ? DAY,
      convened_at=convened_at-INTERVAL ? DAY WHERE id=?`, [days, days, meetingId]);
    await pool.execute(`UPDATE governance_elector SET notice_at=notice_at-INTERVAL ? DAY,
      notice_sent_at=notice_sent_at-INTERVAL ? DAY,notice_received_at=notice_received_at-INTERVAL ? DAY
      WHERE meeting_id=?`, [days, days, days, meetingId]);
  };
  const tooSoon = await create(ag, ['decision'], 10);
  await refused(manager, { action: 'meeting.convene', meetingId: tooSoon }, 'NOTICE_PERIOD');
  const extraordinary = await create(ag, ['decision'], 10, { kind: 'extraordinary' });
  // One person counted twice among the voters stops the convocation until someone tells the records apart.
  const [two] = await pool.execute<RowDataPacket[]>(
    `SELECT e.person_id FROM governance_member e JOIN governance_meeting g ON g.organ_id=e.organ_id
     WHERE g.id=? AND e.voting=1 AND e.ended_at IS NULL LIMIT 2`, [extraordinary]);
  const twice = { action: 'identity.match', personId: String(two[0]!.person_id), otherPersonId: String(two[1]!.person_id),
    reference };
  await operatePeople(pool, config, { ...twice, verdict: 'same' }, operator);
  await refused(manager, { action: 'meeting.convene', meetingId: extraordinary }, 'DUPLICATE_SUSPECTED');
  await operatePeople(pool, config, { ...twice, verdict: 'distinct' }, operator);
  await ok(manager, { action: 'meeting.convene', meetingId: extraordinary });
  await ok(manager, { action: 'meeting.cancel', meetingId: extraordinary, reference });
  await refused(manager, { action: 'meeting.convene', meetingId: extraordinary }, 'REQUEST_STATE_CONFLICT');
  await refused(manager, { action: 'meeting.open', meetingId: tooSoon }, 'REQUEST_STATE_CONFLICT');

  const late = await create(ag, ['decision'], 16);
  await ok(manager, { action: 'meeting.convene', meetingId: late });
  await refused(manager, { action: 'meeting.open', meetingId: late, scheduledAt: after(-1) }, 'INVALID_INPUT');
  await advance(late, 10);
  const ids = seats.get(ag)!.map((who) => who.personId);
  const transmission = (extra: Body) =>
    ({ action: 'meeting.notice', meetingId: late, channel: 'post', reference, personIds: ids, ...extra });
  await refused(manager, transmission({ reference: '' }), 'INVALID_INPUT');
  await refused(manager, transmission({ sentAt: after(-30) }), 'NOTICE_DATE_INVALID');
  await refused(manager, transmission({ sentAt: after(1) }), 'NOTICE_DATE_INVALID');
  await ok(manager, transmission({}));
  await advance(late, 6);
  await refused(manager, { action: 'meeting.open', meetingId: late }, 'NOTICE_PERIOD');

  const exact = await create(ag, ['decision'], 20);
  await ok(manager, { action: 'meeting.convene', meetingId: exact });
  await refused(manager, { action: 'meeting.open', meetingId: exact }, 'REQUEST_NOT_EFFECTIVE');
  await pool.execute('UPDATE governance_meeting SET scheduled_at=UTC_TIMESTAMP(3) WHERE id=?', [exact]);
  await refused(manager, { action: 'meeting.open', meetingId: exact }, 'NOTICE_PROOF_MISSING');
  await pool.execute('UPDATE governance_meeting SET scheduled_at=UTC_TIMESTAMP(3)+INTERVAL 20 DAY WHERE id=?', [exact]);
  await notify(exact, ag);
  await elapse(pool, exact);
  const sentBefore = (seconds: number) => pool.execute(`UPDATE governance_elector e JOIN governance_meeting m
    ON m.id=e.meeting_id SET e.notice_sent_at=m.scheduled_at-INTERVAL ? SECOND WHERE m.id=?`, [seconds, exact]);
  await sentBefore(15 * 86_400 - 1);
  await refused(manager, { action: 'meeting.open', meetingId: exact }, 'NOTICE_PERIOD');
  await sentBefore(15 * 86_400);
  await ok(manager, { action: 'meeting.open', meetingId: exact });
  await ok(manager, { action: 'meeting.close', meetingId: exact });

  const limit = sport ? 8 : 15;
  const recall = (days: number) => ({ action: 'meeting.recall', meetingId: exact, scheduledAt: after(days),
    place: 'Salle fictive', reference });
  await refused(manager, recall(limit + 1), 'SECOND_CALL_EXPIRED');
  const second = (await ok(manager, recall(3))).id;
  await ok(manager, { action: 'meeting.convene', meetingId: second });
  await notify(second, ag);
  await advance(exact, limit + 1);
  await advance(second, limit + 1);
  await refused(manager, { action: 'meeting.open', meetingId: second }, 'SECOND_CALL_EXPIRED');

  // A referential may require proof of receipt.
  await record((next) => { meetingsOf(next, 'commission').noticeFrom = 'receipt'; });
  const received = await create(commissionB, ['decision'], 2);
  await ok(manager, { action: 'meeting.convene', meetingId: received });
  await notify(received, commissionB);
  await pool.execute('UPDATE governance_meeting SET scheduled_at=UTC_TIMESTAMP(3) WHERE id=?', [received]);
  await refused(manager, { action: 'meeting.open', meetingId: received }, 'NOTICE_PROOF_MISSING');
  await record();

  // N2-07 — one procedure, one version; changes are never substituted silently.
  const version = async (meetingId: string) => Number((await rows(
    'SELECT framework_version FROM governance_meeting WHERE id=?', meetingId))[0]!.framework_version);
  const drafted = await create(ag, ['decision']);
  const before = await version(drafted);
  const convoked = await create(ag, ['decision']);
  await ok(manager, { action: 'meeting.convene', meetingId: convoked });
  await record((next) => { meetingsOf(next, 'ag').ordinaryNoticeDays = 18; });
  await refused(manager, { action: 'meeting.convene', meetingId: drafted }, 'GOVERNANCE_REVIEW_REQUIRED');
  await ok(manager, { action: 'meeting.review', meetingId: drafted, reference });
  assert.equal(await version(drafted), before + 1);
  await ok(manager, { action: 'meeting.convene', meetingId: drafted });
  // An issued convocation keeps its version unless the change says pending procedures must be re-examined.
  await notify(convoked, ag);
  await elapse(pool, convoked);
  await ok(manager, { action: 'meeting.open', meetingId: convoked });
  assert.equal(await version(convoked), before);
  await record(undefined, { appliesToPending: 'review' });
  await refused(manager, vote(convoked, { method: 'open', votesFor: 3 }), 'GOVERNANCE_REVIEW_REQUIRED');
  await attend(convoked, ag);
  await ok(manager, { action: 'meeting.review', meetingId: convoked, reference });
  await ok(manager, vote(convoked, { method: 'open', votesFor: 3 }));
  assert.equal(await version(convoked), before);

  // A newly binding rule makes the held version inapplicable: it can neither go on nor be confirmed.
  const pending = await hold(ag, ['election']);
  config.recetteConstraints = [...floor,
    { ...grounding, code: 'preavis-renforce', parameter: 'notice-ordinary-days', organ: 'assembly', min: 30 }];
  await refused(manager, vote(pending, election('bureau', 'president', [[treasurer, 3]])), 'GOVERNANCE_REVIEW_REQUIRED');
  await refused(manager, { action: 'meeting.review', meetingId: pending, reference }, 'GOVERNANCE_CONSTRAINT_VIOLATION');
  await ok(manager, { action: 'meeting.close', meetingId: pending });
  // Meetings already held are still closed and recorded, with new deadlines capped by the ceiling in force.
  // Nothing new starts on a referential that exceeds it.
  config.recetteConstraints = floor;
  const capped = await hold(commissionB, ['decision']);
  config.recetteConstraints = [...floor, { ...grounding, code: 'pv-delai', parameter: 'obligation', organ: 'commission',
    obligation: 'compte-rendu', maxDelayDays: 5 }];
  await ok(manager, { action: 'minutes.save', meetingId: sessionA, body: 'Travaux de la commission A' });
  await ok(manager, { action: 'meeting.close', meetingId: capped });
  await refused(manager, { ...meetingCommand(commissionB), scheduledAt: after(20) }, 'GOVERNANCE_REVIEW_REQUIRED');
  const [deadline] = await rows(`SELECT TIMESTAMPDIFF(HOUR,UTC_TIMESTAMP(3),due_at) AS hours,framework_version
    FROM governance_obligation WHERE trigger_id=?`, capped);
  assert.ok(Number(deadline!.hours) <= 120);
  assert.equal(Number(deadline!.framework_version), await version(capped));
  config.recetteConstraints = floor;

  // Between decision and execution, a change of competence requires a recorded re-examination.
  const decided = await elect('bureau', 'president', treasurer);
  await record((next) => {
    fn(next, 'bureau', 'president').attributions!.push({ mode: 'election', organ: 'bureau' });
  });
  const execution = office(bureau, treasurer, 'president', 'election', { resolutionId: decided.id });
  await refused(manager, execution, 'GOVERNANCE_REVIEW_REQUIRED');
  const executed = (await ok(manager, { ...execution, reviewReference: 'RECETTE-REEXAMEN' })).id;
  assert.equal((await rows('SELECT review_reference FROM governance_office WHERE id=?', executed))[0]!.review_reference,
    'RECETTE-REEXAMEN');

  // N2-09 — the approved file proves the decision and reveals any later change.
  await ok(approver, { action: 'minutes.approve', meetingId: sessionA, version: 1 });
  const file = async (meetingId: string, number = 1) => {
    const response = await read(manager, `/api/v1/governance/meetings/${meetingId}/dossier?version=${number}`);
    assert.equal(response.statusCode, 200, response.body);
    return response.json() as { intact: boolean; consistent: boolean; digest: string; content: string };
  };
  const original = await file(ballot);
  assert.deepEqual([original.intact, original.consistent, original.digest], [true, true, ballotDigest]);
  const content = JSON.parse(original.content) as {
    framework: { version: number; digest: string }; electors: { sentAt: string }[]; quorum: { met: number };
    resolutions: { functionCode: string; tallies: unknown[]; targetOrganId: string }[];
    operations: { action: string; basis: { grants: { permission: string }[] } }[];
  };
  assert.equal(content.resolutions[0]!.functionCode, 'bureau.president');
  assert.equal(content.resolutions[0]!.targetOrganId, bureau);
  assert.ok(content.framework.digest && content.quorum.met && content.electors.every((entry) => entry.sentAt));
  for (const action of ['governance.resolution', 'governance.minutes-approval']) {
    assert.ok(content.operations.find((item) => item.action === action)!.basis.grants.length > 0, action);
  }
  // Secret ballot: totals per candidate only, nothing per voter.
  assert.deepEqual(Object.keys(content.resolutions[0]!.tallies[0] as object).sort(), ['personId', 'votes']);

  const tampered = async (sql: string, undo: string, ...values: string[]) => {
    await pool.execute(sql, values);
    const result = await file(ballot);
    assert.equal(result.consistent && result.intact, false, sql);
    await pool.execute(undo, values);
  };
  await tampered(`UPDATE governance_resolution SET tallies=JSON_SET(tallies,'$[0].votes',9) WHERE id=?`,
    `UPDATE governance_resolution SET tallies=JSON_SET(tallies,'$[0].votes',4) WHERE id=?`, first);
  await tampered("UPDATE governance_resolution SET function_code='bureau.tresorier' WHERE id=?",
    "UPDATE governance_resolution SET function_code='bureau.president' WHERE id=?", first);
  await tampered("UPDATE governance_resolution SET text='Altérée' WHERE id=?",
    "UPDATE governance_resolution SET text='Résolution fictive' WHERE id=?", first);
  await tampered("UPDATE governance_elector SET attendance='absent' WHERE meeting_id=?",
    "UPDATE governance_elector SET attendance='present' WHERE meeting_id=?", ballot);
  await tampered("UPDATE governance_dossier SET content=CONCAT(content,' ') WHERE meeting_id=?",
    'UPDATE governance_dossier SET content=TRIM(content) WHERE meeting_id=?', ballot);

  // A correction is a new motivated version; the earlier one and its proof stay verifiable after rights end.
  await refused(manager, { action: 'minutes.save', meetingId: ballot, body: 'Rectifié' }, 'CORRECTION_REASON_REQUIRED');
  await ok(manager, { action: 'minutes.save', meetingId: ballot, body: 'Rectifié', reason: 'Erreur matérielle' });
  await refused(manager, { action: 'minutes.approve', meetingId: ballot, version: 2 }, 'SELF_APPROVAL');
  await ok(approver, { action: 'minutes.approve', meetingId: ballot, version: 2 });
  await pool.execute('UPDATE identity_grant SET revoked_at=UTC_TIMESTAMP(3) WHERE person_id=?', [approver.personId]);
  const kept = await file(ballot);
  assert.deepEqual([kept.intact, kept.consistent, kept.digest], [true, true, ballotDigest]);
  assert.match((await file(ballot, 2)).content, /"rectifiesVersion":1/);
  // Minutes approved before the file existed are reported as incomplete, never reconstructed.
  await pool.execute('DELETE FROM governance_dossier WHERE meeting_id=?', [sessionB]);
  assert.equal((await read(manager, `/api/v1/governance/meetings/${sessionB}/dossier?version=1`)).json().error,
    'DOSSIER_UNAVAILABLE');
  assert.equal((await read(stranger, `/api/v1/governance/meetings/${ballot}/dossier?version=1`)).statusCode, 404);

  await h.mandate(manager.personId, 'archives.read');
  await refresh(...everyone);
  const archive = await identityArchive(pool, manager.cookie.split('=')[1]);
  assert.ok(archive.governance.dossier!.length >= 2 && archive.governance.evidence!.length > 0);
  await h.mandate(approver.personId, 'meeting.certify');
  await refresh(approver);

  // N2-10 — a suspended holder keeps the mandate, and loses everything that holding it opened.
  const suspendReview = (officeId: string, outcome: string) => ({ action: 'office.review', officeId, outcome, reference });
  const pendingDuty = async (organId: string) => String((await rows(
    "SELECT id FROM governance_obligation WHERE organ_id=? AND state='pending' AND trigger_type<>'resolution' LIMIT 1",
    organId))[0]!.id);
  const activeGrants = async (officeId: string) => (await rows(
    `SELECT g.permission FROM identity_grant g JOIN governance_office_grant l ON l.grant_id=g.id
     WHERE l.office_id=? AND g.revoked_at IS NULL ORDER BY g.permission`, officeId)).map((row) => String(row.permission));
  await ok(manager, { action: 'meeting.close', meetingId: await hold(commissionA, ['decision']) });
  const duty = await pendingDuty(commissionA);
  await ok(manager, suspendReview(officeA, 'access-suspended'));
  await refused(manager, suspendReview(officeA, 'access-suspended'), 'REQUEST_STATE_CONFLICT');
  await refresh(chiefA);
  await refused(chiefA, done(duty), 'IDENTITY_ACCESS_DENIED');
  assert.ok((await workspace(chiefA)).obligations.every((item) => item.organId !== commissionA));
  const [held] = await rows('SELECT ended_at FROM governance_office WHERE id=?', officeA);
  assert.equal(held!.ended_at, null);
  assert.deepEqual(await activeGrants(officeA), []);
  await ok(manager, suspendReview(headA, 'access-suspended'));
  await refused(manager, office(sectionA, secretary, 'adjoint', 'designation', { decidedByOfficeId: headA }),
    'ORGAN_NOT_COMPETENT');
  // The referential changes while access is suspended: only what it still allows comes back.
  await record((next) => {
    const role = fn(next, 'commission', 'responsable');
    role.permissions = role.permissions.filter((item) => item.permission !== 'meeting.certify');
  });
  await refused(manager, suspendReview(officeA, 'access-restored'), 'IDENTITY_ACCESS_DENIED');
  const restored = await local(suspendReview(officeA, 'access-restored')) as unknown as { refused: string[] };
  assert.deepEqual(restored.refused, ['meeting.certify']);
  assert.deepEqual(await activeGrants(officeA),
    ['governance.manage', 'governance.read', 'meeting.manage', 'meeting.record']);
  await refresh(chiefA);
  await ok(chiefA, done(duty));
  const history = await rows(
    'SELECT action,basis,reference FROM governance_evidence WHERE subject_id=? ORDER BY id', officeA);
  for (const action of ['governance.office-access-suspended', 'governance.office-access-restored']) {
    assert.ok(history.some((row) => row.action === action && row.reference === reference), action);
  }
  assert.match(JSON.stringify(history.at(-1)!.basis), /meeting.certify/);
  await record();

  // N2-11 — the receipt proof is completed later, without touching the sending proof.
  await record((next) => { meetingsOf(next, 'ag').noticeFrom = 'receipt'; });
  const posted = await create(ag, ['decision'], 20);
  await ok(manager, { action: 'meeting.convene', meetingId: posted });
  const [firstElector, ...others] = seats.get(ag)!.map((who) => who.personId);
  const receipt = (personId: string, receivedAt: string) =>
    ({ action: 'meeting.receipt', meetingId: posted, personId, receivedAt, channel: 'post', reference: 'RECETTE-AR' });
  await refused(manager, receipt(firstElector!, after(0)), 'NOTICE_PROOF_MISSING');
  await notify(posted, ag, { reference: 'RECETTE-ENVOI' });
  await advance(posted, 10);
  const sending = async () => (await rows(
    'SELECT notice_sent_at,notice_ref,notice_channel FROM governance_elector WHERE meeting_id=? AND person_id=?',
    posted, firstElector!))[0];
  const originalSending = await sending();
  await refused(manager, receipt(firstElector!, after(-11)), 'NOTICE_DATE_INVALID');
  await refused(manager, receipt(firstElector!, after(1)), 'NOTICE_DATE_INVALID');
  await refused(secretary, receipt(firstElector!, after(-6)), 'IDENTITY_ACCESS_DENIED');
  // Received 14 days before the meeting where 15 are required.
  await ok(manager, receipt(firstElector!, after(-4)));
  await refused(manager, receipt(firstElector!, after(-6)), 'NOTICE_ALREADY_RECORDED');
  await refused(manager, { action: 'meeting.notice', meetingId: posted, channel: 'hand', reference, personIds: [firstElector] },
    'NOTICE_ALREADY_RECORDED');
  assert.deepEqual(await sending(), originalSending);
  const concurrent = await Promise.all([send(manager, receipt(others[0]!, after(-6))), send(manager, receipt(others[0]!, after(-7)))]);
  assert.deepEqual(concurrent.map((response) => response.statusCode).sort(), [200, 409]);
  await pool.execute('UPDATE governance_meeting SET scheduled_at=UTC_TIMESTAMP(3)+INTERVAL 10 DAY WHERE id=?', [posted]);
  for (const personId of others.slice(1)) await ok(manager, receipt(personId, after(-6)));
  await advance(posted, 10);
  await refused(manager, { action: 'meeting.open', meetingId: posted }, 'NOTICE_PERIOD');
  const rectify = (extra: Body) =>
    ({ action: 'meeting.notice-rectify', meetingId: posted, personId: firstElector, reference, reason: 'Erreur de saisie', ...extra });
  await refused(approver, rectify({ reason: '', receivedAt: after(-16) }), 'INVALID_INPUT');
  await refused(approver, rectify({ receivedAt: after(-30) }), 'NOTICE_DATE_INVALID');
  await refused(secretary, rectify({ receivedAt: after(-16) }), 'IDENTITY_ACCESS_DENIED');
  await ok(approver, rectify({ withdraw: 'receipt' }));
  await refused(manager, { action: 'meeting.open', meetingId: posted }, 'NOTICE_PROOF_MISSING');
  await ok(manager, receipt(firstElector!, after(-16)));
  await ok(manager, { action: 'meeting.open', meetingId: posted });
  await refused(approver, rectify({ receivedAt: after(-17) }), 'REQUEST_STATE_CONFLICT');
  const trail = await rows('SELECT action,basis FROM governance_evidence WHERE subject_id=? ORDER BY id', posted);
  assert.equal(trail.filter((row) => row.action === 'governance.meeting-receipt').length, seats.get(ag)!.length + 1);
  assert.match(JSON.stringify(trail.find((row) => row.action === 'governance.meeting-notice-rectify')!.basis), /former/);
  await ok(manager, { action: 'meeting.close', meetingId: posted });
  await record();

  // One person is never counted twice, even when two records are linked after they took their seats.
  const newRecord = async (name: string) =>
    (await h.local({ action: 'person.create', name, distinctReference: reference, reference }) as { id: string }).id;
  const verdict = (personId: string, otherPersonId: string, value: 'same' | 'distinct') => operatePeople(pool, config,
    { action: 'identity.match', personId, otherPersonId, verdict: value, reference }, operator);
  const sectionD = await organ('section', 'Section D');
  const alpha = await newRecord('Recette Alpha');
  const beta = await newRecord('Recette Beta');
  const gamma = await newRecord('Recette Gamma');
  const delta = await newRecord('Recette Delta');
  const records = [alpha, beta, gamma, delta];
  for (const personId of records) {
    await ok(manager, { action: 'member.add', organId: sectionD, personId, category: 'membre', reference });
  }
  const opened = async (organId: string, people: string[], agenda: string[]) => {
    const meetingId = await create(organId, agenda);
    await ok(manager, { action: 'meeting.convene', meetingId });
    await ok(manager, { action: 'meeting.notice', meetingId, channel: 'hand', reference, personIds: people });
    await elapse(pool, meetingId);
    await ok(manager, { action: 'meeting.open', meetingId });
    return meetingId;
  };
  type Presence = [string, 'present' | 'absent' | 'proxy', string?];
  const presence = (meetingId: string, ...entries: Presence[]) => ({ action: 'meeting.attendance', meetingId, reference,
    entries: entries.map(([personId, status, proxyHolderId]) =>
      ({ personId, status, ...(proxyHolderId ? { proxyHolderId } : {}) })) });
  const closing = await opened(sectionD, records, ['decision']);
  const correcting = await opened(sectionD, records, ['decision']);
  await verdict(alpha, beta, 'same');
  // The close never counts a duplicate: two records of one person are one presence among three people.
  await ok(manager, presence(closing, [alpha, 'present'], [beta, 'present'], [gamma, 'absent'], [delta, 'absent']));
  await refused(manager, vote(closing, { method: 'open', votesFor: 1 }), 'QUORUM_NOT_MET');
  assert.equal((await ok(manager, { action: 'meeting.close', meetingId: closing })).quorumMet, false);
  // Proxies held under two records of one person do not add up.
  await refused(manager, presence(correcting, [alpha, 'present'], [beta, 'present'], [gamma, 'proxy', alpha],
    [delta, 'proxy', beta]), 'PROXY_INVALID');
  const everyone4 = (meetingId: string, absent?: string) => presence(meetingId,
    ...records.map((personId): Presence => [personId, personId === absent ? 'absent' : 'present']));
  await ok(manager, everyone4(correcting));
  await refused(manager, vote(correcting, { method: 'open', votesFor: 3 }), 'DUPLICATE_SUSPECTED');
  // Before any vote the sheet is corrected: the other record stays listed, and the session goes on.
  await ok(manager, everyone4(correcting, beta));
  await ok(manager, vote(correcting, { method: 'open', votesFor: 3 }));
  assert.equal((await ok(manager, { action: 'meeting.close', meetingId: correcting })).quorumMet, true);
  assert.equal((await rows('SELECT person_id FROM governance_elector WHERE meeting_id=?', correcting)).length, 4);

  // A duplicate confirmed after votes were recorded suspends the decisions until they are counted again.
  const sectionE = await organ('section', 'Section E');
  const epsilon = [await newRecord('Recette Zeta'), await newRecord('Recette Eta'),
    await newRecord('Recette Theta'), await newRecord('Recette Iota')];
  for (const personId of epsilon) {
    await ok(manager, { action: 'member.add', organId: sectionE, personId, category: 'membre', reference });
  }
  const sat = await opened(sectionE, epsilon, ['decision', 'decision', 'decision']);
  await ok(manager, presence(sat, ...epsilon.map((personId): Presence => [personId, 'present'])));
  const carriedBy = { organ: 'bureau', function: 'secretaire', dueAt: after(10), evidence: 'Accusé fictif' };
  const adopt = async (position: number, votes: Body) => (await ok(manager,
    { ...vote(sat, { method: 'open', execution: carriedBy, ...votes }), position })).id;
  const wideVote = await adopt(1, { votesFor: 4 });
  const narrowVote = await adopt(2, { votesFor: 2, votesAgainst: 1, abstentions: 1 });
  await verdict(epsilon[0]!, epsilon[1]!, 'same');
  await refused(manager, { ...vote(sat, { method: 'open', votesFor: 3 }), position: 3 }, 'DUPLICATE_SUSPECTED');
  assert.equal((await ok(manager, { action: 'meeting.close', meetingId: sat })).quorumMet, true);
  await ok(manager, { action: 'minutes.save', meetingId: sat, body: 'Procès-verbal fictif' });
  await ok(approver, { action: 'minutes.approve', meetingId: sat, version: 1 });
  const dutyOf = async (resolutionId: string) =>
    String((await rows('SELECT id FROM governance_obligation WHERE trigger_id=?', resolutionId))[0]!.id);
  const carryOut = async (resolutionId: string) =>
    ({ action: 'obligation.complete', obligationId: await dutyOf(resolutionId), evidence: reference });
  const pageOf = async (url: string) => (await h.call(url, 'GET', undefined, manager.cookie)).body;
  await refused(manager, await carryOut(wideVote), 'DECISION_SUSPENDED');
  assert.match(await pageOf('/governance/meetings/' + sat + '?lang=fr'), /Suspendue : une personne/);
  assert.match(await pageOf('/governance/meetings/' + sat + '?lang=ar'), /معلق: ربما احتُسب/);
  assert.match(await pageOf('/governance/agenda?lang=fr'), /Décision suspendue/);
  const recountOf = (resolutionId: string) =>
    ({ action: 'resolution.recount', resolutionId, reference, findings: 'Recompte fictif' });
  await refused(manager, recountOf(wideVote), 'IDENTITY_ACCESS_DENIED');
  await assert.rejects(local(recountOf(narrowVote)), /DECISION_SUSPENDED/);
  await local(recountOf(wideVote));
  await ok(manager, await carryOut(wideVote));
  await refused(manager, await carryOut(narrowVote), 'DECISION_SUSPENDED');
  // Telling the records apart lifts the suspension.
  await verdict(epsilon[0]!, epsilon[1]!, 'distinct');
  await ok(manager, await carryOut(narrowVote));
  const both = await hold(ag, ['election']);
  await refused(manager, vote(both, { election: { organ: 'section', function: 'chef', organId: sectionD, seats: 1,
    tallies: [{ personId: alpha, votes: 2 }, { personId: beta, votes: 1 }] } }), 'DUPLICATE_SUSPECTED');
  await ok(manager, { action: 'meeting.close', meetingId: both });
  // Nobody records a function for themselves through a second record.
  const myself = await newRecord('Recette Epsilon');
  await verdict(manager.personId, myself, 'same');
  await refused(manager, { ...office(sectionD, manager, 'chef', 'election'), personId: myself }, 'IDENTITY_ACCESS_DENIED');

  // N2-12 — a decision produces an act only while its approved evidence is complete and unchanged.
  const sectionC = await organ('section', 'Section C');
  await join(sectionC, 'membre', president, secretary, treasurer);
  const decide = () => elect('section', 'chef', secretary, { organId: sectionC });
  const appoint = (resolutionId: string) => office(sectionC, secretary, 'chef', 'election', { resolutionId });
  const sample = await decide();
  const act = appoint(sample.id);
  const broken = async (sql: string, undo: string, ...values: string[]) => {
    await pool.execute(sql, values);
    await refused(manager, act, 'DECISION_EVIDENCE_INCONSISTENT');
    await pool.execute(undo, values);
  };
  await broken("UPDATE governance_dossier SET digest=REPEAT('0',64) WHERE meeting_id=?",
    'UPDATE governance_dossier SET digest=SHA2(content,256) WHERE meeting_id=?', sample.meetingId);
  await broken("UPDATE governance_resolution SET tallies=JSON_SET(tallies,'$[0].votes',9) WHERE id=?",
    "UPDATE governance_resolution SET tallies=JSON_SET(tallies,'$[0].votes',3) WHERE id=?", sample.id);
  await broken("UPDATE governance_elector SET notice_ref='ALTERE' WHERE meeting_id=?",
    "UPDATE governance_elector SET notice_ref='RECETTE-AUDIT' WHERE meeting_id=?", sample.meetingId);
  const [storedFile] = await rows('SELECT format,content,digest FROM governance_dossier WHERE meeting_id=?', sample.meetingId);
  await pool.execute('DELETE FROM governance_dossier WHERE meeting_id=?', [sample.meetingId]);
  await refused(manager, act, 'DECISION_EVIDENCE_INCONSISTENT');
  await refused(manager, { action: 'resolution.review', resolutionId: sample.id, reference, findings: 'x' },
    'IDENTITY_ACCESS_DENIED');
  await assert.rejects(local({ action: 'resolution.review', resolutionId: sample.id, reference, findings: 'x' }),
    /DECISION_EVIDENCE_INCONSISTENT/);
  await pool.execute('INSERT INTO governance_dossier VALUES (?,1,?,?,?)',
    [sample.meetingId, String(storedFile!.format), String(storedFile!.content), String(storedFile!.digest)]);
  const appointed = (await ok(manager, act)).id;
  await refused(manager, act, 'DECISION_ALREADY_USED');
  const provenance = await rows(
    "SELECT basis FROM governance_evidence WHERE subject_id=? AND action='governance.office-recorded'", appointed);
  assert.match(JSON.stringify(provenance[0]!.basis), /verified/);
  await end(appointed, 'error');

  // A new approved version written over altered records does not launder them.
  const laundered = await decide();
  await pool.execute("UPDATE governance_resolution SET text='Altérée' WHERE id=?", [laundered.id]);
  await ok(manager, { action: 'minutes.save', meetingId: laundered.meetingId, body: 'Rectifié', reason: 'Essai' });
  await ok(approver, { action: 'minutes.approve', meetingId: laundered.meetingId, version: 2 });
  await refused(manager, appoint(laundered.id), 'DECISION_EVIDENCE_INCONSISTENT');
  await pool.execute("UPDATE governance_resolution SET text='Résolution fictive' WHERE id=?", [laundered.id]);
  await refused(manager, appoint(laundered.id), 'DECISION_EVIDENCE_INCONSISTENT');
  await local({ action: 'resolution.invalidate', resolutionId: laundered.id, reference });
  await refused(manager, appoint(laundered.id), 'DECISION_NOT_FINAL');

  // A decision approved before evidence files existed: documented re-examination, nothing rebuilt.
  const legacy = await decide();
  await pool.execute('DELETE FROM governance_dossier WHERE meeting_id=?', [legacy.meetingId]);
  await pool.execute("DELETE FROM governance_evidence WHERE subject_id=? AND action='governance.minutes-approval'",
    [legacy.meetingId]);
  await refused(manager, appoint(legacy.id), 'DECISION_EVIDENCE_MISSING');
  const reexamine = { action: 'resolution.review', resolutionId: legacy.id, reference: 'RECETTE-ARCHIVES',
    findings: 'Procès-verbal signé et feuille de présence vérifiés' };
  await local(reexamine);
  await assert.rejects(local(reexamine), /REQUEST_STATE_CONFLICT/);
  await pool.execute('UPDATE governance_resolution SET votes_for=8 WHERE id=?', [legacy.id]);
  await refused(manager, appoint(legacy.id), 'DECISION_EVIDENCE_MISSING');
  await pool.execute('UPDATE governance_resolution SET votes_for=0 WHERE id=?', [legacy.id]);
  await ok(manager, appoint(legacy.id));
  assert.equal((await rows('SELECT digest FROM governance_dossier WHERE meeting_id=?', legacy.meetingId)).length, 0);

  // Carrying out a decision follows the same rule.
  const session = await hold(bureau, ['decision']);
  const task = (await ok(manager, vote(session, { method: 'open', votesFor: 4,
    execution: { organ: 'bureau', function: 'secretaire', dueAt: after(10), evidence: 'Accusé fictif' } }))).id;
  const taskId = String((await rows('SELECT id FROM governance_obligation WHERE trigger_id=?', task))[0]!.id);
  await refused(manager, done(taskId), 'DECISION_NOT_FINAL');
  await approve(session);
  await pool.execute("UPDATE governance_resolution SET text='Altérée' WHERE id=?", [task]);
  await refused(manager, done(taskId), 'DECISION_EVIDENCE_INCONSISTENT');
  await pool.execute("UPDATE governance_resolution SET text='Résolution fictive' WHERE id=?", [task]);
  await ok(manager, done(taskId));

  // N2-12 — a mandate recorded ahead of its date opens nothing before it is verified that day.
  const current = async () => String((await rows(
    "SELECT id FROM governance_office WHERE organ_id=? AND function_code='chef' AND ended_at IS NULL", sectionC))[0]!.id);
  await end(await current(), 'error');
  const later = await decide();
  const ahead = { ...appoint(later.id), startsAt: after(1) };
  const future = (await local({ ...ahead, permissions: ['governance.manage'] })).id;
  const takeEffect = { action: 'office.take-effect', officeId: future, reference: 'RECETTE-EFFET' };
  const arrive = (officeId: string) => pool.execute(
    'UPDATE governance_office SET starts_at=UTC_TIMESTAMP(3)-INTERVAL 1 SECOND WHERE id=?', [officeId]);
  assert.deepEqual(await activeGrants(future), []);
  await assert.rejects(local(takeEffect), /REQUEST_NOT_EFFECTIVE/);
  await arrive(future);
  assert.deepEqual(await activeGrants(future), []);
  await refused(manager, takeEffect, 'IDENTITY_ACCESS_DENIED');
  await pool.execute("UPDATE governance_resolution SET text='Altérée' WHERE id=?", [later.id]);
  await assert.rejects(local(takeEffect), /DECISION_EVIDENCE_INCONSISTENT/);
  await pool.execute("UPDATE governance_resolution SET text='Résolution fictive' WHERE id=?", [later.id]);
  const seat = 'UPDATE governance_member SET ended_at=? WHERE organ_id=? AND person_id=?';
  await pool.execute(seat, [new Date(), sectionC, secretary.personId]);
  await assert.rejects(local(takeEffect), /MEMBER_REQUIRED/);
  await pool.execute(seat, [null, sectionC, secretary.personId]);
  await ok(manager, suspendReview(future, 'access-suspended'));
  await assert.rejects(local(takeEffect), /REQUEST_STATE_CONFLICT/);
  await local(suspendReview(future, 'access-restored'));
  assert.deepEqual(await activeGrants(future), []);
  await local(takeEffect);
  assert.deepEqual(await activeGrants(future), ['governance.manage']);
  await assert.rejects(local(takeEffect), /REQUEST_STATE_CONFLICT/);
  const [effect] = await rows(
    "SELECT basis FROM governance_evidence WHERE subject_id=? AND action='governance.office-effective'", future);
  assert.match(JSON.stringify(effect!.basis), /verified/);
  await end(future, 'error');
  // The decision is invalidated between the recording and the effect.
  const revoked = await decide();
  const lapsed = (await ok(manager, { ...appoint(revoked.id), startsAt: after(1) })).id;
  await local({ action: 'resolution.invalidate', resolutionId: revoked.id, reference });
  await arrive(lapsed);
  await refused(manager, { ...takeEffect, officeId: lapsed }, 'DECISION_NOT_FINAL');
  await end(lapsed, 'error');
  // The referential withdraws a permission before the date: it is not issued.
  const reduced = await decide();
  const narrowed = (await local({ ...appoint(reduced.id), startsAt: after(1), permissions: ['governance.manage'] })).id;
  await record((next) => { fn(next, 'section', 'chef').permissions = []; });
  await arrive(narrowed);
  const outcome = await local({ ...takeEffect, officeId: narrowed }) as unknown as { refused: string[] };
  assert.deepEqual(outcome.refused, ['governance.manage']);
  assert.deepEqual(await activeGrants(narrowed), []);
  await record();
  await end(narrowed, 'error');
  // N2-13 — the day of effect applies the same controls as the recording, on the records and rules of that day.
  const effective = (officeId: string, extra: Body = {}) => local({ ...takeEffect, officeId, ...extra });
  const stillClosed = async (officeId: string, error: RegExp) => {
    await assert.rejects(effective(officeId), error);
    assert.deepEqual(await activeGrants(officeId), []);
  };
  const deferred = async (command: Body) => (await local({ ...command, startsAt: after(1) })).id;
  const chefRule = (change: (role: FrameworkRules['organs'][number]['functions'][number]) => void) =>
    record((next) => { change(fn(next, 'section', 'chef')); });

  // A decision replaced by a later one, even though nothing was wrong on the day of the recording.
  const overtaken = await decide();
  const replacedAhead = await deferred({ ...appoint(overtaken.id), permissions: ['governance.manage'] });
  const newer = await elect('section', 'chef', treasurer, { organId: sectionC });
  await arrive(replacedAhead);
  await stillClosed(replacedAhead, /DECISION_SUPERSEDED/);
  // Once the later decision is itself invalidated, the first one stands again.
  await local({ action: 'resolution.invalidate', resolutionId: newer.id, reference });
  await effective(replacedAhead);
  assert.deepEqual(await activeGrants(replacedAhead), ['governance.manage']);
  await assert.rejects(effective(replacedAhead), /REQUEST_STATE_CONFLICT/);
  assert.equal((await activeGrants(replacedAhead)).length, 1);
  await end(replacedAhead, 'error');

  // The referential changes between the recording and the effect.
  const changing = await decide();
  const reshaped = await deferred({ ...appoint(changing.id), permissions: ['governance.manage'] });
  await arrive(reshaped);
  await chefRule((role) => { role.termMonths = 6; });
  await stillClosed(reshaped, /TERM_EXCEEDED/);
  await chefRule((role) => { role.attributions = [{ mode: 'designation', organ: 'bureau' }]; });
  await stillClosed(reshaped, /GOVERNANCE_REVIEW_REQUIRED/);
  await assert.rejects(effective(reshaped, { reviewReference: 'RECETTE-REEXAMEN' }), /ATTRIBUTION_MODE_FORBIDDEN/);
  await chefRule((role) => { role.attributions = [...role.attributions!, { mode: 'designation', organ: 'bureau' }]; });
  await stillClosed(reshaped, /GOVERNANCE_REVIEW_REQUIRED/);
  await chefRule((role) => { role.eligibility = { membership: true, attestation: false, onLoss: 'review' }; });
  await stillClosed(reshaped, /NOT_ELIGIBLE/);
  await chefRule((role) => { role.eligibility = { membership: false, attestation: true, onLoss: 'review' }; });
  await stillClosed(reshaped, /NOT_ELIGIBLE/);
  await record();
  await effective(reshaped);
  assert.deepEqual(await activeGrants(reshaped), ['governance.manage']);
  await end(reshaped, 'error');

  // Seats reduced after two mandates were recorded ahead: neither takes effect until the excess is resolved.
  await chefRule((role) => { role.seats = 2; });
  const pair = await decide();
  const firstSeat = await deferred(appoint(pair.id));
  const pairOther = await elect('section', 'chef', treasurer, { organId: sectionC });
  const secondSeat = await deferred(office(sectionC, treasurer, 'chef', 'election', { resolutionId: pairOther.id }));
  await record();
  await arrive(firstSeat);
  await arrive(secondSeat);
  await stillClosed(firstSeat, /DECISION_SUPERSEDED/);
  await stillClosed(secondSeat, /SEATS_FILLED/);
  await end(firstSeat, 'error');
  await effective(secondSeat);

  // A deferred replacement does not count itself as the holder already filling the vacancy.
  const [seatEnd] = await rows('SELECT ends_at FROM governance_office WHERE id=?', secondSeat);
  await end(secondSeat);
  const filling = await decide();
  const successorAhead = await deferred(office(sectionC, secretary, 'chef', 'replacement', { resolutionId: filling.id,
    replacesId: secondSeat, endsAt: new Date(String(seatEnd!.ends_at).replace(' ', 'T') + 'Z').toISOString() }));
  await arrive(successorAhead);
  await effective(successorAhead);

  // Individual designation: competence is that of the day it was taken, conditions are those of the day of effect.
  const designate = () => deferred({ ...office(sectionC, treasurer, 'adjoint', 'designation',
    { decidedByOfficeId: successorAhead }), permissions: ['governance.read'] });
  const wrongDecider = await designate();
  await arrive(wrongDecider);
  await end(successorAhead, 'error');
  await stillClosed(wrongDecider, /ORGAN_NOT_COMPETENT/);
  await end(wrongDecider, 'error');
  await pool.execute('UPDATE governance_office SET ended_at=NULL,end_reason=NULL,end_reference=NULL WHERE id=?',
    [successorAhead]);
  const designated = await designate();
  await arrive(designated);
  // The decider leaves office in the normal course afterwards: the designation remains validly taken.
  await end(successorAhead);
  await pool.execute(seat, [new Date(), sectionC, treasurer.personId]);
  await stillClosed(designated, /MEMBER_REQUIRED/);
  await pool.execute(seat, [null, sectionC, treasurer.personId]);
  await record((next) => { fn(next, 'section', 'adjoint').attributions = [{ mode: 'designation', organ: 'section' }]; });
  await assert.rejects(effective(designated, { reviewReference: 'RECETTE-REEXAMEN' }), /ORGAN_NOT_COMPETENT/);
  await record();
  await effective(designated);
  assert.deepEqual(await activeGrants(designated), ['governance.read']);
  const [trace] = await rows(
    "SELECT basis FROM governance_evidence WHERE subject_id=? AND action='governance.office-effective'", designated);
  assert.match(JSON.stringify(trace!.basis), new RegExp(successorAhead));
  await end(designated, 'error');
  // N2-14 — a mandate recorded ahead under an earlier schema: grants scheduled, nothing left to verify on the day.
  const requeue = async () => {
    const source = await readFile(
      new URL('../../apps/nassij/migrations/010-deferred-office-requeue.sql', import.meta.url), 'utf8');
    for (const statement of source.split(/;\s*(?:\n|$)/).map((item) => item.trim()).filter(Boolean)) {
      await pool.query(statement);
    }
  };
  const scheduled = async (command: Body) => {
    const officeId = (await local(command)).id;
    await pool.execute('UPDATE governance_office SET starts_at=UTC_TIMESTAMP(3)+INTERVAL 1 DAY WHERE id=?', [officeId]);
    await pool.execute(`UPDATE identity_grant g JOIN governance_office_grant l ON l.grant_id=g.id
      SET g.starts_at=UTC_TIMESTAMP(3)+INTERVAL 1 DAY WHERE l.office_id=?`, [officeId]);
    return officeId;
  };
  const grantRows = async (officeId: string) => (await rows(
    `SELECT g.id,g.permission,g.revoked_at FROM identity_grant g JOIN governance_office_grant l ON l.grant_id=g.id
     WHERE l.office_id=? ORDER BY g.permission,g.id`, officeId)).map((row) => ({ ...row }));
  const planned = await decide();
  const legacyAhead = await scheduled({ ...appoint(planned.id),
    permissions: ['governance.manage', 'meeting.manage', 'meeting.record'] });
  // One of the three was withdrawn before the upgrade: it stays withdrawn and is not asked for again.
  await pool.execute(`UPDATE identity_grant g JOIN governance_office_grant l ON l.grant_id=g.id
    SET g.revoked_at=UTC_TIMESTAMP(3) WHERE l.office_id=? AND g.permission='meeting.record'`, [legacyAhead]);
  const withdrawn = (await grantRows(legacyAhead)).find((row) => row['permission'] === 'meeting.record');
  await requeue();
  await requeue();
  assert.deepEqual(await activeGrants(legacyAhead), []);
  assert.deepEqual((await grantRows(legacyAhead)).find((row) => row['permission'] === 'meeting.record'), withdrawn);
  assert.equal((await rows("SELECT id FROM governance_evidence WHERE subject_id=? AND action='governance.office-effect-requeued'",
    legacyAhead)).length, 1);
  // Restoring access on a mandate still to be verified brings nothing back on its own.
  await ok(manager, suspendReview(legacyAhead, 'access-suspended'));
  await local(suspendReview(legacyAhead, 'access-restored'));
  assert.deepEqual(await activeGrants(legacyAhead), []);
  await arrive(legacyAhead);
  await effective(legacyAhead);
  assert.deepEqual(await activeGrants(legacyAhead), ['governance.manage', 'meeting.manage']);
  assert.equal((await grantRows(legacyAhead)).length, 5);
  await end(legacyAhead, 'error');
  // Suspended before the upgrade: what the suspension withdrew is what will be asked at the date of effect.
  const paused = await decide();
  const legacySuspended = await scheduled({ ...appoint(paused.id), permissions: ['governance.manage'] });
  await ok(manager, suspendReview(legacySuspended, 'access-suspended'));
  await requeue();
  await local(suspendReview(legacySuspended, 'access-restored'));
  assert.deepEqual(await activeGrants(legacySuspended), []);
  await arrive(legacySuspended);
  await effective(legacySuspended);
  assert.deepEqual(await activeGrants(legacySuspended), ['governance.manage']);
  await end(legacySuspended, 'error');
  // A later decision is applied to a migrated mandate like to any other.
  const old = await decide();
  const legacyReplaced = await scheduled({ ...appoint(old.id), permissions: ['governance.manage'] });
  await requeue();
  await elect('section', 'chef', treasurer, { organId: sectionC });
  await arrive(legacyReplaced);
  await stillClosed(legacyReplaced, /DECISION_SUPERSEDED/);
  await end(legacyReplaced, 'error');
  // N2-15 — a mandate recorded ahead that started without verification: everything drawn from it closes until examined.
  const neutralise = async () => {
    const source = await readFile(
      new URL('../../apps/nassij/migrations/011-started-office-neutralisation.sql', import.meta.url), 'utf8');
    for (const statement of source.split(/;\s*(?:\n|$)/).map((item) => item.trim()).filter(Boolean)) {
      await pool.query(statement);
    }
  };
  const unverified = await decide();
  const startedId = (await local({ ...appoint(unverified.id), permissions: ['governance.manage'] })).id;
  await pool.execute(`UPDATE identity_event e JOIN governance_office f ON f.id=e.subject_id
    SET e.occurred_at=f.starts_at-INTERVAL 1 DAY WHERE e.subject_id=? AND e.action='governance.office-recorded'`, [startedId]);
  await refresh(secretary);
  const [issued] = await rows('SELECT grant_id FROM governance_office_grant WHERE office_id=?', startedId);
  await pool.execute(`INSERT INTO identity_grant
      (id,person_id,parent_id,kind,function_label,permission,organ_id,starts_at,ends_at,reference)
    SELECT UUID(),?,id,'delegation','Délégation fictive',permission,organ_id,starts_at,ends_at,'RECETTE' FROM identity_grant
    WHERE id=?`, [treasurer.personId, String(issued!['grant_id'])]);
  await h.mandate(secretary.personId, 'governance.read');
  const [delegated] = await rows('SELECT id FROM identity_grant WHERE parent_id=?', String(issued!['grant_id']));
  const designee = (await local({ ...office(sectionC, treasurer, 'adjoint', 'designation',
    { decidedByOfficeId: startedId }), permissions: ['governance.read'] })).id;
  const tie = await hold(sectionC, ['decision']);
  const casting = (await ok(manager, vote(tie, { method: 'open', votesFor: 1, votesAgainst: 1, abstentions: 1,
    castingVote: 'for', execution: { organ: 'bureau', function: 'secretaire', dueAt: after(10), evidence: 'Accusé' } }))).id;
  await approve(tie);
  await refresh(secretary);
  await neutralise();
  await neutralise();
  assert.deepEqual(await activeGrants(startedId), []);
  assert.deepEqual(await activeGrants(designee), []);
  assert.equal((await rows('SELECT id FROM identity_grant WHERE id=? AND revoked_at IS NULL',
    String(delegated!['id']))).length, 0);
  const independent = await rows(`SELECT permission FROM identity_grant WHERE person_id=? AND revoked_at IS NULL
    AND reference<>'RECETTE-AUDIT' AND permission='governance.read'`, secretary.personId);
  assert.ok(independent.length, 'a right held otherwise is untouched');
  assert.equal((await h.call('/api/v1/governance/workspace', 'GET', undefined, secretary.cookie)).statusCode, 401);
  const [startedRow] = await rows(
    'SELECT effect_pending,ended_at,(SELECT COUNT(*) FROM governance_evidence e WHERE e.subject_id=f.id AND e.action=\'governance.office-effect-neutralised\') AS traces FROM governance_office f WHERE id=?', startedId);
  assert.deepEqual({ ...startedRow }, { effect_pending: 1, ended_at: null, traces: 1 });
  const flagged = async () => (await rows(
    `SELECT subject_type,subject_id FROM governance_dependency WHERE office_id=? AND subject_type IN ('office','resolution')
     ORDER BY subject_type`, startedId)).map((row) => [row['subject_type'], row['subject_id']]);
  assert.deepEqual(await flagged(), [['office', designee], ['resolution', casting]]);
  // No prerogative of the function remains: designation, casting vote and execution of what rested on it.
  await refused(manager, office(sectionC, president, 'adjoint', 'designation', { decidedByOfficeId: startedId }),
    'ORGAN_NOT_COMPETENT');
  const again = await hold(sectionC, ['decision']);
  await refused(manager, vote(again, { method: 'open', votesFor: 1, votesAgainst: 1, abstentions: 1, castingVote: 'for' }),
    'CASTING_VOTE_INVALID');
  await ok(manager, { action: 'meeting.close', meetingId: again });
  const castTask = String((await rows('SELECT id FROM governance_obligation WHERE trigger_id=?', casting))[0]!.id);
  await refused(manager, done(castTask), 'DEPENDENCY_REVIEW_REQUIRED');
  const examine = (subjectType: string, subjectId: string, finding = 'confirmed') =>
    ({ action: 'dependency.review', officeId: startedId, subjectType, subjectId, finding, reference: 'RECETTE-EXAMEN' });
  await refresh(secretary);
  await refused(secretary, examine('resolution', casting), 'IDENTITY_ACCESS_DENIED');
  const listed = (await workspace(manager) as unknown as { dependencies: { subjectId: string }[] }).dependencies;
  assert.ok([designee, casting].every((subject) => listed.some((item) => item.subjectId === subject)));
  // N2-16 — every perimeter a re-examined object belongs to is required, not only the source mandate's organ.
  const reviewer = await user('examinateur');
  const onOrgan = (who: User, organId: string | null) => pool.execute(`INSERT INTO identity_grant
      (id,person_id,kind,function_label,permission,organ_id,starts_at,ends_at,reference)
    VALUES (UUID(),?,'mandate','Examen fictif','governance.manage',?,UTC_TIMESTAMP(3)-INTERVAL 1 DAY,
      UTC_TIMESTAMP(3)+INTERVAL 30 DAY,'RECETTE-PERIMETRE')`, [who.personId, organId]);
  const flag = (type: string, subject: string) => pool.execute(
    'INSERT INTO governance_dependency (office_id,subject_type,subject_id) VALUES (?,?,?)', [startedId, type, subject]);
  const [bureauOffice] = await rows('SELECT id FROM governance_office WHERE organ_id=? ORDER BY starts_at LIMIT 1', bureau);
  const [bureauAct] = await rows(`SELECT id FROM governance_evidence WHERE subject_id=? AND action='governance.office-recorded'`,
    String(bureauOffice!['id']));
  const [tieAct] = await rows(
    "SELECT id FROM governance_evidence WHERE subject_id=? AND action='governance.minutes-approval'", tie);
  const foreign: [string, string][] = [['office', String(bureauOffice!['id'])], ['resolution', decided.id],
    ['act', String(bureauAct!['id'])]];
  for (const [type, subject] of foreign) await flag(type, subject);
  await flag('act', String(tieAct!['id']));
  await onOrgan(reviewer, sectionC);
  await refresh(reviewer);
  const visible = async (who: User) => (await workspace(who) as unknown as { dependencies: { subjectId: string }[] })
    .dependencies.map((item) => item.subjectId);
  for (const [type, subject] of foreign) await refused(reviewer, examine(type, subject), 'IDENTITY_ACCESS_DENIED');
  assert.ok((await visible(reviewer)).includes(casting));
  assert.ok(!(await visible(reviewer)).some((item) => foreign.some(([, subject]) => subject === item)));
  await refused(reviewer, examine('resolution', randomUUID()), 'NOT_FOUND');
  // Voting on a decision, or recording an act oneself, forbids judging it.
  await onOrgan(challenger, null);
  await refresh(challenger);
  await refused(challenger, examine('resolution', decided.id), 'IDENTITY_ACCESS_DENIED');
  assert.ok(!(await visible(challenger)).includes(decided.id));
  await refused(approver, examine('act', String(tieAct!['id'])), 'IDENTITY_ACCESS_DENIED');
  // A contested act of a meeting holds back the execution of its decisions.
  await ok(reviewer, examine('resolution', casting));
  await ok(reviewer, examine('act', String(tieAct!['id']), 'contested'));
  await refused(manager, done(castTask), 'DEPENDENCY_REVIEW_REQUIRED');
  // With the second organ, the same person may examine it, and both habilitations are journalled.
  await onOrgan(reviewer, bureau);
  await refresh(reviewer);
  await ok(reviewer, examine('office', String(bureauOffice!['id'])));
  const [journalled] = await rows(`SELECT basis FROM governance_evidence WHERE subject_id=? AND
    action='governance.dependency-reviewed' ORDER BY id DESC LIMIT 1`, startedId);
  const basis = typeof journalled!['basis'] === 'string' ? JSON.parse(journalled!['basis']) : journalled!['basis'];
  assert.equal(basis.grants.length, 2);
  assert.deepEqual([...basis.organs].sort(), [bureau, sectionC].sort());
  await ok(reviewer, examine('act', String(tieAct!['id'])));
  // A family decision also requires the family right, and stays closed to the people it concerns.
  const request = randomUUID();
  await pool.execute(`INSERT INTO family_request (id,version,person_id,submitted_by,state,reason_ref)
    VALUES (?,1,?,?,'applied','RECETTE-PERIMETRE')`, [request, chiefA.personId, chiefA.personId]);
  const [transition] = await pool.execute<ResultSetHeader>(`INSERT INTO family_transition
    (request_id,account_id,next_state,reference) VALUES (?,?,'applied','RECETTE-PERIMETRE')`, [request, approver.accountId]);
  const familyCase = String(transition.insertId);
  await flag('family-transition', familyCase);
  foreign.push(['family-transition', familyCase]);
  await refused(reviewer, examine('family-transition', familyCase), 'IDENTITY_ACCESS_DENIED');
  await h.mandate(reviewer.personId, 'family.decide');
  await refresh(reviewer);
  assert.ok((await visible(reviewer)).includes(familyCase));
  await ok(reviewer, examine('family-transition', familyCase));
  await pool.execute("UPDATE identity_grant SET revoked_at=UTC_TIMESTAMP(3) WHERE reference='RECETTE-PERIMETRE'");
  for (const [type, subject] of foreign) {
    await pool.execute('DELETE FROM governance_dependency WHERE office_id=? AND subject_type=? AND subject_id=?',
      [startedId, type, subject]);
  }
  await pool.execute("UPDATE governance_dependency SET finding=NULL WHERE office_id=? AND subject_type='resolution'", [startedId]);
  await ok(manager, examine('resolution', casting, 'contested'));
  await refused(manager, done(castTask), 'DEPENDENCY_REVIEW_REQUIRED');
  await ok(manager, examine('resolution', casting));
  await ok(manager, done(castTask));
  await refused(manager, examine('resolution', casting), 'REQUEST_STATE_CONFLICT');
  // Suspension and restoration never bring the rights back; only the full verification does.
  await ok(manager, suspendReview(startedId, 'access-suspended'));
  await local(suspendReview(startedId, 'access-restored'));
  assert.deepEqual(await activeGrants(startedId), []);
  await assert.rejects(effective(designee), /DEPENDENCY_REVIEW_REQUIRED/);
  await local({ action: 'resolution.invalidate', resolutionId: unverified.id, reference });
  await stillClosed(startedId, /DECISION_NOT_FINAL/);
  await pool.execute('DELETE FROM governance_invalidation WHERE resolution_id=?', [unverified.id]);
  await effective(startedId);
  assert.deepEqual(await activeGrants(startedId), ['governance.manage']);
  assert.equal((await rows('SELECT id FROM identity_grant WHERE id=? AND revoked_at IS NULL',
    String(delegated!['id']))).length, 0);
  await ok(manager, examine('office', designee));
  await effective(designee);
  assert.deepEqual(await activeGrants(designee), ['governance.read']);
  // Run once more: what has been verified since stays as it is.
  await neutralise();
  assert.deepEqual(await activeGrants(startedId), ['governance.manage']);
  await end(designee, 'error');
  await end(startedId, 'error');
  // Left waiting for the screens below; a manager without rights to issue may verify it on screen.
  const awaited = await decide();
  const waiting = (await ok(manager, { ...appoint(awaited.id), startsAt: after(1) })).id;
  await arrive(waiting);
  assert.ok((await workspace(manager) as unknown as { awaiting: { id: string }[] }).awaiting.some((item) => item.id === waiting));

  // Re-examinations and suspensions stay in the export.
  const exported = JSON.stringify((await identityArchive(pool, manager.cookie.split('=')[1])).governance.evidence);
  for (const action of ['office-access-restored', 'meeting-notice-rectify', 'resolution-reviewed', 'office-effective']) {
    assert.match(exported, new RegExp('governance.' + action));
  }

  // The new forms (decisions, notice dates, reviews) stay usable on a phone, in French and in Arabic.
  const open = await hold(ag, ['election', 'decision']);
  await operatePeople(pool, config, { action: 'membership.end', personId: chiefB.personId, reference }, operator);
  const draft = await create(commissionB, ['decision']);
  await ok(manager, { action: 'meeting.convene', meetingId: draft });
  await ok(manager, { action: 'meeting.notice', meetingId: draft, channel: 'post', reference,
    personIds: [seats.get(commissionB)![0]!.personId] });
  await app.listen({ host: '127.0.0.1', port: Number(new URL(config.origin).port) });
  const browser = await chromium.launch({ executablePath: process.env.NASSIJ_TEST_CHROME, headless: true });
  try {
    const [name, value] = manager.cookie.split('=');
    for (const lang of ['fr', 'ar']) {
      const context = await browser.newContext({ viewport: { width: 360, height: 800 } });
      await context.addCookies([{ name: name!, value: value!, url: config.origin }]);
      const tab = await context.newPage();
      for (const route of ['/governance', '/governance/organs/' + bureau, '/governance/organs/' + commissionA,
        '/governance/meetings/' + open, '/governance/meetings/' + draft, '/governance/meetings/' + ballot]) {
        const loaded = await tab.goto(config.origin + route + '?lang=' + lang);
        assert.equal(loaded?.status(), 200, route);
        assert.equal(await tab.evaluate('document.documentElement.dir'), lang === 'ar' ? 'rtl' : 'ltr');
        const report = await new AxeBuilder({ page: tab }).withTags(['wcag2a', 'wcag2aa', 'wcag22aa']).analyze();
        assert.deepEqual(report.violations.map((item) => item.id + ' ' + item.nodes[0]?.html), [], route);
        assert.ok(await tab.evaluate('document.documentElement.scrollWidth<=window.innerWidth'), 'overflow ' + route);
      }
      await context.close();
    }
  } finally {
    await browser.close();
  }
  await ok(manager, { ...takeEffect, officeId: waiting });

  // D-085 — a right held over a section bureau reaches that section and nothing else.
  const [org] = await rows('SELECT id FROM organisation');
  const follows = async (label: string) => {
    const section = randomUUID();
    await pool.execute('INSERT INTO activity_section (id,organisation_id,label,reference) VALUES (?,?,?,?)',
      [section, String(org!.id), label, reference]);
    const group = randomUUID();
    await pool.execute('INSERT INTO activity_group (id,section_id,label,season,reference) VALUES (?,?,?,?,?)',
      [group, section, 'Groupe ' + label, 'Saison fictive', reference]);
    return { section, group };
  };
  const areaOne = await follows('Périmètre un');
  const areaTwo = await follows('Périmètre deux');
  const reader = await user('lecteur-section');
  const counter = await user('compteur-section');
  const over = (personId: string, permission: string, organId: string) => h.local({ action: 'mandate.record', personId,
    permission, organId, functionLabel: 'Désignation de recette', reference,
    startsAt: new Date(Date.now() - 3_600_000).toISOString(), endsAt: new Date(Date.now() + 3_600_000).toISOString() });
  // An organ that follows no section cannot be given a section right; the link is an operator act, set once.
  await assert.rejects(over(reader.personId, 'activities.read', sectionA), /INVALID_INPUT/);
  const link = { action: 'organ.link-section', organId: sectionA, sectionId: areaOne.section, reference };
  await refused(manager, link, 'IDENTITY_ACCESS_DENIED');
  await assert.rejects(local({ ...link, organId: commissionA }), /INVALID_INPUT/);
  await local(link);
  await assert.rejects(local({ ...link, sectionId: areaTwo.section }), /ORGAN_EXISTS/);
  await local({ ...link, organId: sectionB, sectionId: areaTwo.section });
  await assert.rejects(over(reader.personId, 'finance.read', sectionA), /INVALID_INPUT/);
  await over(reader.personId, 'activities.read', sectionA);
  await over(counter.personId, 'activities.stats', sectionB);
  await refresh(reader, counter);
  const get = (who: User, route: string) => h.call(route, 'GET', undefined, who.cookie);
  const home = await get(reader, '/activities');
  assert.equal(home.statusCode, 200, home.body);
  assert.match(home.body, /Groupe Périmètre un/);
  assert.doesNotMatch(home.body, /Groupe Périmètre deux/);
  assert.equal((await get(reader, '/activities/groups/' + areaOne.group)).statusCode, 200);
  assert.equal((await get(reader, '/activities/groups/' + areaTwo.group)).statusCode, 403);
  for (const route of ['/activities/offers', '/activities/applications', '/identity/management', '/finance']) {
    assert.equal((await get(reader, route)).statusCode, 403, route);
  }
  const figures = async (who: User) =>
    ((await get(who, '/api/v1/dashboard')).json() as { sections?: { label: string }[] }).sections?.map((item) => item.label);
  assert.deepEqual(await figures(reader), ['Périmètre un']);
  assert.deepEqual(await figures(counter), ['Périmètre deux']);
  // Figures open no roster.
  for (const route of ['/activities', '/activities/groups/' + areaTwo.group]) {
    assert.equal((await get(counter, route)).statusCode, 403, route);
  }
  delete config.recetteConstraints;

  // ED-019 and the common governance engine: a changed framework does not silently change an elector.
  // These category rules are fictive local configuration, never production statutory constraints.
  const categoryRules = (variant: 'base' | 'voice' | 'missing' | 'capacity') => (next: FrameworkRules) => {
    const categories = next.organs.find(item => item.code === 'commission')!.categories;
    if (variant !== 'missing') categories.push({ code: 'observateur', label: { fr: 'Observateur', ar: 'مراقب' },
      voting: variant === 'voice' });
    if (variant === 'capacity') categories[0]!.maxVoting = 1;
  };
  await record(categoryRules('base'));
  const testOrgan = await organ('commission', 'Commission de composition témoin');
  const firstMember = await user('composition-premier');
  const secondMember = await user('composition-second');
  const observer = await user('composition-observateur');
  await join(testOrgan, 'membre', firstMember, secondMember);
  await join(testOrgan, 'observateur', observer);
  const historic = await create(testOrgan, ['information']);
  await ok(manager, { action: 'meeting.convene', meetingId: historic });
  const snapshot = () => rows('SELECT person_id,category,voting FROM governance_elector WHERE meeting_id=? ORDER BY person_id', historic);
  const former = await snapshot();
  assert.equal(former.length, 3);
  assert.equal(Number(former.find(row => row.person_id === observer.personId)!.voting), 0);

  const draftedBeforeChange = await create(testOrgan, ['information']);
  await record(categoryRules('voice'));
  await refused(manager, { action: 'meeting.convene', meetingId: draftedBeforeChange }, 'GOVERNANCE_REVIEW_REQUIRED');
  await ok(manager, { action: 'meeting.review', meetingId: draftedBeforeChange, reference });
  const blocked = async (meetingId: string) => {
    await refused(manager, { action: 'meeting.convene', meetingId }, 'GOVERNANCE_COMPOSITION_REVIEW_REQUIRED');
    assert.equal((await rows('SELECT state FROM governance_meeting WHERE id=?', meetingId))[0]!.state, 'draft');
    assert.equal((await rows('SELECT person_id FROM governance_elector WHERE meeting_id=?', meetingId)).length, 0);
    assert.deepEqual(await snapshot(), former);
  };
  await blocked(draftedBeforeChange);
  const fresh = () => create(testOrgan, ['information']);
  await blocked(await fresh());

  await record(categoryRules('missing'));
  await blocked(await fresh());
  await record(categoryRules('capacity'));
  const excess = await fresh();
  await blocked(excess);
  const diagnostic = await get(manager, '/governance/organs/' + testOrgan + '?lang=ar');
  assert.equal(diagnostic.statusCode, 200, diagnostic.body);
  assert.match(diagnostic.body, /التشكيلة تحتاج إلى تحقق/);

  // The competent manager documents a regularisation using the existing command. No vote or historical meeting is rewritten.
  const [endedMember] = await rows('SELECT id FROM governance_member WHERE organ_id=? AND person_id=? AND ended_at IS NULL',
    testOrgan, secondMember.personId);
  await refused(stranger, { action: 'member.end', memberId: endedMember!.id, reference }, 'IDENTITY_ACCESS_DENIED');
  await ok(manager, { action: 'member.end', memberId: endedMember!.id, reference });
  await ok(manager, { action: 'meeting.convene', meetingId: excess });
  assert.equal((await rows('SELECT person_id FROM governance_elector WHERE meeting_id=?', excess)).length, 2);
  assert.deepEqual(await snapshot(), former);
  assert.equal((await rows('SELECT state FROM governance_meeting WHERE id=?', historic))[0]!.state, 'convened');

  // ED-015 / ED-016: bilingual statutory templates, handover dossier, and idempotent internal obligation reminders.
  assert.equal((await get(stranger, '/governance/templates')).statusCode, 403);
  assert.equal((await get(stranger, '/api/v1/governance/templates')).statusCode, 403);
  const templatesHtml = await get(manager, '/governance/templates?lang=ar');
  assert.equal(templatesHtml.statusCode, 200, templatesHtml.body);
  assert.match(templatesHtml.body, /dir="rtl"/);
  assert.match(templatesHtml.body, /النماذج الأساسية والإجراءات/);
  assert.match(templatesHtml.body, /نموذج محضر اجتماع/);
  const templatesApi = await get(manager, '/api/v1/governance/templates');
  assert.equal(templatesApi.statusCode, 200, templatesApi.body);
  assert.deepEqual(templatesApi.json().templates,
    ['minutes', 'moral-report', 'financial-report', 'correspondence', 'transmission-dossier']);

  // ED-047: a versioned model, continuous numbering and a register that can be searched and registerFile.
  const documents = (command: object, cookie = manager.cookie) => h.call('/api/v1/documents/commands', 'POST', command, cookie);
  const model = { action: 'document.model', code: 'convocation-fictive', prefix: 'CONV', titleFr: 'Courrier fictif',
    titleAr: 'مراسلة وهمية', bodyFr: 'N° {{numero}} — {{organisation}}, {{siege}} :\n{{objet}}', bodyAr: '{{numero}} {{objet}}' };
  assert.equal((await documents(model, stranger.cookie)).statusCode, 403);
  assert.match((await documents({ ...model, bodyFr: '{{inconnu}}' })).body, /DOCUMENT_PLACEHOLDER/);
  const modelReply = await documents(model);
  assert.equal(modelReply.statusCode, 200, modelReply.body);
  const order = { action: 'document.issue', operationId: randomUUID(), modelId: modelReply.json().id, subject: '=Objet fictif' };
  assert.match((await documents({ ...order, subject: undefined })).body, /DOCUMENT_FIELD_REQUIRED/);
  assert.equal((await documents(order)).statusCode, 200);
  assert.equal((await documents(order)).statusCode, 200);
  assert.equal((await documents({ ...order, operationId: randomUUID() })).statusCode, 200);
  const numbers = (await rows('SELECT number FROM document_issued ORDER BY number')).map((row) => String(row.number));
  assert.deepEqual(numbers.map((number) => number.slice(-4)), ['0001', '0002']);
  // A new version changes what is issued afterwards, never what was already issued.
  const revised = await documents({ ...model, bodyFr: 'Nouveau texte {{numero}}' });
  assert.equal(revised.statusCode, 200, revised.body);
  assert.equal((await documents({ ...order, operationId: randomUUID() })).statusCode, 404);
  const shown = await get(manager, '/documents/' + order.operationId + '?lang=fr');
  assert.equal(shown.statusCode, 200, shown.body);
  assert.match(shown.body, /<br>=Objet fictif/);
  assert.equal((await documents({ action: 'document.cancel', documentId: order.operationId, reason: 'Erreur fictive' })).statusCode, 200);
  assert.match((await get(manager, '/documents?lang=ar&q=CONV')).body, /ملغاة/);
  const registerFile = await get(manager, '/documents.csv');
  assert.match(registerFile.body, /Courrier fictif/);
  assert.equal((await get(stranger, '/documents')).statusCode, 403);
  assert.equal((await get(stranger, '/documents/' + order.operationId)).statusCode, 403);

  const [officeRow] = await rows('SELECT id FROM governance_office LIMIT 1');
  if (officeRow) {
    assert.equal((await get(stranger, '/governance/handover/' + officeRow.id)).statusCode, 403);
    assert.equal((await get(stranger, '/api/v1/governance/handover/' + officeRow.id)).statusCode, 403);
    const handoverHtml = await get(manager, '/governance/handover/' + officeRow.id + '?lang=ar');
    assert.equal(handoverHtml.statusCode, 200, handoverHtml.body);
    assert.match(handoverHtml.body, /ملف تسليم المهام/);
    assert.equal((await get(manager, '/api/v1/governance/handover/' + officeRow.id)).statusCode, 200);
  }

  const [pendingObligation] = await rows("SELECT id FROM governance_obligation WHERE state='pending' LIMIT 1");
  if (pendingObligation) {
    const remindPath = '/api/v1/governance/obligations/' + pendingObligation.id + '/remind';
    assert.equal((await h.call(remindPath, 'POST', {}, stranger.cookie)).statusCode, 403);
    const firstRemind = await h.call(remindPath, 'POST', {}, manager.cookie);
    assert.equal(firstRemind.statusCode, 200, firstRemind.body);
    assert.equal(firstRemind.json().created, true);
    const secondRemind = await h.call(remindPath, 'POST', {}, manager.cookie);
    assert.equal(secondRemind.statusCode, 200, secondRemind.body);
    assert.equal(secondRemind.json().created, false);
    assert.equal(secondRemind.json().id, firstRemind.json().id);
    const deliveries = await rows('SELECT mail_state FROM communication_delivery WHERE message_id=?', firstRemind.json().id);
    assert.ok(deliveries.length >= 1);
    assert.ok(deliveries.every((entry) => entry.mail_state === 'none'));
  }

  // ED-017: transversal configurable request catalog, multi-step circuit, separation of duties, attachments & history.
  const step2Approver = await user('requests-approver-2');
  await h.mandate(step2Approver.personId, 'governance.manage');
  const catalogPayload = {
    action: 'catalog.create', code: 'attestation-fictive',
    labelFr: 'Demande d’attestation fictive', labelAr: 'طلب شهادة تجريبية',
    steps: [
      { code: 'verif', labelFr: 'Vérification', labelAr: 'التحقق', permission: 'governance.manage' },
      { code: 'validation', labelFr: 'Validation finale', labelAr: 'المصادقة النهائية', permission: 'governance.manage' },
    ],
    attachmentRequired: true, reference,
  };
  assert.equal((await h.call('/api/v1/requests/catalog', 'POST', catalogPayload, stranger.cookie)).statusCode, 403);
  const createdCatalog = await h.call('/api/v1/requests/catalog', 'POST', catalogPayload, manager.cookie);
  assert.equal(createdCatalog.statusCode, 200, createdCatalog.body);
  const catalogId = String(createdCatalog.json().id);
  const submittedReq = await h.call('/api/v1/requests/commands', 'POST', {
    action: 'request.submit', catalogId, title: 'Attestation de présence', details: 'Dossier initial',
  }, stranger.cookie);
  assert.equal(submittedReq.statusCode, 200, submittedReq.body);
  const requestId = String(submittedReq.json().id);
  // Self-approval and approving without required attachment are refused.
  assert.equal((await h.call('/api/v1/requests/commands', 'POST',
    { action: 'request.approve-step', requestId, reference }, stranger.cookie)).statusCode, 403);
  const missingDoc = await h.call('/api/v1/requests/commands', 'POST',
    { action: 'request.approve-step', requestId, reference }, manager.cookie);
  assert.equal(missingDoc.statusCode, 409);
  assert.match(missingDoc.body, /DOCUMENT_MISSING/);
  // Request info -> requester attaches PDF and resubmits.
  assert.equal((await h.call('/api/v1/requests/commands', 'POST',
    { action: 'request.request-info', requestId, note: 'Joindre justificatif' }, manager.cookie)).statusCode, 200);
  const pdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
  const boundary = 'recette-req-file';
  const uploadPayload = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="justif.pdf"\r\nContent-Type: application/pdf\r\n\r\n`),
    pdf, Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  const reqUpload = await app.inject({
    url: '/requests/files/' + requestId + '?lang=fr', method: 'POST', payload: uploadPayload,
    headers: { origin: config.origin, 'content-type': 'multipart/form-data; boundary=' + boundary, cookie: stranger.cookie },
  });
  assert.equal(reqUpload.statusCode, 303);
  assert.doesNotMatch(String(reqUpload.headers.location), /error=/);
  assert.equal((await h.call('/api/v1/requests/commands', 'POST',
    { action: 'request.resubmit', requestId, details: 'Dossier complété avec justificatif' }, stranger.cookie)).statusCode, 200);
  // Step 1 approved by manager -> advances to step 2 (still submitted). Same manager cannot approve step 2 (separation of duties).
  const step1 = await h.call('/api/v1/requests/commands', 'POST',
    { action: 'request.approve-step', requestId, note: 'Étape 1 OK', reference }, manager.cookie);
  assert.equal(step1.statusCode, 200, step1.body);
  assert.equal(step1.json().state, 'submitted');
  assert.equal(step1.json().currentStep, 1);
  assert.equal((await h.call('/api/v1/requests/commands', 'POST',
    { action: 'request.approve-step', requestId, note: 'Tentative doublon', reference }, manager.cookie)).statusCode, 403);
  // Step 2 approved by second independent manager -> approved.
  const step2 = await h.call('/api/v1/requests/commands', 'POST',
    { action: 'request.approve-step', requestId, note: 'Validation finale', reference }, step2Approver.cookie);
  assert.equal(step2.statusCode, 200, step2.body);
  assert.equal(step2.json().state, 'approved');
  assert.equal(step2.json().currentStep, 2);
  const reqEvents = await rows('SELECT action FROM workflow_request_event WHERE request_id=? ORDER BY recorded_at,id', requestId);
  assert.equal(reqEvents.length, 5);
  const [reqFile] = await rows('SELECT id FROM workflow_request_file WHERE request_id=?', requestId);
  assert.equal((await get(observer, '/requests/files/' + reqFile!.id)).statusCode, 403);
  const reqFileDownload = await app.inject({ url: '/requests/files/' + reqFile!.id, method: 'GET', headers: { cookie: stranger.cookie } });
  assert.equal(reqFileDownload.statusCode, 200);
  assert.equal(reqFileDownload.headers['cache-control'], 'no-store');
  assert.deepEqual(reqFileDownload.rawPayload, pdf);
  const reqAr = await get(manager, '/requests?lang=ar');
  assert.equal(reqAr.statusCode, 200, reqAr.body);
  assert.match(reqAr.body, /dir="rtl"/);
  assert.match(reqAr.body, /الطلبات ومسارات المصادقة/);
}
