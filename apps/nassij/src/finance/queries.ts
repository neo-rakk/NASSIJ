import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import type { AssociationConfig } from '../config.ts';
import { installedEdition, requireFeature } from '../identity/context.ts';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import { individualActor, liveGrants } from '../identity/access.ts';
import { authorisedFamilyMembers } from '../identity/representation.ts';
import { civilToday } from '../profile.ts';
import { isSportsClub } from '../activities/rules.ts';
import { fundBalance, receivableColumns } from './balances.ts';
import { membershipDue } from './fees.ts';
import { receivableKinds } from './kinds.ts';

type Row = RowDataPacket & Record<string, string | number | null>;
const rows = async (db: PoolConnection, sql: string, values: string[] = []) => (await db.execute<Row[]>(sql, values))[0];
const receivables = `SELECT r.id,r.person_id,r.kind,r.label,r.amount,r.credited,r.due_on,r.cancelled_at,r.amount_state,p.name,
  ${receivableColumns} FROM finance_receivable r JOIN identity_person p ON p.id=r.person_id`;

// What the books no longer match: nothing is corrected automatically, a person decides.
async function alerts(db: PoolConnection, org: string[]) {
  const released = await rows(db,
    `SELECT a.applicant_name AS name,a.state,r.label FROM finance_receivable r
     JOIN registration_application a ON a.id=r.application_id JOIN identity_person p ON p.id=r.person_id
     WHERE p.organisation_id=? AND r.cancelled_at IS NULL AND r.amount>r.credited AND a.state IN ('rejected','withdrawn')`, org);
  const unsettled = await rows(db,
    `SELECT * FROM (SELECT a.applicant_name AS name,a.state,r.label,${receivableColumns} FROM finance_receivable r
     JOIN registration_application a ON a.id=r.application_id JOIN identity_person p ON p.id=r.person_id
     WHERE p.organisation_id=? AND r.cancelled_at IS NULL AND a.state='confirmed') confirmed WHERE paid<due`, org);
  // A settlement reversed or raised again after the decision: the membership or the place stays, a person decides.
  const lapsed = await rows(db,
    `SELECT * FROM (SELECT p.name,'member' AS state,r.label,r.required_now,${receivableColumns} FROM identity_membership m
     JOIN finance_receivable r ON r.id=m.receivable_id JOIN identity_person p ON p.id=r.person_id
     WHERE p.organisation_id=? AND m.ended_at IS NULL) held WHERE paid<LEAST(due,COALESCE(required_now,due))`, org);
  // Places given in a charged group before the rule, or without a confirmed file for it.
  const unpaid = await rows(db,
    `SELECT p.name,'assigned' AS state,g.label FROM activity_assignment a JOIN activity_group g ON g.id=a.group_id
     JOIN identity_person p ON p.id=a.person_id WHERE p.organisation_id=? AND a.ended_at IS NULL AND a.role='member'
     AND EXISTS (SELECT 1 FROM activity_offer o WHERE o.group_id=g.id AND o.fee_required AND o.state<>'draft')
     AND NOT EXISTS (SELECT 1 FROM registration_application f JOIN activity_offer o ON o.id=f.offer_id
       WHERE o.group_id=g.id AND f.person_id=a.person_id AND f.state='confirmed')`, org);
  return [...released, ...unsettled, ...lapsed, ...unpaid];
}

// Accepted files awaiting their debt: the fee becomes exigible here.
async function toInvoice(db: PoolConnection, org: string[], owed: boolean) {
  return rows(db,
    `SELECT a.id,a.applicant_name AS name,o.title_fr,o.title_ar FROM registration_application a
     JOIN activity_offer o ON o.id=a.offer_id WHERE o.organisation_id=? AND a.state='accepted'
     AND (o.fee_required${owed ? " OR o.kind='membership'" : ''})
     AND NOT EXISTS (SELECT 1 FROM finance_receivable r WHERE r.application_id=a.id AND r.cancelled_at IS NULL)
     ORDER BY a.submitted_at LIMIT 200`, org);
}

// Named one by one: finance.stats must never open a receipt or a statement (D-085).
const detailRights = ['finance.read', 'finance.record', 'finance.approve'];

