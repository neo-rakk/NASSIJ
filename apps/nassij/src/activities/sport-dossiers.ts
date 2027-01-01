// ED-029: documentary records; no medical diagnosis or federation issuance.
import { randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import { featureAvailable } from '../../../../packages/contracts/src/editions.ts';
import type { AssociationConfig } from '../config.ts';
import { insertArchiveFile, insertDocument } from '../archives/commands.ts';
import { coversOrgan, individualActor, liveGrants, reference } from '../identity/access.ts';
import { interestSet } from '../identity/civil.ts';
import { hasFeature, installedEdition, journalIdentity, requireFeature, requireMutationContext, requireSecurityContext } from '../identity/context.ts';
import { authorisedFamilyMembers } from '../identity/representation.ts';
import { civilToday } from '../profile.ts';
import { scanUploads } from './public.ts';
import type { Upload } from './public.ts';
import { operationalDiscipline, sportManager } from './sport-catalogue.ts';
const kinds=['affiliation','licence','club-insurance','person-insurance','aptitude'] as const;
export type SportRecordKind=typeof kinds[number];
const clubKind=(kind:SportRecordKind)=>kind==='affiliation'||kind==='club-insurance';
const id=z.uuid();
const text=(max:number)=>z.string().trim().min(1).max(max);
const recordInput=z.strictObject({disciplineId:id,personId:id.optional(),kind:z.enum(kinds),issuer:text(120),
  externalReference:text(120),validFrom:z.iso.date(),validUntil:z.iso.date().optional(),evidenceLocation:text(160).optional(),
  reference,confirm:z.literal('yes')});
const commandInput=z.discriminatedUnion('action',[
  z.strictObject({action:z.literal('record.verify'),recordId:id,reference}),
  z.strictObject({action:z.literal('record.withdraw'),recordId:id,reference}),
  z.strictObject({action:z.literal('requirement.set'),disciplineId:id,kind:z.enum(kinds),
    required:z.union([z.boolean(),z.enum(['true','false']).transform(s=>s==='true')]),reference}),
]);
const queryInput=z.object({disciplineId:id.optional(),personId:id.optional(),q:z.string().trim().max(100).default(''),
  kind:z.enum(kinds).optional(),page:z.coerce.number().int().min(1).max(100000).default(1)});
const pageSize=50;
const withoutEmpty=(input:unknown):unknown=>typeof input==='object'&&input!==null&&!Array.isArray(input)
  ?Object.fromEntries(Object.entries(input).filter(([,v])=>v!=='')):input;
export function dossierScope(input:unknown) {
  const parsed=queryInput.safeParse(withoutEmpty(input));
  if(!parsed.success)throw new RequestError(422,'INVALID_INPUT');
  return parsed.data;
}
type Row=RowDataPacket&{id:string};
async function one<T extends Row>(db:PoolConnection,sql:string,values:(string|number|null)[]) {
  const [rows]=await db.execute<T[]>(sql,values);
  if(!rows[0])throw new RequestError(404,'NOT_FOUND');
  return rows[0];
}
const list=async<T extends RowDataPacket>(db:PoolConnection,sql:string,values:(string|number|null)[])=>(await db.execute<T[]>(sql,values))[0];

export async function validSportEvidence(db:PoolConnection,organisation:string,discipline:string,person:string,
  kind:SportRecordKind,from:string,through=from) {
  const [proof]=await list<Row>(db,`SELECT id FROM sport_record WHERE organisation_id=? AND discipline_id=? AND kind=?
    AND subject_key=? AND verified_at IS NOT NULL AND withdrawn_at IS NULL AND valid_from<=? AND (valid_until IS NULL OR valid_until>=?)
    ORDER BY valid_from DESC,id LIMIT 1`,[organisation,discipline,kind,clubKind(kind)?organisation:person,from,through]);
  return proof?.id??null;
}
async function readContext(db:PoolConnection,config:AssociationConfig) {
  const context=await requireSecurityContext(db,config);
  const {nature,rights}=await installedEdition(db,config);
  if(!nature||!featureAvailable('ED-029','pro',nature))throw new RequestError(409,'PROFILE_ACTIVITY_FORBIDDEN');
  return {context,rights};
}
async function medicalRight(db:PoolConnection,person:string) {
  return coversOrgan(await liveGrants(db,person),'people.manage');
}
async function assertMedical(db:PoolConnection,person:string,kind:SportRecordKind) {
  if(kind==='aptitude'&&!await medicalRight(db,person))throw new RequestError(403,'IDENTITY_ACCESS_DENIED');
}
async function assertPerson(db:PoolConnection,org:string,person:string) {
  await one(db,'SELECT id FROM identity_person WHERE id=? AND organisation_id=?',[person,org]);
}
async function noInterest(db:PoolConnection,org:string,actor:string,person:string|null|undefined) {
  if(person&&(await interestSet(db,org,actor)).has(person))throw new RequestError(403,'DECIDER_CONFLICT');
}
type Stored=Row&{person_id:string|null;kind:SportRecordKind;recorded_by:string;verified_by:string|null;withdrawn_at:string|null};

export async function createSportRecord(pool:Pool,config:AssociationConfig,session:string|undefined,input:unknown,uploads:Upload[]) {
  const parsed=recordInput.safeParse(withoutEmpty(input));
  if(!parsed.success||uploads.length>1||uploads.some(file=>file.code!=='sport')) throw new RequestError(422,'INVALID_INPUT');
  const record=parsed.data;
  if(clubKind(record.kind)===Boolean(record.personId)) throw new RequestError(422,'SPORT_RECORD_KIND_FORBIDDEN');
  if(record.validUntil&&record.validUntil<record.validFrom) throw new RequestError(422,'INVALID_DATE_RANGE');
  if(!record.evidenceLocation&&!uploads.length) throw new RequestError(422,'SPORT_EVIDENCE_REQUIRED');
  return transaction(pool,async db=>{
    const actor=await sportManager(db,session);
    const context=await requireMutationContext(db,config);
    requireFeature(context,'ED-029');
    const organisation=context.organisationId;
    await operationalDiscipline(db,config,context,record.disciplineId);
    await assertMedical(db,actor.personId,record.kind);
    if(record.personId) await assertPerson(db,organisation,record.personId);
    const subject=record.personId??organisation;
    const duplicates=await list<Row>(db,`SELECT id FROM sport_record WHERE organisation_id=? AND discipline_id=?
      AND subject_key=? AND kind=? AND issuer=? AND external_reference=?`,
    [organisation,record.disciplineId,subject,record.kind,record.issuer,record.externalReference]);
    if(duplicates.length) throw new RequestError(409,'ALREADY_EXISTS');
    let fileId:string|null=null;
    if(uploads[0]) {
      await scanUploads(config,uploads);
      const document=await insertDocument(db,organisation,{kind:'other',title:'Justificatif sportif',
        location:'Dossiers sportifs',reference:record.reference},actor.accountId);
      fileId=(await insertArchiveFile(db,config,organisation,document,uploads[0].data,actor.accountId)).id;
    }
    const id=randomUUID();
    await db.execute(`INSERT INTO sport_record (id,organisation_id,discipline_id,person_id,subject_key,kind,issuer,
      external_reference,valid_from,valid_until,evidence_location,file_id,reference,recorded_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [id,organisation,record.disciplineId,record.personId??null,subject,record.kind,record.issuer,record.externalReference,
      record.validFrom,record.validUntil??null,record.evidenceLocation??null,fileId,record.reference,actor.accountId]);
    await journalIdentity(db,context,{actor:actor.accountId,action:'sport.record.create',subject:id,reference:record.reference});
    return {id};
  });
}

export async function operateSportDossier(pool:Pool,config:AssociationConfig,session:string|undefined,input:unknown) {
  const parsed=commandInput.safeParse(input);
  if(!parsed.success) throw new RequestError(422,'INVALID_INPUT');
  const command=parsed.data;
  return transaction(pool,async db=>{
    const actor=await sportManager(db,session);
    const context=await requireMutationContext(db,config);
    requireFeature(context,'ED-029');
    let subject:string;
    if(command.action==='requirement.set') {
      subject=command.disciplineId;
      await operationalDiscipline(db,config,context,subject);
      await db.execute(`INSERT INTO sport_record_requirement (discipline_id,kind,is_required,reference,recorded_by) VALUES (?,?,?,?,?)
        ON DUPLICATE KEY UPDATE is_required=VALUES(is_required),reference=VALUES(reference),recorded_by=VALUES(recorded_by),recorded_at=UTC_TIMESTAMP(3)`,
      [subject,command.kind,command.required,command.reference,actor.accountId]);
    } else {
      subject=command.recordId;
      const record=await one<Stored>(db,`SELECT id,person_id,kind,recorded_by,verified_by,withdrawn_at FROM sport_record
        WHERE id=? AND organisation_id=? FOR UPDATE`,[subject,context.organisationId]);
      await assertMedical(db,actor.personId,record.kind);
      await noInterest(db,context.organisationId,actor.personId,record.person_id);
      if(record.withdrawn_at) throw new RequestError(409,'REQUEST_STATE_CONFLICT');
      if(command.action==='record.verify') {
        if(record.verified_by) throw new RequestError(409,'REQUEST_STATE_CONFLICT');
        const recorder=await one<Row>(db,'SELECT person_id AS id FROM account_person WHERE account_id=?',[record.recorded_by]);
        await noInterest(db,context.organisationId,actor.personId,recorder.id);
        await db.execute(`UPDATE sport_record SET verified_by=?,verified_at=UTC_TIMESTAMP(3),decision_reference=? WHERE id=?`,
          [actor.accountId,command.reference,subject]);
      } else {
        await db.execute(`UPDATE sport_record SET withdrawn_by=?,withdrawn_at=UTC_TIMESTAMP(3),withdraw_reference=? WHERE id=?`,
          [actor.accountId,command.reference,subject]);
      }
    }
    await journalIdentity(db,context,{actor:actor.accountId,action:'sport.'+command.action,subject,reference:command.reference});
    return {id:subject};
  });
}

type Scope=ReturnType<typeof dossierScope>;
type RecordRow=Stored&{discipline_id:string;discipline_fr:string;discipline_ar:string;person_name:string|null;issuer:string;
  external_reference:string;valid_from:string;valid_until:string|null;evidence_location:string|null;file_id:string|null;
  reference:string;recorded_at:string;verified_at:string|null;decision_reference:string|null;withdrawn_by:string|null;withdraw_reference:string|null};
const recordQuery=`SELECT r.id,r.discipline_id,d.label_fr AS discipline_fr,d.label_ar AS discipline_ar,r.person_id,p.name AS person_name,
  r.kind,r.issuer,r.external_reference,r.valid_from,r.valid_until,r.evidence_location,r.file_id,r.reference,r.recorded_by,r.recorded_at,
  r.verified_by,r.verified_at,r.decision_reference,r.withdrawn_by,r.withdrawn_at,r.withdraw_reference
  FROM sport_record r JOIN sport_discipline d ON d.id=r.discipline_id AND d.organisation_id=r.organisation_id
  LEFT JOIN identity_person p ON p.id=r.person_id AND p.organisation_id=r.organisation_id`;

function recordView(row:RecordRow,today:string,write:boolean,medical:boolean,account?:string) {
  const {file_id,...record}=row;
  const state:'withdrawn'|'verified'|'recorded'=row.withdrawn_at?'withdrawn':row.verified_at?'verified':'recorded';
  const status:'withdrawn'|'pending'|'future'|'expired'|'valid'=row.withdrawn_at?'withdrawn':!row.verified_at?'pending':row.valid_from>today?'future':
    row.valid_until&&row.valid_until<today?'expired':'valid';
  const authorised=row.kind!=='aptitude'||medical;
  if(!authorised) {
    record.issuer='';record.external_reference='';record.evidence_location=null;record.decision_reference=null;
  }
  return {...record,state,status,has_file:Boolean(file_id)&&authorised,
    can_download:Boolean(file_id)&&!row.withdrawn_at&&authorised,
    can_verify:write&&authorised&&state==='recorded'&&account!==row.recorded_by,
    can_withdraw:write&&authorised&&state!=='withdrawn'};
}

async function scopedRecords(db:PoolConnection,organisation:string,scope:Scope,medical:boolean,limit:number,offset:number) {
  const where=['r.organisation_id=?'];
  const values:(string|number)[]=[organisation];
  if(scope.disciplineId) {where.push('r.discipline_id=?');values.push(scope.disciplineId);}
  if(scope.personId) {where.push('(r.person_id=? OR r.person_id IS NULL)');values.push(scope.personId);}
  if(scope.kind) {where.push('r.kind=?');values.push(scope.kind);}
  if(scope.q) {
    where.push(medical?'(LOCATE(?,p.name)>0 OR LOCATE(?,r.external_reference)>0)':
      '(LOCATE(?,p.name)>0 OR (r.kind<>\'aptitude\' AND LOCATE(?,r.external_reference)>0))');
    values.push(scope.q,scope.q);
  }
  return list<RecordRow>(db,`${recordQuery} WHERE ${where.join(' AND ')} ORDER BY r.recorded_at DESC,r.id LIMIT ? OFFSET ?`,
    [...values,limit,offset]);
}

export async function sportDossierDesk(pool:Pool,config:AssociationConfig,session:string|undefined,input:unknown,exporting=false) {
  const scope=dossierScope(input);
  return transaction(pool,async db=>{
    const actor=await sportManager(db,session);
    const {context,rights}=await readContext(db,config);
    const org=context.organisationId;
    const canWrite=hasFeature(rights,'ED-029');
    const canMedical=await medicalRight(db,actor.personId);
    const disciplines=await list<Row&{label_fr:string;label_ar:string;archived_at:string|null;declaration_key:string|null}>(db,
      'SELECT id,label_fr,label_ar,archived_at,declaration_key FROM sport_discipline WHERE organisation_id=? ORDER BY label_fr,id',[org]);
    if(scope.disciplineId&&!disciplines.some(item=>item.id===scope.disciplineId)) throw new RequestError(404,'NOT_FOUND');
    if(scope.personId) await assertPerson(db,org,scope.personId);
    const persons=scope.personId?await list<Row&{name:string}>(db,'SELECT id,name FROM identity_person WHERE organisation_id=? AND id=?',[org,scope.personId]):
      scope.q?await list<Row&{name:string}>(db,'SELECT id,name FROM identity_person WHERE organisation_id=? AND LOCATE(?,name)>0 ORDER BY name,id LIMIT 50',[org,scope.q]):[];
    const today=civilToday();
    const requirements=await list<RowDataPacket&{discipline_id:string;kind:SportRecordKind;is_required:number;reference:string;fulfilled:number|null}>(db,
      `SELECT q.discipline_id,q.kind,q.is_required,q.reference,
        CASE WHEN q.kind NOT IN ('affiliation','club-insurance') AND ? IS NULL THEN NULL ELSE EXISTS (
          SELECT 1 FROM sport_record r WHERE r.organisation_id=d.organisation_id AND r.discipline_id=d.id AND r.kind=q.kind
          AND (r.person_id IS NULL OR r.person_id=?) AND r.verified_at IS NOT NULL AND r.withdrawn_at IS NULL
          AND r.valid_from<=? AND (r.valid_until IS NULL OR r.valid_until>=?)) END AS fulfilled
        FROM sport_record_requirement q JOIN sport_discipline d ON d.id=q.discipline_id
        WHERE d.organisation_id=? AND (? IS NULL OR d.id=?) ORDER BY d.label_fr,q.kind`,
      [scope.personId??null,scope.personId??null,today,today,org,scope.disciplineId??null,scope.disciplineId??null]);
    const limit=exporting?2000:pageSize;
    const records=await scopedRecords(db,org,scope,canMedical,limit+1,exporting?0:(scope.page-1)*pageSize);
    if(exporting&&records.length>limit) throw new RequestError(422,'EXPORT_SCOPE_REQUIRED');
    if(exporting) await journalIdentity(db,context,{actor:actor.accountId,action:'sport.record.export',subject:scope.personId});
    return {scope,canWrite,canMedical,persons,hasNext:records.length>limit,
      disciplines:disciplines.map(({archived_at,declaration_key,...row})=>({...row,operational:!archived_at&&Boolean(declaration_key)})),
      requirements:requirements.map(({is_required,fulfilled,...row})=>({...row,required:Boolean(is_required),fulfilled:fulfilled===null?null:Boolean(fulfilled)})),
      records:records.slice(0,limit).map(row=>recordView(row,today,canWrite,canMedical,actor.accountId))};
  });
}

async function ownPeople(db:PoolConnection,person:string) {
  return [person,...(await authorisedFamilyMembers(db,person)).map(item=>item.id)];
}

export async function mySportDossiers(pool:Pool,config:AssociationConfig,session:string|undefined,input:unknown) {
  const {page}=dossierScope(input);
  return transaction(pool,async db=>{
    const actor=await individualActor(db,session);
    const {context}=await readContext(db,config);
    const people=await ownPeople(db,actor.personId);
    const rows=await list<RecordRow>(db,`${recordQuery} WHERE r.organisation_id=? AND r.person_id IN (${people.map(()=>'?').join(',')})
      ORDER BY r.recorded_at DESC,r.id LIMIT ? OFFSET ?`,[context.organisationId,...people,pageSize+1,(page-1)*pageSize]);
    return {page,hasNext:rows.length>pageSize,records:rows.slice(0,pageSize).map(row=>recordView(row,civilToday(),false,true))};
  });
}

export async function readSportProof(pool:Pool,config:AssociationConfig,session:string|undefined,id:string) {
  return transaction(pool,async db=>{
    const actor=await individualActor(db,session);
    const {context}=await readContext(db,config);
    const proof=await one<Stored&{mime:string;content:Buffer}>(db,`SELECT r.id,r.person_id,r.kind,f.mime,f.content FROM sport_record r
      JOIN archive_file f ON f.id=r.file_id AND f.organisation_id=r.organisation_id
      WHERE r.id=? AND r.organisation_id=? AND r.withdrawn_at IS NULL`,[id,context.organisationId]);
    if(!proof.person_id||!(await ownPeople(db,actor.personId)).includes(proof.person_id)) {
      const grants=await liveGrants(db,actor.personId);
      if(!coversOrgan(grants,'activities.manage')||(proof.kind==='aptitude'&&!coversOrgan(grants,'people.manage'))) {
        throw new RequestError(404,'NOT_FOUND');
      }
    }
    await journalIdentity(db,context,{actor:actor.accountId,action:'sport.record.read',subject:id});
    return {mime:proof.mime,content:proof.content};
  });
}
