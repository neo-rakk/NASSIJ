import type { PoolConnection } from 'mysql2/promise';

// Shared recorded retention decision. No policy is inferred from a missing entry.
export async function recordRetention(db: PoolConnection, organisation: string, account: string,
  category: string, reference: string, days?: number) {
  if (days === undefined) {
    await db.execute('DELETE FROM document_retention WHERE organisation_id=? AND category=?',[organisation,category]);
  } else {
    await db.execute(
      `INSERT INTO document_retention (organisation_id,category,days,reference,account_id) VALUES (?,?,?,?,?)
       ON DUPLICATE KEY UPDATE days=VALUES(days),reference=VALUES(reference),account_id=VALUES(account_id),
         recorded_at=UTC_TIMESTAMP(3)`,[organisation,category,days,reference,account]);
  }
}
