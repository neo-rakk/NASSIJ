// Every change is authorised server-side and journalled. Writing a draft needs site.edit; anything the public
// can see (publication, settings, a text already published) needs site.publish.
import { createHash, randomUUID } from 'node:crypto';
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { z } from 'zod';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import { scanUploads, sniff } from '../activities/public.ts';
import type { AssociationConfig } from '../config.ts';
import { quotaBytes } from '../configuration/settings.ts';
import { individualActor, liveGrants, sqlTime } from '../identity/access.ts';
import { hasFeature, journalIdentity, requireFeature, requireMutationContext } from '../identity/context.ts';
import type { Context, Rights } from '../identity/context.ts';
import { listingExists } from './agenda.ts';
import { blockList, blocksFrom, changeBlocks } from './blocks.ts';
import type { Block, BlockCommand } from './blocks.ts';
import { contrastWithWhite, mediaDetails, siteCommands, siteSettings } from './content.ts';
import { cleanImage, webImage } from './image.ts';
import { pageTemplates } from './page-templates.ts';

export async function siteRights(db: Pool | PoolConnection, session: string | undefined) {
  const actor = await individualActor(db, session);
  const grants = (await liveGrants(db, actor.personId)).filter((grant) => grant.family_id === null && grant.organ_id === null);
  const edit = grants.some((grant) => grant.permission === 'site.edit');
  const publish = grants.some((grant) => grant.permission === 'site.publish');
  if (!edit && !publish) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
  return { ...actor, edit, publish };
}

type Command = z.infer<typeof siteCommands>;
type Operation = {
  db: PoolConnection; context: Context & Rights; account: string;
  demand: (right: 'edit' | 'publish') => void;
};

const missing = () => new RequestError(404, 'NOT_FOUND');

async function currentState(operation: Operation, table: 'site_page' | 'site_post', id: string) {
  const [rows] = await operation.db.execute<(RowDataPacket & { state: string })[]>(
    `SELECT state FROM ${table} WHERE id=? AND organisation_id=? FOR UPDATE`, [id, operation.context.organisationId]);
  if (!rows[0]) throw missing();
  return rows[0].state;
}

// A picture where a picture is shown, a PDF where a document is offered.
async function assertMedia(operation: Operation, id: string | undefined, kind: 'image/%' | 'application/pdf' = 'image/%') {
  if (!id) return;
  const [rows] = await operation.db.execute<RowDataPacket[]>(
    'SELECT id FROM site_media WHERE id=? AND organisation_id=? AND removed_at IS NULL AND mime LIKE ?',
    [id, operation.context.organisationId, kind]);
  if (!rows.length) throw missing();
}
async function assertBlockMedia(operation: Operation, block: { mediaId?: string | undefined; images?: string[] | undefined;
  files?: string[] | undefined; items?: { mediaId?: string | undefined }[] | undefined }) {
  for (const media of [block.mediaId, ...block.images ?? [], ...(block.items ?? []).map((entry) => entry.mediaId)]) {
    await assertMedia(operation, media);
  }
  for (const file of block.files ?? []) await assertMedia(operation, file, 'application/pdf');
}

// White text is drawn on both colours of the charter.
export function assertReadable(settings: { accent?: string; secondary?: string }) {
  if ([settings.accent, settings.secondary].some((colour) => colour && contrastWithWhite(colour) < 4.5)) {
    throw new RequestError(422, 'SITE_CONTRAST');
  }
}

async function saveSettings(operation: Operation, command: Extract<Command, { action: 'settings.save' }>) {
  operation.demand('publish');
  const settings: Partial<typeof command> & { blocks?: Block[] } = { ...command };
  delete settings.action;
  // The settings form does not carry the blocks: the published ones stay.
  const published = (await storedSettings(operation)).blocks;
  if (published) settings.blocks = published;
  if (settings.hideNassijSignature !== undefined && !hasFeature(operation.context, 'ED-054')) {
    requireFeature(operation.context, 'ED-054');
  }
  if (settings.hideNassijSignature === undefined) {
    const [previous] = await operation.db.execute<(RowDataPacket & { hidden: string | null })[]>(
      `SELECT JSON_UNQUOTE(JSON_EXTRACT(settings,'$.hideNassijSignature')) AS hidden FROM site_setting
       WHERE organisation_id=? ORDER BY version DESC LIMIT 1`, [operation.context.organisationId]);
    if (previous[0]?.hidden === 'true') settings.hideNassijSignature = true;
  }
  assertReadable(settings);
  await assertMedia(operation, settings.logoId);
  await assertMedia(operation, settings.logoArId);
  await assertMedia(operation, settings.heroId);
  const [versions] = await operation.db.execute<(RowDataPacket & { version: number })[]>(
    'SELECT COALESCE(MAX(version),0) AS version FROM site_setting WHERE organisation_id=?', [operation.context.organisationId]);
  await operation.db.execute('INSERT INTO site_setting (organisation_id,version,settings,account_id) VALUES (?,?,?,?)',
    [operation.context.organisationId, Number(versions[0]!.version) + 1, JSON.stringify(settings), operation.account]);
  // What is published now replaces any draft prepared before.
  await operation.db.execute('DELETE FROM site_settings_draft WHERE organisation_id=?', [operation.context.organisationId]);
  return operation.context.organisationId;
}

