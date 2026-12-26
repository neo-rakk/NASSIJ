// N2-15 — what rests on a mandate that was never verified waits for a human look before it is relied on again.
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';

export type DependencyType = 'office' | 'resolution' | 'act' | 'family-transition';

export async function assertReviewed(db: PoolConnection, type: DependencyType, subject: string) {
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT office_id FROM governance_dependency WHERE subject_type=? AND subject_id=?
     AND (finding IS NULL OR finding='contested') LIMIT 1`, [type, subject],
  );
  if (rows.length) throw new RequestError(409, 'DEPENDENCY_REVIEW_REQUIRED');
}
