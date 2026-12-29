import { randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, RowDataPacket, ResultSetHeader } from 'mysql2/promise';
import { z } from 'zod';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { individualActor, liveGrants, reference } from '../identity/access.ts';
import { hasFeature, installedEdition, journalIdentity, requireFeature, requireMutationContext, requireSecurityContext } from '../identity/context.ts';
import type { Context, Rights } from '../identity/context.ts';
import { authorisedFamilyMembers } from '../identity/representation.ts';
import { ageOn,civilMajority,interestSet } from '../identity/civil.ts';
import { civilToday } from '../profile.ts';
import { assertApplicationSettled } from '../finance/fees.ts';
import { heldFile } from '../activities/public.ts';
import { decodeTicket,encodeTicket } from './token.ts';

const id=z.uuid();
const short=z.string().trim().min(1).max(120),long=z.string().trim().min(1).max(160);
const commands=z.discriminatedUnion('action',[
  z.strictObject({action:z.literal('policy.set'),offer:id,startsOn:z.iso.date(),endsOn:z.iso.date(),venueFr:long,venueAr:long,formulaFr:short,formulaAr:short,entryMode:z.enum(['once','daily']).default('once'),reference}),
  z.strictObject({action:z.literal('policy.cancel'),offer:id,reference}),
  z.strictObject({action:z.literal('issue'),application:id,reference}),
  z.strictObject({action:z.literal('revoke'),ticket:id,reference}),
]);
type Offer=RowDataPacket&{id:string;kind:string;title_fr:string;title_ar:string;state:string;starts_on:string|null;ends_on:string|null;venue_fr:string|null;venue_ar:string|null;formula_fr:string|null;formula_ar:string|null;entry_mode:'once'|'daily'|null;cancelled_at:string|null;locked:number};
export type Ticket=RowDataPacket&{id:string;application_id:string;person_id:string;organisation_id:string;offer_id:string;name:string;
  title_fr:string;title_ar:string;starts_on:string;ends_on:string;venue_fr:string;venue_ar:string;formula_fr:string;formula_ar:string;
  revoked_at:string|null;cancelled_at:string|null;entry_mode:'once'|'daily';state:string;fee_required:number;members_only:number;member_active:number;organisation:string};
const select=`SELECT t.id,t.application_id,t.revoked_at,a.person_id,a.state,o.id AS offer_id,o.organisation_id,
  p.name,o.title_fr,o.title_ar,b.starts_on,b.ends_on,b.venue_fr,b.venue_ar,b.formula_fr,b.formula_ar,b.entry_mode,b.cancelled_at,
  o.fee_required,o.members_only,g.legal_name AS organisation,
  EXISTS(SELECT 1 FROM identity_membership m WHERE m.active_person=a.person_id AND m.effective_from<=UTC_TIMESTAMP(3)) AS member_active
  FROM activity_ticket t JOIN registration_application a ON a.id=t.application_id
  JOIN activity_offer o ON o.id=a.offer_id JOIN ticket_policy b ON b.offer_id=o.id
  JOIN identity_person p ON p.id=a.person_id AND p.organisation_id=o.organisation_id JOIN administrative_identity g ON g.organisation_id=o.organisation_id`;
