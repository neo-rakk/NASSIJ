// The public site on real MariaDB and in a real browser, for a fictive association and a fictive club.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { generateKeyPair } from 'jose';
import { createConnection } from 'mysql2/promise';
import { createAssociationApp } from '../../apps/nassij/src/app.ts';
import { ensureInstanceKey } from '../../apps/nassij/src/instance.ts';
import { signLicenceV2 } from '../../packages/contracts/src/licence-v2.ts';
import { signLease } from '../../packages/contracts/src/licence-v3.ts';
import { migrate, openDatabase } from '../../packages/shared/src/database.ts';
import { seedRecetteProfiles } from '../../apps/nassij/src/recette-profiles.ts';
import { baseInstallation, scenarios } from '../scenarios.ts';
import { communicationScenarios } from './communication-scenarios.ts';
import { cardsScenarios } from './cards-scenarios.ts';
import { siteScenarios } from './site-scenarios.ts';

const root = fileURLToPath(new URL('../../', import.meta.url));
const migrations = new URL('../../apps/nassij/migrations/', import.meta.url);
const keyId = 'recette-site';

async function freePort() {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const address = probe.address();
  probe.close();
  await once(probe, 'close');
  if (!address || typeof address === 'string') throw new Error('Test port unavailable');
  return address.port;
}

test('lot 5 — site public : droits, audiences, images, navigateur', { timeout: 180_000 }, async (t) => {
  const server = { host: process.env.NASSIJ_TEST_DB_HOST ?? '127.0.0.1', port: Number(process.env.NASSIJ_TEST_DB_PORT ?? 3306) };
  const password = process.env.NASSIJ_TEST_DB_PASSWORD;
  assert.ok(password, 'NASSIJ_TEST_DB_PASSWORD is required for the dedicated test server');
  const admin = await createConnection({ ...server, user: process.env.NASSIJ_TEST_DB_USER ?? 'root', password });
  const cleanup: Array<() => Promise<unknown>> = [() => admin.end()];
  t.after(async () => {
    for (const step of cleanup.reverse()) await step();
  });
  const storage = await mkdtemp(join(tmpdir(), 'nassij-site-test-'));
  cleanup.push(() => rm(storage, { recursive: true, force: true }));
  const { privateKey, publicKey } = await generateKeyPair('EdDSA');
  const keys = new Map([[keyId, publicKey]]);

  const suites = [siteScenarios, communicationScenarios, cardsScenarios];
  const matrix = [scenarios[0]!, scenarios[2]!].flatMap((item) => suites.map((suite) =>
    ({scenario:item, run:suite, pro:'profile' in item})));
  matrix.push({scenario:scenarios[0]!,run:cardsScenarios,pro:true});
  for (const {scenario,run,pro} of matrix) {
    const sport = 'profile' in scenario;
    await t.test(run.name + ' — ' + scenario.legalName + (pro ? ' (Pro)' : ' (Gratuit)'), async (sub) => {
      const name = 'nassij_site_' + randomBytes(5).toString('hex');
      const user = name.slice(7);
      const accountPassword = randomBytes(24).toString('hex');
      await admin.query('CREATE DATABASE `' + name + '` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
      await admin.query(`CREATE USER '${user}'@'%' IDENTIFIED BY ?`, [accountPassword]);
      await admin.query('GRANT ALL ON `' + name + "`.* TO '" + user + "'@'%'");
      const pool = openDatabase({ ...server, database: name, user, password: accountPassword });
      sub.after(async () => {
        await pool.end();
        await admin.query('DROP DATABASE IF EXISTS `' + name + '`');
        await admin.query(`DROP USER IF EXISTS '${user}'@'%'`);
      });
      await migrate(pool, 'nassij', migrations);
      await seedRecetteProfiles(pool, 'recette');
      const id = randomUUID();
      const now = Math.floor(Date.now() / 1000);
      const instanceKey = (await ensureInstanceKey(storage)).thumbprint;
      const common = { installationId: id, sub: id, environment: 'recette' as const,
        iss: 'urn:nassij:licences:recette', aud: 'nassij-installation' as const, iat: now - 120, nbf: now - 120 };
      const sign = (expiry: number, paid = pro) => paid ? signLease({
        ...common, version: 3, jti: randomUUID(), exp: expiry, titleId: randomUUID(), holderId: randomUUID(), edition: 'pro',
        term: 'annual', titleUntil: expiry, softwareVersion: '0.1.0', domain: '127.0.0.1', instanceKey, generation: 1,
      }, privateKey, keyId) : signLicenceV2({ ...common, version: 2, jti: randomUUID(), exp: expiry, options: [] }, privateKey, keyId);
      const config = { mode: 'recette' as const, origin: 'http://127.0.0.1:' + await freePort(), installationId: id,
        setupSecret: randomBytes(24).toString('hex'), keys, privateStorage: storage, instanceKey, identityKey: randomBytes(32),
        officialSite: 'https://nassij.example.invalid', clientPortal: 'https://nassij.example.invalid/compte' };
      const app = await createAssociationApp(pool, config, { appRoot: root, migrations });
      sub.after(() => app.close());
      const setup = await app.inject({ method: 'POST', url: '/api/v1/installation',
        headers: { origin: config.origin, 'x-nassij-setup': config.setupSecret },
        payload: { ...baseInstallation, ...scenario, licence: await sign(now + 3600) } });
      assert.equal(setup.statusCode, 201, setup.body);
      if (run === cardsScenarios && !pro) {
        // Signed local licence fixtures, not a commercial payment or migration.
        await cardsScenarios(app, pool, config, await sign(now - 1), false, async (edition) => {
          await pool.execute('UPDATE installation SET licence_token=? WHERE singleton=1', [await sign(now + 3600, edition === 'pro')]);
        });
      } else await run(app, pool, config, await sign(now - 1), run === cardsScenarios ? pro : sport);
    });
  }
});
