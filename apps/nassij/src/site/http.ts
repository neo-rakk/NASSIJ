import multipart from '@fastify/multipart';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { hasFeature, installedEdition } from '../identity/context.ts';
import { esc, language, t } from '../view.ts';
import type { Text } from '../view.ts';
import { communicationPage } from './admin-view.ts';
import { agendaPage } from './agenda-view.ts';
import { favourites, toggleFavourite } from './favourites.ts';
import { readListing } from './agenda.ts';
import { blocksPage } from './blocks-view.ts';
import { addMedia, assertReadable, operateSite, siteRights } from './commands.ts';
import { corners, densities, fonts, siteCommands } from './content.ts';
import { siteCommand } from './form.ts';
import { maxImageBytes } from './image.ts';
import {
  agendaRegister, currentSettings, editorRegister, landing, layoutRegister, mediaFile, menuPages, publishedPage, publishedSite, readPost, upcomingEvents, viewer,
  visiblePosts,
} from './queries.ts';
import type { Site, Viewer } from './queries.ts';
import { richText } from './text.ts';
import { siteCss, themeCss } from './theme.ts';
import { contentPage, eventsPage, landingPage, layout, listingPage, localised, newsPage, postPage } from './view.ts';
import type { Shell } from './view.ts';

const record = z.record(z.string(), z.string());
const identifier = z.object({ id: z.uuid() });
const html = 'text/html; charset=utf-8';
// The only pages that show images: the rest of the application keeps refusing every one.
const withImages = "default-src 'none'; img-src 'self'; style-src 'self'; font-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";
const perPage = 10;

