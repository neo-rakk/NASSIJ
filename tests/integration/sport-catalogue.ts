// S1 / ED-028 — dedicated omnisport scenario; no duplicate end-to-end activity suite.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { AssociationConfig } from '../../apps/nassij/src/config.ts';
import { harness } from './identity-consolidation.ts';

type Command=Record<string,unknown>;
type DirectoryRow={id:string;label_fr:string;label_ar:string;discipline_id:string|null;archived_at:string|null};
type Directory={kind:string;q:string;page:number;hasNext:boolean;rows:DirectoryRow[]};
type Classification={id:string;category_fr:string|null;category_ar:string|null;season_label:string;
  kind:string;reference:string;recorded_by:string;recorded_at:string};
const reference='RECETTE-ED028';
const api='/api/v1/activities/sport';

export async function sportCatalogueScenarios(app:FastifyInstance,pool:Pool,config:AssociationConfig,expired:string) {
  const h=harness(app,pool,config);
  const manager=await h.actor('omnisport-responsable');
  const foreign=await h.actor('omnisport-sans-mandat');
  const managerGrant=await h.mandate(manager.personId,'activities.manage');
  const managerCookie=await h.fixtureSession(manager.accountId);
  const foreignCookie=await h.fixtureSession(foreign.accountId);
  const family=await h.create('family.create','Famille fictive ED028');
  await h.mandate(foreign.personId,'activities.manage',family);
  const sport=(command:Command,cookie=managerCookie)=>h.call(api+'/commands','POST',{reference,...command},cookie);
  const create=async(command:Command,path=api+'/commands')=>{
    const reply=await h.call(path,'POST',{reference,...command},managerCookie);
    assert.equal(reply.statusCode,200,JSON.stringify(command)+reply.body);
    const result=reply.json<{id:string}>();
    assert.match(result.id,/^[0-9a-f-]{36}$/);
    return result.id;
  };
  const activity=(command:Command)=>create(command,'/api/v1/activities/commands');
  const read=(path:string,cookie=managerCookie)=>h.call(path,'GET',undefined,cookie);
  const directory=async(query:string)=>{
    const reply=await read(api+'/directory'+query);
    assert.equal(reply.statusCode,200,query+reply.body);
    assert.match(String(reply.headers['cache-control']),/no-store/);
    return reply.json<Directory>();
  };
  const history=async(groupId:string,query='')=>{
    const reply=await read(api+'/groups/'+groupId+'/history'+query);
    assert.equal(reply.statusCode,200,reply.body);
    assert.match(String(reply.headers['cache-control']),/no-store/);
    return reply.json<{group:{id:string;label:string;season:string};page:number;hasNext:boolean;rows:Classification[]}>();
  };
  assert.equal((await h.call(api+'/directory','GET')).statusCode,401);
  assert.equal((await read(api+'/directory',foreignCookie)).statusCode,403);
  assert.equal((await sport({action:'discipline.create',code:'interdit',labelFr:'Interdit',labelAr:'ممنوع'},foreignCookie)).statusCode,403);
  for (const query of ['?kind=unknown','?page=0','?page=1.5','?disciplineId=nope','?q='+'x'.repeat(101)]) {
    assert.equal((await read(api+'/directory'+query)).statusCode,422,query);
  }
  assert.equal((await read(api+'/directory?disciplineId='+randomUUID())).statusCode,404);

  // The two declared disciplines are separate, with independently configurable classifications.
  const football=await create({action:'discipline.create',code:'football',labelFr:'Football',labelAr:'كرة القدم'});
  const judo=await create({action:'discipline.create',code:'judo',labelFr:'Judo',labelAr:'جودو'});
  const candidate=await create({action:'discipline.create',code:'candidate',labelFr:'Candidate',labelAr:'مرشحة'});
  await create({action:'discipline.activate',disciplineId:football,declaredLabel:'Football'});
  await create({action:'discipline.activate',disciplineId:judo,declaredLabel:'Judo'});
  assert.match((await sport({action:'discipline.activate',disciplineId:candidate,declaredLabel:'Football'})).body,/ALREADY_EXISTS/);
  assert.match((await sport({action:'discipline.activate',disciplineId:candidate,declaredLabel:'Discipline non déclarée'})).body,/PROFILE_INCONSISTENT/);
  const overview=await read(api);
  assert.equal(overview.statusCode,200,overview.body);
  assert.equal(overview.json().disciplines.filter((d:{operational:boolean})=>d.operational).length,2);
  assert.deepEqual((await directory('?kind=discipline&q='+encodeURIComponent('جودو'))).rows.map(row=>row.id),[judo]);
  assert.deepEqual((await directory('?kind=discipline&q=%25')).rows,[]);

  const category=(disciplineId:string)=>create({action:'category.create',disciplineId,code:'libre',labelFr:'Catégorie commune',labelAr:'فئة مشتركة'});
  const footballCategory=await category(football);
  const judoCategory=await category(judo);
  const season=(disciplineId:string)=>create({action:'season.create',disciplineId,label:'2026-2027'});
  const footballSeason=await season(football);
  const judoSeason=await season(judo);
  const footballSection=await activity({action:'section.create',label:'Section football'});
  const judoSection=await activity({action:'section.create',label:'Section judo'});
  await create({action:'section.bind',sectionId:footballSection,disciplineId:football});
  await create({action:'section.bind',sectionId:judoSection,disciplineId:judo});
  const team=await activity({action:'group.create',sectionId:footballSection,label:'Groupe découverte',season:'2026-2027'});
  const dojo=await activity({action:'group.create',sectionId:judoSection,label:'Groupe découverte',season:'2026-2027'});
  const coach=await h.create('person.create','Encadrant fictif ED028');
  const assignment=await activity({action:'assignment.start',groupId:team,personId:coach,role:'coach'});

  const classification={action:'group.configure',groupId:team,seasonId:footballSeason,categoryId:footballCategory,kind:'team'};
  assert.equal((await sport({...classification,seasonId:judoSeason})).statusCode,404);
  assert.equal((await sport({...classification,categoryId:judoCategory})).statusCode,404);
  await create({...classification,reference:'ED028-CLASSEMENT-1'});
  await create({...classification,kind:'group',reference:'ED028-CLASSEMENT-2'});
  await create({...classification,groupId:dojo,seasonId:judoSeason,categoryId:judoCategory});
  assert.match((await sport({action:'section.bind',sectionId:footballSection,disciplineId:judo})).body,/REQUEST_STATE_CONFLICT/);
  assert.equal((await pool.execute<RowDataPacket[]>('SELECT id FROM activity_assignment WHERE id=? AND ended_at IS NULL',[assignment]))[0].length,1);

  for (const [kind,first,second,q] of [
    ['category',footballCategory,judoCategory,'Catégorie commune'],['season',footballSeason,judoSeason,'2026-2027'],
    ['section',footballSection,judoSection,'Section'],['group',team,dojo,'Groupe découverte'],
  ] as const) {
    const query='?kind='+kind+'&q='+encodeURIComponent(q);
    assert.deepEqual(new Set((await directory(query)).rows.map(row=>row.id)),new Set([first,second]),kind);
    const scoped=await directory(query+'&disciplineId='+football);
    assert.deepEqual(scoped.rows.map(row=>row.id),[first],kind);
    assert.equal(scoped.rows[0]?.discipline_id,football,kind);
  }
  const targeted=await read(api+'?groupId='+team);
  assert.equal(targeted.statusCode,200,targeted.body);
  assert.deepEqual(targeted.json().groups.map((row:{id:string})=>row.id),[team]);
  assert.deepEqual(targeted.json().disciplines.map((row:{id:string})=>row.id),[football]);
  assert.equal((await read(api+'?groupId='+team+'&disciplineId='+judo)).statusCode,422);
  assert.equal((await read(api+'?groupId='+team+'&sectionId='+judoSection)).statusCode,422);

  // Synthetic bulk rows confined to this isolated fixture database, exercising actual SQL paging.
  const bulk=Array.from({length:502},(_,i)=>({id:randomUUID(),code:'pagination-'+String(i).padStart(3,'0')}));
  await pool.query('INSERT INTO sport_category (id,discipline_id,code,label_fr,label_ar,reference) VALUES ?',
    [bulk.map((b,i)=>[b.id,football,b.code,i<51?'Pagination ED028':'Autre série',i<51?'صفحة تجريبية':'سلسلة أخرى',reference])]);
  const pagination='?kind=category&disciplineId='+football+'&q='+encodeURIComponent('Pagination ED028');
  const first=await directory(pagination+'&page=1');
  const second=await directory(pagination+'&page=2');
  const third=await directory(pagination+'&page=3');
  assert.equal(first.page,1);assert.equal(first.rows.length,50);assert.equal(first.hasNext,true);
  assert.equal(second.page,2);assert.equal(second.rows.length,1);assert.equal(second.hasNext,false);
  assert.equal(third.rows.length,0);assert.equal(third.hasNext,false);
  assert.deepEqual(new Set([...first.rows,...second.rows].map(row=>row.id)),new Set(bulk.slice(0,51).map(row=>row.id)));
  assert.deepEqual((await directory(pagination)).rows.map(row=>row.id),first.rows.map(row=>row.id));
  assert.equal((await directory(pagination.replace(football,judo))).rows.length,0);
  // A category beyond the bounded overview remains selectable by code for the target group.
  const last=bulk.at(-1)!;
  assert.ok(!(await read(api+'?groupId='+team)).json().categories.some((row:{id:string})=>row.id===last.id));
  const categoryTarget=await read(api+'?groupId='+team+'&categoryQ='+last.code);
  assert.equal(categoryTarget.statusCode,200,categoryTarget.body);
  assert.deepEqual(categoryTarget.json().categories.map((row:{id:string})=>row.id),[last.id]);
  assert.equal((await read(api+'?groupId='+dojo+'&categoryQ='+last.code)).json().categories.length,0);
  const targetPage=await read('/activities/sport?lang=fr&groupId='+team+'&categoryQ='+last.code);
  assert.equal(targetPage.statusCode,200,targetPage.body);
  assert.match(targetPage.body,new RegExp(last.id));


  // Persisted decisions, with no cross-group or cross-discipline leakage.
  const classified=await history(team);
  assert.equal(classified.group.id,team);assert.equal(classified.group.season,'2026-2027');
  assert.deepEqual(new Set(classified.rows.map(row=>row.reference)),new Set(['ED028-CLASSEMENT-1','ED028-CLASSEMENT-2']));
  assert.deepEqual(new Set(classified.rows.map(row=>row.kind)),new Set(['group','team']));
  assert.ok(classified.rows.every(row=>row.category_fr==='Catégorie commune'&&row.category_ar==='فئة مشتركة'&&
    row.season_label==='2026-2027'&&row.recorded_by===manager.accountId&&row.recorded_at));
  assert.deepEqual((await history(team,'?page=2')).rows,[]);
  const dojoOriginal=await history(dojo);
  assert.equal(dojoOriginal.rows.length,1);
  const historyBulk=Array.from({length:50},()=>randomUUID());
  await pool.query(`INSERT INTO sport_group_history (id,group_id,category_id,season_id,kind,reference,recorded_by,recorded_at)
    VALUES ?`,[historyBulk.map(id=>[id,dojo,judoCategory,judoSeason,'group',reference,manager.accountId,'2026-01-01 12:00:00.000'])]);
  const historyFirst=await history(dojo,'?page=1');
  const historySecond=await history(dojo,'?page=2');
  assert.equal(historyFirst.rows.length,50);assert.equal(historyFirst.hasNext,true);
  assert.equal(historySecond.rows.length,1);assert.equal(historySecond.hasNext,false);
  assert.deepEqual(new Set([...historyFirst.rows,...historySecond.rows].map(row=>row.id)),
    new Set([dojoOriginal.rows[0]!.id,...historyBulk]));
  assert.deepEqual((await history(dojo,'?page=3')).rows,[]);
  assert.equal((await read(api+'/groups/'+team+'/history',foreignCookie)).statusCode,403);
  assert.equal((await h.call(api+'/groups/'+team+'/history','GET')).statusCode,401);
  assert.equal((await read(api+'/groups/'+randomUUID()+'/history')).statusCode,404);
  assert.equal((await read(api+'/groups/'+team+'/history?page=0')).statusCode,422);
  for(const lang of ['fr','ar']) {
    const html=await read('/activities/sport/directory'+pagination+'&page=2&lang='+lang);
    assert.equal(html.statusCode,200,html.body);
    assert.match(html.body,lang==='ar'?/lang="ar" dir="rtl"/:/lang="fr"/);
    assert.match(html.body,lang==='ar'?/صفحة تجريبية/:/Pagination ED028/);
    const page=await read('/activities/sport/groups/'+team+'/history?lang='+lang);
    assert.equal(page.statusCode,200,page.body);
    assert.match(page.body,/ED028-CLASSEMENT-1/);
    assert.match(page.body,/ED028-CLASSEMENT-2/);
  }

  // Archive using existing commands, retaining classification and assignment history.
  assert.equal((await h.call('/api/v1/activities/commands','POST',{action:'group.archive',groupId:team,reference},managerCookie)).statusCode,200);
  assert.equal((await h.call('/api/v1/activities/commands','POST',{action:'section.archive',sectionId:footballSection,reference},managerCookie)).statusCode,200);
  assert.equal((await sport({action:'discipline.archive',disciplineId:football})).statusCode,200);
  assert.ok((await directory('?kind=group&disciplineId='+football)).rows.find(row=>row.id===team)?.archived_at);
  assert.ok((await directory('?kind=discipline&q=Football')).rows.find(row=>row.id===football)?.archived_at);
  assert.deepEqual((await history(team)).rows,classified.rows);
  assert.equal((await pool.execute<RowDataPacket[]>('SELECT id FROM activity_assignment WHERE id=? AND ended_at IS NOT NULL',[assignment]))[0].length,1);
  assert.equal((await sport(classification)).statusCode,409);

  const [[installation]]=await pool.query<RowDataPacket[]>('SELECT licence_token FROM installation');
  await pool.execute('UPDATE installation SET licence_token=? WHERE singleton=1',[expired]);
  try {
    assert.equal((await directory('?kind=discipline&q=Football')).rows.length,1);
    assert.deepEqual((await history(team)).rows,classified.rows);
    assert.equal((await read(api+'?groupId='+team)).json().canWrite,false);
    assert.match((await sport({action:'discipline.restore',disciplineId:football})).body,/LICENCE_MUTATIONS_UNAVAILABLE/);
  }finally{await pool.execute('UPDATE installation SET licence_token=? WHERE singleton=1',[String(installation!.licence_token)]);}
  await h.local({action:'grant.withdraw',grantId:managerGrant,reference});
  const afterRevocation=await h.fixtureSession(manager.accountId);
  assert.equal((await read(api+'/directory',afterRevocation)).statusCode,403);
  assert.equal((await read(api+'/groups/'+team+'/history',afterRevocation)).statusCode,403);
}
