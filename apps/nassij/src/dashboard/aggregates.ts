// Figures for a person who may follow the organisation without reading anyone's record (D-085). A value that rests on
// fewer than five people is withheld (null), and so is everything it could be subtracted from.
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { receivableColumns } from '../finance/balances.ts';
import { civilToday } from '../profile.ts';
import { financeIndicators, membershipIndicators, sectionIndicators } from './indicators.ts';

const threshold = 5;
const small = (...counts: unknown[]) => counts.some((count) => Number(count ?? 0) > 0 && Number(count) < threshold);
const unless = <T>(hidden: boolean, value: T) => hidden ? null : value;

type Row = RowDataPacket & Record<string, string | number | null>;
const rows = async (db: PoolConnection, sql: string, values: string[]) => (await db.execute<Row[]>(sql, values))[0];

export async function membershipAggregates(db: PoolConnection, organisation: string) {
  const full = await membershipIndicators(db, organisation);
  return { active: unless(small(full.active), full.active), joined: unless(small(full.joined), full.joined),
    ended: unless(small(full.ended), full.ended) };
}

export async function financeAggregates(db: PoolConnection, organisation: string) {
  const full = await financeIndicators(db, organisation);
  const today = civilToday();
  // Every subset of debtors that one of the figures, or a difference between two of them, describes.
  const [debtors] = await rows(db,
    `SELECT COUNT(DISTINCT person_id) AS every,COUNT(DISTINCT IF(paid>0,person_id,NULL)) AS paying,
       COUNT(DISTINCT IF(paid<due,person_id,NULL)) AS owing,
       COUNT(DISTINCT IF(paid<due AND due_on<?,person_id,NULL)) AS late,
       COUNT(DISTINCT IF(paid<due AND due_on>=?,person_id,NULL)) AS waiting
     FROM (SELECT r.person_id,r.due_on,${receivableColumns} FROM finance_receivable r
       JOIN identity_person p ON p.id=r.person_id WHERE p.organisation_id=? AND r.cancelled_at IS NULL) owed`,
    [today, today, organisation]);
  const owedHidden = small(debtors?.every, debtors?.paying, debtors?.owing, debtors?.late, debtors?.waiting);
  // Balances and yearly totals describe whoever paid in or was paid out.
  const [parties] = await rows(db,
    `SELECT (SELECT COUNT(DISTINCT payer) FROM finance_payment WHERE organisation_id=? AND state='reconciled') AS payers,
       (SELECT COUNT(DISTINCT p.payer) FROM finance_payment p JOIN finance_exercise x ON x.organisation_id=p.organisation_id
         AND ? BETWEEN x.starts_on AND x.ends_on WHERE p.organisation_id=? AND p.state='reconciled'
         AND p.received_on BETWEEN x.starts_on AND x.ends_on) AS year_payers,
       (SELECT COUNT(DISTINCT payee) FROM finance_expense WHERE organisation_id=? AND state='paid') AS payees,
       (SELECT COUNT(DISTINCT payer) FROM finance_payment WHERE organisation_id=? AND state='declared') AS declared,
       (SELECT COUNT(DISTINCT payee) FROM finance_expense WHERE organisation_id=? AND state='requested') AS requested,
       (SELECT COUNT(DISTINCT payee) FROM finance_expense WHERE organisation_id=? AND state='approved') AS approved`,
    [organisation, today, organisation, organisation, organisation, organisation, organisation]);
  const booksHidden = small(parties?.payers, parties?.year_payers, parties?.payees);
  const funds = [];
  const shares = await rows(db,
    `SELECT f.label,COUNT(DISTINCT p.payer) AS payers FROM finance_fund f LEFT JOIN finance_payment p
       ON p.fund_id=f.id AND p.state='reconciled' WHERE f.organisation_id=? GROUP BY f.id,f.label`, [organisation]);
  for (const fund of full.funds) {
    // Two funds may carry the same label: any small one hides both.
    const few = shares.some((row) => row.label === fund.label && small(row.payers));
    funds.push({ label: fund.label, balance: unless(booksHidden || few, fund.balance) });
  }
  const queue = (count: unknown, value: { count: number; amount: number }) =>
    ({ count: unless(small(count), value.count), amount: unless(small(count), value.amount) });
  return {
    cash: unless(booksHidden, full.cash),
    exercise: full.exercise && { revenue: unless(booksHidden, full.exercise.revenue),
      expense: unless(booksHidden, full.exercise.expense) },
    receivables: { due: unless(owedHidden, full.receivables.due), paid: unless(owedHidden, full.receivables.paid),
      outstanding: unless(owedHidden, full.receivables.outstanding), overdue: unless(owedHidden, full.receivables.overdue),
      overdueCount: unless(owedHidden, full.receivables.overdueCount) },
    toReconcile: queue(parties?.declared, full.toReconcile),
    toApprove: queue(parties?.requested, full.toApprove),
    toPay: queue(parties?.approved, full.toPay),
    funds,
  };
}

export async function sectionAggregates(db: PoolConnection, organisation: string) {
  const marked = await rows(db,
    `SELECT g.section_id,COUNT(DISTINCT t.person_id) AS people FROM activity_attendance t
     JOIN activity_session x ON x.id=t.session_id JOIN activity_group g ON g.id=x.group_id
     JOIN activity_section s ON s.id=g.section_id WHERE s.organisation_id=? AND x.cancelled_at IS NULL
     AND x.starts_at>UTC_TIMESTAMP(3)-INTERVAL 30 DAY GROUP BY g.section_id`, [organisation]);
  return (await sectionIndicators(db, organisation)).map((section) => ({ ...section,
    members: unless(small(section.members), section.members),
    attendance: unless(small(marked.find((row) => row.section_id === section.id)?.people), section.attendance) }));
}