async function draftSettings(operation: Operation, command: Extract<Command, { action: 'settings.draft' }>) {
  operation.demand('edit');
  const settings: Partial<typeof command> = { ...command };
  delete settings.action;
  assertReadable(settings);
  for (const media of [settings.logoId, settings.logoArId, settings.heroId]) await assertMedia(operation, media);
  await operation.db.execute(`INSERT INTO site_settings_draft (organisation_id,settings,account_id) VALUES (?,?,?)
    ON DUPLICATE KEY UPDATE settings=VALUES(settings),account_id=VALUES(account_id),updated_at=UTC_TIMESTAMP(3)`,
    [operation.context.organisationId, JSON.stringify(settings), operation.account]);
  return operation.context.organisationId;
}

async function publishDraft(operation: Operation) {
  operation.demand('publish');
  const [rows] = await operation.db.execute<(RowDataPacket & { settings: unknown })[]>(
    'SELECT settings FROM site_settings_draft WHERE organisation_id=? FOR UPDATE', [operation.context.organisationId]);
  const held = rows[0]?.settings;
  if (!held) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  const draft = siteSettings.parse(typeof held === 'string' ? JSON.parse(held) : held);
  delete draft.blocks;
  return saveSettings(operation, { ...draft, action: 'settings.save' });
}

async function discardDraft(operation: Operation) {
  operation.demand('edit');
  await operation.db.execute('DELETE FROM site_settings_draft WHERE organisation_id=?', [operation.context.organisationId]);
  return operation.context.organisationId;
}

async function storedSettings(operation: Operation) {
  const [rows] = await operation.db.execute<(RowDataPacket & { settings: unknown })[]>(
    'SELECT settings FROM site_setting WHERE organisation_id=? ORDER BY version DESC LIMIT 1 FOR UPDATE',
    [operation.context.organisationId]);
  const stored = rows[0]?.settings;
  return siteSettings.parse(typeof stored === 'string' ? JSON.parse(stored) : stored ?? {});
}

// The draft starts from what visitors see, and reaches them only through publication.
async function changeLayout(operation: Operation, command: BlockCommand) {
  operation.demand(command.action === 'layout.publish' ? 'publish' : 'edit');
  const { db, context } = operation;
  const organisation = context.organisationId;
  const settings = await storedSettings(operation);
  const [drafts] = await db.execute<(RowDataPacket & { blocks: unknown })[]>(
    'SELECT blocks FROM site_draft WHERE organisation_id=? FOR UPDATE', [organisation]);
  const draft = drafts[0] && blockList.parse(typeof drafts[0].blocks === 'string' ? JSON.parse(drafts[0].blocks) : drafts[0].blocks);
  if (command.action === 'layout.discard') {
    await db.execute('DELETE FROM site_draft WHERE organisation_id=?', [organisation]);
    return organisation;
  }
  if (command.action === 'layout.publish') {
    if (!draft) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
    for (const block of draft) await assertBlockMedia(operation, block);
    const [versions] = await db.execute<(RowDataPacket & { version: number })[]>(
      'SELECT COALESCE(MAX(version),0) AS version FROM site_setting WHERE organisation_id=?', [organisation]);
    await db.execute('INSERT INTO site_setting (organisation_id,version,settings,account_id) VALUES (?,?,?,?)',
      [organisation, Number(versions[0]!.version) + 1, JSON.stringify({ ...settings, blocks: draft }), operation.account]);
    await db.execute('DELETE FROM site_draft WHERE organisation_id=?', [organisation]);
    return organisation;
  }
  if (command.action === 'layout.edit') await assertBlockMedia(operation, command);
  const next = changeBlocks(draft ?? settings.blocks ?? blocksFrom(settings.home, organisation), command);
  if (!next) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  await db.execute(`INSERT INTO site_draft (organisation_id,blocks,account_id) VALUES (?,?,?)
    ON DUPLICATE KEY UPDATE blocks=VALUES(blocks),account_id=VALUES(account_id),updated_at=UTC_TIMESTAMP(3)`,
    [organisation, JSON.stringify(blockList.parse(next)), operation.account]);
  return organisation;
}

