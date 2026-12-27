import multipart from '@fastify/multipart';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Pool } from 'mysql2/promise';
import { z } from 'zod';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import { readParts } from '../activities/http.ts';
import { maxFileBytes, maxFiles } from '../activities/limits.ts';
import { completeApplication, submitApplication } from '../activities/public.ts';
import { publicOffers } from '../activities/queries.ts';
import type { AssociationConfig } from '../config.ts';
import { language } from '../view.ts';
import { familySpace } from './queries.ts';
import { familyPage, memberPage, registerPage } from './view.ts';

const html = 'text/html; charset=utf-8';

export async function registerFamily(
  app: FastifyInstance, pool: Pool, config: AssociationConfig, session: (request: FastifyRequest) => string | undefined,
  origin: (request: FastifyRequest) => Promise<void>,
) {
  const recette = config.mode === 'recette';
  const err = (request: FastifyRequest) => z.object({ error: z.string().max(50) }).safeParse(request.query).data?.error;
  const limited = { preHandler: origin, config: { rateLimit: { max: 30, timeWindow: '1 minute' } } };
  const space = async (request: FastifyRequest, reply: FastifyReply, error?: string, status = 200) => {
    const data = await familySpace(pool, session(request));
    return reply.code(status).type(html)
      .send(familyPage(language(request.query), recette, data, await publicOffers(pool, config), error));
  };
  const form = async (request: FastifyRequest, reply: FastifyReply, error?: string, status = 200) => {
    const { people } = await familySpace(pool, session(request));
    const id = z.object({ id: z.uuid() }).safeParse(request.params).data?.id;
    const offer = id ? (await publicOffers(pool, config, id))[0] : undefined;
    if (!offer) return space(request, reply, 'OFFER_CLOSED', 404);
    return reply.code(status).type(html).send(registerPage(language(request.query), recette, offer,
      people.filter((person) => person.represent), error));
  };
  const refused = (error: unknown) => {
    if (!(error instanceof RequestError) || error.status === 401) throw error;
    return error;
  };
  const signedOut = (request: FastifyRequest, reply: FastifyReply, error: unknown) => {
    if (!(error instanceof RequestError) || error.status !== 401) throw error;
    return reply.redirect('/?lang=' + language(request.query), 303);
  };

  app.get('/family', async (request, reply) => {
    try {
      return await space(request, reply, err(request));
    } catch (error) {
      return signedOut(request, reply, error);
    }
  });
  // The sheet of one person, only among those the account may act for or consult today.
  app.get('/family/member/:id', async (request, reply) => {
    try {
      const data = await familySpace(pool, session(request));
      const id = z.object({ id: z.uuid() }).safeParse(request.params).data?.id;
      const person = data.people.find((item) => item.id === id);
      if (!person) return await space(request, reply, 'NOT_FOUND', 404);
      return reply.type(html).send(memberPage(language(request.query), recette, data, person));
    } catch (error) {
      return signedOut(request, reply, error);
    }
  });
  app.get('/family/register/:id', async (request, reply) => {
    try {
      return await form(request, reply);
    } catch (error) {
      return signedOut(request, reply, error);
    }
  });

  await app.register(async (scope) => {
    await scope.register(multipart, { limits: { fileSize: maxFileBytes, files: maxFiles, fields: 40, fieldSize: 4096, parts: 50 } });
    scope.post('/family/register/:id', limited, async (request, reply) => {
      try {
        const id = z.object({ id: z.uuid() }).safeParse(request.params).data?.id;
        if (!id) throw new RequestError(404, 'NOT_FOUND');
        const { fields, uploads } = await readParts(request);
        await submitApplication(pool, config, id, fields, uploads, { session: session(request) });
        return reply.redirect('/family?lang=' + language(request.query), 303);
      } catch (error) {
        const failure = refused(error);
        return form(request, reply, failure.code, failure.status);
      }
    });
    scope.post('/family/files', limited, async (request, reply) => {
      try {
        const { fields, uploads } = await readParts(request);
        const parsed = z.object({ applicationId: z.uuid(), action: z.enum(['reply', 'withdraw']), message: z.string().optional() })
          .safeParse(fields);
        if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
        const { applicationId, action, message } = parsed.data;
        await completeApplication(pool, config, { session: session(request) }, applicationId,
          { action, ...(message ? { message } : {}) }, uploads);
        return reply.redirect('/family?lang=' + language(request.query), 303);
      } catch (error) {
        const failure = refused(error);
        return space(request, reply, failure.code, failure.status);
      }
    });
  });
}
