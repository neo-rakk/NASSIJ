import { randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { individualActor, requireGrant } from '../identity/access.ts';
import { installedEdition, journalIdentity, requireFeature, requireMutationContext, requireSecurityContext } from '../identity/context.ts';

export const catalogueVersion = 1;
// Software protocol coverage and physical qualification are deliberately separate.
export const readerCatalogue = {
  'hid-generic': { mode:'hid', vendor:'', model:'', label:['Lecteur 2D HID générique','قارئ HID ثنائي الأبعاد عام'], software:'keyboard', physical:'not-tested', protocol:'HID keyboard', environment:'browser', connections:['usb','bluetooth','wireless-receiver','other'], capabilities:['qr','enter','tab'], softwareRecipe:'2026-12-29 / PR 83, 88, 104' },
  'camera-generic': { mode:'camera', vendor:'', model:'', label:['Caméra navigateur générique','كاميرا متصفح عامة'], software:'camera', physical:'not-tested', protocol:'browser camera / image', environment:'HTTPS browser', connections:['usb','integrated','other'], capabilities:['qr','image'], softwareRecipe:'2026-12-28 / PR 57, 88' },
  'mac-tech-mt-lbc4500': { mode:'hid', vendor:'Mac Tech', model:'MT-LBC4500', label:['Mac Tech MT-LBC4500 (candidat, HID à vérifier)','Mac Tech MT-LBC4500 (مرشح، يلزم التحقق من HID)'], software:'candidate', physical:'not-tested', protocol:'unverified', environment:'unverified', connections:[], capabilities:[], softwareRecipe:null },
} as const;
import { diagnosticCode } from './token.ts';
const id = z.uuid();
const profile = z.enum(['hid-generic','camera-generic','mac-tech-mt-lbc4500']);
const fields = { label:z.string().trim().min(1).max(120),profile,connection:z.enum(['usb','bluetooth','wireless-receiver','integrated','other']),
  suffix:z.enum(['enter','tab']).optional(), point:id.optional() };
const commandSchema = z.discriminatedUnion('action',[
  z.strictObject({action:z.literal('create'),...fields}),
  z.strictObject({action:z.literal('update'),equipment:id,...fields}),
  z.strictObject({action:z.literal('revoke'),equipment:id}),
  z.strictObject({action:z.literal('diagnose'),equipment:id,code:z.string().trim().max(100)}),
]);
type Equipment = RowDataPacket & {id:string;label:string;profile_code:string;catalogue_version:number;connection_kind:string;
  keyboard_suffix:string|null;point_id:string|null;point_label:string|null;diagnostic_at:string|null;diagnostic_ok:number|null;revoked_at:string|null};
type Terminal = RowDataPacket & {id:string;label:string;point_label:string;diagnostic_at:string|null;revoked_at:string|null;disabled_at:string|null};
type Point = RowDataPacket & {id:string;label:string};
async function administrator(db:Pool|PoolConnection,session?:string) {
  const actor=await individualActor(db,session);
  await requireGrant(db,actor.personId,'cards.access.manage');
  return actor;
}
export async function equipmentDesk(pool:Pool,config:AssociationConfig,session?:string,search='') {
  await administrator(pool,session);
  const {rights} = await installedEdition(pool,config);
  requireFeature(rights??{},'ED-025');
  const [equipment] = await pool.execute<Equipment[]>(`SELECT e.id,e.label,e.profile_code,e.catalogue_version,e.connection_kind,e.keyboard_suffix,
    e.point_id,p.label AS point_label,e.diagnostic_at,e.diagnostic_ok,e.revoked_at FROM card_reader_equipment e
    JOIN organisation o ON o.id=e.organisation_id LEFT JOIN card_access_point p ON p.id=e.point_id
    WHERE o.installation_id=? AND (?='' OR LOCATE(?,e.label)>0 OR LOCATE(?,e.profile_code)>0 OR e.id=?)
    ORDER BY e.revoked_at IS NOT NULL,e.label,e.id LIMIT 101`,[config.installationId,search,search,search,search]);
  const [terminals] = await pool.execute<Terminal[]>(`SELECT t.id,t.label,p.label AS point_label,t.diagnostic_at,t.revoked_at,p.disabled_at
    FROM card_access_terminal t JOIN card_access_point p ON p.id=t.point_id JOIN organisation o ON o.id=p.organisation_id
    WHERE o.installation_id=? AND (?='' OR LOCATE(?,t.label)>0 OR t.id=?) ORDER BY t.label,t.id LIMIT 101`,
    [config.installationId,search,search,search]);
  const [points] = await pool.execute<Point[]>(`SELECT p.id,CONCAT(p.zone,' · ',p.label) AS label FROM card_access_point p
    JOIN organisation o ON o.id=p.organisation_id WHERE o.installation_id=? AND p.disabled_at IS NULL ORDER BY p.label,p.id LIMIT 501`,
    [config.installationId]);
  return {catalogueVersion,catalogue:readerCatalogue,terminalProtocol:{protocol:'nassij-reader-v1',environment:'HTTPS client',physical:'not-tested',softwareRecipe:'2026-12-29 / PR 57, 60, 104'},equipment:equipment.slice(0,100),terminals:terminals.slice(0,100),points:points.slice(0,500),search,
    limited:equipment.length>100||terminals.length>100,pointsLimited:points.length>500};
}
export async function operateEquipment(pool:Pool,config:AssociationConfig,session:string|undefined,input:unknown) {
  const parsed=commandSchema.safeParse(input);
  if(!parsed.success) throw new RequestError(422,'INVALID_INPUT');
  const command=parsed.data;
  return transaction(pool,async db=>{
    const mutation=command.action==='revoke' ? undefined : await requireMutationContext(db,config);
    if(mutation) requireFeature(mutation,'ED-025');
    const context=mutation??await requireSecurityContext(db,config);
    const actor=await administrator(db,session);
    const log=(subject:string,reference?:string)=>journalIdentity(db,context,{actor:actor.accountId,action:'card.equipment.'+command.action,subject,...(reference ? {reference} : {})});
    if(command.action==='create'||command.action==='update'){
      const entry=readerCatalogue[command.profile];
      if((entry.mode==='hid')!==Boolean(command.suffix)) throw new RequestError(422,'INVALID_INPUT');
      if(command.point){
        const [points]=await db.execute<RowDataPacket[]>('SELECT id FROM card_access_point WHERE id=? AND organisation_id=? AND disabled_at IS NULL',[command.point,context.organisationId]);
        if(!points.length) throw new RequestError(404,'NOT_FOUND');
      }
      const values=[command.label,command.profile,catalogueVersion,command.connection,command.suffix??null,command.point??null];
      if(command.action==='create'){
        const equipment=randomUUID();
        await db.execute(`INSERT INTO card_reader_equipment (id,organisation_id,label,profile_code,catalogue_version,connection_kind,keyboard_suffix,point_id)
          VALUES (?,?,?,?,?,?,?,?)`,[equipment,context.organisationId,...values]);
        await log(equipment);
        return {id:equipment};
      }
      const [rows]=await db.execute<RowDataPacket[]>('SELECT id FROM card_reader_equipment WHERE id=? AND organisation_id=? AND revoked_at IS NULL FOR UPDATE',[command.equipment,context.organisationId]);
      if(!rows.length) throw new RequestError(404,'NOT_FOUND');
      await db.execute(`UPDATE card_reader_equipment SET label=?,profile_code=?,catalogue_version=?,connection_kind=?,keyboard_suffix=?,point_id=?,
        diagnostic_at=NULL,diagnostic_ok=NULL WHERE id=?`,[...values,command.equipment]);
      await log(command.equipment);
      return {done:true};
    }
    const [rows]=await db.execute<Equipment[]>('SELECT id,revoked_at FROM card_reader_equipment WHERE id=? AND organisation_id=? FOR UPDATE',[command.equipment,context.organisationId]);
    if(!rows[0]||rows[0].revoked_at) throw new RequestError(404,'NOT_FOUND');
    if(command.action==='revoke'){
      await db.execute('UPDATE card_reader_equipment SET revoked_at=UTC_TIMESTAMP(3) WHERE id=?',[command.equipment]);
      await log(command.equipment);
      return {done:true};
    }
    const accepted=command.code===diagnosticCode;
    await db.execute('UPDATE card_reader_equipment SET diagnostic_at=UTC_TIMESTAMP(3),diagnostic_ok=? WHERE id=?',[accepted,command.equipment]);
    await log(command.equipment,accepted?'synthetic-input-ok':'synthetic-input-invalid');
    return {accepted};
  });
}
