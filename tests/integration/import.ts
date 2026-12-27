// Takeover imports: the dry run reports what a file would meet, is reserved to the role of each domain and writes nothing.
import assert from 'node:assert/strict';
import AxeBuilder from '@axe-core/playwright';
import type { FastifyInstance } from 'fastify';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { chromium } from 'playwright-core';
import type { AssociationConfig } from '../../apps/nassij/src/config.ts';
import { harness } from './identity-consolidation.ts';

export async function importScenarios(app: FastifyInstance, pool: Pool, config: AssociationConfig) {
  const h = harness(app, pool, config);
  const user = async (name: string, ...permissions: string[]) => {
    const account = await h.actor(name);
    for (const permission of permissions) await h.mandate(account.personId, permission);
    return { ...account, cookie: await h.fixtureSession(account.accountId) };
  };
  const secretary = await user('secretaire', 'people.manage', 'activities.manage');
  const treasurer = await user('tresorier', 'finance.record');
  const member = await user('adherent');
  await h.local({ action: 'membership.admit', personId: member.personId, reference: 'RECETTE' }).catch(() => undefined);
  const finance = async (command: object) => {
    const response = await h.call('/api/v1/finance/commands', 'POST', { reference: 'RECETTE', ...command }, treasurer.cookie);
    assert.equal(response.statusCode, 200, response.body);
  };
  await finance({ action: 'account.create', code: '5120', label: 'Banque fictive', kind: 'bank' });
  await finance({ action: 'account.create', code: '1000', label: 'Report fictif', kind: 'other' });
  await finance({ action: 'account.create', code: '4110', label: 'Créances fictives', kind: 'receivable' });

  const upload = (domain: string, content: string, cookie?: string, origin = config.origin) => {
    const boundary = 'recette-import';
    const body = [`--${boundary}`, 'Content-Disposition: form-data; name="output"', '', 'csv', `--${boundary}`,
      'Content-Disposition: form-data; name="file"; filename="a.csv"', 'Content-Type: text/csv', '', content,
      `--${boundary}--`, ''].join('\r\n');
    return app.inject({ url: '/takeover/import/' + domain + '?lang=fr', method: 'POST', payload: body,
      headers: { origin, 'content-type': 'multipart/form-data; boundary=' + boundary, ...(cookie ? { cookie } : {}) } });
  };
  const report = async (domain: string, content: string, cookie: string) => {
    const response = await upload(domain, content, cookie);
    assert.equal(response.statusCode, 200, response.body);
    return response.body.trim().split('\r\n').slice(1);
  };
  const count = async () => {
    const [rows] = await pool.query<(RowDataPacket & { total: number })[]>(
      `SELECT (SELECT COUNT(*) FROM identity_person)+(SELECT COUNT(*) FROM identity_membership)
       +(SELECT COUNT(*) FROM activity_section)+(SELECT COUNT(*) FROM finance_entry)+(SELECT COUNT(*) FROM audit_event) AS total`);
    return rows[0]!.total;
  };
  const before = await count();

  const members = 'Nom et prénom;Date de naissance;Représentant légal;Référence du justificatif\n' +
    'adherent;;;Registre\nsecretaire;;;Registre\n=Nouvel Exemple;14/03/2015;;Registre\nAutre;99/99/2000;;';
  const lines = await report('memberships', members, secretary.cookie);
  assert.match(lines.join('\n'), /"3";"";"À vérifier";"Une fiche ressemble|"2";"";"À corriger";"Déjà enregistré/);
  assert.ok(lines.some((line) => line.startsWith('"4"') && line.includes('mineure')), lines.join('\n'));
  assert.ok(lines.some((line) => line.startsWith('"5"') && line.includes('Date illisible')), lines.join('\n'));

  const balances = await report('opening-balances',
    'Numéro de compte;Débit (DZD);Crédit (DZD);Référence du justificatif\n5120;100;;Relevé\n4110;100;;x\n9999;;1;x\n1000;;;x',
    treasurer.cookie);
  for (const [line, text] of [['3', 'nature de ce compte'], ['4', 'absent du plan'], ['5', 'un débit ou un crédit']]) {
    assert.ok(balances.some((entry) => entry.startsWith(`"${line}"`) && entry.includes(text!)), balances.join('\n'));
  }
  assert.ok(!balances.some((entry) => entry.startsWith('"2"')), balances.join('\n'));
  assert.match((await report('receivables',
    'Nom et prénom;Libellé;Reste dû (DZD);Échéance d’origine;Référence du justificatif\nInconnu;Cotisation;10;01/01/2025;x',
    treasurer.cookie))[0]!, /Aucune fiche/);

  // Each domain belongs to its role, and nothing is accepted from elsewhere or without a session.
  assert.equal((await upload('opening-balances', members, secretary.cookie)).statusCode, 403);
  assert.equal((await upload('memberships', members, treasurer.cookie)).statusCode, 403);
  assert.equal((await upload('memberships', members, member.cookie)).statusCode, 403);
  assert.equal((await upload('memberships', members)).statusCode, 401);
  assert.equal((await upload('memberships', members, secretary.cookie, 'http://ailleurs.invalid')).statusCode, 403);
  assert.equal((await upload('memberships', 'Colonne\n', secretary.cookie)).statusCode, 200);
  assert.equal((await upload('memberships', 'Nom et prénom;Référence du justificatif\n', secretary.cookie)).statusCode, 422);
  assert.equal(await count(), before);

  const template = await h.call('/takeover/import/budgets/template.csv?lang=ar', 'GET', undefined, treasurer.cookie);
  assert.match(template.body, /مرجع الإثبات/);

  await app.listen({ host: '127.0.0.1', port: Number(new URL(config.origin).port) });
  const browser = await chromium.launch({ executablePath: process.env.NASSIJ_TEST_CHROME, headless: true });
  try {
    for (const lang of ['fr', 'ar']) {
      const context = await browser.newContext({ viewport: { width: 360, height: 800 } });
      const [name, value] = secretary.cookie.split('=');
      await context.addCookies([{ name: name!, value: value!, url: config.origin }]);
      const tab = await context.newPage();
      await tab.goto(config.origin + '/takeover/import?lang=' + lang);
      assert.equal(await tab.locator('input[type=file]').count(), 3);
      const card = tab.locator('section', { has: tab.locator('form[action^="/takeover/import/memberships"]') });
      await card.locator('input[type=file]').setInputFiles({ name: 'a.csv', mimeType: 'text/csv', buffer: Buffer.from(members) });
      await card.locator('button:not([name])').click();
      await tab.locator('table').waitFor();
      assert.ok(await tab.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
      assert.deepEqual((await new AxeBuilder({ page: tab }).analyze()).violations.map((entry) => entry.id), []);
      if (process.env.NASSIJ_SHOTS) await tab.screenshot({ path: `${process.env.NASSIJ_SHOTS}/import-${lang}.png`, fullPage: true });
      await context.close();
    }
  } finally {
    await browser.close();
  }
}
