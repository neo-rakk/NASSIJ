// ACTIVATION-001 — one title, one active installation and domain. Leases are bounded; a released domain frees the
// title once the old installation has proved it stopped, or once every lease signed for it has run out.
import { randomBytes, randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { calculateJwkThumbprint, decodeJwt, importJWK, jwtVerify } from 'jose';
import { z } from 'zod';
import { platform, stableVersion } from '../../../packages/contracts/src/distribution-update-v1.ts';
import { canonicalDomain } from '../../../packages/contracts/src/domain.ts';
import type { Nature } from '../../../packages/contracts/src/editions.ts';
import { signLease, signNotice } from '../../../packages/contracts/src/licence-v3.ts';
import { transaction } from '../../../packages/shared/src/database.ts';
import { RequestError } from '../../../packages/shared/src/runtime.ts';
import type { ProofFetcher } from './domain-proof.ts';
import { offeredUpdate, updateArchive } from './distribution.ts';
import { notify } from './mail.ts';
import { digest, record } from './register.ts';
import { assertHolderEdition, holderNature, lockFreeDecisions } from './standing.ts';

export type Issuer = {
  privateKey: CryptoKey; keyId: string; leaseSeconds: number; verifyDomain: ProofFetcher;
  distributionDirectory?: string;
};
const archiveRequest = z.strictObject({ version: stableVersion, from: stableVersion, platform });
const instant = (value: string | Date) => value instanceof Date ? value : new Date(value.replace(' ', 'T') + 'Z');
const seconds = (value: Date) => Math.floor(value.getTime() / 1000);

type Title = RowDataPacket & {
  id: string; customer_id: string; edition: 'essentiel' | 'pro'; term: 'annual' | 'perpetual';
  valid_until: string | null; revoked_at: string | null; suspended_at: string | null; software_version: string;
  generation: number;
};
type Activation = RowDataPacket & {
  id: string; title_id: string; installation_id: string; domain: string; instance_jwk: unknown; thumbprint: string;
  challenge: string; challenge_expires_at: string; state: 'pending' | 'active' | 'released'; generation: number | null;
  lease_until: string | null;
};
const titleSelect = `SELECT t.id,t.customer_id,t.edition,t.term,t.valid_until,t.revoked_at,t.suspended_at,t.software_version,
  t.generation FROM title t`;

async function assertUsable(db: PoolConnection, title: Title) {
  if (title.revoked_at) throw new RequestError(409, 'TITLE_REVOKED');
  // No new proof while suspended: the lease in place simply ends.
  if (title.suspended_at) throw new RequestError(409, 'TITLE_SUSPENDED');
  if (title.valid_until && instant(title.valid_until) <= new Date()) throw new RequestError(409, 'TITLE_EXPIRED');
  await assertHolderEdition(db, title.customer_id, title.edition);
}

// Another installation holds the title, or a lease it received is still running. The very instance that released a
// domain (same key) may take it back: no second holder appears. Any other one waits for the signed leases to end.
type Claimant = { domain: string; installation: string; thumbprint: string };
async function assertFree(db: PoolConnection, title: string, { domain, installation, thumbprint }: Claimant) {
  const [others] = await db.execute<Activation[]>(
    `SELECT state FROM activation
     WHERE (title_id=? OR domain=?)
       AND (state='active' OR state='released' AND lease_until>UTC_TIMESTAMP(3) AND release_confirmed_at IS NULL
         AND NOT (title_id=? AND domain=? AND installation_id=? AND thumbprint=?))`,
    [title, domain, title, domain, installation, thumbprint]);
  for (const other of others) {
    if (other.state === 'active') throw new RequestError(409, 'ACTIVATION_IN_USE');
    throw new RequestError(409, 'RELEASE_PENDING');
  }
}

const starting = z.strictObject({
  licenceKey: z.string().regex(/^[A-Za-z0-9_-]{43}$/), installationId: z.uuid(), domain: z.string().max(300),
  instanceKey: z.strictObject({ kty: z.literal('OKP'), crv: z.literal('Ed25519'), x: z.string().regex(/^[A-Za-z0-9_-]{43}$/) }),
});

export async function startActivation(pool: Pool, body: unknown) {
  const parsed = starting.safeParse(body);
  if (!parsed.success) throw new RequestError(422, 'INVALID_ACTIVATION_REQUEST');
  const data = parsed.data;
  const domain = canonicalDomain(data.domain);
  if (!domain) throw new RequestError(422, 'INVALID_DOMAIN');
  const thumbprint = await calculateJwkThumbprint(data.instanceKey);
  return transaction(pool, async (db) => {
    await lockFreeDecisions(db);
    const [titles] = await db.execute<Title[]>(titleSelect + ' WHERE t.key_digest=? FOR UPDATE', [digest(data.licenceKey)]);
    const title = titles[0];
    if (!title) throw new RequestError(403, 'LICENCE_KEY_DENIED');
    await assertUsable(db, title);
    // The same instance asking again for the domain it holds resumes its activation.
    const [held] = await db.execute<Activation[]>(
      "SELECT id,challenge FROM activation WHERE title_id=? AND state='active' AND installation_id=? AND domain=? AND thumbprint=?",
      [title.id, data.installationId, domain, thumbprint]);
    if (held[0]) return { activationId: held[0].id, challenge: held[0].challenge };
    await assertFree(db, title.id, { domain, installation: data.installationId, thumbprint });
    const id = randomUUID();
    const challenge = randomBytes(32).toString('base64url');
    await db.execute("DELETE FROM activation WHERE title_id=? AND state='pending'", [title.id]);
    await db.execute(
      `INSERT INTO activation (id,title_id,installation_id,domain,instance_jwk,thumbprint,challenge,challenge_expires_at,state)
       VALUES (?,?,?,?,?,?,?,UTC_TIMESTAMP(3)+INTERVAL 10 MINUTE,'pending')`,
      [id, title.id, data.installationId, domain, JSON.stringify(data.instanceKey), thumbprint, challenge]);
    await record(db, title.id, 'activation.requested', 'instance:' + thumbprint, { domain });
    return { activationId: id, challenge };
  });
}

// A request from the instance: signed with its key, short-lived and usable once.
async function instanceRequest(pool: Pool, purpose: 'confirm' | 'renew' | 'release' | 'update-download', body: unknown) {
  const parsed = z.strictObject({ request: z.string().min(1).max(2000) }).safeParse(body);
  if (!parsed.success) throw new RequestError(422, 'INVALID_ACTIVATION_REQUEST');
  const denied = () => new RequestError(403, 'INSTANCE_PROOF_DENIED');
  let claimed: unknown;
  try {
    claimed = decodeJwt(parsed.data.request)['activationId'];
  } catch {
    throw denied();
  }
  const [rows] = await pool.execute<Activation[]>('SELECT * FROM activation WHERE id=?', [z.uuid().catch('').parse(claimed)]);
  const activation = rows[0];
  if (!activation) throw denied();
  const jwk = typeof activation.instance_jwk === 'string' ? JSON.parse(activation.instance_jwk) as object : activation.instance_jwk;
  let jti: string;
  let profileBinding = false;
  let expectedNature: Nature | undefined;
  let updatesFrom: string | undefined;
  let archive: z.infer<typeof archiveRequest> | undefined;
  try {
    const { payload } = await jwtVerify(parsed.data.request, await importJWK(jwk as { kty: string }, 'EdDSA'), {
      algorithms: ['EdDSA'], typ: 'nassij-instance-request+jwt', audience: purpose, maxTokenAge: '5 minutes',
      requiredClaims: ['iat', 'jti'],
    });
    jti = z.uuid().parse(payload.jti);
    profileBinding = payload.profileBinding === true;
    expectedNature = z.enum(['association', 'csa-unisport', 'csa-omnisports']).optional().parse(payload.expectedNature);
    if (purpose === 'renew') updatesFrom = stableVersion.safeParse(payload['updatesFrom']).data;
    if (purpose === 'update-download') archive = archiveRequest.parse(payload['archive']);
  } catch {
    throw denied();
  }
  const [used] = await pool.execute<ResultSetHeader>(
    'INSERT IGNORE INTO request_nonce VALUES (?,UTC_TIMESTAMP(3)+INTERVAL 1 HOUR)', [jti]);
  if (!used.affectedRows) throw new RequestError(409, 'REQUEST_REPLAYED');
  await pool.query('DELETE FROM request_nonce WHERE expires_at<UTC_TIMESTAMP(3)');
  return { ...activation, profileBinding, expectedNature, updatesFrom, archive };
}

async function assertExpectedNature(db: PoolConnection, title: Title, expectedNature?: Nature) {
  if (expectedNature && await holderNature(db, title.customer_id) !== expectedNature) {
    throw new RequestError(409, 'LICENCE_EDITION_INCOMPATIBLE');
  }
}

async function lease(db: PoolConnection, issuer: Issuer, title: Title, activation: Activation, generation: number, profileBinding: boolean) {
  const now = seconds(new Date());
  const titleUntil = title.valid_until ? seconds(instant(title.valid_until)) : undefined;
  const exp = Math.min(now + issuer.leaseSeconds, titleUntil ?? Number.MAX_SAFE_INTEGER);
  const jti = randomUUID();
  const token = await signLease({
    version: 3, environment: 'recette', iss: 'urn:nassij:licences:recette', aud: 'nassij-installation',
    sub: activation.installation_id, installationId: activation.installation_id, jti, iat: now, nbf: now, exp,
    // Daily renewals: two days left means they have been failing.
    warnAt: exp - Math.min(2 * 86400, Math.ceil((exp - now) / 2)),
    titleId: title.id, holderId: title.customer_id,
    holderNature: profileBinding ? await holderNature(db, title.customer_id) : undefined,
    edition: title.edition, term: title.term, titleUntil,
    softwareVersion: title.software_version, domain: activation.domain, instanceKey: activation.thumbprint, generation,
  }, issuer.privateKey, issuer.keyId);
  // The longest lease ever signed for this installation decides when its domain and title are free again.
  await db.execute(
    'UPDATE activation SET lease_until=GREATEST(COALESCE(lease_until,FROM_UNIXTIME(?)),FROM_UNIXTIME(?)) WHERE id=?',
    [exp, exp, activation.id]);
  await record(db, title.id, 'lease.issued', 'instance:' + activation.thumbprint,
    { jti, generation, until: new Date(exp * 1000).toISOString() });
  return { token, leaseUntil: new Date(exp * 1000).toISOString(),
    titleUntil: titleUntil ? new Date(titleUntil * 1000).toISOString() : undefined };
}

async function lockedTitle(db: PoolConnection, id: string) {
  const [titles] = await db.execute<Title[]>(titleSelect + ' WHERE t.id=? FOR UPDATE', [id]);
  return titles[0]!;
}

export async function confirmActivation(pool: Pool, issuer: Issuer, body: unknown) {
  const pending = await instanceRequest(pool, 'confirm', body);
  // A confirmation whose answer was lost is asked again: the same activation receives a lease, nothing else moves.
  if (pending.state === 'active') return renew(pool, issuer, pending, pending.expectedNature);
  if (pending.state !== 'pending' || instant(pending.challenge_expires_at) <= new Date()) {
    throw new RequestError(409, 'CHALLENGE_EXPIRED');
  }
  // The domain is asked outside the transaction: a slow site holds no lock.
  if (await issuer.verifyDomain(pending.domain, pending.challenge) !== pending.thumbprint) {
    throw new RequestError(409, 'DOMAIN_NOT_PROVED');
  }
  return transaction(pool, async (db) => {
    await lockFreeDecisions(db);
    const title = await lockedTitle(db, pending.title_id);
    await assertUsable(db, title);
    await assertExpectedNature(db, title, pending.expectedNature);
    // The external proof may have completed after the challenge expired. Recheck under the title lock.
    const [rows] = await db.execute<Activation[]>(
      "SELECT * FROM activation WHERE id=? AND state='pending' AND challenge_expires_at>UTC_TIMESTAMP(3) FOR UPDATE", [pending.id]);
    if (!rows[0]) throw new RequestError(409, 'CHALLENGE_EXPIRED');
    await assertFree(db, title.id,
      { domain: pending.domain, installation: pending.installation_id, thumbprint: pending.thumbprint });
    const generation = title.generation + 1;
    await db.execute('UPDATE title SET generation=? WHERE id=?', [generation, title.id]);
    await db.execute("UPDATE activation SET state='active',generation=?,activated_at=UTC_TIMESTAMP(3) WHERE id=?",
      [generation, pending.id]);
    await record(db, title.id, 'activation.confirmed', 'instance:' + pending.thumbprint, { domain: pending.domain, generation });
    return lease(db, issuer, title, rows[0], generation, pending.profileBinding);
  });
}

// A connected installation learns here that it was withdrawn, in a message it can verify.
export async function renewLease(pool: Pool, issuer: Issuer, body: unknown) {
  const signed = await instanceRequest(pool, 'renew', body);
  const [rows] = await pool.execute<(RowDataPacket & { state: string; revoked_at: string | null })[]>(
    'SELECT a.state,t.revoked_at FROM activation a JOIN title t ON t.id=a.title_id WHERE a.id=?', [signed.id]);
  const kind = rows[0]!.revoked_at ? 'revoked' as const : rows[0]!.state === 'released' ? 'released' as const : undefined;
  if (!kind) {
    const issued = await renew(pool, issuer, signed);
    if (!signed.updatesFrom) return issued;
    const updateManifest = issuer.distributionDirectory ? await offeredUpdate(pool, signed.id, signed.updatesFrom).catch(() => undefined) : null;
    return { ...issued, updateManifest };
  }
  return { notice: await signNotice({
    version: 3, environment: 'recette', iss: 'urn:nassij:licences:recette', aud: 'nassij-installation',
    sub: signed.installation_id, installationId: signed.installation_id, jti: randomUUID(), iat: seconds(new Date()),
    titleId: signed.title_id, kind,
  }, issuer.privateKey, issuer.keyId) };
}

export async function downloadUpdate(pool: Pool, issuer: Issuer, body: unknown) {
  if (!issuer.distributionDirectory) throw new RequestError(404, 'UPDATE_NOT_AVAILABLE');
  const signed = await instanceRequest(pool, 'update-download', body);
  if (!signed.archive) throw new RequestError(422, 'INVALID_ACTIVATION_REQUEST');
  return updateArchive(pool, issuer.distributionDirectory, signed.id, signed.archive);
}

async function renew(pool: Pool, issuer: Issuer, signed: Activation & { profileBinding: boolean }, expectedNature?: Nature) {
  return transaction(pool, async (db) => {
    await lockFreeDecisions(db);
    const title = await lockedTitle(db, signed.title_id);
    await assertUsable(db, title);
    await assertExpectedNature(db, title, expectedNature);
    const [rows] = await db.execute<Activation[]>("SELECT * FROM activation WHERE id=? AND state='active' FOR UPDATE", [signed.id]);
    if (!rows[0]) throw new RequestError(409, 'ACTIVATION_RELEASED');
    return lease(db, issuer, title, rows[0], rows[0].generation!, signed.profileBinding);
  });
}

async function release(db: PoolConnection, activation: Activation, actor: string, reason: string) {
  const [owners] = await db.execute<(RowDataPacket & { customer_id: string })[]>(
    'SELECT customer_id FROM title WHERE id=?', [activation.title_id]);
  await notify(db, owners[0]!.customer_id, 'released');
  await db.execute("UPDATE activation SET state='released',released_at=UTC_TIMESTAMP(3),release_reason=? WHERE id=?",
    [reason, activation.id]);
  await record(db, activation.title_id, 'activation.released', actor, { domain: activation.domain, reason });
  return { released: true, availableFrom: activation.lease_until ? instant(activation.lease_until).toISOString() : undefined };
}

// Signed by the instance after it stopped changing data: its own release, or the receipt of a portal release.
export async function releaseByInstance(pool: Pool, body: unknown) {
  const signed = await instanceRequest(pool, 'release', body);
  return transaction(pool, async (db) => {
    await lockedTitle(db, signed.title_id);
    const [rows] = await db.execute<Activation[]>('SELECT * FROM activation WHERE id=? FOR UPDATE', [signed.id]);
    const current = rows[0];
    if (!current || current.state === 'pending') throw new RequestError(409, 'ACTIVATION_RELEASED');
    if (current.state === 'active') await release(db, current, 'instance:' + signed.thumbprint, 'instance');
    await db.execute(
      'UPDATE activation SET release_confirmed_at=COALESCE(release_confirmed_at,UTC_TIMESTAMP(3)) WHERE id=?', [signed.id]);
    await record(db, signed.title_id, 'activation.deactivation-proved', 'instance:' + signed.thumbprint);
    return { released: true };
  });
}

// Exceptional publisher procedure: the old installation cannot answer (destroyed, lost) and waiting is not possible.
export async function forceRelease(pool: Pool, input: { titleId: string; operator: string; reason: string; evidence: string }) {
  return transaction(pool, async (db) => {
    await lockedTitle(db, input.titleId);
    const [rows] = await db.execute<Activation[]>(
      `SELECT * FROM activation WHERE title_id=? AND (state='active'
         OR state='released' AND release_confirmed_at IS NULL AND lease_until>UTC_TIMESTAMP(3)) FOR UPDATE`, [input.titleId]);
    if (!rows.length) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
    for (const current of rows) {
      if (current.state === 'active') await release(db, current, input.operator, input.reason);
      await db.execute('UPDATE activation SET release_confirmed_at=UTC_TIMESTAMP(3) WHERE id=?', [current.id]);
      await record(db, input.titleId, 'activation.forced-release', input.operator,
        { domain: current.domain, reason: input.reason, evidence: input.evidence,
          leaseUntil: current.lease_until ? instant(current.lease_until).toISOString() : null });
    }
    return { released: true };
  });
}

// From the customer account or by the publisher: the server stops signing leases for that installation at once.
export async function releaseTitle(pool: Pool, titleId: string, actor: { customer: string } | { operator: string }, reason: string) {
  return transaction(pool, async (db) => {
    const title = await lockedTitle(db, titleId);
    if (!title || 'customer' in actor && title.customer_id !== actor.customer) throw new RequestError(404, 'NOT_FOUND');
    const [rows] = await db.execute<Activation[]>("SELECT * FROM activation WHERE title_id=? AND state='active' FOR UPDATE", [titleId]);
    if (!rows[0]) throw new RequestError(409, 'ACTIVATION_RELEASED');
    return release(db, rows[0], 'customer' in actor ? actor.customer : actor.operator, reason);
  });
}

export async function revokeTitle(pool: Pool, input: { titleId: string; operator: string; reason: string }) {
  return transaction(pool, async (db) => {
    const [result] = await db.execute<ResultSetHeader>(
      'UPDATE title SET revoked_at=UTC_TIMESTAMP(3),revocation_reason=? WHERE id=? AND revoked_at IS NULL',
      [input.reason, input.titleId]);
    if (!result.affectedRows) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
    await record(db, input.titleId, 'title.revoked', input.operator, { reason: input.reason });
    const [owners] = await db.execute<(RowDataPacket & { customer_id: string })[]>(
      'SELECT customer_id FROM title WHERE id=?', [input.titleId]);
    await notify(db, owners[0]!.customer_id, 'revoked');
    return { revoked: true };
  });
}

// What a continuity declaration must exclude, to be signed offline. Only purchased titles are concerned.
export async function continuityExport(pool: Pool) {
  const [rows] = await pool.query<(RowDataPacket &
    { id: string; revoked_at: string | null; generation: number; active: number | null })[]>(
    `SELECT t.id,COALESCE(t.revoked_at,t.suspended_at) AS revoked_at,t.generation,a.generation AS active FROM title t
     LEFT JOIN activation a ON a.title_id=t.id AND a.state='active' WHERE t.term='perpetual' ORDER BY t.id`);
  return {
    excludedTitles: rows.filter((title) => title.revoked_at).map((title) => title.id),
    // Without a successor, a released installation must not come back either.
    minimumGenerations: Object.fromEntries(rows.filter((title) => !title.revoked_at && title.generation)
      .map((title) => [title.id, title.active ?? title.generation + 1])),
  };
}
