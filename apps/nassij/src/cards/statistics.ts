import type { Pool, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { individualActor, requireGrant, sqlTime } from '../identity/access.ts';
import { installedEdition, hasFeature } from '../identity/context.ts';

const filters = z.strictObject({
  days: z.enum(['7', '30', '90']).default('7'),
  point: z.union([z.uuid(), z.literal('')]).optional(),
  zone: z.string().trim().max(120).optional(),
  lang: z.enum(['fr', 'ar']).optional(),
});
type Count = { allowed: number; refused: number };
const empty = (): Count => ({ allowed: 0, refused: 0 });
function add(count: Count, allowed: number, refused: number) {
  count.allowed += allowed;
  count.refused += refused;
}

// Counts of decisions, not of individuals or physical entrances. No identifier leaves this read model.
export async function accessStatistics(pool: Pool, config: AssociationConfig, session: string | undefined, input: unknown) {
  const actor = await individualActor(pool, session);
  await requireGrant(pool, actor.personId, 'cards.access.manage');
  const { rights } = await installedEdition(pool, config);
  if (!hasFeature(rights, 'ED-025')) throw new RequestError(409, 'PRO_FEATURE_REQUIRED');
  const parsed = filters.safeParse(input);
  if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
  const retention = config.cardAccessRetentionDays ?? (config.mode === 'recette' ? 30 : undefined);
  if (!retention) throw new RequestError(409, 'CARD_ACCESS_POLICY_REQUIRED');
  const { point, zone } = parsed.data;
  const requestedDays = Number(parsed.data.days);
  const effectiveDays = Math.min(requestedDays, retention);
  const end = new Date();
  const start = new Date(end.getTime() - effectiveDays * 86_400_000);
  const [choices] = await pool.execute<(RowDataPacket & { id: string; label: string; zone: string })[]>(
    `SELECT p.id,p.label,p.zone FROM card_access_point p JOIN organisation o ON o.id=p.organisation_id
      WHERE o.installation_id=? ORDER BY p.zone,p.label,p.id LIMIT 201`, [config.installationId]);
  if (point) {
    const [matching] = await pool.execute<RowDataPacket[]>(
      `SELECT p.id FROM card_access_point p JOIN organisation o ON o.id=p.organisation_id
        WHERE o.installation_id=? AND p.id=?`, [config.installationId, point]);
    if (!matching.length) throw new RequestError(404, 'NOT_FOUND');
  }
  const [rows] = await pool.execute<(RowDataPacket & {
    local_day: string; local_hour: number; reason: string; allowed: string | number; refused: string | number;
  })[]>(`SELECT DATE_FORMAT(d.occurred_at + INTERVAL 1 HOUR,'%Y-%m-%d') AS local_day,
      HOUR(d.occurred_at + INTERVAL 1 HOUR) AS local_hour,d.reason,
      SUM(d.allowed) AS allowed,SUM(NOT d.allowed) AS refused
    FROM card_access_decision d JOIN card_access_point p ON p.id=d.point_id
      JOIN organisation o ON o.id=p.organisation_id
    WHERE o.installation_id=? AND d.occurred_at>=? AND d.occurred_at<?
      AND (?='' OR p.id=?) AND (?='' OR p.zone=?)
    GROUP BY local_day,local_hour,d.reason ORDER BY local_day,local_hour,d.reason`,
  [config.installationId, sqlTime(start.toISOString()), sqlTime(end.toISOString()), point ?? '', point ?? '', zone ?? '', zone ?? '']);
  const total = empty();
  const daily = new Map<string, Count>();
  const hourly = Array.from({ length: 24 }, empty);
  const reasons = new Map<string, number>();
  const known = new Set(['point-closed', 'invalid-card', 'outside-hours', 'not-eligible']);
  for (const row of rows) {
    const allowed = Number(row.allowed), refused = Number(row.refused);
    add(total, allowed, refused);
    const day = daily.get(row.local_day) ?? empty();
    add(day, allowed, refused);
    daily.set(row.local_day, day);
    add(hourly[row.local_hour]!, allowed, refused);
    if (refused) {
      const reason = known.has(row.reason) ? row.reason : 'other';
      reasons.set(reason, (reasons.get(reason) ?? 0) + refused);
    }
  }
  return {
    requestedDays, effectiveDays, from: start.toISOString(), to: end.toISOString(),
    point: point ?? '', zone: zone ?? '', total,
    daily: [...daily].map(([day, count]) => ({ day, ...count })),
    hourly: hourly.map((count, hour) => ({ hour, ...count })),
    reasons: [...reasons].map(([reason, count]) => ({ reason, count })),
    points: choices.slice(0, 200).map(({ id, label, zone }) => ({ id, label, zone })),
    pointListLimited: choices.length > 200,
  };
}
