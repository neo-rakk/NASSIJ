import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { AssociationConfig } from '../../apps/nassij/src/config.ts';
import { civilToday } from '../../apps/nassij/src/profile.ts';
import { harness } from './identity-consolidation.ts';

export async function sportExamScenarios(app:FastifyInstance,pool:Pool,config:AssociationConfig,expired:string) {
  const api='/api/v1/activities/sport/examens';
  const h=harness(app,pool,config);
  const today=civilToday();
  const ref='RECETTE-ED030';
  const user=async(name:string,manage=false)=>{
    const account=await h.actor(name);
    if(manage) await h.mandate(account.personId,'activities.manage');
    return {...account,cookie:await h.fixtureSession(account.accountId)};
  };
  const manager=await user('exam-gestionnaire',true);
  const verifier=await user('exam-controleur',true);
  const student=await user('exam-candidat');
  const outsider=await user('exam-tiers');
  const coach=await user('exam-candidat-encadrant',true);
  const post=(path:string,input:object,cookie=manager.cookie)=>h.call(path,'POST',{reference:ref,...input},cookie);
  const command=(input:object,cookie=manager.cookie)=>post(api+'/command',input,cookie);
  const accepted=async(path:string,input:object,cookie=manager.cookie)=>{
    const response=await post(path,input,cookie);
    assert.equal(response.statusCode,200,response.body);
    return response.json<{id:string}>().id;
  };
  const read=(path:string,cookie=manager.cookie)=>h.call(path,'GET',undefined,cookie);
  const activities='/api/v1/activities/commands';
  const disciplines='/api/v1/activities/sport/commands';
  const judo=await accepted(disciplines,{action:'discipline.create',code:'judo',labelFr:'Judo',labelAr:'جودو'});
  await accepted(disciplines,{action:'discipline.activate',disciplineId:judo,declaredLabel:'Judo'});
  const football=await accepted(disciplines,{action:'discipline.create',code:'football',labelFr:'Football',labelAr:'كرة القدم'});
  await accepted(disciplines,{action:'discipline.activate',disciplineId:football,declaredLabel:'Football'});
  const offer=await accepted(activities,{action:'offer.create',kind:'grade-exam',titleFr:'Examen fictif de judo',
    titleAr:'امتحان جودو تجريبي',opensOn:today,closesOn:today});
  const ordinary=await accepted(activities,{action:'offer.create',kind:'activity',titleFr:'Activité sans examen',
    titleAr:'نشاط بدون امتحان',opensOn:today,closesOn:today});
  const program={action:'exam.configure',offerId:offer,disciplineId:judo,examOn:today,targetGrade:'Grade B',priorGrade:'Grade A',
    evidence:['licence'],authority:'Jury qualifié de recette',competenceReference:'MANDAT-FICTIF'};
  assert.equal((await read(api,outsider.cookie)).statusCode,403);
  assert.equal((await command(program,outsider.cookie)).statusCode,403);
  assert.equal((await command({...program,offerId:ordinary})).statusCode,404);
  assert.equal((await command({...program,competenceReference:''})).statusCode,422);
  await accepted(api+'/command',program);

  const application=async(person:string,state:'confirmed'|'submitted'='confirmed')=>{
    const household=randomUUID();
    const id=randomUUID();
    await pool.execute('INSERT INTO registration_household (id,token_digest,email) VALUES (?,?,?)',
      [household,randomBytes(32),'foyer-fictif@example.invalid']);
    await pool.execute(`INSERT INTO registration_application (id,offer_id,household_id,state,applicant_name,birth_date,answers,person_id)
      VALUES (?,?,?,?,?,'2000-01-01','{}',?)`,[id,offer,household,state,'Candidat fictif',person]);
    return id;
  };
  const candidate=await application(student.personId);
  const pending=await application(outsider.personId,'submitted');
  const self=await application(coach.personId);
  const result={action:'exam.result',applicationId:candidate,outcome:'passed',decidedOn:today,reference:'PV-FICTIF'};
  assert.equal((await command({...result,applicationId:pending})).statusCode,404);
  assert.equal((await command({...result,applicationId:self},coach.cookie)).statusCode,403);
  assert.equal((await command({...result,decidedOn:'2000-01-01'})).statusCode,422);
  const missing=await command(result);
  assert.equal(missing.statusCode,409);
  assert.equal(missing.json().error,'EXAM_REQUIREMENTS_MISSING');
  const grade=(discipline:string)=>({action:'grade.record',personId:student.personId,discipline,grade:'Grade A',
    awardedOn:today,authority:'Autorité externe de recette'});
  await accepted(activities,grade('Football'));
  const fields={disciplineId:judo,personId:student.personId,kind:'licence',issuer:'Émetteur fictif',externalReference:'LIC-FICTIVE',
    validFrom:today,evidenceLocation:'Registre papier de recette',reference:ref,confirm:'yes'};
  const boundary='sport-exam-fixture';
  const payload=Object.entries(fields).map(([key,value])=>`--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`).join('')+
    `--${boundary}--\r\n`;
  const recorded=await app.inject({method:'POST',url:'/api/v1/activities/sport/dossiers/record',payload,
    headers:{origin:config.origin,cookie:manager.cookie,'content-type':`multipart/form-data; boundary=${boundary}`}});
  assert.equal(recorded.statusCode,200,recorded.body);
  const proof=recorded.json<{id:string}>().id;
  await accepted('/api/v1/activities/sport/dossiers/command',{action:'record.verify',recordId:proof},verifier.cookie);
  assert.equal((await command(result)).statusCode,409); // A grade in the other discipline never qualifies.
  await accepted(activities,grade('Judo'));
  const passed=await accepted(api+'/command',result);
  assert.equal((await command(result)).statusCode,409);
  assert.equal((await command({...program,authority:'Autre autorité'})).statusCode,409);
  const [[unissued]]=await pool.query<RowDataPacket[]>('SELECT COUNT(*) AS total FROM sport_exam_award');
  assert.equal(Number(unissued?.total),0);

  const award={action:'exam.award',resultId:passed,awardedOn:today,reference:'ATTRIBUTION-FICTIVE'};
  assert.equal((await command({...award,reference:result.reference})).statusCode,422);
  const gradeId=await accepted(api+'/command',award);
  assert.equal((await command(award)).statusCode,409);
  const [[linked]]=await pool.execute<RowDataPacket[]>(`SELECT g.discipline,g.grade,g.authority,g.reference FROM sport_exam_award b
    JOIN activity_grade g ON g.id=b.grade_id WHERE b.result_id=?`,[passed]);
  assert.deepEqual({...linked},{discipline:'Judo',grade:'Grade B',authority:program.authority,reference:award.reference});
  const withdraw={action:'exam.result.withdraw',resultId:passed,reference:'RECTIFICATION-FICTIVE'};
  assert.equal((await command(withdraw)).json().error,'EXAM_GRADE_ACTIVE');
  await accepted(activities,{action:'grade.withdraw',gradeId});
  await accepted(api+'/command',withdraw);
  const corrected=await accepted(api+'/command',{...result,outcome:'failed',reference:'PV-RECTIFICATIF'});
  assert.equal((await command({...award,resultId:corrected})).statusCode,409);

  const own=await read(api+'/mine',student.cookie);
  assert.equal(own.statusCode,200,own.body);
  assert.deepEqual(new Set(own.json().results.map((row:{id:string})=>row.id)),new Set([passed,corrected]));
  assert.equal((await read(api+'/mine',outsider.cookie)).json().results.length,0);
  const page=await read('/activities/sport/examens?offerId='+offer+'&lang=ar');
  assert.equal(page.statusCode,200,page.body);
  assert.match(page.body,/dir="rtl"/);
  assert.match(page.body,/PV-RECTIFICATIF/);
  const [[installation]]=await pool.query<RowDataPacket[]>('SELECT licence_token FROM installation WHERE singleton=1');
  await pool.execute('UPDATE installation SET licence_token=? WHERE singleton=1',[expired]);
  try {
    assert.equal((await read(api+'?offerId='+offer)).json().canWrite,false);
    assert.equal((await read(api+'/mine',student.cookie)).statusCode,200);
    assert.equal((await command({...withdraw,resultId:corrected})).statusCode,409);
  } finally {
    await pool.execute('UPDATE installation SET licence_token=? WHERE singleton=1',[String(installation!.licence_token)]);
  }
}
