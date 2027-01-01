// Publisher web area. Same operations as the server command line, journalled under the operator's address.
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'mysql2/promise';
import { rememberDevice } from './attempts.ts';
import { z } from 'zod';
import { RequestError } from '../../../packages/shared/src/runtime.ts';
import { forceRelease, releaseTitle, revokeTitle } from './activation.ts';
import { withdrawDistribution } from './distribution.ts';
import {
  editorHome, editorLogin, journalView, licencesView, ordersView, organisationsView, supportView, versionsView,
} from './editor-view.ts';
import { allowReissue, confirmSportClub, correctSportClub, reinstateTitle, resumeTitle, suspendTitle } from './standing.ts';
import { activationList, journalList, organisationList, publisherFigures } from './insights.ts';
import {
  confirmOperator, endOperatorSession, loginOperator, publisherOverview, requireOperator,
} from './operator.ts';
import { approveReview, confirmPayment, correctOfficialNames, issueKey, issueManualTitle, reconcileSlickPay, refuseReview } from './register.ts';
import type { SlickPay } from './slickpay.ts';
import { shownKey } from './portal-view.ts';
import { answerSupport, closeSupport, supportThreads } from './support.ts';
import { web } from './web.ts';

const reason = z.string().trim().min(3).max(120);
const evidence = z.object({ reason: z.string().trim().min(10).max(300), evidence: z.string().trim().min(3).max(120) });

