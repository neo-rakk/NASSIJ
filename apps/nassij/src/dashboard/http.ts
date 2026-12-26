import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'mysql2/promise';
import type { AssociationConfig } from '../config.ts';
import { language } from '../view.ts';
import { dashboard } from './queries.ts';
import { dashboardPage } from './view.ts';

export function registerDashboard(
  app: FastifyInstance, pool: Pool, config: AssociationConfig, session: (request: FastifyRequest) => string | undefined,
) {
  app.get('/dashboard', async (request, reply) => {
    const lang = language(request.query);
    return reply.type('text/html; charset=utf-8').send(
      dashboardPage(lang, config.mode === 'recette', await dashboard(pool, config, session(request), lang)));
  });
  app.get('/api/v1/dashboard', async (request) =>
    dashboard(pool, config, session(request), language(request.query)));
}