export async function financeWorkspace(pool: Pool, session: string | undefined) {
  return transaction(pool, async (db) => {
    const actor = await individualActor(db, session);
    const grants = await liveGrants(db, actor.personId);
    const holds = (permission: string) => grants.some((grant) => grant.permission === permission &&
      grant.family_id === null && grant.organ_id === null);
    const rights = { record: holds('finance.record'), approve: holds('finance.approve') };
    if (!rights.record && !rights.approve && !holds('finance.read')) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    const [organisation] = await rows(db, 'SELECT id,profile_code FROM organisation');
    const org = [String(organisation!.id)];
    const accounts = await rows(db, 'SELECT id,code,label,kind FROM finance_account WHERE organisation_id=? ORDER BY code', org);
    const exercises = await rows(db,
      'SELECT id,starts_on,ends_on,closed_at FROM finance_exercise WHERE organisation_id=? ORDER BY starts_on DESC', org);
    const funds = await rows(db, 'SELECT id,label,restriction_text FROM finance_fund WHERE organisation_id=? ORDER BY label', org);
    const funding = await rows(db,
      `SELECT g.id,g.kind,g.origin,g.purpose,g.amount,g.decided_on,g.report_due_on,g.reported_on,g.reference,
         g.report_reference,f.label AS fund FROM finance_funding g LEFT JOIN finance_fund f ON f.id=g.fund_id
       WHERE g.organisation_id=? ORDER BY g.reported_on IS NOT NULL,g.report_due_on IS NULL,g.report_due_on,g.decided_on
       LIMIT 200`, org);
    const balances: Row[] = [];
    for (const fund of funds) {
      const balance: string | number | null = await fundBalance(db, String(fund.id));
      balances.push(Object.assign(fund, { balance: Number(balance) }));
    }
    const sections = await rows(db,
      'SELECT id,label FROM activity_section WHERE organisation_id=? AND archived_at IS NULL ORDER BY label', org);
    const persons = rights.record
      ? await rows(db, 'SELECT id,name AS label FROM identity_person WHERE organisation_id=? ORDER BY name LIMIT 1000', org) : [];
    const tariffs = await rows(db,
      `SELECT t.id,t.kind,t.amount,t.state,t.participant_rate,o.title_fr,o.title_ar FROM finance_tariff t
       LEFT JOIN activity_offer o ON o.id=t.offer_id WHERE t.organisation_id=? AND t.state IN ('proposed','approved')
       ORDER BY t.state='proposed' DESC,t.kind LIMIT 200`, org);
    const offers = rights.record ? await rows(db,
      "SELECT id,title_fr AS label FROM activity_offer WHERE organisation_id=? AND state<>'closed' ORDER BY title_fr LIMIT 200", org) : [];
    const debts = await rows(db, receivables + ' WHERE p.organisation_id=? ORDER BY r.cancelled_at IS NOT NULL,r.due_on LIMIT 500', org);
    const payments = await rows(db,
      `SELECT id,payer,method,external_reference,amount,received_on,state FROM finance_payment WHERE organisation_id=?
       ORDER BY state='declared' DESC,received_on DESC LIMIT 200`, org);
    // One declared settlement per statement line may be proposed; several means a person has to look.
    const statement = await rows(db,
      `SELECT s.operated_on,s.amount,s.bank_reference,s.label,a.code,
         COUNT(p.id) AS matches,MIN(p.id) AS payment_id,MIN(p.state) AS state,MIN(p.payer) AS payer,
         (SELECT COUNT(*) FROM finance_payment o WHERE o.bank_id=s.bank_id AND o.external_reference=s.bank_reference
           AND o.state IN ('declared','reconciled')) AS same_reference
       FROM finance_statement_line s JOIN finance_account a ON a.id=s.bank_id
       LEFT JOIN finance_payment p ON p.bank_id=s.bank_id AND p.external_reference=s.bank_reference AND p.amount=s.amount
         AND p.state IN ('declared','reconciled')
       WHERE s.organisation_id=? GROUP BY s.id,s.operated_on,s.amount,s.bank_reference,s.label,a.code
       ORDER BY s.operated_on DESC,s.id LIMIT 200`, org);
    const expenses = await rows(db,
      `SELECT id,label,payee,amount,state,proof_reference FROM finance_expense WHERE organisation_id=?
       ORDER BY FIELD(state,'requested','approved','paid','rejected','reversed'),label LIMIT 200`, org);
    const trial = await rows(db,
      `SELECT l.code,l.label,SUM(n.debit) AS debit,SUM(n.credit) AS credit FROM finance_line n
       JOIN finance_account l ON l.id=n.ledger_id WHERE l.organisation_id=? GROUP BY l.id,l.code,l.label ORDER BY l.code`, org);
    const analytic = await rows(db,
      `SELECT s.label,SUM(IF(l.kind='revenue',CAST(n.credit AS SIGNED)-CAST(n.debit AS SIGNED),0)) AS revenue,
         SUM(IF(l.kind='expense',CAST(n.debit AS SIGNED)-CAST(n.credit AS SIGNED),0)) AS expense
       FROM finance_line n JOIN finance_account l ON l.id=n.ledger_id JOIN activity_section s ON s.id=n.section_id
       WHERE s.organisation_id=? GROUP BY s.id,s.label ORDER BY s.label`, org);
    const journal = await rows(db,
      `SELECT e.id,e.number,e.journal,e.entry_date,e.label,e.reference,e.reverses_id,
         (EXISTS (SELECT 1 FROM finance_manual m WHERE m.entry_id=e.id) OR
          EXISTS (SELECT 1 FROM finance_fund_transfer t WHERE t.entry_id=e.id)) AS manual,
         (SELECT SUM(debit) FROM finance_line n WHERE n.entry_id=e.id) AS total
       FROM finance_entry e JOIN finance_exercise x ON x.id=e.exercise_id WHERE x.organisation_id=?
       ORDER BY e.entry_date DESC,e.number DESC LIMIT 200`, org);
    const manual = await rows(db,
      `SELECT id,kind,entry_date,label,justification,proof_reference,statement_reference,state FROM finance_manual
       WHERE organisation_id=? ORDER BY state='requested' DESC,entry_date DESC LIMIT 100`, org);
    const covers = await rows(db,
      `SELECT t.id,t.amount,t.reason,t.state,f.label FROM finance_fund_transfer t JOIN finance_fund f ON f.id=t.fund_id
       WHERE f.organisation_id=? ORDER BY t.state='requested' DESC LIMIT 100`, org);
    const budgets = await rows(db,
      `SELECT b.id,b.amount,b.state,l.code,l.label,s.label AS section,x.starts_on,x.ends_on,
         (SELECT COALESCE(SUM(e.amount),0) FROM finance_expense e WHERE e.expense_id=b.ledger_id AND e.section_id<=>b.section_id
           AND e.state='approved') AS engaged,
         (SELECT COALESCE(SUM(e.amount),0) FROM finance_expense e JOIN finance_entry n ON n.id=e.entry_id
           WHERE e.expense_id=b.ledger_id AND e.section_id<=>b.section_id AND e.state='paid'
           AND n.entry_date BETWEEN x.starts_on AND x.ends_on) AS spent
       FROM finance_budget b JOIN finance_exercise x ON x.id=b.exercise_id JOIN finance_account l ON l.id=b.ledger_id
       LEFT JOIN activity_section s ON s.id=b.section_id WHERE x.organisation_id=? AND b.state IN ('proposed','approved')
       ORDER BY x.starts_on DESC,l.code LIMIT 200`, org);
    const results = await rows(db,
      `SELECT x.starts_on,x.ends_on,
         SUM(IF(l.kind='revenue',CAST(n.credit AS SIGNED)-CAST(n.debit AS SIGNED),0)) AS revenue,
         SUM(IF(l.kind='expense',CAST(n.debit AS SIGNED)-CAST(n.credit AS SIGNED),0)) AS expense
       FROM finance_exercise x JOIN finance_entry e ON e.exercise_id=x.id JOIN finance_line n ON n.entry_id=e.id
       JOIN finance_account l ON l.id=n.ledger_id WHERE x.organisation_id=? GROUP BY x.id,x.starts_on,x.ends_on
       ORDER BY x.starts_on DESC`, org);
    const installments = await rows(db,
      `SELECT i.receivable_id,i.plan_id,i.position,i.due_on,i.amount,i.covered_before FROM finance_installment i
       JOIN finance_receivable r ON r.id=i.receivable_id JOIN identity_person p ON p.id=r.person_id
       WHERE p.organisation_id=? ORDER BY i.created_at DESC,i.plan_id,i.position LIMIT 2000`, org);
    const reminderRules = await rows(db,
      'SELECT id,min_days_late,kind,repeat_days,max_reminders,mail,note FROM finance_reminder_rule WHERE organisation_id=? AND stopped_at IS NULL ORDER BY created_at,id', org);
    const documents = await rows(db,
      'SELECT id,subject_id,size FROM finance_document WHERE organisation_id=? ORDER BY uploaded_at', org);
    const followups = await rows(db,
      `SELECT f.receivable_id,f.kind,f.note,f.recorded_at FROM finance_followup f
       JOIN finance_receivable r ON r.id=f.receivable_id JOIN identity_person p ON p.id=r.person_id
       WHERE p.organisation_id=? ORDER BY f.recorded_at DESC LIMIT 500`, org);
    return { rights, club: isSportsClub(String(organisation!.profile_code)), today: civilToday(), accounts, exercises, funds: balances, funding, sections, persons, debts, payments, statement,
      expenses, trial, analytic, journal, manual, covers, budgets, results, installments, reminderRules, documents, followups, tariffs, offers,
      alerts: await alerts(db, org),
      invoicing: await toInvoice(db, org,
        await membershipDue(db, { organisationId: org[0]!, profile: String(organisation!.profile_code) })) };
  });
}

