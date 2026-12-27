// Shared definitions of offers: declarative fields and pieces, ages and capacity. No code and no HTML is configurable.
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import { requireFeature } from '../identity/context.ts';
import type { Rights } from '../identity/context.ts';
import { ageOn } from '../identity/civil.ts';
import { civilToday } from '../profile.ts';

const code = z.string().regex(/^[a-z][a-z0-9-]{0,39}$/);
const label = z.string().trim().min(1).max(160);
export const fieldList = z.array(z.strictObject({
  code, fr: label, ar: label, type: z.enum(['text', 'date', 'number']), required: z.boolean(),
})).max(15).refine((items) => new Set(items.map((item) => item.code)).size === items.length);
// The category decides which retention rule applies to a piece; none is assumed.
export const documentCategory = z.enum(['identity', 'medical', 'authorization', 'other']);
export const documentList = z.array(z.strictObject({ code, fr: label, ar: label, required: z.boolean(),
  category: documentCategory.default('other') }))
  .max(5).refine((items) => new Set(items.map((item) => item.code)).size === items.length);

export const offerKind = z.enum(['membership', 'activity', 'workshop', 'stage', 'training', 'grade-exam']);
export const registrationFeature = (kind: string) => kind === 'membership' ? 'ED-022' : 'ED-053';

export function requireRegistration(rights: Partial<Rights>, kind: string) {
  requireFeature(rights, registrationFeature(kind));
  if (kind === 'grade-exam') requireFeature(rights, 'ED-030');
}

export type ApplicationState =
  'submitted' | 'needs-info' | 'waitlisted' | 'accepted' | 'confirmed' | 'rejected' | 'withdrawn';
// States that hold a place when an offer has a capacity.
const seated = "('accepted','confirmed')";

export const json = (value: unknown): unknown => typeof value === 'string' ? JSON.parse(value) as unknown : value;
export const isSportsClub = (profile: string) => profile.startsWith('csa-');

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

export type GroupCriteria = {
  id: string; min_age: number | null; max_age: number | null; required_discipline: string | null;
  required_grade: string | null; members_required: number; enrolment_required: number; required_category: string | null;
  required_level: string | null; required_conditions: unknown;
};
export const conditionList = (value: unknown) => z.array(z.string()).parse(json(value) ?? []);
export const ageRefusals = ['BIRTH_DATE_REQUIRED', 'GROUP_AGE_MISMATCH'];

// Every criterion a person does not meet today. An unknown date of birth never satisfies an age criterion, and a
// category, level or condition counts only while a recorded verification of it is valid.
// `enrolled` says the registration being confirmed right now is the one the group asks for.
export async function unmetCriteria(db: PoolConnection, group: GroupCriteria, person: string, enrolled = false) {
  const unmet: string[] = [];
  const found = async (sql: string, values: string[]) => (await db.execute<RowDataPacket[]>(sql, values))[0];
  if (group.min_age !== null || group.max_age !== null) {
    const [known] = await found('SELECT birth_date FROM person_civil WHERE person_id=?', [person]);
    if (!known) unmet.push('BIRTH_DATE_REQUIRED');
    else {
      const age = ageOn(String(known.birth_date), civilToday());
      if (group.min_age !== null && age < group.min_age || group.max_age !== null && age > group.max_age) {
        unmet.push('GROUP_AGE_MISMATCH');
      }
    }
  }
  if (group.members_required && !(await found('SELECT id FROM identity_membership WHERE active_person=?', [person])).length) {
    unmet.push('MEMBERSHIP_REQUIRED');
  }
  if (group.enrolment_required && !enrolled && !(await found(
    `SELECT a.id FROM registration_application a JOIN activity_offer o ON o.id=a.offer_id
     WHERE o.group_id=? AND a.person_id=? AND a.state='confirmed'`, [group.id, person])).length) {
    unmet.push('ENROLMENT_REQUIRED');
  }
  if (group.required_grade && !(await found(
    'SELECT id FROM activity_grade WHERE person_id=? AND discipline=? AND grade=? AND withdrawn_at IS NULL',
    [person, group.required_discipline!, group.required_grade])).length) unmet.push('GROUP_GRADE_REQUIRED');
  const proven = async (kind: string, label: string) => (await found(
    `SELECT id FROM activity_qualification WHERE person_id=? AND kind=? AND label=? AND withdrawn_at IS NULL
     AND (valid_until IS NULL OR valid_until>=?)`, [person, kind, label, civilToday()])).length > 0;
  if (group.required_category && !await proven('category', group.required_category)) unmet.push('GROUP_CATEGORY_REQUIRED');
  if (group.required_level && !await proven('level', group.required_level)) unmet.push('GROUP_LEVEL_REQUIRED');
  for (const condition of conditionList(group.required_conditions)) {
    if (!await proven('condition', condition)) {
      unmet.push('GROUP_CONDITION_REQUIRED');
      break;
    }
  }
  return unmet;
}
