import { runCampaigns } from '../../apps/nassij/src/communication/commands.ts';
// Lot 5, second slice: messages to members, their e-mail notices and requests written from the public site.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chmod, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import type { FastifyInstance } from 'fastify';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { chromium } from 'playwright-core';
import { dispatchNotices } from '../../apps/nassij/src/communication/dispatch.ts';
import { enqueueBusinessNotice } from '../../apps/nassij/src/communication/business.ts';
import type { BusinessNoticeInput } from '../../apps/nassij/src/communication/business.ts';
import { hasFeature, installedEdition, requireMutationContext } from '../../apps/nassij/src/identity/context.ts';
import { transaction } from '../../packages/shared/src/database.ts';
import { RequestError } from '../../packages/shared/src/runtime.ts';
import { deliver, deliverWithStatus } from '../../packages/shared/src/mail.ts';
import type { AssociationConfig } from '../../apps/nassij/src/config.ts';
import { harness } from './identity-consolidation.ts';

type Body = Record<string, unknown>;

export async function communicationScenarios(app: FastifyInstance, pool: Pool, config: AssociationConfig, expired: string) {
  const h = harness(app, pool, config);
  const user = async (name: string, ...permissions: string[]) => {
    const account = await h.actor(name);
    for (const permission of permissions) await h.mandate(account.personId, permission);
    return { ...account, cookie: await h.fixtureSession(account.accountId) };
  };
  type User = Awaited<ReturnType<typeof user>>;
  const secretary = await user('secretaire-messages', 'communication.send', 'site.publish');
  const stranger = await user('sans-mandat-messages');
  const treasurer = await user('finances-notifications', 'finance.record');
  const member = await user('adherent-destinataire');
  const parent = await user('parent-destinataire');
  const child = await h.create('person.create', 'Enfant fictif sans compte');
  const orphan = await h.create('person.create', 'Adherent fictif sans compte');
  for (const person of [member.personId, child, orphan]) {
    await pool.execute(`INSERT INTO identity_membership (id,person_id,effective_from,reference)
      VALUES (UUID(),?,UTC_TIMESTAMP(3)-INTERVAL 1 DAY,'RECETTE')`, [person]);
  }
  const family = await h.create('family.create', 'RECETTE-FOYER-MESSAGES');
  await pool.execute(`INSERT INTO person_civil (person_id,birth_date,reference) VALUES (?,DATE_SUB(CURDATE(),INTERVAL 9 YEAR),'RECETTE')`,
    [child]);
  await pool.execute(`INSERT INTO family_link (id,person_id,family_id,request_id,started_at)
    VALUES (UUID(),?,?,?,UTC_TIMESTAMP(3)-INTERVAL 1 DAY)`, [child, family, await familyRequest(pool, child, parent.personId, family)]);
  await h.represent(child, parent.personId, family);

  const send = (who: User | undefined, command: Body) => h.call('/api/v1/communication/commands', 'POST', command, who?.cookie);
  const refused = async (who: User | undefined, command: Body, error: string) => {
    const response = await send(who, command);
    assert.equal(response.json().error, error, JSON.stringify(command) + response.body);
  };
  const get = (url: string, who?: User) => h.call(url, 'GET', undefined, who?.cookie);
  const rows = async (sql: string) => (await pool.query<RowDataPacket[]>(sql))[0];

  // The mail command of the server: a script that keeps what it was given.
  const sink = join(config.privateStorage, 'courriels-' + config.installationId);
  const command = sink + '.sh';
  await writeFile(command, `#!/bin/sh\ncat >> "${sink}"\n`);
  await chmod(command, 0o700);

  const message = { action: 'message.send', subjectFr: 'Assemblée fictive', subjectAr: 'جمعية عامة',
    bodyFr: 'Rendez-vous fictif <script>', audience: 'members' };
  await refused(undefined, message, 'SESSION_REQUIRED');
  await refused(stranger, message, 'IDENTITY_ACCESS_DENIED');
  assert.equal((await get('/communication/messages', stranger)).statusCode, 403);
  await refused(secretary, { ...message, audience: 'group' }, 'INVALID_INPUT');
  config.mail = { command, from: 'ne-pas-repondre@example.invalid' };
  assert.equal((await send(secretary, message)).statusCode, 200);
  // Member and parent are written to once each; the child without account is reached through the parent.
  assert.equal((await rows('SELECT account_id FROM communication_delivery')).length, 2);
  assert.equal(Number((await rows('SELECT unreached FROM communication_message'))[0]!.unreached), 1);
  for (const who of [member, parent]) assert.match((await get('/notifications', who)).body, /Assemblée fictive/);
  const other = await get('/notifications', stranger);
  assert.doesNotMatch(other.body, /Assemblée fictive/);
  // The one script of a signed-in page is the application's own file; nothing typed by a person becomes one.
  assert.doesNotMatch((await get('/notifications', member)).body, /<script(?! defer src="\/ui\/shell\.js\?v=)/);
  assert.match((await get('/notifications?lang=ar', member)).body, /جمعية عامة/);
  const id = String((await rows('SELECT id FROM communication_message'))[0]!.id);
  const read = (who: User) => h.call('/notifications/read', 'POST', { messageId: id }, who.cookie);
  assert.equal((await read(stranger)).statusCode, 303);
  assert.equal((await rows('SELECT 1 FROM communication_delivery WHERE read_at IS NOT NULL')).length, 0);
  await read(member);
  assert.equal((await rows('SELECT 1 FROM communication_delivery WHERE read_at IS NOT NULL')).length, 1);

  // Two dispatchers at once never send a notice twice, and the text of the message stays on the instance.
  await Promise.all([dispatchNotices(pool, config), dispatchNotices(pool, config)]);
  await dispatchNotices(pool, config);
  await new Promise((done) => setTimeout(done, 200));
  const mails = await readFile(sink, 'utf8');
  assert.equal(mails.match(/^To: /gm)?.length, 2);
  const subjects = [...mails.matchAll(/^Subject: =\?UTF-8\?B\?([^?]+)\?=$/gm)]
    .map((match) => Buffer.from(match[1]!, 'base64').toString());
  assert.equal(subjects.length, 2);
  assert.ok(subjects.every((subject) => subject.includes('Nouveau message') && !subject.includes('Assemblée fictive')));
  assert.doesNotMatch(Buffer.from(mails.split('\n\n')[1]!.replaceAll('\n', ''), 'base64').toString(), /Rendez-vous/);
  assert.equal((await rows("SELECT 1 FROM communication_delivery WHERE mail_state='sent'")).length, 2);

  // A failing command is retried a bounded number of times, then reported.
  config.mail = { command: '/bin/false', from: 'ne-pas-repondre@example.invalid' };
  assert.equal((await send(secretary, { ...message, subjectFr: 'Second message' })).statusCode, 200);
  for (let pass = 0; pass < 8; pass++) await dispatchNotices(pool, config);
  await new Promise((done) => setTimeout(done, 200));
  assert.equal((await rows("SELECT 1 FROM communication_delivery WHERE mail_state='failed' AND attempts=5")).length, 2);
  config.mail = undefined;

  // A lost claim must not be sent a second time after the server restarts.
  const interrupted = await send(secretary, { ...message, subjectFr: 'Avis interrompu' });
  assert.equal(interrupted.statusCode, 200);
  const interruptedId = String(interrupted.json().id);
  await pool.execute(`UPDATE communication_delivery SET mail_state='queued',claimed_at=UTC_TIMESTAMP(3)-INTERVAL 10 MINUTE
    WHERE message_id=?`, [interruptedId]);
  config.mail = { command, from: 'ne-pas-repondre@example.invalid' };
  await dispatchNotices(pool, config);
  assert.equal((await rows("SELECT 1 FROM communication_delivery WHERE mail_state='uncertain'")).length, 2);
  assert.equal(await readFile(sink, 'utf8'), mails);

  // A process terminated during submission has an uncertain outcome, not a confirmed failure or delivery.
  const interruptedCommand = command + '.interrupted';
  await writeFile(interruptedCommand, '#!/bin/sh\nkill -TERM $$\n');
  await chmod(interruptedCommand, 0o700);
  const failingMail = { command: interruptedCommand, from: 'ne-pas-repondre@example.invalid' };
  try {
    assert.equal(await deliverWithStatus(failingMail, 'recette@example.invalid', 'Avis fictif', 'Texte'), 'uncertain');
    assert.equal(await deliver(failingMail, 'recette@example.invalid', 'Avis fictif', 'Texte'), false);
    config.mail = failingMail;
    assert.equal((await send(secretary, { ...message, subjectFr: 'Avis incertain' })).statusCode, 200);
    await Promise.all(Array.from({ length: 8 }, () => dispatchNotices(pool, config)));
    await new Promise((done) => setTimeout(done, 200));
    assert.equal((await rows("SELECT 1 FROM communication_delivery WHERE mail_state='uncertain'")).length, 4);
    assert.equal((await rows("SELECT 1 FROM communication_delivery WHERE mail_state='uncertain' AND attempts<>0")).length, 0);
  } finally {
    config.mail = undefined;
    await rm(interruptedCommand, { force: true });
  }
  assert.match((await get('/communication/messages?lang=fr', secretary)).body, /remise incertaine, à vérifier/);
  assert.match((await get('/communication/messages?lang=ar', secretary)).body, /تسليم غير مؤكد/);

  // ED-045: a message prepared for later leaves once, and can be withdrawn before it does.
  const later = { ...message, subjectFr: 'Avis programmé', sendAt: '2099-01-01T10:00' };
  if (!hasFeature((await installedEdition(pool, config)).rights, 'ED-045')) {
    await refused(secretary, later, 'PRO_FEATURE_REQUIRED');
  } else {
    await refused(secretary, { ...later, sendAt: '2000-01-01T10:00' }, 'INVALID_DATE_RANGE');
    const planned = await send(secretary, later);
    assert.equal(planned.statusCode, 200, planned.body);
    const withdrawn = String((await send(secretary, { ...later, subjectFr: 'Avis retiré' })).json().id);
    assert.equal((await send(secretary, { action: 'campaign.cancel', campaignId: withdrawn })).statusCode, 200);
    assert.equal(await runCampaigns(pool, config), 0);
    assert.match((await get('/communication/messages', secretary)).body, /Envois programmés/);
    await pool.query('UPDATE communication_campaign SET send_at=UTC_TIMESTAMP(3)-INTERVAL 1 MINUTE');
    // The running server may take it first; either way it leaves exactly once.
    await runCampaigns(pool, config);
    await new Promise((done) => setTimeout(done, 200));
    assert.equal((await rows("SELECT id FROM communication_message WHERE subject_fr='Avis programmé'")).length, 1);
    assert.equal((await rows("SELECT id FROM communication_message WHERE subject_fr='Avis retiré'")).length, 0);
  }

  // Retention: the chosen date and decision erase older messages only, and the trace stays.
  await pool.query("UPDATE communication_message SET created_at=created_at-INTERVAL 40 DAY WHERE subject_fr='Assemblée fictive'");
  const cut = new Date(Date.now() - 10 * 86_400_000).toISOString().slice(0, 10);
  const erasure = { action: 'message.purge', before: cut, reference: 'Décision fictive de conservation', confirm: 'yes' };
  await refused(stranger, erasure, 'IDENTITY_ACCESS_DENIED');
  await refused(secretary, { ...erasure, before: '2099-01-01' }, 'INVALID_DATE_RANGE');
  await refused(secretary, { ...erasure, confirm: 'no' }, 'INVALID_INPUT');
  assert.equal((await send(secretary, erasure)).statusCode, 200);
  assert.equal((await rows("SELECT id FROM communication_message WHERE subject_fr='Assemblée fictive'")).length, 0);
  assert.equal((await rows("SELECT id FROM communication_message WHERE subject_fr='Second message'")).length, 1);
  assert.doesNotMatch((await get('/notifications', member)).body, /Assemblée fictive/);

  // Business producers have a separate internal contract; there is no API for arbitrary accounts or business text.
  const notice: BusinessNoticeInput = { kind: 'finance.reminder', sourceId: randomUUID(),
    occurrenceKey: 'regle-fictive:2026-12-27', authorAccountId: treasurer.accountId,
    recipientAccountIds: [member.accountId, member.accountId] };
  const enqueue = (input: BusinessNoticeInput) => transaction(pool, async (db) =>
    enqueueBusinessNotice(db, config, await requireMutationContext(db, config), input));
  const denied = (input: BusinessNoticeInput, code: string) =>
    assert.rejects(enqueue(input), (error: unknown) => error instanceof RequestError && error.code === code);
  await refused(secretary, { ...message, audience: 'business', targetId: member.accountId }, 'INVALID_INPUT');
  const businessRows = async () => (await rows("SELECT id FROM communication_message WHERE audience='business'")).length;
  const { rights } = await installedEdition(pool, config);
  if (!hasFeature(rights, 'ED-038')) {
    await denied(notice, 'PRO_FEATURE_REQUIRED');
    assert.equal(await businessRows(), 0);
  } else {
    await denied({ ...notice, authorAccountId: secretary.accountId }, 'IDENTITY_ACCESS_DENIED');
    await denied({ ...notice, occurrenceKey: 'bad key?' }, 'INVALID_INPUT');
    await denied({ ...notice, recipientAccountIds: [randomUUID()] }, 'NO_RECIPIENT');
    await denied({ ...notice, mail: true }, 'INVALID_INPUT');
    assert.equal(await businessRows(), 0);
    config.mail = { command, from: 'ne-pas-repondre@example.invalid' };
    const [firstNotice, replay] = await Promise.all([enqueue(notice), enqueue(notice)]);
    assert.equal(firstNotice.id, replay.id);
    assert.equal(Number(firstNotice.created) + Number(replay.created), 1);
    assert.equal(await businessRows(), 1);
    const [deliveries] = await pool.execute<RowDataPacket[]>(
      'SELECT account_id,mail_state FROM communication_delivery WHERE message_id=?', [firstNotice.id]);
    assert.equal(deliveries.length, 1);
    assert.equal(deliveries[0]!.account_id, member.accountId);
    assert.equal(deliveries[0]!.mail_state, 'none');
    const explicit = await enqueue({ ...notice, occurrenceKey: 'canal-fictif', mail: true });
    const [explicitDeliveries] = await pool.execute<RowDataPacket[]>(
      'SELECT mail_state FROM communication_delivery WHERE message_id=?', [explicit.id]);
    assert.equal(explicitDeliveries[0]!.mail_state, 'queued');
    config.mail = undefined;
    assert.match((await get('/notifications?lang=fr', member)).body, /Information à consulter/);
    assert.match((await get('/notifications?lang=ar', member)).body, /معلومات للاطلاع/);
    assert.doesNotMatch((await get('/notifications', parent)).body, /Information à consulter/);
    assert.doesNotMatch((await get('/communication/messages', secretary)).body, /Information à consulter/);
  }

  // Requests from the public site: only once it is on line, bounded, read and erased by the entitled person.
  const write = (fields: Body) => h.call('/site/contact', 'POST', { name: 'Visiteur fictif', email: 'visiteur@example.invalid',
    subject: 'Question fictive', body: 'Bonjour <b>', consent: 'yes', ...fields });
  assert.equal((await write({})).statusCode, 404);
  assert.equal((await h.call('/api/v1/site/commands', 'POST', { action: 'settings.save', enabled: true }, secretary.cookie)).statusCode, 200);
  assert.equal((await write({ consent: '' })).statusCode, 422);
  assert.equal((await write({ website: 'robot' })).statusCode, 422);
  for (let index = 0; index < 3; index++) assert.equal((await write({})).statusCode, 201);
  assert.equal((await write({})).statusCode, 429);
  assert.equal((await rows('SELECT id FROM contact_request')).length, 3);
  const inboxPage = await get('/communication/messages', secretary);
  assert.match(inboxPage.body, /Bonjour &lt;b&gt;/);
  assert.match(inboxPage.body, /personnes sans compte/);
  const [first] = await rows('SELECT id FROM contact_request');
  await refused(stranger, { action: 'contact.erase', requestId: first!.id }, 'IDENTITY_ACCESS_DENIED');
  assert.equal((await send(secretary, { action: 'contact.handle', requestId: first!.id })).statusCode, 200);
  assert.equal((await send(secretary, { action: 'contact.erase', requestId: first!.id })).statusCode, 200);
  assert.equal((await rows('SELECT id FROM contact_request')).length, 2);

  // ED-004: a person asks about their data, someone responsible for the files answers, and the export covers it.
  const registrar = await user('responsable-donnees', 'people.manage');
  const post = (url: string, who: User, body: Body) => h.call(url, 'POST', body, who.cookie);
  const ask = { kind: 'rectification', details: 'Nom fictif à corriger' };
  assert.equal((await post('/identity/privacy', member, ask)).statusCode, 303);
  assert.match((await post('/identity/privacy', member, ask)).headers.location as string, /REQUEST_STATE_CONFLICT/);
  assert.equal((await get('/identity/privacy/requests', stranger)).statusCode, 403);
  const [asked] = await rows('SELECT id FROM data_request');
  const given = { requestId: asked!.id, outcome: 'accepted', answer: 'Correction fictive faite' };
  assert.match((await post('/identity/privacy/requests', stranger, given)).headers.location as string, /IDENTITY_ACCESS_DENIED/);
  assert.equal((await post('/identity/privacy/requests', registrar, given)).statusCode, 303);
  assert.match((await get('/identity/privacy', member)).body, /Correction fictive faite/);
  assert.doesNotMatch((await get('/identity/privacy', parent)).body, /Nom fictif à corriger/);
  const exported = (await get('/api/v1/identity/me/export', member)).json();
  assert.equal(exported.dataRequests[0].answer, 'Correction fictive faite');
  assert.ok(exported.messages.length > 0);
  assert.equal((await get('/api/v1/identity/me/export', parent)).json().dataRequests.length, 0);

  const address = new URL(config.origin);
  await app.listen({ host: address.hostname, port: Number(address.port) });
  const executablePath = process.env.NASSIJ_TEST_CHROME;
  assert.ok(executablePath, 'NASSIJ_TEST_CHROME est nécessaire pour le parcours navigateur');
  const browser = await chromium.launch({ executablePath, headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 375, height: 780 } });
    const screen = await context.newPage();
    screen.setDefaultTimeout(8000);
    const audit = async (path: string) => {
      await screen.goto(config.origin + path);
      assert.equal(await screen.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, path);
      const report = await new AxeBuilder({ page: screen }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      assert.deepEqual(report.violations.map((entry) => entry.id), [], path);
    };
    for (const lang of ['fr', 'ar']) await audit('/site/contact?lang=' + lang);
    for (const [who, path] of [[member, '/notifications'], [secretary, '/communication/messages']] as const) {
      const [name, value] = who.cookie.split('=');
      await context.clearCookies();
      await context.addCookies([{ name: name!, value: value!, url: config.origin }]);
      for (const lang of ['fr', 'ar']) await audit(path + '?lang=' + lang);
    }

    // ED-006: every page the menu offers to a person holding all mandates, in both languages, on a narrow screen.
    const everything = await user('tous-mandats-ecrans', 'people.manage', 'membership.manage', 'members.read',
      'governance.read', 'governance.manage', 'activities.manage', 'activities.read', 'registration.decide', 'finance.read',
      'finance.record', 'finance.approve', 'site.edit', 'site.publish', 'communication.send');
    const [name, value] = everything.cookie.split('=');
    await context.clearCookies();
    await context.addCookies([{ name: name!, value: value!, url: config.origin }]);
    const menu = (await get('/dashboard', everything)).body;
    const paths = [...new Set([...menu.matchAll(/href="(\/[a-z][a-z/-]*)\?lang=fr"/g)].map((match) => match[1]!))];
    assert.ok(paths.length > 15, paths.join(' '));
    // Recent pages reached from another page rather than from the menu.
    paths.push('/finance/cash', '/assets/usage', '/activities/resources');
    const problems: string[] = [];
    for (const path of paths) {
      for (const lang of ['fr', 'ar']) {
        const response = await screen.goto(config.origin + path + '?lang=' + lang);
        // A page the edition does not include answers with a refusal, which is read like any other page.
        if (response && response.status() >= 500) problems.push(path + ' ' + lang + ' ' + response.status());
        if (!await screen.evaluate(() => document.documentElement.scrollWidth <= innerWidth)) {
          problems.push(path + ' ' + lang + ' débordement');
        }
        // What is folded away is part of the page too.
        await screen.evaluate(() => document.querySelectorAll('details').forEach((item) => { item.open = true; }));
        const report = await new AxeBuilder({ page: screen }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
        for (const violation of report.violations) {
          problems.push(path + ' ' + lang + ' ' + violation.id + ' ' + violation.nodes[0]!.html.slice(0, 160));
        }
      }
    }
    assert.deepEqual(problems, []);
  } finally {
    await browser.close();
    await rm(command, { force: true });
    await rm(sink, { force: true });
  }

  // Without a valid licence nothing more is sent; what was received stays readable.
  await pool.execute('UPDATE installation SET licence_token=? WHERE singleton=1', [expired]);
  await refused(secretary, message, 'LICENCE_MUTATIONS_UNAVAILABLE');
  await denied({ ...notice, occurrenceKey: 'expire' }, 'LICENCE_MUTATIONS_UNAVAILABLE');
  assert.match((await get('/notifications', member)).body, /Second message/);
}

// The link is written directly: the request and approval circuit is covered by the identity tests.
async function familyRequest(pool: Pool, person: string, agent: string, family: string) {
  const id = randomUUID();
  await pool.execute(`INSERT INTO family_request (id,version,person_id,submitted_by,to_family_id,state,reason_ref)
    VALUES (?,1,?,?,?,'applied','RECETTE')`, [id, person, agent, family]);
  return id;
}
