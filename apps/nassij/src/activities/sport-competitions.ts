import { randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { featureAvailable } from '../../../../packages/contracts/src/editions.ts';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { individualActor, reference } from '../identity/access.ts';
import { countedTwice, interestSet } from '../identity/civil.ts';
import { hasFeature, installedEdition, journalIdentity, requireFeature, requireMutationContext, requireSecurityContext } from '../identity/context.ts';
import { authorisedFamilyMembers } from '../identity/representation.ts';
import { civilToday } from '../profile.ts';
import { operationalDiscipline, sportManager } from './sport-catalogue.ts';
import { validSportEvidence } from './sport-dossiers.ts';
import type { SportRecordKind } from './sport-dossiers.ts';

const id=z.uuid();
const label=(max:number)=>z.string().trim().min(1).max(max);
const zoned=(value:string)=>/(?:Z|[+-]\d\d:\d\d)$/.test(value)?value:value+'+01:00';
const instant=z.iso.datetime({offset:true,local:true}).refine(value=>Number.isFinite(Date.parse(zoned(value))))
  .transform(value=>new Date(zoned(value)).toISOString());
const sqlTime=(date:string)=>date.slice(0,23).replace('T',' ');
const civilTime=(value:string)=>civilToday(new Date(value.replace(' ','T')+'Z'));
const commands=z.discriminatedUnion('action',[
  z.strictObject({action:z.literal('competition.create'),disciplineId:id,titleFr:label(160),titleAr:label(160),
    organiser:label(160),venue:label(160),territory:z.enum(['domestic','abroad']),startsAt:instant,endsAt:instant,reference}),
  z.strictObject({action:z.literal('competition.cancel'),competitionId:id,reference}),
  z.strictObject({action:z.literal('competition.enter'),competitionId:id,personId:id,reference}),
  z.strictObject({action:z.literal('competition.entry.withdraw'),competitionId:id,entryId:id,reference}),
  z.strictObject({action:z.literal('competition.result'),competitionId:id,entryId:id,
    outcome:z.enum(['participated','ranked','absent','retired']),placement:z.coerce.number().int().min(1).max(65535).optional(),reference}),
  z.strictObject({action:z.literal('competition.trip.prepare'),competitionId:id,meetingPlace:label(160),
    transport:label(120),departAt:instant,returnAt:instant,reference}),
  z.strictObject({action:z.literal('competition.trip.confirm'),competitionId:id,ministryReference:reference.optional(),
    federationReference:reference.optional(),reference}),
  z.strictObject({action:z.literal('competition.notice.publish'),competitionId:id,meetingAt:instant,meetingPlace:label(160),
    informationFr:label(500),informationAr:label(500),reference}),
]);
const scopeSchema=z.object({competitionId:id.optional(),disciplineId:id.optional(),q:z.string().trim().max(100).default(''),
  page:z.coerce.number().int().min(1).max(100000).default(1)});
const values=(input:unknown)=>input&&typeof input==='object'&&!Array.isArray(input)
  ?Object.fromEntries(Object.entries(input).filter(([,value])=>value!=='')):input;

export function competitionScope(input:unknown) {
  const parsed=scopeSchema.safeParse(values(input));
  if(!parsed.success) throw new RequestError(422,'INVALID_INPUT');
  return parsed.data;
}

type Row=RowDataPacket&{id:string};
type Competition=Row&{discipline_id:string;label_fr:string;label_ar:string;title_fr:string;title_ar:string;
  organiser:string;venue:string;territory:'domestic'|'abroad';starts_at:string;ends_at:string;reference:string;
  cancelled_at:string|null;cancellation_reference:string|null};
type Entry=Row&{person_id:string;name:string;reference:string;withdrawn_at:string|null;withdrawal_reference:string|null};
type Result=Row&{entry_id:string;outcome:'participated'|'ranked'|'absent'|'retired';placement:number|null;reference:string;revision:number};
type Trip=RowDataPacket&{meeting_place:string;depart_at:string;return_at:string;transport:string;reference:string;
  ministry_reference:string|null;federation_reference:string|null;confirmed_at:string|null};
type Notice=RowDataPacket&{version:number;meeting_at:string;meeting_place:string;information_fr:string;information_ar:string;reference:string};
const rows=async<T extends RowDataPacket>(db:PoolConnection,sql:string,args:(string|number|null)[]) => (await db.execute<T[]>(sql,args))[0];
const events=`SELECT c.*,d.label_fr,d.label_ar FROM sport_competition c JOIN sport_discipline d ON d.id=c.discipline_id`;

async function eventById(db:PoolConnection,organisation:string,id:string) {
  const [event]=await rows<Competition>(db,events+' WHERE c.id=? AND c.organisation_id=?',[id,organisation]);
  if(!event) throw new RequestError(404,'NOT_FOUND');
  return event;
}

async function evidenceForEvent(db:PoolConnection,org:string,event:Competition,person:string) {
  const required=await rows<RowDataPacket&{kind:SportRecordKind}>(db,`SELECT kind FROM sport_record_requirement
    WHERE discipline_id=? AND is_required=1 ORDER BY kind`,[event.discipline_id]);
  const proof:Record<string,string>={};
  for(const {kind} of required) {
    const found=await validSportEvidence(db,org,event.discipline_id,person,kind,civilTime(event.starts_at),civilTime(event.ends_at));
    if(!found) throw new RequestError(409,'COMPETITION_EVIDENCE_MISSING');
    proof[kind]=found;
  }
  return proof;
}

export async function operateCompetition(pool:Pool,config:AssociationConfig,session:string|undefined,input:unknown) {
  const parsed=commands.safeParse(values(input));
  if(!parsed.success) throw new RequestError(422,'INVALID_INPUT');
  const command=parsed.data;
  return transaction(pool,async db=>{
    const actor=await sportManager(db,session);
    const context=await requireMutationContext(db,config);
    requireFeature(context,'ED-031');
    const org=context.organisationId;
    const log=(subject:string)=>journalIdentity(db,context,{actor:actor.accountId,action:'sport.'+command.action,subject,reference:command.reference});
    if(command.action==='competition.create') {
      await operationalDiscipline(db,config,context,command.disciplineId);
      if(command.endsAt<=command.startsAt) throw new RequestError(422,'INVALID_DATE_RANGE');
      const competition=randomUUID();
      await db.execute(`INSERT INTO sport_competition (id,organisation_id,discipline_id,title_fr,title_ar,organiser,venue,
        territory,starts_at,ends_at,reference) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,[competition,org,command.disciplineId,
        command.titleFr,command.titleAr,command.organiser,command.venue,command.territory,sqlTime(command.startsAt),
        sqlTime(command.endsAt),command.reference]);
      await log(competition);
      return {id:competition};
    }
    const event=await eventById(db,org,command.competitionId);
    if(event.cancelled_at) throw new RequestError(409,'REQUEST_STATE_CONFLICT');
    if(command.action==='competition.cancel') {
      const results=await rows<Row>(db,`SELECT r.id FROM sport_competition_result r JOIN sport_competition_entry e ON e.id=r.entry_id
        WHERE e.competition_id=? LIMIT 1`,[event.id]);
      if(results.length) throw new RequestError(409,'REQUEST_STATE_CONFLICT');
      await db.execute('UPDATE sport_competition SET cancelled_at=UTC_TIMESTAMP(3),cancellation_reference=? WHERE id=?',
        [command.reference,event.id]);
      await log(event.id);
      return {id:event.id};
    }
    const assertDisinterested=async(person:string)=>{
      if((await interestSet(db,org,actor.personId)).has(person)) throw new RequestError(403,'DECIDER_CONFLICT');
    };
    if(command.action==='competition.enter') {
      await operationalDiscipline(db,config,context,event.discipline_id);
      const people=await rows<Row>(db,'SELECT id FROM identity_person WHERE id=? AND organisation_id=?',[command.personId,org]);
      if(!people.length) throw new RequestError(404,'NOT_FOUND');
      await assertDisinterested(command.personId);
      const roster=await rows<Row&{person_id:string}>(db,`SELECT id,person_id FROM sport_competition_entry
        WHERE competition_id=? AND withdrawn_at IS NULL`,[event.id]);
      if(roster.some(entry=>entry.person_id===command.personId)||await countedTwice(db,org,[...roster.map(entry=>entry.person_id),command.personId])) {
        throw new RequestError(409,'ALREADY_EXISTS');
      }
      const clashes=await rows<Row>(db,`SELECT c.id FROM sport_competition e JOIN sport_competition c ON c.id<>e.id
        JOIN sport_competition_entry r ON r.competition_id=c.id WHERE e.id=? AND c.organisation_id=e.organisation_id
        AND r.person_id=? AND r.withdrawn_at IS NULL AND c.cancelled_at IS NULL AND c.starts_at<e.ends_at AND c.ends_at>e.starts_at LIMIT 1`,
      [event.id,command.personId]);
      if(clashes.length) throw new RequestError(409,'COMPETITION_TIME_CONFLICT');
      const reference=await evidenceForEvent(db,org,event,command.personId);
      const entry=randomUUID();
      await db.execute('INSERT INTO sport_competition_entry (id,competition_id,person_id,reference,evidence) VALUES (?,?,?,?,?)',
        [entry,event.id,command.personId,command.reference,JSON.stringify(reference)]);
      await log(entry);
      return {id:entry};
    }
    if(command.action==='competition.trip.prepare') {
      if(sqlTime(command.departAt)>event.starts_at||sqlTime(command.returnAt)<event.ends_at) throw new RequestError(422,'INVALID_DATE_RANGE');
      const [existing]=await rows<Trip>(db,'SELECT * FROM sport_competition_trip WHERE competition_id=?',[event.id]);
      if(existing?.confirmed_at) throw new RequestError(409,'REQUEST_STATE_CONFLICT');
      await db.execute(`INSERT INTO sport_competition_trip (competition_id,meeting_place,depart_at,return_at,transport,reference)
        VALUES (?,?,?,?,?,?) ON DUPLICATE KEY UPDATE meeting_place=VALUES(meeting_place),depart_at=VALUES(depart_at),
        return_at=VALUES(return_at),transport=VALUES(transport),reference=VALUES(reference)`,[event.id,command.meetingPlace,
        sqlTime(command.departAt),sqlTime(command.returnAt),command.transport,command.reference]);
      await log(event.id);
      return {id:event.id};
    }
    if(command.action==='competition.trip.confirm') {
      if(event.territory==='abroad'&&(!command.ministryReference||!command.federationReference)) {
        throw new RequestError(409,'TRIP_APPROVAL_REQUIRED');
      }
      const [trip]=await rows<Trip>(db,'SELECT * FROM sport_competition_trip WHERE competition_id=?',[event.id]);
      if(!trip||trip.confirmed_at||trip.depart_at<sqlTime(new Date().toISOString())) throw new RequestError(409,'REQUEST_STATE_CONFLICT');
      const roster=await rows<Row&{person_id:string}>(db,'SELECT id,person_id FROM sport_competition_entry WHERE competition_id=? AND withdrawn_at IS NULL',[event.id]);
      if(!roster.length) throw new RequestError(409,'COMPETITION_ROSTER_REQUIRED');
      for(const entry of roster) await evidenceForEvent(db,org,event,entry.person_id);
      await db.execute(`UPDATE sport_competition_trip SET confirmed_at=UTC_TIMESTAMP(3),ministry_reference=?,federation_reference=?,reference=?
        WHERE competition_id=?`,[command.ministryReference??null,command.federationReference??null,command.reference,event.id]);
      await log(event.id);
      return {id:event.id};
    }
    if(command.action==='competition.notice.publish') {
      const meeting=sqlTime(command.meetingAt);
      if(meeting>event.starts_at||meeting<sqlTime(new Date().toISOString())) throw new RequestError(422,'INVALID_DATE_RANGE');
      if(event.territory==='abroad'&&!(await rows<RowDataPacket>(db,
        'SELECT confirmed_at FROM sport_competition_trip WHERE competition_id=? AND confirmed_at IS NOT NULL',[event.id])).length) {
        throw new RequestError(409,'TRIP_APPROVAL_REQUIRED');
      }
      const active=await rows<Row&{person_id:string}>(db,'SELECT id,person_id FROM sport_competition_entry WHERE competition_id=? AND withdrawn_at IS NULL',[event.id]);
      if(!active.length) throw new RequestError(409,'COMPETITION_ROSTER_REQUIRED');
      for(const entry of active) await evidenceForEvent(db,org,event,entry.person_id);
      const [last]=await rows<Notice>(db,'SELECT version FROM sport_competition_notice WHERE competition_id=? ORDER BY version DESC LIMIT 1',[event.id]);
      await db.execute('INSERT INTO sport_competition_notice VALUES (?,?,?,?,?,?,?)',[event.id,(last?.version??0)+1,meeting,command.meetingPlace,
        command.informationFr,command.informationAr,command.reference]);
      await log(event.id);
      return {id:event.id};
    }
    const [entry]=await rows<Entry>(db,`SELECT e.id,e.person_id FROM sport_competition_entry e
      WHERE e.id=? AND e.competition_id=? AND e.withdrawn_at IS NULL`,[command.entryId,event.id]);
    if(!entry) throw new RequestError(404,'NOT_FOUND');
    await assertDisinterested(entry.person_id);
    const [last]=await rows<Result>(db,'SELECT id,revision,outcome,placement FROM sport_competition_result WHERE entry_id=? ORDER BY revision DESC LIMIT 1',[entry.id]);
    if(command.action==='competition.entry.withdraw') {
      if(last) throw new RequestError(409,'REQUEST_STATE_CONFLICT');
      await db.execute('UPDATE sport_competition_entry SET withdrawn_at=UTC_TIMESTAMP(3),withdrawal_reference=? WHERE id=?',
        [command.reference,entry.id]);
      await log(entry.id);
      return {id:entry.id};
    }
    const ranked=command.outcome==='ranked';
    if(ranked!==Boolean(command.placement)) throw new RequestError(422,'INVALID_INPUT');
    if(event.ends_at>sqlTime(new Date().toISOString())) throw new RequestError(409,'COMPETITION_IN_PROGRESS');
    if(last?.outcome===command.outcome&&Number(last.placement??0)===(command.placement??0)) throw new RequestError(409,'ALREADY_EXISTS');
    const result=randomUUID();
    await db.execute('INSERT INTO sport_competition_result (id,entry_id,revision,outcome,placement,reference) VALUES (?,?,?,?,?,?)',
      [result,entry.id,(last?.revision??0)+1,command.outcome,command.placement??null,command.reference]);
    await log(result);
    return {id:result};
  });
}

async function readContext(db:PoolConnection,config:AssociationConfig) {
  const context=await requireSecurityContext(db,config);
  const {nature,rights}=await installedEdition(db,config);
  if(!nature||!featureAvailable('ED-031','pro',nature)) throw new RequestError(409,'PROFILE_ACTIVITY_FORBIDDEN');
  return {...context,canWrite:hasFeature(rights,'ED-031')};
}

const pageSize=50;
export async function competitionDesk(pool:Pool,config:AssociationConfig,session:string|undefined,input:unknown) {
  const scope=competitionScope(input);
  return transaction(pool,async db=>{
    await sportManager(db,session);
    const context=await readContext(db,config);
    const org=context.organisationId;
    const event=scope.competitionId?await eventById(db,org,scope.competitionId):undefined;
    const competitions=await rows<Competition>(db,events+` WHERE c.organisation_id=? AND (? IS NULL OR c.discipline_id=?)
      ORDER BY c.starts_at DESC,c.id LIMIT ? OFFSET ?`,[org,scope.disciplineId??null,scope.disciplineId??null,pageSize+1,(scope.page-1)*pageSize]);
    const disciplines=await rows<Row&{label_fr:string;label_ar:string}>(db,`SELECT id,label_fr,label_ar FROM sport_discipline
      WHERE organisation_id=? AND declaration_key IS NOT NULL AND archived_at IS NULL ORDER BY label_fr,id`,[org]);
    const people=event&&scope.q?await rows<Row&{name:string}>(db,'SELECT id,name FROM identity_person WHERE organisation_id=? AND LOCATE(?,name)>0 ORDER BY name,id LIMIT 50',[org,scope.q]):[];
    const entries=event?await rows<Entry>(db,`SELECT e.id,e.person_id,p.name,e.reference,e.withdrawn_at,e.withdrawal_reference
      FROM sport_competition_entry e JOIN identity_person p ON p.id=e.person_id AND p.organisation_id=?
      WHERE e.competition_id=? ORDER BY p.name,e.id`,[org,event.id]):[];
    const results=event?await rows<Result>(db,`SELECT r.id,r.entry_id,r.outcome,r.placement,r.reference,r.revision
      FROM sport_competition_result r JOIN sport_competition_entry e ON e.id=r.entry_id
      WHERE e.competition_id=? ORDER BY r.revision DESC,r.id`,[event.id]):[];
    const [trip]=event?await rows<Trip>(db,'SELECT * FROM sport_competition_trip WHERE competition_id=?',[event.id]):[];
    const [notice]=event?await rows<Notice>(db,'SELECT * FROM sport_competition_notice WHERE competition_id=? ORDER BY version DESC LIMIT 1',[event.id]):[];
    return {scope,event,competitions:competitions.slice(0,pageSize),disciplines,people,entries,results,trip,notice,
      canWrite:context.canWrite,hasNext:competitions.length>pageSize};
  });
}

type Personal=Row & {title_fr:string;title_ar:string;starts_at:string;ends_at:string;venue:string;cancelled_at:string|null;
  person_name:string;withdrawn_at:string|null;meeting_place:string|null;depart_at:string|null;return_at:string|null;
  transport:string|null;outcome:Result['outcome']|null;placement:number|null;notice_at:string|null;notice_place:string|null;
  information_fr:string|null;information_ar:string|null;notice_version:number|null};

export async function myCompetitions(pool:Pool,config:AssociationConfig,session:string|undefined,input:unknown) {
  const {page}=competitionScope(input);
  return transaction(pool,async db=>{
    const actor=await individualActor(db,session);
    const context=await readContext(db,config);
    const list=[actor.personId,...(await authorisedFamilyMembers(db,actor.personId)).map(item=>item.id)];
    const competitions=await rows<Personal>(db,`SELECT c.id,c.title_fr,c.title_ar,c.venue,c.starts_at,c.ends_at,c.cancelled_at,
      p.name AS person_name,e.withdrawn_at,t.meeting_place,t.depart_at,t.return_at,t.transport,last.outcome,last.placement,
      n.meeting_at AS notice_at,n.meeting_place AS notice_place,n.information_fr,n.information_ar,n.version AS notice_version
      FROM sport_competition c JOIN sport_competition_entry e ON e.competition_id=c.id
      JOIN identity_person p ON p.id=e.person_id AND p.organisation_id=c.organisation_id
      LEFT JOIN sport_competition_trip t ON t.competition_id=c.id AND t.confirmed_at IS NOT NULL AND c.cancelled_at IS NULL AND e.withdrawn_at IS NULL
      LEFT JOIN sport_competition_notice n ON n.competition_id=c.id AND c.cancelled_at IS NULL AND e.withdrawn_at IS NULL
        AND n.version=(SELECT MAX(v.version) FROM sport_competition_notice v WHERE v.competition_id=c.id)
      LEFT JOIN sport_competition_result last ON last.entry_id=e.id AND last.revision=(SELECT MAX(r.revision) FROM sport_competition_result r WHERE r.entry_id=e.id)
      WHERE c.organisation_id=? AND e.person_id IN (${list.map(()=>'?').join(',')})
      ORDER BY c.starts_at DESC,c.id,e.id LIMIT ? OFFSET ?`,[context.organisationId,...list,pageSize+1,(page-1)*pageSize]);
    return {page,hasNext:competitions.length>pageSize,competitions:competitions.slice(0,pageSize)};
  });
}
