// The public agenda draws on the business records themselves: dates, places and cancellations are read from
// them at each visit, never copied. Only the title, text and pictures are written for the public.
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';

const videoHosts = ['www.youtube.com', 'youtube.com', 'youtu.be', 'vimeo.com'];
const optional = (max: number) => z.string().trim().max(max).optional();
const id = z.uuid();
export const listingCommands = [
  z.strictObject({ action: z.literal('listing.save'), sourceId: id, kind: z.enum(['session', 'campaign']),
    titleFr: optional(160), titleAr: optional(160), summaryFr: optional(600), summaryAr: optional(600),
    audience: z.enum(['public', 'members']).default('public'), publishAt: z.iso.datetime().optional(), mediaId: id.optional(),
    // A link only: no video is ever uploaded or embedded.
    videoUrl: z.url().max(300).refine((url) => url.startsWith('https://') && videoHosts.includes(new URL(url).hostname)).optional(),
    featured: z.boolean().default(false), postponed: z.boolean().default(false) }),
  z.strictObject({ action: z.literal('listing.remove'), sourceId: id }),
] as const;

export type Listing = RowDataPacket & {
  source_id: string; kind: 'session' | 'campaign'; title_fr: string; title_ar: string | null;
  summary_fr: string | null; summary_ar: string | null; audience: 'public' | 'members'; publish_at: string;
  media_id: string | null; video_url: string | null; featured: number; postponed: number;
  starts_at: string; ends_at: string; place_fr: string | null; place_ar: string | null;
  cancelled: number; full: number; open: number;
};

// A campaign has civil days; its end is the last second of its last day in Algiers (UTC+1).
const records = `SELECT l.*,
  COALESCE(s.starts_at, CAST(p.starts_on AS DATETIME)) AS starts_at,
  COALESCE(s.ends_at, DATE_ADD(CAST(p.ends_on AS DATETIME), INTERVAL 82799 SECOND)) AS ends_at,
  COALESCE(s.place, p.venue_fr) AS place_fr, p.venue_ar AS place_ar,
  (s.cancelled_at IS NOT NULL OR p.cancelled_at IS NOT NULL) AS cancelled,
  (o.capacity IS NOT NULL AND (SELECT COUNT(*) FROM registration_application r
     WHERE r.offer_id=o.id AND r.state IN ('accepted','confirmed'))>=o.capacity) AS full,
  (o.state='published' AND CURDATE() BETWEEN o.opens_on AND o.closes_on) AS open
  FROM site_listing l
  LEFT JOIN activity_session s ON l.kind='session' AND s.id=l.source_id
  LEFT JOIN ticket_policy p ON l.kind='campaign' AND p.offer_id=l.source_id
  LEFT JOIN activity_offer o ON o.id=p.offer_id`;
const visible = `l.publish_at<=UTC_TIMESTAMP(3) AND (l.audience='public' OR ?)`;

export async function upcomingListings(pool: Pool, member: boolean, limit: number) {
  const [rows] = await pool.query<Listing[]>(
    `SELECT * FROM (${records} WHERE ${visible}) shown WHERE ends_at>=UTC_TIMESTAMP(3) ORDER BY starts_at,source_id LIMIT ?`,
    [member, limit]);
  return rows;
}

// The address stays the same while the record is listed, also once it is over.
export async function readListing(pool: Pool, member: boolean, sourceId: string, preview = false) {
  const [rows] = await pool.execute<Listing[]>(records + ' WHERE l.source_id=?' + (preview ? '' : ' AND ' + visible),
    preview ? [sourceId] : [sourceId, member]);
  if (!rows[0]) throw new RequestError(404, 'NOT_FOUND');
  return rows[0];
}

export type Source = RowDataPacket & {
  id: string; kind: 'session' | 'campaign'; label: string; title_fr: string; title_ar: string; starts_at: string; listed: number;
};

// What could be shown: sessions to come and dated campaigns that are not over.
export async function listingSources(db: Pool | PoolConnection, organisation: string) {
  const [rows] = await db.execute<Source[]>(
    `SELECT * FROM (
       (SELECT s.id,'session' AS kind,CONCAT(a.label,' · ',g.label,' · ',s.place) AS label,
          a.label AS title_fr,a.label AS title_ar,s.starts_at,
          EXISTS(SELECT 1 FROM site_listing l WHERE l.source_id=s.id) AS listed
        FROM activity_session s JOIN activity_group g ON g.id=s.group_id JOIN activity_section a ON a.id=g.section_id
        WHERE a.organisation_id=? AND s.ends_at>=UTC_TIMESTAMP(3) ORDER BY s.starts_at LIMIT 60)
       UNION ALL
       (SELECT o.id,'campaign',o.title_fr,o.title_fr,o.title_ar,CAST(p.starts_on AS DATETIME),
          EXISTS(SELECT 1 FROM site_listing l WHERE l.source_id=o.id)
        FROM ticket_policy p JOIN activity_offer o ON o.id=p.offer_id
        WHERE o.organisation_id=? AND o.state<>'draft' AND p.ends_on>=CURDATE() ORDER BY p.starts_on LIMIT 60)
     ) sources ORDER BY starts_at,id`, [organisation, organisation]);
  return rows;
}

export async function listingExists(db: PoolConnection, organisation: string, kind: 'session' | 'campaign', sourceId: string) {
  const [rows] = await db.execute<RowDataPacket[]>(kind === 'session'
    ? `SELECT s.id FROM activity_session s JOIN activity_group g ON g.id=s.group_id
        JOIN activity_section a ON a.id=g.section_id WHERE s.id=? AND a.organisation_id=?`
    : `SELECT o.id FROM ticket_policy p JOIN activity_offer o ON o.id=p.offer_id
        WHERE o.id=? AND o.organisation_id=? AND o.state<>'draft'`, [sourceId, organisation]);
  return rows.length > 0;
}
