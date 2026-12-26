// Preparation of an installation: the file of secrets written before the first start.
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { parseEnv } from 'node:util';
import { associationConfig } from '../apps/nassij/src/config.ts';
import { prepareInstallation } from '../apps/nassij/src/preflight.ts';
import { licenceConfig } from '../apps/licence-server/src/config.ts';

test('préparation : secrets distincts, fichier réservé à son propriétaire, jamais écrasé', async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'nassij-install-test-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const appRoot = join(folder, 'app');
  await mkdir(appRoot);
  const prepare = (name: string, origin = 'https://club.example.dz') => prepareInstallation({
    envFile: join(folder, name), storage: join(folder, name + '-private'), origin, appRoot });

  await prepare('first.env');
  await prepare('second.env');
  assert.equal((await stat(join(folder, 'first.env'))).mode & 0o777, 0o600);
  assert.equal((await stat(join(folder, 'first.env-private'))).mode & 0o777, 0o700);
  const first = parseEnv(await readFile(join(folder, 'first.env'), 'utf8'));
  const second = parseEnv(await readFile(join(folder, 'second.env'), 'utf8'));
  for (const name of ['NASSIJ_INSTALLATION_ID', 'NASSIJ_SETUP_SECRET', 'NASSIJ_IDENTITY_KEY']) {
    assert.ok(first[name] && first[name] !== second[name], name);
  }
  // What it wrote is accepted by the application, in production, with no local signing key.
  const config = await associationConfig(first as NodeJS.ProcessEnv);
  assert.equal(config.mode, 'production');
  assert.equal(config.origin, 'https://club.example.dz');
  assert.equal(config.identityKey?.length, 32);

  await writeFile(join(folder, 'kept.env'), 'precious\n');
  await assert.rejects(prepare('kept.env'), /ALREADY_PREPARED/);
  assert.equal(await readFile(join(folder, 'kept.env'), 'utf8'), 'precious\n');
  await assert.rejects(prepare('clear.env', 'http://club.example.dz'), /INVALID_PUBLIC_ORIGIN/);
  // Secrets and private files never go inside the application folder, which a host may serve.
  await assert.rejects(prepareInstallation({ envFile: join(appRoot, 'x.env'), storage: join(folder, 's'),
    origin: 'https://club.example.dz', appRoot }), /MUST_BE_OUTSIDE_APP/);
  await assert.rejects(prepareInstallation({ envFile: join(folder, 'y.env'), storage: join(appRoot, 'private'),
    origin: 'https://club.example.dz', appRoot }), /MUST_BE_OUTSIDE_APP/);
});

test('serveur de licences derrière un mandataire : seules les adresses déclarées sont crues', async () => {
  const { privateKey } = generateKeyPairSync('ed25519', { publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
  const env = { LICENCE_MODE: 'recette', LICENCE_RECETTE_KEY_ID: 'recette-mandataire', LICENCE_RECETTE_PRIVATE_KEY: privateKey,
    LICENCE_RECETTE_ISSUE_SECRET: 's'.repeat(32) };
  const read = async (extra: object) => {
    const config = await licenceConfig({ ...env, ...extra });
    return config.mode === 'recette' ? [...config.proxyPeers] : [];
  };
  assert.deepEqual(await read({}), []);
  assert.deepEqual(await read({ LICENCE_TRUSTED_PROXY_IPS: '127.0.0.1, ::1' }), ['127.0.0.1', '::1']);
  await assert.rejects(read({ LICENCE_TRUSTED_PROXY_IPS: 'proxy.example' }));
});
