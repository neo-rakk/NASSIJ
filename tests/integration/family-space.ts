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

  // A withdrawn authority takes the member out of the space at once, including their files.
  await pool.execute("UPDATE family_authority SET revoked_at=UTC_TIMESTAMP(3) WHERE person_id=? AND kind='represent'", [younger]);
  await pool.execute("UPDATE family_authority SET revoked_at=UTC_TIMESTAMP(3) WHERE person_id=? AND kind<>'represent'", [younger]);
  parent.cookie = await h.fixtureSession(parent.accountId);
  assert.doesNotMatch(await space(parent), /Cadet Espace/);
  assert.doesNotMatch(await programme(parent), /Cadet Espace/);
  assert.equal(await sheet(parent, younger), '');
  const other = String(files.find((item) => item.person_id === younger)!.id);
  assert.equal((await post(parent, '/family/files', { applicationId: other, action: 'withdraw' })).statusCode, 404);
  return { parent, offerId: open };
}
