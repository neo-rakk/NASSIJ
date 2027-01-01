// HTTP surface of the customer account and of activation. The customer pages are in portal.ts.
import { createReadStream } from 'node:fs';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'mysql2/promise';
import { z } from 'zod';
import { RequestError } from '../../../packages/shared/src/runtime.ts';
import { commercialCustomer, greet, requireEnrolled, stepUp } from './account.ts';
import type { AccountSettings } from './account.ts';
import { confirmActivation, downloadUpdate, releaseByInstance, releaseTitle, renewLease, startActivation } from './activation.ts';
import type { Issuer } from './activation.ts';
import { catalogue, customerHistory, issueKey, loginCustomer, orderOffer, registerCustomer, renewTitle, requireCustomer } from './register.ts';

export function registerCommerce(app: FastifyInstance, pool: Pool, issuer: Issuer,
  sale: { termsVersion: string; offerUnqualified: boolean }, accounts: AccountSettings) {
  const limited = { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } };
  const customer = (request: FastifyRequest) => requireCustomer(pool, request.headers.authorization);
  const titleId = (request: FastifyRequest) => {
    const parsed = z.object({ titleId: z.uuid() }).safeParse(request.params);
    if (!parsed.success) throw new RequestError(404, 'NOT_FOUND');
    return parsed.data.titleId;
  };

  app.get('/api/v1/offers', async () => ({ ...catalogue, termsVersion: sale.termsVersion,
    hosting: 'NASSIJ est destiné exclusivement à des installations hébergées en Algérie.' }));
  const trading = async (request: FastifyRequest) => commercialCustomer(pool, accounts, await customer(request));
  app.post('/api/v1/customers', limited, async (request, reply) => {
    const created = await registerCustomer(pool, request.body);
    await greet(pool, accounts, created.id);
    return reply.code(201).send(created);
  });
  app.post('/api/v1/customer/session', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (request) => loginCustomer(pool, request.body, { address: request.ip }, accounts.factorKey));
  const enrolled = async (request: FastifyRequest) => requireEnrolled(pool, accounts, await customer(request));
  const proof = { password: z.string().max(128), code: z.string().max(40) };
  app.get('/api/v1/customer', async (request) => customerHistory(pool, await enrolled(request)));
  app.post('/api/v1/customer/orders', limited, async (request, reply) =>
    reply.code(201).send(await orderOffer(pool, await trading(request), request.body, sale)));
  app.post('/api/v1/customer/titles/:titleId/key', limited, async (request) => {
    const owner = await trading(request);
    const parsed = z.strictObject({ ...proof, replace: z.literal(true).optional() }).safeParse(request.body);
    if (!parsed.success) throw new RequestError(422, 'INVALID_REQUEST');
    await stepUp(pool, accounts, owner, parsed.data);
    return issueKey(pool, titleId(request), { customer: owner, replace: parsed.data.replace }, accounts.factorKey);
  });
  app.post('/api/v1/customer/titles/:titleId/renewal', limited, async (request) =>
    renewTitle(pool, await enrolled(request), titleId(request), request.body, sale));
  app.post('/api/v1/customer/titles/:titleId/release', limited, async (request) => {
    const account = await enrolled(request);
    const parsed = z.strictObject({ reason: z.string().trim().min(3).max(300), ...proof }).safeParse(request.body);
    if (!parsed.success) throw new RequestError(422, 'INVALID_REQUEST');
    await stepUp(pool, accounts, account, parsed.data);
    return releaseTitle(pool, titleId(request), { customer: account }, parsed.data.reason);
  });

  app.post('/api/v1/activations', limited, async (request, reply) =>
    reply.code(201).send(await startActivation(pool, request.body)));
  app.post('/api/v1/activations/confirm', limited, async (request) => confirmActivation(pool, issuer, request.body));
  app.post('/api/v1/leases', limited, async (request) => renewLease(pool, issuer, request.body));
  app.post('/api/v1/updates/archives', limited, async (request, reply) => {
    const file = await downloadUpdate(pool, issuer, request.body);
    return reply.type('application/octet-stream').header('content-length', file.bytes)
      .send(createReadStream(file.path));
  });
  app.post('/api/v1/releases', limited, async (request) => releaseByInstance(pool, request.body));
}