export function registerEditor(app: FastifyInstance, pool: Pool, site: { origin?: string; basePath?: string; operatorKey: Buffer },
  payment?: SlickPay) {
  const { cookie, session, to, html, submit, attempt, form, id, language, notice, source, remember } = web(site, 'nassij_editor', '/editeur');
  const home = '/editeur';
  const login = '/editeur/connexion';

  app.get(login, async (request, reply) => html(reply, editorLogin(language(request), notice(request))));
  app.post(login, { ...submit, config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (request, reply) => attempt(request, reply, login, async () => {
      const { token } = await loginOperator(pool, site.operatorKey, form(request), source(request));
      const device = await rememberDevice(pool, 'operator', form(request).email ?? '');
      return to(reply.header('set-cookie', cookie(token, 1800)).header('set-cookie', remember(device)), request, home);
    }));
  app.post('/editeur/deconnexion', submit, async (request, reply) => {
    await endOperatorSession(pool, session(request));
    return to(reply.header('set-cookie', cookie('', 0)), request, login);
  });
  function view(path: string, render: (request: FastifyRequest, operator: string) => Promise<string>) {
    app.get(path, async (request, reply) => attempt(request, reply, login, async () => {
      const { email } = await requireOperator(pool, session(request));
      return html(reply, await render(request, email));
    }));
  }
  const pageNumber = (request: FastifyRequest) =>
    z.object({ page: z.coerce.number().int().min(1).max(10_000) }).catch({ page: 1 }).parse(request.query).page;
  view(home, async (request, operator) =>
    editorHome(language(request), operator, await publisherFigures(pool), notice(request)));
  view('/editeur/commandes', async (request, operator) =>
    ordersView(language(request), operator, (await publisherOverview(pool)).orders, notice(request), Boolean(payment)));
  view('/editeur/licences', async (request, operator) => licencesView(language(request), operator,
    (await publisherOverview(pool)).titles, await activationList(pool), notice(request)));
  view('/editeur/organisations', async (request, operator) => organisationsView(language(request), operator,
    await organisationList(pool, pageNumber(request)), pageNumber(request), notice(request)));
  view('/editeur/distributions', async (request, operator) =>
    versionsView(language(request), operator, (await publisherOverview(pool)).distributions, notice(request)));
  view('/editeur/assistance', async (request, operator) =>
    supportView(language(request), operator, await supportThreads(pool), notice(request)));
  view('/editeur/journal', async (request, operator) => journalView(language(request), operator,
    await journalList(pool, pageNumber(request)), pageNumber(request), notice(request)));

  // `sensitive` acts ask for the password again; the others only need the session.
  function act(path: string, back: string, sensitive: boolean,
    work: (request: FastifyRequest, operator: string, fields: Record<string, string>) => Promise<unknown>) {
    app.post(path, submit, async (request, reply) => attempt(request, reply, back, async () => {
      const operator = sensitive ? await confirmOperator(pool, session(request), form(request).password)
        : (await requireOperator(pool, session(request))).email;
      await work(request, operator, form(request));
      return to(reply, request, back, { info: 'operation' });
    }));
  }
  const checked = <T>(schema: z.ZodType<T>, value: unknown) => {
    const parsed = schema.safeParse(value);
    if (!parsed.success) throw new RequestError(422, 'INVALID_REQUEST');
    return parsed.data;
  };
  act('/editeur/commandes/:id/paiement', '/editeur/commandes', true, (request, operator, fields) =>
    confirmPayment(pool, { orderId: id(request), reference: checked(reason, fields.reference), operator }));
  act('/editeur/commandes/:id/delivrance', '/editeur/licences', true, (request, operator, fields) =>
    issueManualTitle(pool, { orderId: id(request), reason: fields.reason ?? '', operator }));
  if (payment) {
    app.post('/editeur/commandes/:id/rapprochement', submit, async (request, reply) =>
      attempt(request, reply, '/editeur/commandes', async () => {
        const operator = await confirmOperator(pool, session(request), form(request).password);
        const state = await reconcileSlickPay(pool, payment, { orderId: id(request), operator, foundInvoice: form(request).invoice });
        return to(reply, request, '/editeur/commandes', { info: state === 'confirmed' ? 'operation'
          : state === 'pending' ? 'paiement-attente' : 'paiement-examen' });
      }));
  }
  for (const [path, decide] of [['accord', approveReview], ['refus', refuseReview]] as const) {
    act('/editeur/commandes/:id/' + path, '/editeur/commandes', true, (request, operator, fields) =>
      decide(pool, { orderId: id(request), operator, reason: checked(reason, fields.reason),
        registrationRevision: checked(z.string().regex(/^\d+$/).transform(Number), fields.registrationRevision) }));
  }
  act('/editeur/organisations/:id/confirmation-csa', '/editeur/organisations', true, (request, operator, fields) =>
    confirmSportClub(pool, { customerId: id(request), operator,
      ...checked(z.object({ nature: z.enum(['csa-unisport', 'csa-omnisports']),
        reason: z.string().trim().min(10).max(300) }), fields) }));
  act('/editeur/organisations/:id/rectification-csa', '/editeur/organisations', true, (request, operator, fields) =>
    correctSportClub(pool, { customerId: id(request), operator, reason: checked(z.string().trim().min(10).max(300), fields.reason) }));
  act('/editeur/organisations/:id/denominations', '/editeur/organisations', true, (request, operator, fields) =>
    correctOfficialNames(pool, id(request), operator, fields));
  app.post('/editeur/titres/:id/cle', submit, async (request, reply) =>
    attempt(request, reply, '/editeur/licences', async () => {
      const operator = await confirmOperator(pool, session(request), form(request).password);
      const { licenceKey } = await issueKey(pool, id(request), { operator }, site.operatorKey);
      return html(reply, shownKey(language(request), licenceKey, '/editeur/licences'));
    }));
  act('/editeur/titres/:id/liberation', '/editeur/licences', true, (request, operator, fields) =>
    releaseTitle(pool, id(request), { operator }, checked(reason, fields.reason)));
  act('/editeur/titres/:id/liberation-forcee', '/editeur/licences', true, (request, operator, fields) =>
    forceRelease(pool, { titleId: id(request), operator, ...checked(evidence, fields) }));
  act('/editeur/titres/:id/revocation', '/editeur/licences', true, (request, operator, fields) =>
    revokeTitle(pool, { titleId: id(request), operator, reason: checked(reason, fields.reason) }));
  for (const [path, decide] of [['suspension', suspendTitle], ['reprise', resumeTitle], ['reactivation', reinstateTitle],
    ['nouvelle-delivrance', allowReissue]] as const) {
    act('/editeur/titres/:id/' + path, '/editeur/licences', true, (request, operator, fields) =>
      decide(pool, { titleId: id(request), operator, reason: checked(reason, fields.reason) }));
  }
  act('/editeur/distributions/:id/retrait', '/editeur/distributions', true, (request, operator, fields) =>
    withdrawDistribution(pool, { id: id(request), operator, reason: checked(reason, fields.reason),
      security: fields.security === 'yes', replacedBy: fields.replacedBy || undefined }));
  act('/editeur/assistance/:id', '/editeur/assistance', false, (request, operator, fields) =>
    answerSupport(pool, { requestId: id(request), body: fields.body ?? '', operator }));
  act('/editeur/assistance/:id/cloture', '/editeur/assistance', false, (request) => closeSupport(pool, id(request)));
}
