// ED-016: beneficial owner register on fictive data — rights, criteria, versions, private evidence, deadlines, and
// reading once the licence has expired.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import type { FastifyInstance } from 'fastify';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { chromium } from 'playwright-core';
import type { AssociationConfig } from '../../apps/nassij/src/config.ts';
import { civilToday } from '../../apps/nassij/src/profile.ts';
import { harness } from './identity-consolidation.ts';

type Body = Record<string, unknown>;

export async function beneficiaryScenarios(app: FastifyInstance, pool: Pool, config: AssociationConfig, expired: string) {
  config.ninKeys = { active: 'k1', keys: new Map([['k1', randomBytes(32)]]) };
  const h = harness(app, pool, config);
  const manager = await h.actor('registre');
  await h.mandate(manager.personId, 'governance.manage');
  const cookie = await h.fixtureSession(manager.accountId);
  const outsider = await h.actor('simple-membre');
  const other = await h.fixtureSession(outsider.accountId);
  const today = civilToday();
  const url = '/api/v1/governance/beneficiaries';
  const send = (command: Body, who: string = cookie) =>
    h.call(url + '/commands', 'POST',
      /filed|confirm/.test(String(command.action)) ? command : { reference: 'RECETTE-BE', ...command }, who);
  const refused = async (command: Body, error: string) =>
    assert.equal((await send(command)).json().error, error, JSON.stringify(command));
  const register = async () => {
    const response = await h.call(url, 'GET', undefined, cookie);
    assert.equal(response.statusCode, 200, response.body);
    return response.json() as {
      entries: { id: string; sequence: number; kind: string }[];
      declarations: { id: string; kind: string; filedOn: string | null; dueOn: string }[];
    };
  };
  const record = {
    action: 'beneficial.record', personId: manager.personId, criterion: 'control', controlDetail: 'Contrôle fictif des décisions',
    becameOn: today, reason: 'Motif fictif de la décision humaine', trigger: 'initial', triggerOn: today,
    surname: 'Essai', givenName: 'Fictif', birthDate: '1980-01-01', birthPlace: 'Ville fictive', nationality: 'Algérienne',
    address: 'Adresse fictive', nin: '109800000000000001', idKind: 'nic', idNumber: 'FICTIF-1', idIssuedOn: '2020-01-01',
    idIssuedAt: 'Lieu fictif', idExpiresOn: '2030-01-01',
  };

  assert.equal((await h.call(url, 'GET')).statusCode, 401);
  assert.equal((await h.call(url, 'GET', undefined, other)).statusCode, 403);
  assert.equal((await send(record, other)).statusCode, 403);
  await refused({ ...record, criterion: 'holding', sharePercent: 10 }, 'BENEFICIARY_SHARE_REQUIRED');
  await refused({ ...record, reason: 'court' }, 'INVALID_INPUT');
  await refused({ action: 'beneficial.confirm', year: Number(today.slice(0, 4)), filedOn: today, filingRef: 'X' },
    'BENEFICIARY_REQUIRED');

  assert.equal((await send(record)).statusCode, 200);
  await refused({ ...record, personId: outsider.personId, criterion: 'representative' }, 'BENEFICIARY_CRITERION_ORDER');
  // A correction adds a version and keeps the first one; particulars are sealed in the database.
  assert.equal((await send({ ...record, address: 'Nouvelle adresse fictive', trigger: 'change' })).statusCode, 200);
  let data = await register();
  assert.deepEqual(data.entries.map((entry) => [entry.sequence, entry.kind]), [[1, 'identified'], [2, 'updated']]);
  const [stored] = await pool.query<(RowDataPacket & { sealed: Buffer })[]>('SELECT sealed FROM beneficial_entry');
  assert.equal(stored.some((row) => row.sealed.toString('utf8').includes('Nouvelle adresse')), false);
  const first = data.declarations[0]!;
  assert.equal(first.dueOn, new Date(Date.parse(today) + 30 * 86_400_000).toISOString().slice(0, 10));

  // The evidence is private: the register keeper reads it, nobody else.
  const boundary = 'recette-be';
  const upload = await app.inject({
    method: 'POST', url: '/governance/beneficiaries/pieces/' + data.entries[1]!.id, remoteAddress: '192.0.2.9',
    headers: { origin: config.origin, cookie, 'content-type': 'multipart/form-data; boundary=' + boundary },
    payload: `--${boundary}\r\ncontent-disposition: form-data; name="label"\r\n\r\nPièce fictive\r\n` +
      `--${boundary}\r\ncontent-disposition: form-data; name="file"; filename="piece.pdf"\r\n` +
      `content-type: application/pdf\r\n\r\n%PDF-1.4 piece fictive\r\n--${boundary}--\r\n`,
  });
  assert.equal(upload.statusCode, 303, upload.body);
  assert.equal(String(upload.headers.location).includes('error'), false, String(upload.headers.location));
  const [pieces] = await pool.query<(RowDataPacket & { file_id: string })[]>('SELECT file_id FROM beneficial_piece');
  const fileUrl = '/archives/files/' + pieces[0]!.file_id;
  assert.equal((await h.call(fileUrl, 'GET', undefined, cookie)).statusCode, 200);
  assert.equal((await h.call(fileUrl, 'GET', undefined, other)).statusCode, 403);

  const dossier = await h.call('/governance/beneficiaries/dossier?lang=fr&declaration=' + first.id, 'GET', undefined, cookie);
  assert.match(dossier.body, /associations et organisations à but non lucratif/);
  assert.match(dossier.body, /109800000000000001/);
  const agenda = await h.call('/api/v1/governance/agenda', 'GET', undefined, cookie);
  const due = (agenda.json() as { items: { kind: string; state: string }[] }).items.filter((item) => item.kind === 'beneficial');
  assert.equal(due.length, 3, 'two declarations and the yearly confirmation');

  assert.equal((await send({ action: 'beneficial.filed', declarationId: first.id, filedOn: today, filingRef: 'ACCUSE-1' })).statusCode, 200);
  await refused({ action: 'beneficial.filed', declarationId: first.id, filedOn: today, filingRef: 'ACCUSE-2' },
    'REQUEST_STATE_CONFLICT');
  const year = Number(today.slice(0, 4));
  assert.equal((await send({ action: 'beneficial.confirm', year, filedOn: today, filingRef: 'CONF-1' })).statusCode, 200);
  await refused({ action: 'beneficial.confirm', year, filedOn: today, filingRef: 'CONF-2' }, 'REQUEST_STATE_CONFLICT');
  assert.equal((await send({
    action: 'beneficial.cease', personId: manager.personId, ceasedOn: today, reason: 'Fin fictive du contrôle exercé',
  })).statusCode, 200);

  const browser = await chromium.launch({ executablePath: process.env.NASSIJ_TEST_CHROME });
  try {
    for (const [lang, width] of [['fr', 1280], ['ar', 390]] as const) {
      const context = await browser.newContext({ viewport: { width, height: 900 } });
      const [name, value] = cookie.split('=');
      await context.addCookies([{ name: name!, value: value!, url: config.origin }]);
      const page = await context.newPage();
      await app.listen({ host: '127.0.0.1', port: Number(new URL(config.origin).port) }).catch(() => undefined);
      await page.goto(config.origin + '/governance/beneficiaries?lang=' + lang);
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
      assert.deepEqual(results.violations.map((item) => item.id), [], lang);
      await context.close();
    }
  } finally {
    await browser.close();
  }

  const [reads] = await pool.query<(RowDataPacket & { total: number })[]>(
    `SELECT COUNT(*) AS total FROM identity_event WHERE action='beneficial.read'`);
  assert.ok(Number(reads[0]!.total) > 0, 'every reading is journalled');

  // Expired licence: the register stays readable with the same rights, nothing new is written.
  await pool.execute('UPDATE installation SET licence_token=? WHERE singleton=1', [expired]);
  data = await register();
  assert.equal(data.entries.length, 3);
  assert.equal((await h.call(url, 'GET', undefined, other)).statusCode, 403);
  assert.notEqual((await send(record)).statusCode, 200);
}
