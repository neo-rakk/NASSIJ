// Reusable column labels only: never store uploaded records or bypass the common import engine.
import { createHash, randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { coversOrgan, individualActor, liveGrants, reference } from '../identity/access.ts';
import { nameKey } from '../identity/civil.ts';
import { hasFeature, installedEdition, journalIdentity, requireFeature, requireMutationContext, requireSecurityContext } from '../identity/context.ts';
import type { Context, Rights } from '../identity/context.ts';
import type { Domain } from './import-domains.ts';

export type ColumnMapping = Record<string,string>;
type MappingRow = RowDataPacket & {id:string;domain:string;label:string;columns_json:string|ColumnMapping;reference:string;archived_at:string|null};
export type Mapping = {id:string;label:string;columns:ColumnMapping;reference:string;archivedAt:string|null};
function decode(row:MappingRow):Mapping {
  return {id:row.id,label:row.label,columns:typeof row.columns_json==='string'?JSON.parse(row.columns_json) as ColumnMapping:row.columns_json,
    reference:row.reference,archivedAt:row.archived_at};
}
const inputSchema=z.discriminatedUnion('action',[
  z.strictObject({action:z.literal('mapping.create'),label:z.string().trim().min(1).max(80),columns:z.record(z.string(),z.string().trim().min(1).max(100)),reference}),
  z.strictObject({action:z.literal('mapping.archive'),mappingId:z.uuid(),reference}),
]);
function validateColumns(domain:Domain,columns:ColumnMapping) {
  const keys=new Set(domain.columns.map(c=>c.key));
  if (Object.keys(columns).some(k=>!keys.has(k))||domain.columns.some(c=>c.required&&!columns[c.key])) throw new RequestError(422,'INVALID_INPUT');
  const names=Object.values(columns).map(nameKey);
  if (names.some(x=>!x)||new Set(names).size!==names.length) throw new RequestError(422,'INVALID_INPUT');
  return Object.fromEntries(domain.columns.filter(c=>columns[c.key]).map(c=>[c.key,columns[c.key]!]));
}
const pageSize=50;
export async function mappingWorkspace(pool:Pool,config:AssociationConfig,session:string|undefined,domain:Domain,page=1) {
  return transaction(pool,async db=>{
    const context=await requireSecurityContext(db,config);
    const actor=await individualActor(db,session);
    if(!coversOrgan(await liveGrants(db,actor.personId),domain.permission))throw new RequestError(403,'IDENTITY_ACCESS_DENIED');
    const {rights}=await installedEdition(db,config);
    if(!hasFeature(rights,'ED-012'))return {available:false,mappings:[] as Mapping[]};
    const [rows]=await db.execute<MappingRow[]>(`SELECT * FROM takeover_import_mapping WHERE organisation_id=? AND domain=?
      ORDER BY archived_at IS NOT NULL,created_at DESC,id LIMIT ? OFFSET ?`,
      // One more than a page tells whether another follows.
      [context.organisationId,domain.code,String(pageSize+1),String((page-1)*pageSize)]);
    return {available:true,mappings:rows.slice(0,pageSize).map(decode),more:rows.length>pageSize,page};
  });
}
export async function operateMapping(pool:Pool,config:AssociationConfig,session:string|undefined,domain:Domain,input:unknown) {
  const parsed=inputSchema.safeParse(input);
  if(!parsed.success)throw new RequestError(422,'INVALID_INPUT');
  const command=parsed.data;
  return transaction(pool,async db=>{
    const context=await requireMutationContext(db,config);
    const actor=await individualActor(db,session);
    if(!coversOrgan(await liveGrants(db,actor.personId),domain.permission))throw new RequestError(403,'IDENTITY_ACCESS_DENIED');
    requireFeature(context,'ED-012');
    let id:string;
    if(command.action==='mapping.create'){
      const columns=validateColumns(domain,command.columns);
      id=randomUUID();
      await db.execute(`INSERT INTO takeover_import_mapping(id,organisation_id,domain,label,columns_json,reference,account_id)
        VALUES (?,?,?,?,?,?,?)`,[id,context.organisationId,domain.code,command.label,JSON.stringify(columns),command.reference,actor.accountId]);
    }else{
      id=command.mappingId;
      const [rows]=await db.execute<MappingRow[]>(`SELECT * FROM takeover_import_mapping WHERE id=? AND organisation_id=? AND domain=? FOR UPDATE`,
        [id,context.organisationId,domain.code]);
      if(!rows[0])throw new RequestError(404,'NOT_FOUND');
      if(rows[0].archived_at)throw new RequestError(409,'REQUEST_STATE_CONFLICT');
      await db.execute('UPDATE takeover_import_mapping SET archived_at=UTC_TIMESTAMP(3) WHERE id=?',[id]);
    }
    await journalIdentity(db,context,{actor:actor.accountId,action:'takeover.import.'+command.action,subject:id,reference:command.reference});
    return {id};
  });
}
export async function loadMapping(db:PoolConnection,context:Context & Rights,domain:Domain,id:string|undefined) {
  if(!id)return undefined;
  requireFeature(context,'ED-012');
  if(!z.uuid().safeParse(id).success)throw new RequestError(422,'INVALID_INPUT');
  const [rows]=await db.execute<MappingRow[]>(`SELECT * FROM takeover_import_mapping WHERE id=? AND organisation_id=? AND domain=? AND archived_at IS NULL`,
    [id,context.organisationId,domain.code]);
  if(!rows[0])throw new RequestError(404,'NOT_FOUND');
  const mapping=decode(rows[0]);
  return {...mapping,columns:validateColumns(domain,mapping.columns)};
}
// A preview authorizes only the exact same file and mapping, not a different column interpretation.
export function importDigest(file:Buffer,mapping?:Mapping) {
  const digest=createHash('sha256').update(file);
  if(mapping)digest.update('\0').update(mapping.id).update('\0').update(JSON.stringify(mapping.columns));
  return digest.digest('hex');
}

export async function mappingIndex(pool:Pool,config:AssociationConfig,session:string|undefined,domains:Domain[]) {
  return transaction(pool,async db=>{
    const context=await requireSecurityContext(db,config);
    const actor=await individualActor(db,session);
    const grants=await liveGrants(db,actor.personId);
    const allowed=domains.filter(d=>coversOrgan(grants,d.permission)).map(d=>d.code);
    const {rights}=await installedEdition(db,config);
    const available=hasFeature(rights,'ED-012');
    const maps:Record<string,Mapping[]>={};
    if(available&&allowed.length){
      const [rows]=await db.execute<MappingRow[]>(`SELECT * FROM takeover_import_mapping WHERE organisation_id=? AND
        domain IN (${allowed.map(()=>'?').join(',')}) AND archived_at IS NULL ORDER BY created_at DESC,id LIMIT 500`,
        [context.organisationId,...allowed]);
      for(const row of rows)(maps[row.domain]??=[]).push(decode(row));
    }
    return {available,maps};
  });
}
