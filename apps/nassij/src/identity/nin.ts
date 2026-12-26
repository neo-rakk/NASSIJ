// The engine of D-IDENTITE-001: one record per person, a number collected only under a recorded policy, never merged.
import { randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { civilToday } from '../profile.ts';
import { individualActor, liveGrants, reference, requirePerson } from './access.ts';
import type { Database } from './access.ts';
import { ageOn, civilMajority, interestSet } from './civil.ts';
import { journalIdentity, requireMutationContext, requireSecurityContext } from './context.ts';
import { fingerprint, mask, normaliseNin, open, requireKeys, seal } from './nin-vault.ts';
import type { NinKeys } from './nin-vault.ts';
import { authorisedFamilyMembers } from './representation.ts';

const id = z.uuid();
// A number typed by mistake in a reference would reach the journals.
const proof = reference.refine((value) => !/\d{18}/.test(value));
const purpose = z.string().trim().min(10).max(600);
const commands = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('nin.policy'), basis: z.enum(['consent', 'legal']), purposeFr: purpose,
    purposeAr: purpose, reference: proof }),
  z.strictObject({ action: z.literal('nin.policy.retire'), reference: proof }),
  z.strictObject({ action: z.literal('nin.record'), personId: id, nin: z.string().max(40), consent: z.literal('yes').optional(),
    reference: proof }),
  z.strictObject({ action: z.literal('nin.check'), personId: id, reference: proof }),
  z.strictObject({ action: z.literal('nin.verify'), personId: id, nin: z.string().max(40), reference: proof }),
  z.strictObject({ action: z.literal('nin.contest'), personId: id, reference: proof }),
  z.strictObject({ action: z.literal('nin.withdraw'), personId: id, reference: proof }),
  z.strictObject({ action: z.literal('nin.rotate'), reference: proof }),
]);
type Command = z.infer<typeof commands>;
type Channel = { channel: 'http'; session?: string } | { channel: 'local'; evidence: string };

export type Policy = RowDataPacket & { version: number; basis: 'consent' | 'legal'; purpose_fr: string; purpose_ar: string };
export async function activePolicy(db: Database, organisation: string) {
  const [rows] = await db.execute<Policy[]>(
    `SELECT version,basis,purpose_fr,purpose_ar FROM identity_nin_policy WHERE organisation_id=? AND retired_at IS NULL
     ORDER BY version DESC LIMIT 1`, [organisation]);
  return rows[0];
}

type Held = RowDataPacket & { person_id: string; state: string; key_id: string; sealed: Buffer };
async function heldBy(db: Database, person: string) {
  const [rows] = await db.execute<Held[]>('SELECT person_id,state,key_id,sealed FROM identity_nin WHERE person_id=?', [person]);
  return rows[0];
}
export async function numberOf(db: Database, keys: NinKeys, person: string) {
  const held = await heldBy(db, person);
  return held ? { state: held.state, nin: open(keys, held.key_id, held.sealed, held.person_id) } : undefined;
}

// Who already holds this number, under any configured key. A key that is missing would hide a holder: refuse.
export async function holderOf(db: Database, keys: NinKeys, organisation: string, nin: string) {
  const [used] = await db.query<(RowDataPacket & { key_id: string })[]>('SELECT DISTINCT key_id FROM identity_nin');
  if (used.some((row) => !keys.keys.has(row.key_id))) throw new RequestError(409, 'NIN_KEY_REQUIRED');
  for (const keyId of keys.keys.keys()) {
    const [rows] = await db.execute<(RowDataPacket & { person_id: string })[]>(
      'SELECT person_id FROM identity_nin WHERE fingerprint=?', [fingerprint(keys, organisation, nin, keyId)]);
    if (rows[0]) return rows[0].person_id;
  }
  return undefined;
}

