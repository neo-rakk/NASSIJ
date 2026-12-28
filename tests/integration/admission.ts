// N3-12 and N3-13: one admission engine for every path, and the same controls for every way into a group.
// Fictitious records only.
import assert from 'node:assert/strict';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { harness } from './identity-consolidation.ts';
import type { membershipFees } from './membership-fee.ts';

type Body = Record<string, unknown>;
type User = { personId: string; accountId: string; cookie: string };
type Tools = {
  pool: Pool; h: ReturnType<typeof harness>; sport: boolean;
  ok(who: User, command: Body): Promise<{ id: string; personId: string }>;
  refused(who: User, command: Body, error: string): Promise<void>;
  submit(url: string, fields: Record<string, string>): Promise<{ statusCode: number; body: string }>;
  codeIn(body: string): string;
  offer(extra: Body): Promise<string>;
  groupOf(label: string, extra?: Body): Promise<string>;
  // A club's membership fee is invoiced, paid and reconciled before a file is confirmed.
  settle(applicationId: string, confirmation: Body): Promise<void>;
  fees: ReturnType<typeof membershipFees>;
  manager: User; secretary: User; registrar: User;
};
const reference = 'RECETTE-ADMISSION';

export async function admissionScenarios(tools: Tools) {
  const { pool, h, sport, ok, refused, submit, codeIn, offer, groupOf, settle, fees, manager, secretary, registrar } = tools;
  const due = async (personId: string) => {
    if (sport) await fees.pay(personId);
  };
  const rows = async (sql: string, ...values: string[]) => (await pool.execute<RowDataPacket[]>(sql, values))[0];
  const memberships = async (person: string) =>
    (await rows('SELECT ended_at FROM identity_membership WHERE person_id=?', person)).length;
  const born = (years: number) => (new Date().getUTCFullYear() - years) + '-01-15';
  const call = (who: User, command: Body) =>
    h.call('/api/v1/identity/administration', 'POST', { reference, ...command }, who.cookie);
  const admit = (personId: string, extra: Body = {}) =>
    call(secretary, { action: 'membership.admit', personId, ...extra });
  const admitted = async (personId: string) => {
    await due(personId);
    const response = await admit(personId);
    assert.equal(response.statusCode, 200, response.body);
  };
  // Admission with whatever settlement is already in the books.
  const admitted200 = async (personId: string) => {
    const response = await admit(personId);
    assert.equal(response.statusCode, 200, response.body);
  };
  const stopped = async (personId: string, error: string) => {
    const response = await admit(personId);
    assert.equal(response.json().error, error, response.body);
  };
  const record = async (name: string) => String((await h.local({ action: 'person.create', name, reference,
    distinctReference: reference }) as { id: string }).id);
  const decide = (personId: string, otherPersonId: string, verdict: 'same' | 'distinct') =>
    h.local({ action: 'identity.match', personId, otherPersonId, verdict, reference });

  // A recorded admission: once, never for oneself, with the fee proof a club requires, and a renewal keeps history.
  const adherent = await record('Admise Directement');
  if (sport) {
    const unpaid = await admit(adherent);
    assert.equal(unpaid.json().error, 'PAYMENT_REQUIRED', unpaid.body);
    // A typed reference is not money, whatever the path.
    assert.equal((await admit(adherent, { paymentReference: 'RECETTE-COTISATION' })).json().error, 'INVALID_INPUT');
  }
  await admitted(adherent);
  await stopped(adherent, 'MEMBERSHIP_EXISTS');
  await stopped(secretary.personId, 'DECIDER_CONFLICT');
  await h.local({ action: 'membership.end', personId: adherent, reference });
  // One settled contribution opens one membership: it does not serve again.
  if (sport) await stopped(adherent, 'PAYMENT_REQUIRED');
  await admitted(adherent);
  assert.equal(await memberships(adherent), 2);

  if (sport) {
    // Declared but not reconciled, partly paid, partly paid with authorised terms, and exempted.
    const partial = await record('Versement Partiel');
    const debt = await fees.raise(partial);
    await stopped(partial, 'PAYMENT_NOT_VERIFIED');
    await fees.collect(debt, '500');
    await stopped(partial, 'PAYMENT_NOT_VERIFIED');
    await fees.command('approve', { action: 'receivable.terms', receivableId: debt, amount: '500', note: 'Modalité fictive' });
    await admitted200(partial);
    const exempt = await record('Personne Exonérée');
    const waived = await fees.raise(exempt);
    await fees.command('approve', { action: 'receivable.credit', receivableId: waived, amount: '1500',
      note: 'Exonération fictive motivée' });
    await admitted200(exempt);
    assert.equal((await rows("SELECT id FROM finance_followup WHERE receivable_id=? AND kind='credit'", waived)).length, 1);
  }

  // Namesakes are two people only once someone says so; a former member keeps one history.
  const namesake = await record('Homonyme Fictif');
  const second = await record('Fictif Homonyme');
  await admitted(namesake);
  await stopped(second, 'DUPLICATE_SUSPECTED');
  await decide(namesake, second, 'distinct');
  await admitted(second);
  const former = await record('Ancienne Fictive');
  await admitted(former);
  await h.local({ action: 'membership.end', personId: former, reference });
  await stopped(await record('Fictive Ancienne'), 'DUPLICATE_SUSPECTED');

  // A duplicate reached through a chain of verdicts is still the same member, whatever the names.
  const [head, middle, tail] = [await record('Chaîne Une'), await record('Maillon Deux'), await record('Bout Trois')];
  await decide(head, middle, 'same');
  await decide(middle, tail, 'same');
  await admitted(head);
  await stopped(tail, 'DUPLICATE_SUSPECTED');

  // Concurrent admissions of the same person, or of two records of one person: one only.
  const solo = await record('Simultanée Seule');
  const pair = [await record('Simultanée Double'), await record('Double Simultanée')];
  for (const [ids, error] of [[[solo, solo], 'MEMBERSHIP_EXISTS'], [pair, 'DUPLICATE_SUSPECTED']] as const) {
    for (const id of new Set(ids)) await due(id);
    const results = await Promise.all(ids.map((id) => admit(id)));
    assert.deepEqual(results.map((item) => item.statusCode).sort(), [200, 409]);
    assert.equal(results.find((item) => item.statusCode === 409)!.json().error, error);
  }

  // A minor is not admitted by a recorded decision without a representative.
  const child = await record('Mineure Sans Représentant');
  await ok(manager, { action: 'person.birth-date', personId: child, birthDate: born(10), reference });
  await stopped(child, 'REPRESENTATION_UNVERIFIED');

  // The confirmation of a public file goes through the same engine.
  const known = await record('Connue Ailleurs');
  await admitted(known);
  const joining = await offer({ kind: 'membership', titleFr: 'Adhésion N3-12' });
  await ok(manager, { action: 'offer.publish', offerId: joining, reference });
  assert.equal((await submit('/inscriptions/' + joining,
    { name: 'Connue Ailleurs', birthDate: born(30), email: 'c@example.invalid', consent: 'yes' })).statusCode, 201);
  const file = async (name: string) =>
    String((await rows('SELECT id FROM registration_application WHERE applicant_name=? ORDER BY submitted_at DESC', name))[0]!.id);
  const application = await file('Connue Ailleurs');
  const other = (await ok(secretary, { action: 'application.accept', applicationId: application, personId: 'new',
    distinctReference: reference, reference })).personId;
  const confirm = { action: 'application.confirm', applicationId: application, reference };
  // No typed reference stands for the money at the confirmation of a file.
  await refused(secretary, { ...confirm, paymentReference: 'RECETTE-COTISATION' }, 'INVALID_INPUT');
  if (sport) await settle(application, confirm);
  await refused(secretary, confirm, 'DUPLICATE_SUSPECTED');
  await decide(known, other, 'distinct');
  await ok(secretary, confirm);
  assert.equal(await memberships(other), 1);

  // Two children of one family account become two members with their own records.
  const family = async (name: string, household?: string) => submit('/inscriptions/' + joining, { name,
    birthDate: born(12), representativeName: 'Parent', representativeRelation: 'parent', consent: 'yes',
    ...(household ? { household } : { email: 'f@example.invalid' }) });
  const household = codeIn((await family('Cadette Un')).body);
  assert.equal((await family('Benjamine Deux', household)).statusCode, 201);
  const siblings: string[] = [];
  for (const name of ['Cadette Un', 'Benjamine Deux']) {
    const id = await file(name);
    await ok(secretary, { action: 'application.verify-representation', applicationId: id,
      representationReference: reference, authorizationReference: reference });
    siblings.push((await ok(secretary, { action: 'application.accept', applicationId: id, personId: 'new', reference }))
      .personId);
    const confirmation = { action: 'application.confirm', applicationId: id, reference };
    if (sport) await settle(id, confirmation);
    await ok(secretary, confirmation);
  }
  assert.equal(new Set(siblings).size, 2);
  for (const id of siblings) assert.equal(await memberships(id), 1);

  // N3-13: a group open to outsiders, one asking for a confirmed registration, and its supervisors.
  const external = await record('Externe Libre');
  const free = await groupOf('Ouvert à tous');
  const strict = await groupOf('Sur inscription', { enrolmentRequired: true });
  const start = (groupId: string, personId: string, extra: Body = {}) =>
    ({ action: 'assignment.start', groupId, personId, role: 'member', reference, ...extra });
  await refused(manager, start(strict, external), 'ENROLMENT_REQUIRED');
  await refused(manager, start(strict, external, { derogationReference: reference }), 'ENROLMENT_REQUIRED');
  const held = (await ok(manager, start(free, external))).id;
  const transfer = { action: 'assignment.transfer', assignmentId: held, groupId: strict, reference };
  await refused(manager, transfer, 'ENROLMENT_REQUIRED');
  const current = async (group: string, person: string) =>
    (await rows('SELECT id FROM activity_assignment WHERE group_id=? AND person_id=? AND ended_at IS NULL', group, person))
      .length;
  assert.equal(await current(free, external), 1);
  await ok(manager, start(strict, external, { role: 'coach' }));

  const campaign = await offer({ groupId: strict, titleFr: 'Inscription au groupe' });
  await ok(manager, { action: 'offer.publish', offerId: campaign, reference });
  await submit('/inscriptions/' + campaign,
    { name: 'Inscrite Confirmée', birthDate: born(25), email: 'i@example.invalid', consent: 'yes' });
  const enrolment = await file('Inscrite Confirmée');
  const enrolled = (await ok(secretary, { action: 'application.accept', applicationId: enrolment, personId: 'new',
    reference })).personId;
  // Accepted is not confirmed.
  await refused(manager, start(strict, enrolled), 'ENROLMENT_REQUIRED');
  await ok(secretary, { action: 'application.confirm', applicationId: enrolment, reference });
  assert.equal(await current(strict, enrolled), 1);
  const placed = String((await rows('SELECT id FROM activity_assignment WHERE group_id=? AND person_id=? AND ended_at IS NULL',
    strict, enrolled))[0]!.id);
  const moved = (await ok(manager, { action: 'assignment.transfer', assignmentId: placed, groupId: free, reference })).id;
  await ok(manager, { action: 'assignment.transfer', assignmentId: moved, groupId: strict, reference });

  // A rule added later does not remove an activity already authorised.
  await ok(manager, { action: 'group.update', groupId: free, label: 'Ouvert à tous', enrolmentRequired: true, reference });
  assert.equal(await current(free, external), 1);

  // A charged registration cannot be walked around: neither by assigning nor by transferring into its group.
  const charged = await groupOf('Groupe payant');
  const paying = await offer({ groupId: charged, kind: sport ? 'grade-exam' : 'training', titleFr: 'Passage payant', feeRequired: true });
  await ok(manager, { action: 'offer.publish', offerId: paying, reference });
  const bystander = await record('Passant Sans Dossier');
  await refused(manager, start(charged, bystander), 'PAYMENT_REQUIRED');
  const unpriced = await groupOf('Libre sans frais');
  const parked = (await ok(manager, start(unpriced, bystander))).id;
  await refused(manager, { action: 'assignment.transfer', assignmentId: parked, groupId: charged, reference },
    'PAYMENT_REQUIRED');
  await submit('/inscriptions/' + paying,
    { name: 'Candidate Au Grade', birthDate: born(25), email: 'g@example.invalid', consent: 'yes' });
  const candidature = await file('Candidate Au Grade');
  const candidate = (await ok(secretary, { action: 'application.accept', applicationId: candidature, personId: 'new',
    reference })).personId;
  await refused(manager, start(charged, candidate), 'PAYMENT_REQUIRED');
  // The file is examined and accepted before any money; only its confirmation needs it.
  await settle(candidature, { action: 'application.confirm', applicationId: candidature, reference });
  await ok(secretary, { action: 'application.confirm', applicationId: candidature, reference });
  assert.equal(await current(charged, candidate), 1);

  // An association that charges membership applies the same rule to an admission recorded without a file.
  if (!sport) {
    const dues = await offer({ kind: 'membership', titleFr: 'Adhésion payante', feeRequired: true });
    await ok(manager, { action: 'offer.publish', offerId: dues, reference });
    const applicant = await record('Adhésion Payante');
    await stopped(applicant, 'PAYMENT_REQUIRED');
    await fees.pay(applicant);
    await admitted200(applicant);
    // Once that campaign is closed, the free one still in force says nothing is owed.
    await ok(manager, { action: 'offer.close', offerId: dues, reference });
    await admitted200(await record('Campagne Close'));
  }

  // Without the organisation's decision nothing more is owed; with it, every membership owes a contribution.
  if (!sport) {
    await fees.require(1, 0);
    const owing = await record('Cotisation Décidée');
    await stopped(owing, 'PAYMENT_REQUIRED');
    await fees.require(0, 1);
    await admitted200(owing);
    await fees.require(1, 2);
  }

  // A configured tariff: the debt at that amount counts at once, any other needs a motive and a second person.
  const tariffId = await fees.command('record', { action: 'tariff.propose', kind: 'membership', amount: '1500' });
  await fees.command('approve', { action: 'tariff.approve', tariffId });
  const discounted = await record('Montant Réduit');
  assert.equal((await fees.claim(discounted, '10')).error, 'DEVIATION_REASON_REQUIRED');
  const low = (await fees.claim(discounted, '10', 'Demande de réduction')).id!;
  await fees.collect(low, '10');
  await stopped(discounted, 'AMOUNT_NOT_APPROVED');
  await fees.command('approve', { action: 'receivable.approve-amount', receivableId: low, note: 'Décision du bureau' });
  await admitted200(discounted);
  const regular = await record('Plein Tarif');
  const paid = await fees.collect((await fees.claim(regular, '1500')).id!);
  await admitted200(regular);
  const flagged = /Plein Tarif · Cotisation fictive · Adhésion à vérifier/;
  assert.doesNotMatch(await fees.workspace(), flagged);
  // Money taken back afterwards removes no right by itself: it is listed for a person to decide.
  await fees.command('approve', { action: 'payment.reverse', paymentId: paid });
  assert.match(await fees.workspace(), flagged);
  assert.equal(await memberships(regular), 1);
  if (!sport) await fees.require(0, 3);

  // A second record of someone who has an account gets no second access.
  const twin = await record('responsable fiches');
  const invitation = await call(registrar, { action: 'account.invite', personId: twin, email: 'double@example.invalid' });
  assert.equal(invitation.json().error, 'DUPLICATE_SUSPECTED', invitation.body);

  // ED-007: search, status filter, consolidated member dossier with pieces and duplicate verdicts, server-side 403, AR RTL.
  const searchRes = await h.call('/api/v1/identity/members?q=Plein%20Tarif&status=active', 'GET', undefined, registrar.cookie);
  assert.equal(searchRes.statusCode, 200, searchRes.body);
  const searchData = searchRes.json() as { items: { id: string; name: string; membershipStatus: string }[]; total: number };
  assert.equal(searchData.total, 1);
  assert.equal(searchData.items[0]!.name, 'Plein Tarif');
  assert.equal(searchData.items[0]!.membershipStatus, 'active');

  const nonMemberRes = await h.call('/api/v1/identity/members?q=Externe%20Libre&status=non-member', 'GET', undefined, registrar.cookie);
  assert.equal(nonMemberRes.statusCode, 200);
  assert.equal((nonMemberRes.json() as { total: number }).total, 1);

  const dossierJson = await h.call(`/api/v1/identity/members/${regular}`, 'GET', undefined, registrar.cookie);
  assert.equal(dossierJson.statusCode, 200, dossierJson.body);
  const dossier = dossierJson.json() as {
    person: { id: string; name: string };
    memberships: { effectiveFrom: string }[];
  };
  assert.equal(dossier.person.id, regular);
  assert.equal(dossier.memberships.length, 1);

  const dossierHtmlFr = await h.call(`/identity/member/${regular}?lang=fr`, 'GET', undefined, registrar.cookie);
  assert.equal(dossierHtmlFr.statusCode, 200);
  assert.match(dossierHtmlFr.body, /Plein Tarif/);
  assert.match(dossierHtmlFr.body, /Historique des adhésions/);

  const dossierHtmlAr = await h.call(`/identity/member/${regular}?lang=ar`, 'GET', undefined, registrar.cookie);
  assert.equal(dossierHtmlAr.statusCode, 200);
  assert.match(dossierHtmlAr.body, /dir="rtl"/);
  assert.match(dossierHtmlAr.body, /سجل العضويات/);

  // Unauthorized member without grants cannot read directory or member dossier.
  const outsider = await h.actor('membre-sans-droit');
  const outsiderCookie = await h.fixtureSession(outsider.accountId);
  const deniedSearch = await h.call('/api/v1/identity/members', 'GET', undefined, outsiderCookie);
  assert.equal(deniedSearch.statusCode, 403);
  const deniedDossier = await h.call(`/api/v1/identity/members/${regular}`, 'GET', undefined, outsiderCookie);
  assert.equal(deniedDossier.statusCode, 403);
  await h.mandate(outsider.personId, 'members.read');
  const registryOnly = await h.call('/api/v1/identity/members?q=Externe%20Libre&status=non-member', 'GET', undefined, outsiderCookie);
  assert.equal(registryOnly.statusCode, 200);
  assert.equal(registryOnly.json().total, 0);
  assert.equal((await h.call(`/api/v1/identity/members/${regular}`, 'GET', undefined, outsiderCookie)).statusCode, 403);
  assert.equal(dossierJson.json().canReadRegistration, false);
  assert.deepEqual(dossierJson.json().documents, []);
  await h.mandate(registrar.personId, 'registration.decide');
  const authorisedDossier = await h.call(`/api/v1/identity/members/${regular}`, 'GET', undefined, registrar.cookie);
  assert.equal(authorisedDossier.statusCode, 200);
  assert.equal(authorisedDossier.json().canReadRegistration, true);
  assert.equal(authorisedDossier.headers['cache-control'], 'no-store');
}
