// HTTP surface of the customer account and of activation. The customer pages are in portal.ts.
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'mysql2/promise';
import { z } from 'zod';
import { RequestError } from '../../../packages/shared/src/runtime.ts';
import { confirmActivation, releaseByInstance, releaseTitle, renewLease, startActivation } from './activation.ts';
import type { Issuer } from './activation.ts';
import { catalogue, customerHistory, issueKey, loginCustomer, orderOffer, registerCustomer, renewFree, requireCustomer } from './register.ts';

export function registerCommerce(app: FastifyInstance, pool: Pool, issuer: Issuer,
  sale: { termsVersion: string; offerUnqualified: boolean }) {
  const limited = { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } };
  const customer = (request: FastifyRequest) => requireCustomer(pool, request.headers.authorization);
  const titleId = (request: FastifyRequest) => {
    const parsed = z.object({ titleId: z.uuid() }).safeParse(request.params);
    if (!parsed.success) throw new RequestError(404, 'NOT_FOUND');
    return parsed.data.titleId;
  };

  app.get('/api/v1/offers', async () => ({ ...catalogue, termsVersion: sale.termsVersion,
    hosting: 'NASSIJ est destiné exclusivement à des installations hébergées en Algérie.' }));
  app.post('/api/v1/customers', limited, async (request, reply) => reply.code(201).send(await registerCustomer(pool, request.body)));
  app.post('/api/v1/customer/session', { config: { rateLimit: { max: 8, timeWindow: '1 minute' } } },
    async (request) => loginCustomer(pool, request.body, { address: request.ip }));
  app.get('/api/v1/customer', async (request) => customerHistory(pool, await customer(request)));
  app.post('/api/v1/customer/orders', limited, async (request, reply) =>
    reply.code(201).send(await orderOffer(pool, await customer(request), request.body, sale)));
  app.post('/api/v1/customer/titles/:titleId/key', limited, async (request) => issueKey(pool, await customer(request), titleId(request)));
  app.post('/api/v1/customer/titles/:titleId/renewal', limited, async (request) =>
    renewFree(pool, await customer(request), titleId(request), request.body, sale));
  app.post('/api/v1/customer/titles/:titleId/release', limited, async (request) => {
    const account = await customer(request);
    const parsed = z.strictObject({ reason: z.string().trim().min(3).max(300) }).safeParse(request.body);
    if (!parsed.success) throw new RequestError(422, 'INVALID_REQUEST');
    return releaseTitle(pool, titleId(request), { customer: account }, parsed.data.reason);
  });

  app.post('/api/v1/activations', limited, async (request, reply) =>
    reply.code(201).send(await startActivation(pool, request.body)));
  app.post('/api/v1/activations/confirm', limited, async (request) => confirmActivation(pool, issuer, request.body));
  app.post('/api/v1/leases', limited, async (request) => renewLease(pool, issuer, request.body));
  app.post('/api/v1/releases', limited, async (request) => releaseByInstance(pool, request.body));
}
