import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Pool } from 'mysql2/promise';
import { z } from 'zod';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { language } from '../view.ts';
import { countersignQueue, decideOperation, inviteVerifier, operatorWorkspace, proposeOperation } from './requests.ts';
import { countersignPage, operatorPage } from './view.ts';

export function registerOperator(
  app: FastifyInstance, pool: Pool, config: AssociationConfig, session: (request: FastifyRequest) => string | undefined,
  origin: (request: FastifyRequest) => Promise<void>,
) {
  const recette = config.mode === 'recette';
  const html = 'text/html; charset=utf-8';
  const submit = { preHandler: origin, config: { rateLimit: { max: 8, timeWindow: '1 minute' } }, bodyLimit: 512 * 1024 };
  const error = (request: FastifyRequest) => z.object({ error: z.string().max(50) }).safeParse(request.query).data?.error;
  const operator = async (request: FastifyRequest, reply: FastifyReply, invitation?: string) => reply
    .header('Cache-Control', 'no-store').type(html).send(operatorPage(language(request.query), recette,
      await operatorWorkspace(pool, config, session(request)), error(request), invitation));
  // A refusal comes back to the page with its reason; a missing session or right stays a refusal.
  const back = (request: FastifyRequest, reply: FastifyReply, path: string, refusal: unknown) => {
    if (!(refusal instanceof RequestError) || refusal.status === 401 || refusal.status === 403 &&
      !['SETUP_ACCESS_DENIED', 'DECIDER_CONFLICT'].includes(refusal.code)) throw refusal;
    return reply.redirect(path + '?lang=' + language(request.query) + '&error=' + refusal.code, 303);
  };

  app.get('/operator', (request, reply) => operator(request, reply));
  app.post('/operator/invite', submit, async (request, reply) => {
    try {
      return await operator(request, reply, await inviteVerifier(pool, config, session(request), request.body));
    } catch (refusal) {
      return back(request, reply, '/operator', refusal);
    }
  });
  app.post('/operator/propose', submit, async (request, reply) => {
    try {
      await proposeOperation(pool, config, session(request), request.body);
      return reply.redirect('/operator?lang=' + language(request.query), 303);
    } catch (refusal) {
      return back(request, reply, '/operator', refusal);
    }
  });
  app.get('/countersign', async (request, reply) => reply.header('Cache-Control', 'no-store').type(html)
    .send(countersignPage(language(request.query), recette, await countersignQueue(pool, session(request)), error(request))));
  app.post('/countersign', submit, async (request, reply) => {
    try {
      await decideOperation(pool, config, session(request), request.body);
      return reply.redirect('/countersign?lang=' + language(request.query), 303);
    } catch (refusal) {
      return back(request, reply, '/countersign', refusal);
    }
  });
}
