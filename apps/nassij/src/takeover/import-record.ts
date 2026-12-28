// Records a checked file, all of it or nothing, through the engines that own each kind of data. Every item keeps its
// provenance in the takeover register and stays declared until someone else verifies it. Nothing is paid, decided or
// dated back that the file does not state.
import { randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import { insertDebt } from '../debts/commands.ts';
import { insertDocument } from '../archives/commands.ts';
import { insertAsset } from '../assets/commands.ts';
import { insertGrade, insertGroup, insertQualification, insertSection, insertSessions } from '../activities/commands.ts';
import type { AssociationConfig } from '../config.ts';
import { requestManualEntry } from '../finance/entries.ts';
import { ledger, openExercise, post } from '../finance/ledger.ts';
import type { Operation } from '../finance/ledger.ts';
import { centimes } from '../finance/money.ts';
import { proposeBudget } from '../finance/spending.ts';
import { liveGrants, sqlTime } from '../identity/access.ts';
import { admitMember } from '../identity/admission.ts';
import { identityIndex, nameKey } from '../identity/civil.ts';
import { journalIdentity, requireFeature } from '../identity/context.ts';
import type { Context, Rights } from '../identity/context.ts';
import type { Row } from './import-check.ts';
import { assetStateWords, documentKindWords, qualificationKinds } from './import-domains.ts';
import type { DomainCode } from './import-domains.ts';
import { importDigest } from './import-mapping.ts';
import { inspect } from './import-preview.ts';
import { readSheet } from './import-sheet.ts';
import { takeoverDomains } from './domains.ts';
import type { TakeoverDomain } from './domains.ts';
import { provenances, recordOrigin, domainReady, takeoverState } from './records.ts';
import type { Origin } from './records.ts';

const choices = z.object({
  digest: z.string().length(64), mappingId:z.uuid().optional(), provenance: z.enum(provenances), agree: z.literal('yes').optional(),
  receivableAccountId: z.uuid().optional(), openingAccountId: z.uuid().optional(),
});
type Recording = Operation & {
  context: Context & Rights; operatingFrom: string; choices: z.infer<typeof choices>;
  trace(entry: Omit<Origin, 'provenance'>): Promise<void>;
};
type Writer = (recording: Recording, rows: Row[]) => Promise<void>;

async function ids(db: PoolConnection, sql: string, organisation: string) {
  const [rows] = await db.execute<(RowDataPacket & { id: string; name: string })[]>(sql, [organisation]);
  return new Map(rows.map((row) => [nameKey(row.name), row.id]));
}
const chart = (recording: Recording) =>
  ids(recording.db, 'SELECT id,code AS name FROM finance_account WHERE organisation_id=?', recording.context.organisationId);
const sectionsOf = (recording: Recording) =>
  ids(recording.db, 'SELECT id,label AS name FROM activity_section WHERE organisation_id=?', recording.context.organisationId);

// The preview left exactly one record for the name, or none.
async function personOf(recording: Recording, row: Row) {
  const index = await identityIndex(recording.db, recording.context.organisationId);
  return index.resembling(row.values.name!, row.values.birthDate || undefined)[0];
}

const writers: Record<DomainCode, Writer> = {
  async memberships(recording, rows) {
    const { db, context } = recording;
    for (const row of rows) {
      const { name, birthDate, memberSince, representative, reference } = row.values as Record<string, string>;
      let person = await personOf(recording, row);
      if (!person) {
        person = randomUUID();
        await db.execute('INSERT INTO identity_person VALUES (?,?,?)', [person, context.organisationId, name!]);
        await recording.trace({ domain: 'members', subjectType: 'person', subjectId: person, label: name!, evidence: reference! });
      }
      if (birthDate) {
        // A date already recorded is never replaced by a file.
        await db.execute('INSERT IGNORE INTO person_civil (person_id,birth_date,reference) VALUES (?,?,?)',
          [person, birthDate, reference!]);
      }
      if (!memberSince) continue;
      const membership = await admitMember(db, context, {
        person, reference: reference!, since: memberSince, representationVerified: Boolean(representative),
        decider: { person: recording.personId, account: recording.accountId },
      });
      await recording.trace({ domain: 'memberships', subjectType: 'membership', subjectId: membership!, label: name!,
        originDate: memberSince, evidence: reference!,
        ...representative ? { details: { representative } } : {} });
    }
  },
  async sections(recording, rows) {
    const { db, context } = recording;
    const sections = await sectionsOf(recording);
    for (const row of rows) {
      const { section, discipline, group, season, reference } = row.values as Record<string, string>;
      let held = sections.get(nameKey(section!));
      if (!held) {
        held = await insertSection(db, context.organisationId,
          { label: section!, discipline: discipline || undefined, reference: reference! });
        sections.set(nameKey(section!), held);
        await recording.trace({ domain: 'sections', subjectType: 'section', subjectId: held, label: section!, evidence: reference! });
      }
      if (!group) continue;
      const created = await insertGroup(db, { sectionId: held, label: group, season: season!, reference: reference! });
      await recording.trace({ domain: 'sections', subjectType: 'group', subjectId: created,
        label: section + ' · ' + group + ' · ' + season, evidence: reference! });
    }
  },
  async grades(recording, rows) {
    requireFeature(recording.context, 'ED-030');
    for (const row of rows) {
      const { name, discipline, grade, awardedOn, authority, reference } = row.values as Record<string, string>;
      const created = await insertGrade(recording.db, { personId: (await personOf(recording, row))!,
        discipline: discipline!, grade: grade!, awardedOn: awardedOn!, authority: authority!, reference: reference! },
      recording.accountId);
      await recording.trace({ domain: 'grades', subjectType: 'grade', subjectId: created, label: name + ' · ' + grade,
        originDate: awardedOn!, evidence: reference! });
    }
  },
  async qualifications(recording, rows) {
    for (const row of rows) {
      const { name, kind, label, validUntil, reference } = row.values as Record<string, string>;
      const created = await insertQualification(recording.db, { personId: (await personOf(recording, row))!,
        kind: qualificationKinds.get(kind!.toLowerCase())!, label: label!, validUntil: validUntil || undefined,
        reference: reference! }, recording.accountId);
      await recording.trace({ domain: 'grades', subjectType: 'qualification', subjectId: created,
        label: name + ' · ' + label, evidence: reference! });
    }
  },
  async assets(recording, rows) {
    requireFeature(recording.context, 'ED-040');
    for (const row of rows) {
      const { label, category, quantity, state, location, holder, acquiredOn, value, reference } =
        row.values as Record<string, string>;
      const created = await insertAsset(recording.db, recording.context.organisationId, {
        label: label!, category: category!, quantity: Number(quantity), state: assetStateWords.get((state ?? '').toLowerCase())!,
        location: location || undefined, holder: holder || undefined, acquiredOn: acquiredOn || undefined,
        value: value || undefined, reference: reference! }, recording.accountId);
      await recording.trace({ domain: 'assets', subjectType: 'asset', subjectId: created, label: label!,
        originDate: acquiredOn || undefined, evidence: reference! });
    }
  },
  // Nothing is attached and no right is opened: the declaration waits for the ordinary request and decision.
  async families(recording, rows) {
    for (const row of rows) {
      const { name, family, reference } = row.values as Record<string, string>;
      await recording.trace({ domain: 'families', subjectType: 'attachment',
        subjectId: (await personOf(recording, row))!, label: name + ' · ' + family, evidence: reference!,
        details: { family: family! } });
    }
  },
  async debts(recording, rows) {
    for (const row of rows) {
      const { creditor, label, amount, incurredOn, dueOn, reference } = row.values as Record<string, string>;
      const created = await insertDebt(recording.db, recording.context.organisationId,
        { creditor: creditor!, label: label!, amount: amount!, incurredOn: incurredOn || undefined,
          dueOn: dueOn || undefined, reference: reference! },
        recording.accountId);
      await recording.trace({ domain: 'receivables', subjectType: 'third-party-debt', subjectId: created,
        label: creditor + ' · ' + label, originDate: incurredOn || undefined, evidence: reference! });
    }
  },
  async documents(recording, rows) {
    requireFeature(recording.context, 'ED-005');
    for (const row of rows) {
      const { kind, title, documentDate, location, reference } = row.values as Record<string, string>;
      const created = await insertDocument(recording.db, recording.context.organisationId, {
        kind: documentKindWords.get(kind!.toLowerCase())!, title: title!, documentDate: documentDate || undefined,
        location: location!, reference: reference! }, recording.accountId);
      await recording.trace({ domain: 'documents', subjectType: 'document', subjectId: created, label: title!,
        originDate: documentDate || undefined, evidence: reference! });
    }
  },
  // An opening debt is neither income nor money received: its counterpart is an opening account.
  async receivables(recording, rows) {
    const { receivableAccountId, openingAccountId } = recording.choices;
    if (!receivableAccountId || !openingAccountId) throw new RequestError(422, 'INVALID_INPUT');
    const debit = await ledger(recording, receivableAccountId, 'receivable');
    const credit = await ledger(recording, openingAccountId, 'other');
    for (const row of rows) {
      const { name, label, amount, dueOn, reference } = row.values as Record<string, string>;
      const due = centimes(amount!);
      const entry = await post(recording, 'operations', recording.operatingFrom, label!, reference!,
        [{ ledger: debit, debit: due }, { ledger: credit, credit: due }]);
      const receivable = randomUUID();
      await recording.db.execute(
        `INSERT INTO finance_receivable (id,person_id,kind,label,amount,due_on,entry_id,account_id,reference)
         VALUES (?,?,'other',?,?,?,?,?,?)`,
        [receivable, (await personOf(recording, row))!, label!, due, dueOn!, entry, recording.accountId, reference!]);
      await recording.trace({ domain: 'receivables', subjectType: 'receivable', subjectId: receivable,
        label: name + ' · ' + label, evidence: reference!, details: { dueOn: dueOn!, amount: amount! } });
    }
  },
  // One opening entry, proposed here and validated by a second person in the finances.
  async 'opening-balances'(recording, rows) {
    const accounts = await chart(recording);
    const exercise = await openExercise(recording.db, recording.context.organisationId, recording.operatingFrom);
    const proof = rows[0]!.values.reference!;
    const manual = await requestManualEntry(recording, {
      kind: 'opening', entryDate: exercise.starts_on, label: 'Reprise des soldes d’ouverture',
      justification: 'Soldes repris à la mise en exploitation de NASSIJ', proofReference: proof, reference: proof,
      lines: rows.map((row) => ({ accountId: accounts.get(nameKey(row.values.account!))!,
        ...row.values.debit ? { debit: row.values.debit } : { credit: row.values.credit! } })),
    });
    await recording.trace({ domain: 'opening-balances', subjectType: 'opening-entry', subjectId: manual,
      label: 'Soldes d’ouverture', evidence: proof });
  },
  async budgets(recording, rows) {
    const accounts = await chart(recording);
    const sections = await sectionsOf(recording);
    const exercise = await openExercise(recording.db, recording.context.organisationId, recording.operatingFrom);
    for (const row of rows) {
      const { account, section, amount, reference } = row.values as Record<string, string>;
      const budget = await proposeBudget(recording, { exerciseId: exercise.id,
        expenseAccountId: accounts.get(nameKey(account!))!, amount: amount!, reference: reference!,
        ...section ? { sectionId: sections.get(nameKey(section))! } : {} });
      await recording.trace({ domain: 'budgets', subjectType: 'budget', subjectId: budget,
        label: account + (section ? ' · ' + section : ''), evidence: reference! });
    }
  },
  async activities(recording, rows) {
    const [groups] = await recording.db.execute<(RowDataPacket & { id: string; section: string; season: string; grp: string })[]>(
      `SELECT g.id,s.label AS section,g.season,g.label AS grp FROM activity_group g
       JOIN activity_section s ON s.id=g.section_id WHERE s.organisation_id=? AND g.archived_at IS NULL AND s.archived_at IS NULL`,
      [recording.context.organisationId],
    );
    const groupMap = new Map(groups.map((row) => [
      [row.section, row.season, row.grp].map(nameKey).join('|'), row.id,
    ]));
    for (const row of rows) {
      const { section, group, season, date, startsAt, endsAt, place, reference } = row.values as Record<string, string>;
      const groupId = groupMap.get([section!, season!, group!].map(nameKey).join('|'));
      if (!groupId) throw new RequestError(409, 'IMPORT_REFUSED');
      const from = sqlTime(`${date}T${startsAt}:00+01:00`);
      const to = sqlTime(`${date}T${endsAt}:00+01:00`);
      const id = await insertSessions(recording, groupId, [{ from, to }], place!, reference!);
      await recording.trace({ domain: 'activities', subjectType: 'session', subjectId: id,
        label: `${section} · ${group} · ${date} ${startsAt}`, evidence: reference!,
        details: { place: place!, startsAt: `${date} ${startsAt}`, endsAt: `${date} ${endsAt}` } });
    }
  },
  async obligations(recording, rows) {
    for (const row of rows) {
      const { title, organ, function: fn, dueOn, evidence, reference } = row.values as Record<string, string>;
      const id = randomUUID();
      await recording.db.execute(
        `INSERT INTO governance_obligation
          (id,organisation_id,rule_code,trigger_type,trigger_id,title,source,organ_code,function_code,due_at,evidence_expected,state)
         VALUES (?,?,'IMPORT','takeover',?,?,?,?,?,?,?,'pending')`,
        [id, recording.context.organisationId, id, JSON.stringify({ fr: title!, ar: title! }),
          JSON.stringify({ citation: reference!, imported: true, verification: 'unqualified' }), organ!, fn!,
          sqlTime(`${dueOn}T23:59:59+01:00`), evidence!],
      );
      await recording.trace({ domain: 'obligations', subjectType: 'obligation', subjectId: id,
        label: `${title} · ${dueOn}`, evidence: reference!, details: { dueOn: dueOn! } });
    }
  },
};

// Whoever records holds the right the takeover register demands for each part the file feeds.
async function assertRecorder(db: PoolConnection, person: string, code: DomainCode, rows: Row[]) {
  // Qualifications are declared and verified with the grades.
  const parts: TakeoverDomain[] = code !== 'memberships' ? [code === 'qualifications' ? 'grades' : code === 'debts' ? 'receivables' : code]
    : ['members', ...rows.some((row) => row.values.memberSince) ? ['memberships' as const] : []];
  const held = new Set((await liveGrants(db, person))
    .filter((grant) => grant.family_id === null && grant.organ_id === null).map((grant) => grant.permission));
  if (parts.some((part) => !held.has(takeoverDomains[part].record))) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
}

export async function recordImport(
  pool: Pool, config: AssociationConfig, session: string | undefined, code: string, file: Buffer, input: unknown,
) {
  const parsed = choices.safeParse(input);
  if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
  if(!parsed.data.mappingId&&importDigest(file)!==parsed.data.digest)throw new RequestError(409,'IMPORT_CHANGED');
  const cells = readSheet(file);
  return transaction(pool, async (db) => {
    // The controls run again inside the transaction that writes: what changed since the preview is seen.
    const { context, actor, report, mapping } = await inspect(db, config, session, code, cells,parsed.data.mappingId);
    const digest=importDigest(file,mapping);
    if(digest!==parsed.data.digest)throw new RequestError(409,'IMPORT_CHANGED');
    const unbalanced = report.totals && report.totals.debit !== report.totals.credit;
    if (report.refused || report.missing.length || unbalanced || report.issues.length && !parsed.data.agree) {
      throw new RequestError(409, unbalanced ? 'ENTRY_UNBALANCED' : 'IMPORT_REFUSED');
    }
    const takeover = await takeoverState(db, context.organisationId);
    if (takeover.mode !== 'existing') throw new RequestError(409, 'TAKEOVER_NOT_APPLICABLE');
    await assertRecorder(db, actor.personId, report.domain.code, report.rows);
    // Asked before anything is written: the first backdated row would reopen the domain for the following ones.
    if (report.domain.code === 'memberships' && report.rows.some((row) => row.values.memberSince)
      && await domainReady(db, context.organisationId, 'memberships')) {
      throw new RequestError(409, 'TAKEOVER_CLOSED');
    }
    let recorded = 0;
    await writers[report.domain.code]({
      db, context, ...actor, operatingFrom: takeover.operatingFrom, choices: parsed.data,
      async trace(entry) {
        await recordOrigin(db, context.organisationId, { ...entry, provenance: parsed.data.provenance },
          { account: actor.accountId });
        recorded++;
      },
    }, report.rows);
    await journalIdentity(db, context, { actor: actor.accountId, action: 'takeover.import.' + report.domain.code,
      reference: 'sha256:' + digest.slice(0, 32) });
    return { recorded };
  });
}