// Stores a declared number. When another record holds it, this one is kept aside, contested and unindexed, and the two
// records are reported to whoever keeps the records. Writes are serialised by the installation lock.
export async function declare(db: PoolConnection, keys: NinKeys, organisation: string, person: string, nin: string,
  policyVersion: number) {
  const holder = await holderOf(db, keys, organisation, nin);
  const collision = Boolean(holder && holder !== person);
  const sealed = seal(keys, nin, person);
  await db.execute(
    `INSERT INTO identity_nin (person_id,state,key_id,sealed,fingerprint,policy_version) VALUES (?,?,?,?,?,?)
     ON DUPLICATE KEY UPDATE state=VALUES(state),key_id=VALUES(key_id),sealed=VALUES(sealed),
       fingerprint=VALUES(fingerprint),policy_version=VALUES(policy_version),evidence_reference=NULL,verified_by=NULL,
       verified_at=NULL,recorded_at=UTC_TIMESTAMP(3)`,
    [person, collision ? 'contested' : 'declared', sealed.keyId, sealed.sealed,
      collision ? null : fingerprint(keys, organisation, nin), policyVersion]);
  if (collision) {
    const [first, second] = [holder!, person].sort();
    await db.execute('INSERT IGNORE INTO identity_collision (person_a,person_b) VALUES (?,?)', [first!, second!]);
  }
  return collision;
}

async function isMinor(db: Database, person: string) {
  const [rows] = await db.execute<(RowDataPacket & { birth_date: string })[]>(
    'SELECT birth_date FROM person_civil WHERE person_id=?', [person]);
  return Boolean(rows[0]) && ageOn(rows[0]!.birth_date, civilToday()) < civilMajority;
}

type Actor = { personId: string; accountId: string };
async function holdsPeople(db: Database, actor: Actor) {
  return (await liveGrants(db, actor.personId)).some((grant) => grant.permission === 'people.manage' &&
    grant.family_id === null && grant.organ_id === null);
}
// A member may declare or withdraw their own number, or that of a child they represent.
async function actsForSelf(db: Database, actor: Actor, person: string) {
  return actor.personId === person ||
    (await authorisedFamilyMembers(db, actor.personId)).some((entry) => entry.id === person && entry.canRepresent);
}

async function rotate(db: PoolConnection, keys: NinKeys, organisation: string) {
  const [persons] = await db.query<Held[]>('SELECT person_id,state,key_id,sealed,fingerprint FROM identity_nin FOR UPDATE');
  for (const row of persons) {
    const nin = open(keys, row.key_id, row.sealed, row.person_id);
    const sealed = seal(keys, nin, row.person_id);
    await db.execute('UPDATE identity_nin SET key_id=?,sealed=?,fingerprint=? WHERE person_id=?',
      [sealed.keyId, sealed.sealed, row.fingerprint ? fingerprint(keys, organisation, nin) : null, row.person_id]);
  }
  const [files] = await db.query<(RowDataPacket & { application_id: string; subject: string; key_id: string; sealed: Buffer })[]>(
    'SELECT application_id,subject,key_id,sealed FROM registration_identifier FOR UPDATE');
  for (const row of files) {
    const holder = row.application_id + ':' + row.subject;
    const sealed = seal(keys, open(keys, row.key_id, row.sealed, holder), holder);
    await db.execute('UPDATE registration_identifier SET key_id=?,sealed=? WHERE application_id=? AND subject=?',
      [sealed.keyId, sealed.sealed, row.application_id, row.subject]);
  }
  return persons.length + files.length;
}

