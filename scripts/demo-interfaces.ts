// A fictive club with one account per responsibility, to look at the interfaces and photograph them.
// Test MariaDB only (NASSIJ_TEST_DB_PASSWORD). The database is dropped when the script ends.
//   node --experimental-strip-types scripts/demo-interfaces.ts shots <dossier>   captures FR/AR, bureau et téléphone
//   node --experimental-strip-types scripts/demo-interfaces.ts serve             sert le club et affiche les cookies
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateKeyPair } from 'jose';
import { createConnection } from 'mysql2/promise';
import { chromium } from 'playwright-core';
import { createAssociationApp } from '../apps/nassij/src/app.ts';
import { ensureInstanceKey } from '../apps/nassij/src/instance.ts';
import { civilToday } from '../apps/nassij/src/profile.ts';
import { signLease } from '../packages/contracts/src/licence-v3.ts';
import { migrate, openDatabase } from '../packages/shared/src/database.ts';
import { harness } from '../tests/integration/identity-consolidation.ts';
import { baseInstallation, scenarios } from '../tests/scenarios.ts';
import { seedRecetteProfiles } from '../apps/nassij/src/recette-profiles.ts';

const [mode = 'serve', target = 'dist/captures'] = process.argv.slice(2);
const root = fileURLToPath(new URL('../', import.meta.url));
const migrations = new URL('../apps/nassij/migrations/', import.meta.url);
const server = { host: process.env.NASSIJ_TEST_DB_HOST ?? '127.0.0.1', port: Number(process.env.NASSIJ_TEST_DB_PORT ?? 3306) };
const password = process.env.NASSIJ_TEST_DB_PASSWORD;
assert.ok(password, 'NASSIJ_TEST_DB_PASSWORD is required for the dedicated test server');

const cleanup: Array<() => Promise<unknown>> = [];
async function close() {
  for (const step of cleanup.splice(0).reverse()) await step();
}

