// Activation, lease renewal and release, run by the operator (or a scheduled task for renewal). No permanent worker.
import { randomUUID } from 'node:crypto';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { SignJWT } from 'jose';
import { z } from 'zod';
import { canonicalDomain } from '../../../packages/contracts/src/domain.ts';
import type { Nature } from '../../../packages/contracts/src/editions.ts';
import { readNotice } from '../../../packages/contracts/src/licence-v3.ts';
import { transaction } from '../../../packages/shared/src/database.ts';
import { RequestError } from '../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from './config.ts';
import { ensureInstanceKey, writeChallenge } from './instance.ts';
import { assessLicence, editorKeys, licenceServesNature } from './licensing.ts';
import { publisherCheckpoint } from './publisher.ts';
import { applyLicence } from './records.ts';
import { cacheUpdate, runningVersion } from './update-availability.ts';

const activationFile = z.strictObject({
  activationId: z.uuid(), server: z.url(), renewedAt: z.iso.datetime().optional(), attemptedAt: z.iso.datetime().optional(),
});
type Activation = z.infer<typeof activationFile>;
export type Store = { read(): Promise<Activation | undefined>; write(value: Activation): Promise<void> };

// Kept beside the instance key, outside the database: a restored backup does not restore an activation.
export function activationStore(privateStorage: string): Store {
  const path = join(privateStorage, 'activation.json');
  return {
    read: async () => {
      const source = await readFile(path, 'utf8').catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error;
        return undefined;
      });
      return source === undefined ? undefined : activationFile.parse(JSON.parse(source));
    },
    write: async (value) => {
      const temporary = path + '.' + randomUUID();
      try {
        await writeFile(temporary, JSON.stringify(value), { mode: 0o600, flag: 'wx' });
        await rename(temporary, path);
      } finally {
        await rm(temporary, { force: true });
      }
    },
  };
}

type LicencePath = '/api/v1/activations' | '/api/v1/activations/confirm' | '/api/v1/leases' | '/api/v1/releases';

function requestPublisher(server: string, path: LicencePath | '/api/v1/updates/archives', body: object) {
  return fetch(server + path, {
    method: 'POST', redirect: 'error',
    signal: AbortSignal.timeout(path === '/api/v1/updates/archives' ? 120_000 : 20_000),
    headers: { 'content-type': 'application/json', 'accept-encoding': 'identity' }, body: JSON.stringify(body),
  });
}

async function call(server: string, path: LicencePath, body: object) {
  const response = await requestPublisher(server, path, body);
  const answer = await response.json() as { error?: unknown };
  // Only the server's error code is repeated, never its text.
  if (!response.ok) throw new Error(/^[A-Z_]{3,40}$/.test(String(answer.error)) ? String(answer.error) : 'LICENCE_SERVER_REFUSED');
  return answer as Record<string, unknown>;
}

function licenceServer(value: string, mode: AssociationConfig['mode']) {
  const url = new URL(value);
  const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(mode === 'recette' && loopback && url.protocol === 'http:')) {
    throw new Error('LICENCE_SERVER_MUST_USE_HTTPS');
  }
  if (url.username || url.password || url.search || url.hash) throw new Error('INVALID_PUBLISHER_URL');
  // The publisher may serve its licence service from a sub-directory.
  return url.origin + url.pathname.replace(/\/+$/, '');
}

async function signed(config: AssociationConfig, activationId: string, purpose: 'confirm' | 'renew' | 'release',
  expectedNature?: Nature) {
  const key = await ensureInstanceKey(config.privateStorage);
  const updatesFrom = purpose === 'renew' ? await runningVersion() : undefined;
  const claims = purpose === 'release' ? { activationId } : { activationId, profileBinding: true, expectedNature, updatesFrom };
  return new SignJWT(claims).setProtectedHeader({ alg: 'EdDSA', typ: 'nassij-instance-request+jwt' })
    .setAudience(purpose).setIssuedAt().setJti(randomUUID()).sign(key.privateKey);
}

const answer = z.union([
  z.object({ token: z.string(), leaseUntil: z.iso.datetime().optional(), titleUntil: z.iso.datetime().optional(),
    updateManifest: z.unknown().optional() }),
  z.object({ notice: z.string() }),
]);
type Issued = Extract<z.infer<typeof answer>, { token: string }>;

