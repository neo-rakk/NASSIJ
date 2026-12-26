// Activation, lease renewal and release, run by the operator (or a scheduled task for renewal). No permanent worker.
import { randomUUID } from 'node:crypto';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { SignJWT } from 'jose';
import { z } from 'zod';
import { canonicalDomain } from '../../../packages/contracts/src/domain.ts';
import { transaction } from '../../../packages/shared/src/database.ts';
import type { AssociationConfig } from './config.ts';
import { ensureInstanceKey, writeChallenge } from './instance.ts';
import { assessLicence } from './licensing.ts';
import { publisherCheckpoint } from './publisher.ts';
import { applyLicence } from './records.ts';

const activationFile = z.strictObject({ activationId: z.uuid(), server: z.url() });
type Activation = z.infer<typeof activationFile>;
export type Store = { read(): Promise<Activation | undefined>; write(value: Activation): Promise<void> };

async function call(server: string, path: string, body: object) {
  const response = await fetch(new URL(path, server), {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20_000),
    headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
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
  return url.origin;
}

async function signed(config: AssociationConfig, activationId: string, purpose: 'confirm' | 'renew' | 'release') {
  const key = await ensureInstanceKey(config.privateStorage);
  return new SignJWT({ activationId }).setProtectedHeader({ alg: 'EdDSA', typ: 'nassij-instance-request+jwt' })
    .setAudience(purpose).setIssuedAt().setJti(randomUUID()).sign(key.privateKey);
}

// Records a lease in an installed instance; before installation it is returned to be pasted in the assistant.
async function install(pool: Pool, config: AssociationConfig, token: string) {
  const result = await assessLicence(token, config);
  if (result.state !== 'valid' && result.state !== 'expiring') throw new Error('LICENCE_INVALID');
  return transaction(pool, async (db) => {
    await db.query('SELECT singleton FROM installation_guard WHERE singleton=1 FOR UPDATE');
    const [rows] = await db.query<(RowDataPacket & { licence_id: string; licence_token: string })[]>(
      'SELECT licence_id,licence_token FROM installation WHERE singleton=1 FOR UPDATE');
    if (!rows[0]) return { installed: false, lease: token };
    if (config.mode === 'production') await publisherCheckpoint(db, 'nassij-licence-trust-v1', config.trust, false);
    await applyLicence(db, config, token, result.claims, rows[0]);
    await db.execute('INSERT INTO audit_event (action) VALUES (?)', ['licence.renewed']);
    return { installed: true };
  });
}

export async function activate(pool: Pool, config: AssociationConfig, store: Store,
  input: { server: string; licenceKey: string }) {
  const server = licenceServer(input.server, config.mode);
  const domain = canonicalDomain(config.origin);
  if (!domain) throw new Error('PUBLIC_DOMAIN_REQUIRED');
  const key = await ensureInstanceKey(config.privateStorage);
  config.instanceKey = key.thumbprint;
  const { activationId, challenge } = z.object({ activationId: z.uuid(), challenge: z.string() }).parse(
    await call(server, '/api/v1/activations', { licenceKey: input.licenceKey, installationId: config.installationId,
      domain, instanceKey: { kty: key.publicJwk.kty, crv: key.publicJwk.crv, x: key.publicJwk.x } }));
  await writeChallenge(config.privateStorage, challenge);
  const { token } = z.object({ token: z.string() }).parse(
    await call(server, '/api/v1/activations/confirm', { request: await signed(config, activationId, 'confirm') }));
  await store.write({ activationId, server });
  return install(pool, config, token);
}

async function current(store: Store) {
  const activation = await store.read();
  if (!activation) throw new Error('NOT_ACTIVATED');
  return activation;
}

export async function renew(pool: Pool, config: AssociationConfig, store: Store) {
  const { activationId, server } = await current(store);
  const { token } = z.object({ token: z.string() }).parse(
    await call(server, '/api/v1/leases', { request: await signed(config, activationId, 'renew') }));
  return install(pool, config, token);
}

// The instance stops changing data first, then tells the server: a lost connection never leaves two writers.
export async function release(pool: Pool, config: AssociationConfig, store: Store) {
  const { activationId, server } = await current(store);
  await transaction(pool, async (db) => {
    const [rows] = await db.query<(RowDataPacket & { licence_id: string; released_at: string | null })[]>(
      'SELECT licence_id,released_at FROM installation WHERE singleton=1 FOR UPDATE');
    if (!rows[0] || rows[0].released_at) return;
    await db.query('UPDATE installation SET released_at=UTC_TIMESTAMP(3) WHERE singleton=1');
    await db.execute('INSERT INTO licence_history (id,installation_id,replaces_id,action) VALUES (?,?,?,?)',
      [randomUUID(), config.installationId, rows[0].licence_id, 'released']);
    await db.execute('INSERT INTO audit_event (action) VALUES (?)', ['licence.released']);
  });
  return call(server, '/api/v1/releases', { request: await signed(config, activationId, 'release') });
}

export { activationFile };
