// Publisher web area. Same operations as the server command line, journalled under the operator's address.
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'mysql2/promise';
import { rememberDevice } from './attempts.ts';
import { z } from 'zod';
import { RequestError } from '../../../packages/shared/src/runtime.ts';
import { forceRelease, releaseTitle, revokeTitle } from './activation.ts';
import { withdrawDistribution } from './distribution.ts';
import { editorHome, editorLogin } from './editor-view.ts';
import {
  confirmOperator, endOperatorSession, loginOperator, publisherOverview, requireOperator,
} from './operator.ts';
import { confirmPayment } from './register.ts';
import { answerSupport, closeSupport, supportThreads } from './support.ts';
import { web } from './web.ts';

const reason = z.string().trim().min(3).max(120);
const evidence = z.object({ reason: z.string().trim().min(10).max(300), evidence: z.string().trim().min(3).max(120) });

export function registerEditor(app: FastifyInstance, pool: Pool, site: { origin?: string; basePath?: string; operatorKey: Buffer }) {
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
  app.get(home, async (request, reply) => attempt(request, reply, login, async () => {
    await requireOperator(pool, session(request));
    return html(reply, editorHome(language(request), await publisherOverview(pool), await supportThreads(pool), notice(request)));
  }));

  // `sensitive` acts ask for the password again; the others only need the session.
  function act(path: string, sensitive: boolean,
    work: (request: FastifyRequest, operator: string, fields: Record<string, string>) => Promise<unknown>) {
    app.post(path, submit, async (request, reply) => attempt(request, reply, home, async () => {
      const operator = sensitive ? await confirmOperator(pool, session(request), form(request).password)
        : (await requireOperator(pool, session(request))).email;
      await work(request, operator, form(request));
      return to(reply, request, home, { info: 'operation' });
    }));
  }
  const checked = <T>(schema: z.ZodType<T>, value: unknown) => {
    const parsed = schema.safeParse(value);
    if (!parsed.success) throw new RequestError(422, 'INVALID_REQUEST');
    return parsed.data;
  };
  act('/editeur/commandes/:id/paiement', true, (request, operator, fields) =>
    confirmPayment(pool, { orderId: id(request), reference: checked(reason, fields.reference), operator }));
  act('/editeur/titres/:id/liberation', true, (request, operator, fields) =>
    releaseTitle(pool, id(request), { operator }, checked(reason, fields.reason)));
  act('/editeur/titres/:id/liberation-forcee', true, (request, operator, fields) =>
    forceRelease(pool, { titleId: id(request), operator, ...checked(evidence, fields) }));
  act('/editeur/titres/:id/revocation', true, (request, operator, fields) =>
    revokeTitle(pool, { titleId: id(request), operator, reason: checked(reason, fields.reason) }));
  act('/editeur/distributions/:id/retrait', true, (request, operator, fields) =>
    withdrawDistribution(pool, { id: id(request), operator, reason: checked(reason, fields.reason),
      security: fields.security === 'yes', replacedBy: fields.replacedBy || undefined }));
  act('/editeur/assistance/:id', false, (request, operator, fields) =>
    answerSupport(pool, { requestId: id(request), body: fields.body ?? '', operator }));
  act('/editeur/assistance/:id/cloture', false, (request) => closeSupport(pool, id(request)));
}