export async function registerSite(
  app: FastifyInstance, pool: Pool, config: AssociationConfig, session: (request: FastifyRequest) => string | undefined,
  origin: (request: FastifyRequest) => Promise<void>,
) {
  const recette = config.mode === 'recette';
  const show = (reply: FastifyReply, content: string) =>
    reply.header('content-security-policy', withImages).type(html).send(content);
  const param = (request: FastifyRequest) => {
    const parsed = identifier.safeParse(request.params);
    if (!parsed.success) throw new RequestError(404, 'NOT_FOUND');
    return parsed.data.id;
  };
  const shell = async (request: FastifyRequest, site: Site, reader?: Viewer): Promise<Shell> => ({
    lang: visitorLanguage(request, site), recette, site, origin: config.origin,
    reader: reader ?? await viewer(pool, session(request)), pages: await menuPages(pool), branding: await publicBranding(pool, config),
  });

  app.get('/site/site.css', async (_request, reply) => reply.type('text/css; charset=utf-8').send(siteCss));
  app.get('/site/theme.css', async (_request, reply) => {
    const site = await publishedSite(pool);
    return reply.type('text/css; charset=utf-8').send(themeCss({ ...site.settings, accent: site.accent }));
  });
  // The colours and fonts of a preview, before anything is saved.
  app.get('/communication/theme.css', async (request, reply) => {
    await siteRights(pool, session(request));
    const charter = z.object({ accent: z.string().max(7).default(''), secondary: z.string().max(7).optional(),
      font: z.enum(fonts).default('system'), headingFont: z.enum(fonts).optional(), corners: z.enum(corners).optional(),
      density: z.enum(densities).optional() }).safeParse(request.query).data;
    if (!charter) throw new RequestError(404, 'NOT_FOUND');
    return reply.type('text/css; charset=utf-8').send(themeCss(charter));
  });
  app.get('/site/news', async (request, reply) => {
    const site = await publishedSite(pool);
    const page = z.object({ page: z.coerce.number().int().min(1).max(1000) }).safeParse(request.query).data?.page ?? 1;
    const reader = await viewer(pool, session(request));
    const posts = await visiblePosts(pool, reader, perPage + 1, (page - 1) * perPage);
    return show(reply, newsPage(await shell(request, site, reader), posts.slice(0, perPage), page, posts.length > perPage));
  });
  app.get('/site/events', async (request, reply) => {
    const site = await publishedSite(pool);
    const reader = await viewer(pool, session(request));
    return show(reply, eventsPage(await shell(request, site, reader), await upcomingEvents(pool, reader, 60),
      favourites(request.headers.cookie)));
  });
  app.get('/site/news/:id', async (request, reply) => {
    const site = await publishedSite(pool);
    const reader = await viewer(pool, session(request));
    const post = await readPost(pool, reader, param(request));
    const [media] = await pool.execute<(RowDataPacket & { alt_fr: string; alt_ar: string | null })[]>(
      'SELECT alt_fr,alt_ar FROM site_media WHERE id=? AND removed_at IS NULL', [post.media_id ?? '']);
    if (!media.length) post.media_id = null;
    return show(reply, postPage(await shell(request, site, reader), post,
      localised(visitorLanguage(request, site), media[0]?.alt_fr, media[0]?.alt_ar).text));
  });
  app.get('/site/pages/:slug', async (request, reply) => {
    const site = await publishedSite(pool);
    const slug = z.object({ slug: z.string().max(60) }).parse(request.params).slug;
    const page = await publishedPage(pool, slug);
    return show(reply, contentPage(await shell(request, site), page));
  });
  app.get('/site/media/:id', async (request, reply) => {
    const file = await mediaFile(pool, await viewer(pool, session(request)), session(request), param(request),
      (request.query as { taille?: string }).taille === 'mini');
    // A document is saved, never run inside the site.
    if (file.mime === 'application/pdf') reply.header('Content-Disposition', 'attachment; filename="document.pdf"');
    return reply.type(file.mime).send(file.content);
  });

  app.get('/communication', async (request, reply) => {
    const query = z.object({ post: z.uuid().optional(), page: z.uuid().optional(), error: z.string().max(50).optional() })
      .safeParse(request.query).data ?? {};
    const register = await editorRegister(pool, session(request), query.page);
    const { rights } = await installedEdition(pool, config);
    return show(reply, communicationPage(language(request.query), recette,
      register, query, query.error,
      hasFeature(rights, 'ED-054'), hasFeature(rights, 'ED-045')));
  });
  const back = async (request: FastifyRequest, reply: FastifyReply, operation: () => Promise<string | void>,
    target = '/communication') => {
    let suffix = '';
    try {
      suffix = (await operation()) ?? '';
    } catch (error) {
      if (!(error instanceof RequestError)) throw error;
      suffix = '&error=' + error.code;
    }
    return reply.redirect(target + '?lang=' + language(request.query) + suffix, 303);
  };
  // Two long texts, percent-encoded Arabic included.
  const submit = { preHandler: origin, bodyLimit: 256 * 1024, config: { rateLimit: { max: 60, timeWindow: '1 minute' } } };
  app.post('/site/favourite', submit, async (request, reply) => {
    await publishedSite(pool);
    const id = z.object({ id: z.uuid() }).safeParse(request.body);
    if (!id.success) throw new RequestError(422, 'INVALID_INPUT');
    reply.header('Set-Cookie', toggleFavourite(request.headers.cookie, id.data.id, config.origin.startsWith('https:')));
    return reply.redirect('/site/events?lang=' + language(request.query), 303);
  });
  // A language chosen on the public pages is remembered in the visitor's browser only.
  app.addHook('onRequest', async (request, reply) => {
    const chosen = chosenLanguage(request.query);
    const path = request.url.split('?')[0]!;
    if (chosen && request.method === 'GET' && (path === '/' || path.startsWith('/site/'))) {
      reply.header('Set-Cookie', 'nassij-langue=' + chosen + '; Path=/; SameSite=Lax; Max-Age=15552000' +
        (config.origin.startsWith('https:') ? '; Secure' : ''));
    }
  });
  app.get('/site/agenda/:id', async (request, reply) => {
    const id = z.uuid().safeParse((request.params as { id: string }).id);
    if (!id.success) throw new RequestError(404, 'NOT_FOUND');
    const site = await publishedSite(pool);
    const reader = await viewer(pool, session(request));
    const listing = await readListing(pool, reader.member, id.data);
    return show(reply, listingPage(await shell(request, site, reader), listing));
  });
  app.get('/communication/agenda', async (request, reply) => {
    const error = z.object({ error: z.string().max(50) }).safeParse(request.query).data?.error;
    const source = z.object({ source: z.uuid() }).safeParse(request.query).data?.source;
    return show(reply, agendaPage(language(request.query), recette, await agendaRegister(pool, session(request)), error, source));
  });
  app.get('/communication/agenda/preview/:id', async (request, reply) => {
    await agendaRegister(pool, session(request));
    const id = z.uuid().safeParse((request.params as { id: string }).id);
    if (!id.success) throw new RequestError(404, 'NOT_FOUND');
    const site = (await currentSettings(pool))!;
    const listing = await readListing(pool, true, id.data, true);
    return show(reply, listingPage({ ...await shell(request, site), preview: { theme: '/site/theme.css' } }, listing));
  });
  app.get('/communication/blocks', async (request, reply) => {
    const error = z.object({ error: z.string().max(50) }).safeParse(request.query).data?.error;
    return show(reply, blocksPage(language(request.query), recette, await layoutRegister(pool, session(request)), error));
  });
  app.get('/communication/blocks/preview', async (request, reply) => {
    const register = await layoutRegister(pool, session(request));
    const site: Site = { ...register.site, settings: { ...register.site.settings, blocks: register.blocks } };
    const reader = { signedIn: false, member: false };
    return show(reply, landingPage({ lang: visitorLanguage(request, site), recette, site, reader,
      pages: await menuPages(pool), branding: await publicBranding(pool, config), preview: { theme: '/communication/theme.css?' +
        esc(new URLSearchParams({ accent: site.accent, font: site.settings.font }).toString()) } },
    await landing(pool, config, reader)));
  });
  app.post('/communication/command', submit, async (request, reply) => {
    const action = record.safeParse(request.body).data?.action ?? '';
    const target = action.startsWith('layout.') ? '/communication/blocks'
      : action.startsWith('listing.') ? '/communication/agenda' : '/communication';
    return back(request, reply, async () => {
      const parsed = record.safeParse(request.body);
      if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
      const command = siteCommand(parsed.data);
      const { id } = await operateSite(pool, config, command, session(request));
      return command.action === 'page.template' ? '&page=' + encodeURIComponent(id) : '';
    }, target);
  });
  // Renders the home page with the settings of the form, without recording them.
  app.post('/communication/preview', submit, async (request, reply) => {
    const lang = language(request.query);
    const rights = await siteRights(pool, session(request));
    if (!rights.publish && !rights.edit) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    const form = record.safeParse(request.body);
    // The preview button carries no action of its own.
    const data = form.success ? siteCommands.safeParse(siteCommand({ ...form.data, action: 'settings.save' })).data : undefined;
    if (data?.action !== 'settings.save') return reply.redirect('/communication?lang=' + lang + '&error=INVALID_INPUT', 303);
    const settings: Omit<typeof data, 'action'> & { action?: string } = { ...data };
    delete settings.action;
    const branding = await publicBranding(pool, config);
    try {
      if (settings.hideNassijSignature !== undefined && !branding.editable) {
        throw new RequestError(409, 'PRO_FEATURE_REQUIRED');
      }
      assertReadable(settings);
    } catch (error) {
      if (!(error instanceof RequestError)) throw error;
      return reply.redirect('/communication?lang=' + lang + '&error=' + error.code, 303);
    }
    const stored = (await currentSettings(pool))!;
    const site: Site = { ...stored, settings: { ...settings, blocks: stored.settings.blocks },
      accent: settings.accent ?? stored.accent };
    const theme = new URLSearchParams(Object.entries({ accent: site.accent, secondary: settings.secondary,
      font: settings.font, headingFont: settings.headingFont,
      corners: settings.corners, density: settings.density }).flatMap(([key, value]) => value ? [[key, value]] : []));
    const reader = { signedIn: false, member: false };
    return show(reply, landingPage({ lang, recette, site, reader, pages: await menuPages(pool), branding,
      preview: { theme: '/communication/theme.css?' + esc(theme.toString()) } }, await landing(pool, config, reader)));
  });
  // Shows the written text as visitors would read it, without recording it.
  app.post('/communication/preview-text', submit, async (request, reply) => {
    const lang = language(request.query);
    const rights = await siteRights(pool, session(request));
    if (!rights.edit && !rights.publish) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    const form = record.safeParse(request.body);
    if (!form.success) throw new RequestError(422, 'INVALID_INPUT');
    const part = (code: 'Fr' | 'Ar', direction: string) => form.data['body' + code]?.trim()
      ? `<article lang="${code.toLowerCase()}" dir="${direction}"><h1>${esc(form.data['title' + code] ?? '')}</h1>` +
        richText(form.data['body' + code]!.slice(0, 12_000)) + '</article>'
      : '';
    const site = (await currentSettings(pool))!;
    const theme = new URLSearchParams({ accent: site.accent, font: site.settings.font });
    return show(reply, `<!doctype html><html lang="${lang}" dir="${lang === 'ar' ? 'rtl' : 'ltr'}"><head><meta charset="utf-8">` +
      `<meta name="viewport" content="width=device-width, initial-scale=1"><title>${t(lang, ['Aperçu', 'معاينة'])}</title>` +
      `<link rel="stylesheet" href="/ui/ui.css"><link rel="stylesheet" href="/site/site.css">` +
      `<link rel="stylesheet" href="/communication/theme.css?${esc(theme.toString())}"></head><body class="site">` +
      `<p class="preview">${t(lang, ['Aperçu non enregistré', 'معاينة غير محفوظة'])}</p><div class="wrap body">` +
      (part('Fr', 'ltr') + part('Ar', 'rtl')) + '</div></body></html>');
  });
  app.post('/api/v1/site/commands', submit, async (request) => operateSite(pool, config, request.body, session(request)));

  await app.register(async (scope) => {
    await scope.register(multipart, { limits: { fileSize: maxImageBytes, files: 1, fields: 4, fieldSize: 1024, parts: 5 } });
    scope.post('/communication/media', { preHandler: origin, config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
      async (request, reply) => back(request, reply, async () => {
        if (!request.isMultipart()) throw new RequestError(415, 'INVALID_INPUT');
        const fields: Record<string, string> = {};
        let file: Buffer | undefined;
        try {
          for await (const part of request.parts()) {
            if (part.type === 'file') file = await part.toBuffer();
            else if (typeof part.value === 'string') fields[part.fieldname] = part.value;
          }
        } catch (error) {
          if ((error as { statusCode?: number }).statusCode === 413) throw new RequestError(413, 'DOCUMENT_TOO_LARGE');
          throw error;
        }
        if (!file?.length) throw new RequestError(422, 'DOCUMENT_MISSING');
        await addMedia(pool, config, fields, file, session(request));
      }));
  });
}

// A visitor keeps the language carried by the links; without one, the association's own default applies.
const chosenLanguage = (query: unknown) =>
  typeof query === 'object' && query !== null && 'lang' in query && (query.lang === 'fr' || query.lang === 'ar')
    ? query.lang : undefined;
const rememberedLanguage = (cookie: string | undefined) => /(?:^|;\s*)nassij-langue=(fr|ar)(?:;|$)/.exec(cookie ?? '')?.[1] as
  'fr' | 'ar' | undefined;
const visitorLanguage = (request: { query: unknown; headers: { cookie?: string | undefined } }, site: Site) =>
  chosenLanguage(request.query) ?? rememberedLanguage(request.headers.cookie) ?? site.settings.defaultLang;

export async function publicBranding(pool: Pool, config: AssociationConfig) {
  const { edition, rights } = await installedEdition(pool, config);
  return { optional: edition === 'pro', editable: hasFeature(rights, 'ED-054'), url: config.officialSite };
}

// Public pages of other modules wear the association's own header once its site is online.
export async function publicFrame(pool: Pool, config: AssociationConfig, token: string | undefined, query: unknown) {
  const site = await currentSettings(pool);
  if (!site?.settings.enabled) return undefined;
  const shell: Shell = { lang: language(query), recette: config.mode === 'recette', site,
    reader: await viewer(pool, token), pages: await menuPages(pool), branding: await publicBranding(pool, config) };
  return {
    csp: withImages,
    // The title arrives escaped for the heading; the tab names the section.
    render: (title: Text, content: string, route: string) => layout(shell, route,
      t(shell.lang, ['Inscriptions', 'التسجيلات']), `<h1>${t(shell.lang, title)}</h1>` + content),
  };
}

// "/" belongs to the public site once it is switched on; until then it stays the sign-in page.
export async function homePage(
  pool: Pool, config: AssociationConfig, token: string | undefined, query: unknown, cookie?: string,
) {
  const site = await currentSettings(pool);
  if (!site?.settings.enabled) return undefined;
  const reader = await viewer(pool, token);
  return {
    csp: withImages,
    html: landingPage({ lang: visitorLanguage({ query, headers: { cookie } }, site), recette: config.mode === 'recette', site, reader, origin: config.origin,
      pages: await menuPages(pool),
      branding: await publicBranding(pool, config) },
      await landing(pool, config, reader)),
  };
}
