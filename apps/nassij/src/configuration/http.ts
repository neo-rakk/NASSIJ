import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'mysql2/promise';
import { z } from 'zod';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { language } from '../view.ts';
import { configurationRegister, operateConfiguration } from './settings.ts';
import { configurationPage } from './view.ts';

const form = z.record(z.string(), z.string());

export function registerConfiguration(
  app: FastifyInstance, pool: Pool, config: AssociationConfig, session: (request: FastifyRequest) => string | undefined,
  origin: (request: FastifyRequest) => Promise<void>,
) {
  const recette = config.mode === 'recette';
  const submit = { preHandler: origin, config: { rateLimit: { max: 60, timeWindow: '1 minute' } } };
  const operate = (command: unknown, request: FastifyRequest) =>
    operateConfiguration(pool, config, command, { channel: 'http', session: session(request) });

  app.get('/configuration', async (request, reply) => {
    const error = z.object({ error: z.string().max(50) }).safeParse(request.query).data?.error;
    return reply.type('text/html; charset=utf-8').send(configurationPage(language(request.query), recette,
      await configurationRegister(pool, config, session(request)), error));
  });
  app.post('/configuration/command', submit, async (request, reply) => {
    const parsed = form.safeParse(request.body);
    if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
    const { value = '', expectedVersion = '', ...fields } = parsed.data;
    let suffix = '';
    try {
      await operate({ ...fields, value: Number(value || NaN), expectedVersion: Number(expectedVersion || NaN) }, request);
    } catch (error) {
      if (!(error instanceof RequestError)) throw error;
      suffix = '&error=' + error.code;
    }
    return reply.redirect('/configuration?lang=' + language(request.query) + suffix, 303);
  });
  app.post('/api/v1/configuration/commands', submit, async (request) => operate(request.body, request));
}
