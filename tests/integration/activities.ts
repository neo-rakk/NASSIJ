// Lot 3: sections, groups, assignments, registration from the public interface, decisions and attendance.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import type { FastifyInstance } from 'fastify';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { chromium } from 'playwright-core';
import type { AssociationConfig } from '../../apps/nassij/src/config.ts';
import { identityArchive } from '../../apps/nassij/src/identity/archive.ts';
import { authorisedFamilyMembers } from '../../apps/nassij/src/identity/representation.ts';
import { civilToday } from '../../apps/nassij/src/profile.ts';
import { harness } from './identity-consolidation.ts';

type Body = Record<string, unknown>;
const reference = 'RECETTE-ACTIVITES';
const day = 86_400_000;
const at = (offset: number) => new Date(Date.now() + offset).toISOString();
const dayOf = (offset: number) => civilToday(new Date(Date.now() + offset));
const pdf = Buffer.from('%PDF-1.4\n% recette fictive\n');
const born = (years: number) => (Number(civilToday().slice(0, 4)) - years) + '-01-15';

function multipart(fields: Record<string, string>, files: Record<string, Buffer> = {}) {
  const boundary = 'recette-boundary';
  const parts: Buffer[] = [];
  for (const [name, value] of Object.entries(fields)) {
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`));
  }
  for (const [name, data] of Object.entries(files)) {
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"; filename="piece.pdf"\r\n` +
      'Content-Type: application/pdf\r\n\r\n'), data, Buffer.from('\r\n'));
  }
  parts.push(Buffer.from(`--${boundary}--\r\n`));
  return { payload: Buffer.concat(parts), contentType: 'multipart/form-data; boundary=' + boundary };
}

