// The inventory register: what the organisation owns or holds. It books nothing and values nothing by itself.
import { randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { centimes } from '../finance/money.ts';
import { coversOrgan, individualActor, liveGrants, reference } from '../identity/access.ts';
import type { Permission } from '../identity/access.ts';
import { journalIdentity, requireFeature, requireMutationContext, requireSecurityContext } from '../identity/context.ts';
import { civilToday } from '../profile.ts';
import { provenances, recordOrigin, takeoverState } from '../takeover/records.ts';
import { outstandingAssetUses } from './operations.ts';

export const assetStates = ['good', 'worn', 'damaged', 'unknown'] as const;
export type AssetState = (typeof assetStates)[number];

const place = z.string().trim().min(1).max(120).optional();
const fields = z.strictObject({
  label: z.string().trim().min(1).max(160), category: z.string().trim().min(1).max(80),
  quantity: z.coerce.number().int().min(1).max(1_000_000), state: z.enum(assetStates), location: place, holder: place,
  acquiredOn: z.iso.date().optional(), value: z.string().max(14).optional(), reference,
});
export type NewAsset = z.infer<typeof fields>;
const commands = z.discriminatedUnion('action', [
  fields.extend({ action: z.literal('asset.record'), provenance: z.enum(provenances).default('register') }),
  z.strictObject({ action: z.literal('asset.update'), assetId: z.uuid(), state: z.enum(assetStates), location: place,
    holder: place, note: z.string().trim().min(1).max(500).optional(), reference }),
  z.strictObject({ action: z.literal('asset.withdraw'), assetId: z.uuid(), withdrawnOn: z.iso.date(),
    note: z.string().trim().min(1).max(500), reference }),
]);

async function event(db: PoolConnection, asset: string, kind: 'record' | 'update' | 'withdrawal',
  now: { state: AssetState; location?: string | undefined; holder?: string | undefined }, note: string | undefined,
  proof: string, account: string) {
  await db.execute(
    'INSERT INTO asset_event (id,asset_id,kind,state,location,holder,note,reference,account_id) VALUES (?,?,?,?,?,?,?,?,?)',
    [randomUUID(), asset, kind, now.state, now.location ?? null, now.holder ?? null, note ?? null, proof, account]);
}

// Shared by the form and the takeover file.
export async function insertAsset(db: PoolConnection, organisation: string, input: NewAsset, account: string) {
  if (input.acquiredOn && input.acquiredOn > civilToday()) throw new RequestError(422, 'INVALID_DATE_RANGE');
  const id = randomUUID();
  await db.execute(
    `INSERT INTO asset (id,organisation_id,label,category,quantity,state,location,holder,acquired_on,acquisition_value,
       reference,account_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    [id, organisation, input.label, input.category, input.quantity, input.state, input.location ?? null,
      input.holder ?? null, input.acquiredOn ?? null, input.value ? centimes(input.value) : null, input.reference, account]);
  await event(db, id, 'record', input, undefined, input.reference, account);
  return id;
}

export async function operateAssets(pool: Pool, config: AssociationConfig, session: string | undefined, input: unknown) {
  const parsed = commands.safeParse(input);
  if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
  const command = parsed.data;
  return transaction(pool, async (db) => {
    const context = await requireMutationContext(db, config);
    requireFeature(context, 'ED-040');
    const actor = await individualActor(db, session);
    const grants = await liveGrants(db, actor.personId);
    // Taking something out of the inventory is left to whoever approves, not to whoever keeps it.
    const needed: Permission = command.action === 'asset.withdraw' ? 'finance.approve' : 'finance.record';
    if (!coversOrgan(grants, needed)) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    const organisation = context.organisationId;
    let subject: string;
    if (command.action === 'asset.record') {
      subject = await insertAsset(db, organisation, command, actor.accountId);
      const takeover = await takeoverState(db, organisation);
      // What was there before NASSIJ, or cannot be dated, is a declaration to be verified like any other.
      if (takeover.mode === 'existing' && (!command.acquiredOn || command.acquiredOn <= takeover.operatingFrom)) {
        await recordOrigin(db, organisation, { domain: 'assets', subjectType: 'asset', subjectId: subject,
          label: command.label, originDate: command.acquiredOn, provenance: command.provenance, evidence: command.reference },
        { account: actor.accountId });
      }
    } else {
      const [rows] = await db.execute<(RowDataPacket & { state: AssetState; location: string | null; holder: string | null })[]>(
        'SELECT state,location,holder FROM asset WHERE id=? AND organisation_id=? AND withdrawn_on IS NULL FOR UPDATE',
        [command.assetId, organisation]);
      const held = rows[0];
      if (!held) throw new RequestError(404, 'NOT_FOUND');
      subject = command.assetId;
      if (command.action === 'asset.update') {
        await db.execute('UPDATE asset SET state=?,location=?,holder=? WHERE id=?',
          [command.state, command.location ?? null, command.holder ?? null, subject]);
        await event(db, subject, 'update', command, command.note, command.reference, actor.accountId);
      } else {
        if (await outstandingAssetUses(db,subject)) throw new RequestError(409, 'ASSET_IN_USE');
        if (command.withdrawnOn > civilToday()) throw new RequestError(422, 'INVALID_DATE_RANGE');
        const [unverified] = await db.execute<RowDataPacket[]>(
          `SELECT id FROM takeover_record WHERE domain='assets' AND subject_type='asset' AND subject_id=?
           AND status<>'verified'`, [subject]);
        if (unverified.length) throw new RequestError(409, 'TAKEOVER_INCOMPLETE');
        await db.execute('UPDATE asset SET withdrawn_on=? WHERE id=?', [command.withdrawnOn, subject]);
        await event(db, subject, 'withdrawal', { state: held.state, location: held.location ?? undefined,
          holder: held.holder ?? undefined }, command.note, command.reference, actor.accountId);
      }
    }
    await journalIdentity(db, context, { actor: actor.accountId, action: command.action, subject,
      reference: command.reference });
    return { id: subject };
  });
}

export type Asset = RowDataPacket & {
  id: string; label: string; category: string; quantity: number; state: AssetState; location: string | null;
  holder: string | null; acquired_on: string | null; acquisition_value: number | null; reference: string;
  withdrawn_on: string | null;
};

export async function assetRegister(pool: Pool, config: AssociationConfig, session: string | undefined) {
  return transaction(pool, async (db) => {
    // Read with the security context alone: the register stays readable when the licence no longer allows writing.
    const context = await requireSecurityContext(db, config);
    const actor = await individualActor(db, session);
    const grants = await liveGrants(db, actor.personId);
    const record = coversOrgan(grants, 'finance.record');
    const withdraw = coversOrgan(grants, 'finance.approve');
    if (!record && !withdraw && !coversOrgan(grants, 'finance.read')) {
      throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    }
    const [assets] = await db.execute<Asset[]>(
      `SELECT * FROM asset WHERE organisation_id=? ORDER BY withdrawn_on IS NOT NULL,category,label LIMIT 500`,
      [context.organisationId]);
    return { assets, record, withdraw };
  });
}
