// Figures shown on the dashboard. Each block is computed from the records of the business engines and only
// for a person who already holds the organisation-wide right to read them: a figure never widens access.
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { fundBalance, receivableColumns } from '../finance/balances.ts';
import { civilToday } from '../profile.ts';

type Row = RowDataPacket & Record<string, string | number | null>;
const rows = async (db: PoolConnection, sql: string, values: string[]) => (await db.execute<Row[]>(sql, values))[0];
const number = (value: unknown) => Number(value ?? 0);
const daysBefore = (date: string, days: number) => new Date(Date.parse(date) - days * 86_400_000).toISOString().slice(0, 10);

// Amounts are in centimes. Cash is what the entries say, not what was declared.
export async function financeIndicators(db: PoolConnection, organisation: string) {
  const [cash] = await rows(db,
    `SELECT SUM(CAST(n.debit AS SIGNED)-CAST(n.credit AS SIGNED)) AS total FROM finance_line n
     JOIN finance_account l ON l.id=n.ledger_id WHERE l.organisation_id=? AND l.kind='bank'`, [organisation]);
  const [year] = await rows(db,
    `SELECT COUNT(DISTINCT x.id) AS open,
       SUM(IF(l.kind='revenue',CAST(n.credit AS SIGNED)-CAST(n.debit AS SIGNED),0)) AS revenue,
       SUM(IF(l.kind='expense',CAST(n.debit AS SIGNED)-CAST(n.credit AS SIGNED),0)) AS expense
     FROM finance_exercise x LEFT JOIN finance_entry e ON e.exercise_id=x.id LEFT JOIN finance_line n ON n.entry_id=e.id
     LEFT JOIN finance_account l ON l.id=n.ledger_id WHERE x.organisation_id=? AND ? BETWEEN x.starts_on AND x.ends_on`,
    [organisation, civilToday()]);
  const [owed] = await rows(db,
    `SELECT SUM(due) AS due,SUM(paid) AS paid,SUM(GREATEST(due-paid,0)) AS outstanding,
       SUM(IF(due_on<?,GREATEST(due-paid,0),0)) AS overdue,SUM(due_on<? AND paid<due) AS overdue_count
     FROM (SELECT r.due_on,${receivableColumns} FROM finance_receivable r JOIN identity_person p ON p.id=r.person_id
       WHERE p.organisation_id=? AND r.cancelled_at IS NULL) owed`, [civilToday(), civilToday(), organisation]);
  const [declared] = await rows(db,
    "SELECT COUNT(*) AS count,SUM(amount) AS amount FROM finance_payment WHERE organisation_id=? AND state='declared'",
    [organisation]);
  const states = await rows(db,
    "SELECT state,COUNT(*) AS count,SUM(amount) AS amount FROM finance_expense WHERE organisation_id=? AND state IN ('requested','approved') GROUP BY state",
    [organisation]);
  const expenses = (state: string) => {
    const found = states.find((row) => row.state === state);
    return { count: number(found?.count), amount: number(found?.amount) };
  };
  const funds = [];
  for (const fund of await rows(db, 'SELECT id,label FROM finance_fund WHERE organisation_id=? ORDER BY label', [organisation])) {
    funds.push({ label: String(fund.label), balance: await fundBalance(db, String(fund.id)) });
  }
  return {
    cash: number(cash?.total),
    // Without an exercise covering today there is no figure, which is not the same as zero.
    exercise: number(year?.open) ? { revenue: number(year?.revenue), expense: number(year?.expense) } : undefined,
    receivables: { due: number(owed?.due), paid: number(owed?.paid), outstanding: number(owed?.outstanding),
      overdue: number(owed?.overdue), overdueCount: number(owed?.overdue_count) },
    toReconcile: { count: number(declared?.count), amount: number(declared?.amount) },
    toApprove: expenses('requested'),
    toPay: expenses('approved'),
    funds,
  };
}

export async function membershipIndicators(db: PoolConnection, organisation: string) {
  const [members] = await rows(db,
    `SELECT SUM(m.ended_at IS NULL AND m.effective_from<=UTC_TIMESTAMP(3)) AS active,
       SUM(m.effective_from>? AND m.effective_from<=UTC_TIMESTAMP(3)) AS joined,
       SUM(m.ended_at>?) AS ended
     FROM identity_membership m JOIN identity_person p ON p.id=m.person_id WHERE p.organisation_id=?`,
    [daysBefore(civilToday(), 30), daysBefore(civilToday(), 30), organisation]);
  return { active: number(members?.active), joined: number(members?.joined), ended: number(members?.ended) };
}

// Family changes waiting for a decision or for its application, and identity numbers in dispute.
export async function pendingFamilyRequests(db: PoolConnection, organisation: string) {
  const [found] = await rows(db,
    `SELECT COUNT(*) AS total FROM family_request f JOIN identity_person p ON p.id=f.person_id
     WHERE p.organisation_id=? AND f.state IN ('submitted','approved')`, [organisation]);
  return number(found?.total);
}

export async function contestedIdentities(db: PoolConnection, organisation: string) {
  const [found] = await rows(db,
    `SELECT COUNT(*) AS total FROM identity_nin n JOIN identity_person p ON p.id=n.person_id
     WHERE p.organisation_id=? AND n.state='contested'`, [organisation]);
  return number(found?.total);
}

// One line per section: headcount, groups, places and roll-call attendance over the last 30 days.
export async function sectionIndicators(db: PoolConnection, organisation: string) {
  const found = await rows(db,
    `SELECT s.id,s.label,
       (SELECT COUNT(*) FROM activity_group g WHERE g.section_id=s.id AND g.archived_at IS NULL) AS group_count,
       (SELECT COUNT(DISTINCT a.person_id) FROM activity_assignment a JOIN activity_group g ON g.id=a.group_id
         WHERE g.section_id=s.id AND g.archived_at IS NULL AND a.role='member' AND a.ended_at IS NULL) AS members,
       (SELECT SUM(g.capacity) FROM activity_group g WHERE g.section_id=s.id AND g.archived_at IS NULL) AS capacity,
       (SELECT COUNT(*) FROM activity_attendance t JOIN activity_session x ON x.id=t.session_id
         JOIN activity_group g ON g.id=x.group_id WHERE g.section_id=s.id AND x.cancelled_at IS NULL
         AND x.starts_at>UTC_TIMESTAMP(3)-INTERVAL 30 DAY) AS marked,
       (SELECT COUNT(*) FROM activity_attendance t JOIN activity_session x ON x.id=t.session_id
         JOIN activity_group g ON g.id=x.group_id WHERE g.section_id=s.id AND x.cancelled_at IS NULL
         AND x.starts_at>UTC_TIMESTAMP(3)-INTERVAL 30 DAY AND t.status='present') AS present
     FROM activity_section s WHERE s.organisation_id=? AND s.archived_at IS NULL ORDER BY s.label`, [organisation]);
  return found.map((row) => ({
    id: String(row.id), label: String(row.label), groups: number(row.group_count), members: number(row.members),
    capacity: row.capacity === null ? undefined : number(row.capacity),
    attendance: number(row.marked) ? Math.round(number(row.present) * 100 / number(row.marked)) : undefined,
  }));
}
