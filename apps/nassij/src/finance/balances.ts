// What is owed and what is available are always computed from the records, never stored.
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';

const shares = (state: string) => `COALESCE((SELECT SUM(a.amount) FROM finance_allocation a JOIN finance_payment p
  ON p.id=a.payment_id WHERE a.receivable_id=r.id AND p.state='${state}'),0)`;
const refunded = `COALESCE((SELECT SUM(e.amount) FROM finance_expense e WHERE e.receivable_id=r.id AND e.state='paid'),0)`;
// Columns over a finance_receivable aliased r. Only reconciled money counts as received.
export const receivableColumns = `r.amount-r.credited AS due,${shares('reconciled')}-${refunded} AS paid,
  ${shares('declared')} AS pending`;

async function sum(db: PoolConnection, sql: string, values: string[]) {
  const [rows] = await db.execute<(RowDataPacket & { total: string | null })[]>(sql, values);
  return Number(rows[0]!.total ?? 0);
}

export async function receivableBalance(db: PoolConnection, receivable: string) {
  const [rows] = await db.execute<(RowDataPacket & { due: string; paid: string; pending: string })[]>(
    `SELECT ${receivableColumns} FROM finance_receivable r WHERE r.id=?`, [receivable]);
  return { due: Number(rows[0]!.due), paid: Number(rows[0]!.paid), pending: Number(rows[0]!.pending) };
}

// A restricted fund only pays out what it has effectively received. Negative means a deficit to regularise.
export async function fundBalance(db: PoolConnection, fund: string) {
  const received = await sum(db,
    "SELECT SUM(amount) AS total FROM finance_payment WHERE fund_id=? AND state='reconciled'", [fund]);
  const covered = await sum(db,
    `SELECT SUM(t.amount) AS total FROM finance_fund_transfer t WHERE t.fund_id=? AND t.state='posted'
     AND NOT EXISTS (SELECT 1 FROM finance_entry e WHERE e.reverses_id=t.entry_id)`, [fund]);
  const spent = await sum(db,
    "SELECT SUM(amount) AS total FROM finance_expense WHERE fund_id=? AND state='paid'", [fund]);
  return received + covered - spent;
}

// A deficit blocks every new commitment on the fund until it is regularised.
export async function fundInDeficit(db: PoolConnection, fund: string) {
  return await fundBalance(db, fund) < 0;
}
