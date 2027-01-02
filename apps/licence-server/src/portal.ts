// Routes of the public site and of the customer space. Same rules as the API: these pages only present them.
import { rememberDevice } from './attempts.ts';
import { createReadStream } from 'node:fs';
import { join } from 'node:path';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Pool } from 'mysql2/promise';
import { z } from 'zod';
import { RequestError } from '../../../packages/shared/src/runtime.ts';
import { releaseTitle } from './activation.ts';
import { availableDistributions, customerDistribution, markObtained, obtainDistribution } from './distribution.ts';
import { openSupport, replySupport, supportThreads } from './support.ts';
import {
  customerAccount, customerHistory, customerOrder, endSession, issueKey, loginCustomer, orderOffer,
  reconcileSlickPay, registerCustomer, renewTitle, requireCustomer, startSlickPay,
} from './register.ts';
import type { Sale } from './register.ts';
import type { SlickPay } from './slickpay.ts';
import { web } from './web.ts';
import { registerPublicSite } from './public-site.ts';
import {
  downloadsPage, enrolmentAccount, factorEnrolment, licencesPage, orderPage, ordersPage, overviewPage, recoveryCodes,
  securityPage, shownKey, supportPage,
} from './portal-view.ts';
import {
  loginForm, recoveryForm, registrationForm, resetForm,
  verificationForm,
} from './site-view.ts';
import { customerTransfers } from './insights.ts';
import {
  accountSecurity, changePassword, commercialCustomer, confirmFactor, disableFactor, endOtherSessions, greet,
  requestRecovery, requireEnrolled, resetPassword, startFactor, stepUp, verifyAddress,
} from './account.ts';
import type { AccountSettings } from './account.ts';

type Owner = Awaited<ReturnType<typeof customerAccount>>;
type Shield = Parameters<typeof securityPage>[2];
const destinations = { telechargements: '/compte/telechargements', commandes: '/compte/commandes' } as const;
type Destination = keyof typeof destinations;
const loginQuery = z.object({ destination: z.enum(['telechargements', 'commandes']).optional() }).catch({});
const destinationOf = (request: FastifyRequest) => loginQuery.parse(request.query).destination;

