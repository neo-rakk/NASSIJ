// The dry run of an import: what the file says, compared with what is already recorded. It writes nothing.
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { individualActor, liveGrants } from '../identity/access.ts';
import { ageOn, civilMajority, identityIndex, interestSet, nameKey } from '../identity/civil.ts';
import { requireFeature, requireMutationContext } from '../identity/context.ts';
import { centimes } from '../finance/money.ts';
import { civilToday } from '../profile.ts';
import { readRows } from './import-check.ts';
import type { Issue, IssueCode, Row } from './import-check.ts';
import { assetStateWords, documentKindWords, domains, qualificationKinds } from './import-domains.ts';
import type { Domain, DomainCode } from './import-domains.ts';
import { readSheet } from './import-sheet.ts';
import type { Cell } from './import-sheet.ts';
import { importDigest, loadMapping } from './import-mapping.ts';
import { takeoverState } from './records.ts';

type Index = Awaited<ReturnType<typeof identityIndex>>;
type Found = (code: IssueCode, severity?: Issue['severity']) => void;
type Check = (row: Row, found: Found) => void;

export async function importableDomains(db: Pool | PoolConnection, person: string) {
  const held = new Set((await liveGrants(db, person))
    .filter((grant) => grant.family_id === null && grant.organ_id === null).map((grant) => grant.permission));
  return domains.filter((domain) => held.has(domain.permission));
}

async function query(db: PoolConnection, sql: string, organisation: string) {
  const [rows] = await db.execute<(RowDataPacket & Record<string, string | null>)[]>(sql, [organisation]);
  return rows;
}
const key = (...values: (string | null | undefined)[]) => values.map((value) => nameKey(value ?? '')).join('|');

// Exactly one record must answer to the name, and to the date of birth when the file gives it.
function personOf(index: Index, row: Row, found: Found) {
  const records = index.resembling(row.values.name!, row.values.birthDate || undefined);
  if (records.length === 1) return records[0];
  found(records.length ? 'AMBIGUOUS_PERSON' : 'UNKNOWN_PERSON');
  return undefined;
}

async function accounts(db: PoolConnection, organisation: string) {
  const rows = await query(db, 'SELECT code,kind FROM finance_account WHERE organisation_id=?', organisation);
  return new Map(rows.map((row) => [row.code!, row.kind!]));
}