// Each person sees their own debts, and those of the people they may pay for or consult.
async function visiblePersons(db: PoolConnection, agent: string) {
  const members = await authorisedFamilyMembers(db, agent);
  const [payable] = await db.execute<(RowDataPacket & { person_id: string })[]>(
    `SELECT a.person_id FROM family_authority a JOIN family_link l ON l.active_person=a.person_id AND l.family_id=a.family_id
     WHERE a.agent_id=? AND a.kind='pay' AND a.starts_at<=UTC_TIMESTAMP(3)
     AND a.ends_at>UTC_TIMESTAMP(3) AND a.revoked_at IS NULL`, [agent]);
  return new Set([agent, ...members.filter((person) => person.canConsult || person.canRepresent).map((person) => person.id),
    ...payable.map((row) => row.person_id)]);
}

export async function myAccount(pool: Pool, session: string | undefined) {
  return transaction(pool, async (db) => {
    const actor = await individualActor(db, session);
    const people = [];
    for (const person of await visiblePersons(db, actor.personId)) {
      const [found] = await rows(db, 'SELECT id,name FROM identity_person WHERE id=?', [person]);
      people.push({ id: person, name: String(found!.name),
        debts: await rows(db, receivables + ' WHERE r.person_id=? AND r.cancelled_at IS NULL ORDER BY r.due_on', [person]),
        receipts: await rows(db,
          `SELECT DISTINCT p.id,p.received_on,p.state FROM finance_payment p LEFT JOIN finance_allocation a ON a.payment_id=p.id
           LEFT JOIN finance_receivable r ON r.id=a.receivable_id WHERE (r.person_id=? OR (p.payer_person_id=? AND ?=?)) AND p.state IN ('reconciled','reversed')
           ORDER BY p.received_on`, [person, actor.personId, person, actor.personId]) });
    }
    return people;
  });
}

