import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { coversOrgan, individualActor, liveGrants, reference, requirePerson } from '../identity/access.ts';
import { hasFeature, installedEdition, journalIdentity, requireFeature, requireMutationContext, requireSecurityContext } from '../identity/context.ts';
import { civilToday } from '../profile.ts';

const id = z.uuid();
const quantity = z.coerce.number().int().min(1).max(1_000_000);
const state = z.enum(['good','worn','damaged','unknown']);
const reservationFields={assetId:id,operationId:id,quantity,reference};
const schema = z.discriminatedUnion('action', [
  z.strictObject({ action:z.literal('use.open'), operationId:id, assetId:id, kind:z.enum(['loan','maintenance']),
    borrowerId:id.optional(), quantity, dueOn:z.iso.date().optional(), purpose:z.string().trim().min(1).max(160), reference }),
  z.strictObject({action:z.literal('reservation.open'),...reservationFields,borrowerId:id,startsOn:z.iso.date(),dueOn:z.iso.date(),purpose:z.string().trim().min(1).max(160)}),
  z.strictObject({action:z.literal('reservation.cancel'),...reservationFields,reservationId:id}),
  z.strictObject({action:z.literal('reservation.fulfill'),...reservationFields,reservationId:id}),
  z.strictObject({ action:z.literal('use.return'), operationId:id, assetId:id, useId:id, quantity, state,
    note:z.string().trim().min(1).max(500).optional(), reference }),
]);
const filters = z.object({ page:z.coerce.number().int().min(1).max(10000).default(1), q:z.string().trim().max(120).default('') });
type Asset = RowDataPacket & { id:string; label:string; quantity:number; state:z.infer<typeof state>; withdrawn_on:string | null };
type Use = RowDataPacket & { id:string; kind:'loan'|'maintenance'|'unusable'; borrower:string|null; quantity:number; remaining:number;
  due_on:string|null; opened_at:string; purpose:string; reference:string };
type Reservation=RowDataPacket & {id:string;borrower:string;borrower_person_id:string;quantity:number;remaining:number;starts_on:string;due_on:string;purpose:string;reference:string};
type ReservationEvent=RowDataPacket & {reservation_id:string;kind:'cancelled'|'fulfilled';quantity:number;reference:string;recorded_at:string};
type Return = RowDataPacket & { use_id:string; quantity:number; state:z.infer<typeof state>; reference:string; note:string|null; recorded_at:string };

async function assetOf(db: PoolConnection, organisation: string, assetId: string) {
  const [assets] = await db.execute<Asset[]>(
    'SELECT id,label,quantity,state,withdrawn_on FROM asset WHERE id=? AND organisation_id=? FOR UPDATE', [assetId,organisation]);
  if (!assets[0]) throw new RequestError(404,'NOT_FOUND');
  return assets[0];
}

// Used by the common withdrawal, including after voluntary downgrade.
export async function outstandingAssetUses(db: PoolConnection, assetId: string) {
  const [[row]] = await db.execute<(RowDataPacket & { allocated:string|number })[]>(
    "SELECT COALESCE(SUM(remaining),0) AS allocated FROM asset_use WHERE asset_id=? AND remaining>0 AND kind<>'unusable'",[assetId]);
  const [[reserved]] = await db.execute<(RowDataPacket & {allocated:string|number})[]>(
    'SELECT COALESCE(SUM(remaining),0) AS allocated FROM asset_reservation WHERE asset_id=?',[assetId]);
  return Number(row?.allocated ?? 0)+Number(reserved?.allocated??0);
}