const checks: Record<DomainCode, (db: PoolConnection, organisation: string, actor: string) => Promise<Check>> = {
  async memberships(db, organisation, actor) {
    const index = await identityIndex(db, organisation);
    const members = new Set((await query(db, `SELECT m.person_id FROM identity_membership m JOIN identity_person p
      ON p.id=m.person_id WHERE p.organisation_id=? AND m.ended_at IS NULL`, organisation)).map((row) => row.person_id));
    const own = await interestSet(db, organisation, actor);
    return (row, found) => {
      const records = index.resembling(row.values.name!, row.values.birthDate || undefined);
      if (records.some((id) => own.has(id))) found('OWN_RECORD');
      else if (records.some((id) => members.has(id))) found('ALREADY_PRESENT');
      else if (records.length > 1) found('AMBIGUOUS_PERSON');
      // One record without membership bears this name: the membership goes to it, once the person importing agrees.
      else if (records.length) found('SIMILAR_PERSON', 'warning');
      const born = row.values.birthDate;
      if (row.values.memberSince && born && !row.values.representative && ageOn(born, civilToday()) < civilMajority) {
        found('REPRESENTATIVE_REQUIRED');
      }
    };
  },
  async sections(db, organisation) {
    const present = new Set((await query(db, `SELECT s.label AS section,g.label AS name,g.season FROM activity_section s
      LEFT JOIN activity_group g ON g.section_id=s.id WHERE s.organisation_id=?`, organisation))
      .flatMap((row) => [key(row.section, '', ''), key(row.section, row.season, row.name)]));
    return (row, found) => {
      const { section, group, season } = row.values;
      if (Boolean(group) !== Boolean(season)) found('GROUP_SEASON');
      if (present.has(key(section, season, group))) found('ALREADY_PRESENT', group ? 'error' : 'warning');
    };
  },
  async grades(db, organisation, actor) {
    const own = await interestSet(db, organisation, actor);
    const index = await identityIndex(db, organisation);
    const present = new Set((await query(db, `SELECT g.person_id,g.discipline,g.grade FROM activity_grade g
      JOIN identity_person p ON p.id=g.person_id WHERE p.organisation_id=? AND g.withdrawn_at IS NULL`, organisation))
      .map((row) => key(row.person_id, row.discipline, row.grade)));
    return (row, found) => {
      const person = personOf(index, row, found);
      if (person && own.has(person)) found('OWN_RECORD');
      if (person && present.has(key(person, row.values.discipline, row.values.grade))) found('ALREADY_PRESENT');
    };
  },
  async assets(db, organisation) {
    const present = new Set((await query(db,
      'SELECT label,category,location FROM asset WHERE organisation_id=? AND withdrawn_on IS NULL', organisation))
      .map((row) => key(row.label, row.category, row.location)));
    return (row, found) => {
      const { label, category, location, quantity, state } = row.values;
      if (!/^[1-9]\d{0,5}$/.test(quantity!)) found('BAD_QUANTITY');
      if (!assetStateWords.has((state ?? '').toLowerCase())) found('UNKNOWN_STATE');
      if (present.has(key(label, category, location))) found('ALREADY_PRESENT');
    };
  },
  async families(db, organisation, actor) {
    const own = await interestSet(db, organisation, actor);
    const index = await identityIndex(db, organisation);
    const linked = new Set((await query(db, `SELECT l.person_id FROM family_link l JOIN identity_person p
      ON p.id=l.person_id WHERE p.organisation_id=? AND l.ended_at IS NULL`, organisation)).map((row) => row.person_id));
    const declared = new Set((await query(db, `SELECT label FROM takeover_record WHERE organisation_id=?
      AND domain='families' AND status<>'rejected'`, organisation)).map((row) => key(row.label)));
    return (row, found) => {
      const person = personOf(index, row, found);
      if (person && own.has(person)) found('OWN_RECORD');
      if (person && linked.has(person) || declared.has(key(row.values.name + ' · ' + row.values.family))) {
        found('ALREADY_PRESENT');
      }
    };
  },
  async debts(db, organisation) {
    const present = new Set((await query(db,
      'SELECT creditor,label,due_on FROM third_party_debt WHERE organisation_id=? AND closed_on IS NULL', organisation))
      .map((row) => key(row.creditor, row.label, row.due_on)));
    return (row, found) => {
      if (present.has(key(row.values.creditor, row.values.label, row.values.dueOn))) found('ALREADY_PRESENT');
    };
  },
  async documents(db, organisation) {
    const present = new Set((await query(db, 'SELECT title,document_date FROM archive_document WHERE organisation_id=?',
      organisation)).map((row) => key(row.title, row.document_date)));
    return (row, found) => {
      if (!documentKindWords.has(row.values.kind!.toLowerCase())) found('UNKNOWN_KIND');
      if (present.has(key(row.values.title, row.values.documentDate))) found('ALREADY_PRESENT');
    };
  },
  async activities(db, organisation) {
    const groups = new Map((await query(db, `SELECT g.id,s.label AS section,g.season,g.label AS grp FROM activity_group g
      JOIN activity_section s ON s.id=g.section_id WHERE s.organisation_id=? AND g.archived_at IS NULL AND s.archived_at IS NULL`, organisation))
      .map((row) => [key(row.section, row.season, row.grp), String(row.id)]));
    const sessions = new Set((await query(db, `SELECT st.group_id,DATE_FORMAT(CONVERT_TZ(st.starts_at,'+00:00','+01:00'),'%Y-%m-%d %H:%i') AS slot
      FROM activity_session st JOIN activity_group g ON g.id=st.group_id
      JOIN activity_section s ON s.id=g.section_id WHERE s.organisation_id=? AND st.cancelled_at IS NULL`, organisation))
      .map((row) => key(row.group_id, row.slot)));
    const clock = /^([01]\d|2[0-3]):[0-5]\d$/;
    return (row, found) => {
      const groupId = groups.get(key(row.values.section, row.values.season, row.values.group));
      if (!groupId) found('UNKNOWN_GROUP');
      const start = row.values.startsAt!;
      const end = row.values.endsAt!;
      if (!clock.test(start) || !clock.test(end) || end <= start) found('BAD_TIME');
      else if (groupId && sessions.has(key(groupId, `${row.values.date} ${start}`))) found('ALREADY_PRESENT');
    };
  },
  async obligations(db, organisation) {
    const present = new Set((await query(db, `SELECT JSON_UNQUOTE(JSON_EXTRACT(title,'$.fr')) AS fr,
      DATE_FORMAT(CONVERT_TZ(due_at,'+00:00','+01:00'),'%Y-%m-%d') AS due_on FROM governance_obligation WHERE organisation_id=?`, organisation))
      .map((row) => key(row.fr, row.due_on)));
    return (row, found) => {
      if (present.has(key(row.values.title, row.values.dueOn))) found('ALREADY_PRESENT');
    };
  },
  async qualifications(db, organisation, actor) {
    const own = await interestSet(db, organisation, actor);
    const index = await identityIndex(db, organisation);
    const present = new Set((await query(db, `SELECT q.person_id,q.kind,q.label FROM activity_qualification q
      JOIN identity_person p ON p.id=q.person_id WHERE p.organisation_id=? AND q.withdrawn_at IS NULL`, organisation))
      .map((row) => key(row.person_id, row.kind, row.label)));
    return (row, found) => {
      const person = personOf(index, row, found);
      const kind = qualificationKinds.get(row.values.kind!.toLowerCase());
      if (!kind) found('UNKNOWN_KIND');
      if (row.values.validUntil && row.values.validUntil < civilToday()) found('EXPIRED');
      if (person && own.has(person)) found('OWN_RECORD');
      if (person && present.has(key(person, kind, row.values.label))) found('ALREADY_PRESENT');
    };
  },
  async receivables(db, organisation, actor) {
    const own = await interestSet(db, organisation, actor, { circle: true });
    const index = await identityIndex(db, organisation);
    const present = new Set((await query(db, `SELECT r.person_id,r.label,r.due_on FROM finance_receivable r
      JOIN identity_person p ON p.id=r.person_id WHERE p.organisation_id=? AND r.cancelled_at IS NULL`, organisation))
      .map((row) => key(row.person_id, row.label, row.due_on)));
    return (row, found) => {
      const person = personOf(index, row, found);
      if (person && own.has(person)) found('OWN_RECORD');
      if (person && present.has(key(person, row.values.label, row.values.dueOn))) found('ALREADY_PRESENT');
    };
  },
  async 'opening-balances'(db, organisation) {
    const chart = await accounts(db, organisation);
    const [opened] = await query(db, `SELECT m.id FROM finance_manual m WHERE m.organisation_id=? AND m.kind='opening'
      AND m.state<>'rejected' LIMIT 1`, organisation);
    return (row, found) => {
      const kind = chart.get(row.values.account!);
      if (opened) found('ALREADY_PRESENT');
      else if (!kind) found('UNKNOWN_ACCOUNT');
      // A debt is taken over one by one, and income or expense never open an exercise.
      else if (kind !== 'bank' && kind !== 'other') found('ACCOUNT_KIND');
      if (Boolean(row.values.debit) === Boolean(row.values.credit)) found('ONE_SIDE');
    };
  },
  async budgets(db, organisation) {
    const chart = await accounts(db, organisation);
    const sections = new Set((await query(db, 'SELECT label FROM activity_section WHERE organisation_id=?', organisation))
      .map((row) => key(row.label)));
    const budgeted = new Set((await query(db, `SELECT a.code,COALESCE(s.label,'') AS section FROM finance_budget b
      JOIN finance_exercise x ON x.id=b.exercise_id JOIN finance_account a ON a.id=b.ledger_id
      LEFT JOIN activity_section s ON s.id=b.section_id
      WHERE x.organisation_id=? AND x.closed_at IS NULL AND b.state IN ('proposed','approved')`, organisation))
      .map((row) => key(row.code, row.section)));
    return (row, found) => {
      const kind = chart.get(row.values.account!);
      if (budgeted.has(key(row.values.account, row.values.section))) found('ALREADY_PRESENT');
      else if (!kind) found('UNKNOWN_ACCOUNT');
      else if (kind !== 'expense') found('ACCOUNT_KIND');
      if (row.values.section && !sections.has(key(row.values.section))) found('UNKNOWN_SECTION');
    };
  },
};