export function registerPortal(app: FastifyInstance, pool: Pool,
  site: { origin?: string; basePath?: string; distributionDirectory?: string }, sale: Sale, accounts: AccountSettings,
  preinscription: boolean, payment?: SlickPay) {
  const { cookie, session, to, html, submit, attempt: refusal, form, id: itemId, language, notice, source, remember } =
    web(site, 'nassij_portal', '');
  // An ended session sends back to the login page.
  const attempt = (request: FastifyRequest, reply: FastifyReply, back: string, work: () => Promise<unknown>,
    loginDestination?: Destination) =>
    refusal(request, reply, back, async () => {
      try {
        return await work();
      } catch (error) {
        if (!back.startsWith('/compte') || !(error instanceof RequestError) || error.code !== 'LOGIN_DENIED') throw error;
        return to(reply, request, '/connexion', { erreur: error.code,
          ...(loginDestination && { destination: loginDestination }) });
      }
    });
  const signedIn = (request: FastifyRequest) => requireCustomer(pool, 'Bearer ' + session(request));
  const titleId = (request: FastifyRequest) => {
    const parsed = z.object({ titleId: z.uuid() }).safeParse(request.params);
    if (!parsed.success) throw new RequestError(404, 'NOT_FOUND');
    return parsed.data.titleId;
  };
  // Everything but the account's own security asks for an enrolled second factor.
  const protectedCustomer = async (request: FastifyRequest) => requireEnrolled(pool, accounts, await signedIn(request));
  // Sensitive acts ask for the password and a code again.
  const reauthenticated = async (request: FastifyRequest) => {
    const { password, code } = form(request);
    return stepUp(pool, accounts, await signedIn(request), { password, code });
  };

  const security = async (customer: string) => ({ ...await accountSecurity(pool, customer),
    mail: Boolean(accounts.mail), factorAvailable: Boolean(accounts.factorKey) });
  const fields = (values: Record<string, string>, ...names: string[]) =>
    Object.fromEntries(names.filter((name) => values[name]).map((name) => [name, values[name]!]));
  registerAccountPages();

  registerPublicSite(app, { portal: true, preinscription });
  app.get('/inscription', async (request, reply) =>
    html(reply, registrationForm(language(request), notice(request).erreur)));
  app.get('/connexion', async (request, reply) =>
    html(reply, loginForm(language(request), notice(request), destinationOf(request))));
  app.post('/inscription', submit, async (request, reply) => attempt(request, reply, '/inscription', async () => {
    await greet(pool, accounts, (await registerCustomer(pool, form(request))).id);
    return to(reply, request, '/connexion', { info: 'compte' });
  }));
  app.post('/connexion', { ...submit, config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const destination = destinationOf(request);
      try {
        const { token } = await loginCustomer(pool, fields(form(request), 'email', 'password', 'code'), source(request),
          accounts.factorKey);
        const device = await rememberDevice(pool, 'customer', form(request).email ?? '');
        return to(reply.header('set-cookie', cookie(token, 3600)).header('set-cookie', remember(device)), request,
          destination ? destinations[destination] : '/compte');
      } catch (error) {
        if (!(error instanceof RequestError)) throw error;
        return to(reply, request, '/connexion', { erreur: error.code,
          ...(destination && { destination }) });
      }
    });
  app.post('/deconnexion', submit, async (request, reply) => {
    await endSession(pool, session(request));
    return to(reply.header('set-cookie', cookie('', 0)), request, '/connexion');
  });
  // Every page of the customer space: before enrolment, only the account's security is shown.
  function space(path: string, view: (request: FastifyRequest, customer: string, owner: Owner, shield: Shield) => Promise<string>) {
    const destination = (Object.keys(destinations) as Destination[]).find((key) => destinations[key] === path);
    app.get(path, async (request, reply) => attempt(request, reply, '/compte', async () => {
      const customer = await signedIn(request);
      const shield = await security(customer);
      const owner = await customerAccount(pool, customer);
      if (!shield.factor) return html(reply, enrolmentAccount(language(request), owner, shield, notice(request)));
      return html(reply, await view(request, customer, owner, shield));
    }, destination));
  }
  const released = site.distributionDirectory;
  space('/compte', async (request, customer, owner) => overviewPage(language(request), owner,
    await customerHistory(pool, customer), await supportThreads(pool, customer), notice(request)));
  space('/compte/licences', async (request, customer, owner) => licencesPage(language(request), owner,
    await customerHistory(pool, customer), sale, await customerTransfers(pool, customer), notice(request)));
  space(destinations.commandes, async (request, customer, owner) =>
    ordersPage(language(request), owner, await customerHistory(pool, customer), sale, notice(request)));
  space('/compte/commandes/:id', async (request, customer, owner) =>
    orderPage(language(request), owner, await customerOrder(pool, customer, itemId(request)), Boolean(payment), notice(request)));
  const returnUrl = (request: FastifyRequest, orderId: string) =>
    site.origin + (site.basePath ?? '') + '/compte/commandes/' + orderId + '?lang=' + language(request);
  // The invoice is prepared as soon as a paid order exists. The payer then follows a link: a form may not be
  // redirected to another site, and a provider that does not answer must not lose the order.
  const invoiced = async (request: FastifyRequest, reply: FastifyReply, provider: SlickPay, customer: string, orderId: string) => {
    const path = '/compte/commandes/' + orderId;
    return attempt(request, reply, path, async () => {
      await startSlickPay(pool, provider, { orderId, customer, returnUrl: returnUrl(request, orderId) });
      return to(reply, request, path);
    });
  };
  if (payment) {
    app.post('/compte/commandes/:id/paiement', submit, async (request, reply) => {
      const orderId = itemId(request);
      const path = '/compte/commandes/' + orderId;
      return attempt(request, reply, path, async () => {
        const customer = await commercialCustomer(pool, accounts, await signedIn(request));
        await startSlickPay(pool, payment, { orderId, customer, returnUrl: returnUrl(request, orderId) });
        return to(reply, request, path);
      });
    });
    app.post('/compte/commandes/:id/rapprochement', submit, async (request, reply) => {
      const orderId = itemId(request);
      const path = '/compte/commandes/' + orderId;
      return attempt(request, reply, path, async () => {
        const customer = await protectedCustomer(request);
        const state = await reconcileSlickPay(pool, payment, { orderId, customer });
        return to(reply, request, path, { info: state === 'confirmed' ? 'paiement-confirme' : state === 'pending'
          ? 'paiement-attente' : 'paiement-examen' });
      });
    });
  }
  space(destinations.telechargements, async (request, customer, owner) =>
    downloadsPage(language(request), owner, released ? await availableDistributions(pool, customer) : []));
  space('/compte/assistance', async (request, customer, owner) =>
    supportPage(language(request), owner, await supportThreads(pool, customer), notice(request)));
  space('/compte/securite', async (request, _customer, owner, shield) =>
    securityPage(language(request), owner, shield, notice(request)));
  app.post('/compte/commandes', submit, async (request, reply) => attempt(request, reply, '/compte/commandes', async () => {
    const customer = await commercialCustomer(pool, accounts, await signedIn(request));
    const ordered = await orderOffer(pool, customer, { acceptedTerms: 'none', ...form(request) }, sale);
    if (payment && ordered.state === 'pending-payment') return invoiced(request, reply, payment, customer, ordered.orderId!);
    return to(reply, request, '/compte/commandes', { info: ordered.state === 'pending-review' ? 'examen' : 'commande' });
  }));
  app.post('/compte/titres/:titleId/cle', submit, async (request, reply) => attempt(request, reply, '/compte/licences', async () => {
    const owner = await commercialCustomer(pool, accounts, await reauthenticated(request));
    const { licenceKey } = await issueKey(pool, titleId(request),
      { customer: owner, replace: form(request).replace === 'yes' }, accounts.factorKey);
    return html(reply, shownKey(language(request), licenceKey));
  }));
  app.post('/compte/titres/:titleId/renouvellement', submit, async (request, reply) =>
    attempt(request, reply, '/compte/licences', async () => {
      const customer = await protectedCustomer(request);
      const renewed = await renewTitle(pool, customer, titleId(request),
        { acceptedTerms: 'none', ...form(request) }, sale);
      // A paid renewal is an order until the publisher has reconciled the payment.
      if (payment && renewed.state === 'pending-payment') return invoiced(request, reply, payment, customer, renewed.orderId!);
      return 'orderId' in renewed ? to(reply, request, '/compte/commandes', {
        info: renewed.state === 'pending-review' ? 'examen' : 'commande' })
        : to(reply, request, '/compte/licences', { info: 'renouvellement' });
    }));
  app.post('/compte/titres/:titleId/liberation', submit, async (request, reply) =>
    attempt(request, reply, '/compte/licences', async () => {
      const customer = await reauthenticated(request);
      const { reason, confirm } = form(request);
      const parsed = z.string().trim().min(3).max(300).safeParse(reason);
      if (!parsed.success || confirm !== 'yes') throw new RequestError(422, 'INVALID_REQUEST');
      await releaseTitle(pool, titleId(request), { customer }, parsed.data);
      return to(reply, request, '/compte/licences', { info: 'liberation' });
    }));
  if (site.distributionDirectory) {
    const directory = site.distributionDirectory;
    const limited = { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } };
    app.get('/compte/distributions/:id', limited, async (request, reply) => {
      const found = await obtainDistribution(pool, await protectedCustomer(request), itemId(request));
      return reply.type('application/gzip').header('content-length', found.bytes)
        .header('content-disposition', `attachment; filename="nassij-${found.version}.tar.gz"`)
        .send(createReadStream(join(directory, found.id)));
    });
    app.get('/compte/distributions/:id/manifeste', limited, async (request, reply) => {
      const found = await customerDistribution(pool, await protectedCustomer(request), itemId(request));
      return reply.type('text/plain; charset=utf-8')
        .header('content-disposition', `attachment; filename="nassij-${found.version}.manifeste"`).send(found.manifest);
    });
    app.get('/compte/distributions/:id/cpanel', limited, async (request, reply) => {
      const customer = await protectedCustomer(request);
      const found = await customerDistribution(pool, customer, itemId(request));
      if (!found.update_manifest) throw new RequestError(404, 'NOT_FOUND');
      await markObtained(pool, customer, found.version);
      return reply.type('application/zip').header('cache-control', 'private, no-store')
        .header('content-disposition', `attachment; filename="NASSIJ-${found.version}-cPanel.zip"`)
        .send(createReadStream(join(directory, found.id + '.cpanel')));
    });
    app.get('/compte/distributions/:id/mise-a-jour', limited, async (request, reply) => {
      const found = await customerDistribution(pool, await protectedCustomer(request), itemId(request));
      if (!found.update_manifest) throw new RequestError(404, 'NOT_FOUND');
      return reply.type('text/plain; charset=utf-8').header('cache-control', 'private, no-store')
        .header('content-disposition', `attachment; filename="NASSIJ-${found.version}-mise-a-jour.jwt"`).send(found.update_manifest);
    });
  }
  app.post('/compte/assistance', submit, async (request, reply) => attempt(request, reply, '/compte/assistance', async () => {
    await openSupport(pool, await protectedCustomer(request), form(request));
    return to(reply, request, '/compte/assistance', { info: 'assistance' });
  }));
  app.post('/compte/assistance/:id', submit, async (request, reply) => attempt(request, reply, '/compte/assistance', async () => {
    await replySupport(pool, await protectedCustomer(request), itemId(request), form(request).body);
    return to(reply, request, '/compte/assistance', { info: 'assistance' });
  }));

  function registerAccountPages() {
    const guarded = { ...submit, config: { rateLimit: { max: 20, timeWindow: '1 minute' } } };
    const linked = (request: FastifyRequest) => z.object({ jeton: z.string() }).catch({ jeton: '' }).parse(request.query).jeton;
    app.get('/verification', async (request, reply) =>
      html(reply, verificationForm(language(request), linked(request), notice(request))));
    app.post('/verification', guarded, async (request, reply) => attempt(request, reply, '/verification', async () => {
      await verifyAddress(pool, form(request).jeton);
      return to(reply, request, '/connexion', { info: 'verification' });
    }));
    app.get('/recuperation', async (request, reply) =>
      html(reply, recoveryForm(language(request), Boolean(accounts.mail), notice(request))));
    app.post('/recuperation', guarded, async (request, reply) => attempt(request, reply, '/recuperation', async () => {
      const origin = accounts.origin?.();
      if (!accounts.mail || !origin) throw new RequestError(503, 'MAIL_UNAVAILABLE');
      await requestRecovery(pool, form(request).email ?? '', origin);
      return to(reply, request, '/recuperation', { info: 'recuperation' });
    }));
    app.get('/reinitialisation', async (request, reply) =>
      html(reply, resetForm(language(request), linked(request), notice(request))));
    app.post('/reinitialisation', guarded, async (request, reply) => {
      const token = form(request).jeton ?? '';
      try {
        await resetPassword(pool, token, form(request).password);
      } catch (error) {
        if (!(error instanceof RequestError)) throw error;
        return to(reply, request, '/reinitialisation', { jeton: token, erreur: error.code });
      }
      return to(reply, request, '/connexion', { info: 'motdepasse' });
    });
    app.post('/compte/verification', guarded, async (request, reply) => attempt(request, reply, '/compte', async () => {
      await greet(pool, accounts, await signedIn(request));
      return to(reply, request, '/compte', { info: 'courriel' });
    }));
    app.post('/compte/sessions', guarded, async (request, reply) => attempt(request, reply, '/compte/securite', async () => {
      await endOtherSessions(pool, await signedIn(request), session(request)!);
      return to(reply, request, '/compte/securite', { info: 'sessions' });
    }));
    app.post('/compte/mot-de-passe', guarded, async (request, reply) => attempt(request, reply, '/compte/securite', async () => {
      const { password, next, code } = form(request);
      await changePassword(pool, accounts, await signedIn(request),
        { current: password ?? '', next: next ?? '', code, session: session(request)! });
      return to(reply, request, '/compte/securite', { info: 'motdepasse' });
    }));
    const factorKey = accounts.factorKey;
    if (!factorKey) return;
    app.post('/compte/facteur', guarded, async (request, reply) => attempt(request, reply, '/compte', async () => {
      const seed = await startFactor(pool, factorKey, await signedIn(request), form(request).password ?? '');
      return html(reply, factorEnrolment(language(request), seed, notice(request)));
    }));
    app.post('/compte/facteur/confirmation', guarded, async (request, reply) => attempt(request, reply, '/compte', async () => {
      const codes = await confirmFactor(pool, factorKey, await signedIn(request), form(request).code ?? '', session(request)!);
      return html(reply, recoveryCodes(language(request), codes));
    }));
    app.post('/compte/facteur/retrait', guarded, async (request, reply) => attempt(request, reply, '/compte/securite', async () => {
      const { password, code } = form(request);
      await disableFactor(pool, factorKey, await signedIn(request),
        { password: password ?? '', code: code ?? '', session: session(request)! });
      return to(reply, request, '/compte', { info: 'operation' });
    }));
  }
}
