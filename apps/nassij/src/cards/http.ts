import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import multipart from '@fastify/multipart';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import QRCode from 'qrcode';
import { z } from 'zod';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { currentSettings } from '../site/queries.ts';
import { esc, language, page, t } from '../view.ts';
import { cameraScript } from './camera.ts';
import { operateProCard, proCardDesk, readerAccess, readerDiagnostic } from './pro.ts';
import { equipmentDesk, operateEquipment } from './equipment.ts';
import { equipmentPage, equipmentTitle } from './equipment-view.ts';
import { photoBytes } from './photo.ts';
import { accessStatistics } from './statistics.ts';
import { operateScanner, scannerAdvanced, scannerDesk, scannerRegister, scannerVerify } from './scanners.ts';
import { currentTemplate, templateAdministrator, updateTemplate } from './template.ts';
import { cardRetentionDesk, operateCardRetention } from './retention.ts';
import { retentionPage, retentionTitle } from './retention-view.ts';
import { ticketAdmin,operateTicket,myTickets,ticketForDisplay } from './tickets.ts';
import { ticketAdminPage,myTicketPage,printTicket,ticketStyle,ticketTitle } from './ticket-view.ts';
import { templatePage, templateTitle } from './template-view.ts';
import type { Card } from './service.ts';
import { hasFeature, installedEdition } from '../identity/context.ts';
import { scannerAdminPage, scannerAdminTitle, scannerPage, scannerTitle } from './scanner-view.ts';
import { cardDesk, cardPeople, cardPerson, cardState, manageCard, memberId, readCard, readPhoto, submitPhoto, verifyCard } from './service.ts';
import { diagnosticCode, encodeCard } from './token.ts';
import { deskPage, memberCardPage, printCards, proPage, statisticsPage, style, title } from './view.ts';

const json = z.record(z.string(), z.string());
const require = createRequire(import.meta.url);
const params = z.object({ id: memberId });
const idOf = (request: FastifyRequest) => {
  const parsed = params.safeParse(request.params);
  if (!parsed.success) throw new RequestError(404, 'NOT_FOUND');
  return parsed.data.id;
};
const coordinates = z.object({ x: z.coerce.number().int().min(0).max(100).default(50),
  y: z.coerce.number().int().min(0).max(100).default(50) });

