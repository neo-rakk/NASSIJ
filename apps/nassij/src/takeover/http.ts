import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'mysql2/promise';
import { z } from 'zod';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { language } from '../view.ts';
import { operateTakeover } from './commands.ts';
import { domainCodes } from './domains.ts';
import { takeoverRegister } from './queries.ts';
import { takeoverPage } from './view.ts';

const form = z.record(z.string(), z.string());
const returnPath = /^\/takeover(?:\?domain=[a-z-]{1,30})?$/;

export function registerTakeover(
  app: FastifyInstance, pool: Pool, config: AssociationConfig, session: (request: FastifyRequest) => string | undefined,
  origin: (request: FastifyRequest) => Promise<void>,
) {
  const submit = { preHandler: origin, config: { rateLimit: { max: 120, timeWindow: '1 minute' } } };
  const operate = (command: unknown, request: FastifyRequest) =>
    operateTakeover(pool, config, command, { channel: 'http', session: session(request) });

  app.get('/takeover', async (request, reply) => {
    const query = z.object({ domain: z.enum(domainCodes).optional(), error: z.string().max(50).optional() })
      .safeParse(request.query);
    const { domain, error } = query.success ? query.data : {};
    return reply.type('text/html; charset=utf-8').send(takeoverPage(language(request.query), config.mode === 'recette',
      await takeoverRegister(pool, session(request), domain), error));
  });
  app.get('/api/v1/takeover', async (request) => {
    const query = z.object({ domain: z.enum(domainCodes).optional() }).safeParse(request.query);
    return takeoverRegister(pool, session(request), query.success ? query.data.domain : undefined);
  });
  app.post('/takeover/command', submit, async (request, reply) => {
    const parsed = form.safeParse(request.body);
    if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
    const { returnTo = '', office, ...fields } = parsed.data;
    const [organ, role] = (office ?? '').split('|');
    if (office) Object.assign(fields, { organ, function: role });
    const target = returnPath.test(returnTo) ? returnTo : '/takeover';
    let suffix = '';
    try {
      // An empty optional date means the date is not known.
      await operate(Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== '')), request);
    } catch (error) {
      if (!(error instanceof RequestError)) throw error;
      suffix = '&error=' + error.code;
    }
    return reply.redirect(target + (target.includes('?') ? '&' : '?') + 'lang=' + language(request.query) + suffix, 303);
  });
  app.post('/api/v1/takeover/commands', submit, async (request) => operate(request.body, request));
}