export async function activityScenarios(app: FastifyInstance, pool: Pool, config: AssociationConfig, sport: boolean) {
  const h = harness(app, pool, config);
  const user = async (name: string) => {
    const account = await h.actor(name);
    return { ...account, cookie: await h.fixtureSession(account.accountId) };
  };
  type User = Awaited<ReturnType<typeof user>>;
  const send = (who: User | undefined, command: Body) =>
    h.call('/api/v1/activities/commands', 'POST', command, who?.cookie);
  const ok = async (who: User, command: Body) => {
    const response = await send(who, command);
    assert.equal(response.statusCode, 200, JSON.stringify(command) + response.body);
    return response.json() as { id: string; state: string; personId: string };
  };
  const refused = async (who: User, command: Body, error: string) => {
    const response = await send(who, command);
    assert.equal(response.json().error, error, JSON.stringify(command) + response.body);
  };
  const rows = async (sql: string, ...values: string[]) => (await pool.execute<RowDataPacket[]>(sql, values))[0];
  let ip = 0;
  const submit = (url: string, fields: Record<string, string>, files?: Record<string, Buffer>) => {
    const body = multipart(fields, files);
    return app.inject({ method: 'POST', url, payload: body.payload, remoteAddress: '198.51.100.' + (++ip % 250 + 1),
      headers: { origin: config.origin, 'content-type': body.contentType } });
  };
  const codeIn = (body: string) => /<code dir="ltr">([A-Za-z0-9_-]{22})<\/code>/.exec(body)?.[1] ?? '';

  const manager = await user('responsable-activites');
  const secretary = await user('charge-inscriptions');
  const coach = await user('encadrant');
  const stranger = await user('sans-mandat');
  await h.mandate(manager.personId, 'activities.manage');
  await h.mandate(secretary.personId, 'registration.decide');
  await h.mandate(secretary.personId, 'membership.manage');

  // N3-04: the fee is invoiced, declared, then reconciled by another person before the club can confirm.
  const settleMembership = async (applicationId: string, confirmation: Body) => {
    const treasurer = await user('tresorier-club');
    const controller = await user('controleur-club');
    await h.mandate(treasurer.personId, 'finance.record');
    await h.mandate(controller.personId, 'finance.approve');
    const money = async (who: User, command: Body) => {
      const response = await h.call('/api/v1/finance/commands', 'POST', { reference, ...command }, who.cookie);
      assert.equal(response.statusCode, 200, response.body);
      return (response.json() as { id: string }).id;
    };
    const account = (code: string, kind: string) =>
      money(treasurer, { action: 'account.create', code, label: 'Compte fictif ' + code, kind });
    const bank = await account('5120', 'bank');
    const year = civilToday().slice(0, 4);
    await money(controller, { action: 'exercise.open', startsOn: year + '-01-01', endsOn: year + '-12-31' });
    await refused(secretary, confirmation, 'PAYMENT_REQUIRED');
    const receivableId = await money(treasurer, { action: 'application.invoice', applicationId, amount: '2000',
      dueOn: year + '-12-31', receivableAccountId: await account('4110', 'receivable'),
      revenueAccountId: await account('7000', 'revenue') });
    await refused(secretary, confirmation, 'PAYMENT_NOT_VERIFIED');
    const paymentId = await money(treasurer, { action: 'payment.declare', payer: 'Adhérent fictif', method: 'ccp',
      externalReference: 'CCP-ADHESION', receivedOn: civilToday(), bankAccountId: bank,
      allocations: [{ receivableId, amount: '2000' }] });
    // A declared reference proves nothing until it is reconciled.
    await refused(secretary, confirmation, 'PAYMENT_NOT_VERIFIED');
    await money(controller, { action: 'payment.reconcile', paymentId });
  };

  // Sections and groups; a command without mandate or session is refused.
  const sectionCommand = { action: 'section.create', label: sport ? 'Athlétisme' : 'Culture', reference };
  assert.equal((await send(undefined, sectionCommand)).statusCode, 401);
  await refused(stranger, sectionCommand, 'IDENTITY_ACCESS_DENIED');
  const section = (await ok(manager, sectionCommand)).id;
  await refused(manager, sectionCommand, 'ALREADY_EXISTS');
  const groupOf = async (label: string, extra: Body = {}) =>
    (await ok(manager, { action: 'group.create', sectionId: section, label, season: '2026-2027', reference, ...extra })).id;
  const juniors = await groupOf('Juniors', { minAge: 8, maxAge: 17, capacity: 2 });
  const seniors = await groupOf('Adultes');
  await refused(manager, { action: 'section.archive', sectionId: section, reference }, 'GROUPS_ACTIVE');
  const coaching = (await ok(manager, { action: 'assignment.start', groupId: juniors, personId: coach.personId,
    role: 'coach', reference })).id;
  assert.ok(coaching);

  // Campaigns: a draft is invisible; publication opens the public form.
  const offer = async (extra: Body) => (await ok(manager, { action: 'offer.create', kind: 'activity',
    titleFr: 'Activité de recette', titleAr: 'نشاط تجريبي', opensOn: dayOf(-day), closesOn: dayOf(30 * day),
    reference, ...extra })).id;
  const children = await offer({ groupId: juniors, capacity: 1, minAge: 8, maxAge: 17,
    fields: [{ code: 'school', fr: 'École', ar: 'المدرسة', type: 'text', required: true }],
    documents: [{ code: 'certificate', fr: 'Certificat médical', ar: 'شهادة طبية', required: true }] });
  const answer = (name: string, extra: Record<string, string> = {}) => ({ name, birthDate: born(11),
    representativeName: 'Parent fictif', representativeRelation: 'parent', email: 'famille@example.invalid',
    field_school: 'École fictive', consent: 'yes', ...extra });
  const piece = { doc_certificate: pdf };
  assert.equal((await submit('/inscriptions/' + children, answer('Enfant Un'), piece)).statusCode, 404);
  await ok(manager, { action: 'offer.publish', offerId: children, reference });
  const page = await app.inject({ url: '/inscriptions/' + children });
  assert.equal(page.statusCode, 200);
  assert.match(page.body, /Certificat médical/);

  const rejects = async (fields: Record<string, string>, error: RegExp, files: Record<string, Buffer> = piece) => {
    const response = await submit('/inscriptions/' + children, fields, files);
    assert.ok(response.statusCode >= 400, response.body);
    assert.match(response.body, error);
  };
  await rejects(answer('Enfant Un', { representativeName: '' }), /représentant légal/);
  await rejects(answer('Enfant Un', { birthDate: born(30) }), /âge ne correspond pas/);
  await rejects(answer('Enfant Un', { field_school: '' }), /champs saisis/);
  await rejects(answer('Enfant Un', { website: 'spam' }), /champs saisis/);
  await rejects(answer('Enfant Un'), /pièce obligatoire/, {});
  await rejects(answer('Enfant Un'), /PDF, PNG et JPEG/, { doc_certificate: Buffer.from('<script>alert(1)</script>') });
  await rejects(answer('Enfant Un'), /2 Mo/, { doc_certificate: Buffer.concat([pdf, Buffer.alloc(2 * 1024 * 1024)]) });
  assert.equal((await app.inject({ method: 'POST', url: '/inscriptions/' + children,
    headers: { origin: 'https://ailleurs.example.invalid' } })).statusCode, 403);
  assert.equal((await rows('SELECT COUNT(*) AS n FROM registration_household'))[0]!.n, 0);

  // Family registration: one code, two children; another family cannot read them.
  const first = await submit('/inscriptions/' + children, answer('Enfant <Un>'), piece);
  assert.equal(first.statusCode, 201, first.body);
  const household = codeIn(first.body);
  assert.ok(household);
  const second = await submit('/inscriptions/' + children, answer('Enfant Deux', { household, email: '' }), piece);
  assert.equal(second.statusCode, 201, second.body);
  assert.equal(codeIn(second.body), household);
  await rejects(answer('Enfant Deux', { household }), /existe déjà/);
  const other = codeIn((await submit('/inscriptions/' + children, answer('Autre Enfant'), piece)).body);
  assert.notEqual(other, household);
  const follow = (token: string) => app.inject({ method: 'POST', url: '/inscriptions/suivi', payload: { token },
    remoteAddress: '203.0.113.' + (++ip % 250 + 1), headers: { origin: config.origin } });
  const mine = await follow(household);
  assert.equal(mine.statusCode, 200);
  assert.match(mine.body, /Enfant &lt;Un&gt;/);
  assert.doesNotMatch(mine.body, /Autre Enfant/);
  assert.equal((await follow('A'.repeat(22))).statusCode, 404);
  assert.equal((await rows('SELECT COUNT(*) AS n FROM registration_household WHERE token_digest=?', household))[0]!.n, 0);

  const applicationOf = async (name: string) =>
    String((await rows('SELECT id FROM registration_application WHERE applicant_name=?', name))[0]!.id);
  const one = await applicationOf('Enfant <Un>');
  const two = await applicationOf('Enfant Deux');
  const accept = (applicationId: string) => ({ action: 'application.accept', applicationId, personId: 'new', reference });

  // Complement request and answer; the applicant of another family cannot answer it.
  await refused(manager, accept(one), 'IDENTITY_ACCESS_DENIED');
  await ok(secretary, { action: 'application.request-info', applicationId: one, message: 'Certificat illisible' });
  const reply = (token: string) => submit('/inscriptions/suivi/dossier',
    { token, applicationId: one, action: 'reply', message: 'Nouvelle pièce' }, piece);
  assert.equal((await reply(other)).statusCode, 404);
  const answered = await reply(household);
  assert.equal(answered.statusCode, 200, answered.body);

  // The last place cannot be given twice, even by concurrent decisions.
  for (const applicationId of [one, two]) {
    await ok(secretary, { action: 'application.verify-representation', applicationId, representationReference: reference,
      authorizationReference: reference });
  }
  const decisions = await Promise.all([send(secretary, accept(one)), send(secretary, accept(two))]);
  assert.deepEqual(decisions.map((item) => item.statusCode).sort(), [200, 409]);
  const winner = decisions[0]!.statusCode === 200 ? one : two;
  const loser = winner === one ? two : one;
  assert.equal(decisions.find((item) => item.statusCode === 409)!.json().error, 'OFFER_FULL');
  const child = decisions.find((item) => item.statusCode === 200)!.json().personId as string;
  await ok(secretary, { action: 'application.waitlist', applicationId: loser, reference });
  // Acceptance alone assigns nobody; confirmation does.
  assert.equal((await rows('SELECT id FROM activity_assignment WHERE person_id=?', child)).length, 0);
  await ok(secretary, { action: 'application.confirm', applicationId: winner, reference });
  assert.equal((await rows('SELECT id FROM activity_assignment WHERE person_id=? AND ended_at IS NULL', child)).length, 1);
  assert.equal((await rows('SELECT id FROM identity_membership WHERE person_id=?', child)).length, 0);
  const withdraw = await submit('/inscriptions/suivi/dossier', { token: household, applicationId: loser, action: 'withdraw' });
  assert.equal(withdraw.statusCode, 200, withdraw.body);

  // Documents are served only to the registration officer.
  const document = String((await rows('SELECT id FROM registration_document WHERE application_id=?', one))[0]!.id);
  const fetch = (who?: User) => h.call('/activities/documents/' + document, 'GET', undefined, who?.cookie);
  assert.equal((await fetch()).statusCode, 401);
  assert.equal((await fetch(manager)).statusCode, 403);
  const file = await fetch(secretary);
  assert.equal(file.statusCode, 200);
  assert.match(String(file.headers['content-disposition']), /^attachment/);

  // Membership: acceptance is not membership; a club also records the fee proof.
  const joining = await offer({ kind: 'membership', titleFr: 'Adhésion de recette' });
  await ok(manager, { action: 'offer.publish', offerId: joining, reference });
  assert.equal((await submit('/inscriptions/' + joining,
    { name: 'Adulte Candidat', birthDate: born(30), email: 'adulte@example.invalid', consent: 'yes' })).statusCode, 201);
  const candidate = await applicationOf('Adulte Candidat');
  const adult = (await ok(secretary, accept(candidate))).personId;
  const memberships = () => rows('SELECT id FROM identity_membership WHERE person_id=?', adult);
  assert.equal((await memberships()).length, 0);
  const confirmation = { action: 'application.confirm', applicationId: candidate, reference: 'RECETTE-DECISION-BUREAU' };
  if (sport) await settleMembership(candidate, confirmation);
  await ok(secretary, confirmation);
  assert.equal((await memberships()).length, 1);

  // Nobody decides for a represented child; an unconfirmed acceptance can be cancelled and frees the place.
  const limited = await offer({ capacity: 1, titleFr: 'Une place' });
  await ok(manager, { action: 'offer.publish', offerId: limited, reference });
  const minor = (name: string) => ({ name, birthDate: born(10), representativeName: 'Parent', representativeRelation: 'parent',
    email: 'p@example.invalid', consent: 'yes' });
  await submit('/inscriptions/' + limited, minor('Enfant Trois'));
  const third = await applicationOf('Enfant Trois');
  const verified = async (applicationId: string) => ok(secretary, { action: 'application.verify-representation',
    applicationId, representationReference: reference, authorizationReference: reference });
  await verified(third);
  const ownChild = await h.create('person.create', 'Enfant du chargé');
  const family = await h.create('family.create', 'Famille du chargé');
  // Family links normally come from an approved request; the fixture writes it directly.
  const linkRequest = randomUUID();
  await pool.execute(`INSERT INTO family_request (id,version,person_id,submitted_by,to_family_id,state,reason_ref)
    VALUES (?,1,?,?,?,'applied',?)`, [linkRequest, ownChild, secretary.personId, family, reference]);
  await pool.execute(
    'INSERT INTO family_link (id,person_id,family_id,request_id,started_at) VALUES (UUID(),?,?,?,UTC_TIMESTAMP(3))',
    [ownChild, family, linkRequest]);
  await h.represent(ownChild, secretary.personId, family);
  secretary.cookie = await h.fixtureSession(secretary.accountId);
  await refused(secretary, { ...accept(third), personId: ownChild }, 'DECIDER_CONFLICT');
  await ok(secretary, accept(third));
  await ok(secretary, { action: 'application.reject', applicationId: third, message: 'Non confirmé', reference });
  await submit('/inscriptions/' + limited, minor('Enfant Quatre'));
  const fourth = await applicationOf('Enfant Quatre');
  await verified(fourth);
  await ok(secretary, accept(fourth));

  // Reserved to members.
  const reserved = await offer({ membersOnly: true, titleFr: 'Réservé' });
  await ok(manager, { action: 'offer.publish', offerId: reserved, reference });
  await submit('/inscriptions/' + reserved, { name: 'Non Adhérent', birthDate: born(25), email: 'n@example.invalid', consent: 'yes' });
  await refused(secretary, accept(await applicationOf('Non Adhérent')), 'MEMBERSHIP_REQUIRED');

  // Assignments keep their history; capacity and age apply to manual ones.
  await refused(manager, { action: 'assignment.start', groupId: juniors, personId: child, role: 'member', reference },
    'ALREADY_ASSIGNED');
  const join = { action: 'assignment.start', groupId: juniors, personId: stranger.personId, role: 'member', reference };
  await refused(manager, join, 'BIRTH_DATE_REQUIRED');
  await ok(manager, { action: 'person.birth-date', personId: stranger.personId, birthDate: born(30), reference });
  await refused(manager, join, 'GROUP_AGE_MISMATCH');
  await ok(manager, { action: 'person.birth-date', personId: stranger.personId, birthDate: born(12), reference });
  await ok(manager, join);
  await refused(manager, { action: 'assignment.start', groupId: juniors, personId: adult, role: 'member', reference },
    'GROUP_FULL');
  const current = String((await rows('SELECT id FROM activity_assignment WHERE person_id=?', stranger.personId))[0]!.id);
  await ok(manager, { action: 'assignment.transfer', assignmentId: current, groupId: seniors, reference });
  assert.equal((await rows('SELECT id FROM activity_assignment WHERE person_id=?', stranger.personId)).length, 2);

  // Sessions and attendance by the coach of the group only.
  const planned = (await ok(manager, { action: 'session.plan', groupId: juniors, startsAt: at(day), endsAt: at(day + 3_600_000),
    place: 'Salle fictive', weeks: 3, reference })).id;
  assert.equal((await rows('SELECT id FROM activity_session WHERE group_id=?', juniors)).length, 3);
  const attendance = { action: 'attendance.record', sessionId: planned, entries: [{ personId: child, status: 'present' }] };
  await refused(coach, attendance, 'REQUEST_STATE_CONFLICT');
  await pool.execute('UPDATE activity_session SET starts_at=UTC_TIMESTAMP(3),ends_at=UTC_TIMESTAMP(3)+INTERVAL 1 HOUR WHERE id=?', [planned]);
  await refused(stranger, attendance, 'IDENTITY_ACCESS_DENIED');
  await refused(coach, { ...attendance, entries: [{ personId: adult, status: 'present' }] }, 'NOT_IN_GROUP');
  await ok(coach, attendance);
  await ok(coach, { ...attendance, entries: [{ personId: child, status: 'excused' }] });
  assert.equal((await rows('SELECT status FROM activity_attendance WHERE session_id=?', planned))[0]!.status, 'excused');
  await refused(coach, { action: 'group.archive', groupId: juniors, reference }, 'IDENTITY_ACCESS_DENIED');

  // Grades and grade examinations exist for sports clubs only.
  const grade = { action: 'grade.record', personId: child, discipline: 'Discipline fictive', grade: 'Premier degré',
    awardedOn: dayOf(0), authority: 'Autorité fictive', reference };
  const exam = { action: 'offer.create', kind: 'grade-exam', titleFr: 'Examen', titleAr: 'امتحان', opensOn: dayOf(0),
    closesOn: dayOf(day), reference };
  if (sport) {
    await ok(manager, exam);
    const awarded = (await ok(manager, grade)).id;
    await ok(manager, { action: 'grade.withdraw', gradeId: awarded, reference });
    await ok(manager, grade);
  } else {
    await refused(manager, exam, 'PROFILE_ACTIVITY_FORBIDDEN');
    await refused(manager, grade, 'PROFILE_ACTIVITY_FORBIDDEN');
  }

  // N3-02: every mandatory criterion of a group is checked; a derogation exists only where the age is indicative.
  const elite = await groupOf('Sélection', { membersRequired: true });
  await refused(manager, { action: 'assignment.start', groupId: elite, personId: stranger.personId, role: 'member', reference },
    'MEMBERSHIP_REQUIRED');
  const loose = await groupOf('Loisir', { minAge: 18, ageRule: 'indicative' });
  const derogation = { action: 'assignment.start', groupId: loose, personId: stranger.personId, role: 'member', reference };
  await refused(manager, derogation, 'GROUP_AGE_MISMATCH');
  await ok(manager, { ...derogation, derogationReference: 'RECETTE-DEROGATION' });
  const graded = { action: 'group.create', sectionId: section, label: 'Gradés', season: '2026-2027', reference,
    requiredDiscipline: 'Discipline fictive', requiredGrade: 'Deuxième degré' };
  if (sport) {
    const gradedGroup = (await ok(manager, graded)).id;
    const enter = { action: 'assignment.start', groupId: gradedGroup, personId: child, role: 'member', reference };
    await refused(manager, enter, 'GROUP_GRADE_REQUIRED');
    await ok(manager, { ...grade, grade: 'Deuxième degré' });
    await ok(manager, enter);
  } else await refused(manager, graded, 'PROFILE_ACTIVITY_FORBIDDEN');

  // N3-03: below civil majority (19, civil code art. 40) representation and authorisation are verified before admission.
  const open = await offer({ titleFr: 'Mineurs' });
  await ok(manager, { action: 'offer.publish', offerId: open, reference });
  const apply = (fields: Record<string, string>) => submit('/inscriptions/' + open,
    { email: 'q@example.invalid', consent: 'yes', ...fields });
  const almost = await apply({ name: 'Dix Huit Ans', birthDate: born(18) });
  assert.match(almost.body, /représentant légal/);
  assert.equal((await apply({ name: 'Dix Huit Ans', birthDate: born(18), representativeName: 'Tuteur',
    representativeRelation: 'tuteur' })).statusCode, 201);
  const minorFile = await applicationOf('Dix Huit Ans');
  await refused(secretary, accept(minorFile), 'REPRESENTATION_UNVERIFIED');
  const verify = { action: 'application.verify-representation', applicationId: minorFile,
    representationReference: 'RECETTE-PIECE-TUTEUR', authorizationReference: 'RECETTE-AUTORISATION' };
  await refused(manager, verify, 'IDENTITY_ACCESS_DENIED');
  await ok(secretary, verify);
  await ok(secretary, accept(minorFile));

  // N3-01: a second record of the same person cannot be used to escape the rules that bind the first.
  await apply({ name: 'CANDIDAT  adulte', birthDate: born(30) });
  const again = await applicationOf('CANDIDAT  adulte');
  await refused(secretary, accept(again), 'DUPLICATE_SUSPECTED');
  await ok(secretary, { ...accept(again), distinctReference: 'RECETTE-HOMONYME-VERIFIE' });
  await apply({ name: 'Enfant du chargé', birthDate: born(9), representativeName: 'Parent', representativeRelation: 'parent' });
  const hidden = await applicationOf('Enfant du chargé');
  await refused(secretary, { ...verify, applicationId: hidden }, 'DECIDER_CONFLICT');
  await refused(secretary, { ...accept(hidden), distinctReference: 'RECETTE-HOMONYME' }, 'DECIDER_CONFLICT');
  await refused(secretary, { action: 'application.reject', applicationId: hidden, message: 'x', reference }, 'DECIDER_CONFLICT');

  // N3-01: nor can a second record obtain a second membership outside the registration circuit.
  const copy = await h.create('person.create', 'Adulte CANDIDAT');
  const admit = { action: 'membership.admit', personId: copy, reference };
  await assert.rejects(h.local(admit), /DUPLICATE_SUSPECTED/);
  await h.local({ ...admit, distinctReference: 'RECETTE-HOMONYME-VERIFIE' });

  // N3-03: representation granted to a minor lapses at majority, unless recorded again afterwards.
  await ok(manager, { action: 'person.birth-date', personId: ownChild, birthDate: born(25), reference });
  assert.equal((await rows('SELECT person_id FROM person_civil WHERE person_id=?', ownChild)).length, 1);
  assert.equal((await authorisedFamilyMembers(pool, secretary.personId)).some((entry) => entry.canRepresent), true);
  await pool.execute('UPDATE family_authority SET starts_at=? WHERE person_id=?', [born(10) + ' 00:00:00', ownChild]);
  assert.equal((await authorisedFamilyMembers(pool, secretary.personId)).some((entry) => entry.canRepresent), false);

  // N3-05: active content and quotas are refused; files of closed applications can be purged, their trace remains.
  const scripted = await submit('/inscriptions/' + children, answer('Enfant Script'),
    { doc_certificate: Buffer.from('%PDF-1.4\n1 0 obj << /S /JavaScript /JS (app.alert(1)) >>\n') });
  assert.match(scripted.body, /contenu actif/);
  const purge = { action: 'application.purge-documents', applicationId: third, reference: 'RECETTE-CONSERVATION' };
  await refused(secretary, { ...purge, applicationId: winner }, 'REQUEST_STATE_CONFLICT');
  await submit('/inscriptions/' + children, answer('Enfant Retiré'), piece);
  const gone = await applicationOf('Enfant Retiré');
  await ok(secretary, { action: 'application.reject', applicationId: gone, message: 'Incomplet', reference });
  await ok(secretary, { ...purge, applicationId: gone });
  const purged = (await rows('SELECT id,LENGTH(content) AS kept,size,sha256 FROM registration_document WHERE application_id=?', gone))[0]!;
  assert.equal(Number(purged.kept), 0);
  assert.ok(Number(purged.size) > 0 && purged.sha256);
  assert.equal((await h.call('/activities/documents/' + String(purged.id), 'GET', undefined, secretary.cookie)).statusCode, 404);
  const quota = config.documentQuotaBytes;
  config.documentQuotaBytes = 1;
  assert.match((await submit('/inscriptions/' + children, answer('Enfant Plein'), piece)).body, /espace de stockage/);
  config.documentQuotaBytes = quota;

  // HTML forms: a refusal returns to the page with a bilingual message.
  const form = await h.call('/activities/command?lang=ar', 'POST',
    { action: 'section.archive', sectionId: section, reference, returnTo: '/activities' }, manager.cookie);
  assert.equal(form.statusCode, 303);
  assert.equal(form.headers.location, '/activities?lang=ar&error=GROUPS_ACTIVE');

  const archivist = await user('archiviste');
  await h.mandate(archivist.personId, 'archives.read');
  const archive = await identityArchive(pool, archivist.cookie.split('=')[1]);
  for (const name of ['activity_assignment', 'registration_application', 'registration_document']) {
    assert.ok(archive.activities[name]!.length > 0, name);
  }
  assert.doesNotMatch(JSON.stringify(archive.activities), /token_digest|"content"/);

  await app.listen({ host: '127.0.0.1', port: Number(new URL(config.origin).port) });
  const browser = await chromium.launch({ executablePath: process.env.NASSIJ_TEST_CHROME, headless: true });
  try {
    for (const lang of ['fr', 'ar']) {
      const inspect = async (cookie: string | undefined, routes: string[]) => {
        const context = await browser.newContext({ viewport: { width: 360, height: 800 } });
        if (cookie) {
          const [name, value] = cookie.split('=');
          await context.addCookies([{ name: name!, value: value!, url: config.origin }]);
        }
        const tab = await context.newPage();
        for (const route of routes) {
          const loaded = await tab.goto(config.origin + route + '?lang=' + lang);
          assert.equal(loaded?.status(), 200, route);
          assert.equal(await tab.evaluate('document.documentElement.dir'), lang === 'ar' ? 'rtl' : 'ltr');
          await tab.evaluate("document.querySelectorAll('details').forEach((item) => { item.open = true; })");
          const report = await new AxeBuilder({ page: tab }).withTags(['wcag2a', 'wcag2aa', 'wcag22aa']).analyze();
          assert.deepEqual(report.violations.map((item) => item.id + ' ' + item.nodes[0]?.html), [], route);
          assert.ok(await tab.evaluate('document.documentElement.scrollWidth<=window.innerWidth'), 'overflow ' + route);
        }
        await context.close();
      };
      await inspect(undefined, ['/inscriptions', '/inscriptions/' + children, '/inscriptions/suivi']);
      await inspect(manager.cookie, ['/activities', '/activities/groups/' + juniors, '/activities/offers',
        '/activities/mine', ...(sport ? ['/activities/grades'] : [])]);
      await inspect(secretary.cookie, ['/activities/applications', '/activities/applications/' + one,
        '/activities/applications/' + candidate]);
    }
    // The public form works as a person uses it, file included.
    const context = await browser.newContext({ viewport: { width: 360, height: 800 } });
    const tab = await context.newPage();
    await tab.goto(config.origin + '/inscriptions/' + joining + '?lang=fr');
    await tab.fill('[name=name]', 'Candidate Navigateur');
    await tab.fill('[name=birthDate]', born(40));
    await tab.fill('[name=email]', 'navigateur@example.invalid');
    await tab.check('[name=consent]');
    await tab.click('button');
    await tab.waitForSelector('code');
    const code = (await tab.textContent('code'))!;
    await tab.goto(config.origin + '/inscriptions/suivi?lang=fr');
    await tab.fill('[name=token]', code);
    await tab.click('button');
    await tab.waitForSelector('text=Candidate Navigateur');
    const report = await new AxeBuilder({ page: tab }).withTags(['wcag2a', 'wcag2aa', 'wcag22aa']).analyze();
    assert.deepEqual(report.violations.map((item) => item.id + ' ' + item.nodes[0]?.html), []);
    await context.close();
  } finally {
    await browser.close();
  }
}
