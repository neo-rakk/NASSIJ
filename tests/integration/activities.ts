import { runBatches } from '../../apps/nassij/src/activities/commands.ts';
// Lot 3: sections, groups, assignments, registration from the public interface, decisions and attendance.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join as joinPath } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import type { FastifyInstance } from 'fastify';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { Secret, TOTP } from 'otpauth';
import { chromium } from 'playwright-core';
import { sectionAggregates } from '../../apps/nassij/src/dashboard/aggregates.ts';
import { contestedIdentities, membershipIndicators, pendingFamilyRequests, sectionIndicators }
  from '../../apps/nassij/src/dashboard/indicators.ts';
import type { AssociationConfig } from '../../apps/nassij/src/config.ts';
import { identityArchive } from '../../apps/nassij/src/identity/archive.ts';
import { authorisedFamilyMembers } from '../../apps/nassij/src/identity/representation.ts';
import { encodeTicket,decodeCard } from '../../apps/nassij/src/cards/token.ts';
import { tokenDigest } from '../../apps/nassij/src/session.ts';
import { civilToday } from '../../apps/nassij/src/profile.ts';
import { admissionScenarios } from './admission.ts';
import { familySpaceScenarios } from './family-space.ts';
import { harness } from './identity-consolidation.ts';
import { membershipFees } from './membership-fee.ts';
import { identifierScenarios } from './identity-nin.ts';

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

