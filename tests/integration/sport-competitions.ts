import assert from 'node:assert/strict';
import type { FastifyInstance } from 'fastify';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { AssociationConfig } from '../../apps/nassij/src/config.ts';
import { civilToday } from '../../apps/nassij/src/profile.ts';
import { harness } from './identity-consolidation.ts';

export async function sportCompetitionScenarios(app:FastifyInstance,pool:Pool,config:AssociationConfig,expired:string) {
  const api='/api/v1/activities/sport/competitions';
  const html='/activities/sport/competitions';
  const h=harness(app,pool,config);
  const reference='RECETTE-ED031';
  const day=(offset:number)=>civilToday(new Date(Date.now()+offset*86_400_000));
  const time=(offset:number,hour:string)=>`${day(offset)}T${hour}:00+01:00`;
  const user=async(name:string,manage=false)=>{
    const account=await h.actor(name);
    if(manage) await h.mandate(account.personId,'activities.manage');
    return {...account,cookie:await h.fixtureSession(account.accountId)};
  };
  const manager=await user('competition-gestion',true);
  const verifier=await user('competition-controle',true);
  const athlete=await user('competition-candidat');
  const outsider=await user('competition-tiers');
  const commands=(input:object,cookie=manager.cookie)=>h.call(api+'/command','POST',{reference,...input},cookie);
  const accepted=async(input:object)=>{
    const response=await commands(input);
    assert.equal(response.statusCode,200,response.body);
    return response.json<{id:string}>().id;
  };
  const sports=(input:object)=>h.call('/api/v1/activities/sport/commands','POST',{reference,...input},manager.cookie);
  const discipline=await sports({action:'discipline.create',code:'judo',labelFr:'Judo',labelAr:'جودو'});
  assert.equal(discipline.statusCode,200,discipline.body);
  const disciplineId=discipline.json<{id:string}>().id;
  assert.equal((await sports({action:'discipline.activate',disciplineId,declaredLabel:'Judo'})).statusCode,200);
  const requirement=await h.call('/api/v1/activities/sport/dossiers/command','POST',
    {action:'requirement.set',disciplineId,kind:'licence',required:true,reference},manager.cookie);
  assert.equal(requirement.statusCode,200,requirement.body);

  const competition={action:'competition.create',disciplineId,titleFr:'Tournoi fictif local',titleAr:'دورة محلية تجريبية',
    venue:'Salle de recette',organiser:'Organisateur fictif',territory:'domestic',startsAt:time(-1,'10:00'),endsAt:time(-1,'12:00')};
  assert.equal((await commands(competition,outsider.cookie)).statusCode,403);
  assert.equal((await commands({...competition,endsAt:time(-2,'12:00')})).statusCode,422);
  const local=await accepted(competition);
  const entry={action:'competition.enter',competitionId:local,personId:athlete.personId};
  const missing=await commands(entry);
  assert.equal(missing.statusCode,409);
  assert.equal(missing.json().error,'COMPETITION_EVIDENCE_MISSING');

  const fields={disciplineId,personId:athlete.personId,kind:'licence',issuer:'Émetteur fictif',externalReference:'LIC-ED031',
    validFrom:day(-3),validUntil:day(8),evidenceLocation:'Registre de recette',reference,confirm:'yes'};
  const boundary='recette-competition';
  const payload=Object.entries(fields).map(([name,value])=>`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`).join('')+
    `--${boundary}--\r\n`;
  const proof=await app.inject({method:'POST',url:'/api/v1/activities/sport/dossiers/record',payload,
    headers:{origin:config.origin,cookie:manager.cookie,'content-type':'multipart/form-data; boundary='+boundary}});
  assert.equal(proof.statusCode,200,proof.body);
  const verified=await h.call('/api/v1/activities/sport/dossiers/command','POST',
    {action:'record.verify',recordId:proof.json<{id:string}>().id,reference},verifier.cookie);
  assert.equal(verified.statusCode,200,verified.body);
  const entryId=await accepted(entry);
  assert.equal((await commands(entry)).statusCode,409);
  const created=await app.inject({method:'POST',url:html+'/command?lang=fr',
    payload:new URLSearchParams({...competition,startsAt:competition.startsAt.slice(0,16),endsAt:competition.endsAt.slice(0,16),reference}).toString(),
    headers:{origin:config.origin,cookie:manager.cookie,'content-type':'application/x-www-form-urlencoded'}});
  assert.equal(created.statusCode,303,created.body);
  const overlap=new URL(String(created.headers.location),config.origin).searchParams.get('competitionId');
  assert.ok(overlap,created.headers.location);
  assert.equal((await commands({...entry,competitionId:overlap})).json().error,'COMPETITION_TIME_CONFLICT');
  const result={action:'competition.result',competitionId:local,entryId,outcome:'ranked',placement:1};
  assert.equal((await commands({...result,placement:0})).statusCode,422);
  await accepted(result);
  assert.equal((await commands(result)).statusCode,409);
  await accepted({...result,placement:2,reference:'CORRECTION-FICTIVE'});
  assert.equal((await commands({action:'competition.cancel',competitionId:local})).statusCode,409);

  const abroad=await accepted({...competition,titleFr:'Rencontre extérieure fictive',titleAr:'منافسة خارجية تجريبية',
    territory:'abroad',startsAt:time(2,'10:00'),endsAt:time(2,'13:00')});
  const visitor=await accepted({...entry,competitionId:abroad});
  assert.equal((await commands({...result,competitionId:abroad,entryId:visitor})).json().error,'COMPETITION_IN_PROGRESS');
  const invitation={action:'competition.notice.publish',competitionId:abroad,meetingAt:time(1,'07:00'),meetingPlace:'Rendez-vous fictif',
    informationFr:'Prendre la tenue de recette.',informationAr:'إحضار الزي التجريبي.'};
  assert.equal((await commands(invitation)).json().error,'TRIP_APPROVAL_REQUIRED');
  await accepted({action:'competition.trip.prepare',competitionId:abroad,meetingPlace:'Rendez-vous fictif',
    departAt:time(1,'08:00'),returnAt:time(3,'17:30'),transport:'Bus fictif'});
  const trip={action:'competition.trip.confirm',competitionId:abroad,ministryReference:'ACCORD-MIN-FICTIF'};
  assert.equal((await commands(trip)).json().error,'TRIP_APPROVAL_REQUIRED');
  await accepted({...trip,federationReference:'ACCORD-FED-FICTIF'});
  await accepted(invitation);
  await accepted({...invitation,informationFr:'Prendre la tenue et la convocation de recette.'});

  const roster=await h.call(html+'/liste?competitionId='+abroad+'&lang=ar','GET',undefined,manager.cookie);
  assert.equal(roster.statusCode,200,roster.body);
  assert.match(roster.body,/dir="rtl"/);
  assert.match(roster.body,/Rendez-vous fictif/);
  assert.equal((await h.call(html+'/liste?competitionId='+abroad,'GET',undefined,outsider.cookie)).statusCode,403);
  const own=()=>h.call(api+'/mine','GET',undefined,athlete.cookie);
  const calendar=await own();
  assert.equal(calendar.statusCode,200,calendar.body);
  assert.match(String(calendar.headers['cache-control']),/no-store/);
  const entries=calendar.json().competitions;
  assert.equal(entries.find((item:{id:string})=>item.id===local).placement,2);
  assert.equal(entries.find((item:{id:string})=>item.id===abroad).notice_version,2);
  assert.equal(entries.find((item:{id:string})=>item.id===abroad).transport,'Bus fictif');
  assert.doesNotMatch(calendar.body,/ACCORD-MIN|ACCORD-FED/);
  assert.equal((await h.call(api+'/mine','GET',undefined,outsider.cookie)).json().competitions.length,0);
  await accepted({action:'competition.cancel',competitionId:abroad});
  const cancelled=(await own()).json().competitions.find((item:{id:string})=>item.id===abroad);
  assert.ok(cancelled.cancelled_at);
  assert.equal(cancelled.notice_at,null);
  assert.equal(cancelled.transport,null);
  const [[installed]]=await pool.query<RowDataPacket[]>('SELECT licence_token FROM installation WHERE singleton=1');
  await pool.execute('UPDATE installation SET licence_token=? WHERE singleton=1',[expired]);
  try {
    assert.equal((await own()).statusCode,200);
    assert.equal((await commands(competition)).statusCode,409);
  } finally {
    await pool.execute('UPDATE installation SET licence_token=? WHERE singleton=1',[String(installed!.licence_token)]);
  }
}
