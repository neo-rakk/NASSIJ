import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'mysql2/promise';
import { z } from 'zod';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { language } from '../view.ts';
import { operateFinance } from './commands.ts';
import { financeCommand } from './form.ts';
import { financeWorkspace, myAccount } from './queries.ts';
import { financePage, myAccountPage } from './view.ts';

const record = z.record(z.string(), z.string());

export function registerFinance(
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