// A receipt exists only for money actually reconciled. Others than finance staff see only the lines of their own people.
export async function receipt(pool: Pool, session: string | undefined, payment: string) {
  return transaction(pool, async (db) => {
    const actor = await individualActor(db, session);
    const staff = (await liveGrants(db, actor.personId)).some((grant) => detailRights.includes(grant.permission) &&
      grant.family_id === null && grant.organ_id === null);
    const [found] = await rows(db,
      `SELECT p.payer,p.payer_person_id,p.method,p.external_reference,CAST(p.amount AS CHAR) AS amount,p.received_on,p.state,n.number,x.starts_on,i.legal_name
       FROM finance_payment p JOIN finance_entry n ON n.id=p.entry_id JOIN finance_exercise x ON x.id=n.exercise_id
       JOIN administrative_identity i ON i.organisation_id=p.organisation_id
       WHERE p.id=? AND p.state IN ('reconciled','reversed')`, [payment]);
    if (!found) throw new RequestError(404, 'NOT_FOUND');
    const lines = await rows(db,
      `SELECT CAST(a.amount AS CHAR) AS amount,r.person_id,r.label,p.name FROM finance_allocation a JOIN finance_receivable r ON r.id=a.receivable_id
       JOIN identity_person p ON p.id=r.person_id WHERE a.payment_id=? ORDER BY p.name`, [payment]);
    const visible = staff || found.payer_person_id === actor.personId ? undefined : await visiblePersons(db, actor.personId);
    const shown = visible ? lines.filter((line) => visible.has(String(line.person_id))) : lines;
    if (visible && !shown.length) throw new RequestError(404, 'NOT_FOUND');
    const total = shown.length ? shown.reduce((sum, line) => sum + BigInt(String(line.amount)), 0n) : BigInt(String(found.amount));
    // A grouped receipt may concern other beneficiaries; neither the full total nor the third-party payment reference
    // is part of this scoped copy. Staff and the explicitly identified payer keep the complete accounting document.
    return { ...found, ...(visible ? { payer: null, payer_person_id: null, external_reference: null, amount: String(total) } : {}),
      scoped: Boolean(visible), lines: shown, total };
  });
}

