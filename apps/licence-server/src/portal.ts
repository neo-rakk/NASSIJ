// Customer pages of the portal, French and Arabic, without client script. Same rules as the API: this file only
// presents them. The publisher has no web area yet.
import { rememberDevice } from './attempts.ts';
import { createReadStream } from 'node:fs';
import { join } from 'node:path';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Pool } from 'mysql2/promise';
import { z } from 'zod';
import { RequestError } from '../../../packages/shared/src/runtime.ts';
import { releaseTitle } from './activation.ts';
import { availableDistributions, customerDistribution } from './distribution.ts';
import { openSupport, replySupport, supportThreads } from './support.ts';
import {
  confirmPassword, customerAccount, customerHistory, endSession, issueKey, loginCustomer, orderOffer,
  registerCustomer, renewFree, requireCustomer,
} from './register.ts';
import type { Sale } from './register.ts';
import { web } from './web.ts';
import { account, home, loginForm, registrationForm, shownKey, stylesheet } from './portal-view.ts';

export function registerPortal(app: FastifyInstance, pool: Pool,
  site: { origin?: string; distributionDirectory?: string }, sale: Sale) {
  const { cookie, session, to, html, submit, attempt: refusal, form, id: itemId, language, notice, source, remember } =
    web(site, 'nassij_portal', '/');
  // An ended session sends back to the login page.
  const attempt = (request: FastifyRequest, reply: FastifyReply, back: string, work: () => Promise<unknown>) =>
    refusal(request, reply, back, async () => {
      try {
        return await work();
      } catch (error) {
        if (back !== '/compte' || !(error instanceof RequestError) || error.code !== 'LOGIN_DENIED') throw error;
        return to(reply, request, '/connexion', { erreur: error.code });
      }
    });
  const signedIn = (request: FastifyRequest) => requireCustomer(pool, 'Bearer ' + session(request));
  const titleId = (request: FastifyRequest) => {
    const parsed = z.object({ titleId: z.uuid() }).safeParse(request.params);
    if (!parsed.success) throw new RequestError(404, 'NOT_FOUND');
    return parsed.data.titleId;
  };
  // Sensitive acts ask for the password again (multi-factor authentication is not built).
  const reauthenticated = async (request: FastifyRequest) => {
    const customer = await signedIn(request);
    await confirmPassword(pool, customer, form(request).password ?? '');
    return customer;
  };

  app.get('/portail.css', async (_request, reply) => reply.type('text/css; charset=utf-8').send(stylesheet));
  app.get('/', async (request, reply) => html(reply, home(language(request))));
  app.get('/inscription', async (request, reply) =>
    html(reply, registrationForm(language(request), notice(request).erreur)));
  app.get('/connexion', async (request, reply) =>
    html(reply, loginForm(language(request), notice(request))));
  app.post('/inscription', submit, async (request, reply) => attempt(request, reply, '/inscription', async () => {
    await registerCustomer(pool, form(request));
    return to(reply, request, '/connexion', { info: 'compte' });
  }));
  app.post('/connexion', { ...submit, config: { rateLimit: { max: 8, timeWindow: '1 minute' } } },
    async (request, reply) => attempt(request, reply, '/connexion', async () => {
      const { token } = await loginCustomer(pool, form(request), source(request));
      const device = await rememberDevice(pool, 'customer', form(request).email ?? '');
      return to(reply.header('set-cookie', cookie(token, 3600)).header('set-cookie', remember(device)), request, '/compte');
    }));
  app.post('/deconnexion', submit, async (request, reply) => {
    await endSession(pool, session(request));
    return to(reply.header('set-cookie', cookie('', 0)), request, '/connexion');
  });
  app.get('/compte', async (request, reply) => attempt(request, reply, '/compte', async () => {
    const customer = await signedIn(request);
    return html(reply, account(language(request), await customerAccount(pool, customer),
      await customerHistory(pool, customer), sale, notice(request),
      site.distributionDirectory ? await availableDistributions(pool, customer) : [],
      await supportThreads(pool, customer)));
  }));
  app.post('/compte/commandes', submit, async (request, reply) => attempt(request, reply, '/compte', async () => {
    const customer = await signedIn(request);
    const { offer, acceptedTerms } = form(request);
    await orderOffer(pool, customer, { offer, acceptedTerms: acceptedTerms ?? 'none' }, sale);
    return to(reply, request, '/compte', { info: 'commande' });
  }));
  app.post('/compte/titres/:titleId/cle', submit, async (request, reply) => attempt(request, reply, '/compte', async () => {
    const { licenceKey } = await issueKey(pool, await reauthenticated(request), titleId(request));
    return html(reply, shownKey(language(request), licenceKey));
  }));
  app.post('/compte/titres/:titleId/renouvellement', submit, async (request, reply) =>
    attempt(request, reply, '/compte', async () => {
      await renewFree(pool, await signedIn(request), titleId(request),
        { acceptedTerms: form(request).acceptedTerms ?? 'none' }, sale);
      return to(reply, request, '/compte', { info: 'renouvellement' });
    }));
  app.post('/compte/titres/:titleId/liberation', submit, async (request, reply) =>
    attempt(request, reply, '/compte', async () => {
      const customer = await reauthenticated(request);
      const { reason, confirm } = form(request);
      const parsed = z.string().trim().min(3).max(300).safeParse(reason);
      if (!parsed.success || confirm !== 'yes') throw new RequestError(422, 'INVALID_REQUEST');
      await releaseTitle(pool, titleId(request), { customer }, parsed.data);
      return to(reply, request, '/compte', { info: 'liberation' });
    }));
  if (site.distributionDirectory) {
    const directory = site.distributionDirectory;
    const limited = { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } };
    app.get('/compte/distributions/:id', limited, async (request, reply) => {
      const found = await customerDistribution(pool, await signedIn(request), itemId(request));
      return reply.type('application/gzip').header('content-length', found.bytes)
        .header('content-disposition', `attachment; filename="nassij-${found.version}.tar.gz"`)
        .send(createReadStream(join(directory, found.id)));
    });
    app.get('/compte/distributions/:id/manifeste', limited, async (request, reply) => {
      const found = await customerDistribution(pool, await signedIn(request), itemId(request));
      return reply.type('text/plain; charset=utf-8')
        .header('content-disposition', `attachment; filename="nassij-${found.version}.manifeste"`).send(found.manifest);
    });
  }
  app.post('/compte/assistance', submit, async (request, reply) => attempt(request, reply, '/compte', async () => {
    await openSupport(pool, await signedIn(request), form(request));
    return to(reply, request, '/compte', { info: 'assistance' });
  }));
  app.post('/compte/assistance/:id', submit, async (request, reply) => attempt(request, reply, '/compte', async () => {
    await replySupport(pool, await signedIn(request), itemId(request), form(request).body);
    return to(reply, request, '/compte', { info: 'assistance' });
  }));
}