// Each active allocation occupies stock exactly once; uncertain condition is not lendable.
async function stockOf(db: PoolConnection, asset: Asset) {
  const [rows] = await db.execute<(RowDataPacket & { kind:Use['kind']; allocated:string|number })[]>(
    'SELECT kind,SUM(remaining) AS allocated FROM asset_use WHERE asset_id=? AND remaining>0 GROUP BY kind',[asset.id]);
  const byKind = (kind:Use['kind']) => Number(rows.find(row=>row.kind===kind)?.allocated ?? 0);
  const loaned=byKind('loan'), maintenance=byKind('maintenance'), unusable=byKind('unusable');
  const [[holds]]=await db.execute<(RowDataPacket & {allocated:string|number})[]>(
    'SELECT COALESCE(SUM(remaining),0) AS allocated FROM asset_reservation WHERE asset_id=?',[asset.id]);
  const reserved=Number(holds?.allocated??0);
  const unallocated=asset.quantity-loaned-maintenance-unusable-reserved;
  const unchecked=asset.state==='damaged'||asset.state==='unknown';
  return {total:asset.quantity,available:asset.withdrawn_on||unchecked?0:unallocated,loaned,maintenance,reserved,
    unusable:unusable+(unchecked?unallocated:0),withdrawn:Boolean(asset.withdrawn_on)};
}

