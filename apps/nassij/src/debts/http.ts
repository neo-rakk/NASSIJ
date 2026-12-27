import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'mysql2/promise';
import { z } from 'zod';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { language } from '../view.ts';
import { debtRegister, operateDebts } from './commands.ts';
import { debtsPage } from './view.ts';

const form = z.record(z.string(), z.string());

export function registerDebts(
  app: FastifyInstance, pool: Pool, config: AssociationConfig, session: (request: FastifyRequest) => string | undefined,
  origin: (request: FastifyRequest) => Promise<void>,
) {
  const submit = { preHandler: origin, config: { rateLimit: { max: 120, timeWindow: '1 minute' } } };

  app.get('/debts', async (request, reply) => {
    const query = z.object({ error: z.string().max(50).optional() }).safeParse(request.query);
    return reply.type('text/html; charset=utf-8').send(debtsPage(language(request.query), config.mode === 'recette',
      await debtRegister(pool, config, session(request)), query.success ? query.data.error : undefined));
  });
  app.get('/api/v1/debts', async (request) => debtRegister(pool, config, session(request)));
  app.post('/debts/command', submit, async (request, reply) => {
    const parsed = form.safeParse(request.body);
    if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
    let suffix = '';
    try {
      // An empty field means the fact is not known.
      await operateDebts(pool, config, session(request),
        Object.fromEntries(Object.entries(parsed.data).filter(([, value]) => value !== '')));
    } catch (error) {
      if (!(error instanceof RequestError)) throw error;
      suffix = '&error=' + error.code;
    }
    return reply.redirect('/debts?lang=' + language(request.query) + suffix, 303);
  });
  app.post('/api/v1/debts/commands', submit, async (request) =>
    operateDebts(pool, config, session(request), request.body));
}