export async function operateIdentifiers(pool: Pool, config: AssociationConfig, input: unknown, channel: Channel) {
  const parsed = commands.safeParse(input);
  if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
  const command: Command = parsed.data;
  return transaction(pool, async (db) => {
    // Withdrawal and key rotation protect the person: they do not depend on the licence.
    const context = command.action === 'nin.withdraw' || command.action === 'nin.rotate'
      ? await requireSecurityContext(db, config) : await requireMutationContext(db, config);
    const actor = channel.channel === 'http' ? await individualActor(db, channel.session) : undefined;
    const manager = !actor || await holdsPeople(db, actor);
    const log = (subject?: string) => journalIdentity(db, context,
      { actor: actor?.accountId, action: command.action, subject, reference: command.reference });
    if (channel.channel === 'local') {
      if (!reference.safeParse(channel.evidence).success) throw new RequestError(422, 'OPERATOR_PROOF_REQUIRED');
      await journalIdentity(db, context, { action: 'operator.authorized', reference: channel.evidence });
    }

    if (command.action === 'nin.rotate') {
      if (actor) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
      const rotated = await rotate(db, requireKeys(config.ninKeys), context.organisationId);
      await log();
      return { rotated };
    }
    if (command.action === 'nin.policy' || command.action === 'nin.policy.retire') {
      if (!manager) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
      if (command.action === 'nin.policy') requireKeys(config.ninKeys);
      await db.execute('UPDATE identity_nin_policy SET retired_at=UTC_TIMESTAMP(3) WHERE organisation_id=? AND retired_at IS NULL',
        [context.organisationId]);
      if (command.action === 'nin.policy') {
        const [last] = await db.execute<(RowDataPacket & { version: number | null })[]>(
          'SELECT MAX(version) AS version FROM identity_nin_policy WHERE organisation_id=?', [context.organisationId]);
        await db.execute(
          `INSERT INTO identity_nin_policy (organisation_id,version,basis,purpose_fr,purpose_ar,reference,account_id)
           VALUES (?,?,?,?,?,?,?)`,
          [context.organisationId, Number(last[0]!.version ?? 0) + 1, command.basis, command.purposeFr, command.purposeAr,
            command.reference, actor?.accountId ?? null]);
      }
      await log();
      return { done: true };
    }

    const own = actor ? await actsForSelf(db, actor, command.personId) : false;
    if (actor && !manager && !own) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    await requirePerson(db, context.organisationId, command.personId);
    const held = await heldBy(db, command.personId);

    if (command.action === 'nin.record') {
      const keys = requireKeys(config.ninKeys);
      const policy = await activePolicy(db, context.organisationId);
      if (!policy) throw new RequestError(409, 'NIN_COLLECTION_NOT_AUTHORIZED');
      // Consent is the act of the person, or of their representative while they are a minor: nobody gives it for them.
      if (policy.basis === 'consent') {
        if (!actor || !own) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
        if (command.consent !== 'yes') throw new RequestError(409, 'NIN_CONSENT_REQUIRED');
        if (actor.personId === command.personId && await isMinor(db, command.personId)) {
          throw new RequestError(409, 'NIN_CONSENT_REPRESENTATIVE');
        }
      }
      // A verified number is corrected only after being contested.
      if (held?.state === 'verified') throw new RequestError(409, 'NIN_STATE_CONFLICT');
      const collision = await declare(db, keys, context.organisationId, command.personId, normaliseNin(command.nin),
        policy.version);
      if (policy.basis === 'consent') {
        await db.execute(
          `INSERT INTO identity_consent (id,organisation_id,person_id,policy_version,given_by,account_id)
           VALUES (?,?,?,?,?,?)`,
          [randomUUID(), context.organisationId, command.personId, policy.version,
            actor!.personId === command.personId ? 'self' : 'representative', actor!.accountId]);
      }
      await log(command.personId);
      // Only whoever keeps the records learns that another record holds the number.
      return actor && !manager ? { state: 'recorded' } : { state: collision ? 'contested' : 'declared' };
    }

    if (command.action === 'nin.withdraw') {
      const policy = await activePolicy(db, context.organisationId);
      if (policy?.basis === 'legal') throw new RequestError(409, 'NIN_LEGAL_BASIS');
      await db.execute('DELETE FROM identity_nin WHERE person_id=?', [command.personId]);
      await db.execute(
        `DELETE i FROM registration_identifier i JOIN registration_application a ON a.id=i.application_id
         WHERE a.person_id=? AND i.subject='applicant'`, [command.personId]);
      await db.execute(
        `UPDATE identity_consent SET withdrawn_at=UTC_TIMESTAMP(3),withdraw_reference=?
         WHERE person_id=? AND withdrawn_at IS NULL`, [command.reference, command.personId]);
      await log(command.personId);
      return { state: 'absent' };
    }

    // Checking, verifying and contesting belong to someone the record does not concern.
    if (!actor || !manager) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    if ((await interestSet(db, context.organisationId, actor.personId)).has(command.personId)) {
      throw new RequestError(403, 'DECIDER_CONFLICT');
    }
    if (!held) throw new RequestError(404, 'NOT_FOUND');
    if (command.action === 'nin.verify') {
      if (held.state !== 'declared' && held.state !== 'checking') throw new RequestError(409, 'NIN_STATE_CONFLICT');
      // The number is typed again from the supporting document: it is never shown to be compared.
      if (normaliseNin(command.nin) !== open(requireKeys(config.ninKeys), held.key_id, held.sealed, held.person_id)) {
        throw new RequestError(409, 'NIN_MISMATCH');
      }
      await db.execute(
        `UPDATE identity_nin SET state='verified',evidence_reference=?,verified_by=?,verified_at=UTC_TIMESTAMP(3)
         WHERE person_id=?`, [command.reference, actor.personId, command.personId]);
    } else {
      if (command.action === 'nin.check' && held.state !== 'declared') throw new RequestError(409, 'NIN_STATE_CONFLICT');
      await db.execute('UPDATE identity_nin SET state=? WHERE person_id=?',
        [command.action === 'nin.check' ? 'checking' : 'contested', command.personId]);
    }
    await log(command.personId);
    return { state: command.action === 'nin.verify' ? 'verified' : command.action === 'nin.check' ? 'checking' : 'contested' };
  });
}