// Working statements of one exercise, read from the entries only. Class = first digit of the account code.
export async function statements(pool: Pool, session: string | undefined, exercise: string) {
  return transaction(pool, async (db) => {
    const actor = await individualActor(db, session);
    if (!(await liveGrants(db, actor.personId)).some((grant) => detailRights.includes(grant.permission) &&
      grant.family_id === null && grant.organ_id === null)) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    const [period] = await rows(db,
      `SELECT x.id,x.starts_on,x.ends_on,x.closed_at,o.id AS organisation_id,o.profile_code FROM finance_exercise x
       JOIN organisation o ON o.id=x.organisation_id WHERE x.id=?`, [exercise]);
    if (!period) throw new RequestError(404, 'NOT_FOUND');
    const lines = await rows(db,
      `SELECT l.code,l.label,e.number,e.entry_date,e.journal,e.label AS title,e.reference,n.debit,n.credit
       FROM finance_line n JOIN finance_entry e ON e.id=n.entry_id JOIN finance_account l ON l.id=n.ledger_id
       WHERE e.exercise_id=? ORDER BY l.code,e.entry_date,e.number,n.position LIMIT 20000`, [exercise]);
    const balance = await rows(db,
      `SELECT l.code,l.label,SUM(n.debit) AS debit,SUM(n.credit) AS credit FROM finance_line n
       JOIN finance_entry e ON e.id=n.entry_id JOIN finance_account l ON l.id=n.ledger_id
       WHERE e.exercise_id=? GROUP BY l.id,l.code,l.label ORDER BY l.code`, [exercise]);
    // Arrears are today's, whatever the exercise: what is owed does not end with it.
    const arrears = await rows(db,
      `SELECT * FROM (SELECT p.name,r.label,r.due_on,${receivableColumns},
         (SELECT COUNT(*) FROM finance_followup f WHERE f.receivable_id=r.id AND f.kind='reminder') AS reminders
       FROM finance_receivable r JOIN identity_person p ON p.id=r.person_id
       WHERE p.organisation_id=? AND r.cancelled_at IS NULL) owed WHERE paid<due AND due_on<? ORDER BY name,due_on`,
      [String(period.organisation_id), civilToday()]);
    // The same posted lines read three ways: each reading adds up to the one result of the organisation.
    const breakdown = (key: string, name: string, arabic: string, join: string) => rows(db,
      `SELECT ${name} AS label,${arabic} AS label_ar,
         SUM(IF(l.kind='revenue',CAST(n.credit AS SIGNED)-CAST(n.debit AS SIGNED),0)) AS revenue,
         SUM(IF(l.kind='expense',CAST(n.debit AS SIGNED)-CAST(n.credit AS SIGNED),0)) AS expense
       FROM finance_line n JOIN finance_entry e ON e.id=n.entry_id JOIN finance_account l ON l.id=n.ledger_id ${join}
       WHERE e.exercise_id=? AND l.kind IN ('revenue','expense') GROUP BY ${key},${name},${arabic} ORDER BY ${name} IS NULL,${name}`,
      [exercise]);
    const analytic = {
      section: await breakdown('s.id', 's.label', 's.label', 'LEFT JOIN activity_section s ON s.id=n.section_id'),
      activity: await breakdown('o.id', 'o.title_fr', 'o.title_ar', 'LEFT JOIN activity_offer o ON o.id=e.offer_id'),
      funding: await breakdown('f.id', 'f.label', 'f.label', 'LEFT JOIN finance_fund f ON f.id=n.fund_id'),
    };
    return { period, lines, balance, arrears, analytic, today: civilToday(), club: isSportsClub(String(period.profile_code)) };
  });
}


