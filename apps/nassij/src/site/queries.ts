// What visitors, members and editors read. A visitor only ever reaches published, dated, public content.
import type { Pool, RowDataPacket } from 'mysql2/promise';
import type { AssociationConfig } from '../config.ts';
import { publicOffers } from '../activities/queries.ts';
import { requireSession } from '../session.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import { listingSources, readListing, upcomingListings } from './agenda.ts';
import type { Listing } from './agenda.ts';
import { blockList, blocksFrom } from './blocks.ts';
import { siteRights } from './commands.ts';
import { siteSettings } from './content.ts';

export type PostRow = RowDataPacket & {
  id: string; title_fr: string; title_ar: string | null; summary_fr: string | null; summary_ar: string | null;
  body_fr: string; body_ar: string | null; category: string | null; audience: 'public' | 'members';
  media_id: string | null; pinned: number; state: string; publish_at: string | null;
  event_starts_at: string | null; event_ends_at: string | null; place_fr: string | null; place_ar: string | null;
};
export type PageRow = RowDataPacket & {
  id: string; slug: string; title_fr: string; title_ar: string | null; body_fr: string; body_ar: string | null;
  position: number; in_menu: number; state: string;
};
export type SectionRow = RowDataPacket & {
  id: string; label: string; discipline: string | null; summary_fr: string | null; summary_ar: string | null; visible: number | null;
};
export type MediaRow = RowDataPacket & {
  id: string; mime: string; alt_fr: string; alt_ar: string | null; size: number; consent_reference: string;
};

export async function currentSettings(pool: Pool) {
  const [rows] = await pool.query<(RowDataPacket & { settings: unknown; legal_name: string; organisation_id: string; accent: string | null })[]>(
    `SELECT s.settings,a.legal_name,a.organisation_id,c.accent FROM administrative_identity a
       JOIN organisation_configuration c ON c.organisation_id=a.organisation_id
       LEFT JOIN site_setting s ON s.organisation_id=a.organisation_id AND s.version=
         (SELECT MAX(version) FROM site_setting WHERE organisation_id=a.organisation_id)`);
  const row = rows[0];
  if (!row) return undefined;
  const stored = typeof row.settings === 'string' ? JSON.parse(row.settings) as unknown : row.settings;
  const settings = siteSettings.parse(stored ?? {});
  return { name: row.legal_name, organisationId: row.organisation_id, settings, accent: settings.accent ?? row.accent ?? '' };
}
export type Site = NonNullable<Awaited<ReturnType<typeof currentSettings>>>;

// The public pages exist only once someone entitled to it has switched them on.
export async function publishedSite(pool: Pool) {
  const site = await currentSettings(pool);
  if (!site?.settings.enabled) throw new RequestError(404, 'NOT_FOUND');
  return site;
}

export async function viewer(pool: Pool, token: string | undefined) {
  const anonymous = { signedIn: false, member: false };
  if (!token) return anonymous;
  let account;
  try {
    account = await requireSession(pool, token);
  } catch (error) {
    if (error instanceof RequestError && error.status === 401) return anonymous;
    throw error;
  }
  const [rows] = await pool.execute<RowDataPacket[]>(
    `SELECT m.id FROM account_person p JOIN identity_membership m ON m.person_id=p.person_id
     WHERE p.account_id=? AND m.effective_from<=UTC_TIMESTAMP(3) AND (m.ended_at IS NULL OR m.ended_at>UTC_TIMESTAMP(3))`,
    [account.id]);
  return { signedIn: true, member: rows.length > 0 };
}
export type Viewer = Awaited<ReturnType<typeof viewer>>;

const visiblePost = `state='published' AND publish_at<=UTC_TIMESTAMP(3) AND (audience='public' OR ?)`;

export async function visiblePosts(pool: Pool, reader: Viewer, limit: number, offset = 0) {
  const [rows] = await pool.query<PostRow[]>(
    `SELECT * FROM site_post WHERE ${visiblePost} ORDER BY pinned DESC,publish_at DESC,id LIMIT ? OFFSET ?`,
    [reader.member, limit, offset]);
  return rows;
}