async function savePage(operation: Operation, command: Extract<Command, { action: 'page.save' }>) {
  const { db, context } = operation;
  if (command.pageId) {
    operation.demand(await currentState(operation, 'site_page', command.pageId) === 'published' ? 'publish' : 'edit');
  } else operation.demand('edit');
  const [taken] = await db.execute<RowDataPacket[]>('SELECT id FROM site_page WHERE organisation_id=? AND slug=? AND id<>?',
    [context.organisationId, command.slug, command.pageId ?? '']);
  if (taken.length) throw new RequestError(409, 'ALREADY_EXISTS');
  const id = command.pageId ?? randomUUID();
  const values = [command.slug, command.titleFr, command.titleAr || null, command.bodyFr, command.bodyAr ?? null,
    command.position, command.inMenu, operation.account];
  if (command.pageId) {
    await db.execute(`UPDATE site_page SET slug=?,title_fr=?,title_ar=?,body_fr=?,body_ar=?,position=?,in_menu=?,account_id=?,
      updated_at=UTC_TIMESTAMP(3) WHERE id=?`, [...values, id]);
  } else {
    await db.execute(`INSERT INTO site_page (slug,title_fr,title_ar,body_fr,body_ar,position,in_menu,account_id,id,organisation_id)
      VALUES (?,?,?,?,?,?,?,?,?,?)`, [...values, id, context.organisationId]);
  }
  return id;
}

// ED-045: side by side layout. What is already published stays shown whatever the edition becomes.
function requireColumns(operation: Operation, command: { bodyFr: string; bodyAr?: string | undefined }) {
  if (/^\s*\|\| /m.test(command.bodyFr + '\n' + (command.bodyAr ?? ''))) requireFeature(operation.context, 'ED-045');
}