export type Identified = {
  id: string; name: string; state: 'absent' | 'declared' | 'checking' | 'verified' | 'contested'; masked: string;
  adult: boolean; account: boolean;
};

async function describe(db: Database, keys: NinKeys | undefined, person: { id: string; name: string }): Promise<Identified> {
  const held = await heldBy(db, person.id);
  const [civil] = await db.execute<(RowDataPacket & { birth_date: string })[]>(
    'SELECT birth_date FROM person_civil WHERE person_id=?', [person.id]);
  const [accounts] = await db.execute<RowDataPacket[]>('SELECT account_id FROM account_person WHERE person_id=?', [person.id]);
  return {
    ...person, state: (held?.state ?? 'absent') as Identified['state'],
    masked: held && keys?.keys.has(held.key_id) ? mask(open(keys, held.key_id, held.sealed, held.person_id)) : '',
    adult: Boolean(civil[0]) && ageOn(civil[0]!.birth_date, civilToday()) >= civilMajority, account: accounts.length > 0,
  };
}

// The signed-in person and the children they represent.
export async function myIdentifiers(pool: Pool, config: AssociationConfig, session: string | undefined) {
  return transaction(pool, async (db) => {
    const actor = await individualActor(db, session);
    const [self] = await db.execute<(RowDataPacket & { id: string; name: string; organisation_id: string })[]>(
      'SELECT id,name,organisation_id FROM identity_person WHERE id=?', [actor.personId]);
    const children = (await authorisedFamilyMembers(db, actor.personId)).filter((entry) => entry.canRepresent);
    const people: Identified[] = [];
    for (const person of [self[0]!, ...children]) people.push(await describe(db, config.ninKeys, { id: person.id, name: person.name }));
    return { policy: await activePolicy(db, self[0]!.organisation_id), people };
  });
}

// For whoever keeps the records: provisional identities, numbers to check and adults still handled as minors.
export async function identifierRegister(pool: Pool, config: AssociationConfig, session: string | undefined) {
  return transaction(pool, async (db) => {
    const actor = await individualActor(db, session);
    if (!await holdsPeople(db, actor)) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    const [rows] = await db.execute<(RowDataPacket & { id: string; name: string; organisation_id: string })[]>(
      `SELECT p.id,p.name,p.organisation_id FROM identity_person p LEFT JOIN identity_nin n ON n.person_id=p.id
       ORDER BY FIELD(n.state,'contested','checking','declared') DESC,n.state IS NOT NULL,p.name,p.id LIMIT 100`);
    const people: Identified[] = [];
    for (const row of rows) people.push(await describe(db, config.ninKeys, { id: row.id, name: row.name }));
    const [organisation] = await db.query<(RowDataPacket & { id: string })[]>('SELECT id FROM organisation');
    return { policy: await activePolicy(db, organisation[0]!.id), people, keys: Boolean(config.ninKeys) };
  });
}
