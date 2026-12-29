import type { Pool, PoolConnection, RowDataPacket, ResultSetHeader } from 'mysql2/promise';
import { z } from 'zod';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { reference } from '../identity/access.ts';
import { journalIdentity, requireSecurityContext } from '../identity/context.ts';
import { recordRetention } from '../identity/retention.ts';
import { cardDesk, memberId } from './service.ts';

const category = 'member-card';
const commands = z.discriminatedUnion('action',[
  z.strictObject({action:z.literal('policy.set'),days:z.number().int().min(1).max(36_500),reference}),
  z.strictObject({action:z.literal('policy.clear'),reference}),
  z.strictObject({action:z.literal('purge'),card:memberId,confirm:z.literal('yes'),reference}),
]);

type Policy = RowDataPacket & {days:number;reference:string};
type Candidate = RowDataPacket & {id:string;state:string;closed_at:string;held:number;due:number};

// Expiration is inclusive to the end of the Algerian civil day. For explicitly
// ended cards use their recorded closure; unknown historical closure is held.
const closure = `CASE WHEN k.state='issued' AND k.expires_on<DATE(UTC_TIMESTAMP()+INTERVAL 1 HOUR)
  THEN TIMESTAMP(DATE_ADD(k.expires_on,INTERVAL 1 DAY))-INTERVAL 1 HOUR
  WHEN k.state<>'issued' THEN k.ended_at ELSE NULL END`;
const candidates = `SELECT k.id,k.state,(${closure}) AS closed_at,
  (EXISTS(SELECT 1 FROM card_event_admission e WHERE e.card_id=k.id) OR EXISTS(SELECT 1 FROM ticket_event_entry e WHERE e.card_id=k.id)) AS held,
  COALESCE(DATE_ADD((${closure}),INTERVAL r.days DAY)<=UTC_TIMESTAMP(3),0) AS due
  FROM member_card k JOIN identity_person p ON p.id=k.person_id
  LEFT JOIN document_retention r ON r.organisation_id=p.organisation_id AND r.category='member-card'
  WHERE p.organisation_id=? AND (${closure}) IS NOT NULL`;

async function manager(db: PoolConnection, token?: string) {
  const desk=await cardDesk(db,token);
  if(!desk.manage) throw new RequestError(403,'IDENTITY_ACCESS_DENIED');
  return desk.actor;
}

export async function cardRetentionDesk(pool:Pool,config:AssociationConfig,token?:string) {
  return transaction(pool,async db=>{
    const context=await requireSecurityContext(db,config);
    await manager(db,token);
    const [policies]=await db.execute<Policy[]>('SELECT days,reference FROM document_retention WHERE organisation_id=? AND category=?',
      [context.organisationId,category]);
    const [cards]=await db.execute<Candidate[]>(candidates+' ORDER BY due DESC,held ASC,closed_at,k.id LIMIT 100',[context.organisationId]);
    return {policy:policies[0]??null,cards};
  });
}

export async function operateCardRetention(pool:Pool,config:AssociationConfig,token:string|undefined,input:unknown) {
  const parsed=commands.safeParse(input);
  if(!parsed.success) throw new RequestError(422,'INVALID_INPUT');
  const command=parsed.data;
  // Essential protection of personal data remains available without a live
  // commercial licence; still requires an individual, unscoped membership mandate.
  return transaction(pool,async db=>{
    const context=await requireSecurityContext(db,config);
    const actor=await manager(db,token);
    if(command.action==='policy.set'||command.action==='policy.clear'){
      await recordRetention(db,context.organisationId,actor.accountId,category,command.reference,
        command.action==='policy.set'?command.days:undefined);
      await journalIdentity(db,context,{actor:actor.accountId,action:'card.retention-'+(command.action==='policy.set'?'set':'cleared'),
        subject:context.organisationId,reference:command.reference});
      return {done:true};
    }
    const [rows]=await db.execute<Candidate[]>(candidates+' AND k.id=? FOR UPDATE',[context.organisationId,command.card]);
    const candidate=rows[0];
    if(!candidate||!candidate.due) throw new RequestError(409,'RETENTION_NOT_DUE');
    if(candidate.held) throw new RequestError(409,'REQUEST_STATE_CONFLICT');
    // No cascades. The FK to event evidence also protects against concurrent
    // insertion. All normal issue/verification/admission operations share the installation lock.
    const [deleted]=await db.execute<ResultSetHeader>('DELETE FROM member_card WHERE id=?',[command.card]);
    if(deleted.affectedRows!==1) throw new RequestError(409,'REQUEST_STATE_CONFLICT');
    await journalIdentity(db,context,{actor:actor.accountId,action:'card.history-purged',subject:command.card,reference:command.reference});
    return {done:true};
  });
}
