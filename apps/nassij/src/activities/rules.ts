// Shared definitions of offers: declarative fields and pieces, ages and capacity. No code and no HTML is configurable.
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';

const code = z.string().regex(/^[a-z][a-z0-9-]{0,39}$/);
const label = z.string().trim().min(1).max(160);
export const fieldList = z.array(z.strictObject({
  code, fr: label, ar: label, type: z.enum(['text', 'date', 'number']), required: z.boolean(),
})).max(15).refine((items) => new Set(items.map((item) => item.code)).size === items.length);
export const documentList = z.array(z.strictObject({ code, fr: label, ar: label, required: z.boolean() }))
  .max(5).refine((items) => new Set(items.map((item) => item.code)).size === items.length);

export const offerKind = z.enum(['membership', 'activity', 'workshop', 'stage', 'training', 'grade-exam']);
export type ApplicationState =
  'submitted' | 'needs-info' | 'waitlisted' | 'accepted' | 'confirmed' | 'rejected' | 'withdrawn';
// States that hold a place when an offer has a capacity.
const seated = "('accepted','confirmed')";

export const json = (value: unknown): unknown => typeof value === 'string' ? JSON.parse(value) as unknown : value;
export const isSportsClub = (profile: string) => profile.startsWith('csa-');

export function ageOn(birthDate: string, day: string) {
  const age = Number(day.slice(0, 4)) - Number(birthDate.slice(0, 4));
  return day.slice(5) < birthDate.slice(5) ? age - 1 : age;
}

export function assertAge(birthDate: string, day: string, min: number | null, max: number | null, refusal: string) {
  const age = ageOn(birthDate, day);
  if (min !== null && age < min || max !== null && age > max) throw new RequestError(409, refusal);
}

export async function seatsTaken(db: PoolConnection, offer: string) {
  const [rows] = await db.execute<(RowDataPacket & { total: number })[]>(
    'SELECT COUNT(*) AS total FROM registration_application WHERE offer_id=? AND state IN ' + seated, [offer],
  );
  return Number(rows[0]!.total);
}
