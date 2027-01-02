import assert from 'node:assert/strict';
import AxeBuilder from '@axe-core/playwright';
import { chromium } from 'playwright-core';
import { randomBytes, randomUUID } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { exportPKCS8, exportSPKI, generateKeyPair } from 'jose';
import type { RowDataPacket } from 'mysql2/promise';
import { createConnection } from 'mysql2/promise';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { createAssociationApp } from '../../apps/nassij/src/app.ts';
import { createLicenceApp } from '../../apps/licence-server/src/app.ts';
import { ensureInstanceKey } from '../../apps/nassij/src/instance.ts';
import { civilToday, listProfiles } from '../../apps/nassij/src/profile.ts';
import { migrate, openDatabase } from '../../packages/shared/src/database.ts';
import { verifyLicence } from '../../packages/contracts/src/licence-v1.ts';
import { signLease } from '../../packages/contracts/src/licence-v3.ts';
import { signLicenceV2 } from '../../packages/contracts/src/licence-v2.ts';
import { licenceTrust } from '../../apps/nassij/src/licensing.ts';
import { operateGovernance } from '../../apps/nassij/src/governance/commands.ts';
import { regulatoryPublication } from '../../apps/nassij/src/regulatory.ts';
import { recetteFramework } from '../../scripts/recette-governance.ts';
import { seedRecetteProfiles } from '../../apps/nassij/src/recette-profiles.ts';
import { deferredOfficeUpgrade } from './governance-migration.ts';
import { scheduledRuleUpgrade } from './configuration-migration.ts';
import { familyAndDecisionConsolidation, recoveryConsolidation } from './identity-consolidation.ts';
import { activityScenarios } from './activities.ts';
import { sportCatalogueScenarios } from './sport-catalogue.ts';
import { sportDossierScenarios } from './sport-dossiers.ts';
import { sportExamScenarios } from './sport-exams.ts';
import { sportCompetitionScenarios } from './sport-competitions.ts';
import { financeUpgrade } from './finance-migration.ts';
import { beneficiaryScenarios } from './beneficiaries.ts';
import { financeScenarios } from './finance.ts';
import { importScenarios } from './import.ts';
import { governanceAudit } from './governance-audit.ts';
import { governanceScenarios } from './governance-consolidation.ts';
import { identityScenarios } from './identity.test-support.ts';
import { operatorScenarios } from './operator.ts';
import { operatePeople } from '../../apps/nassij/src/identity/people.ts';
import { baseInstallation, scenarios } from '../scenarios.ts';

const root = fileURLToPath(new URL('../../', import.meta.url));
const nassijMigrations = new URL('../../apps/nassij/migrations/', import.meta.url);
const licenceMigrations = new URL('../../apps/licence-server/migrations/', import.meta.url);
const origin = 'http://127.0.0.1:3000';
const secret = () => randomBytes(24).toString('hex');
const keyId = 'recette-integration';
const loginBody = { email: baseInstallation.email, password: baseInstallation.password };

async function freePort() {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const address = probe.address();
  probe.close();
  await once(probe, 'close');
  if (!address || typeof address === 'string') throw new Error('Test port unavailable');
  return address.port;
}

