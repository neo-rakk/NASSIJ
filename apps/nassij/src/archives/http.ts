import multipart from '@fastify/multipart';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'mysql2/promise';
import { z } from 'zod';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import { maxFileBytes } from '../activities/limits.ts';
import type { AssociationConfig } from '../config.ts';
import { language } from '../view.ts';
import { archiveRegister, attachArchiveFile, operateArchives, readArchiveFile } from './commands.ts';
import { archivesPage } from './view.ts';

const form = z.record(z.string(), z.string());

export async function registerArchives(
  app: FastifyInstance, pool: Pool, config: AssociationConfig, session: (request: FastifyRequest) => string | undefined,
  origin: (request: FastifyRequest) => Promise<void>,
) {
  const submit = { preHandler: origin, config: { rateLimit: { max: 120, timeWindow: '1 minute' } } };
  const identifier = (request: FastifyRequest) => {
    const parsed = z.object({ id: z.uuid() }).safeParse(request.params);
    if (!parsed.success) throw new RequestError(404, 'NOT_FOUND');
    return parsed.data.id;
  };

  app.get('/archives', async (request, reply) => {
    const query = z.object({ error: z.string().max(50).optional() }).safeParse(request.query);
    return reply.header('Cache-Control', 'no-store').type('text/html; charset=utf-8').send(
      archivesPage(language(request.query), config.mode === 'recette',
        await archiveRegister(pool, config, session(request)), query.success ? query.data.error : undefined));
  });
  app.get('/api/v1/archives', async (request, reply) =>
    reply.header('Cache-Control', 'no-store').send(await archiveRegister(pool, config, session(request))));
  app.get('/archives/files/:id', async (request, reply) => {
    const id = identifier(request);
    const file = await readArchiveFile(pool, config, id, session(request));
    const extension = file.mime.split('/')[1];
    return reply.header('Cache-Control', 'no-store').type(file.mime)
      .header('content-disposition', `attachment; filename="archive-${id}.${extension}"`).send(file.content);
  });
  await app.register(async (scope) => {
    await scope.register(multipart, { limits: { fileSize: maxFileBytes, files: 1, fields: 2, fieldSize: 100, parts: 3 } });
    scope.post('/archives/files/:id', submit, async (request, reply) => {
      const documentId = identifier(request);
      let suffix = '';
      try {
        const part = await request.file();
        if (!part) throw new RequestError(422, 'DOCUMENT_MISSING');
        const data = await part.toBuffer().catch(() => {
          throw new RequestError(413, 'DOCUMENT_TOO_LARGE');
        });
        await attachArchiveFile(pool, config, documentId, data, session(request));
      } catch (error) {
        if (!(error instanceof RequestError) || error.status === 401 || error.status === 403) throw error;
        suffix = '&error=' + error.code;
      }
      return reply.redirect('/archives?lang=' + language(request.query) + suffix, 303);
    });
  });
  app.post('/archives/command', submit, async (request, reply) => {
    const parsed = form.safeParse(request.body);
    if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
    let suffix = '';
    try {
      // An empty date means the date is not known.
      await operateArchives(pool, config, session(request),
        Object.fromEntries(Object.entries(parsed.data).filter(([, value]) => value !== '')));
    } catch (error) {
      if (!(error instanceof RequestError)) throw error;
      suffix = '&error=' + error.code;
    }
    return reply.redirect('/archives?lang=' + language(request.query) + suffix, 303);
  });
  app.post('/api/v1/archives/commands', submit, async (request) =>
    operateArchives(pool, config, session(request), request.body));
}