const notFound=()=>new RequestError(404,'NOT_FOUND');
const denied=()=>new RequestError(403,'IDENTITY_ACCESS_DENIED');
const permitted=(rights:Rights|undefined)=>hasFeature(rights,'ED-025')&&hasFeature(rights,'ED-053');
async function permissions(db:PoolConnection,token?:string){
  const actor=await individualActor(db,token),grants=await liveGrants(db,actor.personId);
  const broad=(permission:string)=>grants.some(g=>g.permission===permission&&g.organ_id===null&&g.family_id===null);
  return {actor,manage:broad('activities.manage'),decide:broad('registration.decide')};
}
async function settled(db:PoolConnection,application:string){
  try{await assertApplicationSettled(db,application);return true;}
  catch(error){if(error instanceof RequestError&&error.status===409&&['PAYMENT_REQUIRED','PAYMENT_NOT_VERIFIED','AMOUNT_NOT_APPROVED'].includes(error.code))return false;throw error;}
}
// Shared entitlement: never use another person's or another offer's debt.
export async function belongsToOffer(db:PoolConnection,organisation:string,offer:string,person:string){
  const [files]=await db.execute<(RowDataPacket&{id:string;fee_required:number})[]>(`SELECT a.id,o.fee_required
    FROM registration_application a JOIN activity_offer o ON o.id=a.offer_id
    WHERE a.offer_id=? AND a.person_id=? AND a.state='confirmed' AND o.organisation_id=? AND o.kind<>'membership'
    AND (o.members_only=0 OR EXISTS(SELECT 1 FROM identity_membership m WHERE m.active_person=a.person_id AND m.effective_from<=UTC_TIMESTAMP(3)))
    ORDER BY a.id`,[offer,person,organisation]);
  for(const file of files)if(!file.fee_required||await settled(db,file.id))return true;
  return false;
}
export async function ticketState(db:PoolConnection,ticket:Ticket){
  if(ticket.revoked_at)return 'revoked';
  if(ticket.cancelled_at||ticket.state!=='confirmed'||ticket.members_only&&!ticket.member_active)return 'invalid';
  if(ticket.fee_required&&!await settled(db,ticket.application_id))return 'invalid';
  if(ticket.ends_on<civilToday())return 'expired';
  if(ticket.starts_on>civilToday())return 'scheduled';
  return 'active';
}
// Called inside the existing confirmation transaction, or by an independent
// registration decider for a historical confirmed file. No policy => no ticket.
export async function issueConfiguredTicket(db:PoolConnection,context:Context&Partial<Rights>,application:string,account:string,proof:string){
  if(!context.edition||!context.nature||!permitted({edition:context.edition,nature:context.nature}))return undefined;
  const [files]=await db.execute<(RowDataPacket&{id:string;state:string;person_id:string|null;fee_required:number;members_only:number;ends_on:string;member_active:number})[]>(
    `SELECT a.id,a.state,a.person_id,o.fee_required,o.members_only,b.ends_on,
      EXISTS(SELECT 1 FROM identity_membership m WHERE m.active_person=a.person_id AND m.effective_from<=UTC_TIMESTAMP(3)) AS member_active
      FROM registration_application a JOIN activity_offer o ON o.id=a.offer_id JOIN ticket_policy b ON b.offer_id=o.id
      WHERE a.id=? AND o.organisation_id=? AND o.kind<>'membership' AND b.cancelled_at IS NULL FOR UPDATE`,[application,context.organisationId]);
  const file=files[0];
  if(!file||file.state!=='confirmed'||!file.person_id||file.ends_on<civilToday()||file.members_only&&!file.member_active)return undefined;
  if(file.fee_required&&!await settled(db,file.id))return undefined;
  const [[prior]]=await db.execute<(RowDataPacket&{id:string})[]>('SELECT id FROM activity_ticket WHERE active_application=?',[application]);
  if(prior)return prior.id;
  const ticket=randomUUID();
  await db.execute('INSERT INTO activity_ticket(id,application_id,reference,account_id) VALUES (?,?,?,?)',[ticket,application,proof,account]);
  await journalIdentity(db,context,{actor:account,action:'ticket.issued',subject:ticket,reference:proof});
  return ticket;
}