async function testDatabase(t: TestContext) {
  const host = process.env.NASSIJ_TEST_DB_HOST ?? '127.0.0.1';
  const port = Number(process.env.NASSIJ_TEST_DB_PORT ?? 3306);
  const password = process.env.NASSIJ_TEST_DB_PASSWORD;
  assert.ok(password, 'NASSIJ_TEST_DB_PASSWORD is required for the dedicated test server');
  const admin = await createConnection({ host, port, user: process.env.NASSIJ_TEST_DB_USER ?? 'root', password });
  const cleanup: Array<() => Promise<void>> = [];
  t.after(async () => {
    try {
      for (const release of cleanup) await release();
    } finally {
      await admin.end();
    }
  });
  const suffix = randomBytes(5).toString('hex');
  const storage = await mkdtemp(join(tmpdir(), 'nassij-db-test-'));
  t.after(() => rm(storage, { recursive: true, force: true }));

  async function provision(testContext: TestContext, label: string) {
    const database = 'nassij_' + suffix + '_' + label;
    const user = 'ci_' + suffix + '_' + label;
    const accountPassword = secret();
    const account = "'" + user + "'@'%'";
    await admin.query('CREATE DATABASE `' + database + '` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
    const config = { host, port, database, user, password: accountPassword };
    const pool = openDatabase(config);
    const release = async () => {
      await pool.end();
      await admin.query('DROP DATABASE IF EXISTS `' + database + '`');
      await admin.query('DROP USER IF EXISTS ' + account);
    };
    if (testContext === t) cleanup.push(release);
    else testContext.after(release);
    await admin.query('CREATE USER ' + account + ' IDENTIFIED BY ?', [accountPassword]);
    await admin.query('GRANT ALL ON `' + database + '`.* TO ' + account);
    return { pool, config };
  }

  return { provision, storage };
}

test('T01/T02/T18–T22/T24 — lot 0 sur MariaDB réelle', { timeout: 420_000 }, async (t) => {
  const { provision, storage } = await testDatabase(t);
  const { privateKey, publicKey } = await generateKeyPair('EdDSA', { extractable: true });
  const keys = new Map([[keyId, publicKey]]);
  const issueSecret = secret();
  const commercial = await provision(t, 'lic');
  await migrate(commercial.pool, 'licence', licenceMigrations);
  await migrate(commercial.pool, 'licence', licenceMigrations);
  const issuer = await createLicenceApp(commercial.pool, { mode: 'recette', keyId, privateKey, issueSecret }, licenceMigrations);
  t.after(() => issuer.close());
  const health = await issuer.inject('/health');
  assert.deepEqual(health.json(), { status: 'ready', application: 'licence-server' });
  await assert.rejects(createLicenceApp(commercial.pool, { mode: 'production' }, licenceMigrations),
    /LICENCE_ENVIRONMENT_MISMATCH/);
  const productionDb = await provision(t, 'prod');
  await migrate(productionDb.pool, 'licence', licenceMigrations);
  const productionIssuer = await createLicenceApp(productionDb.pool, { mode: 'production' }, licenceMigrations);
  t.after(() => productionIssuer.close());
  const licencePath = '/api/v1/recette/licences';
  assert.equal((await productionIssuer.inject({ method: 'POST', url: licencePath, payload: {} })).statusCode, 404);
  assert.equal((await issuer.inject({ method: 'POST', url: licencePath, payload: {} })).statusCode, 403);
  assert.equal((await issuer.inject({
    method: 'POST', url: licencePath, headers: { authorization: 'Bearer ' + issueSecret },
    payload: { version: 1, installationId: randomUUID(), capabilities: [], member: 'private' },
  })).statusCode, 422);

  async function issue(id: string) {
    const response = await issuer.inject({
      method: 'POST', url: licencePath, headers: { authorization: 'Bearer ' + issueSecret },
      payload: { version: 1, installationId: id, capabilities: baseInstallation.capabilities },
    });
    assert.equal(response.statusCode, 201, response.body);
    const { token, environment, version } = response.json<{ token: string; environment: string; version: number }>();
    assert.equal(version, 1);
    assert.equal(environment, 'recette');
    assert.equal((await verifyLicence(token, id, 'recette', keys)).installationId, id);
    return token;
  }

  await t.test('migration N-1, réexécution, empreinte et refus de base étrangère', async (sub) => {
    const appDb = await provision(sub, 'upgrade');
    const baseline = join(storage, 'baseline');
    await mkdir(baseline);
    const first = '001-foundations.sql';
    const target = pathToFileURL(baseline + '/');
    await copyFile(new URL(first, nassijMigrations), new URL(first, target));
    await migrate(appDb.pool, 'nassij', target);
    await appDb.pool.execute("INSERT INTO regulatory_profile VALUES ('prior-record','association','commune')");
    await copyFile(new URL('002-profile-catalogue.sql', nassijMigrations), new URL('002-profile-catalogue.sql', target));
    await migrate(appDb.pool, 'nassij', target);
    const priorInstallation = randomUUID();
    const priorLicence = randomUUID();
    await appDb.pool.execute(
      "INSERT INTO installation (singleton,id,mode,licence_id,licence_token) VALUES (1,?,'recette',?,'legacy-recipe')",
      [priorInstallation, priorLicence],
    );
    // Simulate interruption after the first DDL statement but before it was journaled.
    const consolidation = await (await import('node:fs/promises')).readFile(new URL('003-consolidation.sql', nassijMigrations), 'utf8');
    await appDb.pool.query(consolidation.split(';')[0]!);
    await copyFile(new URL('003-consolidation.sql', nassijMigrations), new URL('003-consolidation.sql', target));
    await migrate(appDb.pool, 'nassij', target);
    const legacyAccount = randomUUID();
    await appDb.pool.execute(
      `INSERT INTO account (id,installation_id,display_name,email,password_hash,role)
       VALUES (?,?,'Maintenance fictive','maintenance@example.invalid','synthetic-password-hash','technical-admin')`,
      [legacyAccount, priorInstallation],
    );
    await appDb.pool.execute("INSERT INTO session VALUES (?,?,UTC_TIMESTAMP(3)+INTERVAL 1 HOUR)",
      [Buffer.alloc(32, 7), legacyAccount]);
    const identity = await (await import('node:fs/promises')).readFile(new URL('004-identity.sql', nassijMigrations), 'utf8');
    await appDb.pool.query(identity.split(';')[0]!);
    await copyFile(new URL('004-identity.sql', nassijMigrations), new URL('004-identity.sql', target));
    await migrate(appDb.pool, 'nassij', target);

    const [org, member, agent, oldFamily, request, link, representation] = [randomUUID(), randomUUID(), randomUUID(), randomUUID(),
      randomUUID(), randomUUID(), randomUUID()];
    await appDb.pool.execute(
      `INSERT INTO organisation (id,installation_id,profile_code,profile_version,statutory_object,object_category,territory)
       VALUES (?,?,'association-commune',1,'RECETTE','culture','commune')`, [org, priorInstallation],
    );
    await appDb.pool.execute('INSERT INTO identity_person VALUES (?,?,?),(?,?,?)', [member, org, 'RECETTE A', agent, org, 'RECETTE B']);
    await appDb.pool.execute('INSERT INTO identity_family VALUES (?,?,?)', [oldFamily, org, 'RECETTE FAMILLE']);
    await appDb.pool.execute(
      `INSERT INTO family_request (id,version,person_id,submitted_by,to_family_id,state,reason_ref)
       VALUES (?,1,?,?,?,'applied','RECETTE HISTORIQUE')`, [request, member, agent, oldFamily],
    );
    await appDb.pool.execute(
      `INSERT INTO family_link (id,person_id,family_id,request_id,started_at,ended_at)
       VALUES (?,?,?,?,UTC_TIMESTAMP(3)-INTERVAL 2 DAY,UTC_TIMESTAMP(3)-INTERVAL 1 DAY)`,
      [link, member, oldFamily, request],
    );
    await appDb.pool.execute(
      `INSERT INTO family_authority VALUES
       (?,?,?,?,'represent',UTC_TIMESTAMP(3)-INTERVAL 3 DAY,UTC_TIMESTAMP(3)+INTERVAL 1 DAY,NULL,'RECETTE')`,
      [representation, member, agent, oldFamily],
    );
    await appDb.pool.execute(
      `INSERT INTO family_transition (request_id,account_id,next_state,reference) VALUES (?,?,'approved','RECETTE HISTORIQUE')`,
      [request, legacyAccount],
    );
    const adjustment = await (await import('node:fs/promises')).readFile(new URL('005-identity-consolidation.sql', nassijMigrations), 'utf8');
    await appDb.pool.query(adjustment.split(';')[0]!);
    for (const file of ['005-identity-consolidation.sql', '006-governance.sql']) {
      await copyFile(new URL(file, nassijMigrations), new URL(file, target));
    }
    await migrate(appDb.pool, 'nassij', target);
    // Governance rows written before the consolidation keep their content; no proof is invented for them.
    const [organ, meeting, resolution, duty] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    await appDb.pool.execute("INSERT INTO governance_organ (id,organisation_id,code,label,reference) VALUES (?,?,'ag','AG','RECETTE')",
      [organ, org]);
    await appDb.pool.execute(
      `INSERT INTO governance_meeting (id,organ_id,framework_version,kind,scheduled_at,place,agenda,rules,state,reference)
       VALUES (?,?,1,'ordinary',UTC_TIMESTAMP(3),'Salle','[]','{}','closed','RECETTE')`, [meeting, organ],
    );
    await appDb.pool.execute(
      `INSERT INTO governance_resolution (id,meeting_id,position,text,method,votes_for,votes_against,abstentions,outcome)
       VALUES (?,?,1,'Historique','open',1,0,0,'adopted')`, [resolution, meeting],
    );
    await appDb.pool.execute(
      `INSERT INTO governance_minutes (meeting_id,version,body,state,digest,author_account,approver_account,approved_at)
       VALUES (?,1,'Historique','approved',REPEAT('a',64),?,?,UTC_TIMESTAMP(3))`, [meeting, legacyAccount, legacyAccount],
    );
    await appDb.pool.execute(
      `INSERT INTO governance_obligation (id,organisation_id,rule_code,trigger_type,trigger_id,title,source,organ_code,
        function_code,due_at,evidence_expected)
       VALUES (?,?,'declaration','meeting',?,'{}','{}','ag','president',UTC_TIMESTAMP(3),'Accusé')`, [duty, org, meeting],
    );
    await migrate(appDb.pool, 'nassij', nassijMigrations);
    const [legacy] = await appDb.pool.execute<RowDataPacket[]>(
      `SELECT r.text,r.mode,r.target_organ_id,o.organ_id,o.framework_version,x.digest,x.correction_reason,
        (SELECT COUNT(*) FROM governance_dossier)+(SELECT COUNT(*) FROM governance_evidence) AS proofs
       FROM governance_resolution r JOIN governance_minutes x ON x.meeting_id=r.meeting_id
       JOIN governance_obligation o ON o.trigger_id=r.meeting_id WHERE r.id=?`, [resolution],
    );
    assert.deepEqual({ ...legacy[0] }, { text: 'Historique', mode: null, target_organ_id: null, organ_id: null,
      framework_version: null, digest: 'a'.repeat(64), correction_reason: null, proofs: 0 });
    const [history] = await appDb.pool.execute<(RowDataPacket & { revoked_at: string | null; link_id: string; basis: unknown })[]>(
      `SELECT a.revoked_at,l.id AS link_id,b.basis FROM family_authority a JOIN family_link l ON l.person_id=a.person_id
       JOIN family_transition t ON t.request_id=l.request_id
       LEFT JOIN family_transition_authorization b ON b.transition_id=t.id WHERE a.id=?`, [representation],
    );
    assert.equal(history[0]?.link_id, link);
    assert.equal(history[0]?.basis, null);
    assert.ok(history[0]?.revoked_at);
    const [retained] = await appDb.pool.execute<(RowDataPacket & { role: string; password_hash: string })[]>(
      'SELECT a.role,a.password_hash FROM account a JOIN session s ON a.id=s.account_id WHERE a.id=?', [legacyAccount],
    );
    assert.equal(retained[0]?.role, 'technical-admin');
    assert.equal(retained[0]?.password_hash, 'synthetic-password-hash');
    const [backfilled] = await appDb.pool.execute<(RowDataPacket & { id: string })[]>(
      'SELECT id FROM licence_history WHERE installation_id=?', [priorInstallation],
    );
    assert.equal(backfilled[0]?.id, priorLicence);
    await Promise.all([migrate(appDb.pool, 'nassij', nassijMigrations), migrate(appDb.pool, 'nassij', nassijMigrations)]);
    const [record] = await appDb.pool.query<RowDataPacket[]>("SELECT code FROM regulatory_profile WHERE code='prior-record'");
    assert.equal(record.length, 1);
    for (const filename of ['002-profile-catalogue.sql', '003-consolidation.sql', '004-identity.sql', '005-identity-consolidation.sql',
      '006-governance.sql', '007-governance-consolidation.sql', '008-notice-receipt.sql', '009-office-effect.sql', '010-deferred-office-requeue.sql',
      '011-started-office-neutralisation.sql',
      '012-activities.sql', '013-rule-proposals.sql', '014-finance.sql', '015-activities-controls.sql', '016-configuration.sql',
      '017-finance-controls.sql', '018-editions.sql', '019-identity-nin.sql', '021-mandatory-fees.sql',
      '022-tariffs.sql', '023-site.sql', '024-communication.sql',
      '025-site-events.sql', '026-takeover.sql', '028-section-perimeter.sql', '029-assets.sql', '030-archives.sql', '031-third-party-debts.sql',
      '032-registration-audience.sql', '033-member-cards.sql', '034-card-access.sql', '035-membership-renewal.sql', '036-asset-use.sql', '037-sport-catalogue.sql', '039-business-notice-outbox.sql', '040-asset-reservations.sql', '042-import-mappings.sql', '043-archive-files.sql', '044-request-engine.sql', '045-scanner-accounts.sql', '046-scanner-scopes.sql', '047-scanner-periods.sql', '048-reader-equipment.sql', '049-card-template.sql', '050-activity-tickets.sql', '051-ticket-event-entry.sql', '052-session-offer-attendance.sql', '053-registration-claim.sql', '054-participant-invitation-context.sql', '055-participant-attestations.sql', '056-sport-dossiers.sql', '057-sport-exams.sql', '058-sport-competitions.sql', '059-bank-statement.sql', '060-preparatory-structure.sql', '061-operator-request.sql', '062-funding-dossier.sql', '063-analytic-activity.sql', '064-installment-plan.sql', '065-document-register.sql', '066-reminder-rules.sql', '067-campaigns.sql', '068-planning-resources.sql', '069-data-requests.sql', '070-group-batches.sql', '071-accounts-editions.sql', '072-club-finance.sql', '073-site-draft.sql', '074-site-listing.sql', '075-site-thumbnail.sql', '076-site-settings-draft.sql', '077-beneficial-owners.sql', '078-operator-withdrawal.sql']) {
      await copyFile(new URL(filename, nassijMigrations), new URL(filename, target));
    }
    await writeFile(new URL(first, target), 'SELECT 1;');
    await assert.rejects(migrate(appDb.pool, 'nassij', target), /MIGRATION_CHANGED/);
    await assert.rejects(migrate(appDb.pool, 'licence', licenceMigrations), /DATABASE_REALM_MISMATCH/);
    await assert.rejects(migrate(commercial.pool, 'nassij', nassijMigrations), /DATABASE_REALM_MISMATCH/);
    await assert.rejects(commercial.pool.query('SELECT * FROM `' + appDb.config.database + '`.organisation'), {
      code: 'ER_TABLEACCESS_DENIED_ERROR',
    });
    await assert.rejects(appDb.pool.query('SELECT * FROM `' + commercial.config.database + '`.licence_issuance'), {
      code: 'ER_TABLEACCESS_DENIED_ERROR',
    });
    await assert.rejects(seedRecetteProfiles(appDb.pool, 'production'), /RECETTE_REQUIRED/);
    await seedRecetteProfiles(appDb.pool, 'recette');
    const available = await listProfiles(appDb.pool, civilToday(), 'recette');
    const pending = await listProfiles(appDb.pool, civilToday(), 'production');
    assert.equal(available.filter((profile) => profile.available).length, 6);
    assert.equal(pending.some((profile) => profile.available), false);
    await appDb.pool.execute(
      `INSERT INTO profile_version SELECT profile_code, 3, effective_from, effective_until, qualification, evidence, policy
       FROM profile_version WHERE profile_code='association-commune' AND version=2`,
    );
    assert.equal((await listProfiles(appDb.pool, civilToday(), 'recette'))
      .find((profile) => profile.code === 'association-commune')?.available, false);
  });

  await t.test('N0-08–N0-11 — service v2, catalogue éditeur, socle, export et transitions', async (sub) => {
    const appDb = await provision(sub, 'consolid');
    const [timeZone] = await appDb.pool.query<(RowDataPacket & { zone: string })[]>('SELECT @@session.time_zone AS zone');
    assert.equal(timeZone[0]?.zone, '+00:00');
    await migrate(appDb.pool, 'nassij', nassijMigrations);
    const productionKey = await generateKeyPair('EdDSA', { extractable: true });
    const id = randomUUID();
    const kid = 'production-synthetic';
    const now = Math.floor(Date.now() / 1000);
    const licenceId = randomUUID();
    const setupSecret = secret();
    const baseConfig = { mode: 'production' as const, origin: 'https://test.example.invalid',
      installationId: id, setupSecret, keys: new Map(), privateStorage: storage, proxyPeers: new Set(['127.0.0.1']) };
    const common = { version: 1, iat: now, iss: 'urn:nassij:editeur' };
    const trust = await licenceTrust({ ...common, sequence: 1, aud: 'nassij-licence-trust-v1',
      keys: [{ id: kid, spki: await exportSPKI(productionKey.publicKey), firstIssue: now - 86400 }],
      revokedKeys: [], revokedLicences: [], transferredLicences: [] });
    const proof = 'https://example.invalid/fictif';
    const profile = { code: 'association-commune', version: 7, from: '2020-01-01', until: null,
      nature: 'association', territory: 'commune', evidence: proof, documents: ['statutes'], purposes: ['culture'],
      minDisciplines: 0, maxDisciplines: 0, rules: [
        { feature: 'fiscal-periods', effect: 'required', source: 'fixture-law', article: 'Test 1', proof },
        { feature: 'seasons', effect: 'forbidden', source: 'fixture-law', article: 'Test 2', proof },
      ] };
    const packageData = { ...common, sequence: 1, aud: 'nassij-regulatory-v1',
      sources: [{ code: 'fixture-law', citation: 'Texte fictif de test', url: proof }], profiles: [profile] };
    const paths = { appRoot: root, migrations: nassijMigrations };
    const startApp = async (configuration: Parameters<typeof createAssociationApp>[1]) => {
      const app = await createAssociationApp(appDb.pool, configuration, paths);
      sub.after(() => app.close());
      return app;
    };
    const headers = { origin: baseConfig.origin, 'x-nassij-setup': setupSecret };
    const makeToken = (jti: string, options: ('hosting' | 'support')[] = [], exp = now + 3600,
      change?: { previousLicenceId: string; previousInstallationId: string; kind: 'renewal' | 'transfer' }) =>
      signLicenceV2({ version: 2, environment: 'production', iss: 'urn:nassij:licences:production',
        aud: 'nassij-installation', installationId: id, sub: id, jti,
        iat: now - 60, nbf: now - 60, exp, options, change }, productionKey.privateKey, kid);
    const valid = await makeToken(licenceId);
    // An unsigned SQL qualification has no effect even with a valid installation licence.
    await appDb.pool.execute("UPDATE profile_version SET qualification='qualified', evidence='fictif' WHERE version=1");
    await appDb.pool.execute("UPDATE profile_rule SET verification='verified' WHERE profile_version=1");
    const unapproved = await startApp({ ...baseConfig, trust });
    await assert.rejects(seedRecetteProfiles(appDb.pool, 'recette'), /INSTALLATION_MODE_MISMATCH/);
    await assert.rejects(createAssociationApp(appDb.pool, { ...baseConfig, mode: 'recette' }, paths), /INSTALLATION_MODE_MISMATCH/);
    const requestInstall = (app: typeof unapproved, payload: object) =>
      app.inject({ method: 'POST', url: '/api/v1/installation', headers, payload });
    const input = { ...baseInstallation, licence: valid, season: undefined, capabilities: [] };
    assert.equal((await requestInstall(unapproved, input)).json().error, 'PROFILE_UNQUALIFIED');

    const config = { ...baseConfig, trust, publication: regulatoryPublication(packageData) };
    const app = await startApp(config);
    assert.equal((await requestInstall(app, { ...input, fiscalYear: undefined })).json().error, 'PROFILE_FEATURE_REQUIRED');
    assert.equal((await requestInstall(app, {
      ...input, licence: await makeToken(randomUUID(), ['hosting', 'support']), season: baseInstallation.season,
    })).json().error, 'PROFILE_FEATURE_FORBIDDEN');
    assert.equal((await requestInstall(app, input)).statusCode, 201);
    const session = await app.inject({ method: 'POST', url: '/login', headers: { origin: baseConfig.origin }, payload: loginBody });
    const cookie = String(session.headers['set-cookie']).split(';')[0];
    assert.match(cookie ?? '', /^__Host-nassij=/);
    const auth = { origin: baseConfig.origin, cookie };
    const exportRequest = (service: typeof app, authHeaders: { origin: string; cookie?: string } = auth) =>
      service.inject({ method: 'POST', url: '/private/export', headers: authHeaders });
    assert.equal((await exportRequest(app, { origin: auth.origin })).statusCode, 401);
    assert.equal((await exportRequest(app, { ...auth, origin: 'https://other.example.invalid' })).statusCode, 403);
    const initial = await exportRequest(app);
    assert.equal(initial.statusCode, 200, initial.body);
    assert.equal(initial.json().periods[0].kind, 'fiscal-year');
    assert.equal(initial.json().context[0].version, 7);
    assert.equal(initial.body.includes(valid), false);
    assert.equal(initial.body.includes(loginBody.password), false);
    assert.equal((await app.inject({ url: '/private/audit', headers: auth })).statusCode, 200);

    const expired = await makeToken(licenceId, [], now - 1);
    await appDb.pool.execute('UPDATE installation SET licence_token=? WHERE singleton=1', [expired]);
    assert.match((await app.inject({ url: '/private', headers: auth })).body, /Licence expirée/);
    assert.equal((await exportRequest(app)).statusCode, 200);
    await appDb.pool.execute("UPDATE installation SET licence_token='invalide' WHERE singleton=1");
    assert.match((await app.inject({ url: '/private', headers: auth })).body, /Licence invalide/);
    assert.equal((await exportRequest(app)).statusCode, 200);
    const renewed = await makeToken(randomUUID(), [], now + 7200,
      { kind: 'renewal', previousInstallationId: id, previousLicenceId: licenceId });
    const renew = () => app.inject({ method: 'POST', url: '/private/licence', headers: auth, payload: { licence: renewed } });
    assert.doesNotMatch(String((await renew()).headers.location), /licenceError/);
    assert.match(String((await renew()).headers.location), /LICENCE_RENEWAL_CONFLICT/);
    const updated = (await exportRequest(app)).json();
    assert.equal(updated.licences.filter((entry: { action: string }) => entry.action === 'renewed').length, 1);

    const rewrite = regulatoryPublication({ ...packageData, sequence: 2,
      profiles: [{ ...profile, evidence: 'https://example.invalid/rewritten' }] });
    await assert.rejects(createAssociationApp(appDb.pool, { ...config, publication: rewrite }, paths), /PROFILE_VERSION_IMMUTABLE/);
    const retired = regulatoryPublication({ ...packageData, sequence: 2, profiles: [] });
    const retiredApp = await startApp({ ...config, publication: retired });
    const historical = (await exportRequest(retiredApp)).json().context[0];
    assert.equal(historical.version, 7);
    assert.equal(historical.evidence, proof);
    assert.ok(historical.publisher_snapshot);
    await assert.rejects(createAssociationApp(appDb.pool, config, paths), /EDITOR_RELEASE_ROLLBACK/);
    await assert.rejects(operatePeople(appDb.pool, config,
      { action: 'person.create', name: 'Fictif ancien processus', reference: 'RECETTE' },
      { channel: 'local', evidence: 'RECETTE' }), /REGULATORY_CONTEXT_STALE/);

    await appDb.pool.execute('DELETE FROM login_attempt');
    for (let index = 1; index <= 8; index++) {
      const denied = await retiredApp.inject({ method: 'POST', url: '/login',
        headers: { origin: baseConfig.origin, 'x-forwarded-for': '192.0.2.' + index },
        payload: { ...loginBody, password: 'mauvaise valeur' } });
      assert.equal(denied.statusCode, 401);
    }
    const limited = await retiredApp.inject({ method: 'POST', url: '/login',
      headers: { origin: baseConfig.origin, 'x-forwarded-for': '192.0.2.99' }, payload: loginBody });
    assert.equal(limited.statusCode, 429);
    assert.equal((await retiredApp.inject({ method: 'POST', url: '/logout', headers: auth })).statusCode, 303);
    assert.equal((await exportRequest(retiredApp)).statusCode, 401);
  });

  // Clubs are served by NASSIJ Pro only: their fixtures receive a recette lease bound to the test instance.
  async function proLease(id: string) {
    const response = await issuer.inject({
      method: 'POST', url: '/api/v3/recette/leases', headers: { authorization: 'Bearer ' + issueSecret },
      payload: { installationId: id, edition: 'pro', domain: origin, instanceKey: (await ensureInstanceKey(storage)).thumbprint },
    });
    assert.equal(response.statusCode, 201, response.body);
    return response.json<{ token: string }>().token;
  }

  for (const [index, scenario] of scenarios.entries()) {
    await t.test('installation et contrôle d’accès — ' + scenario.legalName, async (sub) => {
      const appDb = await provision(sub, 'profil' + index);
      await migrate(appDb.pool, 'nassij', nassijMigrations);
      await seedRecetteProfiles(appDb.pool, 'recette');
      const id = randomUUID();
      const setupSecret = secret();
      const token = scenario.profile?.startsWith('csa-') ? await proLease(id) : await issue(id);
      const config = { mode: 'recette' as const, origin, installationId: id, setupSecret, keys, privateStorage: storage };
      const app = await createAssociationApp(appDb.pool, config, { appRoot: root, migrations: nassijMigrations });
      sub.after(() => app.close());
      const arabic = await app.inject('/?lang=ar');
      assert.equal(arabic.statusCode, 200);
      assert.match(arabic.body, /lang="ar" dir="rtl"/);
      const headers = { origin, 'x-nassij-setup': setupSecret };
      const data = { ...baseInstallation, ...scenario, licence: token };
      const install = (payload: unknown, requestHeaders = headers) =>
        app.inject({ method: 'POST', url: '/api/v1/installation', headers: requestHeaders, payload: JSON.stringify(payload) });
      const jsonHeaders = { ...headers, 'content-type': 'application/json' };
      if (scenario.profile?.startsWith('csa-')) {
        // The legal profile never unlocks Pro: a historical or Essentiel licence does not install a club.
        assert.equal((await install({ ...data, licence: await issue(id) }, jsonHeaders)).json().error, 'LICENCE_EDITION_INCOMPATIBLE');
      }

      if (index === 0) {
        assert.equal((await install(data, { ...jsonHeaders, origin: 'https://other.example.invalid' })).statusCode, 403);
        assert.equal((await install(data, { ...jsonHeaders, 'x-nassij-setup': 'incorrect' })).statusCode, 403);
        assert.equal((await install({ ...data, territory: 'national' }, jsonHeaders)).json().error, 'PROFILE_INCONSISTENT');
        assert.equal((await install({ ...data, licence: await issue(randomUUID()) }, jsonHeaders)).json().error, 'LICENCE_INVALID');
        const payload = new URLSearchParams({
          setupSecret, licence: token, profile: data.profile, territory: data.territory, purpose: data.purpose,
          statutoryObject: data.statutoryObject, legalName: data.legalName, seat: data.seat, registration: data.registration,
          statutes: data.statutes, statutesDate: data.statutesDate, administrator: data.administrator, email: data.email,
          password: data.password, disciplines: '', accent: data.accent, 'technical-audit': 'yes', periods: 'yes',
          seasonStart: data.season.start, seasonEnd: data.season.end, fiscalStart: data.fiscalYear.start, fiscalEnd: data.fiscalYear.end,
        });
        const response = await app.inject({ method: 'POST', url: '/setup?lang=ar',
          headers: { origin, 'content-type': 'application/x-www-form-urlencoded' }, payload: payload.toString() });
        assert.equal(response.statusCode, 303, response.body);
      } else if (index === 1) {
        const results = await Promise.all([install(data, jsonHeaders), install(data, jsonHeaders)]);
        assert.deepEqual(results.map((result) => result.statusCode).sort(), [201, 409]);
      } else {
        const response = await install(data, jsonHeaders);
        assert.equal(response.statusCode, 201, response.body);
      }

      const [state] = await appDb.pool.query<(RowDataPacket & { profile_version: number; legal_name: string; object_category: string })[]>(
        'SELECT o.profile_version, o.object_category, a.legal_name FROM organisation o JOIN administrative_identity a ON a.organisation_id=o.id',
      );
      assert.equal(state.length, 1);
      assert.equal(state[0]?.profile_version, 2);
      assert.equal(state[0]?.legal_name, scenario.legalName);
      assert.equal(state[0]?.object_category, data.purpose);
      const isolatedPerson = await operatePeople(appDb.pool, config,
        { action: 'person.create', name: 'Dossier fictif de contrôle', reference: 'RECETTE' },
        { channel: 'local', evidence: 'RECETTE' });
      assert.ok('id' in isolatedPerson && typeof isolatedPerson.id === 'string');
      const [[kind]] = await appDb.pool.query<RowDataPacket[]>('SELECT profile_code FROM organisation');
      const admission = () => operatePeople(appDb.pool, config,
        { action: 'membership.admit', personId: isolatedPerson.id, reference: 'RECETTE' },
        { channel: 'local', evidence: 'RECETTE' });
      // A club contribution is owed: not even the local operator admits without a settlement in the books.
      if (String(kind!.profile_code).startsWith('csa-')) await assert.rejects(admission(), /PAYMENT_REQUIRED/);
      else assert.ok('id' in await admission());
      assert.equal((await app.inject('/private/audit')).statusCode, 401);
      assert.equal((await app.inject('/private/theme.css')).statusCode, 401);
      assert.equal((await app.inject('/private/statutes')).statusCode, 404);
      assert.equal((await app.inject({ method: 'POST', url: '/login', payload: loginBody })).statusCode, 403);
      assert.equal((await app.inject({ method: 'POST', url: '/login', headers: { origin },
        payload: { ...loginBody, password: 'wrong' } })).statusCode, 401);
      const ordered = await app.inject({ method: 'POST', url: '/login', headers: { origin }, payload: loginBody });
      assert.equal(ordered.statusCode, 303, ordered.body);
      const cookie = String(ordered.headers['set-cookie']).split(';')[0];
      assert.ok(cookie);
      const consolePage = await app.inject({ url: '/private?lang=ar', headers: { cookie } });
      assert.match(consolePage.body, /2026-09-01/);
      assert.doesNotMatch(consolePage.body, /RECETTE-STATUTS/);
      assert.equal((await app.inject({ url: '/private/audit', headers: { cookie } })).statusCode, 200);
      assert.equal((await app.inject({ method: 'POST', url: '/logout', headers: { origin, cookie } })).statusCode, 303);
      assert.equal((await app.inject({ url: '/private/audit', headers: { cookie } })).statusCode, 401);
      assert.equal((await install(data, jsonHeaders)).statusCode, 409);
    });
  }

  await t.test('structure en constitution : aucune preuve inventée, activité fermée jusqu’aux références réelles', async (sub) => {
    const appDb = await provision(sub, 'prep');
    await migrate(appDb.pool, 'nassij', nassijMigrations);
    await seedRecetteProfiles(appDb.pool, 'recette');
    const id = randomUUID();
    const setupSecret = secret();
    const config = { mode: 'recette' as const, origin, installationId: id, setupSecret, keys, privateStorage: storage };
    const app = await createAssociationApp(appDb.pool, config, { appRoot: root, migrations: nassijMigrations });
    sub.after(() => app.close());
    const { registration, statutes, statutesDate, ...known } = baseInstallation;
    const token = await issue(id);
    const api = (payload: unknown) => app.inject({ method: 'POST', url: '/api/v1/installation',
      headers: { origin, 'x-nassij-setup': setupSecret, 'content-type': 'application/json' }, payload: JSON.stringify(payload) });
    // A preparation carries no proof, and an ordinary installation cannot do without them.
    for (const payload of [{ ...known, preparing: true, registration }, { ...known, statutes, statutesDate }]) {
      assert.equal((await api({ ...payload, licence: token })).json().error, 'PROFILE_INCONSISTENT');
    }
    const form = new URLSearchParams({
      setupSecret, licence: token, installationMode: 'preparing', profile: known.profile, territory: known.territory,
      purpose: known.purpose, statutoryObject: known.statutoryObject, legalName: known.legalName, seat: known.seat,
      registration: '', statutes: '', statutesDate: '', administrator: known.administrator, email: known.email,
      password: known.password, disciplines: '', accent: known.accent, 'technical-audit': 'yes', periods: 'yes',
      seasonStart: known.season.start, seasonEnd: known.season.end, fiscalStart: known.fiscalYear.start,
      fiscalEnd: known.fiscalYear.end,
    });
    const installedResponse = await app.inject({ method: 'POST', url: '/setup?lang=ar',
      headers: { origin, 'content-type': 'application/x-www-form-urlencoded' }, payload: form.toString() });
    assert.equal(installedResponse.statusCode, 303, installedResponse.body);
    const create = () => operatePeople(appDb.pool, config,
      { action: 'person.create', name: 'Fondateur fictif', reference: 'RECETTE' }, { channel: 'local', evidence: 'RECETTE' });
    await assert.rejects(create(), /STRUCTURE_IN_CONSTITUTION/);
    const held = async () => (await appDb.pool.query<RowDataPacket[]>(`SELECT a.registration_ref,
      (SELECT COUNT(*) FROM statutes_version) AS statutes FROM administrative_identity a`))[0][0];
    assert.deepEqual({ ...await held() }, { registration_ref: null, statutes: 0 });
    const login = await app.inject({ method: 'POST', url: '/login', headers: { origin }, payload: loginBody });
    const cookie = String(login.headers['set-cookie']).split(';')[0]!;
    assert.match((await app.inject({ url: '/private?lang=ar', headers: { cookie } })).body, /منظمة قيد التأسيس/);
    const record = (fields: Record<string, string>, headers: Record<string, string> = { origin, cookie }) =>
      app.inject({ method: 'POST', url: '/private/constitution', payload: new URLSearchParams(fields).toString(),
        headers: { ...headers, 'content-type': 'application/x-www-form-urlencoded' } });
    const proofs = { registration, statutes, statutesDate, confirmation: 'yes' };
    assert.equal((await record(proofs, { origin })).statusCode, 401);
    assert.match(String((await record({ ...proofs, statutesDate: '2999-01-01' })).headers.location), /PROFILE_INCONSISTENT/);
    assert.match(String((await record({ registration, statutes, statutesDate })).headers.location), /INVALID_INPUT/);
    assert.deepEqual({ ...await held() }, { registration_ref: null, statutes: 0 });
    assert.equal((await record(proofs)).statusCode, 303);
    assert.deepEqual({ ...await held() }, { registration_ref: registration, statutes: 1 });
    assert.ok('id' in await create());
    assert.match(String((await record(proofs)).headers.location), /ALREADY_EXISTS/);
    assert.doesNotMatch((await app.inject({ url: '/private', headers: { cookie } })).body, /private\/constitution/);
  });

  await t.test('Lot 1 — identité, MFA, mandats, famille, export et secours local', async (sub) => {
    const appDb = await provision(sub, 'identity');
    await migrate(appDb.pool, 'nassij', nassijMigrations);
    await seedRecetteProfiles(appDb.pool, 'recette');
    const id = randomUUID();
    const now = Math.floor(Date.now() / 1000);
    const licence = await signLicenceV2({
      version: 2, installationId: id, sub: id, jti: randomUUID(), environment: 'recette',
      iss: 'urn:nassij:licences:recette', aud: 'nassij-installation', iat: now, nbf: now, exp: now + 3600, options: [],
    }, privateKey, keyId);
    const config = { mode: 'recette' as const, origin: 'http://127.0.0.1:' + await freePort(), installationId: id, setupSecret: secret(),
      keys, privateStorage: storage, identityKey: randomBytes(32) };
    const app = await createAssociationApp(appDb.pool, config, { appRoot: root, migrations: nassijMigrations });
    sub.after(() => app.close());
    const setup = await app.inject({ method: 'POST', url: '/api/v1/installation',
      headers: { origin: config.origin, 'x-nassij-setup': config.setupSecret }, payload: { ...baseInstallation, licence } });
    assert.equal(setup.statusCode, 201, setup.body);
    assert.equal((await app.inject({ method: 'POST', url: '/login', headers: { origin: config.origin }, payload: loginBody })).statusCode, 401);
    await identityScenarios(app, appDb.pool, config, appDb.config, root);

  });

  await t.test('D-135 — actes opérateur proposés au navigateur et contresignés', async (sub) => {
    const appDb = await provision(sub, 'operator');
    await migrate(appDb.pool, 'nassij', nassijMigrations);
    await seedRecetteProfiles(appDb.pool, 'recette');
    const id = randomUUID();
    const now = Math.floor(Date.now() / 1000);
    const licence = await signLicenceV2({
      version: 2, installationId: id, sub: id, jti: randomUUID(), environment: 'recette',
      iss: 'urn:nassij:licences:recette', aud: 'nassij-installation', iat: now, nbf: now, exp: now + 3600, options: [],
    }, privateKey, keyId);
    const config = { mode: 'recette' as const, origin, installationId: id, setupSecret: secret(),
      keys, privateStorage: storage, identityKey: randomBytes(32) };
    const app = await createAssociationApp(appDb.pool, config, { appRoot: root, migrations: nassijMigrations });
    sub.after(() => app.close());
    const setup = await app.inject({ method: 'POST', url: '/api/v1/installation',
      headers: { origin, 'x-nassij-setup': config.setupSecret }, payload: { ...baseInstallation, licence } });
    assert.equal(setup.statusCode, 201, setup.body);
    await operatorScenarios(app, appDb.pool, config);
  });

  // A real instance stays closed to governance until an authenticated publication qualifies it.
  async function productionGovernance(pool: Awaited<ReturnType<typeof provision>>['pool'], config: Parameters<typeof createAssociationApp>[1]) {
    const rules = recetteFramework('association');
    const record = () => operateGovernance(pool, config, {
      action: 'framework.record', effectiveFrom: '2026-01-01', reference: 'RECETTE-PRODUCTION', rules,
    }, { channel: 'local', evidence: 'RECETTE-OPERATEUR' });
    await assert.rejects(record(), /GOVERNANCE_SOURCE_UNQUALIFIED/);
    // Marking sources as verified locally qualifies nothing, even for a law the publication cites.
    for (const source of rules.sources) source.verification = 'verified';
    await assert.rejects(record(), /GOVERNANCE_SOURCE_UNQUALIFIED/);
    Object.assign(rules, JSON.parse(JSON.stringify(rules).replaceAll('loi-12-06', 'fiction-recovery')));
    await assert.rejects(record(), /GOVERNANCE_QUALIFICATION_REQUIRED/);
  }

  for (const scope of ['recovery', 'familyauth'] as const) {
    await t.test(scope === 'recovery' ? 'N1-07 — récupération, MFA et archives indépendants' :
      'N1-08/N1-09 — représentation et fondements des décisions', async (sub) => {
      const appDb = await provision(sub, scope);
      await migrate(appDb.pool, 'nassij', nassijMigrations);
      const id = randomUUID();
      const now = Math.floor(Date.now() / 1000);
      const environment = scope === 'recovery' ? 'production' : 'recette';
      const signingKeyId = environment === 'production' ? 'production-recovery-fixture' : keyId;
      let regulation: Parameters<typeof createAssociationApp>[1]['publication'];
      let trust: Parameters<typeof createAssociationApp>[1]['trust'];
      if (environment === 'production') {
        const manifest = { version: 1, iat: now, iss: 'urn:nassij:editeur', sequence: 1 };
        const proof = 'https://example.invalid/recette';
        trust = await licenceTrust({ ...manifest, aud: 'nassij-licence-trust-v1',
          keys: [{ id: signingKeyId, spki: await exportSPKI(publicKey), firstIssue: now - 86400 }],
          revokedKeys: [], revokedLicences: [], transferredLicences: [] });
        regulation = regulatoryPublication({ ...manifest, aud: 'nassij-regulatory-v1',
          sources: [{ code: 'fiction-recovery', citation: 'Référence fictive de recette', url: proof }],
          profiles: [{
            code: 'association-commune', version: 7, from: '2020-01-01', until: null,
            nature: 'association', territory: 'commune', evidence: proof, documents: ['statutes'], purposes: ['culture'],
            minDisciplines: 0, maxDisciplines: 0,
            rules: [{ feature: 'seasons', effect: 'optional', source: 'fiction-recovery', article: 'Test', proof }],
          }],
        });
      } else {
        await seedRecetteProfiles(appDb.pool, 'recette');
      }
      const grant = (expiry: number) => signLicenceV2({
        version: 2, installationId: id, sub: id, jti: randomUUID(), environment,
        iss: 'urn:nassij:licences:' + environment, aud: 'nassij-installation', iat: now - 120, nbf: now - 120,
        exp: expiry, options: [],
      }, privateKey, signingKeyId);
      const config: Parameters<typeof createAssociationApp>[1] = { mode: environment, origin: environment === 'production' ? 'https://test.example.invalid' : origin,
        installationId: id, setupSecret: secret(), keys, privateStorage: storage, identityKey: randomBytes(32),
        trust, publication: regulation };
      const app = await createAssociationApp(appDb.pool, config, { appRoot: root, migrations: nassijMigrations });
      sub.after(() => app.close());
      const setup = await app.inject({ method: 'POST', url: '/api/v1/installation',
        headers: { origin: config.origin, 'x-nassij-setup': config.setupSecret },
        payload: { ...baseInstallation, licence: await grant(now + 3600) } });
      assert.equal(setup.statusCode, 201, setup.body);
      if (scope === 'recovery') {
        await productionGovernance(appDb.pool, config);
        await recoveryConsolidation(app, appDb.pool, config, appDb.config, root, await grant(now - 1));
      } else {
        await familyAndDecisionConsolidation(app, appDb.pool, config);
      }
    });
  }

  for (const baselineVersion of [6, 7, 8]) {
    await t.test('N2-14 — mandats différés d’une base 00' + baselineVersion, async (sub) => {
      await deferredOfficeUpgrade(await provision(sub, 'deferred' + baselineVersion), storage, baselineVersion);
    });
  }

  await t.test('NC-01 — règles enregistrées en avance sur une base 015', async (sub) => {
    await scheduledRuleUpgrade(await provision(sub, 'scheduled'), storage);
  });

  await t.test('N4 — montée de version d’une finance 016', async (sub) => {
    await financeUpgrade(await provision(sub, 'finup'), storage);
  });

  await t.test('processus compilés autonomes, arrêt du serveur de licences', async (sub) => {
    const appDb = await provision(sub, 'smoke');
    await migrate(appDb.pool, 'nassij', nassijMigrations);
    await seedRecetteProfiles(appDb.pool, 'recette');
    const appPort = await freePort();
    const licencePort = await freePort();
    const id = randomUUID();
    const publicPem = await exportSPKI(publicKey);
    const privatePem = await exportPKCS8(privateKey);
    const childEnv = (prefix: string, connection: typeof appDb.config) => ({
      [prefix + '_DB_HOST']: connection.host, [prefix + '_DB_PORT']: String(connection.port),
      [prefix + '_DB_NAME']: connection.database, [prefix + '_DB_USER']: connection.user,
      [prefix + '_DB_PASSWORD']: connection.password,
    });
    async function start(entry: string, env: NodeJS.ProcessEnv, httpPort: number) {
      const child = spawn(process.execPath, [entry], { cwd: root, env: { ...env, PORT: String(httpPort) } });
      const closed = once(child, 'close');
      sub.after(async () => {
        child.kill();
        await closed;
      });
      let stderr = '';
      child.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString(); });
      child.stdout.resume();
      for (let attempt = 0; attempt < 50; attempt++) {
        if (child.exitCode !== null) throw new Error('Build process exited: ' + stderr);
        try {
          const ready = await fetch('http://127.0.0.1:' + httpPort + '/health', { signal: AbortSignal.timeout(200) });
          if (ready.ok) return child;
        } catch {
          // A process is ready only after its health route answers.
        }
        await delay(100);
      }
      throw new Error('Build process not ready: ' + stderr);
    }
    const setupSecret = secret();
    const childOrigin = 'http://127.0.0.1:' + appPort;
    const commercialChild = await start('dist/releases/licence-server/apps/licence-server/src/main.js', {
      ...childEnv('LICENCE', commercial.config),
      LICENCE_MODE: 'recette', LICENCE_RECETTE_KEY_ID: keyId,
      LICENCE_RECETTE_PRIVATE_KEY: privatePem, LICENCE_RECETTE_ISSUE_SECRET: issueSecret,
    }, licencePort);
    const response = await fetch('http://127.0.0.1:' + licencePort + '/api/v2/recette/licences', {
      method: 'POST', headers: { authorization: 'Bearer ' + issueSecret, 'content-type': 'application/json' },
      body: JSON.stringify({ version: 2, installationId: id, options: [] }),
    });
    assert.equal(response.status, 201);
    const grant = await response.json() as { token: string };
    const stopped = once(commercialChild, 'close');
    commercialChild.kill();
    await stopped;
    await start('dist/releases/nassij/apps/nassij/src/main.js', {
      ...childEnv('NASSIJ', appDb.config), NASSIJ_MODE: 'recette', NASSIJ_PUBLIC_ORIGIN: childOrigin,
      NASSIJ_INSTALLATION_ID: id, NASSIJ_SETUP_SECRET: setupSecret, NASSIJ_PRIVATE_STORAGE: storage,
      NASSIJ_LICENCE_PUBLIC_KEYS: JSON.stringify({ [keyId]: publicPem }),
    }, appPort);
    const executablePath = process.env.NASSIJ_TEST_CHROME;
    assert.ok(executablePath, 'NASSIJ_TEST_CHROME est nécessaire pour le parcours navigateur');
    const browser = await chromium.launch({ executablePath, headless: true });
    sub.after(() => browser.close());
    const browserContext = await browser.newContext({ viewport: { width: 375, height: 780 } });
    const page = await browserContext.newPage();
    page.setDefaultTimeout(8000);
    await page.goto(childOrigin + '/?lang=ar');
    assert.equal(await page.locator('html').getAttribute('dir'), 'rtl');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.getByRole('link', { name: 'Français' }).click();
    const axe = async () => {
      const report = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      assert.deepEqual(report.violations.map((entry) => entry.id), []);
    };
    await axe();
    const next = page.getByRole('button', { name: 'Suivant' });
    await next.focus();
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Licence');
    await axe();
    await page.getByLabel('Secret d’installation').fill(setupSecret);
    await page.getByLabel('Licence signée').fill(grant.token);
    await next.click();
    await page.getByLabel('Profil réglementaire').selectOption(baseInstallation.profile);
    await page.getByLabel('Portée', { exact: true }).selectOption(baseInstallation.territory);
    await page.getByLabel('Domaine').selectOption(baseInstallation.purpose);
    for (const [label, value] of [
      ['Objet statutaire', baseInstallation.statutoryObject], ['Dénomination', baseInstallation.legalName],
      ['Siège', baseInstallation.seat], ['Référence d’enregistrement', baseInstallation.registration],
      ['Référence des statuts', baseInstallation.statutes], ['Date d’effet des statuts', baseInstallation.statutesDate],
    ] as const) {
      // The identity fields are on the step after the profile.
      if (label === 'Objet statutaire') {
        await next.click();
        await page.getByLabel('Situation de l’organisation').selectOption('new');
      }
      await page.getByLabel(label, { exact: true }).fill(value);
    }
    await next.click();
    await page.getByLabel('Début d’exercice').fill('2026-01-01');
    await page.getByLabel('Fin d’exercice').fill('2026-12-31');
    await next.click();
    await page.getByLabel('Nom', { exact: true }).fill(baseInstallation.administrator);
    await page.getByLabel('Adresse électronique').fill(loginBody.email);
    await page.getByLabel('Mot de passe (15 caractères minimum)').fill(loginBody.password);
    await next.click();
    assert.match(await page.locator('#setup-summary').innerText(), new RegExp(baseInstallation.legalName));
    await axe();
    // An interrupted entry resumes without the secret, the licence or the password.
    await page.reload();
    const draft = await page.evaluate(() => Object.values(localStorage).join(''));
    for (const hidden of [setupSecret, grant.token, loginBody.password]) assert.equal(draft.includes(hidden), false);
    await page.getByText('Saisie reprise depuis ce navigateur.').waitFor();
    await page.getByLabel('Secret d’installation').fill(setupSecret);
    await page.getByLabel('Licence signée').fill(grant.token);
    await next.click();
    assert.equal(await page.getByLabel('Profil réglementaire').inputValue(), baseInstallation.profile);
    for (let step = 0; step < 3; step += 1) await next.click();
    await page.getByLabel('Mot de passe (15 caractères minimum)').fill(loginBody.password);
    await next.click();
    const [setupResult] = await Promise.all([
      page.waitForResponse((response) => new URL(response.url()).pathname === '/setup' &&
        response.request().method() === 'POST'),
      page.getByRole('button', { name: 'Vérifier et finaliser' }).click(),
    ]);
    assert.equal(setupResult.status(), 303,
      setupResult.status() === 403 ? 'Le navigateur a reçu un refus d’origine pour le formulaire.' : undefined);
    await page.getByRole('heading', { name: 'Connexion technique' }).waitFor();
    assert.equal(await page.evaluate(() => localStorage.length), 0);
    await page.getByLabel('Adresse électronique').fill(loginBody.email);
    await page.getByLabel('Mot de passe').fill(loginBody.password);
    await page.getByRole('button', { name: 'Se connecter' }).click();
    await page.getByRole('heading', { name: 'Console technique' }).waitFor();
    await axe();
    await page.getByRole('link', { name: 'Journal technique' }).click();
    await page.getByRole('heading', { name: 'Journal technique' }).waitFor();
    assert.match(await page.locator('main').innerText(), /Installation terminée/);
    const privateFixture = 'private-recette.txt';
    await writeFile(join(storage, privateFixture), 'confidentiel fictif', { mode: 0o600 });
    assert.equal((await fetch(childOrigin + '/' + privateFixture)).status, 404);
  });

  const [emissions] = await commercial.pool.query<(RowDataPacket & { total: number })[]>('SELECT COUNT(*) AS total FROM licence_issuance');
  assert.equal(Number(emissions[0]?.total), 8);
});

