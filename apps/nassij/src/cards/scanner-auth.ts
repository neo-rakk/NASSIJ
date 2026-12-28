import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { hasFeature, requireFeature } from '../identity/context.ts';
import type { Rights } from '../identity/context.ts';
import { requireSession } from '../session.ts';

export const scannerKind = z.enum(['access','session','event']);
export type ScannerKind = z.infer<typeof scannerKind>;
export type ScannerPeriod = { valid_from: string | null; valid_until: string | null };
// Half-open UTC intervals, evaluated by the database on each authorised use.
export const currentPeriod = (alias: 's' | 'x') =>
  `(${alias}.valid_from IS NULL OR ${alias}.valid_from<=UTC_TIMESTAMP(3)) AND (${alias}.valid_until IS NULL OR ${alias}.valid_until>UTC_TIMESTAMP(3))`;
export type Scanner = RowDataPacket & ScannerPeriod & {
  account_id: string; primary_slot: number | null; revoked_at: string | null; identification_enabled: number;
};
export async function activeScanner(db: PoolConnection | Pool, config: AssociationConfig, session: string | undefined, rights: Rights | undefined) {
  const account = await requireSession(db, session);
  if (account.role !== 'scanner') throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
  if (!hasFeature(rights, 'ED-024')) throw new RequestError(409, 'LICENCE_MUTATIONS_UNAVAILABLE');
  const [rows] = await db.execute<Scanner[]>(
    `SELECT s.account_id,s.primary_slot,s.revoked_at,s.identification_enabled,s.valid_from,s.valid_until FROM scanner_account s JOIN organisation o ON o.id=s.organisation_id
      WHERE s.account_id=? AND o.installation_id=? AND s.revoked_at IS NULL AND ${currentPeriod('s')}`, [account.id, config.installationId]);
  const scanner = rows[0];
  if (!scanner) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
  if (rights?.edition !== 'pro' && scanner.primary_slot !== 1) throw new RequestError(409, 'SCAN_ACCOUNT_LIMIT');
  return scanner;
}


export async function authorizeScannerScope(db: PoolConnection, config: AssociationConfig, session: string | undefined,
  rights: Rights, kind: ScannerKind, target: string) {
  const scanner = await activeScanner(db, config, session, rights);
  requireFeature(rights, 'ED-025');
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT x.target_id FROM scanner_scope x WHERE x.account_id=? AND x.kind=? AND x.target_id=? AND x.revoked_at IS NULL AND ${currentPeriod('x')}`,
    [scanner.account_id,kind,target]);
  if (!rows.length) throw new RequestError(403,'IDENTITY_ACCESS_DENIED');
  return scanner;
}