export async function operateAssetUse(pool: Pool, config: AssociationConfig, session: string|undefined, input:unknown) {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new RequestError(422,'INVALID_INPUT');
  const command = parsed.data;
  return transaction(pool,async (db)=>{
    const context = await requireMutationContext(db,config);
    const actor = await individualActor(db,session);
    if (!coversOrgan(await liveGrants(db,actor.personId),'finance.record')) throw new RequestError(403,'IDENTITY_ACCESS_DENIED');
    // Returning existing allocations after downgrade is a common inventory correction, not a new optional allocation.
    requireFeature(context, command.action==='use.open'||command.action==='reservation.open'||command.action==='reservation.fulfill' ? 'ED-041' : 'ED-040');
    const asset = await assetOf(db,context.organisationId,command.assetId);
    if (asset.withdrawn_on) throw new RequestError(409,'REQUEST_STATE_CONFLICT');
    const [duplicates] = await db.execute<RowDataPacket[]>(
      `SELECT id FROM asset_use WHERE id=? UNION ALL SELECT id FROM asset_use_return WHERE id=? UNION ALL
       SELECT id FROM asset_reservation WHERE id=? UNION ALL SELECT id FROM asset_reservation_event WHERE id=?`,
      [command.operationId,command.operationId,command.operationId,command.operationId]);
    if (duplicates.length) throw new RequestError(409,'REQUEST_STATE_CONFLICT');
    if (command.action==='use.open') {
      if ((command.kind==='loan')!==Boolean(command.borrowerId) || command.dueOn && command.dueOn<civilToday()) {
        throw new RequestError(422,'INVALID_INPUT');
      }
      if (command.borrowerId) await requirePerson(db,context.organisationId,command.borrowerId);
      if (command.quantity>(await stockOf(db,asset)).available) {
        throw new RequestError(409,'ASSET_QUANTITY_UNAVAILABLE');
      }
      await db.execute(`INSERT INTO asset_use
        (id,asset_id,kind,borrower_person_id,quantity,remaining,due_on,purpose,reference,opened_by)
        VALUES (?,?,?,?,?,?,?,?,?,?)`,[command.operationId,asset.id,command.kind,command.borrowerId??null,command.quantity,
        command.quantity,command.dueOn??null,command.purpose,command.reference,actor.accountId]);
    } else if (command.action==='reservation.open') {
      if (command.startsOn<civilToday()||command.dueOn<command.startsOn) throw new RequestError(422,'INVALID_DATE_RANGE');
      await requirePerson(db,context.organisationId,command.borrowerId);
      if (command.quantity>(await stockOf(db,asset)).available) throw new RequestError(409,'ASSET_QUANTITY_UNAVAILABLE');
      await db.execute(`INSERT INTO asset_reservation (id,asset_id,borrower_person_id,quantity,remaining,starts_on,due_on,purpose,reference,opened_by)
        VALUES (?,?,?,?,?,?,?,?,?,?)`,[command.operationId,asset.id,command.borrowerId,command.quantity,command.quantity,
        command.startsOn,command.dueOn,command.purpose,command.reference,actor.accountId]);
    } else if(command.action==='reservation.cancel'||command.action==='reservation.fulfill') {
      const [rows]=await db.execute<Reservation[]>('SELECT * FROM asset_reservation WHERE id=? AND asset_id=? FOR UPDATE',[command.reservationId,asset.id]);
      const reservation=rows[0];
      if (!reservation) throw new RequestError(404,'NOT_FOUND');
      if (command.quantity>reservation.remaining) throw new RequestError(409,'ASSET_RETURN_EXCEEDS');
      const fulfill=command.action==='reservation.fulfill';
      if (fulfill && (reservation.starts_on>civilToday()||reservation.due_on<civilToday()||asset.state==='damaged'||asset.state==='unknown'))
        throw new RequestError(409,'REQUEST_STATE_CONFLICT');
      if (fulfill) await db.execute(`INSERT INTO asset_use
        (id,asset_id,kind,borrower_person_id,quantity,remaining,due_on,purpose,reference,opened_by)
        VALUES (?,?,'loan',?,?,?,?,?,?,?)`,[command.operationId,asset.id,reservation.borrower_person_id,command.quantity,
        command.quantity,reservation.due_on,reservation.purpose,command.reference,actor.accountId]);
      await db.execute('UPDATE asset_reservation SET remaining=remaining-? WHERE id=?',[command.quantity,reservation.id]);
      await db.execute(`INSERT INTO asset_reservation_event (id,reservation_id,kind,quantity,reference,account_id)
        VALUES (?,?,?,?,?,?)`,[command.operationId,reservation.id,fulfill?'fulfilled':'cancelled',command.quantity,command.reference,actor.accountId]);
    } else {
      const [uses] = await db.execute<(RowDataPacket & {remaining:number;kind:Use['kind']})[]>(
        'SELECT remaining,kind FROM asset_use WHERE id=? AND asset_id=? FOR UPDATE',[command.useId,asset.id]);
      if (!uses[0]) throw new RequestError(404,'NOT_FOUND');
      const use=uses[0];
      const unsafe=command.state==='damaged'||command.state==='unknown';
      if (use.kind==='unusable' && unsafe) throw new RequestError(422,'INVALID_INPUT');
      if (command.quantity>use.remaining) throw new RequestError(409,'ASSET_RETURN_EXCEEDS');
      await db.execute(`INSERT INTO asset_use_return (id,use_id,quantity,state,reference,note,account_id)
        VALUES (?,?,?,?,?,?,?)`,[command.operationId,command.useId,command.quantity,command.state,command.reference,command.note??null,actor.accountId]);
      await db.execute('UPDATE asset_use SET remaining=remaining-? WHERE id=?',[command.quantity,command.useId]);
      if (unsafe) {
        // The return ID also identifies the quarantine, linking the proof without changing it.
        const [collision] = await db.execute<RowDataPacket[]>('SELECT id FROM asset_use WHERE id=?',[command.operationId]);
        if (collision.length) throw new RequestError(409,'REQUEST_STATE_CONFLICT');
        await db.execute(`INSERT INTO asset_use
          (id,asset_id,kind,quantity,remaining,purpose,reference,opened_by)
          VALUES (?,?,'unusable',?,?,?,?,?)`,[command.operationId,asset.id,command.quantity,command.quantity,
          'Contrôle / فحص',command.reference,actor.accountId]);
      }
    }
    await journalIdentity(db,context,{actor:actor.accountId,action:'asset.'+command.action,subject:command.operationId,reference:command.reference});
    return {id:command.operationId};
  });
}

