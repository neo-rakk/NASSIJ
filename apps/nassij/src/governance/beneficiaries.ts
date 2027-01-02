// Register of beneficial owners: loi 05-01 art. 8 bis and décret exécutif 26-163 (art. 8, 10, 12, 13, 15, 17, 19).
// A person decides and gives the reason; the software checks the order of the criteria, keeps every version and
// computes what is due. Nothing is ever filed with the CNRC from here.
import { randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import { scanUploads } from '../activities/public.ts';
import { insertArchiveFile, insertDocument } from '../archives/commands.ts';
import type { AssociationConfig } from '../config.ts';
import { coversOrgan, individualActor, liveGrants, reference } from '../identity/access.ts';
import { journalIdentity, requireFeature, requireMutationContext, requireSecurityContext } from '../identity/context.ts';
import { normaliseNin, open, requireKeys, seal } from '../identity/nin-vault.ts';
import { civilToday } from '../profile.ts';

const criteria = ['holding', 'control', 'representative'] as const;
export type Criterion = (typeof criteria)[number];

const short = z.string().trim().min(1).max(160);
const date = z.iso.date();
const particulars = z.strictObject({
  surname: short, givenName: short, birthDate: date, birthPlace: short, nationality: short, address: short,
  nin: z.string().trim().max(30).optional(), idKind: z.enum(['nic', 'passport']), idNumber: short,
  idIssuedOn: date, idIssuedAt: short, idExpiresOn: date,
});
type Particulars = z.infer<typeof particulars>;
const filing = { filedOn: date, filingRef: reference };
const commands = z.discriminatedUnion('action', [
  particulars.extend({
    action: z.literal('beneficial.record'), personId: z.uuid(), criterion: z.enum(criteria),
    sharePercent: z.coerce.number().min(0).max(100).optional(), controlDetail: z.string().trim().min(1).max(600),
    becameOn: date, reason: z.string().trim().min(10).max(1000), trigger: z.enum(['initial', 'change']),
    triggerOn: date, reference,
  }),
  z.strictObject({
    action: z.literal('beneficial.cease'), personId: z.uuid(), ceasedOn: date,
    reason: z.string().trim().min(10).max(1000), reference,
  }),
  // A change of the organisation's own information also has to be declared (art. 12 b).
  z.strictObject({ action: z.literal('beneficial.change'), triggerOn: date, reference }),
  z.strictObject({ action: z.literal('beneficial.filed'), declarationId: z.uuid(), ...filing }),
  z.strictObject({ action: z.literal('beneficial.confirm'), year: z.coerce.number().int().min(2026).max(2200), ...filing }),
]);

const declarationDays = 30;
export const plusDays = (day: string, days: number) =>
  new Date(Date.parse(day) + days * 86_400_000).toISOString().slice(0, 10);
// "Before 31 December": the last day that is still before it.
export const confirmationDue = (year: number) => year + '-12-30';

export type Entry = {
  id: string; sequence: number; personId: string; kind: 'identified' | 'updated' | 'ceased'; criterion: Criterion;
  sharePercent: number | null; controlDetail: string; becameOn: string; ceasedOn: string | null; reason: string;
  reference: string; recordedAt: string; particulars: Particulars;
};
export type Declaration = {
  id: string; kind: 'initial' | 'change' | 'confirmation'; year: number | null; dueOn: string;
  upToSequence: number | null; filedOn: string | null; filingRef: string | null;
};

// The register is the last line of each person, cessations excluded.
export function activeEntries(entries: readonly Entry[], upTo = Number.MAX_SAFE_INTEGER) {
  const last = new Map<string, Entry>();
  for (const entry of entries) if (entry.sequence <= upTo) last.set(entry.personId, entry);
  return [...last.values()].filter((entry) => entry.kind !== 'ceased');
}

export function requireCriterion(
  others: readonly Entry[], entry: { criterion: Criterion; sharePercent?: number | undefined },
) {
  if (entry.criterion === 'holding' && !((entry.sharePercent ?? 0) >= 20)) {
    throw new RequestError(422, 'BENEFICIARY_SHARE_REQUIRED');
  }
  // Art. 15: the legal representative is retained only when no one is identified by the first two criteria.
  const representative = entry.criterion === 'representative';
  if (others.some((other) => (other.criterion === 'representative') !== representative)) {
    throw new RequestError(409, 'BENEFICIARY_CRITERION_ORDER');
  }
}

async function keeper(db: PoolConnection, session: string | undefined) {
  const actor = await individualActor(db, session);
  if (!coversOrgan(await liveGrants(db, actor.personId), 'governance.manage')) {
    throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
  }
  return actor;
}

type EntryRow = RowDataPacket & {
  id: string; sequence: number; person_id: string; kind: Entry['kind']; criterion: Criterion;
  share_percent: string | null; control_detail: string; became_on: string; ceased_on: string | null; reason: string;
  reference: string; recorded_at: string; key_id: string; sealed: Buffer;
};

async function readEntries(db: PoolConnection, config: AssociationConfig, organisation: string): Promise<Entry[]> {
  const [rows] = await db.execute<EntryRow[]>(
    'SELECT * FROM beneficial_entry WHERE organisation_id=? ORDER BY sequence', [organisation]);
  if (!rows.length) return [];
  const keys = requireKeys(config.ninKeys);
  return rows.map((row) => ({
    id: row.id, sequence: row.sequence, personId: row.person_id, kind: row.kind, criterion: row.criterion,
    sharePercent: row.share_percent === null ? null : Number(row.share_percent), controlDetail: row.control_detail,
    becameOn: row.became_on, ceasedOn: row.ceased_on, reason: row.reason, reference: row.reference,
    recordedAt: row.recorded_at,
    particulars: JSON.parse(open(keys, row.key_id, row.sealed, 'beneficial:' + row.id)) as Particulars,
  }));
}

async function readDeclarations(db: PoolConnection, organisation: string) {
  const [rows] = await db.execute<(RowDataPacket & Declaration)[]>(
    `SELECT id,kind,year,due_on AS dueOn,up_to_sequence AS upToSequence,filed_on AS filedOn,filing_ref AS filingRef
     FROM beneficial_declaration WHERE organisation_id=? ORDER BY recorded_at,id`, [organisation]);
  return rows as Declaration[];
}

async function addEntry(
  db: PoolConnection, config: AssociationConfig, organisation: string, account: string,
  entry: Omit<Entry, 'id' | 'sequence' | 'recordedAt'>,
) {
  const keys = requireKeys(config.ninKeys);
  const [last] = await db.execute<(RowDataPacket & { sequence: number | null })[]>(
    'SELECT MAX(sequence) AS sequence FROM beneficial_entry WHERE organisation_id=?', [organisation]);
  const id = randomUUID();
  const { keyId, sealed } = seal(keys, JSON.stringify(entry.particulars), 'beneficial:' + id);
  await db.execute(
    `INSERT INTO beneficial_entry (id,organisation_id,sequence,person_id,kind,criterion,share_percent,control_detail,
       became_on,ceased_on,reason,reference,key_id,sealed,account_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [id, organisation, Number(last[0]?.sequence ?? 0) + 1, entry.personId, entry.kind, entry.criterion,
      entry.sharePercent, entry.controlDetail, entry.becameOn, entry.ceasedOn, entry.reason, entry.reference, keyId,
      sealed, account]);
  return id;
}

const addDeclaration = (
  db: PoolConnection, organisation: string, account: string, kind: 'initial' | 'change', triggerOn: string,
) => db.execute(
  'INSERT INTO beneficial_declaration (id,organisation_id,kind,due_on,account_id) VALUES (?,?,?,?,?)',
  [randomUUID(), organisation, kind, plusDays(triggerOn, declarationDays), account]);

const notFuture = (...days: string[]) => {
  if (days.some((day) => day > civilToday())) throw new RequestError(422, 'INVALID_DATE_RANGE');
};

export async function operateBeneficiaries(
  pool: Pool, config: AssociationConfig, session: string | undefined, input: unknown,
) {
  const parsed = commands.safeParse(input);
  if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
  const command = parsed.data;
  return transaction(pool, async (db) => {
    const context = await requireMutationContext(db, config);
    const actor = await keeper(db, session);
    requireFeature(context, 'ED-016');
    const organisation = context.organisationId;
    const account = actor.accountId;
    let subject = organisation;
    if (command.action === 'beneficial.record') {
      const { action, personId, criterion, sharePercent, controlDetail, becameOn, reason, trigger, triggerOn,
        reference: proof, ...identity } = command;
      subject = action;
      notFuture(becameOn, triggerOn, identity.birthDate, identity.idIssuedOn);
      if (identity.idExpiresOn < identity.idIssuedOn) throw new RequestError(422, 'INVALID_DATE_RANGE');
      // Algerians are identified by the national number, foreigners by their passport (art. 8).
      if (identity.idKind === 'nic') identity.nin = normaliseNin(identity.nin ?? '');
      const [found] = await db.execute<RowDataPacket[]>(
        'SELECT id FROM identity_person WHERE id=? AND organisation_id=?', [personId, organisation]);
      if (!found.length) throw new RequestError(404, 'NOT_FOUND');
      const active = activeEntries(await readEntries(db, config, organisation));
      requireCriterion(active.filter((entry) => entry.personId !== personId), { criterion, sharePercent });
      subject = await addEntry(db, config, organisation, account, {
        personId, kind: active.some((entry) => entry.personId === personId) ? 'updated' : 'identified', criterion,
        sharePercent: criterion === 'holding' ? sharePercent! : null, controlDetail, becameOn, ceasedOn: null, reason,
        reference: proof, particulars: identity,
      });
      await addDeclaration(db, organisation, account, trigger, triggerOn);
    } else if (command.action === 'beneficial.cease') {
      notFuture(command.ceasedOn);
      const current = activeEntries(await readEntries(db, config, organisation))
        .find((entry) => entry.personId === command.personId);
      if (!current) throw new RequestError(404, 'NOT_FOUND');
      if (command.ceasedOn < current.becameOn) throw new RequestError(422, 'INVALID_DATE_RANGE');
      subject = await addEntry(db, config, organisation, account, {
        ...current, kind: 'ceased', ceasedOn: command.ceasedOn, reason: command.reason, reference: command.reference,
      });
      await addDeclaration(db, organisation, account, 'change', command.ceasedOn);
    } else if (command.action === 'beneficial.change') {
      notFuture(command.triggerOn);
      await addDeclaration(db, organisation, account, 'change', command.triggerOn);
    } else {
      notFuture(command.filedOn);
      const [last] = await db.execute<(RowDataPacket & { sequence: number | null })[]>(
        'SELECT MAX(sequence) AS sequence FROM beneficial_entry WHERE organisation_id=?', [organisation]);
      const upTo = last[0]?.sequence ?? null;
      // There is nothing to declare or confirm before someone has been identified.
      if (upTo === null) throw new RequestError(409, 'BENEFICIARY_REQUIRED');
      if (command.action === 'beneficial.confirm') {
        if (command.year > Number(civilToday().slice(0, 4))) throw new RequestError(422, 'INVALID_DATE_RANGE');
        subject = randomUUID();
        const [existing] = await db.execute<RowDataPacket[]>(
          `SELECT id FROM beneficial_declaration WHERE organisation_id=? AND kind='confirmation' AND year=?`,
          [organisation, command.year]);
        if (existing.length) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
        await db.execute(
          `INSERT INTO beneficial_declaration (id,organisation_id,kind,year,due_on,up_to_sequence,filed_on,filing_ref,
             account_id) VALUES (?,?,'confirmation',?,?,?,?,?,?)`,
          [subject, organisation, command.year, confirmationDue(command.year), upTo, command.filedOn, command.filingRef,
            account]);
      } else {
        subject = command.declarationId;
        const pending = (await readDeclarations(db, organisation)).find((item) => item.id === subject);
        if (!pending) throw new RequestError(404, 'NOT_FOUND');
        if (pending.filedOn) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
        await db.execute(
          'UPDATE beneficial_declaration SET up_to_sequence=?,filed_on=?,filing_ref=?,account_id=? WHERE id=?',
          [upTo, command.filedOn, command.filingRef, account, subject]);
      }
    }
    await journalIdentity(db, context, {
      actor: account, action: command.action, subject,
      reference: 'filingRef' in command ? command.filingRef : command.reference,
    });
    return { id: subject };
  });
}

export async function attachBeneficialPiece(
  pool: Pool, config: AssociationConfig, session: string | undefined, entryId: string, label: string, data: Buffer,
) {
  await scanUploads(config, [{ code: 'archive', data }]);
  return transaction(pool, async (db) => {
    const context = await requireMutationContext(db, config);
    const actor = await keeper(db, session);
    requireFeature(context, 'ED-016');
    const organisation = context.organisationId;
    const [found] = await db.execute<RowDataPacket[]>(
      'SELECT id FROM beneficial_entry WHERE id=? AND organisation_id=?', [entryId, organisation]);
    if (!found.length) throw new RequestError(404, 'NOT_FOUND');
    const title = short.safeParse(label);
    if (!title.success) throw new RequestError(422, 'INVALID_INPUT');
    // The archive title names no person; the label stays with the register.
    const documentId = await insertDocument(db, organisation, {
      kind: 'register', title: 'Pièce du registre des bénéficiaires effectifs',
      location: 'Registre des bénéficiaires effectifs', reference: entryId,
    }, actor.accountId);
    const file = await insertArchiveFile(db, config, organisation, documentId, data, actor.accountId);
    await db.execute('INSERT INTO beneficial_piece (file_id,entry_id,label) VALUES (?,?,?)',
      [file.id, entryId, title.data]);
    await journalIdentity(db, context, { actor: actor.accountId, action: 'beneficial.piece', subject: entryId });
    return file;
  });
}

// Read with the security context alone: the register stays readable when the licence no longer allows writing.
// Every reading is journalled (art. 13).
export async function beneficialRegister(pool: Pool, config: AssociationConfig, session: string | undefined) {
  return transaction(pool, async (db) => {
    const context = await requireSecurityContext(db, config);
    const actor = await keeper(db, session);
    const organisation = context.organisationId;
    const entries = await readEntries(db, config, organisation);
    const declarations = await readDeclarations(db, organisation);
    const [persons] = await db.execute<(RowDataPacket & { id: string; name: string })[]>(
      'SELECT id,name FROM identity_person WHERE organisation_id=? ORDER BY name,id LIMIT 1000', [organisation]);
    const [officers] = await db.execute<(RowDataPacket & { personId: string; function: string; organ: string })[]>(
      `SELECT f.person_id AS personId,f.function_code AS \`function\`,o.label AS organ FROM governance_office f
       JOIN governance_organ o ON o.id=f.organ_id WHERE o.organisation_id=? AND f.ended_at IS NULL
       AND f.starts_at<=UTC_TIMESTAMP(3) AND f.ends_at>UTC_TIMESTAMP(3) ORDER BY o.label,f.function_code LIMIT 100`,
      [organisation]);
    const [pieces] = await db.execute<(RowDataPacket & { fileId: string; entryId: string; label: string })[]>(
      `SELECT p.file_id AS fileId,p.entry_id AS entryId,p.label FROM beneficial_piece p
       JOIN beneficial_entry e ON e.id=p.entry_id WHERE e.organisation_id=? ORDER BY p.label`, [organisation]);
    const [identity] = await db.execute<(RowDataPacket & {
      legalName: string; seat: string; registrationRef: string; approvalRef: string | null; object: string; profile: string;
    })[]>(
      `SELECT a.legal_name AS legalName,a.seat,a.registration_ref AS registrationRef,a.approval_ref AS approvalRef,
         o.statutory_object AS object,o.profile_code AS profile
       FROM organisation o JOIN administrative_identity a ON a.organisation_id=o.id WHERE o.id=?`, [organisation]);
    await journalIdentity(db, context, { actor: actor.accountId, action: 'beneficial.read', subject: organisation });
    return { today: civilToday(), identity: identity[0]!, entries, declarations, persons, officers, pieces };
  });
}
export type BeneficialRegister = Awaited<ReturnType<typeof beneficialRegister>>;

// What is due, for the agenda: pending declarations, and this year's confirmation once the register has someone.
export async function beneficialDeadlines(db: PoolConnection, organisation: string, today: string) {
  const declarations = await readDeclarations(db, organisation);
  const [rows] = await db.execute<(RowDataPacket & { total: number })[]>(
    'SELECT COUNT(*) AS total FROM beneficial_entry WHERE organisation_id=?', [organisation]);
  const due: { kind: Declaration['kind']; day: string }[] = declarations.filter((item) => !item.filedOn)
    .map((item) => ({ kind: item.kind, day: item.dueOn }));
  const year = Number(today.slice(0, 4));
  if (Number(rows[0]!.total) && !declarations.some((item) => item.kind === 'confirmation' && item.year === year)) {
    due.push({ kind: 'confirmation', day: confirmationDue(year) });
  }
  return due;
}
