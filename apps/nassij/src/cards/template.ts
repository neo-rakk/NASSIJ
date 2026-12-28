import type { Pool, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { individualActor, requireGrant } from '../identity/access.ts';
import { journalIdentity, requireFeature, requireMutationContext } from '../identity/context.ts';

export type CardTemplate={version:number;subtitle_fr:string;subtitle_ar:string;accent:string|null;layout:'classic'|'compact';show_logo:number;show_photo:number};
export const defaultTemplate:CardTemplate={version:0,subtitle_fr:'',subtitle_ar:'',accent:null,layout:'classic',show_logo:1,show_photo:1};
const settings=z.strictObject({
  subtitleFr:z.string().trim().max(40),subtitleAr:z.string().trim().max(40),
  accent:z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  layout:z.enum(['classic','compact']),showLogo:z.enum(['yes','no']),showPhoto:z.enum(['yes','no']),
});
export async function currentTemplate(pool:Pool,config:AssociationConfig):Promise<CardTemplate>{
  const [rows]=await pool.execute<(RowDataPacket&CardTemplate)[]>(`SELECT t.version,t.subtitle_fr,t.subtitle_ar,t.accent,t.layout,t.show_logo,t.show_photo
    FROM card_print_template t JOIN organisation o ON o.id=t.organisation_id WHERE o.installation_id=?`,[config.installationId]);
  return rows[0]??defaultTemplate;
}
export async function templateAdministrator(pool:Pool,session?:string){
  const actor=await individualActor(pool,session);
  await requireGrant(pool,actor.personId,'membership.manage');
  return actor;
}
export async function updateTemplate(pool:Pool,config:AssociationConfig,session:string|undefined,input:unknown){
  const parsed=settings.safeParse(input);
  if(!parsed.success) throw new RequestError(422,'INVALID_INPUT');
  const value=parsed.data;
  return transaction(pool,async db=>{
    const context=await requireMutationContext(db,config);
    requireFeature(context,'ED-024');
    const actor=await individualActor(db,session);
    await requireGrant(db,actor.personId,'membership.manage');
    await db.execute(`INSERT INTO card_print_template (organisation_id,subtitle_fr,subtitle_ar,accent,layout,show_logo,show_photo,updated_by)
      VALUES (?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE version=version+1,subtitle_fr=VALUES(subtitle_fr),subtitle_ar=VALUES(subtitle_ar),
      accent=VALUES(accent),layout=VALUES(layout),show_logo=VALUES(show_logo),show_photo=VALUES(show_photo),updated_by=VALUES(updated_by),updated_at=UTC_TIMESTAMP(3)`,
      [context.organisationId,value.subtitleFr,value.subtitleAr,value.accent??null,value.layout,value.showLogo==='yes',value.showPhoto==='yes',actor.accountId]);
    await journalIdentity(db,context,{actor:actor.accountId,action:'card.template-updated',subject:context.organisationId});
    return {done:true};
  });
}