async function club() {
  const admin = await createConnection({ ...server, user: process.env.NASSIJ_TEST_DB_USER ?? 'root', password });
  cleanup.push(() => admin.end());
  const name = 'nassij_demo_' + randomBytes(5).toString('hex');
  const user = name.slice(7);
  const secret = randomBytes(24).toString('hex');
  await admin.query('CREATE DATABASE `' + name + '` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
  await admin.query(`CREATE USER '${user}'@'%' IDENTIFIED BY ?`, [secret]);
  await admin.query('GRANT ALL ON `' + name + "`.* TO '" + user + "'@'%'");
  cleanup.push(async () => {
    await admin.query('DROP DATABASE IF EXISTS `' + name + '`');
    await admin.query(`DROP USER IF EXISTS '${user}'@'%'`);
  });
  const pool = openDatabase({ ...server, database: name, user, password: secret });
  cleanup.push(() => pool.end());
  await migrate(pool, 'nassij', migrations);
  await seedRecetteProfiles(pool, 'recette');

  const storage = await mkdtemp(join(tmpdir(), 'nassij-demo-'));
  cleanup.push(() => rm(storage, { recursive: true, force: true }));
  const keyId = 'recette-demo';
  const { privateKey, publicKey } = await generateKeyPair('EdDSA');
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = (probe.address() as { port: number }).port;
  probe.close();
  await once(probe, 'close');
  const id = randomUUID();
  const now = Math.floor(Date.now() / 1000);
  const licence = await signLease({
    version: 3, installationId: id, sub: id, environment: 'recette', iss: 'urn:nassij:licences:recette',
    aud: 'nassij-installation', iat: now - 120, nbf: now - 120, jti: randomUUID(), exp: now + 86_400, titleId: randomUUID(),
    holderId: randomUUID(), edition: 'pro', term: 'annual', titleUntil: now + 86_400, softwareVersion: '0.1.0',
    domain: '127.0.0.1', instanceKey: (await ensureInstanceKey(storage)).thumbprint, generation: 1,
  }, privateKey, keyId);
  const config = { mode: 'recette' as const, origin: 'http://127.0.0.1:' + port, installationId: id,
    setupSecret: randomBytes(24).toString('hex'), keys: new Map([[keyId, publicKey]]), privateStorage: storage,
    identityKey: randomBytes(32) };
  const app = await createAssociationApp(pool, config, { appRoot: root, migrations });
  cleanup.push(() => app.close());
  const setup = await app.inject({ method: 'POST', url: '/api/v1/installation',
    headers: { origin: config.origin, 'x-nassij-setup': config.setupSecret },
    payload: { ...baseInstallation, ...scenarios[4], licence } });
  assert.equal(setup.statusCode, 201, setup.body);

  const h = harness(app, pool, config);
  const reference = 'DEMO';
  // Accounts are enrolled one time step apart by the recette harness, so they are opened in sequence.
  const person = async (fullName: string, slug: string, permissions: string[] = []) => {
    const personId = await h.create('person.create', fullName);
    const email = slug + '@example.invalid';
    const invited = await h.local({ action: 'account.invite', reference, personId, email });
    assert.ok('invitation' in invited && typeof invited.invitation === 'string');
    await h.consume(invited.invitation, email);
    for (const permission of permissions) await h.mandate(personId, permission);
    return { personId, accountId: invited.accountId as string, cookie: await h.fixtureSession(invited.accountId as string) };
  };

  const president = await person('Karim Haddad (fictif)', 'president', ['governance.read', 'governance.manage',
    'meeting.manage', 'finance.read', 'finance.approve', 'activities.manage', 'site.edit', 'site.publish', 'communication.send', 'members.stats']);
  const secretary = await person('Amel Boudiaf (fictive)', 'secretaire', ['people.manage', 'membership.manage',
    'family.manage', 'family.decide', 'registration.decide', 'meeting.record', 'governance.read', 'communication.send']);
  const treasurer = await person('Yacine Merah (fictif)', 'tresorier', ['finance.record', 'finance.read']);
  const coach = await person('Sofiane Kaci (fictif)', 'entraineur');
  const parent = await person('Nadia Belkacem (fictive)', 'famille');

  const family = await h.create('family.create', 'Famille Belkacem (fictive)');
  await h.mandate(parent.personId, 'family.request', family);
  const child = await h.create('person.create', 'Rayane Belkacem (fictif)');
  await h.represent(child, parent.personId, family);
  await h.represent(child, parent.personId, family, 'pay');

  const command = async (area: string, who: { cookie: string }, body: object) => {
    const response = await h.call('/api/v1/' + area + '/commands', 'POST', { reference, ...body }, who.cookie);
    assert.equal(response.statusCode, 200, JSON.stringify(body) + response.body);
    return (response.json() as { id: string }).id;
  };
  const activity = (body: object) => command('activities', president, body);
  const money = (who: { cookie: string }, body: object) => command('finance', who, body);
  const today = civilToday();
  const year = today.slice(0, 4);
  const day = 86_400_000;
  const at = (offset: number) => new Date(Date.now() + offset).toISOString();

  for (const member of [child, coach.personId, parent.personId]) {
    await command('identity', secretary, { action: 'membership.admit', personId: member }).catch(() => undefined);
    await h.call('/api/v1/identity/administration', 'POST',
      { action: 'membership.admit', personId: member, reference }, secretary.cookie);
  }
  const football = await activity({ action: 'section.create', label: 'Football', discipline: 'Football' });
  const judo = await activity({ action: 'section.create', label: 'Judo', discipline: 'Judo' });
  const juniors = await activity({ action: 'group.create', sectionId: football, label: 'Benjamins', season: '2026-2027', capacity: 22 });
  const tatami = await activity({ action: 'group.create', sectionId: judo, label: 'Poussins', season: '2026-2027', capacity: 18 });
  await activity({ action: 'assignment.start', groupId: juniors, personId: coach.personId, role: 'coach' });
  await activity({ action: 'assignment.start', groupId: juniors, personId: child, role: 'member' }).catch(() => undefined);
  for (const [group, offset, place] of [[juniors, day, 'Stade communal'], [juniors, 3 * day, 'Stade communal'],
    [tatami, 2 * day, 'Salle omnisports']] as const) {
    await activity({ action: 'session.plan', groupId: group, startsAt: at(offset), endsAt: at(offset + 5_400_000), place });
  }
  const offer = await activity({ action: 'offer.create', kind: 'activity', titleFr: 'École de football 2026-2027',
    titleAr: 'مدرسة كرة القدم 2026-2027', opensOn: today, closesOn: civilToday(new Date(Date.now() + 20 * day)) });
  await activity({ action: 'offer.publish', offerId: offer });

  const account = (code: string, label: string, kind: string) => money(treasurer, { action: 'account.create', code, label, kind });
  const debtors = await account('4110', 'Adhérents', 'receivable');
  const revenue = await account('7000', 'Cotisations', 'revenue');
  const bank = await account('5120', 'Banque', 'bank');
  await money(president, { action: 'exercise.open', startsOn: year + '-01-01', endsOn: year + '-12-31' });
  const debt = async (personId: string, label: string, amount: string) => money(treasurer,
    { action: 'receivable.create', personId, kind: 'contribution', label, amount, dueOn: year + '-12-31',
      receivableAccountId: debtors, revenueAccountId: revenue });
  const paid = await debt(child, 'Cotisation saison (fictive)', '3000');
  await debt(parent.personId, 'Cotisation adulte (fictive)', '2000');
  await money(treasurer, { action: 'payment.declare', payer: 'Nadia Belkacem (fictive)', method: 'ccp',
    externalReference: 'CCP-DEMO-1', receivedOn: today, bankAccountId: bank, allocations: [{ receivableId: paid, amount: '1000' }] })
    .catch(() => undefined);

  await app.listen({ port, host: '127.0.0.1' });
  return { app, origin: config.origin, people: { president, secretary, treasurer, coach, parent } };
}

type Club = Awaited<ReturnType<typeof club>>;
const screens: Array<[keyof Club['people'] | 'public', string, string]> = [
  ['public', '/login', 'connexion'],
  ['public', '/inscriptions', 'inscriptions'],
  ['president', '/dashboard', 'tableau-president'],
  ['president', '/governance', 'gouvernance'],
  ['president', '/activities', 'sections'],
  ['president', '/configuration', 'configuration'],
  ['secretary', '/dashboard', 'tableau-secretaire'],
  ['secretary', '/identity/management', 'dossiers'],
  ['treasurer', '/dashboard', 'tableau-tresorier'],
  ['treasurer', '/finance', 'finances'],
  ['coach', '/dashboard', 'tableau-entraineur'],
  ['parent', '/dashboard', 'tableau-famille'],
  ['parent', '/family', 'famille'],
  ['parent', '/identity', 'mon-dossier'],
];
const sizes = { bureau: { width: 1366, height: 860 }, tablette: { width: 820, height: 1100 }, mobile: { width: 375, height: 760 } };

async function shots(demo: Club) {
  await mkdir(target, { recursive: true });
  const browser = await chromium.launch(process.env.NASSIJ_TEST_CHROME ? { executablePath: process.env.NASSIJ_TEST_CHROME } : {});
  const report: string[] = [];
  try {
    for (const [device, viewport] of Object.entries(sizes)) {
      for (const [who, route, name] of screens) {
        const context = await browser.newContext({ viewport });
        if (who !== 'public') {
          const [cookie, value] = demo.people[who].cookie.split('=');
          await context.addCookies([{ name: cookie!, value: value!, url: demo.origin }]);
        }
        const page = await context.newPage();
        for (const lang of ['fr', 'ar']) {
          // Tablet shots are kept to one language to bound the folder.
          if (device === 'tablette' && lang === 'ar') continue;
          const response = await page.goto(demo.origin + route + '?lang=' + lang, { waitUntil: 'networkidle' });
          const overflow = await page.evaluate('document.documentElement.scrollWidth - innerWidth') as number;
          report.push(`${device} ${lang} ${name} ${response!.status()} débordement=${overflow}`);
          await page.screenshot({ path: join(target, `${name}-${device}-${lang}.png`), fullPage: true });
        }
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
  // Every menu entry offered to a person must open for that person.
  for (const [who, { cookie }] of Object.entries(demo.people)) {
    const home = await (await fetch(demo.origin + '/dashboard', { headers: { cookie } })).text();
    for (const [, href] of home.matchAll(/href="([^"]+)" data-label=/g)) {
      const status = (await fetch(demo.origin + href, { headers: { cookie } })).status;
      report.push(`menu ${who} ${href} ${status} débordement=0`);
    }
  }
  await writeFile(join(target, 'rapport.txt'), report.join('\n') + '\n');
  console.info(report.filter((line) => !line.endsWith(' 200 débordement=0')).join('\n') || 'Aucun refus ni débordement.');
}

try {
  const demo = await club();
  if (mode === 'shots') await shots(demo);
  else {
    console.info(demo.origin);
    for (const [who, { cookie }] of Object.entries(demo.people)) console.info(who + ' : ' + cookie);
    await new Promise((resolve) => process.once('SIGINT', resolve));
  }
} finally {
  await close();
}
