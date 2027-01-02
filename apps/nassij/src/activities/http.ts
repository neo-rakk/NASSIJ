import multipart from '@fastify/multipart';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Pool } from 'mysql2/promise';
import { z } from 'zod';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import { featureAvailable } from '../../../../packages/contracts/src/editions.ts';
import type { AssociationConfig } from '../config.ts';
import { publicFrame } from '../site/http.ts';
import { language } from '../view.ts';
import { currentFrame } from '../shell/context.ts';
import { editionSuggestion } from '../edition.ts';
import { installedEdition } from '../identity/context.ts';
import { ticketForDisplay } from '../cards/tickets.ts';
import { printTicket } from '../cards/ticket-view.ts';
import { operateActivities, runBatches, simulateBatch } from './commands.ts';
import { claimDesk,requestClaim } from './claims.ts';
import { activityCommand } from './form.ts';
import { operateSportCatalogue, sportCatalogue, sportDirectory, sportHistory, sportScope } from './sport-catalogue.ts';
import { sportCataloguePage, sportDirectoryPage, sportHistoryPage } from './sport-view.ts';
import { createSportRecord, dossierScope, mySportDossiers, operateSportDossier, readSportProof, sportDossierDesk } from './sport-dossiers.ts';
import { sportDossierMinePage, sportDossierPage } from './sport-dossier-view.ts';
import { examScope, mySportExams, operateSportExam, sportExamDesk } from './sport-exams.ts';
import { mySportExamPage, sportExamPage } from './sport-exam-view.ts';
import { competitionDesk, competitionScope, myCompetitions, operateCompetition } from './sport-competitions.ts';
import { competitionPrintPage, myCompetitionsPage, sportCompetitionsPage } from './sport-competition-view.ts';
import { maxFileBytes, maxFiles } from './limits.ts';
import {
  collectionPolicy, completeApplication, followHousehold, submitApplication, withdrawConsent,
} from './public.ts';
import type { Followed, Upload } from './public.ts';
import {
  activityHome, applicationDetail, applicationDocument, applicationQueue, gradeAdmin, groupDetail, myActivities,
  offerAdmin, publicOffers, resourceDesk, batchDesk,
} from './queries.ts';
import type { PublicOffer } from './queries.ts';
import {
  applicationPage, claimsPage, gradesPage, groupPage, homePage, minePage, offerPage, offersAdminPage, offersPage, queuePage,
  resourcesPage, batchPage, submittedPage, trackingPage,
} from './view.ts';

const record = z.record(z.string(), z.string());
const returnPath = /^\/activities(?:\/(?:offers|grades|applications|resources|batches|groups\/[0-9a-f-]{36}|applications\/[0-9a-f-]{36}))?$/;
const identifier = z.object({ id: z.uuid() });
const html = 'text/html; charset=utf-8';

// Bounded reading of a public submission; nothing is written to disk.
export async function readParts(request: FastifyRequest) {
  const fields: Record<string, string> = {};
  const uploads: Upload[] = [];
  if (!request.isMultipart()) throw new RequestError(415, 'INVALID_INPUT');
  try {
    for await (const part of request.parts()) {
      if (part.type === 'file') {
        const data = await part.toBuffer();
        // An empty file input is sent by browsers when no file is chosen.
        if (data.length && part.fieldname.startsWith('doc_')) uploads.push({ code: part.fieldname.slice(4), data });
      } else if (typeof part.value === 'string') fields[part.fieldname] = part.value;
    }
  } catch (error) {
    const status = (error as { statusCode?: number }).statusCode;
    if (status === 413) throw new RequestError(413, 'DOCUMENT_TOO_LARGE');
    throw error;
  }
  return { fields, uploads };
}

