// ED-028. The existing activity section, group, assignment and entry-criteria writers still own operational rosters.
import { createHash, randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import { featureAvailable } from '../../../../packages/contracts/src/editions.ts';
import type { AssociationConfig } from '../config.ts';
import { civilToday, installationInput, listProfiles } from '../profile.ts';
import { individualActor, liveGrants, reference } from '../identity/access.ts';
import { hasFeature, installedEdition, journalIdentity, requireFeature, requireMutationContext, requireSecurityContext } from '../identity/context.ts';

const id = z.uuid();
const code = z.string().trim().regex(/^[a-z0-9][a-z0-9-]{0,29}$/);
const labels = { labelFr:z.string().trim().min(1).max(80),labelAr:z.string().trim().min(1).max(80) };
const commands = z.discriminatedUnion('action',[
  z.strictObject({action:z.literal('discipline.create'),code,...labels,reference}),
  z.strictObject({action:z.literal('discipline.rename'),disciplineId:id,...labels,reference}),
  z.strictObject({action:z.literal('discipline.activate'),disciplineId:id,declaredLabel:z.string().trim().min(1).max(80),reference}),
  z.strictObject({action:z.literal('discipline.restore'),disciplineId:id,reference}),
  z.strictObject({action:z.literal('discipline.archive'),disciplineId:id,reference}),
  z.strictObject({action:z.literal('category.create'),disciplineId:id,code,...labels,reference}),
  z.strictObject({action:z.literal('season.create'),disciplineId:id,label:z.string().trim().min(1).max(40),
    startsOn:z.iso.date().optional(),endsOn:z.iso.date().optional(),reference}),
  z.strictObject({action:z.literal('section.bind'),sectionId:id,disciplineId:id,reference}),
  z.strictObject({action:z.literal('group.configure'),groupId:id,categoryId:id.optional(),seasonId:id,kind:z.enum(['group','team']),reference}),
]);
type Row = RowDataPacket & {id:string};
async function one<T extends Row>(db:PoolConnection,sql:string,values:string[]) {
  const [rows] = await db.execute<T[]>(sql,values);
  if (!rows[0]) throw new RequestError(404,'NOT_FOUND');
  return rows[0];
}
const list = async <T extends Row>(db:PoolConnection,sql:string,values:string[]) => (await db.execute<T[]>(sql,values))[0];
type Discipline = Row & {code:string;label_fr:string;label_ar:string;archived_at:string|null;
  declared_label:string|null;declaration_key:string|null};
type Category = Row & {discipline_id:string;code:string;label_fr:string;label_ar:string};
type Season = Row & {discipline_id:string;label:string;starts_on:string|null;ends_on:string|null};
type Section = Row & {label:string;discipline:string|null;discipline_id:string|null;archived_at:string|null};
type Group = Row & {section_id:string;label:string;season:string;discipline_id:string|null;category_id:string|null;season_id:string|null;
  kind:'group'|'team'|null;archived_at:string|null;section_archived:string|null};

export async function sportManager(db:PoolConnection,session:string|undefined) {
  const actor=await individualActor(db,session);
  const grants=await liveGrants(db,actor.personId);
  if (!grants.some(grant=>grant.permission==='activities.manage'&&grant.family_id===null&&grant.organ_id===null)) {
    throw new RequestError(403,'IDENTITY_ACCESS_DENIED');
  }
  return actor;
}
const disciplineColumns='id,code,label_fr,label_ar,archived_at,declared_label,declaration_key';
// Same identity comparison as installationInput.disciplines; the exact label remains on record.
const declarationKey=(label:string)=>createHash('sha256').update(label.normalize('NFC').toLowerCase()).digest('hex');
async function declarations(db:PoolConnection,organisation:string) {
  const row=await one<Row & {disciplines:unknown}>(db,'SELECT organisation_id AS id,disciplines FROM organisation_configuration WHERE organisation_id=?',[organisation]);
  let value:unknown;
  try {value=typeof row.disciplines==='string'?JSON.parse(row.disciplines):row.disciplines;}
  catch {throw new RequestError(409,'PROFILE_INCONSISTENT');}
  const parsed=installationInput.shape.disciplines.safeParse(value);
  if (!parsed.success) throw new RequestError(409,'PROFILE_INCONSISTENT');
  return parsed.data.map(label=>({label,key:declarationKey(label)}));
}
async function qualifiedDeclarations(db:PoolConnection,config:AssociationConfig,context:{organisationId:string;profile:string;version:number}) {
  const declared=await declarations(db,context.organisationId);
  const profile=(await listProfiles(db,civilToday(),config.mode,config.publication))
    .find(item=>item.code===context.profile&&item.version===context.version&&item.available);
  const rule=profile?.rules?.find(item=>item.feature==='disciplines')?.effect;
  if (!profile||declared.length<(profile.policy.minDisciplines??0)||declared.length>(profile.policy.maxDisciplines??30)||
    rule==='forbidden'&&declared.length||rule==='required'&&!declared.length) throw new RequestError(409,'PROFILE_INCONSISTENT');
  return declared;
}
async function discipline(db:PoolConnection,organisation:string,disciplineId:string,allowArchived=false) {
  const row=await one<Discipline>(db,`SELECT ${disciplineColumns} FROM sport_discipline WHERE id=? AND organisation_id=? FOR UPDATE`,
    [disciplineId,organisation]);
  if (row.archived_at&&!allowArchived) throw new RequestError(409,'REQUEST_STATE_CONFLICT');
  return row;
}
export async function operationalDiscipline(db:PoolConnection,config:AssociationConfig,context:{organisationId:string;profile:string;version:number},disciplineId:string) {
  const row=await discipline(db,context.organisationId,disciplineId);
  if (!row.declaration_key||!(await qualifiedDeclarations(db,config,context)).some(entry=>entry.key===row.declaration_key))
    throw new RequestError(409,'PROFILE_INCONSISTENT');
  return row;
}
export async function operateSportCatalogue(pool:Pool,config:AssociationConfig,session:string|undefined,input:unknown) {
  const parsed=commands.safeParse(input);
  if (!parsed.success) throw new RequestError(422,'INVALID_INPUT');
  const command=parsed.data;
  return transaction(pool,async db=>{
    const context=await requireMutationContext(db,config);
    const actor=await sportManager(db,session);
    requireFeature(context,'ED-028');
    const org=context.organisationId;
    let subject:string=randomUUID();
    switch (command.action) {
      case 'discipline.create': {
        if ((await list(db,'SELECT id FROM sport_discipline WHERE organisation_id=? AND code=?',[org,command.code])).length)
          throw new RequestError(409,'ALREADY_EXISTS');
        await db.execute('INSERT INTO sport_discipline (id,organisation_id,code,label_fr,label_ar,reference) VALUES (?,?,?,?,?,?)',
          [subject,org,command.code,command.labelFr,command.labelAr,command.reference]);
        break;
      }
      case 'discipline.rename': {
        subject=(await discipline(db,org,command.disciplineId)).id;
        await db.execute('UPDATE sport_discipline SET label_fr=?,label_ar=?,reference=? WHERE id=?',
          [command.labelFr,command.labelAr,command.reference,subject]);
        break;
      }
      case 'discipline.activate': {
        const row=await discipline(db,org,command.disciplineId);
        if (row.declaration_key) throw new RequestError(409,'REQUEST_STATE_CONFLICT');
        const declared=(await qualifiedDeclarations(db,config,context)).find(entry=>entry.key===declarationKey(command.declaredLabel));
        if (!declared) throw new RequestError(409,'PROFILE_INCONSISTENT');
        if ((await list(db,'SELECT id FROM sport_discipline WHERE organisation_id=? AND declaration_key=?',[org,declared.key])).length)
          throw new RequestError(409,'ALREADY_EXISTS');
        subject=row.id;
        await db.execute('UPDATE sport_discipline SET declared_label=?,declaration_key=?,declaration_reference=? WHERE id=?',
          [declared.label,declared.key,command.reference,subject]);
        break;
      }
      case 'discipline.restore': {
        const row=await discipline(db,org,command.disciplineId,true);
        if (!row.archived_at) throw new RequestError(409,'REQUEST_STATE_CONFLICT');
        if (row.declaration_key&&!(await qualifiedDeclarations(db,config,context)).some(entry=>entry.key===row.declaration_key))
          throw new RequestError(409,'PROFILE_INCONSISTENT');
        subject=row.id;
        await db.execute('UPDATE sport_discipline SET archived_at=NULL,reference=? WHERE id=?',[command.reference,subject]);
        break;
      }
      case 'discipline.archive': {
        subject=(await discipline(db,org,command.disciplineId)).id;
        if ((await list(db,`SELECT s.id FROM sport_section x JOIN activity_section s ON s.id=x.section_id
          WHERE x.discipline_id=? AND s.archived_at IS NULL LIMIT 1`,[subject])).length)
          throw new RequestError(409,'REQUEST_STATE_CONFLICT');
        await db.execute('UPDATE sport_discipline SET archived_at=UTC_TIMESTAMP(3),reference=? WHERE id=?',[command.reference,subject]);
        break;
      }
      case 'category.create': {
        await discipline(db,org,command.disciplineId);
        if ((await list(db,'SELECT id FROM sport_category WHERE discipline_id=? AND code=?',[command.disciplineId,command.code])).length)
          throw new RequestError(409,'ALREADY_EXISTS');
        await db.execute('INSERT INTO sport_category (id,discipline_id,code,label_fr,label_ar,reference) VALUES (?,?,?,?,?,?)',
          [subject,command.disciplineId,command.code,command.labelFr,command.labelAr,command.reference]);
        break;
      }
      case 'season.create': {
        await discipline(db,org,command.disciplineId);
        if (Boolean(command.startsOn)!==Boolean(command.endsOn)||command.startsOn&&command.endsOn&&command.startsOn>command.endsOn)
          throw new RequestError(422,'INVALID_DATE_RANGE');
        if ((await list(db,'SELECT id FROM sport_season WHERE discipline_id=? AND label=?',[command.disciplineId,command.label])).length)
          throw new RequestError(409,'ALREADY_EXISTS');
        await db.execute('INSERT INTO sport_season (id,discipline_id,label,starts_on,ends_on,reference) VALUES (?,?,?,?,?,?)',
          [subject,command.disciplineId,command.label,command.startsOn??null,command.endsOn??null,command.reference]);
        break;
      }
      case 'section.bind': {
        await operationalDiscipline(db,config,context,command.disciplineId);
        const section=await one<Section>(db,`SELECT s.id,s.archived_at,x.discipline_id FROM activity_section s
          LEFT JOIN sport_section x ON x.section_id=s.id WHERE s.id=? AND s.organisation_id=? FOR UPDATE`,[command.sectionId,org]);
        if (section.archived_at) throw new RequestError(409,'REQUEST_STATE_CONFLICT');
        // Once a group has been classified, moving a section would reinterpret its sporting history.
        if (section.discipline_id&&section.discipline_id!==command.disciplineId&&
          (await list(db,`SELECT g.id FROM sport_group x JOIN activity_group g ON g.id=x.group_id WHERE g.section_id=? LIMIT 1`,[section.id])).length)
          throw new RequestError(409,'REQUEST_STATE_CONFLICT');
        subject=section.id;
        await db.execute(`INSERT INTO sport_section (section_id,discipline_id,reference) VALUES (?,?,?)
          ON DUPLICATE KEY UPDATE discipline_id=VALUES(discipline_id),reference=VALUES(reference)`,[subject,command.disciplineId,command.reference]);
        break;
      }
      case 'group.configure': {
        const group=await one<Group>(db,`SELECT g.id,g.season,g.archived_at,
          s.archived_at AS section_archived,x.discipline_id FROM activity_group g JOIN activity_section s ON s.id=g.section_id
          LEFT JOIN sport_section x ON x.section_id=s.id WHERE g.id=? AND s.organisation_id=? FOR UPDATE`,[command.groupId,org]);
        if (group.archived_at||group.section_archived||!group.discipline_id) throw new RequestError(409,'REQUEST_STATE_CONFLICT');
        await operationalDiscipline(db,config,context,group.discipline_id);
        const season=await one<Season>(db,'SELECT id,label FROM sport_season WHERE id=? AND discipline_id=?',[command.seasonId,group.discipline_id]);
        // The existing season label and assignments are preserved: no hidden transfer to a different season.
        if (season.label!==group.season) throw new RequestError(409,'REQUEST_STATE_CONFLICT');
        if (command.categoryId) await one(db,'SELECT id FROM sport_category WHERE id=? AND discipline_id=?',[command.categoryId,group.discipline_id]);
        subject=group.id;
        await db.execute(`INSERT INTO sport_group (group_id,category_id,season_id,kind,reference) VALUES (?,?,?,?,?)
          ON DUPLICATE KEY UPDATE category_id=VALUES(category_id),season_id=VALUES(season_id),kind=VALUES(kind),reference=VALUES(reference)`,
          [subject,command.categoryId??null,season.id,command.kind,command.reference]);
        await db.execute(`INSERT INTO sport_group_history (id,group_id,category_id,season_id,kind,reference,recorded_by)
          VALUES (?,?,?,?,?,?,?)`,[randomUUID(),subject,command.categoryId??null,season.id,command.kind,command.reference,actor.accountId]);
        break;
      }
    }
    await journalIdentity(db,context,{actor:actor.accountId,action:'sport.'+command.action,subject,reference:command.reference});
    return {id:subject};
  });
}

async function sportReadContext(db:PoolConnection,config:AssociationConfig,session:string|undefined) {
  const context=await requireSecurityContext(db,config);
  await sportManager(db,session);
  const {rights,nature}=await installedEdition(db,config);
  // No licence expiry may conceal a previously recorded sporting history.
  if (!nature||!featureAvailable('ED-028','pro',nature)) throw new RequestError(409,'PROFILE_ACTIVITY_FORBIDDEN');
  return {context,rights};
}

const scopeSchema=z.object({disciplineId:id.optional(),groupId:id.optional(),sectionId:id.optional(),categoryQ:z.string().trim().max(100).optional()});
export function sportScope(input:unknown) {
  const parsed=scopeSchema.safeParse(input);
  if (!parsed.success) throw new RequestError(422,'INVALID_INPUT');
  return parsed.data;
}

export async function sportCatalogue(pool:Pool,config:AssociationConfig,session:string|undefined,input:unknown={}) {
  const scope=sportScope(input);
  return transaction(pool,async db=>{
    const {context,rights}=await sportReadContext(db,config,session);
    const org=context.organisationId;
    const declared=await declarations(db,org);
    const canWrite=hasFeature(rights,'ED-028');
    let canAttach=canWrite;
    if (canAttach) {
      try {await qualifiedDeclarations(db,config,context);}
      catch (error) {
        if (!(error instanceof RequestError)||error.code!=='PROFILE_INCONSISTENT') throw error;
        canAttach=false;
      }
    }
    // Directory links select a target instead of relying on the original bounded overview.
    const targetGroup=scope.groupId?await one<Group>(db,`SELECT g.id,g.section_id,g.season,x.discipline_id
      FROM activity_group g JOIN activity_section s ON s.id=g.section_id LEFT JOIN sport_section x ON x.section_id=s.id
      WHERE g.id=? AND s.organisation_id=?`,[scope.groupId,org]):undefined;
    const targetSectionId=scope.sectionId??targetGroup?.section_id;
    const targetSection=targetSectionId?await one<Section>(db,`SELECT s.id,x.discipline_id FROM activity_section s
      LEFT JOIN sport_section x ON x.section_id=s.id WHERE s.id=? AND s.organisation_id=?`,[targetSectionId,org]):undefined;
    if (targetGroup&&targetSection?.id!==targetGroup.section_id) throw new RequestError(422,'INVALID_INPUT');
    const selected=scope.disciplineId??targetGroup?.discipline_id??targetSection?.discipline_id??undefined;
    if (selected&&(targetSection&&targetSection.discipline_id&&targetSection.discipline_id!==selected))
      throw new RequestError(422,'INVALID_INPUT');
    if (selected) await one(db,'SELECT id FROM sport_discipline WHERE id=? AND organisation_id=?',[selected,org]);
    const dFilter=selected?' AND d.id=?':'';
    const dValues=selected?[org,selected]:[org];
    const disciplines=await list<Discipline>(db,`SELECT ${disciplineColumns} FROM sport_discipline
      WHERE organisation_id=?${selected?' AND id=?':''} ORDER BY archived_at IS NOT NULL,code,id LIMIT 301`,dValues);
    const mapped=await list<Row & {declaration_key:string}>(db,
      'SELECT id,declaration_key FROM sport_discipline WHERE organisation_id=? AND declaration_key IS NOT NULL',[org]);
    const categoryFilter=scope.categoryQ?" AND LOCATE(?,CONCAT_WS(' ',c.code,c.label_fr,c.label_ar))>0":'';
    const categories=await list<Category>(db,`SELECT c.id,c.discipline_id,c.code,c.label_fr,c.label_ar FROM sport_category c
      JOIN sport_discipline d ON d.id=c.discipline_id WHERE d.organisation_id=?${dFilter}${categoryFilter} ORDER BY d.code,c.code,c.id LIMIT 501`,
      scope.categoryQ?[...dValues,scope.categoryQ]:dValues);
    const seasons=await list<Season>(db,`SELECT s.id,s.discipline_id,s.label,s.starts_on,s.ends_on FROM sport_season s
      JOIN sport_discipline d ON d.id=s.discipline_id WHERE d.organisation_id=?${dFilter}${targetGroup?' AND s.label=?':''}
      ORDER BY d.code,s.label,s.id LIMIT 501`,targetGroup?[...dValues,targetGroup.season]:dValues);
    const sectionFilter=targetSection?' AND s.id=?':selected?' AND x.discipline_id=?':'';
    const sectionValues=targetSection?[org,targetSection.id]:dValues;
    const sections=await list<Section>(db,`SELECT s.id,s.label,s.discipline,s.archived_at,x.discipline_id FROM activity_section s
      LEFT JOIN sport_section x ON x.section_id=s.id WHERE s.organisation_id=?${sectionFilter}
      ORDER BY s.archived_at IS NOT NULL,s.label,s.id LIMIT 301`,sectionValues);
    const groupFilter=targetGroup?' AND g.id=?':targetSection?' AND s.id=?':selected?' AND x.discipline_id=?':'';
    const groupValues=targetGroup?[org,targetGroup.id]:sectionValues;
    const groups=await list<Group>(db,`SELECT g.id,g.section_id,g.label,g.season,g.archived_at,s.archived_at AS section_archived,
      x.discipline_id,y.category_id,y.season_id,y.kind FROM activity_group g JOIN activity_section s ON s.id=g.section_id
      LEFT JOIN sport_section x ON x.section_id=s.id LEFT JOIN sport_group y ON y.group_id=g.id
      WHERE s.organisation_id=?${groupFilter} ORDER BY g.archived_at IS NOT NULL,s.label,g.season,g.label,g.id LIMIT 501`,groupValues);
    return {scope,declared:declared.map(entry=>({...entry,mapped:mapped.some(item=>item.declaration_key===entry.key)})),
      disciplines:disciplines.slice(0,300).map(item=>({...item,operational:!item.archived_at&&declared.some(entry=>entry.key===item.declaration_key)})),
      categories:categories.slice(0,500),seasons:seasons.slice(0,500),
      sections:sections.slice(0,300),groups:groups.slice(0,500),canWrite,canAttach,
      truncated:disciplines.length>300||categories.length>500||seasons.length>500||sections.length>300||groups.length>500};
  });
}

const pageNumber=z.coerce.number().int().min(1).max(100000).default(1);
const directoryInput=z.object({kind:z.enum(['discipline','category','season','section','group']).default('discipline'),
  q:z.string().trim().max(100).default(''),disciplineId:id.optional(),page:pageNumber});
const pageSize=50;
type DirectoryRow=Row & {label_fr:string;label_ar:string;detail:string|null;discipline_id:string|null;
  discipline_fr:string|null;discipline_ar:string|null;archived_at:string|null;group_kind?:'group'|'team'|null};

// Static SQL fragments only. Search is literal (LOCATE, not a user-controlled wildcard).
const directoryQueries={
  discipline:{select:`d.id,d.label_fr,d.label_ar,d.code AS detail,d.id AS discipline_id,d.label_fr AS discipline_fr,
    d.label_ar AS discipline_ar,d.archived_at`,from:'sport_discipline d',org:'d.organisation_id',
    scope:'d.id',search:'d.code,d.label_fr,d.label_ar,d.declared_label',order:'d.code,d.id'},
  category:{select:`c.id,c.label_fr,c.label_ar,c.code AS detail,d.id AS discipline_id,d.label_fr AS discipline_fr,
    d.label_ar AS discipline_ar,d.archived_at`,from:'sport_category c JOIN sport_discipline d ON d.id=c.discipline_id',
    org:'d.organisation_id',scope:'d.id',search:'c.code,c.label_fr,c.label_ar,d.code,d.label_fr,d.label_ar',order:'d.code,c.code,c.id'},
  season:{select:`s.id,s.label AS label_fr,s.label AS label_ar,CONCAT_WS(' – ',s.starts_on,s.ends_on) AS detail,
    d.id AS discipline_id,d.label_fr AS discipline_fr,d.label_ar AS discipline_ar,d.archived_at`,
    from:'sport_season s JOIN sport_discipline d ON d.id=s.discipline_id',org:'d.organisation_id',
    scope:'d.id',search:'s.label,d.code,d.label_fr,d.label_ar',order:'d.code,s.label,s.id'},
  section:{select:`s.id,s.label AS label_fr,s.label AS label_ar,s.discipline AS detail,x.discipline_id,
    d.label_fr AS discipline_fr,d.label_ar AS discipline_ar,s.archived_at`,
    from:'activity_section s LEFT JOIN sport_section x ON x.section_id=s.id LEFT JOIN sport_discipline d ON d.id=x.discipline_id',
    org:'s.organisation_id',scope:'x.discipline_id',search:'s.label,s.discipline,d.code,d.label_fr,d.label_ar',order:'s.label,s.id'},
  group:{select:`g.id,g.label AS label_fr,g.label AS label_ar,CONCAT_WS(' · ',s.label,g.season) AS detail,x.discipline_id,
    d.label_fr AS discipline_fr,d.label_ar AS discipline_ar,COALESCE(g.archived_at,s.archived_at) AS archived_at,y.kind AS group_kind`,
    from:`activity_group g JOIN activity_section s ON s.id=g.section_id LEFT JOIN sport_section x ON x.section_id=s.id
      LEFT JOIN sport_discipline d ON d.id=x.discipline_id LEFT JOIN sport_group y ON y.group_id=g.id
      LEFT JOIN sport_category c ON c.id=y.category_id`,org:'s.organisation_id',scope:'x.discipline_id',
    search:'g.label,g.season,s.label,d.code,d.label_fr,d.label_ar,c.code,c.label_fr,c.label_ar',order:'s.label,g.season,g.label,g.id'},
} as const;

export async function sportDirectory(pool:Pool,config:AssociationConfig,session:string|undefined,input:unknown={}) {
  const parsed=directoryInput.safeParse(input);
  if (!parsed.success) throw new RequestError(422,'INVALID_INPUT');
  const query=parsed.data;
  return transaction(pool,async db=>{
    const {context}=await sportReadContext(db,config,session);
    const sql=directoryQueries[query.kind];
    const values=[context.organisationId];
    let discipline:Discipline|undefined;
    if (query.disciplineId) {
      discipline=await one<Discipline>(db,`SELECT ${disciplineColumns} FROM sport_discipline WHERE id=? AND organisation_id=?`,[query.disciplineId,context.organisationId]);
      values.push(query.disciplineId);
    }
    if (query.q) values.push(query.q);
    const rows=await list<DirectoryRow>(db,`SELECT ${sql.select} FROM ${sql.from}
      WHERE ${sql.org}=?${query.disciplineId?' AND '+sql.scope+'=?':''}
      ${query.q?" AND LOCATE(?,CONCAT_WS(' ', "+sql.search+"))>0":''}
      ORDER BY ${sql.order} LIMIT ${pageSize+1} OFFSET ${(query.page-1)*pageSize}`,values);
    return {...query,discipline:discipline?{label_fr:discipline.label_fr,label_ar:discipline.label_ar}:undefined,
      rows:rows.slice(0,pageSize),hasNext:query.page<100000&&rows.length>pageSize};
  });
}

const historyInput=z.object({page:pageNumber});
type HistoryRow=Row & {category_fr:string|null;category_ar:string|null;season_label:string;kind:'group'|'team';
  reference:string;recorded_by:string;recorded_at:string};
export async function sportHistory(pool:Pool,config:AssociationConfig,session:string|undefined,groupId:string,input:unknown={}) {
  const parsed=historyInput.safeParse(input);
  if (!parsed.success) throw new RequestError(422,'INVALID_INPUT');
  return transaction(pool,async db=>{
    const {context}=await sportReadContext(db,config,session);
    const group=await one<Row & {label:string;season:string}>(db,`SELECT g.id,g.label,g.season FROM activity_group g
      JOIN activity_section s ON s.id=g.section_id WHERE g.id=? AND s.organisation_id=?`,[groupId,context.organisationId]);
    const rows=await list<HistoryRow>(db,`SELECT h.id,c.label_fr AS category_fr,c.label_ar AS category_ar,s.label AS season_label,
      h.kind,h.reference,h.recorded_by,h.recorded_at FROM sport_group_history h
      JOIN sport_season s ON s.id=h.season_id LEFT JOIN sport_category c ON c.id=h.category_id
      WHERE h.group_id=? ORDER BY h.recorded_at DESC,h.id DESC LIMIT ${pageSize+1} OFFSET ${(parsed.data.page-1)*pageSize}`,[group.id]);
    return {group,page:parsed.data.page,rows:rows.slice(0,pageSize),hasNext:parsed.data.page<100000&&rows.length>pageSize};
  });
}
