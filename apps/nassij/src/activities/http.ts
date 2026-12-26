import multipart from '@fastify/multipart';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Pool } from 'mysql2/promise';
import { z } from 'zod';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { language } from '../view.ts';
import { operateActivities } from './commands.ts';
import { activityCommand } from './form.ts';
import { maxFileBytes, maxFiles } from './limits.ts';
import {
  collectionPolicy, completeApplication, followHousehold, submitApplication, withdrawConsent,
} from './public.ts';
import type { Upload } from './public.ts';
import {
  activityHome, applicationDetail, applicationDocument, applicationQueue, gradeAdmin, groupDetail, myActivities,
  offerAdmin, publicOffers,
} from './queries.ts';
import {
  applicationPage, gradesPage, groupPage, homePage, minePage, offerPage, offersAdminPage, offersPage, queuePage,
  submittedPage, trackingPage,
} from './view.ts';

const record = z.record(z.string(), z.string());
const returnPath = /^\/activities(?:\/(?:offers|grades|applications|groups\/[0-9a-f-]{36}|applications\/[0-9a-f-]{36}))?$/;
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
    const found = (await publicOffers(pool)).find((item) => item.id === id);
    if (!found) throw new RequestError(404, 'OFFER_CLOSED');
    return found;
  };
  const refused = (error: unknown) => {
    if (!(error instanceof RequestError)) throw error;
    return error;
  };
  const limited = { preHandler: origin, config: { rateLimit: { max: 30, timeWindow: '1 minute' } } };

  app.get('/inscriptions', async (request, reply) =>
    show(reply, offersPage(language(request.query), recette, await publicOffers(pool), err(request))));
  app.get('/inscriptions/:id', async (request, reply) => {
    const lang = language(request.query);
    try {
      return show(reply, offerPage(lang, recette, await offer(param(request)), undefined,
        await collectionPolicy(pool, config)));
    } catch (error) {
      const failure = refused(error);
      return show(reply, offersPage(lang, recette, await publicOffers(pool), failure.code), failure.status);
    }
  });
  app.get('/inscriptions/suivi', async (request, reply) => show(reply, trackingPage(language(request.query), recette)));
  // The code travels in request bodies only, never in an address or a log.
  app.post('/inscriptions/suivi', limited, async (request, reply) => {
    const lang = language(request.query);
    const token = body(request).token ?? '';
    try {
      return show(reply, trackingPage(lang, recette, { token, files: await followHousehold(pool, token) }));
    } catch (error) {
      const failure = refused(error);
      return show(reply, trackingPage(lang, recette, undefined, failure.code), failure.status);
    }
  });

  await app.register(async (scope) => {
    await scope.register(multipart, { limits: { fileSize: maxFileBytes, files: maxFiles, fields: 40, fieldSize: 4096, parts: 50 } });
    scope.post('/inscriptions/:id', limited, async (request, reply) => {
      const lang = language(request.query);
      const id = param(request);
      try {
        const { fields, uploads } = await readParts(request);
        // Hidden from people; automated form fillers complete it.
        if (fields.website) throw new RequestError(422, 'INVALID_INPUT');
        const result = await submitApplication(pool, config, id, fields, uploads);
        return show(reply, submittedPage(lang, recette, result.token, result.state), 201);
      } catch (error) {
        const failure = refused(error);
        const found = (await publicOffers(pool)).find((item) => item.id === id);
        return show(reply, found ? offerPage(lang, recette, found, failure.code, await collectionPolicy(pool, config))
          : offersPage(lang, recette, await publicOffers(pool), failure.code), failure.status);
      }
    });
    scope.post('/inscriptions/suivi/dossier', limited, async (request, reply) => {
      const lang = language(request.query);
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
        return show(reply, trackingPage(lang, recette, { token, files: await followHousehold(pool, token) }));
      } catch (error) {
        const failure = refused(error);
        const files = await followHousehold(pool, token).catch(() => undefined);
        return show(reply, trackingPage(lang, recette, files ? { token, files } : undefined, failure.code), failure.status);
      }
    });
  });

  app.get('/activities', async (request, reply) =>
    show(reply, homePage(language(request.query), recette, await activityHome(pool, session(request)), err(request))));
  app.get('/activities/groups/:id', async (request, reply) => show(reply,
    groupPage(language(request.query), recette, await groupDetail(pool, session(request), param(request)), err(request))));
  app.get('/activities/offers', async (request, reply) =>
    show(reply, offersAdminPage(language(request.query), recette, await offerAdmin(pool, session(request)), err(request))));
  app.get('/activities/applications', async (request, reply) =>
    show(reply, queuePage(language(request.query), recette, await applicationQueue(pool, session(request)), err(request))));
  app.get('/activities/applications/:id', async (request, reply) => show(reply, applicationPage(language(request.query),
    recette, await applicationDetail(pool, config, session(request), param(request)), err(request))));
  app.get('/activities/documents/:id', async (request, reply) => {
    const file = await applicationDocument(pool, config, session(request), param(request));
    return reply.type(file.mime).header('content-disposition',
      `attachment; filename="${file.code}.${file.mime.split('/')[1]}"`).send(file.content);
  });
  app.get('/activities/grades', async (request, reply) =>
    show(reply, gradesPage(language(request.query), recette, await gradeAdmin(pool, session(request)), err(request))));
  app.get('/activities/mine', async (request, reply) =>
    show(reply, minePage(language(request.query), recette, await myActivities(pool, session(request)), err(request))));

  const submit = { preHandler: origin, bodyLimit: 64 * 1024, config: { rateLimit: { max: 120, timeWindow: '1 minute' } } };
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
  app.post('/api/v1/activities/commands', submit, async (request) =>
    operateActivities(pool, config, request.body, session(request)));
}