export type AgendaEntry = {
  href: string; title_fr: string; title_ar: string | null; place_fr: string | null; place_ar: string | null;
  starts: string; allDay: boolean; featured: boolean; state: 'cancelled' | 'postponed' | 'full' | 'ended' | undefined;
};
export const eventEntry = (post: PostRow): AgendaEntry => ({ href: '/site/news/' + post.id, title_fr: post.title_fr, title_ar: post.title_ar,
  place_fr: post.place_fr, place_ar: post.place_ar, starts: post.event_starts_at!, allDay: false, featured: false, state: undefined });
export const listingState = (listing: Listing): AgendaEntry['state'] => listing.cancelled ? 'cancelled'
  : Date.parse(listing.ends_at.replace(' ', 'T') + 'Z') < Date.now() ? 'ended'
    : listing.postponed ? 'postponed' : listing.full ? 'full' : undefined;

// Announced events and listed records that have not ended: those put forward first, then the soonest.
export async function upcomingEvents(pool: Pool, reader: Viewer, limit: number): Promise<AgendaEntry[]> {
  const [posts] = await pool.query<PostRow[]>(
    `SELECT * FROM site_post WHERE ${visiblePost} AND COALESCE(event_ends_at,event_starts_at)>=UTC_TIMESTAMP(3)
     ORDER BY event_starts_at,id LIMIT ?`, [reader.member, limit]);
  const listings = await upcomingListings(pool, reader.member, limit);
  const entries: AgendaEntry[] = [
    ...posts.map(eventEntry),
    ...listings.map((listing) => ({ href: '/site/agenda/' + listing.source_id, title_fr: listing.title_fr,
      title_ar: listing.title_ar, place_fr: listing.place_fr, place_ar: listing.place_ar, starts: listing.starts_at,
      allDay: listing.kind === 'campaign', featured: Boolean(listing.featured), state: listingState(listing) })),
  ];
  return entries.sort((a, b) => a.starts.localeCompare(b.starts) || a.href.localeCompare(b.href)).slice(0, limit);
}

export async function readPost(pool: Pool, reader: Viewer, id: string) {
  const [rows] = await pool.query<PostRow[]>(`SELECT * FROM site_post WHERE id=? AND ${visiblePost}`, [id, reader.member]);
  if (!rows[0]) throw new RequestError(404, 'NOT_FOUND');
  return rows[0];
}

export async function menuPages(pool: Pool) {
  const [rows] = await pool.query<PageRow[]>(
    "SELECT slug,title_fr,title_ar FROM site_page WHERE state='published' AND in_menu ORDER BY position,title_fr LIMIT 20");
  return rows;
}

export async function publishedPage(pool: Pool, slug: string) {
  const [rows] = await pool.execute<PageRow[]>("SELECT * FROM site_page WHERE slug=? AND state='published'", [slug]);
  if (!rows[0]) throw new RequestError(404, 'NOT_FOUND');
  return rows[0];
}

export async function landing(pool: Pool, config: AssociationConfig, reader: Viewer) {
  const [sections] = await pool.query<SectionRow[]>(
    `SELECT a.id,a.label,a.discipline,s.summary_fr,s.summary_ar FROM activity_section a JOIN site_section s ON s.section_id=a.id
     WHERE s.visible AND a.archived_at IS NULL ORDER BY a.label LIMIT 50`);
  const [pictures] = await pool.query<MediaRow[]>('SELECT id,mime,size,alt_fr,alt_ar FROM site_media WHERE removed_at IS NULL');
  return { captions: new Map(pictures.map((picture) => [picture.id, picture])), posts: await visiblePosts(pool, reader, 4), events: await upcomingEvents(pool, reader, 4), sections, offers: await publicOffers(pool, config) };
}