export async function ticketAdmin(pool:Pool,config:AssociationConfig,token?:string,offer?:string){
  return transaction(pool,async db=>{
    const context=await requireSecurityContext(db,config);
    const {manage,decide}=await permissions(db,token);
    if(!manage&&!decide)throw denied();
    const available=permitted((await installedEdition(db,config)).rights);
    const [offers]=await db.execute<Offer[]>(`SELECT o.id,o.kind,o.title_fr,o.title_ar,o.state,b.starts_on,b.ends_on,b.venue_fr,b.venue_ar,b.formula_fr,b.formula_ar,b.entry_mode,b.cancelled_at,(EXISTS(SELECT 1 FROM activity_ticket t JOIN registration_application a ON a.id=t.application_id WHERE a.offer_id=o.id) OR EXISTS(SELECT 1 FROM ticket_event_entry e WHERE e.offer_id=o.id) OR EXISTS(SELECT 1 FROM activity_session_offer s WHERE s.offer_id=o.id)) AS locked
      FROM activity_offer o LEFT JOIN ticket_policy b ON b.offer_id=o.id WHERE o.organisation_id=? AND o.kind<>'membership' ORDER BY o.created_at DESC LIMIT 200`,[context.organisationId]);
    if(offer&&!offers.some(o=>o.id===offer))throw notFound();
    const [files]=decide&&offer?await db.execute<(RowDataPacket&{id:string;name:string;ticket_id:string|null})[]>(
      `SELECT a.id,p.name,t.id AS ticket_id FROM registration_application a JOIN identity_person p ON p.id=a.person_id
       JOIN activity_offer o ON o.id=a.offer_id LEFT JOIN activity_ticket t ON t.active_application=a.id
       WHERE a.offer_id=? AND o.organisation_id=? AND a.state='confirmed' ORDER BY a.submitted_at DESC LIMIT 200`,[offer,context.organisationId]):[[]];
    return {offers,files,offer,manage,decide,available};
  });
}
export async function operateTicket(pool:Pool,config:AssociationConfig,token:string|undefined,input:unknown){
  const parsed=commands.safeParse(input);if(!parsed.success)throw new RequestError(422,'INVALID_INPUT');
  const c=parsed.data;
  return transaction(pool,async db=>{
    const context:Context&Partial<Rights>=c.action==='revoke'||c.action==='policy.cancel'?await requireSecurityContext(db,config):await requireMutationContext(db,config);
    const {actor,manage,decide}=await permissions(db,token);
    if(c.action==='policy.cancel'){
      if(!manage)throw denied();
      const [changed]=await db.execute<ResultSetHeader>(`UPDATE ticket_policy b JOIN activity_offer o ON o.id=b.offer_id
        SET b.cancelled_at=UTC_TIMESTAMP(3) WHERE b.offer_id=? AND o.organisation_id=? AND b.cancelled_at IS NULL`,[c.offer,context.organisationId]);
      if(changed.affectedRows!==1)throw new RequestError(409,'REQUEST_STATE_CONFLICT');
      await journalIdentity(db,context,{actor:actor.accountId,action:'ticket.event-cancelled',subject:c.offer,reference:c.reference});
      return {id:c.offer};
    }
    if(c.action==='policy.set'){
      if(!manage)throw denied();
      if(!config.identityKey)throw new RequestError(409,'CARD_KEY_REQUIRED');
      requireFeature(context,'ED-025');requireFeature(context,'ED-053');
      if(c.endsOn<c.startsOn||c.endsOn<civilToday())throw new RequestError(422,'INVALID_DATE_RANGE');
      const [[offer]]=await db.execute<RowDataPacket[]>("SELECT id FROM activity_offer WHERE id=? AND organisation_id=? AND kind<>'membership' FOR UPDATE",[c.offer,context.organisationId]);
      if(!offer)throw notFound();
      const [[used]]=await db.execute<RowDataPacket[]>('SELECT t.id FROM activity_ticket t JOIN registration_application a ON a.id=t.application_id WHERE a.offer_id=? LIMIT 1',[c.offer]);
      const [[cancelled]]=await db.execute<RowDataPacket[]>('SELECT offer_id FROM ticket_policy WHERE offer_id=? AND cancelled_at IS NOT NULL',[c.offer]);
      const [[entry]]=await db.execute<RowDataPacket[]>('SELECT person_id FROM ticket_event_entry WHERE offer_id=? LIMIT 1',[c.offer]);
      const [[session]]=await db.execute<RowDataPacket[]>('SELECT session_id FROM activity_session_offer WHERE offer_id=? LIMIT 1',[c.offer]);
      if(used||cancelled||entry||session)throw new RequestError(409,'REQUEST_STATE_CONFLICT');
      await db.execute(`INSERT INTO ticket_policy(offer_id,starts_on,ends_on,venue_fr,venue_ar,formula_fr,formula_ar,entry_mode,reference,account_id)
        VALUES (?,?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE starts_on=VALUES(starts_on),ends_on=VALUES(ends_on),venue_fr=VALUES(venue_fr),
        venue_ar=VALUES(venue_ar),formula_fr=VALUES(formula_fr),formula_ar=VALUES(formula_ar),entry_mode=VALUES(entry_mode),reference=VALUES(reference),account_id=VALUES(account_id)`,
        [c.offer,c.startsOn,c.endsOn,c.venueFr,c.venueAr,c.formulaFr,c.formulaAr,c.entryMode,c.reference,actor.accountId]);
      await journalIdentity(db,context,{actor:actor.accountId,action:'ticket.policy-set',subject:c.offer,reference:c.reference});return {id:c.offer};
    }
    if(!decide)throw denied();
    const [[file]]=await db.execute<(RowDataPacket&{person_id:string|null;id:string})[]>(c.action==='issue'?
      'SELECT a.id,a.person_id FROM registration_application a JOIN activity_offer o ON o.id=a.offer_id WHERE a.id=? AND o.organisation_id=?':
      'SELECT a.id,a.person_id FROM activity_ticket t JOIN registration_application a ON a.id=t.application_id JOIN activity_offer o ON o.id=a.offer_id WHERE t.id=? AND o.organisation_id=?',
      [c.action==='issue'?c.application:c.ticket,context.organisationId]);
    if(!file?.person_id)throw notFound();
    if((await interestSet(db,context.organisationId,actor.personId)).has(file.person_id))throw new RequestError(403,'DECIDER_CONFLICT');
    if(c.action==='issue'){
      requireFeature(context,'ED-025');requireFeature(context,'ED-053');
      if(!config.identityKey)throw new RequestError(409,'CARD_KEY_REQUIRED');
      const ticket=await issueConfiguredTicket(db,context,c.application,actor.accountId,c.reference);
      if(!ticket)throw new RequestError(409,'REQUEST_STATE_CONFLICT');
      return {id:ticket};
    }
    const [changed]=await db.execute<ResultSetHeader>('UPDATE activity_ticket SET revoked_at=UTC_TIMESTAMP(3) WHERE id=? AND revoked_at IS NULL',[c.ticket]);
    if(changed.affectedRows!==1)throw new RequestError(409,'REQUEST_STATE_CONFLICT');
    await journalIdentity(db,context,{actor:actor.accountId,action:'ticket.revoked',subject:c.ticket,reference:c.reference});
    return {id:c.ticket};
  });
}
export async function ticketFromToken(db:PoolConnection,config:AssociationConfig,value:string){
  const ticket=decodeTicket(config.identityKey,config.installationId,value);
  if(!ticket)return undefined;
  return (await db.execute<Ticket[]>(select+' WHERE t.id=?',[ticket]))[0][0];
}
export async function ticketForDisplay(pool:Pool,config:AssociationConfig,holder:string|{session:string|undefined},key:string,byApplication=false){
  return transaction(pool,async db=>{
    const context=await requireSecurityContext(db,config);
    const [[ticket]]=await db.execute<Ticket[]>(select+(byApplication?' WHERE a.id=?':' WHERE t.id=?')+
      ' AND o.organisation_id=? ORDER BY t.revoked_at IS NULL DESC,t.issued_at DESC,t.id LIMIT 1',[key,context.organisationId]);
    if(!ticket)throw notFound();
    if(typeof holder==='string')await heldFile(db,holder,ticket.application_id);
    else{
      const {decide}=await permissions(db,holder.session);
      if(!decide)await heldFile(db,holder,ticket.application_id);
    }
    const state=await ticketState(db,ticket);
    const valid=permitted((await installedEdition(db,config)).rights)&&config.identityKey&&(state==='active'||state==='scheduled');
    return {ticket,state:!valid&&(state==='active'||state==='scheduled')?'unavailable':state,code:valid?encodeTicket(config.identityKey,config.installationId,ticket.id):undefined};
  });
}
export async function myTickets(pool:Pool,config:AssociationConfig,token?:string){
  return transaction(pool,async db=>{
    const context=await requireSecurityContext(db,config);
    const {actor}=await permissions(db,token);
    const [[civil]]=await db.execute<(RowDataPacket&{birth_date:string})[]>('SELECT birth_date FROM person_civil WHERE person_id=?',[actor.personId]);
    const own=!civil||ageOn(civil.birth_date,civilToday())>=civilMajority?[actor.personId]:[];
    const people=[...new Set([...own,...(await authorisedFamilyMembers(db,actor.personId)).filter(p=>p.canRepresent).map(p=>p.id)])];
    if(!people.length)return [];
    return (await db.query<Ticket[]>(select+' WHERE o.organisation_id=? AND a.person_id IN (?) ORDER BY b.starts_on DESC,t.id LIMIT 200',[context.organisationId,people]))[0];
  });
}