// Records a lease in an installed instance; before installation it is returned to be pasted in the assistant.
// The result keeps the two ends apart: the lease (technical, renewed daily) and the title (commercial).
async function install(pool: Pool, config: AssociationConfig, issued: Issued) {
  const { token, leaseUntil, titleUntil } = issued;
  const result = await assessLicence(token, config);
  if (result.state !== 'valid' && result.state !== 'expiring') throw new Error('LICENCE_INVALID');
  return transaction(pool, async (db) => {
    await db.query('SELECT singleton FROM installation_guard WHERE singleton=1 FOR UPDATE');
    const [rows] = await db.query<(RowDataPacket & { licence_id: string; licence_token: string; released_at: string | null })[]>(
      'SELECT licence_id,licence_token,released_at FROM installation WHERE singleton=1 FOR UPDATE');
    if (!rows[0]) return { installed: false, lease: token, leaseUntil, titleUntil };
    if (config.mode === 'production') await publisherCheckpoint(db, 'nassij-licence-trust-v1', config.trust, false);
    await applyLicence(db, config, token, result.claims, rows[0]);
    await db.execute('INSERT INTO audit_event (action) VALUES (?)', ['licence.renewed']);
    return { installed: true, leaseUntil, titleUntil };
  });
}

async function requestActivation(config: AssociationConfig, input: { server: string; licenceKey: string; expectedNature?: Nature }) {
  const server = licenceServer(input.server, config.mode);
  const domain = canonicalDomain(config.origin);
  if (!domain) throw new Error('PUBLIC_DOMAIN_REQUIRED');
  const key = await ensureInstanceKey(config.privateStorage);
  config.instanceKey = key.thumbprint;
  const { activationId, challenge } = z.object({ activationId: z.uuid(), challenge: z.string() }).parse(
    await call(server, '/api/v1/activations', { licenceKey: input.licenceKey, installationId: config.installationId,
      domain, instanceKey: { kty: key.publicJwk.kty, crv: key.publicJwk.crv, x: key.publicJwk.x } }));
  await writeChallenge(config.privateStorage, challenge);
  const issued = z.object(answer.options[0].shape).parse(
    await call(server, '/api/v1/activations/confirm', { request: await signed(config, activationId, 'confirm', input.expectedNature) }));
  return { issued, activation: { activationId, server, renewedAt: new Date().toISOString() } };
}

export async function activate(pool: Pool, config: AssociationConfig, store: Store,
  input: { server: string; licenceKey: string }) {
  const { issued, activation } = await requestActivation(config, input);
  await store.write(activation);
  return install(pool, config, issued);
}

const recoverable = new Set(['LICENCE_KEY_DENIED', 'TITLE_EXPIRED', 'TITLE_REVOKED', 'TITLE_SUSPENDED',
  'ACTIVATION_IN_USE', 'RELEASE_PENDING', 'DOMAIN_NOT_PROVED', 'CHALLENGE_EXPIRED', 'PUBLIC_DOMAIN_REQUIRED',
  'OFFER_NOT_ELIGIBLE', 'LICENCE_EDITION_INCOMPATIBLE', 'LICENCE_INVALID']);

export async function activateForSetup(config: AssociationConfig, store: Store, licenceKey: string | undefined, nature: Nature) {
  const key = z.string().trim().regex(/^[A-Za-z0-9_-]{43}$/).safeParse(licenceKey);
  if (!key.success) throw new RequestError(422, 'LICENCE_KEY_DENIED');
  if (!config.licenceServer) throw new RequestError(503, 'LICENCE_SERVER_UNAVAILABLE');
  try {
    const { issued, activation } = await requestActivation(config, { server: config.licenceServer,
      licenceKey: key.data, expectedNature: nature });
    const result = await assessLicence(issued.token, config);
    if (result.state !== 'valid' && result.state !== 'expiring') throw new Error('LICENCE_INVALID');
    if (result.claims.version !== 3 || result.claims.holderNature !== nature || !licenceServesNature(result.claims, nature)) {
      throw new Error('LICENCE_EDITION_INCOMPATIBLE');
    }
    await store.write(activation);
    return issued.token;
  } catch (error) {
    if (error instanceof Error && recoverable.has(error.message)) throw new RequestError(422, error.message);
    throw new RequestError(503, 'LICENCE_SERVER_UNAVAILABLE');
  }
}

async function current(store: Store) {
  const activation = await store.read();
  if (!activation) throw new Error('NOT_ACTIVATED');
  return activation;
}

export async function openUpdateArchive(config: AssociationConfig, store: Store,
  archive: { version: string; from: string; platform: 'cpanel' | 'vps' }) {
  const activation = await current(store);
  const server = licenceServer(activation.server, config.mode);
  const key = await ensureInstanceKey(config.privateStorage);
  const request = await new SignJWT({ activationId: activation.activationId, archive })
    .setProtectedHeader({ alg: 'EdDSA', typ: 'nassij-instance-request+jwt' })
    .setAudience('update-download').setIssuedAt().setJti(randomUUID()).sign(key.privateKey);
  return requestPublisher(server, '/api/v1/updates/archives', { request });
}