export async function activityScenarios(app: FastifyInstance, pool: Pool, config: AssociationConfig, sport: boolean,
  expired: string, freeLicence?: string) {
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
  // Telling records apart and correcting a recorded birth date need the authority over records.
  const registrar = await user('responsable-fiches');
  await h.mandate(registrar.personId, 'people.manage');
  const match = (who: User, personId: string, otherPersonId: string, verdict: 'same' | 'distinct') =>
    h.call('/api/v1/identity/administration', 'POST',
      { action: 'identity.match', personId, otherPersonId, verdict, reference }, who.cookie);

  // N3-04: the fee is invoiced, declared, then reconciled by another person before confirmation.
  const openBooks = async () => {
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
    const debtors = await account('4110', 'receivable');
    const revenue = await account('7000', 'revenue');
    const year = civilToday().slice(0, 4);
    await money(controller, { action: 'exercise.open', startsOn: year + '-01-01', endsOn: year + '-12-31' });
    return { treasurer, controller, money, bank, debtors, revenue, year };
  };
  let books: Awaited<ReturnType<typeof openBooks>> | undefined;
  const settle = async (applicationId: string, confirmation: Body) => {
    const { treasurer, controller, money, bank, debtors, revenue, year } = books ??= await openBooks();
    await refused(secretary, confirmation, 'PAYMENT_REQUIRED');
    const receivableId = await money(treasurer, { action: 'application.invoice', applicationId, amount: '2000',
      dueOn: year + '-12-31', receivableAccountId: debtors, revenueAccountId: revenue });
    // No tariff is configured here: the amount waits for a second person before it can open anything.
    await refused(secretary, confirmation, 'AMOUNT_NOT_APPROVED');
    await money(controller, { action: 'receivable.approve-amount', receivableId, note: 'Montant décidé par le bureau' });
    await refused(secretary, confirmation, 'PAYMENT_NOT_VERIFIED');
    const paymentId = await money(treasurer, { action: 'payment.declare', payer: 'Adhérent fictif', method: 'ccp',
      externalReference: 'CCP-' + applicationId, receivedOn: civilToday(), bankAccountId: bank,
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

  // ED-028: sport configuration uses the same groups and assignments, without imposing a discipline.
  const sportCommand=(command:Body,who=manager)=>h.call('/api/v1/activities/sport/commands','POST',{reference,...command},who.cookie);
  const disciplineCommand={action:'discipline.create',code:'discipline-fictive',labelFr:'Discipline fictive',labelAr:'اختصاص تجريبي'};
  assert.equal((await sportCommand(disciplineCommand,stranger)).statusCode,403);
  if (sport) {
    const catalogue='/api/v1/activities/sport';
    const createSport=async (command:Body) => {
      const response=await sportCommand(command);
      assert.equal(response.statusCode,200,JSON.stringify(command)+response.body);
      return String(response.json().id);
    };
    const disciplineId=await createSport(disciplineCommand);
    assert.match((await sportCommand(disciplineCommand)).body,/ALREADY_EXISTS/);
    const other=await createSport({...disciplineCommand,code:'autre-discipline',labelFr:'Autre discipline'});
    const [organisation] = await rows('SELECT c.disciplines,o.profile_code FROM organisation o JOIN organisation_configuration c ON c.organisation_id=o.id');
    const declared = (typeof organisation!.disciplines==='string'?JSON.parse(organisation!.disciplines):organisation!.disciplines) as string[];
    assert.ok(declared.length);
    const activate={action:'discipline.activate',disciplineId,declaredLabel:declared[0]};
    assert.match((await sportCommand({action:'section.bind',sectionId:section,disciplineId})).body,/PROFILE_INCONSISTENT/);
    assert.match((await sportCommand({...activate,declaredLabel:'Discipline hors déclaration'})).body,/PROFILE_INCONSISTENT/);
    // An inconsistent legal profile cannot be widened simply by writing more labels in the local declaration.
    if (organisation!.profile_code==='csa-unisport') {
      await pool.execute('UPDATE organisation_configuration SET disciplines=?',[JSON.stringify([...declared,'Discipline hors profil'])]);
      try {assert.match((await sportCommand(activate)).body,/PROFILE_INCONSISTENT/);}
      finally {await pool.execute('UPDATE organisation_configuration SET disciplines=?',[JSON.stringify(declared)]);}
    }
    await createSport(activate);
    assert.match((await sportCommand({...activate,disciplineId:other})).body,/ALREADY_EXISTS/);
    assert.match((await sportCommand({action:'section.bind',sectionId:section,disciplineId:other})).body,/PROFILE_INCONSISTENT/);
    const seasonCommand={action:'season.create',disciplineId,label:'2026-2027'};
    assert.match((await sportCommand({...seasonCommand,startsOn:'2027-01-01',endsOn:'2026-12-31'})).body,/INVALID_DATE_RANGE/);
    const seasonId=await createSport({...seasonCommand,startsOn:'2026-09-01',endsOn:'2027-08-31'});
    const badSeason=await createSport({...seasonCommand,label:'Autre saison'});
    const categoryCommand={action:'category.create',disciplineId,code:'categorie-libres',labelFr:'Catégorie libre',labelAr:'فئة حرة'};
    const categoryId=await createSport(categoryCommand);
    const otherCategory=await createSport({...categoryCommand,disciplineId:other});
    await createSport({action:'section.bind',sectionId:section,disciplineId});
    const configure={action:'group.configure',groupId:juniors,seasonId,categoryId,kind:'group'};
    assert.match((await sportCommand({...configure,seasonId:badSeason})).body,/REQUEST_STATE_CONFLICT/);
    assert.equal((await sportCommand({...configure,categoryId:otherCategory})).statusCode,404);
    await createSport(configure);
    await createSport({...configure,groupId:seniors,kind:'team',categoryId:undefined});
    assert.match((await sportCommand({action:'section.bind',sectionId:section,disciplineId:other})).body,/PROFILE_INCONSISTENT/);
    assert.match((await sportCommand({action:'discipline.archive',disciplineId})).body,/REQUEST_STATE_CONFLICT/);
    // Rename through the actual HTML endpoint; an existing group and coaching assignment keep their identities.
    const renamed=await h.call('/activities/sport?lang=ar','POST',{action:'discipline.rename',disciplineId,
      labelFr:'Discipline renommée',labelAr:'اختصاص محدث',reference},manager.cookie);
    assert.equal(renamed.statusCode,303,renamed.body);
    const [renamedRow]=await rows('SELECT label_fr,declared_label FROM sport_discipline WHERE id=?',disciplineId);
    assert.equal(renamedRow!.label_fr,'Discipline renommée');
    assert.equal(renamedRow!.declared_label,declared[0]);
    await createSport({action:'discipline.archive',disciplineId:other});
    await createSport({action:'discipline.restore',disciplineId:other});
    assert.equal((await rows('SELECT id FROM activity_assignment WHERE id=?',coaching)).length,1);
    assert.equal((await rows('SELECT kind FROM sport_group WHERE group_id=?',seniors))[0]!.kind,'team');
    await createSport({...configure,kind:'team'});
    await createSport(configure);
    assert.deepEqual((await rows('SELECT kind FROM sport_group_history WHERE group_id=? ORDER BY recorded_at,id',juniors))
      .map(row=>row.kind).sort(),['group','group','team']);
    assert.equal((await h.call(catalogue,'GET',undefined,stranger.cookie)).statusCode,403);
    const data=await h.call(catalogue,'GET',undefined,manager.cookie);
    assert.equal(data.statusCode,200,data.body);
    assert.ok(data.json().canWrite);
    assert.equal(data.json().disciplines.filter((d:{operational:boolean})=>d.operational).length,1);
    assert.equal(data.json().disciplines.find((d:{id:string})=>d.id===other).operational,false);
    const directory=await h.call(catalogue+'/directory?kind=group&disciplineId='+disciplineId,'GET',undefined,manager.cookie);
    assert.equal(directory.statusCode,200,directory.body);
    assert.match(String(directory.headers['cache-control']),/no-store/);
    assert.deepEqual(new Set(directory.json().rows.map((row:{id:string})=>row.id)),new Set([juniors,seniors]));
    assert.equal((await h.call(catalogue+'/directory','GET',undefined,stranger.cookie)).statusCode,403);
    const history=await h.call(catalogue+'/groups/'+juniors+'/history','GET',undefined,manager.cookie);
    assert.equal(history.statusCode,200,history.body);
    assert.equal(history.json().rows.length,3);
    assert.equal((await h.call(catalogue+'/groups/'+juniors+'/history','GET',undefined,stranger.cookie)).statusCode,403);
    const ar=await h.call('/activities/sport?lang=ar','GET',undefined,manager.cookie);
    assert.equal(ar.statusCode,200,ar.body);
    assert.match(ar.body,/الضبط الرياضي/);
  } else {
    assert.match((await sportCommand(disciplineCommand)).body,/PROFILE_ACTIVITY_FORBIDDEN/);
    assert.match((await sportCommand({action:'discipline.activate',disciplineId:section,declaredLabel:'Discipline fictive'})).body,/PROFILE_ACTIVITY_FORBIDDEN/);
    assert.equal((await h.call('/api/v1/activities/sport','GET',undefined,manager.cookie)).statusCode,409);
    assert.equal((await h.call('/api/v1/activities/sport/directory','GET',undefined,manager.cookie)).statusCode,409);
    assert.equal((await h.call('/api/v1/activities/sport/dossiers','GET',undefined,manager.cookie)).statusCode,409);
    assert.equal((await h.call('/api/v1/activities/sport/dossiers/export','GET',undefined,manager.cookie)).statusCode,409);
    assert.equal((await h.call('/api/v1/activities/sport/examens','GET',undefined,manager.cookie)).statusCode,409);
    assert.equal((await h.call('/api/v1/activities/sport/competitions','GET',undefined,manager.cookie)).statusCode,409);
    assert.equal((await h.call('/api/v1/activities/sport/groups/'+juniors+'/history','GET',undefined,manager.cookie)).statusCode,409);
  }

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
  if (freeLicence) {
    const [installation] = await rows('SELECT licence_token FROM installation');
    await pool.execute('UPDATE installation SET licence_token=? WHERE singleton=1', [freeLicence]);
    assert.match((await sportCommand(disciplineCommand)).body,/PROFILE_ACTIVITY_FORBIDDEN/);
    await refused(manager, { action: 'offer.create', kind: 'training', titleFr: 'Formation', titleAr: 'تكوين',
      opensOn: dayOf(0), closesOn: dayOf(day), reference }, 'PRO_FEATURE_REQUIRED');
    const membership = await offer({ kind: 'membership', titleFr: 'Adhésion commune' });
    await ok(manager, { action: 'offer.publish', offerId: membership, reference });
    assert.equal((await app.inject({ url: '/inscriptions/' + membership })).statusCode, 200);
    assert.equal((await app.inject({ url: '/inscriptions/' + children })).statusCode, 404);
    assert.equal((await submit('/inscriptions/' + children, answer('Enfant Un'), piece)).statusCode, 409);
    const commonGroup = (await ok(manager, { action: 'group.create', sectionId: section, label: 'Groupe commun', season: '2026-2027', reference })).id;
    const freePlanning = { groupId: commonGroup, startsAt: at(100*day), endsAt: at(100*day+3_600_000), place:'Salle commune', reference };
    await refused(manager, { ...freePlanning, action:'session.plan-advanced', occurrences:2, intervalDays:2 }, 'PRO_FEATURE_REQUIRED');
    await ok(manager, { ...freePlanning, action:'session.plan', weeks:1 });
    // Gratuit retains simple planning, without advertising the optional conflict engine.
    await ok(manager, { ...freePlanning, action:'session.plan', weeks:1 });
    await pool.execute('UPDATE installation SET licence_token=? WHERE singleton=1', [String(installation!.licence_token)]);
    assert.equal((await app.inject({ url: '/inscriptions/' + children })).statusCode, 200);
  }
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
  if (sport) await settle(candidate, confirmation);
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
  const correction = { action: 'person.birth-date', personId: stranger.personId, birthDate: born(12), reference };
  await refused(manager, correction, 'IDENTITY_ACCESS_DENIED');
  await h.mandate(manager.personId, 'people.manage');
  manager.cookie = await h.fixtureSession(manager.accountId);
  await ok(manager, correction);
  assert.equal((await rows('SELECT id FROM person_civil_history WHERE person_id=?', stranger.personId)).length, 1);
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
  const advanced = { action: 'session.plan-advanced', groupId: juniors, startsAt: at(7*day), endsAt: at(7*day+3_600_000),
    place: 'Autre salle', occurrences: 2, intervalDays: 1, reference };
  await refused(stranger, advanced, 'IDENTITY_ACCESS_DENIED');
  {
    // Both the association and the CSA start with a Pro lease; the Gratuit case is exercised above.
    // Second occurrence overlaps the second common session; rollback the entire series.
    await refused(manager, advanced, 'SCHEDULE_CONFLICT');
    assert.equal((await rows('SELECT id FROM activity_session WHERE group_id=?', juniors)).length,3);
    const later = { ...advanced, groupId: seniors, startsAt: at(day), endsAt: at(day+3_600_000), place:'Salle fictive', occurrences:1 };
    await refused(manager, later, 'SCHEDULE_CONFLICT');
    const basicConflict = { action:'session.plan', groupId:seniors, startsAt:later.startsAt, endsAt:later.endsAt,
      place:later.place, weeks:1, reference };
    await refused(manager, basicConflict, 'SCHEDULE_CONFLICT'); // same place
    await refused(manager, { ...basicConflict, groupId:juniors, place:'Autre salle' }, 'SCHEDULE_CONFLICT'); // same group
    const temporaryCoach = (await ok(manager, { action:'assignment.start', groupId:seniors, personId:coach.personId, role:'coach', reference })).id;
    await refused(manager, { ...later, place:'Autre salle' }, 'SCHEDULE_CONFLICT');
    await refused(manager, { ...basicConflict, place:'Autre salle' }, 'SCHEDULE_CONFLICT'); // same coach
    await ok(manager, { action:'assignment.end', assignmentId:temporaryCoach, reference });
    // Different places and no shared active coach: valid. A later assignment cannot invalidate this schedule.
    const overlapping = (await ok(manager, { ...basicConflict, place:'Autre salle' })).id;
    const newAssignment = { action:'assignment.start', groupId:seniors, personId:coach.personId, role:'coach', reference };
    await refused(manager, newAssignment, 'SCHEDULE_CONFLICT');
    assert.equal((await rows("SELECT id FROM activity_assignment WHERE group_id=? AND person_id=? AND ended_at IS NULL",
      seniors, coach.personId)).length, 0);
    const spareGroup = await groupOf('Groupe de remplacement');
    const spare = (await ok(manager, { ...newAssignment, groupId:spareGroup })).id;
    await refused(manager, { action:'assignment.transfer', assignmentId:spare, groupId:seniors, reference }, 'SCHEDULE_CONFLICT');
    assert.equal((await rows('SELECT ended_at FROM activity_assignment WHERE id=?', spare))[0]!.ended_at, null);
    await ok(manager, { action:'assignment.end', assignmentId:spare, reference });
    await ok(manager, { action:'group.archive', groupId:spareGroup, reference });
    await ok(manager, { action:'session.cancel', sessionId:overlapping, reference });

    // ED-012: a whole group is moved after a simulation that changes nothing.
    const from = await groupOf('Groupe sortant');
    const to = await groupOf('Groupe entrant');
    await ok(manager, { action:'assignment.start', groupId:from, personId:stranger.personId, role:'member', reference });
    const places = async (group: string) => (await rows(
      "SELECT id FROM activity_assignment WHERE group_id=? AND role='member' AND ended_at IS NULL", group)).length;
    const preview = await h.call('/activities/batches?from=' + from + '&to=' + to, 'GET', undefined, manager.cookie);
    assert.match(preview.body, /Résultat simulé/);
    assert.equal(await places(from), 1);
    assert.equal(await places(to), 0);
    const transfer = { action:'batch.transfer', groupId:from, targetId:to, reference };
    await refused(stranger, transfer, 'IDENTITY_ACCESS_DENIED');
    const now = await ok(manager, transfer) as unknown as { moved: string[]; refused: unknown[] };
    assert.equal(now.moved.length + now.refused.length, 1);
    assert.equal(await places(to), now.moved.length);
    const planned = (await ok(manager, { ...transfer, groupId:to, targetId:from, runOn:'2099-01-01' })).id;
    await ok(manager, { action:'batch.cancel', batchId:planned, reference });
    const today = new Date(Date.now() + 3_600_000).toISOString().slice(0, 10);
    const dueNow = (await ok(manager, { ...transfer, groupId:to, targetId:from, runOn:today })).id;
    await runBatches(pool, config);
    await new Promise((done) => setTimeout(done, 200));
    assert.ok((await rows('SELECT executed_at FROM activity_batch WHERE id=?', String(dueNow)))[0]!.executed_at);
    assert.equal(await places(to), 0);

    // Resources: a closed one refuses the series; weekdays and excluded dates shape it.
    const room = (await ok(manager, { action:'resource.create', label:'Salle cataloguée', reference })).id;
    await refused(manager, { action:'resource.create', label:'Salle cataloguée', reference }, 'REQUEST_STATE_CONFLICT');
    await ok(manager, { action:'resource.close', resourceId:room, startsAt:at(40*day), endsAt:at(41*day), reference });
    const series = { ...advanced, groupId:seniors, startsAt:at(40*day), endsAt:at(40*day+3_600_000), place:'Salle cataloguée' };
    await refused(manager, series, 'SCHEDULE_CONFLICT');
    const civilDay = (offset: number) => new Date(Date.parse(at(offset)) + 3_600_000);
    const weekdays = [civilDay(43*day).getUTCDay()];
    await ok(manager, { ...series, startsAt:at(42*day), endsAt:at(42*day+3_600_000), occurrences:2, weekdays,
      skip:[civilDay(43*day).toISOString().slice(0,10)] });
    const chosen = await rows("SELECT id,starts_at FROM activity_session WHERE place='Salle cataloguée' ORDER BY starts_at");
    assert.deepEqual(chosen.map((row) => String(row.starts_at).slice(0,10)), [at(50*day).slice(0,10), at(57*day).slice(0,10)]);
    const desk = await h.call('/activities/resources?startsAt=2099-01-01T10%3A00&endsAt=2099-01-01T11%3A00', 'GET',
      undefined, manager.cookie);
    assert.match(desk.body, /Libres sur ce créneau/);
    await refused(stranger, { action:'session.substitute', sessionId:chosen[0]!.id, personId:coach.personId, reference },
      'IDENTITY_ACCESS_DENIED');
    const opened = () => h.call('/activities/groups/' + seniors, 'GET', undefined, coach.cookie);
    assert.equal((await opened()).statusCode, 403);
    const own = (await ok(manager, { ...basicConflict, groupId:juniors, place:'Salle annexe', startsAt:at(50*day),
      endsAt:at(50*day+3_600_000) })).id;
    const replacement = { action:'session.substitute', sessionId:chosen[0]!.id, personId:coach.personId, reference };
    await refused(manager, replacement, 'SCHEDULE_CONFLICT'); // already coaching then
    await ok(manager, { action:'session.cancel', sessionId:own, reference });
    await ok(manager, { action:'session.substitute', sessionId:chosen[0]!.id, personId:coach.personId, reference });
    assert.equal((await opened()).statusCode, 200);
    for (const row of chosen) await ok(manager, { action:'session.cancel', sessionId:row.id, reference });
    await ok(manager, { action:'resource.archive', resourceId:room, reference });
    // A cancelled session cannot prevent an otherwise valid assignment.
    const restored = (await ok(manager, newAssignment)).id;
    await ok(manager, { action:'assignment.end', assignmentId:restored, reference });
    await ok(manager, { ...advanced, groupId: seniors, startsAt: at(30*day), endsAt: at(30*day+3_600_000), occurrences:2, intervalDays:3 });
    const page = await h.call('/activities/groups/'+juniors+'?lang=ar','GET',undefined,manager.cookie);
    assert.equal(page.statusCode,200,page.body);
    assert.match(page.body,/الجدولة المتقدمة/);
  }
  const attendance = { action: 'attendance.record', sessionId: planned, entries: [{ personId: child, status: 'present' }] };
  await refused(coach, attendance, 'REQUEST_STATE_CONFLICT');
  await pool.execute('UPDATE activity_session SET starts_at=UTC_TIMESTAMP(3),ends_at=UTC_TIMESTAMP(3)+INTERVAL 1 HOUR WHERE id=?', [planned]);
  await refused(stranger, attendance, 'IDENTITY_ACCESS_DENIED');
  await refused(coach, { ...attendance, entries: [{ personId: adult, status: 'present' }] }, 'NOT_IN_GROUP');
  await ok(coach, attendance);
  await ok(coach, { ...attendance, entries: [{ personId: child, status: 'excused' }] });
  assert.equal((await rows('SELECT status FROM activity_attendance WHERE session_id=?', planned))[0]!.status, 'excused');
  await refused(coach, { action: 'group.archive', groupId: juniors, reference }, 'IDENTITY_ACCESS_DENIED');

  // Dashboard: each person in charge sees what their rights cover, and nothing else.
  const [, soon, ended] = (await rows('SELECT id FROM activity_session WHERE group_id=? ORDER BY starts_at', juniors))
    .map((row) => String(row.id));
  await pool.execute(`UPDATE activity_session SET starts_at=UTC_TIMESTAMP(3)+INTERVAL 2 DAY,
    ends_at=UTC_TIMESTAMP(3)+INTERVAL 49 HOUR WHERE id=?`, [soon!]);
  await pool.execute(
    'UPDATE activity_session SET starts_at=UTC_TIMESTAMP(3),ends_at=UTC_TIMESTAMP(3)+INTERVAL 1000 MICROSECOND WHERE id=?', [ended!]);
  const expiry = (person: string, label: string, validUntil: string) => pool.execute(
    `INSERT INTO activity_qualification (id,person_id,kind,label,valid_until,reference) VALUES (UUID(),?,'condition',?,?,?)`,
    [person, label, validUntil, reference]);
  await expiry(child, 'Certificat échu', dayOf(-day));
  await expiry(child, 'Certificat renouvelé', dayOf(-day));
  await expiry(child, 'Certificat renouvelé', dayOf(300 * day));
  type Listed = { rows: Record<string, unknown>[]; total: number };
  const board = async (who: User) => {
    const response = await h.call('/api/v1/dashboard', 'GET', undefined, who.cookie);
    assert.equal(response.statusCode, 200, response.body);
    return response.json() as { activity?: { upcoming: Listed; unrecorded: Listed };
      management?: { renewals: Listed; closing: Listed };
      applications?: { states: { state: string; total: number }[] }; governance: Listed };
  };
  assert.equal((await h.call('/api/v1/dashboard', 'GET')).statusCode, 401);
  assert.equal((await h.call('/dashboard', 'GET')).statusCode, 401);
  const nothing = await board(stranger);
  assert.deepEqual([nothing.activity, nothing.management, nothing.applications, nothing.governance.total],
    [undefined, undefined, undefined, 0]);
  const coached = await board(coach);
  assert.deepEqual(coached.activity!.unrecorded.rows.map((row) => row.id), [ended]);
  assert.deepEqual(coached.activity!.upcoming.rows.map((row) => row.id), [planned, soon]);
  assert.deepEqual([coached.management, coached.applications], [undefined, undefined]);
  const managed = await board(manager);
  assert.deepEqual(managed.management!.renewals.rows.map((row) => row.label), ['Certificat échu']);
  assert.ok(managed.management!.closing.total > 0);
  assert.equal(managed.applications, undefined);
  const registering = await board(secretary);
  assert.deepEqual([registering.activity, registering.management], [undefined, undefined]);
  const [submitted] = await rows("SELECT COUNT(*) AS n FROM registration_application WHERE state='submitted'");
  assert.equal(registering.applications!.states.find((row) => row.state === 'submitted')?.total ?? 0, submitted!.n);
  // A recorded roll call leaves the list.
  await ok(coach, { ...attendance, sessionId: ended!, entries: [{ personId: child, status: 'present' }] });
  assert.equal((await board(coach)).activity!.unrecorded.total, 0);
  const arabic = await h.call('/dashboard?lang=ar', 'GET', undefined, manager.cookie);
  assert.equal(arabic.statusCode, 200);
  assert.match(arabic.body, /لوحة المتابعة/);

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

  const fees = membershipFees(app, pool, config);
  // N3-01: nor can a second record obtain a second membership outside the registration circuit.
  const namesakeRecord = { action: 'person.create', name: 'Adulte CANDIDAT', reference };
  await assert.rejects(h.local(namesakeRecord), /DUPLICATE_SUSPECTED/);
  const copy = (await h.local({ ...namesakeRecord, distinctReference: 'RECETTE-HOMONYME-VERIFIE' }) as { id: string }).id;
  const admit = { action: 'membership.admit', personId: copy, reference };
  await assert.rejects(h.local(admit), /DUPLICATE_SUSPECTED/);
  // A typed reference lifts nothing (N3-12): only a recorded verdict tells the two members apart.
  await assert.rejects(h.local({ ...admit, distinctReference: 'RECETTE-HOMONYME-VERIFIE' }), /INVALID_INPUT/);
  const alike = await rows("SELECT id FROM identity_person WHERE id<>? AND LOWER(name) LIKE '%candidat%' AND LOWER(name) LIKE '%adulte%'",
    copy);
  for (const other of alike) {
    await h.local({ action: 'identity.match', personId: copy, otherPersonId: String(other.id), verdict: 'distinct', reference });
  }
  if (sport) await fees.pay(copy);
  await h.local(admit);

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


  // N3-02: category, level and conditions count only through a recorded, still valid verification.
  const demanding = await groupOf('Exigeant', { requiredCategory: 'Cadets', requiredLevel: 'Confirmé',
    requiredConditions: ['Certificat médical'] });
  const enrol = { action: 'assignment.start', groupId: demanding, personId: stranger.personId, role: 'member', reference };
  const prove = (kind: string, label: string, personId = stranger.personId) =>
    ({ action: 'qualification.record', personId, kind, label, reference });
  await refused(manager, enrol, 'GROUP_CATEGORY_REQUIRED');
  await refused(stranger, prove('category', 'Cadets'), 'IDENTITY_ACCESS_DENIED');
  await refused(manager, prove('category', 'Cadets', manager.personId), 'DECIDER_CONFLICT');
  await ok(manager, prove('category', 'Cadets'));
  await refused(manager, enrol, 'GROUP_LEVEL_REQUIRED');
  await ok(manager, prove('level', 'Confirmé'));
  await refused(manager, enrol, 'GROUP_CONDITION_REQUIRED');
  await refused(manager, { ...prove('condition', 'Certificat médical'), validUntil: dayOf(-day) }, 'INVALID_DATE_RANGE');
  const certificate = (await ok(manager, prove('condition', 'Certificat médical'))).id;
  await pool.execute('UPDATE activity_qualification SET valid_until=? WHERE id=?', [dayOf(-day), certificate]);
  await refused(manager, enrol, 'GROUP_CONDITION_REQUIRED');
  await pool.execute('UPDATE activity_qualification SET valid_until=? WHERE id=?', [dayOf(day), certificate]);
  await ok(manager, enrol);
  const groupScreen = async () => (await h.call('/activities/groups/' + demanding, 'GET', undefined, manager.cookie)).body;
  assert.doesNotMatch(await groupScreen(), /Critères non remplis/);
  await ok(manager, { action: 'qualification.withdraw', qualificationId: certificate, reference });
  assert.match(await groupScreen(), /Critères non remplis : condition/);
  // Criteria are configurable by the structure: lifting one clears the flag.
  await ok(manager, { action: 'group.update', groupId: demanding, label: 'Exigeant', requiredCategory: 'Cadets', reference });
  assert.doesNotMatch(await groupScreen(), /Critères non remplis/);

  // N3-01: a resemblance is refused at creation without a recorded check, and keeps binding until someone decides.
  await assert.rejects(h.local({ action: 'person.create', name: 'Charge INSCRIPTIONS', reference }),
    /DUPLICATE_SUSPECTED/);
  const open2 = await offer({ titleFr: 'Homonymes' });
  await ok(manager, { action: 'offer.publish', offerId: open2, reference });
  const colleague = await user('second-instructeur');
  await h.mandate(colleague.personId, 'registration.decide');
  await h.mandate(colleague.personId, 'membership.manage');
  await submit('/inscriptions/' + open2,
    { name: 'charge-inscriptions', birthDate: born(33), email: 'h@example.invalid', consent: 'yes' });
  const namesake = await applicationOf('charge-inscriptions');
  await refused(secretary, accept(namesake), 'DECIDER_CONFLICT');
  await ok(colleague, { ...accept(namesake), distinctReference: 'RECETTE-HOMONYME' });
  // The person concerned cannot confirm it either, although another agent accepted it.
  await refused(secretary, { action: 'application.confirm', applicationId: namesake, reference }, 'DECIDER_CONFLICT');
  const record = String((await rows('SELECT person_id FROM registration_application WHERE id=?', namesake))[0]!.person_id);
  await h.mandate(secretary.personId, 'people.manage');
  secretary.cookie = await h.fixtureSession(secretary.accountId);
  assert.equal((await match(secretary, secretary.personId, record, 'distinct')).json().error, 'DECIDER_CONFLICT');
  assert.equal((await match(stranger, secretary.personId, record, 'distinct')).statusCode, 403);
  assert.equal((await match(registrar, secretary.personId, record, 'distinct')).statusCode, 200);
  await ok(secretary, { action: 'application.confirm', applicationId: namesake, reference });

  // N3-01: a confirmed duplicate can never obtain a second membership or a second place in a group.
  const original = await h.create('person.create', 'Doublon Confirmé');
  const twin = String((await h.local({ action: 'person.create', name: 'confirmé doublon', distinctReference: reference,
    reference }) as { id: string }).id);
  if (sport) await fees.pay(original);
  await h.local({ action: 'membership.admit', personId: original, reference });
  await assert.rejects(h.local({ action: 'membership.admit', personId: twin, reference }), /DUPLICATE_SUSPECTED/);
  const management = await h.call('/identity/management?lang=ar', 'GET', undefined, registrar.cookie);
  assert.match(management.body, /بطاقات قد تكون مكررة/);
  assert.equal((await match(registrar, original, twin, 'same')).statusCode, 200);
  await assert.rejects(h.local({ action: 'membership.admit', personId: twin, reference }),
    /DUPLICATE_SUSPECTED/);
  await ok(manager, { action: 'assignment.start', groupId: seniors, personId: original, role: 'member', reference });
  await refused(manager, { action: 'assignment.start', groupId: seniors, personId: twin, role: 'member', reference },
    'DUPLICATE_SUSPECTED');
  assert.equal((await rows('SELECT id FROM identity_person WHERE id IN (?,?)', original, twin)).length, 2);

  // N3-03: consultation granted over a minor also ends at majority; payment responsibility does not.
  const grown = await h.create('person.create', 'Devenu Majeur');
  const linkGrown = randomUUID();
  await pool.execute(`INSERT INTO family_request (id,version,person_id,submitted_by,to_family_id,state,reason_ref)
    VALUES (?,1,?,?,?,'applied',?)`, [linkGrown, grown, secretary.personId, family, reference]);
  await pool.execute(
    'INSERT INTO family_link (id,person_id,family_id,request_id,started_at) VALUES (UUID(),?,?,?,UTC_TIMESTAMP(3))',
    [grown, family, linkGrown]);
  await h.represent(grown, coach.personId, family, 'consult');
  await h.represent(grown, coach.personId, family, 'pay');
  const consulted = async () => (await authorisedFamilyMembers(pool, coach.personId)).some((entry) => entry.id === grown);
  await ok(manager, { action: 'person.birth-date', personId: grown, birthDate: born(25), reference });
  assert.equal(await consulted(), true);
  await pool.execute('UPDATE family_authority SET starts_at=? WHERE person_id=?', [born(10) + ' 00:00:00', grown]);
  assert.equal(await consulted(), false);
  assert.equal((await rows(`SELECT id FROM family_authority WHERE person_id=? AND kind='pay' AND revoked_at IS NULL`,
    grown)).length, 1);

  // N3-03/04: one child's missing payment does not hold back a brother or sister.
  const paid = await offer({ titleFr: 'Payante', feeRequired: true });
  await ok(manager, { action: 'offer.publish', offerId: paid, reference });
  const sibling = (name: string, code?: string) => submit('/inscriptions/' + paid, { name, birthDate: born(11),
    representativeName: 'Parent', representativeRelation: 'parent', consent: 'yes',
    ...(code ? { household: code } : { email: 's@example.invalid' }) });
  const siblings = codeIn((await sibling('Fratrie Aînée')).body);
  await sibling('Fratrie Cadette', siblings);
  const unpaid = await applicationOf('Fratrie Aînée');
  const settled = await applicationOf('Fratrie Cadette');
  for (const applicationId of [unpaid, settled]) {
    await verified(applicationId);
    await ok(secretary, accept(applicationId));
  }
  const confirm = (applicationId: string) => ({ action: 'application.confirm', applicationId, reference });
  await settle(settled, confirm(settled));
  await refused(secretary, confirm(unpaid), 'PAYMENT_REQUIRED');
  await ok(secretary, confirm(settled));
  // Identity: two records confirmed to be one person are not claimed twice for one offer; told apart, they are.
  const recordOf = async (applicationId: string) => String((await pool.execute<RowDataPacket[]>(
    'SELECT person_id FROM registration_application WHERE id=?', [applicationId]))[0][0]!.person_id);
  const twoRecords = { personId: await recordOf(settled), otherPersonId: await recordOf(unpaid), reference };
  const invoice = async () => {
    const { treasurer, debtors, revenue, year } = books!;
    return h.call('/api/v1/finance/commands', 'POST', { action: 'application.invoice', applicationId: unpaid,
      amount: '2000', dueOn: year + '-12-31', receivableAccountId: debtors, revenueAccountId: revenue, reference },
      treasurer.cookie);
  };
  await h.local({ action: 'identity.match', ...twoRecords, verdict: 'same' });
  assert.equal((await invoice()).json().error, 'ALREADY_EXISTS');
  await h.local({ action: 'identity.match', ...twoRecords, verdict: 'distinct' });
  assert.equal((await invoice()).statusCode, 200);

  // N3-05: an active name spelled in hexadecimal is still refused; a configured antivirus decides before storage.
  const escaped = await submit('/inscriptions/' + children, answer('Enfant Masqué'),
    { doc_certificate: Buffer.from('%PDF-1.4\n1 0 obj << /S /J#61vaScript /J#53 (app.alert(1)) >>\n') });
  assert.match(escaped.body, /contenu actif/);
  const scannerDirectory = await mkdtemp(joinPath(tmpdir(), 'nassij-scanner-'));
  try {
    const scanner = joinPath(scannerDirectory, 'scanner');
    await writeFile(scanner, '#!/bin/sh\nif grep -q RECETTE-INFECTE; then exit 1; fi\nexit 0\n', { mode: 0o755 });
    config.documentScanner = scanner;
    const infected = await submit('/inscriptions/' + children, answer('Enfant Infecté'),
      { doc_certificate: Buffer.concat([pdf, Buffer.from('RECETTE-INFECTE')]) });
    assert.match(infected.body, /antivirale a refusé/);
    assert.equal((await submit('/inscriptions/' + children, answer('Enfant Sain'), piece)).statusCode, 201);
    config.documentScanner = joinPath(scannerDirectory, 'absent');
    const unavailable = await submit('/inscriptions/' + children, answer('Enfant Attente'), piece);
    assert.equal(unavailable.statusCode, 503);
    assert.equal((await rows('SELECT id FROM registration_application WHERE applicant_name IN (?,?)',
      'Enfant Infecté', 'Enfant Attente')).length, 0);
  } finally {
    delete config.documentScanner;
    await rm(scannerDirectory, { recursive: true, force: true });
  }

  // N3-05: each read of a file or piece is traced, retention is the structure's decision, alterations are reported.
  assert.ok((await rows('SELECT id FROM identity_event WHERE action=? AND subject_id=? AND account_id=?',
    'application.document-read', document, secretary.accountId)).length > 0);
  const queue = async () => (await h.call('/activities/applications', 'GET', undefined, secretary.cookie)).body;
  assert.match(await queue(), /Aucune durée de conservation/);
  await submit('/inscriptions/' + children, answer('Enfant Ancien'), piece);
  const old = await applicationOf('Enfant Ancien');
  await ok(secretary, { action: 'application.reject', applicationId: old, message: 'Incomplet', reference });
  const rule = { action: 'retention.set', category: 'other', days: 30, reference: 'RECETTE-CONSERVATION' };
  await refused(secretary, rule, 'IDENTITY_ACCESS_DENIED');
  await refused(secretary, { action: 'application.purge-documents', applicationId: old, scope: 'due', reference }, 'RETENTION_NOT_DUE');
  await ok(manager, rule);
  await refused(secretary, { action: 'application.purge-documents', applicationId: old, scope: 'due', reference },
    'RETENTION_NOT_DUE');
  assert.doesNotMatch(await queue(), new RegExp('applications/' + old + '"[^<]*</a> · Refusé · <bdi'));
  await pool.execute('UPDATE registration_event SET occurred_at=UTC_TIMESTAMP(3)-INTERVAL 40 DAY WHERE application_id=?', [old]);
  const retention = (await queue()).split('Conservation des pièces')[1]!;
  assert.match(retention, new RegExp(old));
  assert.doesNotMatch(await queue(), /ne correspond plus/);
  await pool.execute("UPDATE registration_document SET content='%PDF-altere' WHERE application_id=?", [old]);
  assert.match(await queue(), /ne correspond plus à l’empreinte : 1/);
  // An expired licence stops ordinary work, never a deletion that is due; the mandates still apply.
  const [installation] = await rows('SELECT licence_token FROM installation');
  await pool.execute('UPDATE installation SET licence_token=? WHERE singleton=1', [expired]);
  await refused(manager, { action: 'section.create', label: 'Sous licence échue', reference }, 'LICENCE_MUTATIONS_UNAVAILABLE');
  await refused(secretary, rule, 'IDENTITY_ACCESS_DENIED');
  await ok(manager, rule);
  await refused(stranger, { action: 'application.purge-documents', applicationId: old, scope: 'due', reference },
    'IDENTITY_ACCESS_DENIED');
  const personal = await h.call('/api/v1/identity/me/export', 'GET', undefined, stranger.cookie);
  assert.equal(personal.statusCode, 200, personal.body);
  assert.equal(personal.json().person.id, stranger.personId);
  await ok(secretary, { action: 'application.purge-documents', applicationId: old, scope: 'due', reference });
  await refused(secretary, { action: 'application.purge-documents', applicationId: old, scope: 'due', reference }, 'RETENTION_NOT_DUE');
  assert.ok((await rows("SELECT id FROM identity_event WHERE action='application.purge-documents' AND subject_id=?", old)).length > 0);
  await pool.execute('UPDATE installation SET licence_token=? WHERE singleton=1', [String(installation!.licence_token)]);
  assert.doesNotMatch(await queue(), /ne correspond plus/);

  // HTML forms: a refusal returns to the page with a bilingual message.
  const form = await h.call('/activities/command?lang=ar', 'POST',
    { action: 'section.archive', sectionId: section, reference, returnTo: '/activities' }, manager.cookie);
  assert.equal(form.statusCode, 303);
  assert.equal(form.headers.location, '/activities?lang=ar&error=GROUPS_ACTIVE');

  const archivist = await user('archiviste');
  await h.mandate(archivist.personId, 'archives.read');
  const archive = await identityArchive(pool, archivist.cookie.split('=')[1]);
  for (const name of ['activity_assignment', 'registration_application', 'registration_document', 'identity_match',
    'activity_qualification', 'person_civil_history']) {
    assert.ok(archive.activities[name]!.length > 0, name);
  }
  assert.doesNotMatch(JSON.stringify(archive.activities), /token_digest|"content"/);

  await admissionScenarios({ pool, h, sport, ok, refused, submit, codeIn, offer, groupOf, settle, fees, manager, secretary, registrar });

  await identifierScenarios({ app, pool, config, h, user, ok, refused, submit, codeIn, answer, manager,
    secretary, registrar, piece });

  const space = await familySpaceScenarios({ app, pool, config, h, user, ok, refused, offer, multipart, manager,
    secretary, piece, today: civilToday(), books: async () => books ??= await openBooks() });

  // D-085: reading records without managing them.
  const reader = await user('lecteur-dossiers');
  await h.mandate(reader.personId, 'members.read');
  await h.mandate(reader.personId, 'activities.read');
  const read = async (route: string) => h.call(route, 'GET', undefined, reader.cookie);
  // A public dossier stays unassociated until its possessor requests an exact identity link and an independent decider approves.
  const claimant=await user('participant-rattachement');
  const [[claimIdentity]]=await pool.execute<(RowDataPacket&{name:string})[]>('SELECT name FROM identity_person WHERE id=?',[claimant.personId]);
  await pool.execute('INSERT INTO person_civil(person_id,birth_date,reference) VALUES (?,?,?)',[claimant.personId,born(39),reference]);
  const claimOffer=await offer({kind:'training',titleFr:'Formation rattachement fictive',audience:{kind:'external'}});
  const claimPolicy={action:'policy.set',offer:claimOffer,startsOn:dayOf(-day),endsOn:dayOf(day),venueFr:'Lieu rattachement',venueAr:'مكان الربط',
    formulaFr:'Parcours fictif',formulaAr:'مسار افتراضي',reference};
  assert.equal((await h.call('/api/v1/cards/tickets','POST',claimPolicy,manager.cookie)).statusCode,200);
  await ok(manager,{action:'offer.publish',offerId:claimOffer,reference});
  const claimSubmitted=await submit('/inscriptions/'+claimOffer,{name:claimIdentity!.name,birthDate:born(39),email:claimant.email,consent:'yes'});
  assert.equal(claimSubmitted.statusCode,201,claimSubmitted.body);
  const claimToken=codeIn(claimSubmitted.body);
  const [claimFile]=await rows('SELECT id,person_id FROM registration_application WHERE offer_id=?',claimOffer);
  assert.ok(claimToken&&claimFile);
  assert.equal(claimFile.person_id,null);
  const claimRoute='/api/v1/activities/claims';
  const claimInput={applicationId:claimFile.id,personId:claimant.personId,token:claimToken};
  const requestLink=(who:User,body:Body=claimInput)=>h.call(claimRoute,'POST',body,who.cookie);
  const familyLink=(who:User)=>h.call('/family/member/'+claimant.personId,'GET',undefined,who.cookie);
  assert.equal((await requestLink(claimant,{...claimInput,token:'A'.repeat(22)})).statusCode,404);
  assert.equal((await requestLink(stranger)).statusCode,404);
  assert.equal((await requestLink(claimant,{...claimInput,personId:stranger.personId})).statusCode,404);
  const received=await Promise.all([requestLink(claimant),requestLink(claimant)]);
  assert.ok(received.every(r=>r.statusCode===200),received.map(r=>r.body).join(' '));
  const claimId=received[0]!.json().id;
  assert.equal(received[1]!.json().id,claimId);
  assert.equal((await rows('SELECT person_id FROM registration_application WHERE id=?',claimFile.id))[0]!.person_id,null);
  assert.ok(!(await familyLink(claimant)).body.includes(claimFile.id));
  const programme=(who:User,lang='fr')=>h.call('/activities/mine?lang='+lang,'GET',undefined,who.cookie);
  assert.doesNotMatch((await programme(claimant)).body,/Formation rattachement fictive/);
  const claimPage=await h.call('/activities/claims?lang=ar','GET',undefined,claimant.cookie);
  assert.equal(claimPage.statusCode,200,claimPage.body);
  assert.match(claimPage.body,/dir="rtl"/);
  assert.doesNotMatch(claimPage.body,new RegExp(claimToken));
  const decision={action:'application.claim.approve',applicationId:claimFile.id,claimId,reference};
  assert.equal((await send(stranger,decision)).statusCode,403);
  await h.mandate(claimant.personId,'registration.decide');
  await refused(claimant,decision,'DECIDER_CONFLICT');
  await ok(secretary,decision);
  const [linked]=await rows('SELECT person_id,state FROM registration_application WHERE id=?',claimFile.id);
  assert.equal(linked!.person_id,claimant.personId);
  assert.equal(linked!.state,'submitted');
  assert.equal((await rows('SELECT state FROM registration_claim WHERE id=?',claimId))[0]!.state,'approved');
  assert.equal((await requestLink(claimant)).json().linked,true);
  assert.ok((await familyLink(claimant)).body.includes(claimFile.id));
  assert.ok(!(await familyLink(stranger)).body.includes(claimFile.id));
  await refused(secretary,{action:'application.accept',applicationId:claimFile.id,personId:'new',reference},'APPLICANT_DESIGNATED');
  await ok(secretary,{action:'application.accept',applicationId:claimFile.id,personId:claimant.personId,reference});
  await ok(secretary,{action:'application.confirm',applicationId:claimFile.id,reference});
  assert.equal((await rows('SELECT id FROM identity_membership WHERE person_id=?',claimant.personId)).length,0);
  assert.equal((await rows('SELECT account_id FROM account_person WHERE person_id=?',claimant.personId)).length,1);
  assert.equal((await app.inject({method:'POST',url:'/inscriptions/suivi',payload:{token:claimToken},headers:{origin:config.origin}})).statusCode,200);
  // An external participant sees the explicit programme and their own recorded attendance, without group assignment.
  const claimGroup=await groupOf('Planning rattachement fictif');
  const claimSession=(await ok(manager,{action:'session.plan',groupId:claimGroup,startsAt:at(-60_000),endsAt:at(3600_000),
    place:'Salle personnelle fictive',reference})).id;
  await ok(manager,{action:'session.offer',sessionId:claimSession,offerId:claimOffer,reference});
  const [claimTicket]=await rows('SELECT id FROM activity_ticket WHERE active_application=?',claimFile.id);
  assert.ok(claimTicket);
  const claimQr=encodeTicket(config.identityKey,config.installationId,claimTicket.id);
  assert.equal((await h.call('/api/v1/cards/pro','POST',{action:'admit-event',target:claimOffer,code:claimQr},secretary.cookie)).statusCode,200);
  assert.equal((await h.call('/api/v1/cards/pro','POST',{action:'scan-session',target:claimSession,code:claimQr},manager.cookie)).statusCode,200);
  assert.equal((await rows('SELECT id FROM activity_assignment WHERE person_id=? AND group_id=?',claimant.personId,claimGroup)).length,0);
  const participantPage=await programme(claimant);
  assert.equal(participantPage.statusCode,200,participantPage.body);
  assert.equal(participantPage.headers['cache-control'],'no-store');
  assert.match(participantPage.body,/Formation rattachement fictive/);
  assert.match(participantPage.body,/Prochaines séances[\s\S]*Salle personnelle fictive/);
  assert.match(participantPage.body,/Derniers pointages[\s\S]*Salle personnelle fictive · Présent/);
  assert.match(participantPage.body,/Dernières entrées événementielles[\s\S]*Formation rattachement fictive/);
  assert.doesNotMatch(participantPage.body,new RegExp(claimToken));
  const arProgramme=await programme(claimant,'ar');
  assert.equal(arProgramme.statusCode,200,arProgramme.body);
  assert.match(arProgramme.body,/dir="rtl"/);
  assert.match(arProgramme.body,/آخر سجلات الحضور/);
  const outsiderProgramme=await programme(stranger);
  assert.equal(outsiderProgramme.statusCode,200,outsiderProgramme.body);
  assert.doesNotMatch(outsiderProgramme.body,/Formation rattachement fictive|Salle personnelle fictive/);
  assert.equal((await h.call('/api/v1/cards/tickets','POST',{action:'policy.cancel',offer:claimOffer,reference},manager.cookie)).statusCode,200);
  assert.match((await programme(claimant)).body,/Salle personnelle fictive · Annulée/);
  assert.match((await programme(claimant)).body,/Derniers pointages[\s\S]*Salle personnelle fictive/);

  const invitation = 'Recette-invitation-fictive-53';
  const invited = await offer({ kind: 'training', titleFr: 'Formation sur invitation', audience: { kind: 'invited', code: invitation } });
  const ticketRoute='/api/v1/cards/tickets';
  const ticketPolicy={action:'policy.set',offer:invited,startsOn:dayOf(-day),endsOn:dayOf(day),venueFr:'Salle fictive',venueAr:'قاعة افتراضية',
    formulaFr:'Formation externe',formulaAr:'تكوين خارجي',reference};
  const ticketCommand=(who:User,command:Body)=>h.call(ticketRoute,'POST',command,who.cookie);
  assert.equal((await ticketCommand(stranger,ticketPolicy)).statusCode,403);
  assert.equal((await ticketCommand(manager,{...ticketPolicy,endsOn:dayOf(-day)})).statusCode,422);
  const setTicketPolicy=await ticketCommand(manager,ticketPolicy);
  assert.equal(setTicketPolicy.statusCode,200,setTicketPolicy.body);
  await ok(manager, { action: 'offer.publish', offerId: invited, reference });
  assert.doesNotMatch((await app.inject({ url: '/inscriptions' })).body, /Formation sur invitation/);
  const external = { name: 'Participant Externe Fictif', email: 'invitation@example.invalid', birthDate: born(42), consent: 'yes' };
  assert.equal((await submit('/inscriptions/' + invited, { ...external, invitation: 'invalide' })).statusCode, 404);
  const invitedSubmission = await submit('/inscriptions/' + invited, { ...external, invitation });
  assert.equal(invitedSubmission.statusCode, 201, invitedSubmission.body);
  const [invitedFile] = await rows('SELECT id FROM registration_application WHERE offer_id=?', invited);
  const invitedPerson = (await ok(secretary, { action: 'application.accept', applicationId: invitedFile!.id,
    personId: 'new', reference })).personId;
  assert.equal((await ticketCommand(secretary,{action:'issue',application:invitedFile!.id,reference})).statusCode,409);
  await ok(secretary, { action: 'application.confirm', applicationId: invitedFile!.id, reference });
  const [issuedTicket]=await rows('SELECT id FROM activity_ticket WHERE active_application=?',invitedFile!.id);
  assert.ok(issuedTicket);
  const sameTicket=await ticketCommand(secretary,{action:'issue',application:invitedFile!.id,reference});
  assert.equal(sameTicket.json().id,issuedTicket.id);
  assert.equal((await ticketCommand(manager,ticketPolicy)).statusCode,409);
  const ticketCode=encodeTicket(config.identityKey,config.installationId,issuedTicket.id);
  assert.equal(decodeCard(config.identityKey,config.installationId,ticketCode),undefined);
  const ticketView='/cards/tickets/show/'+issuedTicket.id;
  assert.equal((await h.call(ticketView,'GET',undefined,stranger.cookie)).statusCode,404);
  const shown=await h.call(ticketView+'?lang=ar','GET',undefined,secretary.cookie);
  assert.equal(shown.statusCode,200,shown.body);
  assert.match(shown.body,/dir="rtl"/);
  assert.match(shown.body,/قاعة افتراضية/);
  assert.match(shown.body,/<svg/);
  assert.doesNotMatch(shown.body,/invitation@example.invalid|NIN|birth_date/);
  const householdTicket=codeIn(invitedSubmission.body);
  assert.ok(householdTicket);
  const publicTicket=await app.inject({method:'POST',url:'/inscriptions/suivi/billet?lang=fr',headers:{origin:config.origin},
    payload:{token:householdTicket,applicationId:invitedFile!.id}});
  assert.equal(publicTicket.statusCode,200,publicTicket.body);
  assert.match(publicTicket.body,/Salle fictive/);
  assert.equal((await app.inject({method:'POST',url:'/inscriptions/suivi/billet',headers:{origin:config.origin},
    payload:{token:'A'.repeat(22),applicationId:invitedFile!.id}})).statusCode,404);
  const verifiedTicket=await h.call('/api/v1/cards/verify','POST',{code:ticketCode},secretary.cookie);
  assert.equal(verifiedTicket.json().kind,'ticket');
  assert.equal(verifiedTicket.json().state,'active');
  // Registration may close before actual event entry; permission and offer remain exact.
  await ok(manager,{action:'offer.close',offerId:invited,reference});
  const enter=(code:string,cookie=secretary.cookie,target=invited)=>h.call('/api/v1/cards/pro','POST',{action:'admit-event',target,code},cookie);
  assert.equal((await enter(ticketCode,stranger.cookie)).statusCode,403);
  assert.equal((await enter(ticketCode,secretary.cookie,children)).statusCode,409);
  const simultaneous=await Promise.all([enter(ticketCode),enter(ticketCode)]);
  assert.ok(simultaneous.every(r=>r.statusCode===200),simultaneous.map(r=>r.body).join(' '));
  assert.equal(simultaneous.filter(r=>r.json().allowed===true).length,1);
  assert.equal(simultaneous.filter(r=>r.json().reason==='already-entered').length,1);
  // Explicit campaign session: no group membership or adhesion is manufactured.
  const timetable=await groupOf('Programme événementiel fictif');
  const live=(await ok(manager,{action:'session.plan',groupId:timetable,startsAt:at(-60_000),endsAt:at(3600_000),place:'Salle de formation fictive',reference})).id;
  const futureSession=(await ok(manager,{action:'session.plan',groupId:timetable,startsAt:at(7200_000),endsAt:at(10800_000),place:'Salle de formation fictive',reference})).id;
  const bind=(sessionId:string)=>({action:'session.offer',sessionId,offerId:invited,reference});
  const scanSession=(sessionId:string,code:string,cookie=manager.cookie)=>h.call('/api/v1/cards/pro','POST',{action:'scan-session',target:sessionId,code},cookie);
  assert.equal((await scanSession(live,ticketCode)).statusCode,409);
  assert.equal((await h.call('/api/v1/activities/commands','POST',bind(live),stranger.cookie)).statusCode,403);
  await ok(manager,bind(live));
  await ok(manager,bind(futureSession));
  assert.equal((await scanSession(live,ticketCode,stranger.cookie)).statusCode,403);
  assert.equal((await scanSession(futureSession,ticketCode)).statusCode,409);
  const sessionScans=await Promise.all([scanSession(live,ticketCode),scanSession(live,ticketCode)]);
  assert.ok(sessionScans.every(r=>r.statusCode===200),sessionScans.map(r=>r.body).join(' '));
  assert.equal(sessionScans.filter(r=>r.json().alreadyRecorded===true).length,1);
  assert.equal((await rows('SELECT person_id FROM activity_attendance WHERE session_id=?',live)).length,1);
  assert.equal((await rows('SELECT id FROM activity_assignment WHERE group_id=? AND person_id=?',timetable,invitedPerson)).length,0);
  const rollCall=await h.call('/activities/groups/'+timetable+'?lang=ar','GET',undefined,manager.cookie);
  assert.equal(rollCall.statusCode,200,rollCall.body);
  assert.match(rollCall.body,/Participant Externe Fictif/);
  await ok(manager,{action:'attendance.record',sessionId:live,entries:[{personId:invitedPerson,status:'excused'}]});
  assert.equal((await scanSession(live,ticketCode)).json().alreadyRecorded,true);
  assert.equal((await rows('SELECT status FROM activity_attendance WHERE session_id=? AND person_id=?',live,invitedPerson))[0]!.status,'excused');
  // A ticket never opens the general membership scanner or confers membership.
  assert.equal((await ticketCommand(secretary,{action:'revoke',ticket:issuedTicket.id,reference})).statusCode,200);
  assert.equal((await h.call('/api/v1/cards/verify','POST',{code:ticketCode},secretary.cookie)).json().state,'revoked');
  assert.doesNotMatch((await h.call(ticketView,'GET',undefined,secretary.cookie)).body,/<svg/);
  const renewedTicket=await ticketCommand(secretary,{action:'issue',application:invitedFile!.id,reference});
  assert.equal(renewedTicket.statusCode,200,renewedTicket.body);
  assert.notEqual(renewedTicket.json().id,issuedTicket.id);
  const replacementCode=encodeTicket(config.identityKey,config.installationId,renewedTicket.json().id);
  assert.equal((await enter(ticketCode)).statusCode,409);
  assert.equal((await enter(replacementCode)).json().reason,'already-entered');
  assert.equal((await scanSession(live,ticketCode)).statusCode,409);
  assert.equal((await scanSession(live,replacementCode)).json().alreadyRecorded,true);
  assert.equal((await rows('SELECT person_id FROM ticket_event_entry WHERE offer_id=?',invited)).length,1);
  assert.equal((await ticketCommand(stranger,{action:'policy.cancel',offer:invited,reference})).statusCode,403);
  assert.equal((await ticketCommand(manager,{action:'policy.cancel',offer:invited,reference})).statusCode,200);
  assert.equal((await enter(replacementCode)).statusCode,409);
  assert.equal((await scanSession(live,replacementCode)).statusCode,409);
  assert.equal((await h.call('/api/v1/cards/verify','POST',{code:replacementCode},secretary.cookie)).json().state,'invalid');
  assert.equal((await ticketCommand(manager,ticketPolicy)).statusCode,409);
  assert.equal((await ticketCommand(secretary,{action:'issue',application:invitedFile!.id,reference})).statusCode,409);
  assert.equal((await rows('SELECT id FROM identity_membership WHERE person_id=?', invitedPerson)).length, 0);
  const latestArchive = await identityArchive(pool, archivist.cookie.split('=')[1]);
  const archivedOffers = latestArchive.activities.activity_offer as { id: string; audience_value: string | null }[];
  assert.equal(archivedOffers.find((item) => item.id === invited)?.audience_value, null);

  const paidTraining = await offer({ kind: 'training', feeRequired: true, audience: { kind: 'external' } });
  await ok(manager, { action: 'offer.publish', offerId: paidTraining, reference });
  const trained = await submit('/inscriptions/' + paidTraining, external);
  assert.equal(trained.statusCode, 201, trained.body);
  const [trainingFile] = await rows('SELECT id FROM registration_application WHERE offer_id=?', paidTraining);
  await ok(secretary, { action: 'application.accept', applicationId: trainingFile!.id, personId: invitedPerson, reference });
  const { treasurer, controller, money, bank, debtors, revenue, year } = books ??= await openBooks();
  for (const [participantRate, amount] of [['member', '1000'], ['external', '2000']]) {
    const tariffId = await money(treasurer, { action: 'tariff.propose', kind: 'training', offerId: paidTraining,
      participantRate, amount });
    await money(controller, { action: 'tariff.approve', tariffId });
  }
  const trainingDebt = await money(treasurer, { action: 'application.invoice', applicationId: trainingFile!.id, amount: '2000',
    dueOn: year + '-12-31', receivableAccountId: debtors, revenueAccountId: revenue });
  const [pricing] = await rows(`SELECT r.amount_state,t.participant_rate FROM finance_receivable r
    JOIN finance_tariff t ON t.id=r.tariff_id WHERE r.id=?`, trainingDebt);
  assert.equal(pricing?.amount_state, 'tariff');
  assert.equal(pricing?.participant_rate, 'external');
  // ED-035: the entry of an invoiced registration carries the activity it was raised for.
  const [activity] = await rows(`SELECT e.offer_id=a.offer_id AS same FROM finance_receivable r
    JOIN finance_entry e ON e.id=r.entry_id JOIN registration_application a ON a.id=r.application_id WHERE r.id=?`, trainingDebt);
  assert.equal(Number(activity?.same), 1);

  // B17: guided nominative invitation for an adult external participant without duplicating identity or creating membership.
  const coordinator = await user('coordinateur-participants');
  await h.mandate(coordinator.personId, 'registration.decide');
  await h.mandate(coordinator.personId, 'people.manage');
  coordinator.cookie = await h.fixtureSession(coordinator.accountId);
  const inviteCmd = (applicationId: string, extra: Body = {}) => ({
    action: 'application.invite-participant', applicationId, reference, ...extra,
  });
  // Permissions: requires both registration.decide and people.manage; never available to a single role or outsider.
  const deciderOnly = await user('decideur-seul-b17');
  await h.mandate(deciderOnly.personId, 'registration.decide');
  deciderOnly.cookie = await h.fixtureSession(deciderOnly.accountId);
  const peopleOnly = await user('fiches-seul-b17');
  await h.mandate(peopleOnly.personId, 'people.manage');
  peopleOnly.cookie = await h.fixtureSession(peopleOnly.accountId);
  await refused(deciderOnly, inviteCmd(invitedFile!.id), 'IDENTITY_ACCESS_DENIED');
  await refused(peopleOnly, inviteCmd(invitedFile!.id), 'IDENTITY_ACCESS_DENIED');
  await refused(stranger, inviteCmd(invitedFile!.id), 'IDENTITY_ACCESS_DENIED');
  // Refused on membership dossiers and on undecided applications.
  const pendingPublic = await submit('/inscriptions/' + paidTraining, {
    name: 'Participant En Attente B17', birthDate: born(29), email: 'attente-b17@example.invalid', consent: 'yes',
  });
  assert.equal(pendingPublic.statusCode, 201, pendingPublic.body);
  const [pendingApp] = await rows('SELECT id FROM registration_application WHERE applicant_name=?', 'Participant En Attente B17');
  await refused(coordinator, inviteCmd(pendingApp!.id), 'REQUEST_STATE_CONFLICT');
  await refused(coordinator, inviteCmd(candidate), 'NOT_FOUND');
  // Minor external participant: direct account invitation is refused; verified legal representative keeps access without implicit membership.
  const minorExternalOffer = await offer({ kind: 'workshop', audience: { kind: 'external' } });
  await ok(manager, { action: 'offer.publish', offerId: minorExternalOffer, reference });
  const minorSubmit = await submit('/inscriptions/' + minorExternalOffer, {
    name: 'Mineur Externe B17', birthDate: born(11), representativeName: 'Parent B17', representativeRelation: 'père',
    email: 'mineur-b17@example.invalid', consent: 'yes',
  });
  assert.equal(minorSubmit.statusCode, 201, minorSubmit.body);
  const [minorApp] = await rows('SELECT id FROM registration_application WHERE applicant_name=?', 'Mineur Externe B17');
  await ok(secretary, { action: 'application.verify-representation', applicationId: minorApp!.id,
    representationReference: reference, authorizationReference: reference });
  const minorPerson = (await ok(secretary, { action: 'application.accept', applicationId: minorApp!.id, personId: 'new', reference })).personId;
  await ok(secretary, { action: 'application.confirm', applicationId: minorApp!.id, reference });
  await refused(coordinator, inviteCmd(minorApp!.id), 'MINOR_ACCOUNT_FORBIDDEN');
  assert.equal((await rows('SELECT id FROM identity_membership WHERE person_id=?', minorPerson)).length, 0);
  // HTML detail shows minor guidance and no invite form for a minor.
  const minorDetail = await h.call('/activities/applications/' + minorApp!.id, 'GET', undefined, coordinator.cookie);
  assert.equal(minorDetail.statusCode, 200);
  assert.equal(minorDetail.headers['cache-control'], 'no-store');
  assert.match(minorDetail.body, /Personne mineure/);
  assert.doesNotMatch(minorDetail.body, /\/invite\?/);
  // Duplicate guard: a person matched as 'same' to an existing account holder cannot receive a second account.
  const dupAppSubmit = await submit('/inscriptions/' + paidTraining, {
    name: 'Doublon Compte B17', birthDate: born(34), email: 'doublon-b17@example.invalid', consent: 'yes',
  });
  assert.equal(dupAppSubmit.statusCode, 201, dupAppSubmit.body);
  const [dupApp] = await rows('SELECT id FROM registration_application WHERE applicant_name=?', 'Doublon Compte B17');
  const dupPerson = (await ok(secretary, { action: 'application.accept', applicationId: dupApp!.id, personId: 'new', reference })).personId;
  const existingHolder = await user('titulaire-existant-b17');
  const matchRes = await h.call('/api/v1/identity/administration', 'POST', {
    action: 'identity.match', personId: dupPerson, otherPersonId: existingHolder.personId, verdict: 'same', reference,
  }, registrar.cookie);
  assert.equal(matchRes.statusCode, 200, matchRes.body);
  await refused(coordinator, inviteCmd(dupApp!.id), 'DUPLICATE_SUSPECTED');
  // Email already used by another account is refused.
  const [strangerAcc] = await rows('SELECT email FROM account WHERE id=?', stranger.accountId);
  await refused(coordinator, inviteCmd(invitedFile!.id, { email: String(strangerAcc!.email) }), 'ACCOUNT_EXISTS');
  // Positive HTML invitation on confirmed adult external participant: one-time code, no-store, not logged, zero membership.
  const htmlInvite = await h.call('/activities/applications/' + invitedFile!.id + '/invite', 'POST', {
    email: 'externe-b17@example.invalid', reference,
  }, coordinator.cookie);
  assert.equal(htmlInvite.statusCode, 200, htmlInvite.body);
  assert.equal(htmlInvite.headers['cache-control'], 'no-store');
  const firstCode = htmlInvite.body.match(/<code>([A-Za-z0-9_-]{43})<\/code>/)?.[1];
  assert.ok(firstCode, 'expected one-time invitation code in HTML response');
  assert.equal((await rows('SELECT id FROM identity_membership WHERE person_id=?', invitedPerson)).length, 0);
  const [auditLeak] = await rows('SELECT id FROM identity_event WHERE reference LIKE ?', '%' + firstCode + '%');
  assert.equal(auditLeak, undefined);
  // Re-invitation while still pending replaces the token; changing email on pending account is refused.
  await refused(coordinator, inviteCmd(invitedFile!.id, { email: 'autre-b17@example.invalid' }), 'ACCOUNT_EXISTS');
  // The same person on a second accepted dossier cannot replace the first invitation.
  await refused(coordinator, inviteCmd(trainingFile!.id), 'ACCOUNT_EXISTS');
  const pendingAccount = (await rows('SELECT account_id FROM account_person WHERE person_id=?', invitedPerson))[0]!;
  const accountId = String(pendingAccount.account_id);
  assert.equal((await rows('SELECT HEX(invitation_digest) AS digest FROM identity_credential WHERE account_id=?', accountId))[0]!.digest,
    tokenDigest(firstCode).toString('hex').toUpperCase());
  // Two concurrent reissues serialize on the installation lock: same account, only the last digest is valid.
  const renewed = await Promise.all([send(coordinator, inviteCmd(invitedFile!.id)), send(coordinator, inviteCmd(invitedFile!.id))]);
  for (const response of renewed) {
    assert.equal(response.statusCode, 200, response.body);
    assert.equal(response.headers['cache-control'], 'no-store');
  }
  const tokens = renewed.map(r => r.json() as { accountId: string; invitation: string });
  assert.ok(tokens.every(t => t.accountId === accountId));
  assert.notEqual(tokens[0]!.invitation, tokens[1]!.invitation);
  const [credential] = await rows('SELECT HEX(invitation_digest) AS digest,participant_application_id FROM identity_credential WHERE account_id=?', accountId);
  assert.equal(credential!.participant_application_id, invitedFile!.id);
  const currentInvitation = tokens.filter(t => tokenDigest(t.invitation).toString('hex').toUpperCase() === credential!.digest);
  assert.equal(currentInvitation.length, 1);
  const { accountId: invitedAccountId, invitation: activeCode } = currentInvitation[0]!;
  assert.notEqual(activeCode, firstCode);
  assert.equal((await rows('SELECT account_id FROM account_person WHERE person_id=?', invitedPerson)).length, 1);
  // Old invitation code is invalidated; new code completes real MFA enrolment.
  assert.equal((await h.call('/api/v1/identity/enrol/start', 'POST', { invitation: firstCode })).statusCode, 403);
  const started = await h.call('/api/v1/identity/enrol/start', 'POST', { invitation: activeCode });
  assert.equal(started.statusCode, 200, started.body);
  const { setupKey } = started.json() as { setupKey: string };
  const otp = new TOTP({ secret: Secret.fromBase32(setupKey), digits: 6, period: 30 }).generate();
  const completed = await h.call('/api/v1/identity/enrol/complete', 'POST', {
    invitation: activeCode, password: 'MotDePasseExterneB17!', otp,
  });
  assert.equal(completed.statusCode, 204, completed.body);
  // Once activated, re-inviting is refused; still zero implicit membership.
  await refused(coordinator, inviteCmd(invitedFile!.id), 'ACCOUNT_EXISTS');
  assert.equal((await rows('SELECT id FROM identity_membership WHERE person_id=?', invitedPerson)).length, 0);
  const invitedCookie = await h.fixtureSession(invitedAccountId);
  const invitedMine = await h.call('/activities/mine', 'GET', undefined, invitedCookie);
  assert.equal(invitedMine.statusCode, 200, invitedMine.body);
  assert.match(invitedMine.body, /Participant Externe Fictif/);
  assert.match(invitedMine.body, /Dernières entrées événementielles/);
  const invitedTickets = await h.call('/cards/tickets/mine', 'GET', undefined, invitedCookie);
  assert.equal(invitedTickets.statusCode, 200, invitedTickets.body);
  assert.match(invitedTickets.body, /Participant Externe Fictif/);
  // B18: use the validated, reconciled payment and an actual PDF deposited by the authorised officer.
  const documentPath = '/api/v1/activities/attestations/' + trainingFile!.id;
  const documentPdf = Buffer.from('%PDF-1.4\n% document B18 formation externe recette\n');
  const documentFields = { titleFr: 'Attestation B18 formation', titleAr: 'شهادة التكوين', issuedOn: civilToday(),
    reference: 'RECETTE-B18-DOCUMENT', confirm: 'yes' };
  const uploadDocument = (cookie?: string, fields = documentFields, data = documentPdf) => {
    const body = multipart(fields, { doc_attestation: data });
    return app.inject({ method: 'POST', url: documentPath, payload: body.payload,
      remoteAddress: '192.0.2.' + (++ip % 250 + 1),
      headers: { origin: config.origin, 'content-type': body.contentType, ...(cookie ? { cookie } : {}) } });
  };
  const personalDocuments = (cookie?: string) => h.call('/api/v1/activities/attestations/mine', 'GET', undefined, cookie);
  const receiptRoute = (id: string, cookie?: string) => h.call('/finance/receipt/' + id, 'GET', undefined, cookie);
  assert.equal((await personalDocuments()).statusCode, 401);
  assert.equal((await uploadDocument()).statusCode, 401);
  assert.equal((await uploadDocument(stranger.cookie)).statusCode, 403);
  assert.equal((await uploadDocument(secretary.cookie)).statusCode, 409); // accepted, not confirmed
  assert.deepEqual((await personalDocuments(invitedCookie)).json(), []);
  const documentPay = await money(treasurer, { action: 'payment.declare', payer: 'Payeur externe de recette', method: 'ccp',
    externalReference: 'CCP-B18-' + invitedPerson.slice(0, 8), receivedOn: civilToday(), bankAccountId: bank,
    allocations: [{ receivableId: trainingDebt, amount: '2000' }] });
  assert.equal((await receiptRoute(documentPay, invitedCookie)).statusCode, 404);
  assert.doesNotMatch((await h.call('/finance/mine', 'GET', undefined, invitedCookie)).body, new RegExp(documentPay));
  await money(controller, { action: 'payment.reconcile', paymentId: documentPay });
  await ok(secretary, { action: 'application.confirm', applicationId: trainingFile!.id, reference });
  assert.equal((await uploadDocument(secretary.cookie, { ...documentFields, confirm: 'no' })).statusCode, 422);
  assert.equal((await uploadDocument(secretary.cookie, documentFields, Buffer.from('pas un PDF'))).statusCode, 422);
  const docResponse = await uploadDocument(secretary.cookie);
  assert.equal(docResponse.statusCode, 200, docResponse.body);
  const attestationId = String(docResponse.json().id);
  assert.equal((await uploadDocument(secretary.cookie)).statusCode, 409);
  const docRoute = '/activities/attestation-files/' + attestationId;
  const downloadDocument = (cookie?: string) => h.call(docRoute, 'GET', undefined, cookie);
  assert.equal((await downloadDocument()).statusCode, 401);
  assert.equal((await downloadDocument(stranger.cookie)).statusCode, 404);
  assert.doesNotMatch((await personalDocuments(stranger.cookie)).body, new RegExp(attestationId));
  const assertDocumentHistory = async (cookie: string) => {
    const documents = await personalDocuments(cookie);
    assert.equal(documents.statusCode, 200, documents.body);
    assert.equal(documents.headers['cache-control'], 'no-store');
    assert.ok(documents.json().some((doc: { id: string; application_id: string }) =>
      doc.id === attestationId && doc.application_id === trainingFile!.id));
    const document = await downloadDocument(cookie);
    assert.equal(document.statusCode, 200, document.body);
    assert.equal(document.headers['cache-control'], 'no-store');
    assert.match(String(document.headers['content-disposition']), /attachment/);
    assert.deepEqual(document.rawPayload, documentPdf);
    const receipt = await receiptRoute(documentPay, cookie);
    assert.equal(receipt.statusCode, 200, receipt.body);
    assert.match(receipt.body, /Participant Externe Fictif/);
    assert.match((await h.call('/finance/mine', 'GET', undefined, cookie)).body, new RegExp(documentPay));
  };
  await assertDocumentHistory(invitedCookie);
  assert.equal((await receiptRoute(documentPay, stranger.cookie)).statusCode, 404);
  assert.equal((await receiptRoute(documentPay)).statusCode, 401);
  assert.match((await h.call('/activities/attestations/mine?lang=ar', 'GET', undefined, invitedCookie)).body, /شهادة التكوين/);
  // Expired licence: personal historical records remain readable, never new validation or withdrawal.
  await pool.execute('UPDATE installation SET licence_token=? WHERE singleton=1', [expired]);
  try {
    await assertDocumentHistory(invitedCookie);
    assert.equal((await uploadDocument(secretary.cookie)).statusCode, 409);
  } finally {
    await pool.execute('UPDATE installation SET licence_token=? WHERE singleton=1', [String(installation!.licence_token)]);
  }
  // Continuity when external participant later becomes a member: same person, same account, history preserved.
  if (sport) {
    const feeId = await money(treasurer, { action: 'receivable.create', personId: invitedPerson, kind: 'membership',
      label: 'Cotisation adhésion B17', amount: '1500', dueOn: year + '-12-31', receivableAccountId: debtors, revenueAccountId: revenue });
    const [feeRow] = await rows('SELECT amount_state FROM finance_receivable WHERE id=?', feeId);
    if (feeRow?.amount_state !== 'tariff') {
      await money(controller, { action: 'receivable.approve-amount', receivableId: feeId, note: 'Barème CSA B17' });
    }
    const payId = await money(treasurer, { action: 'payment.declare', payer: 'Participant Externe Fictif', method: 'ccp',
      externalReference: 'CCP-B17-' + invitedPerson.slice(0, 8), receivedOn: civilToday(), bankAccountId: bank,
      allocations: [{ receivableId: feeId, amount: '1500' }] });
    await money(controller, { action: 'payment.reconcile', paymentId: payId });
  }
  const admitted = await h.call('/api/v1/identity/administration', 'POST', {
    action: 'membership.admit', personId: invitedPerson, reference,
  }, secretary.cookie);
  assert.equal(admitted.statusCode, 200, admitted.body);
  assert.equal((await rows('SELECT id FROM identity_membership WHERE active_person=?', invitedPerson)).length, 1);
  assert.equal((await rows('SELECT account_id FROM account_person WHERE person_id=?', invitedPerson)).length, 1);
  const postMemberCookie = await h.fixtureSession(invitedAccountId);
  assert.match((await h.call('/activities/mine', 'GET', undefined, postMemberCookie)).body, /Dernières entrées événementielles/);
  assert.match((await h.call('/cards/tickets/mine', 'GET', undefined, postMemberCookie)).body, /Participant Externe Fictif/);
  await assertDocumentHistory(postMemberCookie);
  if (freeLicence) {
    await pool.execute('UPDATE installation SET licence_token=? WHERE singleton=1', [freeLicence]);
    try {
      await assertDocumentHistory(postMemberCookie);
      assert.equal((await uploadDocument(secretary.cookie)).statusCode, 409);
    } finally {
      await pool.execute('UPDATE installation SET licence_token=? WHERE singleton=1', [String(installation!.licence_token)]);
    }
  }
  // A withdrawal is recorded, the historical metadata remains, and the download is no longer accessible.
  const withdrawDocument = (cookie: string) => h.call(documentPath + '/withdraw', 'POST',
    { attestationId, reference: 'RECETTE-B18-RETRAIT' }, cookie);
  assert.equal((await withdrawDocument(stranger.cookie)).statusCode, 403);
  assert.equal((await withdrawDocument(secretary.cookie)).statusCode, 200);
  assert.equal((await downloadDocument(postMemberCookie)).statusCode, 404);
  assert.equal((await downloadDocument(secretary.cookie)).statusCode, 404);
  assert.ok((await personalDocuments(postMemberCookie)).json().some((doc: { id: string; withdrawn_at: string }) =>
    doc.id === attestationId && doc.withdrawn_at));
  assert.ok((await rows("SELECT id FROM identity_event WHERE action='activity.attestation.record' AND subject_id=?", attestationId)).length);
  assert.ok((await rows("SELECT id FROM identity_event WHERE action='activity.attestation.withdraw' AND subject_id=?", attestationId)).length);
  // An active account placed in secured local recovery cannot be reset via participant invitations.
  const recovery = await h.local({ action: 'account.recover', accountId: invitedAccountId, reference });
  assert.ok('invitation' in recovery);
  const recoveryDigest = tokenDigest(recovery.invitation).toString('hex').toUpperCase();
  await refused(coordinator, inviteCmd(invitedFile!.id), 'ACCOUNT_EXISTS');
  await refused(coordinator, inviteCmd(trainingFile!.id), 'ACCOUNT_EXISTS');
  const [recoveryRow] = await rows('SELECT HEX(invitation_digest) AS digest,reference FROM identity_recovery WHERE account_id=?', invitedAccountId);
  assert.equal(recoveryRow!.digest, recoveryDigest);
  assert.equal(recoveryRow!.reference, reference);
  const unavailable = await h.call('/activities/applications/' + invitedFile!.id, 'GET', undefined, coordinator.cookie);
  assert.doesNotMatch(unavailable.body, /\/invite\?/);
  assert.doesNotMatch(unavailable.body, new RegExp(recovery.invitation));
  // A deliberately disabled account, including a previously pending enrolment, stays disabled.
  await h.local({ action: 'account.disable', accountId: invitedAccountId, reference });
  await refused(coordinator, inviteCmd(invitedFile!.id), 'ACCOUNT_EXISTS');
  await assert.rejects(h.local({ action: 'account.recover', accountId: invitedAccountId, reference }), /RECOVERY_ACCOUNT_UNAVAILABLE/);
  const pendingPerson = (await ok(secretary, { action: 'application.accept', applicationId: pendingApp!.id, personId: 'new', reference })).personId;
  const newPending = await send(coordinator, inviteCmd(pendingApp!.id));
  assert.equal(newPending.statusCode, 200, newPending.body);
  const pending = newPending.json() as { accountId: string; invitation: string };
  // Pre-migration provenance is unknown: no remote renewal, only the existing verified local recovery path.
  await pool.execute('UPDATE identity_credential SET participant_application_id=NULL WHERE account_id=?', [pending.accountId]);
  await refused(coordinator, inviteCmd(pendingApp!.id), 'ACCOUNT_EXISTS');
  const legacy = await h.local({ action: 'account.recover', accountId: pending.accountId, reference });
  assert.ok('invitation' in legacy);
  await refused(coordinator, inviteCmd(pendingApp!.id), 'ACCOUNT_EXISTS');
  await h.local({ action: 'account.disable', accountId: pending.accountId, reference });
  await refused(coordinator, inviteCmd(pendingApp!.id), 'ACCOUNT_EXISTS');
  await assert.rejects(h.local({ action: 'account.recover', accountId: pending.accountId, reference }), /RECOVERY_ACCOUNT_UNAVAILABLE/);
  assert.equal((await rows('SELECT account_id FROM account_person WHERE person_id=?', pendingPerson)).length, 1);
  // Cancellation of the original pending dossier blocks activation/reissue; verified local recovery
  // can nevertheless recover the identity without restoring that dossier or any access rights.
  const cancelledSubmit = await submit('/inscriptions/' + paidTraining, {
    name: 'Participant Annule B17', birthDate: born(32), email: 'annule-b17@example.invalid', consent: 'yes',
  });
  assert.equal(cancelledSubmit.statusCode, 201, cancelledSubmit.body);
  const [cancelled] = await rows('SELECT id FROM registration_application WHERE applicant_name=?', 'Participant Annule B17');
  await ok(secretary, { action: 'application.accept', applicationId: cancelled!.id, personId: 'new', reference });
  const invitationResponse = await send(coordinator, inviteCmd(cancelled!.id));
  assert.equal(invitationResponse.statusCode, 200, invitationResponse.body);
  const cancellationAccount = invitationResponse.json() as { accountId: string; invitation: string };
  await ok(secretary, { action: 'application.reject', applicationId: cancelled!.id, message: 'Annulation de recette', reference });
  await refused(coordinator, inviteCmd(cancelled!.id), 'REQUEST_STATE_CONFLICT');
  assert.equal((await h.call('/api/v1/identity/enrol/start', 'POST', { invitation: cancellationAccount.invitation })).statusCode, 403);
  const cancellationRecovery = await h.local({ action: 'account.recover', accountId: cancellationAccount.accountId, reference });
  assert.ok('invitation' in cancellationRecovery);
  assert.equal((await rows('SELECT state FROM registration_application WHERE id=?', cancelled!.id))[0]!.state, 'rejected');
  await h.local({ action: 'account.disable', accountId: cancellationAccount.accountId, reference });

  for (const route of ['/activities', '/activities/groups/' + juniors, '/identity/management']) {
    const screen = await read(route);
    assert.equal(screen.statusCode, 200, route + screen.body);
    assert.doesNotMatch(screen.body, /action="\/activities\/command/, route);
    // A register reader may submit a GET search, but not an administrative mutation.
    const identityForms = [...screen.body.matchAll(/<form\b[^>]*\baction="\/identity\/management[^"]*"[^>]*>/g)]
      .map((match) => match[0]);
    if (route === '/identity/management') {
      assert.equal(identityForms.length, 1, route);
      assert.match(identityForms[0]!, /\bmethod="get"/, route);
      assert.doesNotMatch(screen.body, /name="action"|href="\/identity\/member\//, route);
    } else {
      assert.equal(identityForms.length, 0, route);
    }
  }
  assert.match((await read('/identity/management')).body, /Registre des adhésions/);
  for (const route of ['/activities/offers', '/activities/applications', '/finance']) {
    assert.equal((await read(route)).statusCode, 403, route);
  }
  await refused(reader, { action: 'group.archive', groupId: juniors, reference }, 'IDENTITY_ACCESS_DENIED');
  await refused(reader, { action: 'assignment.start', groupId: juniors, personId: stranger.personId, role: 'member', reference },
    'IDENTITY_ACCESS_DENIED');
  const ending = await h.call('/identity/management', 'POST',
    { action: 'membership.end', 'membership-personId': reader.personId, reference }, reader.cookie);
  assert.match(String(ending.headers.location), /IDENTITY_ACCESS_DENIED/);
  // Without either right, the same pages stay closed.
  for (const route of ['/activities/groups/' + juniors, '/identity/management']) {
    assert.equal((await h.call(route, 'GET', undefined, stranger.cookie)).statusCode, 403, route);
  }

  const [[organisation]] = await pool.query<RowDataPacket[]>('SELECT id FROM organisation');
  const db = await pool.getConnection();
  try {
    const org = String(organisation!.id);
    const sectionFigures = await sectionIndicators(db, org);
    const [live] = await pool.query<RowDataPacket[]>('SELECT COUNT(*) AS total FROM activity_section WHERE archived_at IS NULL');
    assert.equal(sectionFigures.length, Number(live[0]!.total));
    for (const line of sectionFigures) assert.ok(line.attendance === undefined || (line.attendance >= 0 && line.attendance <= 100));
    const members = await membershipIndicators(db, org);
    const [current] = await pool.query<RowDataPacket[]>('SELECT COUNT(*) AS total FROM identity_membership WHERE ended_at IS NULL');
    assert.equal(members.active, Number(current[0]!.total));
    assert.ok(await pendingFamilyRequests(db, org) >= 0 && await contestedIdentities(db, org) >= 0);
    // D-085: the aggregated view of the same sections withholds any headcount under five.
    for (const [index, line] of (await sectionAggregates(db, org)).entries()) {
      const full = sectionFigures[index]!;
      assert.equal(line.members, full.members > 0 && full.members < 5 ? null : full.members, line.label);
      const [marked] = await pool.query<RowDataPacket[]>(
        `SELECT COUNT(DISTINCT t.person_id) AS total FROM activity_attendance t JOIN activity_session x ON x.id=t.session_id
         JOIN activity_group g ON g.id=x.group_id WHERE g.section_id=? AND x.cancelled_at IS NULL
         AND x.starts_at>UTC_TIMESTAMP(3)-INTERVAL 30 DAY`, [line.id]);
      const few = Number(marked[0]!.total) > 0 && Number(marked[0]!.total) < 5;
      assert.equal(line.attendance, few ? null : full.attendance, line.label);
    }
  } finally {
    db.release();
  }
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
          const skip = tab.locator('a[href="#main"]');
          assert.equal(await skip.count(), 1, route);
          await skip.focus();
          await tab.keyboard.press('Enter');
          assert.equal(await tab.evaluate('document.activeElement?.id'), 'main', route);
          await tab.evaluate("document.querySelectorAll('details').forEach((item) => { item.open = true; })");
          const report = await new AxeBuilder({ page: tab }).withTags(['wcag2a', 'wcag2aa', 'wcag22aa']).analyze();
          assert.deepEqual(report.violations.map((item) => item.id + ' ' + item.nodes[0]?.html), [], route);
          assert.ok(await tab.evaluate('document.documentElement.scrollWidth<=window.innerWidth'), 'overflow ' + route);
        }
        await context.close();
      };
      await inspect(undefined, ['/login', '/inscriptions', '/inscriptions/' + children, '/inscriptions/suivi']);
      await inspect(coach.cookie, ['/dashboard', ...(sport ? ['/activities/sport/dossiers/mine','/activities/sport/examens/mine','/activities/sport/competitions/mine'] : [])]);
      await inspect(manager.cookie, ['/dashboard', '/activities', '/activities/groups/' + juniors, '/activities/offers',
        '/activities/mine', ...(sport ? ['/activities/grades','/activities/sport','/activities/sport/directory','/activities/sport/groups/'+juniors+'/history','/activities/sport/dossiers','/activities/sport/examens','/activities/sport/competitions'] : [])]);
      await inspect(registrar.cookie, ['/identity/identifiers', '/identity/management', '/identity/member/' + invitedPerson]);
      await inspect(reader.cookie, ['/identity/management']);
      await inspect(space.parent.cookie, ['/family', '/family/member/' + space.parent.personId, '/family/register/' + space.offerId]);
      await inspect(secretary.cookie, ['/dashboard', '/activities/applications', '/activities/applications/' + one,
        '/activities/applications/' + candidate, '/activities/attestations/' + trainingFile!.id]);
      await inspect(treasurer.cookie, ['/finance/mine', '/finance/receipt/' + documentPay]);
      await inspect(space.parent.cookie, ['/activities/attestations/mine', '/finance/mine']);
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
  if (freeLicence) {
    const enrolled = await user('membre-renouvellement');
    const prior = randomUUID();
    await pool.execute(`INSERT INTO identity_membership (id,person_id,effective_from,reference)
      VALUES (?,?,UTC_TIMESTAMP(3)-INTERVAL 30 DAY,?)`, [prior,enrolled.personId,reference]);
    await pool.execute('INSERT INTO person_civil (person_id,birth_date,reference) VALUES (?,?,?)',
      [enrolled.personId,born(35),reference]);
    await pool.execute('UPDATE installation SET licence_token=? WHERE singleton=1',[freeLicence]);
    assert.equal((await requestLink(claimant)).statusCode,409);
    assert.equal((await h.call(claimRoute,'GET',undefined,claimant.cookie)).json().available,false);
    await refused(coordinator, inviteCmd(invitedFile!.id), 'PRO_FEATURE_REQUIRED');
    assert.match((await programme(claimant)).body,/Derniers pointages[\s\S]*Salle personnelle fictive/);
    const renewal = await offer({ kind:'membership', renewal:true, titleFr:'Renouvellement de recette' });
    await ok(manager,{action:'offer.publish',offerId:renewal,reference});
    const fields = multipart({ personId:enrolled.personId,consent:'yes' });
    const sent = await app.inject({ method:'POST',url:'/family/register/'+renewal,payload:fields.payload,
      headers: { origin:config.origin,cookie:enrolled.cookie,'content-type':fields.contentType } });
    assert.equal(sent.statusCode,303,sent.body);
    const [file] = await rows('SELECT id FROM registration_application WHERE offer_id=? AND person_id=?',renewal,enrolled.personId);
    assert.ok(file,JSON.stringify(sent.headers));
    await ok(secretary,{action:'application.accept',applicationId:file.id,personId:enrolled.personId,reference});
    const [before] = await rows('SELECT id FROM identity_membership WHERE active_person=?',enrolled.personId);
    assert.equal(before?.id,prior);
    const command = {action:'application.confirm',applicationId:file.id,reference};
    await ok(secretary,command);
    await refused(secretary,command,'REQUEST_STATE_CONFLICT');
    const periods = await rows('SELECT id,effective_from,ended_at FROM identity_membership WHERE person_id=? ORDER BY effective_from',
      enrolled.personId);
    assert.equal(periods.length,2);
    assert.equal(periods[0]?.id,prior);
    assert.equal(periods[0]?.ended_at,periods[1]?.effective_from);
    assert.equal(periods[1]?.ended_at,null);
    await pool.execute('UPDATE installation SET licence_token=? WHERE singleton=1',[String(installation!.licence_token)]);
  }
}
