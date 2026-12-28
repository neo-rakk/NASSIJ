// HTTP and JSON API routes for ED-017 transversal request catalog and multi-step workflows.
import multipart from '@fastify/multipart';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'mysql2/promise';
import { z } from 'zod';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import { maxFileBytes } from '../activities/limits.ts';
import type { AssociationConfig } from '../config.ts';
import { language } from '../view.ts';
import { attachRequestFile, operateRequestCatalog, operateWorkflowRequest, readRequestFile, requestWorkspace } from './engine.ts';
import { requestsPage } from './view.ts';

const form = z.record(z.string(), z.string());

export async function registerRequests(
  app: FastifyInstance, pool: Pool, config: AssociationConfig, session: (request: FastifyRequest) => string | undefined,
  origin: (request: FastifyRequest) => Promise<void>,
) {
  const recette = config.mode === 'recette';
  const submit = { preHandler: origin, config: { rateLimit: { max: 120, timeWindow: '1 minute' } } };
  const identifier = (request: FastifyRequest) => {
    const parsed = z.object({ id: z.uuid() }).safeParse(request.params);
    if (!parsed.success) throw new RequestError(404, 'NOT_FOUND');
    return parsed.data.id;
  };

  app.get('/requests', async (request, reply) => {
    const error = z.object({ error: z.string().max(50).optional() }).safeParse(request.query).data?.error;
    return reply.header('Cache-Control', 'no-store').type('text/html; charset=utf-8').send(
      requestsPage(language(request.query), recette, await requestWorkspace(pool, config, session(request)), error));
  });
  app.get('/api/v1/requests', async (request, reply) =>
    reply.header('Cache-Control', 'no-store').send(await requestWorkspace(pool, config, session(request))));
  app.post('/api/v1/requests/catalog', submit, async (request) =>
    operateRequestCatalog(pool, config, session(request), request.body));
  app.post('/api/v1/requests/commands', submit, async (request) =>
    operateWorkflowRequest(pool, config, session(request), request.body));

  app.post('/requests/catalog', submit, async (request, reply) => {
    const parsed = form.safeParse(request.body);
    if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
    const data = parsed.data;
    let suffix = '';
    try {
      if (data.action === 'catalog.create') {
        const steps = [
          { code: 'etape-1', labelFr: 'Étape 1', labelAr: 'المرحلة 1', permission: data.step1Permission },
          ...(data.step2Permission
            ? [{ code: 'etape-2', labelFr: 'Étape 2', labelAr: 'المرحلة 2', permission: data.step2Permission }]
            : []),
        ];
        await operateRequestCatalog(pool, config, session(request), {
          action: 'catalog.create', code: data.code, labelFr: data.labelFr, labelAr: data.labelAr,
          steps, attachmentRequired: data.attachmentRequired === 'yes', reference: data.reference,
        });
      } else {
        await operateRequestCatalog(pool, config, session(request), {
          action: data.action, catalogId: data.catalogId, active: data.active === 'yes', reference: data.reference,
        });
      }
    } catch (error) {
      if (!(error instanceof RequestError) || error.status === 401 || error.status === 403) throw error;
      suffix = '&error=' + error.code;
    }
    return reply.redirect('/requests?lang=' + language(request.query) + suffix, 303);
  });

  app.post('/requests/command', submit, async (request, reply) => {
    const parsed = form.safeParse(request.body);
    if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
    let suffix = '';
    try {
      await operateWorkflowRequest(pool, config, session(request),
        Object.fromEntries(Object.entries(parsed.data).filter(([, value]) => value !== '')));
    } catch (error) {
      if (!(error instanceof RequestError) || error.status === 401 || error.status === 403) throw error;
      suffix = '&error=' + error.code;
    }
    return reply.redirect('/requests?lang=' + language(request.query) + suffix, 303);
  });

  app.get('/requests/files/:id', async (request, reply) => {
    const id = identifier(request);
    const file = await readRequestFile(pool, config, id, session(request));
    const extension = file.mime.split('/')[1];
    return reply.header('Cache-Control', 'no-store').type(file.mime)
      .header('content-disposition', `attachment; filename="request-${id}.${extension}"`).send(file.content);
  });

  await app.register(async (scope) => {
    await scope.register(multipart, { limits: { fileSize: maxFileBytes, files: 1, fields: 2, fieldSize: 100, parts: 3 } });
    scope.post('/requests/files/:id', submit, async (request, reply) => {
      const requestId = identifier(request);
      let suffix = '';
      try {
        const part = await request.file();
        if (!part) throw new RequestError(422, 'DOCUMENT_MISSING');
        const data = await part.toBuffer().catch(() => {
          throw new RequestError(413, 'DOCUMENT_TOO_LARGE');
        });
        await attachRequestFile(pool, config, requestId, data, session(request));
      } catch (error) {
        if (!(error instanceof RequestError) || error.status === 401 || error.status === 403) throw error;
        suffix = '&error=' + error.code;
      }
      return reply.redirect('/requests?lang=' + language(request.query) + suffix, 303);
    });
  });
}
