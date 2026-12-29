// Unauthenticated registration: a household receives a code; only its holder reads or completes its files.
import { spawn } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { quotaBytes } from '../configuration/settings.ts';
import { maxFileBytes, maxFiles, maxPerHousehold, maxPerOffer } from './limits.ts';
import { journalIdentity, requireMutationContext, requireSecurityContext } from '../identity/context.ts';
import type { Context } from '../identity/context.ts';
import { latestMembership } from '../identity/admission.ts';
import { individualActor } from '../identity/access.ts';
import { ageOn, civilMajority } from '../identity/civil.ts';
import { civilToday } from '../profile.ts';
import { assertAge, documentList, fieldList, json, requireRegistration, seatsTaken } from './rules.ts';
import { activePolicy, assertSeen, eraseNumber, hasGround, recordGround } from '../identity/nin.ts';
import { authorisedFamilyMembers, representationChangedSince } from '../identity/representation.ts';
import { normaliseNin, requireKeys, seal } from '../identity/nin-vault.ts';

import { checkCampaignPerson, checkInvitation } from './audience.ts';
import type { AudienceRow } from './audience.ts';

export type Upload = { code: string; data: Buffer };

const signatures: [string, number[]][] = [
  ['application/pdf', [0x25, 0x50, 0x44, 0x46, 0x2d]], ['image/png', [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]],
  ['image/jpeg', [0xff, 0xd8, 0xff]],
];
// The type is read from the content; the name and declared type of the browser are not kept.
export function sniff(data: Buffer) {
  const found = signatures.find(([, bytes]) => bytes.every((byte, index) => data[index] === byte));
  if (!found) throw new RequestError(422, 'DOCUMENT_TYPE_REFUSED');
  if (data.length > maxFileBytes) throw new RequestError(413, 'DOCUMENT_TOO_LARGE');
  // A guard against scripted or self-launching PDF files, not an antivirus: compressed content is not inspected.
  // PDF names may spell any character as #xx, which must not hide an active one.
  if (found[0] === 'application/pdf' && /\/(JavaScript|JS|Launch|EmbeddedFile|RichMedia|XFA|SubmitForm|ImportData)(?![A-Za-z])/
    .test(data.toString('latin1').replace(/#([0-9A-Fa-f]{2})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16))))) {
    throw new RequestError(422, 'DOCUMENT_ACTIVE_CONTENT');
  }
  return found[0];
}

const scanOne = (command: string, data: Buffer) => new Promise<number | null>((resolve) => {
  const child = spawn(command, ['-'], { stdio: ['pipe', 'ignore', 'ignore'], timeout: 30_000 });
  child.on('error', () => resolve(null));
  child.on('close', resolve);
  // A scanner that stops reading early still answers with its exit code.
  child.stdin.on('error', () => undefined);
  child.stdin.end(data);
});
// The configured antivirus is consulted before anything is stored: 0 is clean, 1 infected, anything else refuses too.
export async function scanUploads(config: AssociationConfig, uploads: readonly Upload[]) {
  if (!config.documentScanner) return;
  for (const upload of uploads) {
    const status = await scanOne(config.documentScanner, upload.data);
    if (status === 1) throw new RequestError(422, 'DOCUMENT_INFECTED');
    if (status !== 0) throw new RequestError(503, 'DOCUMENT_SCAN_UNAVAILABLE');
  }
}

const applicant = z.object({
  name: z.string().trim().min(2).max(120),
  birthDate: z.iso.date(),
  representativeName: z.string().trim().max(120).optional(),
  representativeRelation: z.string().trim().max(60).optional(),
});
const contact = z.object({ email: z.email().max(254), phone: z.string().trim().max(30).optional() });
const digest = (token: string) => createHash('sha256').update(token).digest();
const tokenFormat = /^[A-Za-z0-9_-]{22}$/;

export type PublicOfferRow = RowDataPacket & Pick<AudienceRow, 'audience_kind'> & {
  id: string; kind: string; title_fr: string; title_ar: string; opens_on: string; closes_on: string;
  capacity: number | null; min_age: number | null; max_age: number | null; members_only: number; fee_required: number; renewal: number;
  fields: unknown; documents: unknown; state: string;
};
type OfferRow = PublicOfferRow & AudienceRow;
export const publicOfferColumns = `id,kind,title_fr,title_ar,opens_on,closes_on,capacity,min_age,max_age,members_only,
  fee_required,renewal,fields,documents,state,audience_kind`;
export const openOffers = " FROM activity_offer WHERE state='published' AND opens_on<=? AND closes_on>=?";

async function requireOpenOffer(db: PoolConnection, context: Context, offer: string) {
  const today = civilToday();
  const [rows] = await db.execute<OfferRow[]>('SELECT ' + publicOfferColumns + ',audience_value' + openOffers + ' AND id=? AND organisation_id=? FOR UPDATE',
    [today, today, offer, context.organisationId]);
  if (!rows[0]) throw new RequestError(404, 'OFFER_CLOSED');
  return rows[0];
}

// Storage is bounded per household and for the whole installation. Submissions are serialised by the installation lock.
async function assertQuota(db: PoolConnection, config: AssociationConfig, application: string, uploads: readonly Upload[]) {
  if (!uploads.length) return;
  const added = uploads.reduce((sum, upload) => sum + upload.data.length, 0);
  const [organisations] = await db.query<(RowDataPacket & { id: string })[]>('SELECT id FROM organisation');
  const quota = await quotaBytes(db, config, organisations[0]!.id);
  const [used] = await db.execute<(RowDataPacket & { total: string; household: string })[]>(
    `SELECT COALESCE(SUM(d.size),0)+(SELECT COALESCE(SUM(size),0) FROM finance_document)+
       (SELECT COALESCE(SUM(size),0) FROM site_media WHERE removed_at IS NULL) AS total,
       COALESCE(SUM(IF(a.household_id=(SELECT household_id FROM registration_application WHERE id=?),d.size,0)),0) AS household
     FROM registration_document d JOIN registration_application a ON a.id=d.application_id WHERE d.purged_at IS NULL`,
    [application]);
  if (Number(used[0]!.household) + added > quota.household || Number(used[0]!.total) + added > quota.installation) {
    throw new RequestError(409, 'DOCUMENT_QUOTA');
  }
}

async function addDocuments(db: PoolConnection, config: AssociationConfig, application: string,
  pieces: z.infer<typeof documentList>, uploads: readonly Upload[]) {
  await assertQuota(db, config, application, uploads);
  const [existing] = await db.execute<(RowDataPacket & { total: number })[]>(
    'SELECT COUNT(*) AS total FROM registration_document WHERE application_id=?', [application]);
  // Replaced pieces are kept as history, within a bound.
  if (Number(existing[0]!.total) + uploads.length > maxFiles * 3) throw new RequestError(409, 'DOCUMENT_LIMIT');
  for (const upload of uploads) {
    const piece = pieces.find((item) => item.code === upload.code);
    if (!piece) throw new RequestError(422, 'INVALID_INPUT');
    await db.execute(
      `INSERT INTO registration_document (id,application_id,code,category,mime,size,sha256,content)
       VALUES (?,?,?,?,?,?,?,?)`,
      [randomUUID(), application, upload.code, piece.category, sniff(upload.data), upload.data.length,
        createHash('sha256').update(upload.data).digest('hex'), upload.data]);
  }
}

// The same facts are checked whether they were typed on the public form or read from the records of an account.
function checkApplicant(form: Record<string, string | undefined>) {
  const person = applicant.safeParse({ name: form.name, birthDate: form.birthDate,
    representativeName: form.representativeName || undefined, representativeRelation: form.representativeRelation || undefined });
  if (!person.success) throw new RequestError(422, 'INVALID_INPUT');
  const today = civilToday();
  const { birthDate } = person.data;
  if (birthDate > today || ageOn(birthDate, today) > 120) throw new RequestError(422, 'INVALID_INPUT');
  const minor = ageOn(birthDate, today) < civilMajority;
  if (minor && !(person.data.representativeName && person.data.representativeRelation)) {
    throw new RequestError(422, 'REPRESENTATIVE_REQUIRED');
  }
  return { ...person.data, minor };
}

// A signed-in account files for itself or for someone it represents today. Name and date of birth come from the
// records, so the file designates an existing person and no duplicate can be typed into being.
async function accountApplicant(db: PoolConnection, session: string | undefined, personId: string,
  form: Record<string, string>) {
  const actor = await individualActor(db, session);
  const own = personId === actor.personId;
  if (!own && !(await authorisedFamilyMembers(db, actor.personId)).some((item) => item.id === personId && item.canRepresent)) {
    throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
  }
  const [rows] = await db.execute<(RowDataPacket & { name: string; birth_date: string | null; email: string; actor: string })[]>(
    `SELECT p.name,c.birth_date,a.email,self.name AS actor FROM identity_person p
     JOIN account a ON a.id=? JOIN identity_person self ON self.id=?
     LEFT JOIN person_civil c ON c.person_id=p.id WHERE p.id=?`, [actor.accountId, actor.personId, personId]);
  const found = rows[0]!;
  const birthDate = found.birth_date ?? form.birthDate;
  // A minor does not act alone, on their own account either.
  if (own && birthDate && ageOn(birthDate, civilToday()) < civilMajority) {
    throw new RequestError(422, 'REPRESENTATIVE_REQUIRED');
  }
  const minor = Boolean(birthDate) && ageOn(birthDate!, civilToday()) < civilMajority;
  return {
    actor, email: found.email,
    person: checkApplicant({ name: found.name, birthDate,
      ...(minor ? { representativeName: found.actor, representativeRelation: form.representativeRelation } : {}) }),
  };
}

export async function submitApplication(
  pool: Pool, config: AssociationConfig, offerId: string, form: Record<string, string>, uploads: readonly Upload[],
  account?: { session: string | undefined },
) {
  const typed = account ? undefined : checkApplicant(form);
  const household = account || form.household ? undefined
    : contact.safeParse({ email: form.email, phone: form.phone || undefined });
  const personId = account ? z.uuid().safeParse(form.personId).data : undefined;
  if (household && !household.success || account && !personId || form.consent !== 'yes' || !z.uuid().safeParse(offerId).success) {
    throw new RequestError(422, 'INVALID_INPUT');
  }
  const today = civilToday();
  // An account records identification numbers from its own space, under its own consent.
  const identifiers = {
    applicant: !account && form.nin ? normaliseNin(form.nin) : undefined,
    representative: typed && form.representativeNin && typed.representativeName
      ? normaliseNin(form.representativeNin) : undefined,
    consent: form.ninConsent === 'yes', version: Number(form.ninPolicyVersion),
  };
  if (identifiers.applicant && identifiers.applicant === identifiers.representative) {
    throw new RequestError(422, 'NIN_REPRESENTATIVE_SAME');
  }
  await scanUploads(config, uploads);
  return transaction(pool, async (db) => {
    const context = await requireMutationContext(db, config);
    const offer = await requireOpenOffer(db, context, offerId);
    requireRegistration(context, offer.kind);
    const own = account ? await accountApplicant(db, account.session, personId!, form) : undefined;
    checkInvitation(offer, form.invitation ?? '');
    if (own && offer.renewal && !await latestMembership(db, personId!)) {
      throw new RequestError(409, 'MEMBERSHIP_HISTORY_REQUIRED');
    }
    if (own && offer.members_only) {
      const [members] = await db.execute<RowDataPacket[]>('SELECT id FROM identity_membership WHERE active_person=?', [personId!]);
      if (!members.length) throw new RequestError(409, 'MEMBERSHIP_REQUIRED');
    }
    await checkCampaignPerson(db, offer, own ? personId : undefined);
    const person = typed ?? own!.person;
    const { birthDate, name } = person;
    assertAge(birthDate, today, offer.min_age, offer.max_age, 'OFFER_AGE_MISMATCH');
    const answers: Record<string, string> = {};
    for (const item of fieldList.parse(json(offer.fields))) {
      const value = (form['field_' + item.code] ?? '').trim();
      if (!value) {
        if (item.required) throw new RequestError(422, 'INVALID_INPUT');
        continue;
      }
      const valid = item.type === 'date' ? z.iso.date().safeParse(value).success
        : item.type === 'number' ? /^-?\d{1,12}$/.test(value) : value.length <= 500;
      if (!valid) throw new RequestError(422, 'INVALID_INPUT');
      answers[item.code] = value;
    }
    const pieces = documentList.parse(json(offer.documents));
    if (pieces.some((piece) => piece.required && !uploads.some((upload) => upload.code === piece.code))) {
      throw new RequestError(422, 'DOCUMENT_MISSING');
    }
    let code = account ? '' : form.household ?? '';
    let householdId: string;
    if (own) {
      // One household per account, under its identifier. Its code is never shown: the session is what opens it.
      householdId = own.actor.accountId;
      await db.execute('INSERT IGNORE INTO registration_household (id,token_digest,email) VALUES (?,?,?)',
        [householdId, randomBytes(32), own.email]);
    } else if (code) householdId = (await requireHousehold(db, code)).id;
    else {
      householdId = randomUUID();
      code = randomBytes(16).toString('base64url');
      await db.execute('INSERT INTO registration_household (id,token_digest,email,phone) VALUES (?,?,?,?)',
        [householdId, digest(code), household!.data!.email, household!.data!.phone ?? null]);
    }
    const [volume] = await db.execute<(RowDataPacket & { household: number; offer: number })[]>(
      // An account keeps its household for good, so its limit runs over one year rather than for ever.
      `SELECT (SELECT COUNT(*) FROM registration_application WHERE household_id=?
           AND (?=0 OR submitted_at>UTC_TIMESTAMP(3)-INTERVAL 1 YEAR)) AS household,
         (SELECT COUNT(*) FROM registration_application WHERE offer_id=?) AS offer`, [householdId, own ? 1 : 0, offer.id]);
    if (Number(volume[0]!.household) >= maxPerHousehold || Number(volume[0]!.offer) >= maxPerOffer) {
      throw new RequestError(409, 'APPLICATION_LIMIT');
    }
    const [twin] = await db.execute<RowDataPacket[]>(
      `SELECT id FROM registration_application WHERE offer_id=? AND household_id=? AND applicant_name=? AND birth_date=?
       AND state NOT IN ('rejected','withdrawn')`, [offer.id, householdId, name, birthDate]);
    if (twin.length) throw new RequestError(409, 'ALREADY_REGISTERED');
    if (personId) {
      const [known] = await db.execute<RowDataPacket[]>(
        "SELECT id FROM registration_application WHERE offer_id=? AND person_id=? AND state NOT IN ('rejected','withdrawn')",
        [offer.id, personId]);
      if (known.length) throw new RequestError(409, 'ALREADY_REGISTERED');
    }
    const state = offer.capacity !== null && await seatsTaken(db, offer.id) >= offer.capacity ? 'waitlisted' : 'submitted';
    const application = randomUUID();
    await db.execute(
      `INSERT INTO registration_application (id,offer_id,household_id,state,applicant_name,birth_date,representative_name,
         representative_relation,answers,person_id) VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [application, offer.id, householdId, state, name, birthDate, person.representativeName ?? null,
        person.representativeRelation ?? null, JSON.stringify(answers), personId ?? null]);
    await addDocuments(db, config, application, pieces, uploads);
    await storeIdentifiers(db, config, context.organisationId, application, identifiers,
      person.minor ? person.representativeName : undefined);
    await db.execute('INSERT INTO registration_event (application_id,state) VALUES (?,?)', [application, state]);
    await journalIdentity(db, context, { actor: own?.actor.accountId, action: 'application.submit', subject: application });
    return { token: code, state };
  });
}

// Kept sealed with the file and compared only when it is decided: the public answer never tells whether it is known.
async function storeIdentifiers(db: PoolConnection, config: AssociationConfig, organisation: string, application: string,
  identifiers: { applicant: string | undefined; representative: string | undefined; consent: boolean; version: number },
  representative: string | undefined) {
  const entries = (['applicant', 'representative'] as const).filter((subject) => identifiers[subject]);
  if (!entries.length) return;
  const keys = requireKeys(config.ninKeys);
  const policy = await activePolicy(db, organisation);
  assertSeen(policy, identifiers.version);
  if (policy.basis === 'consent' && !identifiers.consent) throw new RequestError(409, 'NIN_CONSENT_REQUIRED');
  for (const subject of entries) {
    const sealed = seal(keys, identifiers[subject]!, application + ':' + subject);
    await db.execute(
      'INSERT INTO registration_identifier (application_id,subject,key_id,sealed,policy_version) VALUES (?,?,?,?,?)',
      [application, subject, sealed.keyId, sealed.sealed, policy.version]);
  }
  // One ground per person concerned: each can be withdrawn without the other.
  for (const subject of entries) {
    await recordGround(db, organisation, policy, { application, subject,
      givenBy: subject === 'applicant' && representative ? 'representative' : 'self',
      ...(representative ? { giverName: representative } : {}) });
  }
}

// A family code proves who filed, not who represents the person today.
export async function codeStillRepresents(db: PoolConnection, application: string) {
  const [rows] = await db.execute<(RowDataPacket & { birth_date: string; submitted_at: string; person_id: string | null })[]>(
    `SELECT COALESCE(c.birth_date,a.birth_date) AS birth_date,a.submitted_at,a.person_id FROM registration_application a
     LEFT JOIN person_civil c ON c.person_id=a.person_id WHERE a.id=?`, [application]);
  const file = rows[0]!;
  const minorThen = ageOn(file.birth_date, file.submitted_at.slice(0, 10)) < civilMajority;
  if (minorThen && ageOn(file.birth_date, civilToday()) >= civilMajority) return false;
  return !file.person_id || !await representationChangedSince(db, file.person_id, file.submitted_at);
}

// Withdrawn by whoever holds the household code, as easily as it was given, whatever the purpose in force today.
export async function withdrawConsent(pool: Pool, config: AssociationConfig, token: string, applicationId: string,
  subject: 'applicant' | 'representative') {
  return transaction(pool, async (db) => {
    const context = await requireSecurityContext(db, config);
    const household = await requireHousehold(db, token);
    const [rows] = await db.execute<(RowDataPacket & { id: string; person_id: string | null })[]>(
      'SELECT id,person_id FROM registration_application WHERE id=? AND household_id=? FOR UPDATE',
      [applicationId, household.id]);
    const file = rows[0];
    if (!file) throw new RequestError(404, 'NOT_FOUND');
    if (subject === 'applicant' && !await codeStillRepresents(db, file.id)) {
      throw new RequestError(403, 'REPRESENTATION_LAPSED');
    }
    const [given] = await db.execute<(RowDataPacket & { basis: string })[]>(
      'SELECT basis FROM identity_consent WHERE application_id=? AND subject=? AND withdrawn_at IS NULL', [file.id, subject]);
    if (!given.length) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
    if (!given.some((row) => row.basis === 'consent')) throw new RequestError(409, 'NIN_LEGAL_BASIS');
    await db.execute(
      `UPDATE identity_consent SET withdrawn_at=UTC_TIMESTAMP(3)
       WHERE application_id=? AND subject=? AND basis='consent' AND withdrawn_at IS NULL`, [file.id, subject]);
    const [left] = await db.execute<RowDataPacket[]>(
      'SELECT id FROM identity_consent WHERE application_id=? AND subject=? AND withdrawn_at IS NULL', [file.id, subject]);
    if (!left.length) {
      await db.execute('DELETE FROM registration_identifier WHERE application_id=? AND subject=?', [file.id, subject]);
    }
    // The number copied to the record goes with it, unless another ground still justifies it.
    if (subject === 'applicant' && file.person_id && !await hasGround(db, file.person_id)) {
      await eraseNumber(db, file.person_id);
    }
    await journalIdentity(db, context, { action: 'consent.withdraw.' + subject, subject: file.id });
    return { done: true };
  });
}

// What the public forms may ask: nothing unless a policy is recorded and the keys are present.
export async function collectionPolicy(pool: Pool, config: AssociationConfig) {
  if (!config.ninKeys) return undefined;
  const [organisations] = await pool.query<(RowDataPacket & { id: string })[]>('SELECT id FROM organisation');
  return organisations[0] ? activePolicy(pool, organisations[0].id) : undefined;
}

async function requireHousehold(db: PoolConnection, token: string) {
  if (!tokenFormat.test(token)) throw new RequestError(404, 'NOT_FOUND');
  const [rows] = await db.execute<(RowDataPacket & { id: string })[]>(
    'SELECT id FROM registration_household WHERE token_digest=?', [digest(token)]);
  if (!rows[0]) throw new RequestError(404, 'NOT_FOUND');
  return rows[0];
}

export type Followed = {
  id: string; name: string; offer: { fr: string; ar: string }; state: string; documents: { code: string; fr: string; ar: string }[];
  consented: ('applicant' | 'representative')[]; lapsed: boolean; ticket?:boolean;
  events: { state: string; message: string | null; at: string }[];
};

export async function followHousehold(pool: Pool, token: string): Promise<Followed[]> {
  return transaction(pool, async (db) => {
    const household = await requireHousehold(db, token);
    const [files] = await db.execute<(RowDataPacket & {
      id: string; applicant_name: string; state: string; title_fr: string; title_ar: string; documents: unknown; ticket:number;
    })[]>(
      `SELECT a.id,a.applicant_name,a.state,o.title_fr,o.title_ar,o.documents,EXISTS(SELECT 1 FROM activity_ticket t WHERE t.application_id=a.id) AS ticket FROM registration_application a
       JOIN activity_offer o ON o.id=a.offer_id WHERE a.household_id=? ORDER BY a.submitted_at`, [household.id]);
    const followed: Followed[] = [];
    for (const file of files) {
      const [events] = await db.execute<(RowDataPacket & { state: string; message: string | null; occurred_at: string })[]>(
        'SELECT state,message,occurred_at FROM registration_event WHERE application_id=? ORDER BY id', [file.id]);
      const [consents] = await db.execute<(RowDataPacket & { subject: 'applicant' | 'representative' })[]>(
        `SELECT DISTINCT subject FROM identity_consent
         WHERE application_id=? AND basis='consent' AND withdrawn_at IS NULL ORDER BY subject`, [file.id]);
      const lapsed = !await codeStillRepresents(db, file.id);
      followed.push({ lapsed, ...(file.ticket?{ticket:true}:{}), consented: consents.map((row) => row.subject), id: file.id, name: file.applicant_name, offer: { fr: file.title_fr, ar: file.title_ar },
        state: file.state, documents: documentList.parse(json(file.documents)),
        events: (lapsed ? [] : events).map((event) => ({ state: event.state, message: event.message, at: event.occurred_at })) });
    }
    return followed;
  });
}

// Whoever acts on a file proves it by the household code, or by a session that represents the person today.
export type Holder = string | { session: string | undefined };
export async function heldFile(db: PoolConnection, holder: Holder, applicationId: string) {
  const select = `SELECT a.id,a.state,a.person_id,o.documents,o.kind FROM registration_application a
    JOIN activity_offer o ON o.id=a.offer_id WHERE a.id=?`;
  type Held = RowDataPacket & { id: string; state: string; person_id: string | null; documents: unknown; kind: string };
  if (typeof holder === 'string') {
    const household = await requireHousehold(db, holder);
    const [rows] = await db.execute<Held[]>(select + ' AND a.household_id=? FOR UPDATE', [applicationId, household.id]);
    if (!rows[0]) throw new RequestError(404, 'NOT_FOUND');
    if (!await codeStillRepresents(db, rows[0].id)) throw new RequestError(403, 'REPRESENTATION_LAPSED');
    return { file: rows[0], account: undefined };
  }
  const actor = await individualActor(db, holder.session);
  const [rows] = await db.execute<Held[]>(select + ' FOR UPDATE', [applicationId]);
  const file = rows[0];
  const own = file?.person_id === actor.personId;
  // Another person's file is not revealed to exist.
  if (!file?.person_id || !own && !(await authorisedFamilyMembers(db, actor.personId))
    .some((item) => item.id === file.person_id && item.canRepresent)) throw new RequestError(404, 'NOT_FOUND');
  if (own) {
    const [civil] = await db.execute<(RowDataPacket & { birth_date: string })[]>(
      'SELECT birth_date FROM person_civil WHERE person_id=?', [actor.personId]);
    if (civil[0] && ageOn(civil[0].birth_date, civilToday()) < civilMajority) {
      throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    }
  }
  return { file, account: actor.accountId };
}

// The applicant answers a request for complements, or withdraws a file that is not yet decided.
export async function completeApplication(
  pool: Pool, config: AssociationConfig, holder: Holder, applicationId: string,
  input: { action: 'reply' | 'withdraw'; message?: string }, uploads: readonly Upload[],
) {
  const message = z.string().trim().max(1000).parse(input.message ?? '');
  if (input.action === 'reply') await scanUploads(config, uploads);
  return transaction(pool, async (db) => {
    const context = await requireMutationContext(db, config);
    const { file, account } = await heldFile(db, holder, applicationId);
    const allowed = input.action === 'reply' ? ['needs-info'] : ['submitted', 'needs-info', 'waitlisted', 'accepted'];
    if (!allowed.includes(file.state)) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
    if (input.action === 'reply') {
      requireRegistration(context, file.kind);
      if (!message && !uploads.length) throw new RequestError(422, 'INVALID_INPUT');
      await addDocuments(db, config, file.id, documentList.parse(json(file.documents)), uploads);
    }
    const state = input.action === 'reply' ? 'submitted' : 'withdrawn';
    await db.execute('UPDATE registration_application SET state=? WHERE id=?', [state, file.id]);
    if(state==='withdrawn')await db.execute("UPDATE registration_claim SET state='superseded',decided_at=UTC_TIMESTAMP(3),decided_by=? WHERE application_id=? AND state='pending'",[account??null,file.id]);
    await db.execute('INSERT INTO registration_event (application_id,state,account_id,message) VALUES (?,?,?,?)',
      [file.id, state, account ?? null, message || null]);
    await journalIdentity(db, context, { actor: account, action: 'application.' + input.action, subject: file.id });
    return { state };
  });
}
