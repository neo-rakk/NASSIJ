import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'mysql2/promise';
import { z } from 'zod';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { language } from '../view.ts';
import { documentRegister, issuedDocument, operateDocuments } from './register.ts';
import { documentPage, registerCsv, registerPage } from './view.ts';

export function registerDocuments(
  app: FastifyInstance, pool: Pool, config: AssociationConfig, session: (request: FastifyRequest) => string | undefined,
  origin: (request: FastifyRequest) => Promise<void>,
) {
  const submit = { preHandler: origin, config: { rateLimit: { max: 120, timeWindow: '1 minute' } } };
  const html = 'text/html; charset=utf-8';

  app.get('/documents', async (request, reply) => {
    const error = z.object({ error: z.string().max(50).optional() }).safeParse(request.query).data?.error;
    const data = await documentRegister(pool, config, session(request), request.query);
    return reply.header('Cache-Control', 'no-store').type(html)
      .send(registerPage(language(request.query), config.mode === 'recette', data, error));
  });
  app.get('/documents.csv', async (request, reply) => {
    const data = await documentRegister(pool, config, session(request), request.query);
    return reply.header('Cache-Control', 'no-store').header('Content-Disposition', 'attachment; filename="documents.csv"')
      .type('text/csv; charset=utf-8').send(registerCsv(language(request.query), data));
  });
  app.get('/documents/:id', async (request, reply) => {
    const parsed = z.object({ id: z.uuid() }).safeParse(request.params);
    if (!parsed.success) throw new RequestError(404, 'NOT_FOUND');
    const data = await issuedDocument(pool, config, session(request), parsed.data.id);
    return reply.header('Cache-Control', 'no-store').type(html)
      .send(documentPage(language(request.query), config.mode === 'recette', data));
  });
  app.post('/documents/command', submit, async (request, reply) => {
    const parsed = z.record(z.string(), z.string()).safeParse(request.body);
    if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
    let target = '/documents?lang=' + language(request.query);
    try {
      const done = await operateDocuments(pool, config, session(request),
        Object.fromEntries(Object.entries(parsed.data).filter(([, value]) => value !== '')));
      if (parsed.data.action !== 'document.model') target = '/documents/' + done.id + '?lang=' + language(request.query);
    } catch (error) {
      if (!(error instanceof RequestError)) throw error;
      target += '&error=' + error.code;
    }
    return reply.redirect(target, 303);
  });
  app.post('/api/v1/documents/commands', submit, async (request) =>
    operateDocuments(pool, config, session(request), request.body));
}
