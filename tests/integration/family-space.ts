// The family space: one account acts for several members, each according to the right held on that person.
// Fictitious records only.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { AssociationConfig } from '../../apps/nassij/src/config.ts';
import type { harness } from './identity-consolidation.ts';

type Body = Record<string, unknown>;
type User = { personId: string; accountId: string; cookie: string };
type Tools = {
  app: FastifyInstance; pool: Pool; config: AssociationConfig; h: ReturnType<typeof harness>;
  user(name: string): Promise<User>;
  ok(who: User, command: Body): Promise<{ id: string; personId: string }>;
  refused(who: User, command: Body, error: string): Promise<void>;
  offer(extra: Body): Promise<string>;
  multipart(fields: Record<string, string>, files?: Record<string, Buffer>): { payload: Buffer; contentType: string };
  manager: User; secretary: User; piece: Record<string, Buffer>;
  today: string;
  books(): Promise<{ treasurer: User; controller: User; money(who: User, command: Body): Promise<string>;
    bank: string; debtors: string; revenue: string; year: string }>;
};
const reference = 'RECETTE-FAMILLE';

export async function familySpaceScenarios(tools: Tools) {
  const { app, pool, config, h, user, ok, refused, offer, multipart, manager, secretary, piece } = tools;
  const rows = async (sql: string, ...values: string[]) => (await pool.execute<RowDataPacket[]>(sql, values))[0];
  const born = (years: number) => (new Date().getUTCFullYear() - years) + '-01-15';

  const parent = await user('parent-espace');
  const reader = await user('proche-consultation');
  const payer = await user('proche-payeur');
  const outsider = await user('tiers-espace');
  const family = await h.create('family.create', 'RECETTE-ESPACE');
  const attach = async (personId: string) => {
    const request = randomUUID();
    await pool.execute(`INSERT INTO family_request (id,version,person_id,submitted_by,to_family_id,state,reason_ref)
      VALUES (?,1,?,?,?,'applied',?)`, [request, personId, secretary.personId, family, reference]);
    await pool.execute(
      'INSERT INTO family_link (id,person_id,family_id,request_id,started_at) VALUES (UUID(),?,?,?,UTC_TIMESTAMP(3))',
      [personId, family, request]);
  };
  const member = async (name: string, age: number) => {
    const id = await h.create('person.create', name);
    await ok(manager, { action: 'person.birth-date', personId: id, birthDate: born(age), reference });
    await attach(id);
    await h.represent(id, parent.personId, family);
    await h.represent(id, reader.personId, family, 'consult');
    await h.represent(id, payer.personId, family, 'pay');
    return id;
  };
  const elder = await member('Aînée Espace', 12);
  const younger = await member('Cadet Espace', 9);
  for (const who of [parent, reader, payer]) who.cookie = await h.fixtureSession(who.accountId);

  const open = await offer({ titleFr: 'Atelier familial', titleAr: 'ورشة عائلية',
    documents: [{ code: 'certificate', fr: 'Certificat médical', ar: 'شهادة طبية', required: true }] });
  await ok(manager, { action: 'offer.publish', offerId: open, reference });

  let ip = 0;
  const post = (who: User | undefined, url: string, fields: Record<string, string>, files?: Record<string, Buffer>) => {
    const body = multipart(fields, files);
    return app.inject({ method: 'POST', url, payload: body.payload, remoteAddress: '203.0.113.' + (++ip % 250 + 1),
      headers: { origin: config.origin, 'content-type': body.contentType, ...(who ? { cookie: who.cookie } : {}) } });
  };
  const space = async (who: User) => {
    const response = await h.call('/family', 'GET', undefined, who.cookie);
    assert.equal(response.statusCode, 200, response.body);
    return response.body;
  };
  // The sheet of a member carries the detail; it follows the same rights as the overview.
  const sheet = async (who: User, personId: string) => {
    const response = await h.call('/family/member/' + personId, 'GET', undefined, who.cookie);
    return response.statusCode === 200 ? response.body : '';
  };
  const enrol = (who: User | undefined, personId: string) => post(who, '/family/register/' + open,
    { personId, representativeRelation: 'parent', consent: 'yes' }, piece);

  // Without a session the space sends the visitor to sign in, and registers nobody.
  assert.equal((await h.call('/family', 'GET')).statusCode, 303);
  assert.equal((await enrol(undefined, elder)).statusCode, 401);
  // Only a representative registers a member; consulting or paying is not enough, and a stranger learns nothing.
  for (const who of [reader, payer, outsider]) assert.equal((await enrol(who, elder)).statusCode, 403);
  const form = await h.call('/family/register/' + open, 'GET', undefined, parent.cookie);
  assert.match(form.body, /Aînée Espace/);
  assert.doesNotMatch(form.body, /name="email"|name="name"|identifier/);

  // Several members of one family, each once.
  for (const id of [elder, younger]) assert.equal((await enrol(parent, id)).statusCode, 303);
  assert.equal((await enrol(parent, elder)).statusCode, 409);
  const files = await rows('SELECT id,person_id,household_id,applicant_name FROM registration_application WHERE offer_id=?', open);
  assert.deepEqual(files.map((file) => file.person_id).sort(), [elder, younger].sort());
  assert.ok(files.every((file) => file.household_id === parent.accountId));
  const file = String(files.find((item) => item.person_id === elder)!.id);

  // The decision stays on the designated person: no second record is created for them.
  await ok(secretary, { action: 'application.verify-representation', applicationId: file, representationReference: reference,
    authorizationReference: reference });
  const accept = { action: 'application.accept', applicationId: file, reference };
  await refused(secretary, { ...accept, personId: 'new' }, 'APPLICANT_DESIGNATED');
  await refused(secretary, { ...accept, personId: younger }, 'APPLICANT_DESIGNATED');

  // A session is stored in UTC and read in Algerian time, one hour later.
  const section = (await ok(manager, { action: 'section.create', label: 'Section espace', reference })).id;
  const group = (await ok(manager, { action: 'group.create', sectionId: section, label: 'Groupe espace', season: '2029-2030',
    reference })).id;
  await pool.execute("INSERT INTO activity_assignment (id,group_id,person_id,role,reference) VALUES (UUID(),?,?,'member',?)",
    [group, elder, reference]);
  await pool.execute(`INSERT INTO activity_session (id,group_id,starts_at,ends_at,place,reference)
    VALUES (UUID(),?,'2030-03-01 09:00:00','2030-03-01 10:00:00','Salle fictive',?)`, [group, reference]);
  assert.match(await space(parent), /2030-03-01 10:00/);
  assert.match(await sheet(parent, elder), /2030-03-01 10:00[\s\S]*Salle fictive/);

  // What the officer writes reaches the representative, not someone who only consults or pays.
  await ok(secretary, { action: 'application.request-info', applicationId: file, message: 'Note réservée au représentant' });
  const seen = await sheet(parent, elder);
  assert.match(seen, /Note réservée au représentant/);
  assert.match(await space(parent), /Cadet Espace/);
  const consulted = await sheet(reader, elder);
  assert.match(consulted, /Atelier familial/);
  assert.doesNotMatch(consulted, /Note réservée|action="\/family\/files/);
  assert.equal(await sheet(payer, elder), '');
  assert.equal(await sheet(outsider, elder), '');
  const paying = await space(payer);
  assert.match(paying, /Aînée Espace/);
  assert.doesNotMatch(paying, /Note réservée|action="\/family\/files|Certificat médical/);
  assert.doesNotMatch(await space(outsider), /Aînée Espace|Cadet Espace/);
  const programme=async(who:User)=>{
    const response=await h.call('/activities/mine','GET',undefined,who.cookie);
    assert.equal(response.statusCode,200,response.body);
    return response.body;
  };
  for(const who of [parent,reader]){
    assert.match(await programme(who),/Atelier familial/);
    assert.match(await programme(who),/Salle fictive/);
    assert.doesNotMatch(await programme(who),/Note réservée au représentant/);
  }
  for(const who of [payer,outsider])assert.doesNotMatch(await programme(who),/Atelier familial|Salle fictive/);

  const answer = (who: User, action: 'reply' | 'withdraw') => post(who, '/family/files',
    { applicationId: file, action, ...(action === 'reply' ? { message: 'Pièce revue' } : {}) });
  for (const who of [reader, payer, outsider]) assert.equal((await answer(who, 'reply')).statusCode, 404);
  assert.equal((await answer(parent, 'reply')).statusCode, 303);
  const state = async () => (await rows('SELECT state FROM registration_application WHERE id=?', file))[0]!.state;
  assert.equal(await state(), 'submitted');
  assert.equal((await rows('SELECT account_id FROM registration_event WHERE application_id=? ORDER BY id DESC LIMIT 1',
    file))[0]!.account_id, parent.accountId);
  await ok(secretary, { ...accept, personId: elder });
  assert.equal((await answer(parent, 'withdraw')).statusCode, 303);
  assert.equal(await state(), 'withdrawn');

  // B18: an issued and validated document is visible only under current consultation/representation.
  const youngerFile = String(files.find(item => item.person_id === younger)!.id);
  await ok(secretary, { action: 'application.verify-representation', applicationId: youngerFile,
    representationReference: reference, authorizationReference: reference });
  await ok(secretary, { action: 'application.accept', applicationId: youngerFile, personId: younger, reference });
  await ok(secretary, { action: 'application.confirm', applicationId: youngerFile, reference });
  const attestationApi = '/api/v1/activities/attestations/' + youngerFile;
  const fields = { titleFr: 'Attestation familiale B18', titleAr: 'شهادة عائلية', issuedOn: tools.today,
    reference, confirm: 'yes' };
  const attestation = Buffer.from('%PDF-1.4\n% famille fictive B18\n');
  const issued = await post(secretary, attestationApi, fields, { doc_attestation: attestation });
  assert.equal(issued.statusCode, 200, issued.body);
  const attestationId = String(issued.json().id);
  const fileUrl = '/activities/attestation-files/' + attestationId;
  const personal = (who: User) => h.call('/api/v1/activities/attestations/mine', 'GET', undefined, who.cookie);
  const document = (who: User) => h.call(fileUrl, 'GET', undefined, who.cookie);
  for (const who of [parent, reader]) {
    assert.match((await personal(who)).body, new RegExp(attestationId));
    const downloaded = await document(who);
    assert.equal(downloaded.statusCode, 200, downloaded.body);
    assert.deepEqual(downloaded.rawPayload, attestation);
  }
  for (const who of [payer, outsider]) {
    assert.doesNotMatch((await personal(who)).body, new RegExp(attestationId));
    assert.equal((await document(who)).statusCode, 404);
  }

  // A grouped, real reconciled receipt is scoped to the beneficiary; no guess from a free-text payer name.
  const { treasurer, controller, money, bank, debtors, revenue, year } = await tools.books();
  const anotherBeneficiary = await user('autre-beneficiaire-b18');
  const actualPayer = await user('payeur-identifie-b18');
  const debt = (personId: string, label: string, amount: string) => money(treasurer, {
    action: 'receivable.create', personId, kind: 'other', label, amount, dueOn: year + '-12-31',
    receivableAccountId: debtors, revenueAccountId: revenue,
  });
  const childDebt = await debt(younger, 'Part autorisée B18', '1234');
  const otherDebt = await debt(anotherBeneficiary.personId, 'Part confidentielle B18', '8765');
  const paymentId = await money(treasurer, { action: 'payment.declare', payer: 'Payeur identifié B18',
    payerPersonId: actualPayer.personId, method: 'ccp', externalReference: 'SECRET-CCP-GROUPE-B18',
    receivedOn: tools.today, bankAccountId: bank,
    allocations: [{ receivableId: childDebt, amount: '1234' }, { receivableId: otherDebt, amount: '8765' }] });
  const receipt = (who: User) => h.call('/finance/receipt/' + paymentId, 'GET', undefined, who.cookie);
  const ledger = (who: User) => h.call('/finance/mine', 'GET', undefined, who.cookie);
  for (const who of [parent, reader, payer, actualPayer]) assert.equal((await receipt(who)).statusCode, 404);
  await money(controller, { action: 'payment.reconcile', paymentId });
  for (const who of [parent, reader, payer]) {
    const found = await receipt(who);
    assert.equal(found.statusCode, 200, found.body);
    assert.match(found.body, /Part autorisée B18/);
    assert.doesNotMatch(found.body, /Part confidentielle B18|SECRET-CCP-GROUPE-B18|Payeur identifié B18/);
    assert.match((await ledger(who)).body, new RegExp(paymentId));
  }
  const staffReceipt = await receipt(controller);
  assert.equal(staffReceipt.statusCode, 200, staffReceipt.body);
  assert.match(staffReceipt.body, /Part confidentielle B18/);
  assert.match(staffReceipt.body, /SECRET-CCP-GROUPE-B18/);
  const payerReceipt = await receipt(actualPayer);
  assert.equal(payerReceipt.statusCode, 200, payerReceipt.body);
  assert.match(payerReceipt.body, /Part autorisée B18/);
  assert.match(payerReceipt.body, /Part confidentielle B18/);
  assert.match(payerReceipt.body, /SECRET-CCP-GROUPE-B18/);
  assert.match((await ledger(actualPayer)).body, new RegExp(paymentId));
  const selfReceipt = await receipt(anotherBeneficiary);
  assert.equal(selfReceipt.statusCode, 200, selfReceipt.body);
  assert.match(selfReceipt.body, /Part confidentielle B18/);
  assert.doesNotMatch(selfReceipt.body, /Part autorisée B18/);
  assert.equal((await receipt(outsider)).statusCode, 404);
  await money(controller, { action: 'payment.reverse', paymentId });
  assert.match((await receipt(parent)).body, /contrepassé/);
  assert.match((await receipt(actualPayer)).body, /contrepassé/);

  // Expiration must take effect without any session renewal, just like revocation.
  await pool.execute("UPDATE family_authority SET starts_at=UTC_TIMESTAMP(3)-INTERVAL 2 DAY,ends_at=UTC_TIMESTAMP(3)-INTERVAL 1 DAY WHERE person_id=? AND agent_id=? AND kind='consult'", [younger, reader.personId]);
  assert.equal((await document(reader)).statusCode, 404);
  assert.equal((await receipt(reader)).statusCode, 404);
  // A withdrawn authority takes the member out of the space at once, including their files.
  await pool.execute("UPDATE family_authority SET revoked_at=UTC_TIMESTAMP(3) WHERE person_id=? AND kind='represent'", [younger]);
  await pool.execute("UPDATE family_authority SET revoked_at=UTC_TIMESTAMP(3) WHERE person_id=? AND kind<>'represent'", [younger]);
  parent.cookie = await h.fixtureSession(parent.accountId);
  assert.doesNotMatch(await space(parent), /Cadet Espace/);
  assert.doesNotMatch(await programme(parent), /Cadet Espace/);
  assert.equal(await sheet(parent, younger), '');
  const other = String(files.find((item) => item.person_id === younger)!.id);
  assert.equal((await post(parent, '/family/files', { applicationId: other, action: 'withdraw' })).statusCode, 404);
  for (const who of [parent, reader, payer]) {
    assert.equal((await document(who)).statusCode, 404);
    assert.equal((await receipt(who)).statusCode, 404);
    assert.doesNotMatch((await personal(who)).body, new RegExp(attestationId));
    assert.doesNotMatch((await ledger(who)).body, new RegExp(paymentId));
  }
  return { parent, offerId: open };
}