test('Recettes métier sur MariaDB : gouvernance, activités, finance, imports et sport', { timeout: 720_000 }, async (t) => {
  const { provision, storage } = await testDatabase(t);
  const { privateKey, publicKey } = await generateKeyPair('EdDSA');
  const keys = new Map([[keyId, publicKey]]);
  for (const [scenario, kind] of [...[scenarios[2]!, scenarios[0]!].flatMap((item) => (['gov', 'audit', 'act', 'fin', 'imp', 'imp-pro', 'fin-pro'] as const).filter(kind=>(kind!=='imp-pro'&&kind!=='fin-pro')||!('profile' in item)).map((kind) => [item, kind] as const)), [scenarios[4]!, 'gov'] as const, [scenarios[4]!, 'audit'] as const, [scenarios[4]!, 'sport'] as const, [scenarios[4]!, 'sport-dossiers'] as const, [scenarios[4]!, 'sport-exams'] as const, [scenarios[4]!, 'sport-competitions'] as const, [scenarios[0]!, 'ben'] as const, [scenarios[4]!, 'ben'] as const]) {
    const sport = 'profile' in scenario;
    const omnisport = 'profile' in scenario && scenario.profile === 'csa-omnisports';
    const title = { ben: 'ED-016 — bénéficiaires effectifs — ', gov: 'Lot 2 — gouvernance — ', audit: 'Lot 2 — audit N2-04 à N2-09 — ', act: 'Lot 3 — activités et inscriptions — ', fin: 'Lot 4 — finance — ',
      sport: 'S1 ED-028 — catalogue omnisport — ', 'sport-dossiers': 'S2 ED-029 — dossiers sportifs — ', 'sport-exams': 'S3 ED-030 — examens de grade — ', 'sport-competitions': 'S4 ED-031 — compétitions et déplacements — ', imp: 'Reprise — vérification des fichiers importés — ', 'imp-pro': 'Reprise Pro puis Gratuit — ', 'fin-pro': 'Lot 4 — association Pro — ' }[kind];
    await t.test(title + scenario.legalName, async (sub) => {
      const appDb = await provision(sub, (kind === 'audit' ? 'aud' : kind==='imp-pro'?'imppro':kind==='fin-pro'?'finpro':
        kind==='sport-dossiers'?'dossiers':kind==='sport-exams'?'examens':kind==='sport-competitions'?'competition':kind) + (sport ? omnisport && (kind==='gov'||kind==='audit') ? 'omni' : 'csa' : 'asso'));
      await migrate(appDb.pool, 'nassij', nassijMigrations);
      await seedRecetteProfiles(appDb.pool, 'recette');
      const id = randomUUID();
      const now = Math.floor(Date.now() / 1000);
      const instanceKey = (await ensureInstanceKey(storage)).thumbprint;
      const common = { installationId: id, sub: id, environment: 'recette' as const,
        iss: 'urn:nassij:licences:recette', aud: 'nassij-installation' as const, iat: now - 120, nbf: now - 120 };
      // Activities use a Pro lease. Other association scenarios still cover historical common-only licences.
      const freeLicence = (expiry: number) => signLicenceV2(
        { ...common, version: 2, jti: randomUUID(), exp: expiry, options: [] }, privateKey, keyId);
      const sign = (expiry: number) => sport || kind === 'act' || kind === 'imp-pro' || kind === 'fin-pro' ? signLease({
        ...common, version: 3, jti: randomUUID(), exp: expiry, titleId: randomUUID(), holderId: randomUUID(), edition: 'pro',
        term: 'annual', titleUntil: expiry, softwareVersion: '0.1.0', domain: '127.0.0.1', instanceKey, generation: 1,
      }, privateKey, keyId) : freeLicence(expiry);
      const config = { mode: 'recette' as const, origin: 'http://127.0.0.1:' + await freePort(), installationId: id,
        setupSecret: secret(), keys, privateStorage: storage, instanceKey, identityKey: randomBytes(32) };
      const app = await createAssociationApp(appDb.pool, config, { appRoot: root, migrations: nassijMigrations });
      sub.after(() => app.close());
      const setup = await app.inject({ method: 'POST', url: '/api/v1/installation',
        headers: { origin: config.origin, 'x-nassij-setup': config.setupSecret },
        payload: { ...baseInstallation, ...scenario, licence: await sign(now + 3600) } });
      assert.equal(setup.statusCode, 201, setup.body);
      const nature = !sport ? 'association' : omnisport ? 'csa-omnisports' : 'csa-unisport';
      if (kind === 'imp' || kind === 'imp-pro') await importScenarios(app, appDb.pool, config, Boolean(sport), kind==='imp-pro'?await freeLicence(now+3600):undefined);
      else if (kind === 'ben') await beneficiaryScenarios(app, appDb.pool, config, await sign(now - 1));
      else if (kind === 'fin' || kind === 'fin-pro') await financeScenarios(app, appDb.pool, config, sport || kind==='fin-pro');
      else if (kind === 'act') await activityScenarios(app, appDb.pool, config, Boolean(sport), await sign(now - 1),
        sport ? undefined : await freeLicence(now + 3600));
      else if (kind === 'sport') await sportCatalogueScenarios(app, appDb.pool, config, await sign(now - 1));
      else if (kind === 'sport-dossiers') await sportDossierScenarios(app, appDb.pool, config, await sign(now - 1));
      else if (kind === 'sport-exams') await sportExamScenarios(app, appDb.pool, config, await sign(now - 1));
      else if (kind === 'sport-competitions') await sportCompetitionScenarios(app, appDb.pool, config, await sign(now - 1));
      else if (kind === 'audit') await governanceAudit(app, appDb.pool, config, nature);
      else await governanceScenarios(app, appDb.pool, config, nature, await sign(now - 1));
    });
  }
});
