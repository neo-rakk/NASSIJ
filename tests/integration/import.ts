// Takeover imports: the dry run reports what a file would meet, is reserved to the role of each domain and writes nothing.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import type { FastifyInstance } from 'fastify';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { chromium } from 'playwright-core';
import type { AssociationConfig } from '../../apps/nassij/src/config.ts';
import { civilToday } from '../../apps/nassij/src/profile.ts';
import { operateTakeover } from '../../apps/nassij/src/takeover/commands.ts';
import { harness } from './identity-consolidation.ts';

export async function importScenarios(app: FastifyInstance, pool: Pool, config: AssociationConfig, club: boolean, freeLicence?: string) {
  const h = harness(app, pool, config);
  const user = async (name: string, ...permissions: string[]) => {
    const account = await h.actor(name);
    for (const permission of permissions) await h.mandate(account.personId, permission);
    return { ...account, cookie: await h.fixtureSession(account.accountId) };
  };
  const secretary = await user('secretaire', 'people.manage', 'membership.manage', 'activities.manage', 'governance.manage', 'family.manage');
  const treasurer = await user('tresorier', 'finance.record');
  const president = await user('president', 'finance.approve', 'archives.read');
  const member = await user('adherent');
  await h.local({ action: 'membership.admit', personId: member.personId, reference: 'RECETTE' }).catch(() => undefined);
  const finance = async (command: object, cookie = treasurer.cookie) => {
    const response = await h.call('/api/v1/finance/commands', 'POST', { reference: 'RECETTE', ...command }, cookie);
    assert.equal(response.statusCode, 200, response.body);
  };
  await finance({ action: 'account.create', code: '5120', label: 'Banque fictive', kind: 'bank' });
  await finance({ action: 'account.create', code: '1000', label: 'Report fictif', kind: 'other' });
  await finance({ action: 'account.create', code: '4110', label: 'Créances fictives', kind: 'receivable' });

  const send = (path: string, fields: Record<string, string>, content: string, cookie?: string, origin = config.origin) => {
    const boundary = 'recette-import';
    const body = [...Object.entries(fields).flatMap(([name, value]) =>
      [`--${boundary}`, `Content-Disposition: form-data; name="${name}"`, '', value]), `--${boundary}`,
    'Content-Disposition: form-data; name="file"; filename="a.csv"', 'Content-Type: text/csv', '', content,
    `--${boundary}--`, ''].join('\r\n');
    // Uploads are limited per address: each role works from its own.
    return app.inject({ url: '/takeover/import/' + path + '?lang=fr', method: 'POST', payload: body,
      remoteAddress: cookie === treasurer.cookie ? '127.0.0.2' : '127.0.0.3',
      headers: { origin, 'content-type': 'multipart/form-data; boundary=' + boundary, ...(cookie ? { cookie } : {}) } });
  };
  const upload = (domain: string, content: string, cookie?: string, origin?: string) =>
    send(domain, { output: 'csv' }, content, cookie, origin);
  const record = (domain: string, content: string, cookie: string, fields: Record<string, string> = {}) =>
    send(domain + '/record', { digest: createHash('sha256').update(content).digest('hex'), provenance: 'register', ...fields },
      content, cookie);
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

  const members = 'Nom et prénom;Date de naissance;Adhérent depuis le;Représentant légal;Référence du justificatif\n' +
    'adherent;;;;Registre\nsecretaire;;;;Registre\n=Nouvel Exemple;14/03/2015;01/09/2023;;Registre\nAutre;99/99/2000;;;';
  const lines = await report('memberships', members, secretary.cookie);
  // An association already admitted this person; in a club the unpaid contribution left the record without membership.
  assert.match(lines.join('\n'), /"2";"";("À corriger";"Déjà enregistré|"À vérifier";"Une fiche porte)/);
  assert.ok(lines.some((line) => line.startsWith('"3"') && line.includes('vous concerne')), lines.join('\n'));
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
  await recording({ app, pool, config, record, finance, approve: president.cookie, secretary: secretary.cookie,
    treasurer: treasurer.cookie, call: h.call, club, freeLicence, send });

  const browser = await chromium.launch({ executablePath: process.env.NASSIJ_TEST_CHROME, headless: true });
  try {
    for (const lang of ['fr', 'ar']) {
      const context = await browser.newContext({ viewport: { width: 360, height: 800 } });
      const [name, value] = secretary.cookie.split('=');
      await context.addCookies([{ name: name!, value: value!, url: config.origin }]);
      const tab = await context.newPage();
      await tab.goto(config.origin + '/takeover/import?lang=' + lang);
      assert.equal(await tab.locator('input[type=file]').count(), 8);
      for (const domain of ['memberships', 'sections', 'activities', 'grades', 'qualifications', 'documents', 'obligations', 'families']) {
        assert.equal(await tab.locator(`form[action^="/takeover/import/${domain}"] input[type=file]`).count(), 1, domain);
      }
      const card = tab.locator('section', { has: tab.locator('form[action^="/takeover/import/memberships"]') });
      await card.locator('input[type=file]').setInputFiles({ name: 'a.csv', mimeType: 'text/csv', buffer: Buffer.from(members) });
      await card.locator('button:not([name])').click();
      await tab.locator('table').waitFor();
      assert.ok(await tab.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
      assert.deepEqual((await new AxeBuilder({ page: tab }).analyze()).violations.map((entry) => entry.id), []);
      if (process.env.NASSIJ_SHOTS) await tab.screenshot({ path: `${process.env.NASSIJ_SHOTS}/import-${lang}.png`, fullPage: true });
      await tab.goto(config.origin + '/archives?lang=' + lang);
      assert.ok(await tab.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
      assert.deepEqual((await new AxeBuilder({ page: tab }).analyze()).violations.map((entry) => entry.id), []);
      // The inventory, with its forms opened, on the same small screen.
      const [token, id] = treasurer.cookie.split('=');
      await context.clearCookies();
      await context.addCookies([{ name: token!, value: id!, url: config.origin }]);
      await tab.goto(config.origin + '/assets?lang=' + lang);
      await tab.locator('details').evaluateAll((all) => all.forEach((entry) => entry.setAttribute('open', '')));
      assert.ok(await tab.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
      assert.deepEqual((await new AxeBuilder({ page: tab }).analyze()).violations.map((entry) => entry.id), []);
      if (process.env.NASSIJ_SHOTS) await tab.screenshot({ path: `${process.env.NASSIJ_SHOTS}/assets-${lang}.png`, fullPage: true });
      const [assets] = await pool.query<RowDataPacket[]>('SELECT id FROM asset LIMIT 1');
      await tab.goto(config.origin + '/assets/operations/' + assets[0]!.id + '?lang=' + lang);
      assert.ok(await tab.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
      assert.deepEqual((await new AxeBuilder({ page: tab }).analyze()).violations.map((entry) => entry.id), []);
      await context.close();
    }
  } finally {
    await browser.close();
  }
}

type Recorded = {
  app: FastifyInstance; pool: Pool; config: AssociationConfig; club: boolean; freeLicence?: string | undefined; approve: string; secretary: string; treasurer: string;
  record(domain: string, content: string, cookie: string, fields?: Record<string, string>): Promise<{ statusCode: number; body: string }>;
  send(path:string,fields:Record<string,string>,content:string,cookie?:string):Promise<{statusCode:number;body:string}>;
  finance(command: object, cookie?: string): Promise<void>;
  call(url: string, method: 'GET' | 'POST', payload?: object, cookie?: string): Promise<{ statusCode: number; body: string }>;
};

// An organisation already at work, installed in the middle of a term and of a financial year.
async function recording({ app, pool, config, club, freeLicence, record, finance, approve, secretary, treasurer, call, send }: Recorded) {
  const rows = async (sql: string) => (await pool.query<RowDataPacket[]>(sql))[0];
  const done = async (domain: string, content: string, cookie: string, fields?: Record<string, string>) => {
    const response = await record(domain, content, cookie, fields);
    assert.equal(response.statusCode, 200, response.body);
  };
  const refused = async (domain: string, content: string, cookie: string, status: number, text: RegExp,
    fields?: Record<string, string>) => {
    const response = await record(domain, content, cookie, fields);
    assert.equal(response.statusCode, status, response.body);
    assert.match(response.body, text);
  };
  const today = civilToday();
  const year = today.slice(0, 4);
  const roster = 'Nom et prénom;Date de naissance;Adhérent depuis le;Représentant légal;Référence du justificatif\n' +
    'Nadia Reprise;02/02/1990;01/09/2020;;Registre 1\nYanis Reprise;14/03/2015;01/09/2023;Nadia Reprise;Registre 2\n' +
    'Karim Contact;;;;Registre 3';
  await refused('memberships', roster, secretary, 409, /organisation existante/);
  await operateTakeover(pool, config, { action: 'takeover.declare', operatingFrom: today, reference: 'PV-RECETTE' },
    { channel: 'local', evidence: 'RECETTE-OPERATEUR' });
  // Once the memberships are closed, nobody is admitted without payment by dating them back.
  const local = { channel: 'local', evidence: 'RECETTE-OPERATEUR' } as const;
  const close = (state: string) =>
    operateTakeover(pool, config, { action: 'takeover.domain', domain: 'memberships', state, reference: 'PV' }, local);
  const persons = async () => (await rows('SELECT id FROM identity_person')).length;
  const known = await persons();
  for (const state of ['not-applicable', 'complete']) {
    await close(state);
    await refused('memberships', roster, secretary, 409, /reprise des adhésions est close/);
  }
  assert.equal(await persons(), known);
  await close('in-progress');
  await done('memberships', roster, secretary);
  const members = await rows(`SELECT p.name,m.effective_from,m.receivable_id FROM identity_membership m
    JOIN identity_person p ON p.id=m.person_id WHERE p.name LIKE '% Reprise' ORDER BY p.name`);
  assert.deepEqual(members.map((row) => [row.name, String(row.effective_from).slice(0, 10), row.receivable_id]),
    [['Nadia Reprise', '2020-09-01', null], ['Yanis Reprise', '2023-09-01', null]]);
  assert.equal((await rows('SELECT id FROM finance_entry')).length, 0);
  // Everything stays declared; the same file is not taken twice.
  assert.equal((await rows("SELECT id FROM takeover_record WHERE status<>'declared'")).length, 0);
  assert.equal((await rows("SELECT id FROM takeover_record WHERE domain IN ('members','memberships')")).length, 5);
  await refused('memberships', roster, secretary, 409, /lignes à corriger/);
  await refused('memberships', roster + ' modifié', secretary, 409, /pas celui qui a été vérifié/,
    { digest: createHash('sha256').update(roster).digest('hex') });

  const groups = 'Section;Discipline;Groupe;Saison;Référence du justificatif\n' +
    'Natation;Natation;Poussins;2026-2027;PV 4\nNatation;;Benjamins;2026-2027;PV 4';
  await done('sections', groups, secretary);
  assert.equal((await rows('SELECT id FROM activity_group')).length, 2);
  const grades = 'Nom et prénom;Discipline;Grade;Obtenu le;Délivré par;Référence du justificatif\n' +
    'Nadia Reprise;Natation;Niveau 2;20/06/2024;Jury fictif;Diplôme 5';
  if (club) await done('grades', grades, secretary);
  else await refused('grades', grades, secretary, 409, /role="alert"/);

  const skills = 'Nom et prénom;Nature (catégorie/niveau/condition);Qualification;Valable jusqu’au;Référence du justificatif\n';
  await refused('qualifications', skills + 'Nadia Reprise;autre;Arbitre;;Diplôme 9', secretary, 409, /à corriger/);
  await refused('qualifications', skills + 'Nadia Reprise;niveau;Arbitre;01/01/2020;Diplôme 9', secretary, 409, /à corriger/);
  await done('qualifications', skills + 'Nadia Reprise;Niveau;Arbitre fictif;31/12/2099;Diplôme 9', secretary);
  assert.deepEqual((await rows('SELECT kind,label FROM activity_qualification')).map((row) => [row.kind, row.label]),
    [['level', 'Arbitre fictif']]);
  assert.equal((await rows("SELECT id FROM takeover_record WHERE domain='grades' AND subject_type='qualification'")).length, 1);

  const goods = 'Désignation;Catégorie;Quantité;État (bon/usé/dégradé/non constaté);Référence du justificatif\n';
  await refused('assets', goods + 'Tatami fictif;Sport;zéro;neuf;Inventaire 10', treasurer, 409, /à corriger/);
  const mapPath='/takeover/import/assets/mappings';
  const mapForm={action:'mapping.create',label:'Tableur fictif','source.label':'Description','source.category':'Famille',
    'source.quantity':'Nombre','source.reference':'Preuve',reference:'RECETTE-MAP'};
  assert.equal((await call(mapPath,'POST',mapForm,secretary)).statusCode,403);
  if(club||freeLicence){
    assert.equal((await call(mapPath,'POST',mapForm,treasurer)).statusCode,303);
    const [saved]=await rows('SELECT id FROM takeover_import_mapping WHERE archived_at IS NULL');
    assert.ok(saved);
    const content='Description;Famille;Nombre;Preuve\nTatami fictif;Sport;12;Inventaire 10';
    const preview=await send('assets',{mappingId:String(saved!.id)},content,treasurer);
    assert.equal(preview.statusCode,200,preview.body);
    const digest=/name="digest" value="([a-f0-9]{64})"/.exec(preview.body)?.[1];
    assert.ok(digest,preview.body);
    assert.equal((await rows('SELECT id FROM asset')).length,0);
    assert.equal((await record('assets',content,treasurer,{digest:digest!})).statusCode,409);
    assert.equal((await record('assets',content+' modifié',treasurer,{digest:digest!,mappingId:String(saved!.id)})).statusCode,409);
    const invalid=await send('assets',{mappingId:String(saved!.id)},'Description;Description;Famille;Nombre;Preuve\nA;B;Sport;1;RECETTE',treasurer);
    assert.equal(invalid.statusCode,422);
    const recorded=await record('assets',content,treasurer,{digest:digest!,mappingId:String(saved!.id)});
    assert.equal(recorded.statusCode,200,recorded.body);
    assert.equal((await call(mapPath,'POST',{action:'mapping.archive',mappingId:String(saved!.id),reference:'RECETTE'},treasurer)).statusCode,303);
    assert.equal((await send('assets',{mappingId:String(saved!.id)},content,treasurer)).statusCode,404);
    // Saved mappings are read page by page.
    for(let n=0;n<55;n++)await pool.execute(`INSERT INTO takeover_import_mapping(id,organisation_id,domain,label,columns_json,reference,account_id)
      SELECT UUID(),organisation_id,domain,?,columns_json,reference,account_id FROM takeover_import_mapping WHERE id=?`,
      ['Correspondance '+n,String(saved!.id)]);
    assert.match((await call(mapPath,'GET',undefined,treasurer)).body,/page=2/);
    assert.match((await call(mapPath+'?page=2','GET',undefined,treasurer)).body,/page=1/);
    assert.match((await call(mapPath+'?lang=ar','GET',undefined,treasurer)).body,/مطابقات الأعمدة/);
  }else{
    assert.equal((await call(mapPath,'POST',mapForm,treasurer)).statusCode,303);
    assert.equal((await rows('SELECT id FROM takeover_import_mapping')).length,0);
    await done('assets', goods + 'Tatami fictif;Sport;12;;Inventaire 10', treasurer);
  }
  const [asset] = await rows('SELECT id,state,acquired_on,acquisition_value FROM asset');
  assert.deepEqual([asset!.state, asset!.acquired_on, asset!.acquisition_value], ['unknown', null, null]);
  // Declared until verified: it cannot leave the inventory before.
  const assets = async (command: object, cookie: string) =>
    call('/api/v1/assets/commands', 'POST', { reference: 'RECETTE', ...command }, cookie);
  const exit = { action: 'asset.withdraw', assetId: asset!.id, withdrawnOn: today, note: 'Recette' };
  assert.equal((await assets(exit, treasurer)).statusCode, 403);
  assert.match((await assets(exit, approve)).body, /TAKEOVER_INCOMPLETE/);
  assert.equal((await assets({ action: 'asset.update', assetId: asset!.id, state: 'good', location: 'Salle fictive' },
    treasurer)).statusCode, 200);
  const [assetEntry] = await rows(`SELECT id FROM takeover_record WHERE domain='assets'`);
  await operateTakeover(pool, config, { action: 'takeover.verify', recordId: assetEntry!.id, verdict: 'verified', reference: 'PV' },
    { channel: 'local', evidence: 'RECETTE-OPERATEUR' });
  const [borrower] = await rows("SELECT id FROM identity_person WHERE name='Nadia Reprise'");
  const uses = (command:object,cookie=treasurer) => call('/api/v1/assets/operations','POST',
    {reference:'RECETTE', assetId:asset!.id, ...command},cookie);
  const loan = {action:'use.open',operationId:randomUUID(),kind:'loan',borrowerId:borrower!.id,quantity:8,purpose:'Prêt fictif'};
  assert.equal((await uses(loan,secretary)).statusCode,403);
  const desk = '/api/v1/assets/'+asset!.id+'/operations';
  assert.equal((await call(desk,'GET',undefined,secretary)).statusCode,403);
  assert.equal((await call(desk,'GET',undefined,approve)).statusCode,200);
  if (club || freeLicence) {
    const tomorrow=new Date(Date.parse(today+'T00:00:00Z')+86_400_000).toISOString().slice(0,10);
    const reservation={action:'reservation.open',operationId:randomUUID(),borrowerId:borrower!.id,quantity:2,startsOn:today,dueOn:today,purpose:'Réservation fictive'};
    const future={...reservation,operationId:randomUUID(),startsOn:tomorrow,dueOn:tomorrow};
    assert.equal((await uses(future)).statusCode,200);
    assert.match((await assets(exit,approve)).body,/ASSET_IN_USE/);
    assert.match((await uses({action:'reservation.cancel',operationId:randomUUID(),reservationId:future.operationId,quantity:3})).body,/ASSET_RETURN_EXCEEDS/);
    assert.equal((await uses({action:'reservation.fulfill',operationId:randomUUID(),reservationId:future.operationId,quantity:1})).statusCode,409);
    assert.equal((await uses({action:'reservation.cancel',operationId:randomUUID(),reservationId:future.operationId,quantity:2})).statusCode,200);
    assert.equal((await uses(reservation)).statusCode,200);
    assert.match((await uses({action:'reservation.fulfill',operationId:randomUUID(),reservationId:reservation.operationId,quantity:3})).body,/ASSET_RETURN_EXCEEDS/);
    assert.equal(JSON.parse((await call(desk,'GET',undefined,treasurer)).body).stock.reserved,2);
    assert.match((await uses({...loan,operationId:randomUUID(),quantity:11})).body,/ASSET_QUANTITY_UNAVAILABLE/);
    assert.equal((await uses({action:'reservation.fulfill',operationId:randomUUID(),reservationId:reservation.operationId,quantity:1})).statusCode,200);
    const [converted]=await rows('SELECT id FROM asset_use WHERE kind=\'loan\'');
    assert.equal((await uses({action:'use.return',operationId:randomUUID(),useId:converted!.id,quantity:1,state:'good'})).statusCode,200);
    assert.equal((await uses({action:'reservation.cancel',operationId:randomUUID(),reservationId:reservation.operationId,quantity:1})).statusCode,200);
    const history=JSON.parse((await call(desk,'GET',undefined,treasurer)).body);
    assert.equal(history.stock.reserved,0);
    assert.equal(history.reservationEvents.filter((e:{reservation_id:string})=>e.reservation_id===reservation.operationId).length,2);
    assert.equal((await uses(loan)).statusCode,200);
    assert.match((await uses(loan)).body,/REQUEST_STATE_CONFLICT/);
    const maintenance={action:'use.open',operationId:randomUUID(),kind:'maintenance',quantity:4,purpose:'Entretien fictif'};
    const outcomes=await Promise.all([uses(maintenance),uses({...maintenance,operationId:randomUUID()})]);
    assert.deepEqual(outcomes.map(x=>x.statusCode).sort(),[200,409]);
    const allocated=await rows('SELECT id,kind,remaining FROM asset_use');
    const maintenanceId=allocated.find(x=>x.kind==='maintenance')!.id;
    assert.equal(allocated.reduce((sum,x)=>sum+Number(x.remaining),0),12);
    assert.match((await uses({...maintenance,operationId:randomUUID()})).body,/ASSET_QUANTITY_UNAVAILABLE/);
    assert.match((await assets(exit,approve)).body,/ASSET_IN_USE/);
    const partial={action:'use.return',operationId:randomUUID(),useId:loan.operationId,quantity:3,state:'good'};
    assert.equal((await uses(partial)).statusCode,200);
    assert.match((await uses(partial)).body,/REQUEST_STATE_CONFLICT/);
    assert.match((await uses({...partial,operationId:randomUUID(),quantity:6})).body,/ASSET_RETURN_EXCEEDS/);
    const report=JSON.parse((await call(desk,'GET',undefined,treasurer)).body);
    assert.equal(report.available,3);
    assert.equal(report.returns.length,2);
    const page=await call('/assets/operations/'+asset!.id+'?lang=ar','GET',undefined,treasurer);
    assert.equal(page.statusCode,200);
    assert.match(page.body,/الإعارة والصيانة/);
    const historicalHold={...reservation,operationId:randomUUID(),startsOn:tomorrow,dueOn:tomorrow,quantity:1};
    assert.equal((await uses(historicalHold)).statusCode,200);
    const usage = await call('/assets/usage', 'GET', undefined, treasurer);
    const usageFile = await call('/assets/usage.csv', 'GET', undefined, treasurer);
    assert.equal((await call('/assets/usage', 'GET', undefined, secretary)).statusCode, 403);
    assert.equal(usage.statusCode, 200, usage.body);
    assert.match(usage.body, /Calendrier des sorties et retours/);
    assert.match(usageFile.body, /"Unités prêtées"/);
    const damaged={...partial,operationId:randomUUID(),quantity:5,state:'damaged'};
    if (freeLicence) {
      await pool.query('UPDATE installation SET licence_token=?',[freeLicence]);
      assert.match((await uses({...reservation,operationId:randomUUID()})).body,/PRO_FEATURE_REQUIRED/);
      assert.match((await call('/assets/usage','GET',undefined,treasurer)).body,/PRO_FEATURE_REQUIRED/);
    }
    assert.equal((await uses(damaged)).statusCode,200);
    const quarantine=JSON.parse((await call(desk,'GET',undefined,treasurer)).body);
    assert.equal(quarantine.available,2);
    assert.deepEqual(quarantine.stock,{total:12,available:2,loaned:0,maintenance:4,reserved:1,unusable:5,withdrawn:false});
    assert.match((await uses({...maintenance,operationId:randomUUID()})).body,freeLicence?/PRO_FEATURE_REQUIRED/:/ASSET_QUANTITY_UNAVAILABLE/);
    assert.equal((await uses({...partial,operationId:randomUUID(),useId:damaged.operationId,quantity:5,state:'unknown'})).statusCode,422);
    assert.equal((await uses({...partial,operationId:randomUUID(),useId:damaged.operationId,quantity:5})).statusCode,200);
    assert.equal((await uses({action:'reservation.cancel',operationId:randomUUID(),reservationId:historicalHold.operationId,quantity:1})).statusCode,200);
    assert.equal((await uses({...partial,operationId:randomUUID(),useId:maintenanceId,quantity:4})).statusCode,200);
    assert.equal((await rows('SELECT id FROM asset_use_return')).length,5);
    assert.equal(JSON.parse((await call(desk,'GET',undefined,approve)).body).available,12);
    const archive=await call('/api/v1/identity/archive','POST',{},approve);
    assert.equal(archive.statusCode,200,archive.body);
    const exported=JSON.parse(archive.body).activities;
    assert.equal(exported.asset_reservation.length,3);
    assert.equal(exported.asset_reservation_event.length,4);
    assert.equal(exported.asset_use_return.length,5);
  } else {
    assert.match((await uses(loan)).body,/PRO_FEATURE_REQUIRED/);
    assert.match((await uses({action:'reservation.open',operationId:randomUUID(),borrowerId:borrower!.id,quantity:1,startsOn:today,dueOn:today,purpose:'Réservation fictive'})).body,/PRO_FEATURE_REQUIRED/);
    assert.equal((await rows('SELECT id FROM asset_use')).length,0);
    assert.equal(JSON.parse((await call(desk,'GET',undefined,treasurer)).body).canOpen,false);
  }
  assert.equal((await assets(exit, approve)).statusCode, 200);
  assert.equal((await rows('SELECT id FROM asset_event')).length, 3);
  assert.match((await call('/assets?lang=ar', 'GET', undefined, approve)).body, /Tatami fictif/);

  const papers = 'Nature (statuts/agrément/procès-verbal/courrier/convention/comptable/registre/autre);Intitulé;Date du document;Lieu de conservation;Référence du justificatif\n';
  await refused('documents', papers + 'tract;PV fictif;;Armoire;Bordereau 11', secretary, 409, /à corriger/);
  await done('documents', papers + 'Procès-verbal;PV fictif;;Armoire fictive;Bordereau 11', secretary);
  const [paper] = await rows('SELECT id,kind,document_date FROM archive_document');
  assert.deepEqual([paper!.kind, paper!.document_date], ['minutes', null]);
  const move = { action: 'archive.move', documentId: paper!.id, location: 'Coffre fictif', reference: 'RECETTE' };
  assert.equal((await call('/api/v1/archives/commands', 'POST', move, treasurer)).statusCode, 403);
  assert.equal((await call('/api/v1/archives/commands', 'POST', move, secretary)).statusCode, 200);
  assert.equal((await rows("SELECT id FROM takeover_record WHERE domain='documents'")).length, 1);
  // ED-005 / ED-016: private scanned copies attached to an archive document, access-controlled and exported.
  const archiveUpload = (docId: string, payload: Buffer, mime: string, cookie?: string) => {
    const boundary = 'recette-archive-file';
    const body = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="pv.pdf"\r\nContent-Type: ${mime}\r\n\r\n`),
      payload, Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    return app.inject({ url: '/archives/files/' + docId + '?lang=fr', method: 'POST', payload: body,
      headers: { origin: config.origin, 'content-type': 'multipart/form-data; boundary=' + boundary, ...(cookie ? { cookie } : {}) } });
  };
  const pdfSample = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
  assert.equal((await archiveUpload(String(paper!.id), pdfSample, 'application/pdf')).statusCode, 401);
  assert.equal((await archiveUpload(String(paper!.id), pdfSample, 'application/pdf', treasurer)).statusCode, 403);
  const badMime = await archiveUpload(String(paper!.id), Buffer.from('plain text'), 'text/plain', secretary);
  assert.equal(badMime.statusCode, 303);
  assert.match(String(badMime.headers.location), /error=DOCUMENT_TYPE_REFUSED/);
  const attachedFile = await archiveUpload(String(paper!.id), pdfSample, 'application/pdf', secretary);
  assert.equal(attachedFile.statusCode, 303);
  assert.doesNotMatch(String(attachedFile.headers.location), /error=/);
  const [[storedFile]] = await pool.execute<RowDataPacket[]>('SELECT id,mime,size,sha256 FROM archive_file WHERE document_id=?', [paper!.id]);
  assert.equal(storedFile!.mime, 'application/pdf');
  assert.equal(storedFile!.sha256, createHash('sha256').update(pdfSample).digest('hex'));
  assert.equal((await call('/archives/files/' + storedFile!.id, 'GET', undefined, treasurer)).statusCode, 403);
  const downloaded = await app.inject({ url: '/archives/files/' + storedFile!.id, method: 'GET', headers: { cookie: secretary } });
  assert.equal(downloaded.statusCode, 200);
  assert.equal(downloaded.headers['cache-control'], 'no-store');
  assert.deepEqual(downloaded.rawPayload, pdfSample);
  const archiveExport = await call('/api/v1/identity/archive', 'POST', {}, approve);
  assert.equal(archiveExport.statusCode, 200, archiveExport.body);
  const exportedActivities = JSON.parse(archiveExport.body).activities;
  assert.equal(exportedActivities.archive_document.length, 1);
  assert.equal(exportedActivities.archive_file.length, 1);
  assert.equal(exportedActivities.archive_file[0].sha256, storedFile!.sha256);
  const arArchives = await call('/archives?lang=ar', 'GET', undefined, secretary);
  assert.match(arArchives.body, /PV fictif/);
  assert.match(arArchives.body, /النسخ الرقمية/);

  const owed = 'Créancier;Objet;Reste dû (DZD);Échéance d’origine;Référence du justificatif\n';
  await done('debts', owed + 'Fournisseur fictif;Facture ancienne;2500,50;30/09/2025;Facture 12', treasurer);
  const [due] = await rows('SELECT id,amount,due_on FROM third_party_debt');
  assert.deepEqual([Number(due!.amount), due!.due_on], [250050, '2025-09-30']);
  const settle = { action: 'debt.close', debtId: due!.id, closedOn: today, reference: 'RECETTE' };
  const debts2 = (cookie: string) => call('/api/v1/debts/commands', 'POST', settle, cookie);
  assert.equal((await debts2(treasurer)).statusCode, 403);
  assert.match((await debts2(approve)).body, /TAKEOVER_INCOMPLETE/);
  const [owedEntry] = await rows(`SELECT id FROM takeover_record WHERE subject_type='third-party-debt'`);
  await operateTakeover(pool, config, { action: 'takeover.verify', recordId: owedEntry!.id, verdict: 'verified', reference: 'PV' },
    { channel: 'local', evidence: 'RECETTE-OPERATEUR' });
  assert.equal((await debts2(approve)).statusCode, 200);
  // A debt that arose since NASSIJ is in use stays out of the takeover: the domain is not reopened.
  const [opened] = await rows('SELECT operating_from FROM takeover');
  await pool.query('UPDATE takeover SET operating_from=DATE_SUB(operating_from, INTERVAL 1 DAY)');
  const fresh = await call('/api/v1/debts/commands', 'POST', { action: 'debt.record', creditor: 'Nouveau fournisseur fictif',
    label: 'Facture récente', amount: '10', incurredOn: today, reference: 'RECETTE' }, treasurer);
  assert.equal(fresh.statusCode, 200, fresh.body);
  assert.equal((await rows(`SELECT id FROM takeover_record WHERE subject_type='third-party-debt'`)).length, 1);
  await pool.query('UPDATE takeover SET operating_from=?', [opened!.operating_from]);
  assert.match((await call('/debts?lang=ar', 'GET', undefined, treasurer)).body, /Fournisseur fictif/);

  // A declared attachment links nobody and opens nothing.
  await operateTakeover(pool, config, { action: 'takeover.domain', domain: 'families', state: 'todo', reference: 'PV' },
    { channel: 'local', evidence: 'RECETTE-OPERATEUR' });
  const households = 'Nom et prénom;Famille;Référence du justificatif\nNadia Reprise;Famille fictive;Fiche 13';
  await done('families', households, secretary);
  assert.equal((await rows("SELECT id FROM takeover_record WHERE domain='families' AND subject_type='attachment'")).length, 1);
  assert.equal((await rows('SELECT id FROM family_link')).length, 0);
  await refused('families', households + ' bis\nNadia Reprise;Famille fictive;Fiche 13', secretary, 409, /à corriger/);

  // Without a licence allowing to write, both registers stay readable.
  const [licence] = await rows('SELECT licence_token FROM installation');
  await pool.query("UPDATE installation SET licence_token='illisible'");
  assert.equal((await call('/assets?lang=fr', 'GET', undefined, treasurer)).statusCode, 200);
  assert.equal((await call('/archives?lang=fr', 'GET', undefined, secretary)).statusCode, 200);
  assert.notEqual((await call('/api/v1/archives/commands', 'POST', move, secretary)).statusCode, 200);
  await pool.query('UPDATE installation SET licence_token=?', [licence!.licence_token]);

  await finance({ action: 'account.create', code: '6000', label: 'Charges fictives', kind: 'expense' });
  await finance({ action: 'exercise.open', startsOn: year + '-01-01', endsOn: year + '-12-31' }, approve);
  const account = async (code: string) => (await rows(`SELECT id FROM finance_account WHERE code='${code}'`))[0]!.id as string;
  const accounts = { receivableAccountId: await account('4110'), openingAccountId: await account('1000') };
  const debts = 'Nom et prénom;Libellé;Reste dû (DZD);Échéance d’origine;Référence du justificatif\n' +
    'Nadia Reprise;Cotisation ancienne;1500,00;30/09/2025;Quittancier 6';
  await done('receivables', debts, treasurer, accounts);
  const [debt] = await rows('SELECT amount,due_on,kind FROM finance_receivable');
  // The overdue date is kept and no income is booked.
  assert.deepEqual([Number(debt!.amount), debt!.due_on, debt!.kind], [150000, '2025-09-30', 'other']);
  assert.equal((await rows(`SELECT l.entry_id FROM finance_line l JOIN finance_account a ON a.id=l.ledger_id
    WHERE a.kind IN ('revenue','bank')`)).length, 0);

  // Until the takeover is verified, nobody is chased for the debt and the accounts are not closed for good.
  const waits = async (command: object, cookie: string) => {
    const response = await call('/api/v1/finance/commands', 'POST', { reference: 'RECETTE', ...command }, cookie);
    assert.match(response.body, /TAKEOVER_INCOMPLETE/);
  };
  const taken = (await rows('SELECT id FROM finance_receivable'))[0]!.id as string;
  const reminder = { action: 'receivable.remind', receivableId: taken, note: 'Relance fictive' };
  await waits(reminder, treasurer);
  await waits({ action: 'exercise.close', exerciseId: (await rows('SELECT id FROM finance_exercise'))[0]!.id }, approve);
  const [entry] = await rows(`SELECT id FROM takeover_record WHERE domain='receivables'`);
  await operateTakeover(pool, config, { action: 'takeover.verify', recordId: entry!.id, verdict: 'verified', reference: 'PV' },
    { channel: 'local', evidence: 'RECETTE-OPERATEUR' });
  await finance(reminder);

  const header = 'Numéro de compte;Débit (DZD);Crédit (DZD);Référence du justificatif\n';
  await refused('opening-balances', header + '5120;100;;Relevé 7\n1000;;90;Relevé 7', treasurer, 409, /équilibr/);
  await done('opening-balances', header + '5120;100;;Relevé 7\n1000;;100;Relevé 7', treasurer);
  // Proposed only: a second person validates it in the finances.
  assert.deepEqual((await rows('SELECT kind,state FROM finance_manual')).map((row) => [row.kind, row.state]),
    [['opening', 'requested']]);
  await done('budgets', 'Numéro de compte de charge;Montant approuvé (DZD);Référence du justificatif\n6000;1000;PV 8', treasurer);
  assert.deepEqual((await rows('SELECT state FROM finance_budget')).map((row) => row.state), ['proposed']);

  // ED-011: standard tabular import for activities/sessions and statutory obligations/deadlines.
  const sessionHeader = 'Section;Groupe;Saison;Date de séance;Heure de début (HH:MM);Heure de fin (HH:MM);Lieu;Référence du justificatif\n';
  const badSessions = sessionHeader +
    'Section Inconnue;Benjamins;2026-2027;15/09/2026;18:00;19:30;Salle 1;Planning 1\n' +
    'Natation;Poussins;2026-2027;15/09/2026;19:30;18:00;Salle 1;Planning 1';
  const badPreview = await send('activities', {}, badSessions, secretary);
  assert.match(badPreview.body, /Groupe ou saison inconnu/);
  assert.match(badPreview.body, /Horaire invalide/);
  const okSession = sessionHeader + 'Natation;Poussins;2026-2027;15/09/2026;18:00;19:30;Salle 1;Planning 1';
  await done('activities', okSession, secretary);
  assert.equal((await rows("SELECT id FROM activity_session WHERE place='Salle 1'")).length, 1);
  assert.equal((await rows("SELECT DATE_FORMAT(starts_at,'%Y-%m-%d %H:%i') AS slot FROM activity_session WHERE place='Salle 1'"))[0]!.slot, '2026-09-15 17:00');
  // Pro imports may not create conflicting sessions; a refused batch remains atomic.
  if (club && !freeLicence) {
    const overlaps = sessionHeader +
      'Natation;Benjamins;2026-2027;16/09/2026;18:30;19:00;Salle 1;Planning 2\n' +
      'Natation;Poussins;2026-2027;15/09/2026;18:30;19:00;Salle 1;Planning 2';
    await refused('activities', overlaps, secretary, 409, /conflit|chevauchement/i);
    assert.equal((await rows("SELECT id FROM activity_session WHERE reference='Planning 2'")).length, 0);
  }
  // Re-importing the exact same session is flagged as ALREADY_PRESENT.
  assert.match((await send('activities', {}, okSession, secretary)).body, /Déjà enregistré/);
  // Treasurer lacks activities.manage -> 403.
  assert.equal((await send('activities', {}, okSession, treasurer)).statusCode, 403);

  const obligationHeader = 'Intitulé de l’échéance;Organe;Fonction responsable;Date d’échéance;Justificatif attendu;Référence du justificatif\n';
  const okObligation = obligationHeader + 'Dépôt PV AG reprise;bureau;secretary;30/06/2027;Récépissé de dépôt;Calendrier 2027';
  await done('obligations', okObligation, secretary);
  assert.equal((await rows("SELECT id FROM governance_obligation WHERE rule_code='IMPORT'")).length, 1);
  assert.equal((await rows("SELECT JSON_UNQUOTE(JSON_EXTRACT(title,'$.fr')) AS title FROM governance_obligation WHERE rule_code='IMPORT'"))[0]!.title, 'Dépôt PV AG reprise');
  await refused('obligations', obligationHeader + 'Échéance sans organe;;;01/07/2027;Récépissé;Calendrier 2027', secretary, 409, /corriger/i);
  assert.match((await send('obligations', {}, okObligation, secretary)).body, /Déjà enregistré/);
  assert.equal((await send('obligations', {}, okObligation, treasurer)).statusCode, 403);
}
