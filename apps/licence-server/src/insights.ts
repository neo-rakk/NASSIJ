// Read-only figures of the two dashboards, all computed from the commercial register. Nothing here comes from an
// installation's own data, which this server never receives.
import type { Pool, RowDataPacket } from 'mysql2/promise';

type Count = RowDataPacket & Record<string, string | number | null>;
const number = (value: unknown) => Number(value ?? 0);

async function figures(pool: Pool) {
  const [licences] = await pool.query<Count[]>(
    `SELECT COALESCE(SUM(revoked_at IS NULL AND suspended_at IS NOT NULL),0) AS suspended,
       COALESCE(SUM(revoked_at IS NULL AND suspended_at IS NULL AND (valid_until IS NULL OR valid_until>UTC_TIMESTAMP(3))),0) AS active,
       COALESCE(SUM(revoked_at IS NULL AND valid_until<=UTC_TIMESTAMP(3)),0) AS expired,
       COALESCE(SUM(revoked_at IS NOT NULL),0) AS revoked,
       COALESCE(SUM(revoked_at IS NULL AND valid_until>UTC_TIMESTAMP(3)
         AND valid_until<=UTC_TIMESTAMP(3)+INTERVAL 60 DAY),0) AS renewals FROM title`);
  const [totals] = await pool.query<Count[]>(
    `SELECT (SELECT COUNT(*) FROM customer) AS organisations,
       (SELECT COUNT(*) FROM activation WHERE state='active') AS activations,
       (SELECT COUNT(*) FROM purchase_order WHERE state='pending-payment') AS pending,
       (SELECT COUNT(*) FROM purchase_order WHERE state='pending-review') AS reviews,
       (SELECT COUNT(*) FROM support_request WHERE state='open') AS support`);
  // Settled paid orders of the last twelve months, at the price each order recorded.
  const [sales] = await pool.query<Count[]>(
    `SELECT DATE_FORMAT(fulfilled_at,'%Y-%m') AS month,COUNT(*) AS orders,SUM(price_dzd) AS amount FROM purchase_order
     WHERE state='fulfilled' AND price_dzd>0 AND payment_method IS NOT NULL
       AND fulfilled_at>UTC_TIMESTAMP(3)-INTERVAL 12 MONTH
     GROUP BY month ORDER BY month`);
  const licence = licences[0]!;
  const total = totals[0]!;
  return {
    organisations: number(total.organisations), activations: number(total.activations), pending: number(total.pending), reviews: number(total.reviews),
    support: number(total.support), active: number(licence.active), expired: number(licence.expired),
    revoked: number(licence.revoked), suspended: number(licence.suspended), renewals: number(licence.renewals),
    sales: sales.map((row) => ({ month: String(row.month), orders: number(row.orders), amount: number(row.amount) })),
  };
}

// Facts that deserve a look. Failed sign-ins are kept as digests, so only their number is known.
async function alerts(pool: Pool) {
  const [rows] = await pool.query<Count[]>(
    `SELECT (SELECT COUNT(*) FROM sign_in_failure WHERE failed_at>UTC_TIMESTAMP(3)-INTERVAL 1 DAY) AS signIns,
       (SELECT COUNT(*) FROM activation WHERE state='active' AND lease_until<UTC_TIMESTAMP(3)) AS silent,
       (SELECT COUNT(*) FROM commerce_event WHERE action='activation.forced-release'
         AND occurred_at>UTC_TIMESTAMP(3)-INTERVAL 30 DAY) AS forced`);
  const row = rows[0]!;
  return { signIns: number(row.signIns), silent: number(row.silent), forced: number(row.forced) };
}

const pageSize = 50;
// One row more than a page tells whether another page follows.
const slice = (page: number) => ' LIMIT ' + (pageSize + 1) + ' OFFSET ' + (Math.max(1, Math.trunc(page)) - 1) * pageSize;

export async function organisationList(pool: Pool, page: number) {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT c.id,c.organisation_name,c.nature,c.email,c.created_at,c.registration_number,c.registration_authority,
     c.official_name_fr,c.official_name_ar,c.registration_revision,
     (SELECT sc.nature FROM confirmed_sport_club sc WHERE sc.customer_id=c.id AND sc.cleared_at IS NULL
       ORDER BY sc.confirmed_at DESC LIMIT 1) AS confirmed_nature,
     COUNT(t.id) AS licences FROM customer c LEFT JOIN title t ON t.customer_id=c.id
     GROUP BY c.id ORDER BY c.created_at DESC,c.id` + slice(page));
  return { rows: rows.slice(0, pageSize), more: rows.length > pageSize };
}

// The journal of what changed the register: who, what, when.
export async function journalList(pool: Pool, page: number) {
  const [rows] = await pool.query<RowDataPacket[]>(
    'SELECT occurred_at,actor,action FROM commerce_event ORDER BY id DESC' + slice(page));
  return { rows: rows.slice(0, pageSize), more: rows.length > pageSize };
}

export const publisherFigures = async (pool: Pool) => ({ ...await figures(pool), ...await alerts(pool) });

export async function activationList(pool: Pool) {
  const [activations] = await pool.query<RowDataPacket[]>(
    `SELECT a.domain,a.state,a.lease_until,a.activated_at,a.released_at,a.release_confirmed_at,c.organisation_name
     FROM activation a JOIN title t ON t.id=a.title_id JOIN customer c ON c.id=t.customer_id
     WHERE a.state<>'pending' ORDER BY a.activated_at DESC LIMIT 100`);
  return activations;
}

// Releases and transfers of the customer's own domains, most recent first.
export async function customerTransfers(pool: Pool, customer: string) {
  const [rows] = await pool.execute<RowDataPacket[]>(
    `SELECT a.domain,a.released_at,a.release_confirmed_at,a.release_reason FROM activation a
     JOIN title t ON t.id=a.title_id WHERE t.customer_id=? AND a.released_at IS NOT NULL ORDER BY a.released_at DESC LIMIT 50`,
    [customer]);
  return rows;
}
