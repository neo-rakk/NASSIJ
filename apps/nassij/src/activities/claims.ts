import { randomUUID } from 'node:crypto';
import type { Pool,PoolConnection,RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { individualActor } from '../identity/access.ts';
import { ageOn,civilMajority,nameKey } from '../identity/civil.ts';
import { hasFeature,installedEdition,journalIdentity,requireFeature,requireMutationContext,requireSecurityContext } from '../identity/context.ts';
import { authorisedFamilyMembers } from '../identity/representation.ts';
import { civilToday } from '../profile.ts';
import { heldFile } from './public.ts';

const input=z.strictObject({applicationId:z.uuid(),personId:z.uuid(),token:z.string().regex(/^[A-Za-z0-9_-]{22}$/)});
const notFound=()=>new RequestError(404,'NOT_FOUND');
export type ClaimPerson=RowDataPacket&{id:string;name:string;birth_date:string};
export async function claimPerson(db:PoolConnection,organisation:string,actor:string,person:string){
  const [[found]]=await db.execute<ClaimPerson[]>(`SELECT p.id,p.name,c.birth_date FROM identity_person p
    JOIN person_civil c ON c.person_id=p.id WHERE p.id=? AND p.organisation_id=?`,[person,organisation]);
  if(!found)return undefined;
  if(actor===person)return ageOn(found.birth_date,civilToday())>=civilMajority?found:undefined;
  return (await authorisedFamilyMembers(db,actor)).some(p=>p.id===person&&p.canRepresent)?found:undefined;
}
export function sameClaimPerson(person:ClaimPerson,file:{applicant_name:string;birth_date:string}){
  return person.birth_date===file.birth_date&&nameKey(person.name)===nameKey(file.applicant_name);
}

// A code proves possession of the public dossier, never ownership of an identity.
// The claim has no effect on the file until its independent review is approved.
export async function requestClaim(pool:Pool,config:AssociationConfig,session:string|undefined,body:unknown){
  const parsed=input.safeParse(body);if(!parsed.success)throw new RequestError(422,'INVALID_INPUT');
  const c=parsed.data;
  return transaction(pool,async db=>{
    const context=await requireMutationContext(db,config);
    requireFeature(context,'ED-053');
    const actor=await individualActor(db,session);
    const person=await claimPerson(db,context.organisationId,actor.personId,c.personId);
    if(!person)throw notFound();
    const {file}=await heldFile(db,c.token,c.applicationId);
    if(file.kind==='membership')throw notFound();
    const [[details]]=await db.execute<(RowDataPacket&{applicant_name:string;birth_date:string})[]>(`SELECT a.applicant_name,a.birth_date FROM registration_application a
      JOIN activity_offer o ON o.id=a.offer_id WHERE a.id=? AND o.organisation_id=?`,[file.id,context.organisationId]);
    if(!details||!sameClaimPerson(person,details)||file.person_id&&file.person_id!==person.id)throw notFound();
    if(file.person_id===person.id)return {linked:true};
    if(!['submitted','needs-info','waitlisted'].includes(file.state))throw new RequestError(409,'REQUEST_STATE_CONFLICT');
    const [[existing]]=await db.execute<(RowDataPacket&{id:string})[]>('SELECT id FROM registration_claim WHERE application_id=? AND requester_account_id=? AND requester_person_id=? AND pending_person=?',
      [file.id,actor.accountId,actor.personId,person.id]);
    if(existing)return {id:existing.id,linked:false};
    const id=randomUUID();
    await db.execute('INSERT INTO registration_claim(id,application_id,requester_account_id,requester_person_id,person_id) VALUES (?,?,?,?,?)',[id,file.id,actor.accountId,actor.personId,person.id]);
    await journalIdentity(db,context,{actor:actor.accountId,action:'application.claim-requested',subject:id});
    return {id,linked:false};
  });
}

export async function claimDesk(pool:Pool,config:AssociationConfig,session?:string){
  return transaction(pool,async db=>{
    const context=await requireSecurityContext(db,config),actor=await individualActor(db,session);
    const ids=[actor.personId,...(await authorisedFamilyMembers(db,actor.personId)).filter(p=>p.canRepresent).map(p=>p.id)];
    const people:ClaimPerson[]=[];
    for(const person of new Set(ids)){
      const found=await claimPerson(db,context.organisationId,actor.personId,person);
      if(found)people.push(found);
    }
    const available=hasFeature((await installedEdition(db,config)).rights,'ED-053');
    const claims=people.length?(await db.query<(RowDataPacket&{id:string;application_id:string;person_id:string;state:string;requested_at:string})[]>(
      'SELECT id,application_id,person_id,state,requested_at FROM registration_claim WHERE requester_account_id=? AND requester_person_id=? AND person_id IN (?) ORDER BY requested_at DESC LIMIT 200',
      [actor.accountId,actor.personId,people.map(p=>p.id)]))[0]:[];
    return {people:people.map(p=>({id:p.id,name:p.name})),claims,available};
  });
}
