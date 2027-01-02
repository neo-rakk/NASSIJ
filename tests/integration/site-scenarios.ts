import { randomUUID } from 'node:crypto';
// Lot 5, first slice: the public site, its publications and who may write them.
import assert from 'node:assert/strict';
import AxeBuilder from '@axe-core/playwright';
import type { FastifyInstance } from 'fastify';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { chromium } from 'playwright-core';
import type { AssociationConfig } from '../../apps/nassij/src/config.ts';
import { identityArchive } from '../../apps/nassij/src/identity/archive.ts';
import { harness } from './identity-consolidation.ts';

type Body = Record<string, unknown>;
const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

function upload(fields: Record<string, string>, file: Uint8Array) {
  const boundary = 'recette-boundary';
  const parts: Uint8Array[] = Object.entries(fields).map(([name, value]) =>
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`));
  parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="image"; filename="photo.png"\r\n` +
    'Content-Type: image/png\r\n\r\n'), file, Buffer.from(`\r\n--${boundary}--\r\n`));
  return { payload: Buffer.concat(parts), type: 'multipart/form-data; boundary=' + boundary };
}

export async function siteScenarios(app: FastifyInstance, pool: Pool, config: AssociationConfig, expired: string) {
  const h = harness(app, pool, config);
  const user = async (name: string, ...permissions: string[]) => {
    const account = await h.actor(name);
    for (const permission of permissions) await h.mandate(account.personId, permission);
    return { ...account, cookie: await h.fixtureSession(account.accountId) };
  };
  type User = Awaited<ReturnType<typeof user>>;
  const editor = await user('redacteur', 'site.edit');
  const publisher = await user('directeur-publication', 'site.edit', 'site.publish', 'activities.manage');
  const stranger = await user('sans-mandat-site');
  const member = await user('adherent-lecteur');
  const chair = await user('presidence-recette', 'governance.manage');
  await pool.execute(`INSERT INTO identity_membership (id,person_id,effective_from,reference)
    VALUES (UUID(),?,UTC_TIMESTAMP(3)-INTERVAL 1 DAY,'RECETTE')`, [member.personId]);

  const send = (who: User | undefined, command: Body) => h.call('/api/v1/site/commands', 'POST', command, who?.cookie);
  const ok = async (who: User, command: Body) => {
    const response = await send(who, command);
    assert.equal(response.statusCode, 200, JSON.stringify(command) + response.body);
    return (response.json() as { id: string }).id;
  };
  const refused = async (who: User | undefined, command: Body, error: string) => {
    const response = await send(who, command);
    assert.equal(response.json().error, error, JSON.stringify(command) + response.body);
  };
  const get = (url: string, who?: User) => h.call(url, 'GET', undefined, who?.cookie);
  const addImage = async (who: User, file: Buffer, fields: Record<string, string> = {}) => {
    const body = upload({ altFr: 'Image fictive', consentReference: 'ACCORD-RECETTE', ...fields }, file);
    const response = await app.inject({ method: 'POST', url: '/communication/media?lang=fr', payload: body.payload,
      headers: { origin: config.origin, cookie: who.cookie, 'content-type': body.type } });
    assert.equal(response.statusCode, 303, response.body);
    return String(response.headers.location);
  };

  // Nothing is public until someone entitled to publish switches the site on.
  assert.match((await get('/?lang=fr')).body, /<h1>Connexion<\/h1>/);
  for (const url of ['/site/news', '/site/theme.css', '/site/pages/charte']) assert.equal((await get(url)).statusCode, 404);
  const draft = { action: 'post.save', titleFr: 'Reprise <script>alert(1)</script>', titleAr: 'العودة',
    bodyFr: 'Texte fictif de reprise.', audience: 'public' };
  await refused(undefined, draft, 'SESSION_REQUIRED');
  await refused(stranger, draft, 'IDENTITY_ACCESS_DENIED');
  assert.equal((await get('/communication', stranger)).statusCode, 403);
  assert.equal((await app.inject({ method: 'POST', url: '/api/v1/site/commands', payload: draft,
    headers: { cookie: editor.cookie } })).json().error, 'ORIGIN_DENIED');

  const post = await ok(editor, draft);
  await refused(editor, { action: 'post.state', postId: post, state: 'published' }, 'IDENTITY_ACCESS_DENIED');
  await refused(editor, { action: 'settings.save', enabled: true }, 'IDENTITY_ACCESS_DENIED');
  await refused(publisher, { action: 'settings.save', enabled: true, accent: '#ffee88' }, 'SITE_CONTRAST');
  await ok(publisher, { action: 'settings.save', enabled: true, accent: '#7a1f3d', font: 'serif',
    newsLabelFr: 'Vie du club', taglineFr: 'Devise fictive', email: 'contact@example.invalid' });
  assert.equal((await get('/site/news/' + post)).statusCode, 404);
  const edition = await get('/edition?lang=ar', chair);
  assert.equal(edition.statusCode, 200);
  assert.match(edition.body, /dir="rtl"/);
  assert.match(edition.body, /https:\/\/nassij\.example\.invalid\/compte/);
  assert.equal((await get('/edition', member)).statusCode, 403);
  assert.doesNotMatch((await get('/family', member)).body, /href="\/edition/);
  const free = (await get('/?lang=fr')).body.includes('Propulsé gratuitement par Nassij');
  if (free) {
    assert.match((await get('/?lang=fr')).body, /href="https:\/\/nassij\.example\.invalid"[^>]*>Propulsé gratuitement par Nassij/);
    assert.match((await get('/site/contact?lang=ar')).body, /مدعوم مجانًا من نسيج/);
    await refused(publisher, { action: 'settings.save', enabled: true, hideNassijSignature: true }, 'PRO_FEATURE_REQUIRED');
  } else {
    const settings = { action: 'settings.save', enabled: true, accent: '#7a1f3d', font: 'serif',
      newsLabelFr: 'Vie du club', taglineFr: 'Devise fictive', email: 'contact@example.invalid' };
    await ok(publisher, { ...settings, hideNassijSignature: true });
    assert.doesNotMatch((await get('/site/contact?lang=fr')).body, /Propulsé/);
    await ok(publisher, { ...settings, hideNassijSignature: false });
    assert.match((await get('/?lang=fr')).body, /Propulsé par Nassij/);
  }
  assert.match((await get('/site/theme.css')).body, /--accent:#7a1f3d;font-family:Georgia/);
  await ok(publisher, { action: 'post.state', postId: post, state: 'published' });
  const published = await get('/site/news/' + post + '?lang=ar');
  assert.equal(published.statusCode, 200);
  assert.match(published.body, /<h1>العودة<\/h1>/);
  assert.match(published.body, /<div lang="fr" dir="ltr"><p>Texte fictif/);
  const landing = await get('/?lang=fr');
  assert.match(landing.body, /Vie du club/);
  assert.match(landing.body, /Reprise &lt;script&gt;/);
  assert.doesNotMatch(landing.body, /<script/);
  assert.match(String(landing.headers['content-security-policy']), /img-src 'self'/);
  assert.match((await get('/login?lang=fr')).body, /name="password"/);
  // Changing what the public already reads is a publication.
  await refused(editor, { ...draft, postId: post, titleFr: 'Modifié' }, 'IDENTITY_ACCESS_DENIED');

  const reserved = await ok(publisher, { ...draft, titleFr: 'Réunion des adhérents', audience: 'members' });
  await ok(publisher, { action: 'post.state', postId: reserved, state: 'published' });
  const later = await ok(publisher, { ...draft, titleFr: 'Annonce programmée',
    publishAt: new Date(Date.now() + 86_400_000).toISOString() });
  await ok(publisher, { action: 'post.state', postId: later, state: 'published' });
  for (const reader of [undefined, stranger]) {
    assert.equal((await get('/site/news/' + reserved, reader)).statusCode, 404);
    assert.doesNotMatch((await get('/site/news?lang=fr', reader)).body, /Réunion des adhérents|Annonce programmée/);
  }
  assert.equal((await get('/site/news/' + reserved, member)).statusCode, 200);
  assert.match((await get('/site/news?lang=fr', member)).body, /Réunion des adhérents/);
  assert.equal((await get('/site/news/' + later, member)).statusCode, 404);

  const page = { action: 'page.save', slug: 'charte', titleFr: 'Notre charte', bodyFr: '## Engagements\n\n- Respect', inMenu: true };
  const charter = await ok(editor, page);
  await refused(editor, page, 'ALREADY_EXISTS');
  assert.equal((await get('/site/pages/charte')).statusCode, 404);
  await ok(publisher, { action: 'page.state', pageId: charter, state: 'published' });
  assert.match((await get('/site/pages/charte')).body, /<h2>Engagements<\/h2><ul><li>Respect/);
  // Arabic is the first language of a new site, and the visitor may ask for French.
  assert.match((await get('/')).body, /<html lang="ar" dir="rtl">/);
  assert.match((await get('/')).body, /href="\/site\/pages\/charte\?lang=ar"/);
  assert.match((await get('/?lang=fr')).body, /<html lang="fr" dir="ltr">/);
  assert.match((await get('/')).body, /hreflang="x-default" href="[^"]*lang=ar"/);


  // ED-045: the side by side layout is a Pro writing option.
  const columns = { action: 'page.save', slug: 'colonnes-fictives', titleFr: 'Colonnes', bodyFr: '|| un | deux' };
  if (free) await refused(editor, columns, 'PRO_FEATURE_REQUIRED');
  else assert.equal((await h.call('/api/v1/site/commands', 'POST', columns, editor.cookie)).statusCode, 200);

  // ED-045: reusable bilingual page templates are an optional Pro creation command.
  const template = { action: 'page.template', slug: 'modele-participation', templateId: 'participation' };
  const templateCount = async () => Number((await pool.execute<RowDataPacket[]>(
    'SELECT COUNT(*) AS n FROM site_page WHERE slug=?', [template.slug]))[0][0]!.n);
  await refused(undefined, template, 'SESSION_REQUIRED');
  await refused(stranger, template, 'IDENTITY_ACCESS_DENIED');
  await refused(editor, { ...template, templateId: 'inexistant' }, 'INVALID_INPUT');
  await refused(editor, { ...template, slug: '<script>' }, 'INVALID_INPUT');
  const templateFr = await get('/communication?lang=fr', editor);
  const templateAr = await get('/communication?lang=ar', editor);
  assert.match(templateFr.body, /Modèles de pages · Pro/);
  assert.match(templateAr.body, /نماذج الصفحات · Pro/);
  assert.match(templateAr.body, /dir="rtl"/);
  if (free) {
    assert.doesNotMatch(templateFr.body, /name="action" value="page.template"/);
    assert.doesNotMatch(templateAr.body, /name="action" value="page.template"/);
    await refused(editor, template, 'PRO_FEATURE_REQUIRED');
    assert.equal(await templateCount(), 0);
  } else {
    assert.match(templateFr.body, /name="action" value="page.template"/);
    assert.match(templateAr.body, /إنشاء المسودة/);
    const model = await ok(editor, template);
    assert.equal(await templateCount(), 1);
    const [rows] = await pool.execute<RowDataPacket[]>('SELECT * FROM site_page WHERE id=?', [model]);
    assert.equal(rows[0]!.state, 'draft');
    assert.equal(Number(rows[0]!.in_menu), 0);
    assert.match(rows[0]!.body_fr, /## Activités proposées/);
    assert.match(rows[0]!.body_ar, /## الأنشطة المقترحة/);
    assert.match((await get('/communication?lang=ar&page=' + model, editor)).body, /المشاركة في الأنشطة/);
    assert.equal((await get('/site/pages/' + template.slug)).statusCode, 404);
    await refused(editor, template, 'ALREADY_EXISTS');
    await refused(editor, { action: 'page.state', pageId: model, state: 'published' }, 'IDENTITY_ACCESS_DENIED');
    // The ordinary page editor remains the only editor; publication needs the ordinary separate permission.
    await ok(editor, { action: 'page.save', pageId: model, slug: template.slug,
      titleFr: 'Participer', titleAr: 'المشاركة', bodyFr: '## Conditions fictives', bodyAr: '## شروط وهمية' });
    await ok(publisher, { action: 'page.state', pageId: model, state: 'published' });
    assert.match((await get('/site/pages/' + template.slug + '?lang=ar')).body, /<h2>شروط وهمية<\/h2>/);
    assert.match((await get('/site/pages/' + template.slug + '?lang=fr')).body, /<h2>Conditions fictives<\/h2>/);
  }
  // A real form submits the same server command, without publishing the page.
  const templateForm = await app.inject({ method: 'POST', url: '/communication/command?lang=ar',
    payload: new URLSearchParams({ action: 'page.template', slug: 'modele-info', templateId: 'practical' }).toString(),
    headers: { origin: config.origin, cookie: editor.cookie, 'content-type': 'application/x-www-form-urlencoded' } });
  if (free) assert.equal(templateForm.headers.location, '/communication?lang=ar&error=PRO_FEATURE_REQUIRED');
  else assert.match(String(templateForm.headers.location), /^\/communication\?lang=ar&page=[a-f0-9-]{36}$/);
  assert.equal((await get('/site/pages/modele-info')).statusCode, 404);
  const [templateRows] = await pool.execute<RowDataPacket[]>('SELECT state FROM site_page WHERE slug=?', ['modele-info']);
  assert.equal(templateRows.length, free ? 0 : 1);
  if (!free) {
    assert.equal(templateRows[0]!.state, 'draft');
    assert.match((await get(String(templateForm.headers.location), editor)).body, /معلومات عملية/);
  }

  // A section is shown only once presented.
  const section = await h.call('/api/v1/activities/commands', 'POST',
    { action: 'section.create', label: 'Section fictive vitrine', reference: 'RECETTE' }, publisher.cookie);
  assert.equal(section.statusCode, 200, section.body);
  assert.doesNotMatch((await get('/')).body, /Section fictive vitrine/);
  await ok(publisher, { action: 'section.present', sectionId: (section.json() as { id: string }).id,
    summaryFr: 'Ouverte à tous.', visible: true });
  assert.match((await get('/')).body, /Section fictive vitrine/);

  // An event appears on the calendar once published, and leaves it when it is over.
  const at = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();
  const event = { ...draft, titleFr: 'Tournoi fictif', titleAr: 'دورة وهمية', eventStart: at(48), placeFr: 'Stade fictif' };
  await refused(publisher, { ...event, eventEnd: at(1) }, 'INVALID_DATE_RANGE');
  await refused(publisher, { ...draft, eventEnd: at(1) }, 'INVALID_DATE_RANGE');
  const announced = await ok(publisher, event);
  assert.doesNotMatch((await get('/site/events?lang=fr')).body, /Tournoi fictif/);
  await ok(publisher, { action: 'post.state', postId: announced, state: 'published' });
  assert.match((await get('/site/events?lang=fr')).body, /Tournoi fictif[\s\S]*Stade fictif/);
  assert.match((await get('/?lang=ar')).body, /دورة وهمية/);
  await ok(publisher, { ...event, postId: announced, eventStart: at(-48), eventEnd: at(-47) });
  assert.doesNotMatch((await get('/site/events?lang=fr')).body, /Tournoi fictif/);

  // A session reaches the public agenda only by choice, and its cancellation follows it there.
  const business = async (payload: Record<string, unknown>) => {
    const done = await h.call('/api/v1/activities/commands', 'POST', { reference: 'RECETTE', ...payload }, publisher.cookie);
    assert.equal(done.statusCode, 200, done.body);
    return (done.json() as { id: string }).id;
  };
  const group = await business({ action: 'group.create', sectionId: (section.json() as { id: string }).id,
    label: 'Groupe vitrine', season: '2026-2027' });
  await business({ action: 'session.plan', groupId: group, startsAt: at(72), endsAt: at(74), place: 'Salle fictive', weeks: 1 });
  const [planned] = await pool.execute<RowDataPacket[]>('SELECT id FROM activity_session WHERE group_id=?', [group]);
  const sessionId = String(planned[0]!.id);
  assert.doesNotMatch((await get('/site/events?lang=fr')).body, /Entraînement ouvert fictif/);
  assert.equal((await get('/site/agenda/' + sessionId)).statusCode, 404);
  const listing = { action: 'listing.save', sourceId: sessionId, kind: 'session', titleFr: 'Entraînement ouvert fictif' };
  await refused(editor, listing, 'IDENTITY_ACCESS_DENIED');
  await refused(publisher, { ...listing, videoUrl: 'https://example.invalid/film' }, 'INVALID_INPUT');
  await ok(publisher, listing);
  assert.match((await get('/site/events?lang=fr')).body, /Entraînement ouvert fictif[\s\S]*Salle fictive/);
  assert.match((await get('/site/agenda/' + sessionId + '?lang=fr')).body, /<h1>Entraînement ouvert fictif<\/h1>/);
  await ok(publisher, { ...listing, audience: 'members' });
  assert.equal((await get('/site/agenda/' + sessionId)).statusCode, 404);
  assert.equal((await get('/site/agenda/' + sessionId, member)).statusCode, 200);
  await ok(publisher, listing);
  // A favourite lives in the visitor's browser only, and can be taken out again.
  const favour = (cookie?: string) => app.inject({ method: 'POST', url: '/site/favourite?lang=fr', payload: 'id=' + sessionId,
    headers: { origin: config.origin, 'content-type': 'application/x-www-form-urlencoded', ...cookie ? { cookie } : {} } });
  const starred = await favour();
  assert.equal(starred.statusCode, 303, starred.body);
  const chosen = String(starred.headers['set-cookie']).split(';')[0]!;
  const mine = await app.inject({ method: 'GET', url: '/site/events?lang=fr', headers: { cookie: chosen } });
  assert.match(mine.body, /Mes favoris[\s\S]*Entraînement ouvert fictif[\s\S]*aria-pressed="true"/);
  assert.match(String((await favour(chosen)).headers['set-cookie']), /Max-Age=0/);
  await business({ action: 'session.cancel', sessionId });
  assert.match((await get('/site/agenda/' + sessionId + '?lang=fr')).body, /state-cancelled">Annulé/);
  assert.equal((await get('/communication/agenda?lang=ar', publisher)).statusCode, 200);
  await ok(publisher, { action: 'listing.remove', sourceId: sessionId });
  assert.equal((await get('/site/agenda/' + sessionId)).statusCode, 404);

  // A preview shows the settings of the form and records nothing.
  const versions = async () => Number((await pool.query<RowDataPacket[]>('SELECT COUNT(*) AS n FROM site_setting'))[0][0]!.n);
  const before = await versions();
  const textPreview = (who: User) => app.inject({ method: 'POST', url: '/communication/preview-text?lang=fr',
    headers: { origin: config.origin, cookie: who.cookie, 'content-type': 'application/x-www-form-urlencoded' },
    payload: new URLSearchParams({ titleFr: 'Essai', bodyFr: '! Encadré fictif <script>' }).toString() });
  const preview = (who: User, fields: Record<string, string>) => app.inject({ method: 'POST', url: '/communication/preview?lang=fr',
    payload: new URLSearchParams({ action: 'settings.save', enabled: 'yes', ...fields }).toString(),
    headers: { origin: config.origin, cookie: who.cookie, 'content-type': 'application/x-www-form-urlencoded' } });
  const layout = { template: 'columns', accent: '#1d3557', secondary: '#14213d', taglineFr: 'Devise en aperçu',
    order_contact: '1', show_contact: 'yes', order_about: '2', order_news: '3' };
  const shown = await preview(publisher, layout);
  assert.equal(shown.statusCode, 200, shown.body);
  assert.match(shown.body, /tpl-columns[\s\S]*Devise en aperçu/);
  assert.match(shown.body, /\/communication\/theme\.css\?accent=%231d3557&amp;secondary=%2314213d/);
  assert.doesNotMatch(shown.body, /block-news/);
  // Whoever prepares a draft may look at it; nothing is recorded, and others are refused.
  assert.equal((await preview(editor, layout)).statusCode, 200);
  assert.equal((await preview(stranger, layout)).statusCode, 403);
  const written = await textPreview(editor);
  assert.equal(written.statusCode, 200, written.body);
  assert.match(written.body, /class="callout"/);
  assert.doesNotMatch(written.body, /<script>/);
  assert.equal((await textPreview(stranger)).statusCode, 403);
  assert.equal((await preview(publisher, { ...layout, secondary: '#ffee88' })).headers.location,
    '/communication?lang=fr&error=SITE_CONTRAST');
  assert.equal(await versions(), before);
  assert.doesNotMatch((await get('/?lang=fr')).body, /Devise en aperçu/);

  // The same settings, saved, reorder and hide the blocks of the public page.
  await ok(publisher, { action: 'settings.save', enabled: true, template: 'columns', secondary: '#14213d',
    home: ['sections', 'news'], hideOffersMenu: true });
  const arranged = (await get('/?lang=fr')).body;
  assert.ok(arranged.indexOf('block-sections') < arranged.indexOf('block-news'));
  assert.doesNotMatch(arranged, /block-about|block-contact|href="\/inscriptions\?/);
  assert.match((await get('/site/theme.css')).body, /--site-second:#14213d/);

  // Images: authorised upload only, public only with public content.
  assert.match(await addImage(stranger, pixel), /error=IDENTITY_ACCESS_DENIED/);
  assert.match(await addImage(editor, Buffer.from('GIF89a fictif')), /error=DOCUMENT_TYPE_REFUSED/);
  assert.match(await addImage(editor, Buffer.from('%PDF-1.4\n/JavaScript (x)')), /error=DOCUMENT_ACTIVE_CONTENT/);
  assert.match(await addImage(editor, pixel, { consentReference: '' }), /error=INVALID_INPUT/);
  assert.doesNotMatch(await addImage(editor, pixel), /error=/);
  const [stored] = await pool.query<RowDataPacket[]>('SELECT id FROM site_media');
  const media = String(stored[0]!.id);
  assert.equal((await get('/site/media/' + media)).statusCode, 404);
  assert.equal((await get('/site/media/' + media, editor)).statusCode, 200);
  await ok(publisher, { ...draft, postId: reserved, audience: 'members', mediaId: media });
  assert.equal((await get('/site/media/' + media)).statusCode, 404);
  assert.equal((await get('/site/media/' + media, member)).statusCode, 200);
  await ok(publisher, { ...draft, postId: post, mediaId: media });
  assert.equal((await get('/site/media/' + media)).headers['content-type'], 'image/webp');
  assert.equal((await get('/site/media/' + media + '?taille=mini')).headers['content-type'], 'image/webp');
  assert.match(await addImage(editor, Buffer.from('000000186674797069736f6d', 'hex')), /error=DOCUMENT_TYPE_REFUSED/);

  await refused(publisher, { action: 'media.remove', mediaId: media }, 'MEDIA_IN_USE');

  // The form route gives the same results as the API.
  const form = await app.inject({ method: 'POST', url: '/communication/command?lang=ar',
    payload: new URLSearchParams({ action: 'page.save', slug: 'contacts', titleFr: 'Contacts', bodyFr: 'Ligne une\r\nLigne deux',
      position: '2', inMenu: 'yes', titleAr: '' }).toString(),
    headers: { origin: config.origin, cookie: editor.cookie, 'content-type': 'application/x-www-form-urlencoded' } });
  assert.equal(form.headers.location, '/communication?lang=ar');

  const archive = await identityArchive(pool, (await user('archiviste-site', 'archives.read')).cookie.split('=')[1]);
  assert.ok((archive.activities.site_post?.length ?? 0) >= 3 && archive.activities.site_media?.length === 1);

  // Real browser: mobile width, French and Arabic, WCAG A and AA.
  const address = new URL(config.origin);
  await app.listen({ host: address.hostname, port: Number(address.port) });
  const executablePath = process.env.NASSIJ_TEST_CHROME;
  assert.ok(executablePath, 'NASSIJ_TEST_CHROME est nécessaire pour le parcours navigateur');
  // Blocks are composed in a draft, previewed, then published by someone entitled to it.
  await ok(editor, { action: 'layout.add', type: 'faq' });
  const drafted = await get('/communication/blocks?lang=fr', editor);
  assert.equal(drafted.statusCode, 200, drafted.body);
  assert.match(drafted.body, /Brouillon en cours/);
  const added = [...drafted.body.matchAll(/name="blockId" value="([0-9a-f-]{36})"/g)].map((found) => found[1]!).at(-1)!;
  await ok(editor, { action: 'layout.edit', blockId: added, titleFr: 'Questions fictives',
    items: [{ titleFr: 'Comment adhérer ?', textFr: 'Réponse fictive.' }] });
  assert.doesNotMatch((await get('/?lang=fr')).body, /Questions fictives/);
  assert.match((await get('/communication/blocks/preview?lang=fr', editor)).body, /Comment adhérer/);
  await refused(editor, { action: 'layout.publish' }, 'IDENTITY_ACCESS_DENIED');
  await ok(publisher, { action: 'layout.publish' });
  assert.match((await get('/?lang=fr')).body, /<summary>Comment adhérer \?<\/summary>/);
  await ok(editor, { action: 'layout.toggle', blockId: added });
  await ok(publisher, { action: 'layout.publish' });
  assert.doesNotMatch((await get('/?lang=fr')).body, /Comment adhérer/);
  await refused(editor, { action: 'layout.duplicate', blockId: randomUUID() }, 'REQUEST_STATE_CONFLICT');
  await ok(editor, { action: 'layout.remove', blockId: added });
  await ok(publisher, { action: 'layout.publish' });
  await ok(editor, { action: 'layout.add', type: 'gallery' });
  const pictures = (await get('/communication/blocks?lang=fr', editor)).body;
  const galleryId = [...pictures.matchAll(/name="blockId" value="([0-9a-f-]{36})"/g)].map((found) => found[1]!).at(-1)!;
  await ok(editor, { action: 'layout.edit', blockId: galleryId, images: [media] });
  await ok(publisher, { action: 'layout.publish' });
  assert.match((await get('/?lang=fr')).body, /class="gallery"[\s\S]*taille=mini/);
  await refused(publisher, { action: 'media.remove', mediaId: media }, 'MEDIA_IN_USE');
  await ok(editor, { action: 'layout.remove', blockId: galleryId });
  await ok(publisher, { action: 'layout.publish' });
  // The visitor's language is kept; blocks take a look; the welcome title and second button are the association's.
  const french = await get('/?lang=fr');
  assert.match(String(french.headers['set-cookie']), /nassij-langue=fr/);
  const returning = await app.inject({ method: 'GET', url: '/', headers: { cookie: 'nassij-langue=fr' } });
  assert.match(returning.body, /<html lang="fr"/);
  await ok(editor, { action: 'layout.add', type: 'team' });
  const blocksNow = (await get('/communication/blocks?lang=fr', editor)).body;
  const teamId = [...blocksNow.matchAll(/name="blockId" value="([0-9a-f-]{36})"/g)].map((found) => found[1]!).at(-1)!;
  await ok(editor, { action: 'layout.edit', blockId: teamId, variant: 'accent', items: [{ titleFr: 'Encadrement fictif' }] });
  await ok(publisher, { action: 'layout.publish' });
  assert.match((await get('/?lang=fr')).body, /block is-accent block-team/);
  await ok(publisher, { action: 'settings.save', enabled: true, heroTitleFr: 'Bienvenue chez nous', secondTarget: 'contact' });
  assert.match((await get('/?lang=fr')).body, /<h1>Bienvenue chez nous<\/h1>[\s\S]*class="cta ghost" href="\/site\/contact/);

  // A document offered for download, and a partner with its logo link, once published by someone entitled.
  const uploaded = await addImage(editor, Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF'), { altFr: 'Règlement fictif' });
  assert.doesNotMatch(uploaded, /error=/);
  const [files] = await pool.query<RowDataPacket[]>("SELECT id FROM site_media WHERE mime='application/pdf'");
  const pdf = String(files[0]!.id);
  assert.equal((await get('/site/media/' + pdf)).statusCode, 404);
  await refused(editor, { action: 'post.save', titleFr: 'Image fictive', bodyFr: 'Texte.', mediaId: pdf }, 'NOT_FOUND');
  const addBlock = async (type: string, content: Body) => {
    await ok(editor, { action: 'layout.add', type });
    const shown = (await get('/communication/blocks?lang=fr', editor)).body;
    const blockId = [...shown.matchAll(/name="blockId" value="([0-9a-f-]{36})"/g)].map((found) => found[1]!).at(-1)!;
    await ok(editor, { action: 'layout.edit', blockId, ...content });
  };
  await addBlock('documents', { files: [pdf] });
  await addBlock('partners', { items: [{ titleFr: 'Partenaire fictif', url: 'https://example.invalid/partenaire' }] });
  assert.equal((await get('/site/media/' + pdf)).statusCode, 404);
  await ok(publisher, { action: 'layout.publish' });
  assert.match((await get('/?lang=fr')).body, /Règlement fictif<\/span><\/a> · PDF[\s\S]*href="https:\/\/example.invalid\/partenaire"/);
  const download = await get('/site/media/' + pdf);
  assert.equal(download.statusCode, 200);
  assert.match(String(download.headers['content-disposition']), /^attachment/);
  await refused(publisher, { action: 'media.remove', mediaId: pdf }, 'MEDIA_IN_USE');

  // The presentation is prepared as a draft; visitors keep the published one until it is published.
  await ok(editor, { action: 'settings.draft', enabled: true, heroTitleFr: 'Titre préparé', secondTarget: 'contact' });
  assert.doesNotMatch((await get('/?lang=fr')).body, /Titre préparé/);
  await refused(editor, { action: 'settings.publish' }, 'IDENTITY_ACCESS_DENIED');
  assert.match((await get('/communication?lang=fr', editor)).body, /Brouillon enregistré/);
  await ok(publisher, { action: 'settings.publish' });
  assert.match((await get('/?lang=fr')).body, /<h1>Titre préparé<\/h1>/);
  await refused(publisher, { action: 'settings.publish' }, 'REQUEST_STATE_CONFLICT');
  await ok(publisher, { action: 'settings.save', enabled: true, heroTitleFr: 'Bienvenue chez nous', secondTarget: 'contact' });

  // From the record itself, and in Arabic alone.
  assert.match((await get('/communication/agenda?lang=fr&source=' + sessionId, publisher)).body,
    new RegExp('id="s-' + sessionId + '" open'));
  await ok(publisher, { action: 'listing.save', sourceId: sessionId, kind: 'session', titleAr: 'حصة مفتوحة' });
  assert.match((await get('/site/agenda/' + sessionId)).body, /حصة مفتوحة/);
  await ok(publisher, listing);

  // A published question stays for the browser audit below.
  await ok(editor, { action: 'layout.add', type: 'faq' });
  const kept = [...(await get('/communication/blocks?lang=fr', editor)).body.matchAll(/name="blockId" value="([0-9a-f-]{36})"/g)].map((found) => found[1]!).at(-1)!;
  await ok(editor, { action: 'layout.edit', blockId: kept, items: [{ titleFr: 'Comment venir ?', titleAr: 'كيف', textFr: 'Par la porte principale.' }] });
  await ok(publisher, { action: 'layout.publish' });

  const browser = await chromium.launch({ executablePath, headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 375, height: 780 } });
    const screen = await context.newPage();
    screen.setDefaultTimeout(8000);
    const audit = async (path: string) => {
      await screen.goto(config.origin + path);
      const skip = screen.locator('a[href="#main"]');
      assert.equal(await skip.count(), 1, path);
      await skip.focus();
      await screen.keyboard.press('Enter');
      assert.equal(await screen.evaluate(() => document.activeElement?.id), 'main', path);
      assert.equal(await screen.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, path);
      const report = await new AxeBuilder({ page: screen }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      assert.deepEqual(report.violations.map((entry) => entry.id), [], path);
    };
    for (const lang of ['fr', 'ar']) {
      for (const path of ['/', '/site/news', '/site/events', '/site/news/' + post, '/site/pages/charte']) await audit(path + '?lang=' + lang);
    }
    assert.equal(await screen.locator('html').getAttribute('dir'), 'rtl');
    const [cookieName, cookieValue] = publisher.cookie.split('=');
    await context.addCookies([{ name: cookieName!, value: cookieValue!, url: config.origin }]);
    for (const lang of ['fr', 'ar']) {
      await audit('/communication?lang=' + lang + '&post=' + post);
      await audit('/communication/blocks?lang=' + lang);
      await screen.goto(config.origin + '/communication?lang=' + lang + '&post=' + post);
      await screen.locator('summary').filter({ hasText: lang === 'fr' ? 'Modèles de pages · Pro' : 'نماذج الصفحات · Pro' }).click();
      assert.equal(await screen.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'ED-045 ' + lang);
      const templatesReport = await new AxeBuilder({ page: screen }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      assert.deepEqual(templatesReport.violations.map((entry) => entry.id), [], 'ED-045 ' + lang);
    }
    const [chairCookie, chairToken] = chair.cookie.split('=');
    await context.addCookies([{ name: chairCookie!, value: chairToken!, url: config.origin }]);
    for (const lang of ['fr', 'ar']) await audit('/edition?lang=' + lang);
    // Pictures for human review, on both fictitious profiles. Nothing is asserted on them.
    const shots = process.env.NASSIJ_SHOTS;
    if (shots) {
      const profile = free ? 'association-gratuit' : 'csa-pro';
      const pages = { accueil: '/', calendrier: '/site/events', 'tableau-de-bord': '/dashboard', dossier: '/identity',
        famille: '/family', gouvernance: '/governance', publications: '/communication', blocs: '/communication/blocks',
        agenda: '/communication/agenda' };
      const [token, session] = publisher.cookie.split('=');
      for (const [width, device] of [[375, 'mobile'], [1280, 'ordinateur']] as const) {
        await screen.setViewportSize({ width, height: 800 });
        for (const lang of ['fr', 'ar']) {
          for (const [name, path] of Object.entries(pages)) {
            await context.clearCookies();
            if (!['accueil', 'calendrier'].includes(name)) {
              await context.addCookies([{ name: token!, value: session!, url: config.origin }]);
            }
            await screen.goto(config.origin + path + '?lang=' + lang);
            await screen.screenshot({ path: `${shots}/${profile}-${name}-${device}-${lang}.png`, fullPage: true });
          }
        }
      }
    }
  } finally {
    await browser.close();
  }

  // Without a valid licence nothing changes any more, and what was published stays readable.
  await pool.execute('UPDATE installation SET licence_token=? WHERE singleton=1', [expired]);
  await refused(publisher, draft, 'LICENCE_MUTATIONS_UNAVAILABLE');
  await refused(editor, { ...template, slug: 'modele-expire' }, 'LICENCE_MUTATIONS_UNAVAILABLE');
  assert.equal((await get('/site/news/' + post)).statusCode, 200);
}
