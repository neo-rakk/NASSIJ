import multipart from '@fastify/multipart';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'mysql2/promise';
import { z } from 'zod';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { language } from '../view.ts';
import { maxFileBytes } from '../activities/limits.ts';
import { operateFinance } from './commands.ts';
import { attachDocument, readDocument } from './documents.ts';
import { financeCommand } from './form.ts';
import { financeWorkspace, myAccount, receipt } from './queries.ts';
import { financePage, myAccountPage, receiptPage } from './view.ts';

const record = z.record(z.string(), z.string());

export async function registerFinance(
  app: FastifyInstance, pool: Pool, config: AssociationConfig, session: (request: FastifyRequest) => string | undefined,
  origin: (request: FastifyRequest) => Promise<void>,
) {
  const recette = config.mode === 'recette';
  const html = 'text/html; charset=utf-8';
  const submit = { preHandler: origin, config: { rateLimit: { max: 120, timeWindow: '1 minute' } } };
  app.get('/finance', async (request, reply) => {
    const error = z.object({ error: z.string().max(50) }).safeParse(request.query).data?.error;
    return reply.type(html).send(financePage(language(request.query), recette, await financeWorkspace(pool, session(request)), error));
  });
  app.get('/finance/mine', async (request, reply) =>
    reply.type(html).send(myAccountPage(language(request.query), recette, await myAccount(pool, session(request)))));
  const identifier = (request: FastifyRequest) => {
    const parsed = z.object({ id: z.uuid() }).safeParse(request.params);
    if (!parsed.success) throw new RequestError(404, 'NOT_FOUND');
    return parsed.data.id;
  };
  app.get('/finance/receipt/:id', async (request, reply) => reply.type(html)
    .send(receiptPage(language(request.query), recette, await receipt(pool, session(request), identifier(request)))));
  app.get('/finance/documents/:id', async (request, reply) => {
    const id = identifier(request);
    const file = await readDocument(pool, config, id, session(request));
    const extension = file.mime.split('/')[1];
    return reply.type(file.mime).header('content-disposition', `attachment; filename="${id}.${extension}"`).send(file.content);
  });
  await app.register(async (scope) => {
    await scope.register(multipart, { limits: { fileSize: maxFileBytes, files: 1, fields: 2, fieldSize: 100, parts: 3 } });
    scope.post('/finance/documents/:id', submit, async (request, reply) => {
      const subject = identifier(request);
      let suffix = '';
      try {
        const part = await request.file();
        if (!part) throw new RequestError(422, 'DOCUMENT_MISSING');
        const data = await part.toBuffer().catch(() => {
          throw new RequestError(413, 'DOCUMENT_TOO_LARGE');
        });
        await attachDocument(pool, config, subject, data, session(request));
      } catch (error) {
        if (!(error instanceof RequestError)) throw error;
        suffix = '&error=' + error.code;
      }
      return reply.redirect('/finance?lang=' + language(request.query) + suffix, 303);
    });
  });
  app.post('/finance/command', submit, async (request, reply) => {
    const parsed = record.safeParse(request.body);
    if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
    let suffix = '';
    try {
      await operateFinance(pool, config, financeCommand(parsed.data), session(request));
    } catch (error) {
      if (!(error instanceof RequestError)) throw error;
      suffix = '&error=' + error.code;
    }
    return reply.redirect('/finance?lang=' + language(request.query) + suffix, 303);
  });
  app.post('/api/v1/finance/commands', submit, async (request) => operateFinance(pool, config, request.body, session(request)));
}