export const recoveryKinds = ['all', ...receivableKinds] as const;
export const recoveryAges = ['all', 'current', '1-30', '31-60', '61-90', '91+'] as const;
export type RecoveryFilter = { kind: typeof recoveryKinds[number]; age: typeof recoveryAges[number]; page: number };
const recoveryPageSize = 100;

// The intervals are display categories, not statutory deadlines or sanctions.
// The declared amounts remain separate from the reconciled amounts; no notice is sent.
export async function recoveryPortfolio(pool: Pool, config: AssociationConfig, session: string | undefined, filter: RecoveryFilter) {
  return transaction(pool, async (db) => {
    const actor = await individualActor(db, session);
    if (!(await liveGrants(db, actor.personId)).some((grant) => detailRights.includes(grant.permission) &&
      grant.family_id === null && grant.organ_id === null)) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    requireFeature((await installedEdition(db, config)).rights ?? {}, 'ED-038');
    const [organisation] = await rows(db, 'SELECT id FROM organisation');
    const today = civilToday();
    const input = [today, String(organisation!.id), filter.kind, filter.kind];
    const portfolio = `WITH recovery_source AS (
      SELECT r.id,r.person_id,r.kind,r.label,r.due_on,r.amount_state,p.name,
        DATEDIFF(?,r.due_on) AS days, ${receivableColumns}
      FROM finance_receivable r JOIN identity_person p ON p.id=r.person_id
      WHERE p.organisation_id=? AND r.cancelled_at IS NULL AND (?='all' OR r.kind=?)
    ), outstanding AS (
      SELECT *,CAST(due AS SIGNED)-CAST(paid AS SIGNED) AS balance,
        CASE WHEN days<=0 THEN 'current' WHEN days<=30 THEN '1-30' WHEN days<=60 THEN '31-60'
          WHEN days<=90 THEN '61-90' ELSE '91+' END AS bucket
      FROM recovery_source WHERE paid<due
    )`;
    const [groups] = await db.execute<Row[]>(portfolio +
      ' SELECT bucket,COUNT(*) AS count,CAST(SUM(balance) AS CHAR) AS balance,CAST(SUM(pending) AS CHAR) AS pending' +
      ' FROM outstanding GROUP BY bucket', input);
    const total = groups.filter((group) => filter.age === 'all' || group.bucket === filter.age)
      .reduce((sum, group) => sum + Number(group.count), 0);
    const [items] = await db.execute<Row[]>(portfolio +
      ` SELECT o.*, (SELECT COUNT(*) FROM finance_followup f WHERE f.receivable_id=o.id AND f.kind='reminder') AS reminders
        FROM outstanding o WHERE (?='all' OR o.bucket=?) ORDER BY o.due_on,o.id LIMIT ? OFFSET ?`,
      [...input, filter.age, filter.age, recoveryPageSize, (filter.page - 1) * recoveryPageSize]);
    return { today, filter, groups, items, total, pageSize: recoveryPageSize };
  });
}
