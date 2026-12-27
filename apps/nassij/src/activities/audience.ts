import { createHash, timingSafeEqual } from 'node:crypto';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import { civilToday } from '../profile.ts';

export const campaignAudience = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('external') }),
  z.strictObject({ kind: z.literal('invited'), code: z.string().regex(/^[A-Za-z0-9_-]{16,80}$/) }),
  z.strictObject({ kind: z.literal('section'), id: z.uuid() }),
  z.strictObject({ kind: z.literal('group'), id: z.uuid() }),
  z.strictObject({ kind: z.literal('category'), label: z.string().trim().min(1).max(160) }),
]);
type Audience = z.infer<typeof campaignAudience>;
export type AudienceRow = { audience_kind: Audience['kind'] | null; audience_value: string | null };
const digest = (code: string) => createHash('sha256').update(code).digest();

export async function storedAudience(db: PoolConnection, organisation: string, audience?: Audience) {
  if (!audience || audience.kind === 'external') return null;
  if (audience.kind === 'invited') return digest(audience.code).toString('hex');
  if (audience.kind === 'category') return audience.label;
  const [rows] = await db.execute<RowDataPacket[]>(audience.kind === 'section'
    ? 'SELECT id FROM activity_section WHERE id=? AND organisation_id=? AND archived_at IS NULL'
    : `SELECT g.id FROM activity_group g JOIN activity_section s ON s.id=g.section_id
       WHERE g.id=? AND s.organisation_id=? AND g.archived_at IS NULL AND s.archived_at IS NULL`,
  [audience.id, organisation]);
  if (!rows.length) throw new RequestError(404, 'NOT_FOUND');
  return audience.id;
}

export function checkInvitation(audience: AudienceRow, code: string) {
  if (audience.audience_kind !== 'invited') return;
  const expected = Buffer.from(audience.audience_value ?? '', 'hex');
  const provided = digest(code);
  if (expected.length !== provided.length || !timingSafeEqual(expected, provided)) {
    throw new RequestError(404, 'OFFER_CLOSED');
  }
}

export async function checkCampaignPerson(db: PoolConnection, audience: AudienceRow, person?: string) {
  const kind = audience.audience_kind;
  if (!kind || kind === 'invited') return;
  if (!person && kind === 'external') return;
  const denied = () => new RequestError(409, 'CAMPAIGN_AUDIENCE_MISMATCH');
  if (!person) throw denied();
  if (kind === 'external') {
    const [members] = await db.execute<RowDataPacket[]>(
      'SELECT id FROM identity_membership WHERE active_person=?', [person]);
    if (members.length) throw denied();
    return;
  }
  const [eligible] = kind === 'category'
    ? await db.execute<RowDataPacket[]>(`SELECT id FROM activity_qualification WHERE person_id=? AND kind='category'
      AND label=? AND withdrawn_at IS NULL AND (valid_until IS NULL OR valid_until>=?)`, [person, audience.audience_value, civilToday()])
    : await db.execute<RowDataPacket[]>(`SELECT a.id FROM activity_assignment a JOIN activity_group g ON g.id=a.group_id
      JOIN activity_section s ON s.id=g.section_id WHERE a.person_id=? AND a.role='member' AND a.ended_at IS NULL
      AND g.archived_at IS NULL AND s.archived_at IS NULL AND ${kind === 'group' ? 'g' : 's'}.id=?`, [person, audience.audience_value]);
  if (!eligible.length) throw denied();
}