// An image is served only where the reader may see the content that shows it.
export async function mediaFile(pool: Pool, reader: Viewer, token: string | undefined, id: string, small = false) {
  const site = await currentSettings(pool);
  const [rows] = await pool.execute<(RowDataPacket & { mime: string; content: Buffer })[]>(
    (small ? 'SELECT mime,COALESCE(thumbnail,content) AS content' : 'SELECT mime,content') +
      ' FROM site_media WHERE id=? AND removed_at IS NULL', [id]);
  const file = rows[0];
  if (!site || !file) throw new RequestError(404, 'NOT_FOUND');
  if (site.settings.enabled) {
    if ([site.settings.logoId, site.settings.logoArId, site.settings.heroId].includes(id) ||
      site.settings.blocks?.some((block) => !block.hidden && (block.mediaId === id || block.images?.includes(id) ||
        block.files?.includes(id) || block.items?.some((entry) => entry.mediaId === id)))) return file;
    const [posts] = await pool.query<RowDataPacket[]>(
      `SELECT id FROM site_post WHERE media_id=? AND ${visiblePost} LIMIT 1`, [id, reader.member]);
    if (posts.length) return file;
    const [listed] = await pool.query<RowDataPacket[]>(
      'SELECT source_id FROM site_listing WHERE media_id=? AND publish_at<=UTC_TIMESTAMP(3) AND (audience=\'public\' OR ?) LIMIT 1',
      [id, reader.member]);
    if (listed.length) return file;
  }
  try {
    await siteRights(pool, token);
  } catch (error) {
    if (error instanceof RequestError) throw new RequestError(404, 'NOT_FOUND');
    throw error;
  }
  return file;
}

// What the editor works on: the draft if there is one, otherwise what visitors see.
export async function layoutRegister(pool: Pool, token: string | undefined) {
  const rights = await siteRights(pool, token);
  const site = (await currentSettings(pool))!;
  const [drafts] = await pool.execute<(RowDataPacket & { blocks: unknown })[]>(
    'SELECT blocks FROM site_draft WHERE organisation_id=?', [site.organisationId]);
  const stored = drafts[0]?.blocks;
  const [media] = await pool.query<MediaRow[]>(
    'SELECT id,mime,alt_fr,alt_ar,size,consent_reference FROM site_media WHERE removed_at IS NULL ORDER BY created_at DESC LIMIT 100');
  return { publish: rights.publish, site, media, drafted: drafts.length > 0,
    blocks: drafts.length ? blockList.parse(typeof stored === 'string' ? JSON.parse(stored) : stored)
      : site.settings.blocks ?? blocksFrom(site.settings.home, site.organisationId) };
}

// The records that could be listed, with what is already shown for each.
export async function agendaRegister(pool: Pool, token: string | undefined) {
  const rights = await siteRights(pool, token);
  const site = (await currentSettings(pool))!;
  const sources = await listingSources(pool, site.organisationId);
  const listings = new Map<string, Listing>();
  for (const source of sources.filter((item) => item.listed)) listings.set(source.id, await readListing(pool, true, source.id, true));
  const [media] = await pool.query<MediaRow[]>(
    'SELECT id,mime,alt_fr,alt_ar,size,consent_reference FROM site_media WHERE removed_at IS NULL ORDER BY created_at DESC LIMIT 100');
  return { publish: rights.publish, sources, listings, media };
}

export async function editorRegister(pool: Pool, token: string | undefined, selectedPage?: string) {
  const rights = await siteRights(pool, token);
  const site = (await currentSettings(pool))!;
  // The selected draft must remain editable even beyond the first hundred pages.
  const [pages] = await pool.execute<PageRow[]>('SELECT * FROM site_page ORDER BY (id=?) DESC,position,title_fr LIMIT 100', [selectedPage ?? '']);
  const [posts] = await pool.query<PostRow[]>('SELECT * FROM site_post ORDER BY updated_at DESC,id LIMIT 100');
  const [sections] = await pool.query<SectionRow[]>(
    `SELECT a.id,a.label,a.discipline,s.summary_fr,s.summary_ar,s.visible FROM activity_section a
     LEFT JOIN site_section s ON s.section_id=a.id WHERE a.archived_at IS NULL ORDER BY a.label`);
  const [media] = await pool.query<MediaRow[]>(
    'SELECT id,mime,alt_fr,alt_ar,size,consent_reference FROM site_media WHERE removed_at IS NULL ORDER BY created_at DESC LIMIT 100');
  const [drafts] = await pool.execute<(RowDataPacket & { settings: unknown })[]>(
    'SELECT settings FROM site_settings_draft WHERE organisation_id=?', [site.organisationId]);
  const held = drafts[0]?.settings;
  const draft = held ? siteSettings.parse(typeof held === 'string' ? JSON.parse(held) : held) : undefined;
  return { rights, site, pages, posts, sections, media, draft };
}
export type Register = Awaited<ReturnType<typeof editorRegister>>;