export async function registerActivities(
  app: FastifyInstance, pool: Pool, config: AssociationConfig, session: (request: FastifyRequest) => string | undefined,
  origin: (request: FastifyRequest) => Promise<void>,
) {
  const recette = config.mode === 'recette';
  const err = (request: FastifyRequest) => z.object({ error: z.string().max(50) }).safeParse(request.query).data?.error;
  const param = (request: FastifyRequest) => {
    const parsed = identifier.safeParse(request.params);
    if (!parsed.success) throw new RequestError(404, 'NOT_FOUND');
    return parsed.data.id;
  };
  const body = (request: FastifyRequest) => {
    const parsed = record.safeParse(request.body);
    if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
    return parsed.data;
  };
  const show = (reply: FastifyReply, content: string, status = 200) => reply.code(status).type(html).send(content);
  const offer = async (id: string) => {
    const found = (await publicOffers(pool, config, id))[0];
    if (!found) throw new RequestError(404, 'OFFER_CLOSED');
    return found;
  };
  const refused = (error: unknown) => {
    if (!(error instanceof RequestError)) throw error;
    return error;
  };
  // Visitors stay on the association's site: same header, menu and colours when it is published.
  const framed = async (request: FastifyRequest, reply: FastifyReply) => {
    const site = await publicFrame(pool, config, session(request), request.query);
    if (site) reply.header('content-security-policy', site.csp);
    return site?.render;
  };
  const offersView = async (request: FastifyRequest, reply: FastifyReply, error?: string) =>
    offersPage(language(request.query), recette, await publicOffers(pool, config), error, await framed(request, reply));
  const offerView = async (request: FastifyRequest, reply: FastifyReply, found: PublicOffer, error?: string) =>
    offerPage(language(request.query), recette, found, error, await collectionPolicy(pool, config), await framed(request, reply));
  const followView = async (request: FastifyRequest, reply: FastifyReply, data?: { token: string; files: Followed[] }, error?: string) =>
    trackingPage(language(request.query), recette, data, error, await framed(request, reply));
  const limited = { preHandler: origin, config: { rateLimit: { max: 30, timeWindow: '1 minute' } } };

  app.get('/inscriptions', async (request, reply) => show(reply, await offersView(request, reply, err(request))));
  app.get('/inscriptions/:id', async (request, reply) => {
    try {
      return show(reply, await offerView(request, reply, await offer(param(request))));
    } catch (error) {
      const failure = refused(error);
      return show(reply, await offersView(request, reply, failure.code), failure.status);
    }
  });
  app.post('/inscriptions/suivi/billet',limited,async(request,reply)=>{
    const input=z.strictObject({token:z.string().max(22),applicationId:z.uuid()}).safeParse(request.body);
    if(!input.success)throw new RequestError(422,'INVALID_INPUT');
    return reply.header('Cache-Control','no-store').type(html).send(await printTicket(language(request.query),
      await ticketForDisplay(pool,config,input.data.token,input.data.applicationId,true)));
  });
  app.get('/inscriptions/suivi', async (request, reply) => show(reply, await followView(request, reply)));
  // The code travels in request bodies only, never in an address or a log.
  app.post('/inscriptions/suivi', limited, async (request, reply) => {
    const token = body(request).token ?? '';
    try {
      return show(reply, await followView(request, reply, { token, files: await followHousehold(pool, token) }));
    } catch (error) {
      const failure = refused(error);
      return show(reply, await followView(request, reply, undefined, failure.code), failure.status);
    }
  });

  await app.register(async (scope) => {
    await scope.register(multipart, { limits: { fileSize: maxFileBytes, files: maxFiles, fields: 40, fieldSize: 4096, parts: 50 } });
    scope.post('/inscriptions/:id', limited, async (request, reply) => {
      const id = param(request);
      try {
        const { fields, uploads } = await readParts(request);
        // Hidden from people; automated form fillers complete it.
        if (fields.website) throw new RequestError(422, 'INVALID_INPUT');
        const result = await submitApplication(pool, config, id, fields, uploads);
        return show(reply, submittedPage(language(request.query), recette, result.token, result.state, await framed(request, reply)), 201);
      } catch (error) {
        const failure = refused(error);
        const found = (await publicOffers(pool, config, id))[0];
        return show(reply, found ? await offerView(request, reply, found, failure.code)
          : await offersView(request, reply, failure.code), failure.status);
      }
    });
    scope.post('/inscriptions/suivi/dossier', limited, async (request, reply) => {
      let token = '';
      try {
        const { fields, uploads } = await readParts(request);
        token = fields.token ?? '';
        const parsed = z.object({ applicationId: z.uuid(), action: z.enum(['reply', 'withdraw', 'withdraw-consent', 'withdraw-representative-consent']), message: z.string().optional() })
          .safeParse(fields);
        if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
        const { action, applicationId, message } = parsed.data;
        if (action === 'withdraw-consent' || action === 'withdraw-representative-consent') {
          await withdrawConsent(pool, config, token, applicationId, action === 'withdraw-consent' ? 'applicant' : 'representative');
        } else await completeApplication(pool, config, token, applicationId, { action, ...(message ? { message } : {}) }, uploads);
        return show(reply, await followView(request, reply, { token, files: await followHousehold(pool, token) }));
      } catch (error) {
        const failure = refused(error);
        const files = await followHousehold(pool, token).catch(() => undefined);
        return show(reply, await followView(request, reply, files ? { token, files } : undefined, failure.code), failure.status);
      }
    });
  });

  app.get('/activities', async (request, reply) =>
    show(reply, homePage(language(request.query), recette, await activityHome(pool, session(request)), err(request))));
  app.get('/activities/groups/:id', async (request, reply) => show(reply,
    groupPage(language(request.query), recette, await groupDetail(pool, session(request), param(request), config), err(request))));
  app.get('/activities/offers', async (request, reply) => {
    const lang = language(request.query);
    const data = await offerAdmin(pool, config, session(request));
    const showComparison = currentFrame()?.navigation.some((group) => group.items.some((item) => item.href === '/edition'));
    return show(reply, offersAdminPage(lang, recette, data, err(request),
      data.edition === 'essentiel' && showComparison ? editionSuggestion(lang) : ''));
  });
  app.get('/activities/applications', async (request, reply) =>
    show(reply, queuePage(language(request.query), recette, await applicationQueue(pool, session(request)), err(request))));
  app.get('/activities/applications/:id', async (request, reply) => show(reply.header('Cache-Control', 'no-store'),
    applicationPage(language(request.query), recette, await applicationDetail(pool, config, session(request), param(request)), err(request))));
  app.post('/activities/applications/:id/invite', limited, async (request, reply) => {
    const id = param(request);
    const fields = body(request);
    let invitation: { accountId: string; invitation: string } | undefined;
    let error: string | undefined;
    let status = 200;
    try {
      const result = await operateActivities(pool, config, {
        action: 'application.invite-participant', applicationId: id,
        ...(fields.email?.trim() ? { email: fields.email.trim() } : {}), reference: fields.reference ?? '',
      }, session(request));
      if (result && typeof result === 'object' && 'invitation' in result && 'accountId' in result) {
        invitation = result as { accountId: string; invitation: string };
      }
    } catch (failure) {
      const r = refused(failure);
      error = r.code;
      status = r.status;
    }
    return show(reply.header('Cache-Control', 'no-store'),
      applicationPage(language(request.query), recette, await applicationDetail(pool, config, session(request), id), error, invitation),
      status);
  });
  app.get('/activities/documents/:id', async (request, reply) => {
    const file = await applicationDocument(pool, config, session(request), param(request));
    return reply.type(file.mime).header('content-disposition',
      `attachment; filename="${file.code}.${file.mime.split('/')[1]}"`).send(file.content);
  });
  app.get('/activities/grades', async (request, reply) =>
    show(reply, gradesPage(language(request.query), recette, await gradeAdmin(pool, session(request)), err(request))));
  app.get('/activities/claims',async(request,reply)=>show(reply.header('Cache-Control','no-store'),
    claimsPage(language(request.query),recette,await claimDesk(pool,config,session(request)))));
  app.post('/activities/claims',limited,async(request,reply)=>{
    let error:string|undefined,status=200;
    try{await requestClaim(pool,config,session(request),body(request));}
    catch(failure){const r=refused(failure);error=r.code;status=r.status;}
    return show(reply.header('Cache-Control','no-store'),claimsPage(language(request.query),recette,await claimDesk(pool,config,session(request)),error,!error),status);
  });
  app.post('/api/v1/activities/claims',limited,async(request,reply)=>reply.header('Cache-Control','no-store')
    .send(await requestClaim(pool,config,session(request),request.body)));
  app.get('/api/v1/activities/claims',async(request,reply)=>reply.header('Cache-Control','no-store')
    .send(await claimDesk(pool,config,session(request))));
  app.get('/activities/mine', async (request, reply) => {
    const data = await myActivities(pool, session(request));
    const { nature } = await installedEdition(pool, config);
    return show(reply.header('Cache-Control','no-store'), minePage(language(request.query), recette, data, err(request),
      Boolean(nature && featureAvailable('ED-029', 'pro', nature))));
  });

  const submit = { preHandler: origin, bodyLimit: 64 * 1024, config: { rateLimit: { max: 120, timeWindow: '1 minute' } } };
  app.get('/activities/sport', async (request,reply) => {
    const data=await sportCatalogue(pool,config,session(request),request.query);
    return show(reply.header('Cache-Control','no-store'),sportCataloguePage(language(request.query),recette,data,err(request)));
  });
  app.get('/api/v1/activities/sport', async (request,reply) =>
    reply.header('Cache-Control','no-store').send(await sportCatalogue(pool,config,session(request),request.query)));
  app.get('/activities/sport/directory',async(request,reply)=>
    show(reply.header('Cache-Control','no-store'),sportDirectoryPage(language(request.query),recette,
      await sportDirectory(pool,config,session(request),request.query))));
  app.get('/api/v1/activities/sport/directory',async(request,reply)=>
    reply.header('Cache-Control','no-store').send(await sportDirectory(pool,config,session(request),request.query)));
  app.get('/activities/sport/groups/:id/history',async(request,reply)=>
    show(reply.header('Cache-Control','no-store'),sportHistoryPage(language(request.query),recette,
      await sportHistory(pool,config,session(request),param(request),request.query))));
  app.get('/api/v1/activities/sport/groups/:id/history',async(request,reply)=>
    reply.header('Cache-Control','no-store').send(await sportHistory(pool,config,session(request),param(request),request.query)));
  app.post('/activities/sport',submit,async (request,reply) => {
    let suffix='';
    const scope=sportScope(request.query);
    const fields=Object.fromEntries(Object.entries(body(request)).filter(([,value])=>value!==''));
    try { await operateSportCatalogue(pool,config,session(request),fields); }
    catch(error) { suffix='&error='+refused(error).code; }
    const scoped=new URLSearchParams();
    for (const [key,value] of Object.entries(scope)) if (value) scoped.set(key,value);
    return reply.redirect('/activities/sport?lang='+language(request.query)+(scoped.size?'&'+scoped.toString():'')+suffix,303);
  });
  app.post('/api/v1/activities/sport/commands',submit,async request =>
    operateSportCatalogue(pool,config,session(request),request.body));

  const dossier = '/activities/sport/dossiers';
  const dossierApi = '/api/v1' + dossier;
  app.get(dossier, async (request, reply) => show(reply.header('Cache-Control','no-store'),
    sportDossierPage(language(request.query), recette, await sportDossierDesk(pool, config, session(request), request.query),err(request))));
  app.get(dossierApi, async (request, reply) => reply.header('Cache-Control','no-store')
    .send(await sportDossierDesk(pool, config, session(request), request.query)));
  app.get(dossierApi+'/export', async (request, reply) => {
    const {scope,records,requirements}=await sportDossierDesk(pool,config,session(request),request.query,true);
    return reply.header('Cache-Control','no-store').header('Content-Disposition','attachment; filename="dossiers-sportifs.json"')
      .send({scope,records,requirements});
  });
  app.get(dossier+'/mine', async (request, reply) => show(reply.header('Cache-Control','no-store'),
    sportDossierMinePage(language(request.query),recette,await mySportDossiers(pool,config,session(request),request.query))));
  app.get(dossierApi+'/mine', async (request, reply) => reply.header('Cache-Control','no-store')
    .send(await mySportDossiers(pool,config,session(request),request.query)));
  app.get(dossier+'/files/:id', async (request, reply) => {
    const proof=await readSportProof(pool,config,session(request),param(request));
    return reply.header('Cache-Control','no-store').header('Content-Disposition','attachment').type(proof.mime).send(proof.content);
  });
  const recordDossier=async(request:FastifyRequest)=>{
    const {fields,uploads}=await readParts(request);
    return createSportRecord(pool,config,session(request),fields,uploads);
  };
  const changeDossier=(request:FastifyRequest)=>operateSportDossier(pool,config,session(request),request.body);
  const submitDossier=(operation:typeof changeDossier)=>async(request:FastifyRequest,reply:FastifyReply)=>{
    const scope=dossierScope(request.query);
    const next=new URLSearchParams({lang:language(request.query)});
    for(const [key,value] of Object.entries(scope)) if(value) next.set(key,String(value));
    try { await operation(request); }
    catch(error) { next.set('error',refused(error).code); }
    return reply.redirect(dossier+'?'+next.toString(),303);
  };
  await app.register(async scope=>{
    await scope.register(multipart,{limits:{fileSize:maxFileBytes,files:1,fields:16,fieldSize:4096,parts:18}});
    scope.post(dossier+'/record',limited,submitDossier(recordDossier));
    scope.post(dossierApi+'/record',limited,async(request,reply)=>reply.header('Cache-Control','no-store').send(await recordDossier(request)));
  });
  app.post(dossier+'/command',submit,submitDossier(changeDossier));
  app.post(dossierApi+'/command',submit,async(request,reply)=>reply.header('Cache-Control','no-store').send(await changeDossier(request)));
  const exams='/activities/sport/examens';
  app.get(exams,async(request,reply)=>show(reply.header('Cache-Control','no-store'),
    sportExamPage(language(request.query),recette,await sportExamDesk(pool,config,session(request),request.query),err(request))));
  app.get('/api/v1'+exams,async(request,reply)=>reply.header('Cache-Control','no-store')
    .send(await sportExamDesk(pool,config,session(request),request.query)));
  app.get(exams+'/mine',async(request,reply)=>show(reply.header('Cache-Control','no-store'),
    mySportExamPage(language(request.query),recette,await mySportExams(pool,config,session(request),request.query))));
  app.get('/api/v1'+exams+'/mine',async(request,reply)=>reply.header('Cache-Control','no-store')
    .send(await mySportExams(pool,config,session(request),request.query)));
  app.post('/api/v1'+exams+'/command',submit,async(request,reply)=>reply.header('Cache-Control','no-store')
    .send(await operateSportExam(pool,config,session(request),request.body)));
  app.post(exams+'/command',submit,async(request,reply)=>{
    const scope=examScope(request.query);
    const next=new URLSearchParams({lang:language(request.query)});
    for(const [key,value] of Object.entries(scope)) if(value) next.set(key,String(value));
    try { await operateSportExam(pool,config,session(request),request.body); }
    catch(error) { next.set('error',refused(error).code); }
    return reply.redirect(exams+'?'+next.toString(),303);
  });
  const competitions='/activities/sport/competitions';
  app.get(competitions,async(request,reply)=>show(reply.header('Cache-Control','no-store'),
    sportCompetitionsPage(language(request.query),recette,await competitionDesk(pool,config,session(request),request.query),err(request))));
  app.get(competitions+'/liste',async(request,reply)=>{
    const data=await competitionDesk(pool,config,session(request),request.query);
    if(!data.event) throw new RequestError(404,'NOT_FOUND');
    return show(reply.header('Cache-Control','no-store'),competitionPrintPage(language(request.query),recette,data));
  });
  app.get('/api/v1'+competitions,async(request,reply)=>reply.header('Cache-Control','no-store')
    .send(await competitionDesk(pool,config,session(request),request.query)));
  app.get(competitions+'/mine',async(request,reply)=>show(reply.header('Cache-Control','no-store'),
    myCompetitionsPage(language(request.query),recette,await myCompetitions(pool,config,session(request),request.query))));
  app.get('/api/v1'+competitions+'/mine',async(request,reply)=>reply.header('Cache-Control','no-store')
    .send(await myCompetitions(pool,config,session(request),request.query)));
  app.post('/api/v1'+competitions+'/command',submit,async(request,reply)=>reply.header('Cache-Control','no-store')
    .send(await operateCompetition(pool,config,session(request),request.body)));
  app.post(competitions+'/command',submit,async(request,reply)=>{
    const scope=competitionScope(request.query);
    const next=new URLSearchParams({lang:language(request.query)});
    for(const [key,value] of Object.entries(scope)) if(value) next.set(key,String(value));
    try {
      const result=await operateCompetition(pool,config,session(request),request.body);
      if(!scope.competitionId) next.set('competitionId',result.id);
    } catch(error) { next.set('error',refused(error).code); }
    return reply.redirect(competitions+'?'+next.toString(),303);
  });
  // Local times of the search are Algerian civil time, UTC+1.
  const slot = (value: string) => new Date(Date.parse(value + ':00+01:00')).toISOString().slice(0, 19).replace('T', ' ');
  const localTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
  app.get('/activities/resources', async (request, reply) => {
    const period = z.object({ startsAt: localTime, endsAt: localTime }).safeParse(request.query).data;
    return show(reply, resourcesPage(language(request.query), recette, await resourceDesk(pool, session(request), config,
      period && { from: slot(period.startsAt), to: slot(period.endsAt) }), err(request)));
  });
  app.get('/activities/batches', async (request, reply) => {
    const chosen = z.object({ from: z.uuid(), to: z.uuid() }).safeParse(request.query).data;
    const data = await batchDesk(pool, session(request), config);
    let preview;
    let failure = err(request);
    if (chosen) {
      try {
        preview = { ...chosen, ...await simulateBatch(pool, config, session(request), chosen.from, chosen.to) };
      } catch (error) {
        failure = refused(error).code;
      }
    }
    return show(reply, batchPage(language(request.query), recette, data, preview, failure));
  });
  // Prepared transfers run while the server runs, without a permanent worker.
  const due = setInterval(() => {
    runBatches(pool, config).catch(() => app.log.error({ code: 'BATCH_FAILED' }));
  }, 60_000).unref();
  app.addHook('onClose', async () => clearInterval(due));
  app.post('/activities/command', submit, async (request, reply) => {
    const form = body(request);
    const target = returnPath.test(form.returnTo ?? '') ? form.returnTo! : '/activities';
    let suffix = '';
    try {
      await operateActivities(pool, config, activityCommand(form), session(request));
    } catch (error) {
      suffix = '&error=' + refused(error).code;
    }
    return reply.redirect(target + '?lang=' + language(request.query) + suffix, 303);
  });
  app.post('/api/v1/activities/commands', submit, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    return operateActivities(pool, config, request.body, session(request));
  });
}
