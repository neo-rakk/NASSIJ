// ED-028. The existing activity section, group, assignment and entry-criteria writers still own operational rosters.
import { randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import { featureAvailable } from '../../../../packages/contracts/src/editions.ts';
import type { AssociationConfig } from '../config.ts';
import { individualActor, liveGrants, reference } from '../identity/access.ts';
import { hasFeature, installedEdition, journalIdentity, requireFeature, requireMutationContext, requireSecurityContext } from '../identity/context.ts';

const id = z.uuid();
const code = z.string().trim().regex(/^[a-z0-9][a-z0-9-]{0,29}$/);
const labels = { labelFr:z.string().trim().min(1).max(80),labelAr:z.string().trim().min(1).max(80) };
const commands = z.discriminatedUnion('action',[
  z.strictObject({action:z.literal('discipline.create'),code,...labels,reference}),
  z.strictObject({action:z.literal('discipline.rename'),disciplineId:id,...labels,reference}),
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
type Discipline = Row & {code:string;label_fr:string;label_ar:string;archived_at:string|null};
type Category = Row & {discipline_id:string;code:string;label_fr:string;label_ar:string};
type Season = Row & {discipline_id:string;label:string;starts_on:string|null;ends_on:string|null};
type Section = Row & {label:string;discipline:string|null;discipline_id:string|null;archived_at:string|null};
type Group = Row & {section_id:string;label:string;season:string;discipline_id:string|null;category_id:string|null;season_id:string|null;
  kind:'group'|'team'|null;archived_at:string|null;section_archived:string|null};

async function manager(db:PoolConnection,session:string|undefined) {
  const actor=await individualActor(db,session);
  const grants=await liveGrants(db,actor.personId);
  if (!grants.some(grant=>grant.permission==='activities.manage'&&grant.family_id===null&&grant.organ_id===null)) {
    throw new RequestError(403,'IDENTITY_ACCESS_DENIED');
  }
  return actor;
}
async function discipline(db:PoolConnection,organisation:string,disciplineId:string) {
  const row=await one<Discipline>(db,'SELECT id,code,label_fr,label_ar,archived_at FROM sport_discipline WHERE id=? AND organisation_id=? FOR UPDATE',
    [disciplineId,organisation]);
  if (row.archived_at) throw new RequestError(409,'REQUEST_STATE_CONFLICT');
  return row;
}
export async function operateSportCatalogue(pool:Pool,config:AssociationConfig,session:string|undefined,input:unknown) {
  const parsed=commands.safeParse(input);
  if (!parsed.success) throw new RequestError(422,'INVALID_INPUT');
  const command=parsed.data;
  return transaction(pool,async db=>{
    const context=await requireMutationContext(db,config);
    const actor=await manager(db,session);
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
        await discipline(db,org,command.disciplineId);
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
        await discipline(db,org,group.discipline_id);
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

export async function sportCatalogue(pool:Pool,config:AssociationConfig,session:string|undefined) {
  return transaction(pool,async db=>{
    const context=await requireSecurityContext(db,config);
    await manager(db,session);
    const {rights,nature}=await installedEdition(db,config);
    // An expired licence does not conceal previously entered sporting information.
    if (!nature||!featureAvailable('ED-028','pro',nature)) throw new RequestError(409,'PROFILE_ACTIVITY_FORBIDDEN');
    const org=context.organisationId;
    const disciplines=await list<Discipline>(db,`SELECT id,code,label_fr,label_ar,archived_at FROM sport_discipline
      WHERE organisation_id=? ORDER BY archived_at IS NOT NULL,code LIMIT 301`,[org]);
    const categories=await list<Category>(db,`SELECT c.id,c.discipline_id,c.code,c.label_fr,c.label_ar FROM sport_category c
      JOIN sport_discipline d ON d.id=c.discipline_id WHERE d.organisation_id=? ORDER BY d.code,c.code LIMIT 501`,[org]);
    const seasons=await list<Season>(db,`SELECT s.id,s.discipline_id,s.label,s.starts_on,s.ends_on FROM sport_season s
      JOIN sport_discipline d ON d.id=s.discipline_id WHERE d.organisation_id=? ORDER BY d.code,s.label LIMIT 501`,[org]);
    const sections=await list<Section>(db,`SELECT s.id,s.label,s.discipline,s.archived_at,x.discipline_id FROM activity_section s
      LEFT JOIN sport_section x ON x.section_id=s.id WHERE s.organisation_id=? ORDER BY s.archived_at IS NOT NULL,s.label LIMIT 301`,[org]);
    const groups=await list<Group>(db,`SELECT g.id,g.section_id,g.label,g.season,g.archived_at,s.archived_at AS section_archived,
      x.discipline_id,y.category_id,y.season_id,y.kind FROM activity_group g JOIN activity_section s ON s.id=g.section_id
      LEFT JOIN sport_section x ON x.section_id=s.id LEFT JOIN sport_group y ON y.group_id=g.id
      WHERE s.organisation_id=? ORDER BY g.archived_at IS NOT NULL,s.label,g.season,g.label LIMIT 501`,[org]);
    return {disciplines:disciplines.slice(0,300),categories:categories.slice(0,500),seasons:seasons.slice(0,500),
      sections:sections.slice(0,300),groups:groups.slice(0,500),canWrite:hasFeature(rights,'ED-028'),
      truncated:disciplines.length>300||categories.length>500||seasons.length>500||sections.length>300||groups.length>500};
  });
}
