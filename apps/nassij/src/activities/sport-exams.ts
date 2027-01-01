import { randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { featureAvailable } from '../../../../packages/contracts/src/editions.ts';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { individualActor, reference } from '../identity/access.ts';
import { interestSet } from '../identity/civil.ts';
import { hasFeature, installedEdition, journalIdentity, requireFeature, requireMutationContext, requireSecurityContext } from '../identity/context.ts';
import { authorisedFamilyMembers } from '../identity/representation.ts';
import { civilToday } from '../profile.ts';
import { insertGrade } from './commands.ts';
import { operationalDiscipline, sportManager } from './sport-catalogue.ts';

const id=z.uuid();
const label=(max:number)=>z.string().trim().min(1).max(max);
const proofKinds=z.array(z.enum(['affiliation','licence','club-insurance','person-insurance','aptitude'])).max(5);
const commands=z.discriminatedUnion('action',[
  z.strictObject({action:z.literal('exam.configure'),offerId:id,disciplineId:id,examOn:z.iso.date(),targetGrade:label(80),
    priorGrade:label(80).optional(),evidence:z.preprocess(value=>typeof value==='string'?[value]:value??[],proofKinds),
    authority:label(160),competenceReference:reference,reference}),
  z.strictObject({action:z.literal('exam.result'),applicationId:id,outcome:z.enum(['passed','failed','absent']),decidedOn:z.iso.date(),reference}),
  z.strictObject({action:z.literal('exam.result.withdraw'),resultId:id,reference}),
  z.strictObject({action:z.literal('exam.award'),resultId:id,awardedOn:z.iso.date(),reference}),
]);
const scopeSchema=z.object({offerId:id.optional(),personId:id.optional(),page:z.coerce.number().int().min(1).max(100000).default(1)});
type Row = RowDataPacket & { id:string };
type Programme = RowDataPacket & { discipline_id:string; label_fr:string; label_ar:string; declared_label:string|null;
  target_grade:string; prior_grade:string|null; evidence_kinds:unknown; exam_on:string;
  authority:string; competence_reference:string; rule_reference:string };
type Result = Row & { application_id:string; person_id:string; offer_id:string; outcome:'passed'|'failed'|'absent';
  decided_on:string; minutes_reference:string; withdrawn_at:string|null; withdrawn_grade:string|null; grade_id:string|null };

const values=(input:unknown)=>input&&typeof input==='object'&&!Array.isArray(input)
  ?Object.fromEntries(Object.entries(input).filter(([,value])=>value!=='')):input;
export function examScope(input:unknown) {
  const parsed=scopeSchema.safeParse(values(input));
  if(!parsed.success) throw new RequestError(422,'INVALID_INPUT');
  return parsed.data;
}

const rows=async <T extends RowDataPacket>(db:PoolConnection,sql:string,args:(string|number|null)[]) => (await db.execute<T[]>(sql,args))[0];
async function one<T extends RowDataPacket>(db:PoolConnection,sql:string,args:(string|number|null)[]) {
  const [row]=await rows<T>(db,sql,args);
  if(!row) throw new RequestError(404,'NOT_FOUND');
  return row;
}
const programmeSql=`SELECT x.*,d.label_fr,d.label_ar,d.declared_label FROM sport_exam_program x
  JOIN sport_discipline d ON d.id=x.discipline_id JOIN activity_offer o ON o.id=x.offer_id`;
const resultSql=`SELECT r.id,r.application_id,r.outcome,r.decided_on,r.minutes_reference,r.withdrawn_at,r.person_id,
  r.revision,r.withdrawal_reference,a.offer_id,b.grade_id,g.withdrawn_at AS withdrawn_grade,o.title_fr,o.title_ar,
  x.target_grade,p.name AS person_name FROM sport_exam_result r JOIN registration_application a ON a.id=r.application_id
  JOIN activity_offer o ON o.id=a.offer_id JOIN sport_exam_program x ON x.offer_id=a.offer_id
  JOIN identity_person p ON p.id=r.person_id AND p.organisation_id=o.organisation_id
  LEFT JOIN sport_exam_award b ON b.result_id=r.id LEFT JOIN activity_grade g ON g.id=b.grade_id`;
async function readContext(db:PoolConnection,config:AssociationConfig) {
  const context=await requireSecurityContext(db,config);
  const {nature,rights}=await installedEdition(db,config);
  if(!nature||!featureAvailable('ED-030','pro',nature)) throw new RequestError(409,'PROFILE_ACTIVITY_FORBIDDEN');
  return {...context,canWrite:hasFeature(rights,'ED-030')};
}

async function eligibility(db:PoolConnection,organisation:string,program:Programme,person:string) {
  const prior=program.prior_grade?await rows<Row>(db,`SELECT g.id FROM activity_grade g
    LEFT JOIN sport_exam_award award ON award.grade_id=g.id
    LEFT JOIN sport_exam_result r ON r.id=award.result_id
    LEFT JOIN registration_application a ON a.id=r.application_id
    LEFT JOIN sport_exam_program x ON x.offer_id=a.offer_id
    WHERE g.person_id=? AND g.grade=? AND g.awarded_on<=? AND g.withdrawn_at IS NULL
      AND (x.discipline_id=? OR (x.discipline_id IS NULL AND g.discipline IN (?,?,?)))
    ORDER BY g.awarded_on DESC,g.id LIMIT 1`,[person,program.prior_grade,program.exam_on,program.discipline_id,
    program.label_fr,program.label_ar,program.declared_label]):[];
  const evidence=proofKinds.parse(typeof program.evidence_kinds==='string'?JSON.parse(program.evidence_kinds):program.evidence_kinds);
  const proof:Record<string,string|null>={};
  for(const kind of evidence) {
    const found=await rows<Row>(db,`SELECT id FROM sport_record WHERE organisation_id=? AND discipline_id=? AND kind=?
      AND subject_key=? AND verified_at IS NOT NULL AND withdrawn_at IS NULL AND valid_from<=? AND (valid_until IS NULL OR valid_until>=?)
      ORDER BY valid_from DESC,id LIMIT 1`,[organisation,program.discipline_id,kind,
      kind==='affiliation'||kind==='club-insurance'?organisation:person,program.exam_on,program.exam_on]);
    proof[kind]=found[0]?.id??null;
  }
  return {priorGrade:prior[0]?.id??null,proof,eligible:(!program.prior_grade||Boolean(prior[0]))&&Object.values(proof).every(Boolean)};
}

export async function operateSportExam(pool:Pool,config:AssociationConfig,session:string|undefined,input:unknown) {
  const parsed=commands.safeParse(values(input));
  if(!parsed.success) throw new RequestError(422,'INVALID_INPUT');
  const command=parsed.data;
  return transaction(pool,async db=>{
    const actor=await sportManager(db,session);
    const context=await requireMutationContext(db,config);
    requireFeature(context,'ED-030');
    const org=context.organisationId;
    const log=(subject:string)=>journalIdentity(db,context,{actor:actor.accountId,action:'sport.'+command.action,subject,reference:command.reference});
    if(command.action==='exam.configure') {
      const offer=await one<Row&{discipline_id:string|null}>(db,`SELECT o.id,s.discipline_id FROM activity_offer o
        LEFT JOIN activity_group g ON g.id=o.group_id LEFT JOIN sport_section s ON s.section_id=g.section_id
        WHERE o.id=? AND o.organisation_id=? AND o.kind='grade-exam' FOR UPDATE`,[command.offerId,org]);
      await operationalDiscipline(db,config,context,command.disciplineId);
      if(offer.discipline_id&&offer.discipline_id!==command.disciplineId) throw new RequestError(409,'PROFILE_INCONSISTENT');
      const history=await rows<Row>(db,`SELECT r.id FROM sport_exam_result r JOIN registration_application a ON a.id=r.application_id
        WHERE a.offer_id=? LIMIT 1`,[offer.id]);
      if(history.length) throw new RequestError(409,'REQUEST_STATE_CONFLICT');
      await db.execute(`INSERT INTO sport_exam_program (offer_id,discipline_id,target_grade,prior_grade,evidence_kinds,exam_on,
        authority,competence_reference,rule_reference,recorded_by) VALUES (?,?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE
        discipline_id=VALUES(discipline_id),target_grade=VALUES(target_grade),prior_grade=VALUES(prior_grade),
        evidence_kinds=VALUES(evidence_kinds),exam_on=VALUES(exam_on),authority=VALUES(authority),
        competence_reference=VALUES(competence_reference),rule_reference=VALUES(rule_reference),recorded_by=VALUES(recorded_by)`,
      [offer.id,command.disciplineId,command.targetGrade,command.priorGrade??null,JSON.stringify([...new Set(command.evidence)]),
        command.examOn,command.authority,command.competenceReference,command.reference,actor.accountId]);
      await log(offer.id);
      return {id:offer.id};
    }
    const assertDisinterested=async(person:string)=>{
      if((await interestSet(db,org,actor.personId)).has(person)) throw new RequestError(403,'DECIDER_CONFLICT');
    };
    if(command.action==='exam.result') {
      const application=await one<Row&{person_id:string;offer_id:string}>(db,`SELECT a.id,a.person_id,a.offer_id
        FROM registration_application a JOIN activity_offer o ON o.id=a.offer_id
        JOIN identity_person p ON p.id=a.person_id AND p.organisation_id=o.organisation_id
        WHERE a.id=? AND o.organisation_id=? AND a.state='confirmed' AND o.kind='grade-exam' FOR UPDATE`,[command.applicationId,org]);
      await assertDisinterested(application.person_id);
      const program=await one<Programme>(db,programmeSql+' WHERE x.offer_id=? AND o.organisation_id=?',[application.offer_id,org]);
      if(command.decidedOn<program.exam_on||command.decidedOn>civilToday()) throw new RequestError(422,'INVALID_DATE_RANGE');
      const [last]=await rows<Row&{revision:number;withdrawn_at:string|null}>(db,
        'SELECT id,revision,withdrawn_at FROM sport_exam_result WHERE application_id=? ORDER BY revision DESC LIMIT 1',[application.id]);
      if(last&&!last.withdrawn_at) throw new RequestError(409,'ALREADY_EXISTS');
      const checks=await eligibility(db,org,program,application.person_id);
      if(command.outcome==='passed'&&!checks.eligible) throw new RequestError(409,'EXAM_REQUIREMENTS_MISSING');
      const result=randomUUID();
      await db.execute(`INSERT INTO sport_exam_result (id,application_id,person_id,revision,outcome,decided_on,minutes_reference,
        checks,recorded_by) VALUES (?,?,?,?,?,?,?,?,?)`,[result,application.id,application.person_id,(last?.revision??0)+1,
      command.outcome,command.decidedOn,command.reference,JSON.stringify(checks),actor.accountId]);
      await log(result);
      return {id:result};
    }
    const result=await one<Result>(db,resultSql+' WHERE r.id=? AND o.organisation_id=?',[command.resultId,org]);
    await assertDisinterested(result.person_id);
    if(result.withdrawn_at) throw new RequestError(409,'REQUEST_STATE_CONFLICT');
    if(command.action==='exam.result.withdraw') {
      if(result.grade_id&&!result.withdrawn_grade) throw new RequestError(409,'EXAM_GRADE_ACTIVE');
      await db.execute('UPDATE sport_exam_result SET withdrawn_at=UTC_TIMESTAMP(3),withdrawn_by=?,withdrawal_reference=? WHERE id=?',
        [actor.accountId,command.reference,result.id]);
      await log(result.id);
      return {id:result.id};
    }
    if(result.grade_id||result.outcome!=='passed') throw new RequestError(409,'REQUEST_STATE_CONFLICT');
    if(command.awardedOn<result.decided_on||command.awardedOn>civilToday()) throw new RequestError(422,'INVALID_DATE_RANGE');
    if(command.reference===result.minutes_reference) throw new RequestError(422,'EXAM_DECISION_REQUIRED');
    const program=await one<Programme>(db,programmeSql+' WHERE x.offer_id=? AND o.organisation_id=?',[result.offer_id,org]);
    const grade=await insertGrade(db,{personId:result.person_id,discipline:program.label_fr,grade:program.target_grade,
      authority:program.authority,awardedOn:command.awardedOn,reference:command.reference},actor.accountId);
    await db.execute('INSERT INTO sport_exam_award VALUES (?,?)',[result.id,grade]);
    await log(grade);
    return {id:grade};
  });
}

const pageSize=50;
type Caption=Row&{title_fr:string;title_ar:string;target_grade:string;person_name:string;revision:number;withdrawal_reference:string|null};
export async function sportExamDesk(pool:Pool,config:AssociationConfig,session:string|undefined,input:unknown) {
  const scope=examScope(input);
  return transaction(pool,async db=>{
    await sportManager(db,session);
    const context=await readContext(db,config);
    const org=context.organisationId;
    const offers=await rows<Row&{title_fr:string;title_ar:string}>(db,`SELECT id,title_fr,title_ar FROM activity_offer
      WHERE organisation_id=? AND kind='grade-exam' ORDER BY opens_on DESC,id`,[org]);
    if(scope.offerId&&!offers.some(offer=>offer.id===scope.offerId)) throw new RequestError(404,'NOT_FOUND');
    const disciplines=await rows<Row&{label_fr:string;label_ar:string}>(db,`SELECT id,label_fr,label_ar FROM sport_discipline
      WHERE organisation_id=? AND archived_at IS NULL AND declaration_key IS NOT NULL ORDER BY label_fr,id`,[org]);
    const [program]=scope.offerId?await rows<Programme>(db,programmeSql+' WHERE x.offer_id=? AND o.organisation_id=?',[scope.offerId,org]):[];
    const locked=Boolean(program&&scope.offerId&&(await rows<Row>(db,`SELECT r.id FROM sport_exam_result r
      JOIN registration_application a ON a.id=r.application_id WHERE a.offer_id=? LIMIT 1`,[scope.offerId])).length);
    const person=scope.personId?await one<Row&{name:string}>(db,'SELECT id,name FROM identity_person WHERE organisation_id=? AND id=?',
      [org,scope.personId]):undefined;
    const applications=scope.offerId&&program?await rows<Row&{name:string}>(db,`SELECT a.id,p.name FROM registration_application a
      JOIN identity_person p ON p.id=a.person_id AND p.organisation_id=? WHERE a.offer_id=? AND a.state='confirmed'
      AND (? IS NULL OR p.id=?) AND NOT EXISTS (SELECT 1 FROM sport_exam_result r WHERE r.application_id=a.id AND r.withdrawn_at IS NULL)
      ORDER BY p.name,a.id LIMIT 100`,[org,scope.offerId,scope.personId??null,scope.personId??null]):[];
    const results=await rows<Result&Caption>(db,resultSql+` WHERE o.organisation_id=? AND (? IS NULL OR a.offer_id=?)
      AND (? IS NULL OR r.person_id=?) ORDER BY r.decided_on DESC,r.recorded_at DESC,r.id LIMIT ? OFFSET ?`,
    [org,scope.offerId??null,scope.offerId??null,scope.personId??null,scope.personId??null,pageSize+1,(scope.page-1)*pageSize]);
    return {scope,offers,disciplines,person,program,locked,applications,canWrite:context.canWrite,today:civilToday(),
      hasNext:results.length>pageSize,results:results.slice(0,pageSize)};
  });
}

export async function mySportExams(pool:Pool,config:AssociationConfig,session:string|undefined,input:unknown) {
  const {page}=examScope(input);
  return transaction(pool,async db=>{
    const actor=await individualActor(db,session);
    const context=await readContext(db,config);
    const people=[actor.personId,...(await authorisedFamilyMembers(db,actor.personId)).map(person=>person.id)];
    const results=await rows<Result&Caption>(db,resultSql+` WHERE o.organisation_id=? AND r.person_id IN (${people.map(()=>'?').join(',')})
      ORDER BY r.decided_on DESC,r.recorded_at DESC,r.id LIMIT ? OFFSET ?`,[context.organisationId,...people,pageSize+1,(page-1)*pageSize]);
    return {page,hasNext:results.length>pageSize,results:results.slice(0,pageSize).map(result=>({
      id:result.id,title_fr:result.title_fr,title_ar:result.title_ar,person_name:result.person_name,
      target_grade:result.target_grade,outcome:result.outcome,decided_on:result.decided_on,withdrawn_at:result.withdrawn_at,
      grade_id:result.grade_id,withdrawn_grade:result.withdrawn_grade,
    }))};
  });
}