export async function assetUseDesk(pool:Pool,config:AssociationConfig,session:string|undefined,assetId:string,input:unknown) {
  const parsed=filters.safeParse(input);
  if (!parsed.success) throw new RequestError(422,'INVALID_INPUT');
  return transaction(pool,async (db)=>{
    const context=await requireSecurityContext(db,config);
    const actor=await individualActor(db,session);
    const grants=await liveGrants(db,actor.personId);
    const record=coversOrgan(grants,'finance.record');
    if (!record&&!coversOrgan(grants,'finance.approve')&&!coversOrgan(grants,'finance.read')) {
      throw new RequestError(403,'IDENTITY_ACCESS_DENIED');
    }
    const asset=await assetOf(db,context.organisationId,assetId);
    const {rights,edition}=await installedEdition(db,config);
    const canOpen=record&&!asset.withdrawn_on&&hasFeature(rights,'ED-041');
    const canReturn=record&&!asset.withdrawn_on&&hasFeature(rights,'ED-040');
    const {page,q}=parsed.data;
    const [uses]=await db.execute<Use[]>(`SELECT u.id,u.kind,p.name AS borrower,u.quantity,u.remaining,u.due_on,u.opened_at,u.purpose,u.reference
      FROM asset_use u LEFT JOIN identity_person p ON p.id=u.borrower_person_id
      WHERE u.asset_id=? ORDER BY u.remaining=0,u.opened_at DESC,u.id LIMIT 51 OFFSET ?`,[asset.id,(page-1)*50]);
    const shown=uses.slice(0,50);
    const returns=shown.length ? (await db.execute<Return[]>(`SELECT use_id,quantity,state,reference,note,recorded_at
      FROM asset_use_return WHERE use_id IN (${shown.map(()=>'?').join(',')}) ORDER BY recorded_at DESC,id LIMIT 201`,shown.map(use=>use.id)))[0] : [];
    const people=canOpen ? (await db.execute<(RowDataPacket & {id:string;name:string})[]>(
      `SELECT id,name FROM identity_person WHERE organisation_id=? AND (?='' OR LOCATE(?,name)>0) ORDER BY name,id LIMIT 101`,
      [context.organisationId,q,q]))[0] : [];
    const [reservations]=await db.execute<Reservation[]>(`SELECT r.*,p.name AS borrower FROM asset_reservation r JOIN identity_person p ON p.id=r.borrower_person_id
      WHERE r.asset_id=? ORDER BY r.remaining=0,r.starts_on,r.id LIMIT 51 OFFSET ?`,[asset.id,(page-1)*50]);
    const shownReservations=reservations.slice(0,50);
    const reservationEvents=shownReservations.length?(await db.execute<ReservationEvent[]>(`SELECT reservation_id,kind,quantity,reference,recorded_at
      FROM asset_reservation_event WHERE reservation_id IN (${shownReservations.map(()=>'?').join(',')}) ORDER BY recorded_at DESC,id LIMIT 201`,
      shownReservations.map(r=>r.id)))[0]:[];
    const [alerts]=await db.execute<(RowDataPacket & {kind:string;count:number|string})[]>(`SELECT 'loan' AS kind, COUNT(*) AS count FROM asset_use WHERE asset_id=? AND kind='loan' AND remaining>0 AND due_on<?
      UNION ALL SELECT 'reservation',COUNT(*) FROM asset_reservation WHERE asset_id=? AND remaining>0 AND due_on<?`,[asset.id,civilToday(),asset.id,civilToday()]);
    const stock=await stockOf(db,asset);
    return {asset,available:stock.available,stock,reservations:shownReservations,reservationEvents:reservationEvents.slice(0,200),moreReservationEvents:reservationEvents.length>200,alerts, today:civilToday(),uses:shown,more:uses.length>50||reservations.length>50,page,q,returns:returns.slice(0,200),moreReturns:returns.length>200,
      people:people.slice(0,100),morePeople:people.length>100,canOpen,canReturn,edition};
  });
}