export type EventPolicy=RowDataPacket&{starts_on:string;ends_on:string;entry_mode:'once'|'daily';cancelled_at:string|null};
export async function eventPolicy(db:PoolConnection,organisation:string,offer:string){
  return (await db.execute<EventPolicy[]>(`SELECT b.starts_on,b.ends_on,b.entry_mode,b.cancelled_at FROM ticket_policy b JOIN activity_offer o ON o.id=b.offer_id
    WHERE o.id=? AND o.organisation_id=? AND o.kind<>'membership' AND o.state<>'draft'`,[offer,organisation]))[0][0];
}
export function eventOpen(policy:EventPolicy){
  const today=civilToday();
  return !policy.cancelled_at&&policy.starts_on<=today&&today<=policy.ends_on;
}
// The existing installation mutation lock serialises both title paths. The
// unique key also protects the actual entry across devices and regenerated titles.
export async function configuredEventEntry(db:PoolConnection,policy:EventPolicy,offer:string,person:string,account:string,
  title:{ticket:string;card?:never}|{card:string;ticket?:never}){
  if(!eventOpen(policy))throw new RequestError(409,'NOT_ENTITLED');
  const slot=policy.entry_mode==='daily'?civilToday():'once';
  const [legacy]=await db.execute<RowDataPacket[]>(`SELECT person_id FROM card_event_admission WHERE offer_id=? AND person_id=?
    AND (?='once' OR DATE_FORMAT(entered_at+INTERVAL 1 HOUR,'%Y-%m-%d')=?)`,[offer,person,slot,slot]);
  const [prior]=await db.execute<RowDataPacket[]>('SELECT person_id FROM ticket_event_entry WHERE offer_id=? AND person_id=? AND slot_key=?',[offer,person,slot]);
  if(legacy.length||prior.length)return {allowed:false,reason:'already-entered'};
  await db.execute('INSERT INTO ticket_event_entry(offer_id,person_id,slot_key,ticket_id,card_id,account_id) VALUES (?,?,?,?,?,?)',
    [offer,person,slot,title.ticket??null,title.card??null,account]);
  return {allowed:true,reason:'allowed'};
}
