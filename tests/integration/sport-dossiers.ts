// S2 / ED-029 — isolated CSA omnisport; every proof is fictional, no external issuance.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { AssociationConfig } from '../../apps/nassij/src/config.ts';
import { civilToday } from '../../apps/nassij/src/profile.ts';
import { harness } from './identity-consolidation.ts';

const api='/api/v1/activities/sport/dossiers';
const html='/activities/sport/dossiers';
const reference='RECETTE-ED029';
const day=86400000;
const date=(offset:number)=>civilToday(new Date(Date.now()+day*offset));
type RecordRow={id:string;discipline_id:string;person_id:string|null;kind:string;issuer:string;external_reference:string;
  valid_from:string;valid_until:string|null;state:string;status:string;evidence_location:string|null;has_file:boolean;
  recorded_by:string;verified_by:string|null;withdrawn_by:string|null;can_download:boolean};
type Requirement={discipline_id:string;kind:string;required:boolean;reference:string;fulfilled:boolean|null};
type Desk={records:RecordRow[];requirements:Requirement[];canWrite:boolean;canMedical:boolean;hasNext:boolean};

export async function sportDossierScenarios(app:FastifyInstance,pool:Pool,config:AssociationConfig,expired:string) {
  const h=harness(app,pool,config);
  const user=async(name:string,...permissions:string[])=>{
    const account=await h.actor(name);
    for(const permission of permissions) await h.mandate(account.personId,permission);
    return {...account,cookie:await h.fixtureSession(account.accountId)};
  };
  const manager=await user('sport-dossier-manager','activities.manage');
  const verifier=await user('sport-dossier-verifier','activities.manage');
  const medical=await user('sport-aptitude-depot','activities.manage','people.manage');
  const medicalVerifier=await user('sport-aptitude-controle','activities.manage','people.manage');
  const athlete=await user('sport-participant-externe');
  const parent=await user('sport-representant');
  const reader=await user('sport-consultation');
  const payer=await user('sport-payeur');
  const outsider=await user('sport-dossier-tiers');
  const keeper=await user('sport-archive','governance.manage');
  const family=await h.create('family.create','Famille fictive dossier sportif');
  await h.mandate(outsider.personId,'activities.manage',family);
  const legalRequest=randomUUID();
  await pool.execute(`INSERT INTO family_request (id,version,person_id,submitted_by,to_family_id,state,reason_ref)
    VALUES (?,1,?,?,?,'applied',?)`,[legalRequest,athlete.personId,athlete.personId,family,reference]);
  await pool.execute('INSERT INTO family_link (id,person_id,family_id,request_id,started_at) VALUES (UUID(),?,?,?,UTC_TIMESTAMP(3))',
    [athlete.personId,family,legalRequest]);
  const represent=await h.represent(athlete.personId,parent.personId,family);
  const consult=await h.represent(athlete.personId,reader.personId,family,'consult');
  await h.represent(athlete.personId,payer.personId,family,'pay');
  for(const who of [parent,reader,payer,outsider]) who.cookie=await h.fixtureSession(who.accountId);
  const read=(path:string,cookie=manager.cookie)=>h.call(path,'GET',undefined,cookie);
  const command=(payload:object,cookie=manager.cookie)=>h.call(api+'/command','POST',{reference,...payload},cookie);
  const ok=async(payload:object,cookie=manager.cookie)=>{
    const res=await command(payload,cookie);assert.equal(res.statusCode,200,res.body);
  };
  const sports=(payload:object)=>h.call('/api/v1/activities/sport/commands','POST',{reference,...payload},manager.cookie);
  const discipline=async(code:string,fr:string,ar:string)=>{
    const response=await sports({action:'discipline.create',code,labelFr:fr,labelAr:ar});
    assert.equal(response.statusCode,200,response.body);
    const id=response.json<{id:string}>().id;
    const activate=await sports({action:'discipline.activate',disciplineId:id,declaredLabel:fr});
    assert.equal(activate.statusCode,200,activate.body);
    return id;
  };
  const football=await discipline('football','Football','كرة القدم');
  const judo=await discipline('judo','Judo','جودو');
  const application=await h.create('person.create','Autre sportif fictif');

  const fields:Record<string,string>={disciplineId:football,kind:'affiliation',issuer:'Organisme fictif ED029',
    externalReference:'AFF-ED029',validFrom:date(-2),validUntil:date(10),evidenceLocation:'Registre physique fictif',reference,confirm:'yes'};
  const licenceFields={...fields,kind:'licence',personId:athlete.personId,externalReference:'LIC-ED029'};
  const aptitudeFields={...licenceFields,kind:'aptitude',externalReference:'APT-ED029',evidenceLocation:''};
  const pdf=Buffer.from('%PDF-1.4\n% aptitude sportive fictive, sans diagnostic\n%%EOF\n');
  const licencePdf=Buffer.from('%PDF-1.4\n% licence sportive fictive\n%%EOF\n');
  let ip=0;
  const upload=(form:Record<string,string>,cookie?:string,file?:Buffer)=>{
    const boundary='recette-dossier-'+randomUUID();
    const pieces:Buffer[]=Object.entries(form).flatMap(([name,value])=>[Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`)]);
    if(file) pieces.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="doc_sport"; filename="preuve.pdf"\r\nContent-Type: application/pdf\r\n\r\n`),file,Buffer.from('\r\n'));
    pieces.push(Buffer.from(`--${boundary}--\r\n`));
    return app.inject({url:api+'/record',method:'POST',payload:Buffer.concat(pieces),remoteAddress:'203.0.113.'+(++ip%250+1),
      headers:{origin:config.origin,'content-type':'multipart/form-data; boundary='+boundary,...(cookie?{cookie}:{})}});
  };
  const record=async(form:Record<string,string>,cookie=manager.cookie,file?:Buffer)=>{
    const res=await upload(form,cookie,file);
    assert.equal(res.statusCode,200,res.body);
    assert.match(String(res.headers['cache-control']),/no-store/);
    const id=res.json<{id:string}>().id;assert.match(id,/^[a-f0-9-]{36}$/);return id;
  };
  const desk=async(query='',cookie=manager.cookie)=>{
    const res=await read(api+query,cookie);assert.equal(res.statusCode,200,res.body);
    assert.match(String(res.headers['cache-control']),/no-store/);return res.json<Desk>();
  };
  const mine=async(cookie:string)=>{
    const res=await read(api+'/mine',cookie);assert.equal(res.statusCode,200,res.body);
    assert.match(String(res.headers['cache-control']),/no-store/);return res.json<{records:RecordRow[]}>().records;
  };
  const single=(s:Desk,id:string)=>{const row=s.records.find(r=>r.id===id);assert.ok(row,id);return row;};
  const req=(s:Desk,kind:string,d=football)=>{
    const r=s.requirements.find(x=>x.kind===kind&&x.discipline_id===d);assert.ok(r,kind);return r.fulfilled;
  };
  const scope='?disciplineId='+football;
  const person=scope+'&personId='+athlete.personId;
  const filePath=(id:string)=>html+'/files/'+id;
  const verify=(id:string,cookie=verifier.cookie)=>ok({action:'record.verify',recordId:id},cookie);

  assert.equal((await h.call(api,'GET')).statusCode,401);
  assert.equal((await read(api,outsider.cookie)).statusCode,403);
  assert.equal((await read(api+'/export',athlete.cookie)).statusCode,403);
  assert.equal((await upload(fields,outsider.cookie)).statusCode,403);
  assert.equal((await upload(fields)).statusCode,401);
  for(const query of ['?kind=bogus','?page=0','?page=1.5','?q='+'x'.repeat(101),'?disciplineId=invalid','?personId=bad']){
    assert.equal((await read(api+query)).statusCode,422,query);
  }
  for(const query of ['?disciplineId='+randomUUID(),'?personId='+randomUUID()]){
    assert.equal((await read(api+query)).statusCode,404,query);
  }
  for(const invalid of [
    {...fields,confirm:'no'}, {...fields,validFrom:date(3),validUntil:date(-3)}, {...fields,validFrom:'invalid'},
    {...fields,personId:athlete.personId}, {...fields,kind:'licence'}, {...fields,kind:'unknown'},
    {...fields,evidenceLocation:''}, {...fields,disciplineId:'broken'}, {...fields,issuer:''}
  ]) assert.equal((await upload(invalid,manager.cookie)).statusCode,422,JSON.stringify(invalid));
  assert.equal((await upload({...fields,disciplineId:randomUUID()},manager.cookie)).statusCode,404);
  assert.equal((await upload({...licenceFields,personId:randomUUID()},manager.cookie)).statusCode,404);
  assert.equal((await upload(aptitudeFields,manager.cookie,pdf)).statusCode,403);
  assert.equal((await upload(aptitudeFields,medical.cookie,Buffer.from('not PDF'))).statusCode,422);

  // Requirements are explicit by discipline and independent of any universal assumption.
  for(const kind of ['affiliation','licence','aptitude','person-insurance']) {
    await ok({action:'requirement.set',disciplineId:football,kind,required:true});
  }
  await ok({action:'requirement.set',disciplineId:judo,kind:'licence',required:true});
  let view=await desk(scope);
  assert.equal(view.canWrite,true);assert.equal(view.canMedical,false);
  assert.equal(req(view,'affiliation'),false);
  assert.equal(req(view,'licence'),null);
  assert.equal(req(await desk(person),'licence'),false);
  assert.equal((await desk(scope,medical.cookie)).canMedical,true);
  const aff=await record(fields);
  assert.equal((await upload(fields,manager.cookie)).statusCode,409);
  const lic=await record(licenceFields,manager.cookie,licencePdf);
  view=await desk(person);
  const pending=single(view,lic);
  assert.equal(pending.state,'recorded');assert.equal(pending.status,'pending');
  assert.equal(pending.recorded_by,manager.accountId);
  assert.equal(req(view,'licence'),false);
  assert.equal((await command({action:'record.verify',recordId:lic})).statusCode,403);
  await verify(aff);await verify(lic);
  view=await desk(person);
  const validated=single(view,lic);
  assert.equal(validated.state,'verified');assert.equal(validated.status,'valid');
  assert.equal(validated.verified_by,verifier.accountId);
  assert.equal(validated.has_file,true);assert.equal(validated.can_download,true);
  assert.deepEqual((await read(filePath(lic),manager.cookie)).rawPayload,licencePdf);
  assert.equal(req(view,'licence'),true);
  assert.equal(req(await desk(scope),'affiliation'),true);
  assert.equal(req(await desk('?disciplineId='+judo+'&personId='+athlete.personId),'licence',judo),false);
  assert.equal(req(await desk(scope+'&personId='+application),'licence'),false);

  // Dates are evaluated at the civil date, without changing recorded declarations.
  const future=await record({...licenceFields,externalReference:'LIC-FUTUR',validFrom:date(2),validUntil:date(5)});
  const past=await record({...licenceFields,externalReference:'LIC-ECHEU',validFrom:date(-20),validUntil:date(-1)});
  const indefinite=await record({...fields,kind:'club-insurance',validUntil:'',externalReference:'ASSURANCE-CLUB'});
  for(const id of [future,past,indefinite]) await verify(id);
  view=await desk(person);
  assert.equal(single(view,future).status,'future');assert.equal(single(view,past).status,'expired');
  assert.equal(single(await desk(scope),indefinite).status,'valid');
  assert.equal(single(await desk(scope),indefinite).valid_until,null);
  const aptitude=await record(aptitudeFields,medical.cookie,pdf);
  assert.equal((await command({action:'record.verify',recordId:aptitude},verifier.cookie)).statusCode,403);
  assert.equal((await command({action:'record.verify',recordId:aptitude},medical.cookie)).statusCode,403);
  await verify(aptitude,medicalVerifier.cookie);
  assert.equal(req(await desk(person),'aptitude'),true);
  assert.equal(single(await desk(person),aptitude).can_download,false);
  assert.equal(single(await desk(person,medical.cookie),aptitude).can_download,true);
  const download=await read(filePath(aptitude),medical.cookie);
  assert.equal(download.statusCode,200,download.body);
  assert.match(String(download.headers['cache-control']),/no-store/);
  assert.match(String(download.headers['content-disposition']),/attachment/);
  assert.deepEqual(download.rawPayload,pdf);

  // Personal proof access is independent of payer, membership and global staff roles.
  for(const who of [athlete,parent,reader]) {
    assert.ok((await mine(who.cookie)).some(r=>r.id===aptitude));
    assert.ok(!(await mine(who.cookie)).some(r=>r.id===aff));
    const res=await read(filePath(aptitude),who.cookie);
    assert.equal(res.statusCode,200,res.body);assert.deepEqual(res.rawPayload,pdf);
  }
  for(const who of [payer,outsider]) {
    assert.ok(!(await mine(who.cookie)).some(r=>r.id===aptitude));
    assert.equal((await read(filePath(aptitude),who.cookie)).statusCode,404);
  }
  assert.ok([403,404].includes((await read(filePath(aptitude),manager.cookie)).statusCode));
  assert.equal((await h.call(filePath(aptitude),'GET')).statusCode,401);
  assert.equal((await pool.execute<RowDataPacket[]>('SELECT id FROM identity_membership WHERE person_id=?',[athlete.personId]))[0].length,0);
  assert.equal((await pool.execute<RowDataPacket[]>('SELECT account_id FROM account_person WHERE person_id=?',[athlete.personId]))[0].length,1);
  assert.equal((await pool.execute<RowDataPacket[]>('SELECT id FROM identity_person WHERE id=?',[athlete.personId]))[0].length,1);

  // The generic archive register cannot bypass the linked evidence's narrower permissions.
  const [[archived]]=await pool.execute<RowDataPacket[]>('SELECT f.id,f.document_id FROM archive_file f JOIN sport_record r ON r.file_id=f.id WHERE r.id=?',[aptitude]);
  assert.ok(archived);
  const register=await read('/api/v1/archives',keeper.cookie);
  assert.equal(register.statusCode,200,register.body);
  assert.ok(!register.json().files.some((file:{id:string})=>file.id===archived!.id));
  assert.ok(!register.json().documents.some((doc:{id:string})=>doc.id===archived!.document_id));
  assert.equal((await read('/archives/files/'+archived!.id,keeper.cookie)).statusCode,404);
  assert.equal((await h.call('/api/v1/archives/commands','POST',{action:'archive.move',documentId:archived!.document_id,
    location:'Lieu fictif interdit',reference},keeper.cookie)).statusCode,404);

  const scoped=await desk(person+'&kind=licence&q=LIC-');
  assert.deepEqual(new Set(scoped.records.map(r=>r.id)),new Set([lic,past,future]));
  const exported=await read(api+'/export'+person+'&kind=licence&q=LIC-');
  assert.equal(exported.statusCode,200,exported.body);
  assert.match(String(exported.headers['cache-control']),/no-store/);
  assert.match(String(exported.headers['content-disposition']),/attachment/);
  assert.deepEqual(new Set(exported.json().records.map((r:RecordRow)=>r.id)),new Set([lic,past,future]));
  assert.ok(Array.isArray(exported.json().requirements));
  assert.doesNotMatch(exported.body,/%PDF|content_base64/);
  for(const lang of ['fr','ar']){
    const page=await read(html+person+'&lang='+lang,medical.cookie);
    assert.equal(page.statusCode,200,page.body);
    assert.match(page.body,lang==='ar'?/lang="ar" dir="rtl"/:/lang="fr"/);
    assert.match(page.body,/LIC-ED029/);
  }

  // Immediate loss of representation; licence expiry retains historical reads, never mutations.
  await h.local({action:'authority.withdraw',authorityId:represent,reference});
  await h.local({action:'authority.withdraw',authorityId:consult,reference});
  for(const who of [parent,reader]){
    who.cookie=await h.fixtureSession(who.accountId);
    assert.ok(!(await mine(who.cookie)).some(r=>r.id===aptitude));
    assert.equal((await read(filePath(aptitude),who.cookie)).statusCode,404);
  }
  assert.equal((await read(api+'/mine',athlete.cookie)).statusCode,401);
  athlete.cookie=await h.fixtureSession(athlete.accountId);
  const [[installation]]=await pool.query<RowDataPacket[]>('SELECT licence_token FROM installation');
  await pool.execute('UPDATE installation SET licence_token=? WHERE singleton=1',[expired]);
  try{
    assert.equal((await desk(person)).canWrite,false);
    assert.ok((await mine(athlete.cookie)).some(r=>r.id===aptitude));
    assert.equal((await read(filePath(aptitude),athlete.cookie)).statusCode,200);
    assert.equal((await command({action:'record.withdraw',recordId:lic},verifier.cookie)).statusCode,409);
    assert.equal((await upload({...fields,externalReference:'REFUS-ECHEU'},manager.cookie)).statusCode,409);
  }finally{await pool.execute('UPDATE installation SET licence_token=? WHERE singleton=1',[String(installation!.licence_token)]);}
  await ok({action:'record.withdraw',recordId:lic},verifier.cookie);
  await ok({action:'record.withdraw',recordId:aptitude},medicalVerifier.cookie);
  view=await desk(person);
  assert.equal(single(view,lic).status,'withdrawn');
  assert.equal(single(view,lic).withdrawn_by,verifier.accountId);
  assert.equal(single(view,lic).external_reference,licenceFields.externalReference);
  assert.equal(req(view,'licence'),false);assert.equal(req(view,'aptitude'),false);
  assert.equal((await read(filePath(lic),manager.cookie)).statusCode,404);
  assert.equal((await read(filePath(aptitude),athlete.cookie)).statusCode,404);
  assert.ok((await mine(athlete.cookie)).some(r=>r.id===aptitude&&r.status==='withdrawn'));
  assert.equal((await command({action:'record.verify',recordId:lic},verifier.cookie)).statusCode,409);
  assert.equal((await command({action:'record.withdraw',recordId:lic},verifier.cookie)).statusCode,409);

  // Renewal is another record; withdrawal does not permit an in-place duplicate replacement.
  assert.equal((await upload(licenceFields,manager.cookie)).statusCode,409);
  const renewed=await record({...licenceFields,externalReference:'LIC-RENOUVELEE'});
  await verify(renewed);
  view=await desk(person);
  assert.equal(req(view,'licence'),true);
  assert.equal(single(view,lic).status,'withdrawn');
  assert.equal(single(view,renewed).status,'valid');
}