async function releasedLocally(pool: Pool) {
  const [rows] = await pool.query<(RowDataPacket & { released_at: string | null })[]>(
    'SELECT released_at FROM installation WHERE singleton=1');
  return Boolean(rows[0]?.released_at);
}

// Stops changing data. Reading, audit and export stay; nothing is erased.
async function stop(pool: Pool, config: AssociationConfig, action: 'licence.released' | 'licence.revoked') {
  await transaction(pool, async (db) => {
    const [rows] = await db.query<(RowDataPacket & { licence_id: string; released_at: string | null })[]>(
      'SELECT licence_id,released_at FROM installation WHERE singleton=1 FOR UPDATE');
    if (!rows[0] || rows[0].released_at) return;
    await db.query('UPDATE installation SET released_at=UTC_TIMESTAMP(3) WHERE singleton=1');
    await db.execute('INSERT INTO licence_history (id,installation_id,replaces_id,action) VALUES (?,?,?,?)',
      [randomUUID(), config.installationId, rows[0].licence_id, 'released']);
    await db.execute('INSERT INTO audit_event (action) VALUES (?)', [action]);
  });
}

const tell = async (config: AssociationConfig, { activationId, server }: Activation) =>
  call(server, '/api/v1/releases', { request: await signed(config, activationId, 'release') });

export async function renew(pool: Pool, config: AssociationConfig, store: Store) {
  const activation = await current(store);
  // A released instance never renews itself back; it repeats its deactivation proof until the server has it.
  if (await releasedLocally(pool)) {
    await tell(config, activation).catch(() => undefined);
    await cacheUpdate(config, null).catch(() => undefined);
    return { stopped: 'released' as const };
  }
  const response = answer.parse(await call(activation.server, '/api/v1/leases',
    { request: await signed(config, activation.activationId, 'renew') }));
  if ('token' in response) {
    const applied = await install(pool, config, response);
    if (applied.installed) await cacheUpdate(config, response.updateManifest).catch(() => undefined);
    return applied;
  }
  // Applied as soon as received; only a message signed by the publisher stops the instance.
  const notice = await readNotice(response.notice, config.installationId, config.mode, editorKeys(config));
  await stop(pool, config, notice.kind === 'revoked' ? 'licence.revoked' : 'licence.released');
  await cacheUpdate(config, null).catch(() => undefined);
  if (notice.kind === 'released') await tell(config, activation).catch(() => undefined);
  return { stopped: notice.kind };
}

const day = 86_400_000;

// Run by the server itself (hourly check) and by the command line: one renewal a day, failures tolerated until
// the lease ends, retried at most hourly.
export async function autoRenew(pool: Pool, config: AssociationConfig, store: Store, now = new Date()) {
  if (!await store.read()) return 'not-activated' as const;
  const name = 'nassij:renew:' + config.installationId;
  const connection = await pool.getConnection();
  let acquired: number | undefined;
  try {
    const [rows] = await connection.execute<(RowDataPacket & { acquired: number | null })[]>(
      'SELECT GET_LOCK(?, 0) AS acquired', [name]);
    const result = rows[0]?.acquired;
    if (result !== 0 && result !== 1) throw new Error('RENEWAL_LOCK_UNAVAILABLE');
    acquired = result;
    if (acquired === 0) return 'waiting' as const;
    return await renewWhenDue(pool, config, store, now);
  } finally {
    if (acquired === undefined) {
      connection.destroy();
    } else {
      try {
        if (acquired === 1) await connection.execute('SELECT RELEASE_LOCK(?)', [name]);
        connection.release();
      } catch (error) {
        connection.destroy();
        throw error;
      }
    }
  }
}

async function renewWhenDue(pool: Pool, config: AssociationConfig, store: Store, now: Date) {
  const activation = await store.read();
  if (!activation) return 'not-activated' as const;
  const since = (value?: string) => value ? now.getTime() - Date.parse(value) : Infinity;
  if (since(activation.renewedAt) < day) return 'current' as const;
  if (since(activation.attemptedAt) < 3_600_000) return 'waiting' as const;
  await store.write({ ...activation, attemptedAt: now.toISOString() });
  try {
    const result = await renew(pool, config, store);
    await store.write({ ...activation, renewedAt: now.toISOString() });
    return 'stopped' in result ? 'stopped' as const : 'renewed' as const;
  } catch {
    return 'unreachable' as const;
  }
}

// The instance stops changing data first, then tells the server: a lost connection never leaves two writers.
export async function release(pool: Pool, config: AssociationConfig, store: Store) {
  const activation = await current(store);
  await stop(pool, config, 'licence.released');
  return tell(config, activation);
}