export async function registerCards(app: FastifyInstance, pool: Pool, config: AssociationConfig,
  session: (request: FastifyRequest) => string | undefined, origin: (request: FastifyRequest) => Promise<void>) {
  const recette = config.mode === 'recette';
  const photosEnabled = recette || Boolean(config.cardPhotoPolicy);
  const html = 'text/html; charset=utf-8';
  const simple = { preHandler: origin, config: { rateLimit: { max: 45, timeWindow: '1 minute' } } };
  const photoLimit = { preHandler: origin, config: { rateLimit: { max: 6, timeWindow: '1 minute' } } };
  const layout = (request: FastifyRequest, heading: typeof title, main: string, route: string) => {
    const rendered = page(language(request.query), heading, main, recette, route);
    return rendered.replace('</head>', '<link rel="stylesheet" href="/cards/cards.css"></head>')
      .replace('</body>', '<script src="/cards/qr-reader.js" defer></script><script src="/cards/camera.js" defer></script></body>');
  };
  app.get('/cards/cards.css', async (request, reply) => {
    const query = z.object({ paper: z.literal('a4').optional(), print: z.literal('1').optional() }).safeParse(request.query);
    const accent = query.data?.print && session(request) ? (await currentTemplate(pool,config)).accent ?? (await currentSettings(pool))?.accent : undefined;
    const colour = accent && /^#[0-9a-f]{6}$/i.test(accent) ? accent : undefined;
    return reply.type('text/css; charset=utf-8').send(style(query.data?.paper === 'a4', colour));
  });
  app.get('/cards/camera.js', async (_request, reply) => reply.type('application/javascript').send(cameraScript));
  let qrReader: Promise<string> | undefined;
  app.get('/cards/qr-reader.js', async (_request, reply) => reply.type('application/javascript')
    .send(await (qrReader ??= readFile(require.resolve('jsqr'), 'utf8'))));
  // The dedicated scan desk alone makes same-origin background form submissions.
  // Retain the shared restrictive policy on every other route and no external destinations.
  const scanCsp = (reply: FastifyReply) => {
    const policy = reply.getHeader('content-security-policy');
    if (typeof policy === 'string') reply.header('content-security-policy', policy+"; connect-src 'self'");
  };
  app.get('/scan', async (request, reply) => {
    scanCsp(reply);
    const lang = language(request.query);
    try {
      const data = await scannerDesk(pool, config, session(request));
      return reply.header('Cache-Control', 'no-store').type(html).send(layout(request, scannerTitle, scannerPage(lang,data), '/scan'));
    } catch (error) {
      if (!(error instanceof RequestError)) throw error;
      return reply.code(error.status).header('Cache-Control', 'no-store').type(html).send(layout(request, scannerTitle,
        scannerPage(lang, undefined, undefined, error.code), '/scan'));
    }
  });
  app.post('/scan', simple, async (request, reply) => {
    scanCsp(reply);
    const lang = language(request.query);
    try {
      const result = await scannerVerify(pool, config, session(request), request.body);
      return reply.header('Cache-Control', 'no-store').type(html).send(layout(request, scannerTitle, scannerPage(lang, await scannerDesk(pool,config,session(request)), result), '/scan'));
    } catch (error) {
      if (!(error instanceof RequestError)) throw error;
      return reply.code(error.status).header('Cache-Control', 'no-store').type(html).send(layout(request, scannerTitle,
        scannerPage(lang, undefined, undefined, error.code), '/scan'));
    }
  });
  app.post('/api/v1/scan', simple, async (request, reply) =>
    reply.header('Cache-Control', 'no-store').send(await scannerVerify(pool, config, session(request), request.body)));
  app.post('/scan/advanced', simple, async (request, reply) => {
    scanCsp(reply);
    const lang = language(request.query);
    const data = await scannerDesk(pool,config,session(request));
    const selected = z.object({scope:z.string()}).safeParse(request.body).data?.scope;
    const safeSelection = data.scopes.some((item)=>item.kind+':'+item.id===selected) ? selected : undefined;
    try {
      const result = await scannerAdvanced(pool,config,session(request),request.body);
      return reply.header('Cache-Control','no-store').type(html).send(layout(request,scannerTitle,
        scannerPage(lang,await scannerDesk(pool,config,session(request)),undefined,undefined,{result,selected:safeSelection}),'/scan'));
    } catch (error) {
      if (!(error instanceof RequestError)) throw error;
      return reply.code(error.status).header('Cache-Control','no-store').type(html).send(layout(request,scannerTitle,
        scannerPage(lang,await scannerDesk(pool,config,session(request)),undefined,error.code,{selected:safeSelection}),'/scan'));
    }
  });
  app.post('/api/v1/scan/advanced', simple, async (request,reply) =>
    reply.header('Cache-Control','no-store').send(await scannerAdvanced(pool,config,session(request),request.body)));
  app.get('/cards/scanners', async (request, reply) => {
    const search = z.object({q:z.string().trim().max(120).default('')}).safeParse(request.query);
    if (!search.success) throw new RequestError(422,'INVALID_INPUT');
    const data = await scannerRegister(pool, config, session(request),search.data.q);
    return reply.header('Cache-Control', 'no-store').type(html).send(layout(request, scannerAdminTitle,
      scannerAdminPage(language(request.query), data), '/cards/scanners'));
  });
  app.post('/cards/scanners', simple, async (request, reply) => {
    await scannerRegister(pool, config, session(request));
    let invitation: string | undefined;
    let error: string | undefined;
    try {
      const parsed = json.safeParse(request.body);
      if (!parsed.success) throw new RequestError(422,'INVALID_INPUT');
      const payload = parsed.data;
      if (payload.action === 'scope.add' && payload.scope !== undefined) {
        const [kind,target] = (payload.scope ?? '').split(':');
        delete payload.scope;
        if (kind && target) {payload.kind=kind;payload.target=target;}
      }
      for (const field of ['startsAt','endsAt']) {
        const value = payload[field];
        if (value === undefined) continue;
        if (!value) { delete payload[field]; continue; }
        // Form values are Algerian civil time; API values remain explicit UTC.
        if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?$/.test(value)) throw new RequestError(422,'INVALID_DATE_RANGE');
        const local = value.length === 16 ? value+':00' : value;
        if (!z.iso.datetime().safeParse(local+'Z').success) throw new RequestError(422,'INVALID_DATE_RANGE');
        payload[field] = new Date(local+'+01:00').toISOString();
      }
      const result = await operateScanner(pool, config, session(request), payload);
      if ('invitation' in result) invitation = result.invitation;
    } catch (failure) {
      if (!(failure instanceof RequestError)) throw failure;
      error = failure.code;
    }
    return reply.header('Cache-Control', 'no-store').type(html).send(layout(request, scannerAdminTitle,
      scannerAdminPage(language(request.query), await scannerRegister(pool, config, session(request)), invitation, error), '/cards/scanners'));
  });
  app.post('/api/v1/cards/scanners', simple, async (request, reply) =>
    reply.header('Cache-Control', 'no-store').send(await operateScanner(pool, config, session(request), request.body)));
  app.get('/cards/equipment',async (request,reply)=>{
    const search=z.object({q:z.string().trim().max(120).default('')}).safeParse(request.query);
    if(!search.success) throw new RequestError(422,'INVALID_INPUT');
    const data=await equipmentDesk(pool,config,session(request),search.data.q);
    return reply.header('Cache-Control','no-store').type(html).send(layout(request,equipmentTitle,equipmentPage(language(request.query),data),'/cards/equipment'));
  });
  app.get('/cards/equipment/diagnostic.png',async (request,reply)=>{
    await equipmentDesk(pool,config,session(request));
    return reply.header('Cache-Control','no-store').type('image/png').send(await QRCode.toBuffer(diagnosticCode));
  });
  app.post('/cards/equipment',simple,async (request,reply)=>{
    await equipmentDesk(pool,config,session(request));
    let error:string|undefined;
    let result:{accepted:boolean}|undefined;
    try{
      const parsed=json.safeParse(request.body);
      if(!parsed.success) throw new RequestError(422,'INVALID_INPUT');
      const input=Object.fromEntries(Object.entries(parsed.data).filter(([,value])=>value!==''));
      const outcome=await operateEquipment(pool,config,session(request),input);
      if('accepted' in outcome&&typeof outcome.accepted==='boolean') result={accepted:outcome.accepted};
    }catch(failure){
      if(!(failure instanceof RequestError)) throw failure;
      error=failure.code;
    }
    return reply.header('Cache-Control','no-store').type(html).send(layout(request,equipmentTitle,
      equipmentPage(language(request.query),await equipmentDesk(pool,config,session(request)),error,result),'/cards/equipment'));
  });
  app.get('/api/v1/cards/equipment',async (request,reply)=>{
    const search=z.object({q:z.string().trim().max(120).default('')}).safeParse(request.query);
    if(!search.success) throw new RequestError(422,'INVALID_INPUT');
    return reply.header('Cache-Control','no-store').send(await equipmentDesk(pool,config,session(request),search.data.q));
  });
  app.post('/api/v1/cards/equipment',simple,async (request,reply)=>
    reply.header('Cache-Control','no-store').send(await operateEquipment(pool,config,session(request),request.body)));
  app.post('/api/v1/cards/reader/diagnostic',{config:{rateLimit:{max:30,timeWindow:'1 minute'}}},async (request,reply)=>
    reply.header('Cache-Control','no-store').send(await readerDiagnostic(pool,config,request.headers.authorization,request.body)));
  app.get('/cards/pro', async (request, reply) => {
    const data = await proCardDesk(pool, config, session(request));
    return reply.type(html).send(layout(request, ['Pointage et accès', 'الحضور والدخول'],
      proPage(language(request.query), data), '/cards/pro'));
  });
  app.get('/cards/pro/statistics', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (request, reply) => {
    const data = await accessStatistics(pool, config, session(request), request.query);
    return reply.header('Cache-Control', 'no-store').type(html).send(layout(request,
      ['Statistiques d’accès', 'إحصاءات الدخول'], statisticsPage(language(request.query), data), '/cards/pro'));
  });
  app.get('/api/v1/cards/statistics', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (request, reply) => {
    const data = await accessStatistics(pool, config, session(request), request.query);
    return reply.header('Cache-Control', 'no-store').send(data);
  });
  app.post('/cards/pro', simple, async (request, reply) => {
    await proCardDesk(pool, config, session(request));
    const parsed = json.safeParse(request.body);
    if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
    const form = Object.fromEntries(Object.entries(parsed.data).filter(([, value]) => value !== ''));
    const targetField = typeof form.scope === 'string' ? form.scope : '';
    if (form.action === 'point.add') {
      form.target = form['scope_' + targetField] ?? '';
      if (!form.target) delete form.target;
      for (const field of ['scope_person','scope_group','scope_offer']) delete form[field];
    }
    let result: Awaited<ReturnType<typeof operateProCard>> | undefined;
    let error: string | undefined;
    try { result = await operateProCard(pool, config, session(request), form); }
    catch (failure) {
      if (!(failure instanceof RequestError)) throw failure;
      error = failure.code;
    }
    return reply.type(html).send(layout(request, ['Pointage et accès', 'الحضور والدخول'],
      proPage(language(request.query), await proCardDesk(pool, config, session(request)), result, error,
        { action: form.action ?? '', target: form.target ?? form.point ?? '' }), '/cards/pro'));
  });
  app.post('/api/v1/cards/pro', simple, async (request) => operateProCard(pool, config, session(request), request.body));
  app.post('/api/v1/cards/reader', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (request) =>
    readerAccess(pool, config, request.headers.authorization, request.body));
  const hasAdvancedDesk = (request: FastifyRequest) => proCardDesk(pool, config, session(request)).then(() => true, (error: unknown) => {
    if (error instanceof RequestError && [403,409].includes(error.status)) return false;
    throw error;
  });
  app.get('/cards', async (request, reply) => {
    const desk = await cardDesk(pool, session(request));
    const lang = language(request.query);
    const advanced = await hasAdvancedDesk(request);
    return reply.type(html).send(layout(request, title,
      deskPage(lang, desk, await cardPeople(pool, desk.actor, desk.manage), undefined, advanced), '/cards'));
  });
  app.post('/cards/verify', simple, async (request, reply) => {
    const code = z.object({ code: z.string().trim().max(100) }).safeParse(request.body);
    if (!code.success) throw new RequestError(422, 'INVALID_INPUT');
    const desk = await cardDesk(pool, session(request));
    const result = await verifyCard(pool, config, session(request), code.data.code);
    return reply.type(html).send(layout(request, title, deskPage(language(request.query), desk,
      await cardPeople(pool, desk.actor, desk.manage), result, await hasAdvancedDesk(request)), '/cards'));
  });
  app.post('/api/v1/cards/verify', simple, async (request) => {
    const code = z.object({ code: z.string().trim().max(100) }).safeParse(request.body);
    if (!code.success) throw new RequestError(422, 'INVALID_INPUT');
    return verifyCard(pool, config, session(request), code.data.code);
  });
  app.get('/cards/member/:id', async (request, reply) => {
    const id = idOf(request);
    const desk = await cardDesk(pool, session(request));
    const data = await cardPerson(pool, desk.actor, id);
    const error = z.object({ error: z.string().max(50) }).safeParse(request.query).data?.error;
    return reply.type(html).send(layout(request, [esc(data.name), esc(data.name)],
      memberCardPage(language(request.query), id, data, desk.manage, photosEnabled, error), '/cards/member/' + id));
  });
  app.post('/cards/command', simple, async (request, reply) => {
    const form = json.safeParse(request.body);
    if (!form.success) throw new RequestError(422, 'INVALID_INPUT');
    const person = memberId.safeParse(form.data.person);
    if (!person.success) throw new RequestError(422, 'INVALID_INPUT');
    let error = '';
    try {
      await manageCard(pool, config, session(request), form.data);
    } catch (failure) {
      if (!(failure instanceof RequestError)) throw failure;
      error = '&error=' + failure.code;
    }
    return reply.redirect('/cards/member/' + person.data + '?lang=' + language(request.query) + error, 303);
  });
  app.post('/api/v1/cards/commands', simple, async (request) => ({ person: await manageCard(pool, config, session(request), request.body) }));
  app.get('/cards/retention',async(request,reply)=>{
    const data=await cardRetentionDesk(pool,config,session(request));
    return reply.header('Cache-Control','no-store').type(html).send(layout(request,retentionTitle,
      retentionPage(language(request.query),data),'/cards/retention'));
  });
  app.post('/cards/retention',simple,async(request,reply)=>{
    await cardRetentionDesk(pool,config,session(request));
    let error:string|undefined;
    let status=200;
    try{
      const parsed=json.safeParse(request.body);
      if(!parsed.success) throw new RequestError(422,'INVALID_INPUT');
      const payload:Record<string,unknown>={...parsed.data};
      if(payload.action==='policy.set') payload.days=Number(payload.days);
      await operateCardRetention(pool,config,session(request),payload);
    }catch(failure){
      if(!(failure instanceof RequestError)) throw failure;
      error=failure.code;
      status=failure.status;
    }
    return reply.code(status).header('Cache-Control','no-store').type(html).send(layout(request,retentionTitle,
      retentionPage(language(request.query),await cardRetentionDesk(pool,config,session(request)),error,!error),'/cards/retention'));
  });
  app.get('/api/v1/cards/retention',async(request,reply)=>
    reply.header('Cache-Control','no-store').send(await cardRetentionDesk(pool,config,session(request))));
  app.post('/api/v1/cards/retention',simple,async(request,reply)=>
    reply.header('Cache-Control','no-store').send(await operateCardRetention(pool,config,session(request),request.body)));
  app.get('/cards/ticket.css',async(_request,reply)=>reply.type('text/css; charset=utf-8').send(ticketStyle));
  app.get('/cards/tickets',async(request,reply)=>{
    const offer=z.object({offer:z.uuid().optional()}).safeParse(request.query);
    if(!offer.success)throw new RequestError(422,'INVALID_INPUT');
    const data=await ticketAdmin(pool,config,session(request),offer.data.offer);
    return reply.header('Cache-Control','no-store').type(html).send(layout(request,ticketTitle,ticketAdminPage(language(request.query),data),'/cards/tickets'));
  });
  app.post('/cards/tickets',simple,async(request,reply)=>{
    const parsed=json.safeParse(request.body);if(!parsed.success)throw new RequestError(422,'INVALID_INPUT');
    const {backOffer,...payload}=parsed.data;
    if(!z.uuid().safeParse(backOffer).success)throw new RequestError(422,'INVALID_INPUT');
    let error:string|undefined,status=200;
    try{await operateTicket(pool,config,session(request),payload);}
    catch(failure){if(!(failure instanceof RequestError))throw failure;error=failure.code;status=failure.status;}
    const data=await ticketAdmin(pool,config,session(request),backOffer);
    return reply.code(status).header('Cache-Control','no-store').type(html).send(layout(request,ticketTitle,ticketAdminPage(language(request.query),data,error),'/cards/tickets'));
  });
  app.post('/api/v1/cards/tickets',simple,async(request,reply)=>
    reply.header('Cache-Control','no-store').send(await operateTicket(pool,config,session(request),request.body)));
  app.get('/cards/tickets/mine',async(request,reply)=>
    reply.header('Cache-Control','no-store').type(html).send(layout(request,ticketTitle,myTicketPage(language(request.query),await myTickets(pool,config,session(request))),'/cards/tickets/mine')));
  app.get('/cards/tickets/show/:id',async(request,reply)=>
    reply.header('Cache-Control','no-store').type(html).send(await printTicket(language(request.query),
      await ticketForDisplay(pool,config,{session:session(request)},idOf(request)))));
  app.get('/cards/template',async(request,reply)=>{
    await templateAdministrator(pool,session(request));
    const available=hasFeature((await installedEdition(pool,config)).rights,'ED-024');
    return reply.type(html).send(layout(request,templateTitle,templatePage(language(request.query),await currentTemplate(pool,config),available),'/cards/template'));
  });
  app.post('/cards/template',simple,async(request,reply)=>{
    await templateAdministrator(pool,session(request));
    let error:string|undefined;
    try{
      const parsed=json.safeParse(request.body);
      if(!parsed.success) throw new RequestError(422,'INVALID_INPUT');
      const input={...parsed.data};
      if(input.accent==='') delete input.accent;
      await updateTemplate(pool,config,session(request),input);
    }catch(failure){
      if(!(failure instanceof RequestError)) throw failure;
      error=failure.code;
    }
    const available=hasFeature((await installedEdition(pool,config)).rights,'ED-024');
    return reply.type(html).send(layout(request,templateTitle,templatePage(language(request.query),await currentTemplate(pool,config),available,error,!error),'/cards/template'));
  });
  app.post('/api/v1/cards/template',simple,async(request,reply)=>
    reply.header('Cache-Control','no-store').send(await updateTemplate(pool,config,session(request),request.body)));
  app.get('/cards/template/preview',async(request,reply)=>{
    await templateAdministrator(pool,session(request));
    const lang=language(request.query),site=await currentSettings(pool),model=await currentTemplate(pool,config);
    const sample={id:'00000000-0000-4000-8000-000000000000',person_id:'00000000-0000-4000-8000-000000000001',
      membership_id:'00000000-0000-4000-8000-000000000002',organisation_id:site?.organisationId??'',name:t(lang,['Personne fictive','شخص افتراضي']),
      issued_at:'2026-01-01',expires_on:'2099-12-31',state:'issued',active_membership:1,has_photo:0} as Card;
    return reply.header('Cache-Control','no-store').type(html).send(printCards(lang,[sample],site?.name??'NASSIJ',Boolean(site?.settings.logoId||site?.settings.logoArId),false,model,true));
  });
  app.get('/cards/template/preview-qr.png',async(request,reply)=>{
    await templateAdministrator(pool,session(request));
    return reply.header('Cache-Control','no-store').type('image/png').send(await QRCode.toBuffer(diagnosticCode));
  });
  app.get('/cards/show/:id', async (request, reply) => {
    const desk = await cardDesk(pool, session(request));
    const card = await readCard(pool, desk.actor, idOf(request));
    const site = await currentSettings(pool);
    const a4 = z.object({ paper: z.literal('a4') }).safeParse(request.query).success;
    return reply.type(html).send(printCards(language(request.query), [card], site?.name ?? 'NASSIJ',
      Boolean(site?.settings.logoId || site?.settings.logoArId), a4,await currentTemplate(pool,config)));
  });
  app.get('/cards/show/:id/qr.png', async (request, reply) => {
    const desk = await cardDesk(pool, session(request));
    const card = await readCard(pool, desk.actor, idOf(request));
    if (cardState(card) !== 'active') throw new RequestError(404,'NOT_FOUND');
    return reply.type('image/png').send(await QRCode.toBuffer(encodeCard(config.identityKey, config.installationId, card.id),
      { errorCorrectionLevel: 'M', margin: 4, width: 400 }));
  });
  app.post('/cards/print', simple, async (request, reply) => {
    const desk = await cardDesk(pool, session(request));
    if (!desk.manage) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    const result = z.object({ ids: z.string().max(900) }).safeParse(request.body);
    if (!result.success) throw new RequestError(422, 'INVALID_INPUT');
    const requested = z.array(memberId).min(1).max(24).safeParse(result.data.ids.split(/[\s,]+/).filter(Boolean));
    if (!requested.success) throw new RequestError(422, 'INVALID_INPUT');
    const rows = [];
    for (const id of new Set(requested.data)) rows.push(await readCard(pool, desk.actor, id));
    const site = await currentSettings(pool);
    return reply.type(html).send(printCards(language(request.query), rows, site?.name ?? 'NASSIJ',
      Boolean(site?.settings.logoId || site?.settings.logoArId), true,await currentTemplate(pool,config)));
  });
  app.get('/cards/logo', async (request, reply) => {
    await cardDesk(pool, session(request));
    const site = await currentSettings(pool);
    const logo = language(request.query) === 'ar' ? site?.settings.logoArId ?? site?.settings.logoId : site?.settings.logoId ?? site?.settings.logoArId;
    if (!logo || !site) throw new RequestError(404, 'NOT_FOUND');
    const [rows] = await pool.execute<(RowDataPacket & { mime: string; content: Buffer })[]>(
      'SELECT mime,content FROM site_media WHERE id=? AND organisation_id=? AND removed_at IS NULL', [logo, site.organisationId]);
    if (!rows[0]) throw new RequestError(404, 'NOT_FOUND');
    return reply.type(rows[0].mime).send(rows[0].content);
  });
  app.get('/cards/photo/:id', async (request, reply) => {
    const desk = await cardDesk(pool, session(request));
    return reply.type('image/webp').send(await readPhoto(pool, desk.actor, idOf(request), false, desk.manage));
  });
  app.get('/cards/photo/:id/pending', async (request, reply) => {
    const desk = await cardDesk(pool, session(request));
    return reply.type('image/webp').send(await readPhoto(pool, desk.actor, idOf(request), true, desk.manage));
  });
  await app.register(async (scope) => {
    await scope.register(multipart, { limits: { files: 1, fields: 2, parts: 3, fieldSize: 20, fileSize: photoBytes } });
    scope.post('/cards/member/:id/photo', photoLimit, async (request, reply) => {
      const id = idOf(request);
      await cardDesk(pool, session(request));
      const fields: Record<string, string> = {};
      let picture: Buffer | undefined;
      let error = '';
      try {
        for await (const part of request.parts()) {
          if (part.type === 'file') {
            if (part.fieldname !== 'photo') throw new RequestError(422, 'INVALID_INPUT');
            picture = await part.toBuffer();
          } else if (typeof part.value === 'string') fields[part.fieldname] = part.value;
        }
        const crop = coordinates.safeParse(fields);
        if (!picture || !crop.success) throw new RequestError(422, 'INVALID_INPUT');
        await submitPhoto(pool, config, session(request), id, picture, crop.data.x, crop.data.y);
      } catch (failure) {
        if (failure instanceof RequestError && failure.status < 500) error = '&error=' + failure.code;
        else if ((failure as { statusCode?: number }).statusCode === 413) error = '&error=DOCUMENT_TOO_LARGE';
        else throw failure;
      }
      return reply.redirect('/cards/member/' + id + '?lang=' + language(request.query) + error, 303);
    });
  });
}