// Total debits and credits of the balances that can be read: an opening must balance.
function totals(domain: Domain, rows: Row[]) {
  if (domain.code !== 'opening-balances') return undefined;
  const sum = (side: 'debit' | 'credit') => rows.reduce(
    (total, row) => total + (/^\d+\.\d\d$/.test(row.values[side]!) ? centimes(row.values[side]!) : 0), 0);
  return { debit: sum('debit'), credit: sum('credit') };
}

// The controls of a file for one person, inside the caller's transaction: the preview and the recording share them.
export async function inspect(
  db: PoolConnection, config: AssociationConfig, session: string | undefined, code: string, cells: Cell[][], mappingId?:string,
) {
  const context = await requireMutationContext(db, config);
  requireFeature(context, 'ED-011');
  const actor = await individualActor(db, session);
  const domain = (await importableDomains(db, actor.personId)).find((entry) => entry.code === code);
  if (!domain) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
  const mapping=await loadMapping(db,context,domain,mappingId);
  const parsed = readRows(domain, cells, civilToday(),mapping?.columns);
  if (!parsed.missing.length && !parsed.rows.length) throw new RequestError(422, 'IMPORT_EMPTY');
  const check = await checks[domain.code](db, context.organisationId, actor.personId);
  const unreadable = new Set(parsed.issues.filter((issue) => issue.severity === 'error').map((issue) => issue.line));
  for (const row of parsed.rows) {
    // A row with a bad value is corrected first: comparing it would only add noise.
    if (unreadable.has(row.line)) continue;
    check(row, (issue, severity = 'error') => parsed.issues.push({ line: row.line, code: issue, severity }));
  }
  const refused = new Set(parsed.issues.filter((issue) => issue.severity === 'error').map((issue) => issue.line));
  parsed.issues.sort((first, second) => first.line - second.line);
  return { context, actor, mapping, report: { domain, ...parsed, ready: parsed.rows.length - refused.size, refused: refused.size,
    totals: totals(domain, parsed.rows) } };
}

// What the recording step needs beside the report: whether the takeover is declared, and the accounts to choose from.
async function recordingChoices(db: PoolConnection, organisation: string) {
  const [accountRows] = await db.execute<(RowDataPacket & { id: string; code: string; label: string; kind: string })[]>(
    "SELECT id,code,label,kind FROM finance_account WHERE organisation_id=? AND kind IN ('receivable','other') ORDER BY code",
    [organisation]);
  return { declared: (await takeoverState(db, organisation)).mode === 'existing', accounts: accountRows };
}

export async function previewImport(
  pool: Pool, config: AssociationConfig, session: string | undefined, code: string, file: Buffer,mappingId?:string,
) {
  const cells = readSheet(file);
  return transaction(pool, async (db) => {
    const { context, report, mapping } = await inspect(db, config, session, code, cells,mappingId);
    return { ...report, ...await recordingChoices(db, context.organisationId),
      digest: importDigest(file,mapping), mapping };
  });
}
export type Preview = Awaited<ReturnType<typeof previewImport>>;