async function savePost(operation: Operation, command: Extract<Command, { action: 'post.save' }>) {
  const { db, context } = operation;
  if (command.postId) {
    operation.demand(await currentState(operation, 'site_post', command.postId) === 'published' ? 'publish' : 'edit');
  } else operation.demand('edit');
  await assertMedia(operation, command.mediaId);
  if (command.eventEnd && !(command.eventStart && command.eventEnd >= command.eventStart)) {
    throw new RequestError(422, 'INVALID_DATE_RANGE');
  }
  const event = [command.eventStart ? sqlTime(command.eventStart) : null, command.eventEnd ? sqlTime(command.eventEnd) : null,
    command.placeFr || null, command.placeAr || null];
  const id = command.postId ?? randomUUID();
  const values = [command.titleFr, command.titleAr || null, command.summaryFr || null, command.summaryAr || null,
    command.bodyFr, command.bodyAr ?? null, command.category || null, command.audience, command.mediaId ?? null,
    command.pinned, command.publishAt ? sqlTime(command.publishAt) : null, operation.account];
  if (command.postId) {
    // A published post without a new date keeps the date it appeared.
    await db.execute(`UPDATE site_post SET title_fr=?,title_ar=?,summary_fr=?,summary_ar=?,body_fr=?,body_ar=?,category=?,
      audience=?,media_id=?,pinned=?,publish_at=COALESCE(?,publish_at),account_id=?,
      event_starts_at=?,event_ends_at=?,place_fr=?,place_ar=?,updated_at=UTC_TIMESTAMP(3) WHERE id=?`,
      [...values, ...event, id]);
  } else {
    await db.execute(`INSERT INTO site_post (title_fr,title_ar,summary_fr,summary_ar,body_fr,body_ar,category,audience,
      media_id,pinned,publish_at,account_id,event_starts_at,event_ends_at,place_fr,place_ar,id,organisation_id)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [...values, ...event, id, context.organisationId]);
  }
  return id;
}

async function saveListing(operation: Operation, command: Extract<Command, { action: 'listing.save' }>) {
  operation.demand('publish');
  const organisation = operation.context.organisationId;
  if (!await listingExists(operation.db, organisation, command.kind, command.sourceId)) throw missing();
  await assertMedia(operation, command.mediaId);
  // One language is enough: an association working in Arabic is not asked for a French title.
  const titleFr = command.titleFr || command.titleAr;
  if (!titleFr) throw new RequestError(422, 'INVALID_INPUT');
  await operation.db.execute(`INSERT INTO site_listing (source_id,organisation_id,kind,title_fr,title_ar,summary_fr,summary_ar,
    audience,publish_at,media_id,video_url,featured,postponed,account_id)
    VALUES (?,?,?,?,?,?,?,?,COALESCE(?,UTC_TIMESTAMP(3)),?,?,?,?,?)
    ON DUPLICATE KEY UPDATE title_fr=VALUES(title_fr),title_ar=VALUES(title_ar),summary_fr=VALUES(summary_fr),
    summary_ar=VALUES(summary_ar),audience=VALUES(audience),publish_at=VALUES(publish_at),media_id=VALUES(media_id),
    video_url=VALUES(video_url),featured=VALUES(featured),postponed=VALUES(postponed),account_id=VALUES(account_id),
    updated_at=UTC_TIMESTAMP(3)`,
    [command.sourceId, organisation, command.kind, titleFr, command.titleAr || null, command.summaryFr || null,
      command.summaryAr || null, command.audience, command.publishAt ? sqlTime(command.publishAt) : null,
      command.mediaId ?? null, command.videoUrl ?? null, command.featured, command.postponed, operation.account]);
  return command.sourceId;
}

async function removeListing(operation: Operation, id: string) {
  operation.demand('publish');
  const [result] = await operation.db.execute<ResultSetHeader>(
    'DELETE FROM site_listing WHERE source_id=? AND organisation_id=?', [id, operation.context.organisationId]);
  if (!result.affectedRows) throw missing();
  return id;
}

async function setState(operation: Operation, table: 'site_page' | 'site_post', id: string, state: string) {
  operation.demand('publish');
  await currentState(operation, table, id);
  // Publication without a chosen date is immediate; a chosen future date keeps the post hidden until then.
  const dated = table === 'site_post' && state === 'published' ? ',publish_at=COALESCE(publish_at,UTC_TIMESTAMP(3))' : '';
  await operation.db.execute(`UPDATE ${table} SET state=?,updated_at=UTC_TIMESTAMP(3)${dated} WHERE id=?`, [state, id]);
  return id;
}

async function presentSection(operation: Operation, command: Extract<Command, { action: 'section.present' }>) {
  operation.demand('publish');
  const [sections] = await operation.db.execute<RowDataPacket[]>(
    'SELECT id FROM activity_section WHERE id=? AND organisation_id=? AND archived_at IS NULL',
    [command.sectionId, operation.context.organisationId]);
  if (!sections.length) throw missing();
  await operation.db.execute(`INSERT INTO site_section (section_id,summary_fr,summary_ar,visible) VALUES (?,?,?,?)
    ON DUPLICATE KEY UPDATE summary_fr=VALUES(summary_fr),summary_ar=VALUES(summary_ar),visible=VALUES(visible)`,
    [command.sectionId, command.summaryFr, command.summaryAr || null, command.visible]);
  return command.sectionId;
}

// The bytes are erased; the record of who published what remains.
async function removeMedia(operation: Operation, id: string) {
  operation.demand('publish');
  const [used] = await operation.db.execute<RowDataPacket[]>(
    `SELECT id FROM site_post WHERE media_id=? AND state<>'archived' UNION ALL
     SELECT source_id FROM site_listing WHERE media_id=? UNION ALL
     SELECT organisation_id FROM site_setting s WHERE organisation_id=? AND version=
       (SELECT MAX(version) FROM site_setting WHERE organisation_id=s.organisation_id)
       AND JSON_SEARCH(settings,'one',?) IS NOT NULL
     UNION ALL SELECT organisation_id FROM site_draft WHERE organisation_id=? AND JSON_SEARCH(blocks,'one',?) IS NOT NULL
     UNION ALL SELECT organisation_id FROM site_settings_draft WHERE organisation_id=? AND JSON_SEARCH(settings,'one',?) IS NOT NULL`,
    [id, id, operation.context.organisationId, id, operation.context.organisationId, id, operation.context.organisationId, id]);
  if (used.length) throw new RequestError(409, 'MEDIA_IN_USE');
  const [result] = await operation.db.execute<ResultSetHeader>(
    'UPDATE site_media SET content=NULL,thumbnail=NULL,removed_at=UTC_TIMESTAMP(3) WHERE id=? AND organisation_id=? AND removed_at IS NULL',
    [id, operation.context.organisationId]);
  if (!result.affectedRows) throw missing();
  return id;
}

async function apply(operation: Operation, command: Command) {
  switch (command.action) {
    case 'settings.save': return saveSettings(operation, command);
    case 'settings.draft': return draftSettings(operation, command);
    case 'settings.publish': return publishDraft(operation);
    case 'settings.discard': return discardDraft(operation);
    case 'page.save': return requireColumns(operation, command), savePage(operation, command);
    case 'page.template': {
      operation.demand('edit');
      requireFeature(operation.context, 'ED-045');
      // Only create a draft through the ordinary page engine; publication is a separate permission/action.
      return savePage(operation, { action: 'page.save', slug: command.slug, ...pageTemplates[command.templateId],
        position: 0, inMenu: false });
    }
    case 'page.state': return setState(operation, 'site_page', command.pageId, command.state);
    case 'post.save': return requireColumns(operation, command), savePost(operation, command);
    case 'post.state': return setState(operation, 'site_post', command.postId, command.state);
    case 'section.present': return presentSection(operation, command);
    case 'media.remove': return removeMedia(operation, command.mediaId);
    case 'listing.save': return saveListing(operation, command);
    case 'listing.remove': return removeListing(operation, command.sourceId);
    default: return changeLayout(operation, command);
  }
}

async function operationFor(db: PoolConnection, config: AssociationConfig, session: string | undefined) {
  const context = await requireMutationContext(db, config);
  const rights = await siteRights(db, session);
  const operation: Operation = {
    db, context, account: rights.accountId,
    demand: (right) => { if (!rights[right]) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED'); },
  };
  return operation;
}

export async function operateSite(pool: Pool, config: AssociationConfig, input: unknown, session: string | undefined) {
  const parsed = siteCommands.safeParse(input);
  if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
  return transaction(pool, async (db) => {
    const operation = await operationFor(db, config, session);
    const id = await apply(operation, parsed.data);
    await journalIdentity(db, operation.context, { actor: operation.account, action: 'site.' + parsed.data.action, subject: id });
    return { id };
  });
}

export async function addMedia(
  pool: Pool, config: AssociationConfig, fields: Record<string, string>, data: Buffer, session: string | undefined,
) {
  const details = mediaDetails.safeParse({ altFr: fields.altFr, altAr: fields.altAr || undefined,
    consentReference: fields.consentReference });
  if (!details.success) throw new RequestError(422, 'INVALID_INPUT');
  // Rights are checked before the file is examined.
  await siteRights(pool, session);
  await scanUploads(config, [{ code: 'site', data }]);
  // A document is kept as sent, once its content is checked; a picture is redrawn without its hidden data.
  const image = data.subarray(0, 5).toString('latin1') === '%PDF-'
    ? { mime: sniff(data), content: data, thumbnail: null } : await webImage(cleanImage(data));
  const size = image.content.length + (image.thumbnail?.length ?? 0);
  return transaction(pool, async (db) => {
    const operation = await operationFor(db, config, session);
    operation.demand('edit');
    const [used] = await db.query<(RowDataPacket & { total: string })[]>(
      `SELECT (SELECT COALESCE(SUM(size),0) FROM finance_document)+
         (SELECT COALESCE(SUM(size),0) FROM registration_document WHERE purged_at IS NULL)+
         (SELECT COALESCE(SUM(size),0) FROM site_media WHERE removed_at IS NULL) AS total`);
    const quota = (await quotaBytes(db, config, operation.context.organisationId)).installation;
    if (Number(used[0]!.total) + size > quota) throw new RequestError(409, 'DOCUMENT_QUOTA');
    const id = randomUUID();
    await db.execute(`INSERT INTO site_media (id,organisation_id,mime,size,sha256,content,alt_fr,alt_ar,consent_reference,
      account_id,thumbnail) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      [id, operation.context.organisationId, image.mime, size,
        createHash('sha256').update(image.content).digest('hex'), image.content, details.data.altFr,
        details.data.altAr || null, details.data.consentReference, operation.account, image.thumbnail]);
    await journalIdentity(db, operation.context, { actor: operation.account, action: 'site.media.add', subject: id,
      reference: details.data.consentReference });
    return { id };
  });
}
