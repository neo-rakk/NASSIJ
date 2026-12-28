import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'mysql2/promise';
import { z } from 'zod';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { language } from '../view.ts';
import { governanceAgenda } from './agenda.ts';
import { agendaPage, historyPage } from './agenda-view.ts';
import { operateGovernance } from './commands.ts';
import { formCommand } from './form.ts';
import { frameworkHistory } from './history.ts';
import { operateMeeting } from './meetings.ts';
import { rulesPage } from './rules-view.ts';
import { governanceTemplates, handoverDossier, remindObligation } from './templates.ts';
import { handoverDossierPage, templatesPage } from './templates-view.ts';
import { meetingPage, organPage, organsPage, workspacePage } from './view.ts';
import { decisionDossier, meetingDetail, officerWorkspace, organDetail, organDirectory,
  ruleRegister } from './workspace.ts';

const form = z.record(z.string(), z.string());
const returnPath = /^\/governance(?:\/(?:organs|meetings)(?:\/[0-9a-f-]{36})?|\/rules)?$/;
const identifier = z.object({ id: z.uuid() });

export function registerGovernance(
  app: FastifyInstance, pool: Pool, config: AssociationConfig, session: (request: FastifyRequest) => string | undefined,
  origin: (request: FastifyRequest) => Promise<void>,
) {
  const recette = config.mode === 'recette';
  // Minutes and agendas exceed the default form limit, notably in Arabic.
  const submit = { preHandler: origin, bodyLimit: 160 * 1024, config: { rateLimit: { max: 120, timeWindow: '1 minute' } } };
  const err = (request: FastifyRequest) => z.object({ error: z.string().max(50) }).safeParse(request.query).data?.error;
  const param = (request: FastifyRequest) => {
    const parsed = identifier.safeParse(request.params);
    if (!parsed.success) throw new RequestError(404, 'NOT_FOUND');
    return parsed.data.id;
  };
  const operate = (command: Record<string, unknown>, request: FastifyRequest) => {
    const run = /^(meeting|minutes)\./.test(String(command.action)) ? operateMeeting : operateGovernance;
    return run(pool, config, command, { channel: 'http', session: session(request) });
  };
  const html = 'text/html; charset=utf-8';

  app.get('/governance', async (request, reply) => {
    const lang = language(request.query);
    const workspace = await officerWorkspace(pool, session(request));
    const agenda = await governanceAgenda(pool, config, session(request), lang, workspace);
    const alerts = agenda.items.filter((item) => item.state !== 'planned').length;
    return reply.type(html).send(workspacePage(lang, recette, workspace, alerts, err(request)));
  });
  app.get('/governance/agenda', async (request, reply) => {
    const lang = language(request.query);
    return reply.type(html).send(
      agendaPage(lang, recette, await governanceAgenda(pool, config, session(request), lang), err(request)));
  });
  app.get('/governance/history', async (request, reply) => reply.type(html).send(
    historyPage(language(request.query), recette, await frameworkHistory(pool, session(request)))));
  app.get('/api/v1/governance/agenda', async (request) =>
    governanceAgenda(pool, config, session(request), language(request.query)));
  app.get('/api/v1/governance/history', async (request) => frameworkHistory(pool, session(request)));
  app.get('/governance/rules', async (request, reply) => reply.type(html).send(
    rulesPage(language(request.query), recette, await ruleRegister(pool, config, session(request)), err(request))));
  app.get('/governance/organs', async (request, reply) => reply.type(html).send(
    organsPage(language(request.query), recette, await organDirectory(pool, session(request)), err(request))));
  app.get('/governance/organs/:id', async (request, reply) => reply.type(html).send(
    organPage(language(request.query), recette, await organDetail(pool, session(request), param(request)), err(request))));
  app.get('/governance/meetings/:id', async (request, reply) => reply.type(html).send(
    meetingPage(language(request.query), recette, await meetingDetail(pool, config, session(request), param(request)),
      err(request))));
  app.post('/governance/command', submit, async (request, reply) => {
    const parsed = form.safeParse(request.body);
    if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
    const target = returnPath.test(parsed.data.returnTo ?? '') ? parsed.data.returnTo! : '/governance';
    let suffix = '';
    try {
      await operate(formCommand(parsed.data), request);
    } catch (error) {
      if (!(error instanceof RequestError)) throw error;
      suffix = '&error=' + error.code;
    }
    return reply.redirect(target + '?lang=' + language(request.query) + suffix, 303);
  });
  app.post('/api/v1/governance/commands', submit, async (request) => {
    const parsed = z.looseObject({ action: z.string() }).safeParse(request.body);
    if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
    return operate(parsed.data, request);
  });
  app.get('/api/v1/governance/workspace', async (request) => officerWorkspace(pool, session(request)));
  app.get('/api/v1/governance/meetings/:id', async (request) => meetingDetail(pool, config, session(request), param(request)));
  app.get('/api/v1/governance/meetings/:id/dossier', async (request) => {
    const query = z.object({ version: z.coerce.number().int().min(1) }).safeParse(request.query);
    if (!query.success) throw new RequestError(422, 'INVALID_INPUT');
    return decisionDossier(pool, session(request), param(request), query.data.version);
  });
  app.get('/governance/templates', async (request, reply) =>
    reply.header('Cache-Control', 'no-store').type(html).send(
      templatesPage(language(request.query), recette, await governanceTemplates(pool, session(request)), err(request))));
  app.get('/api/v1/governance/templates', async (request, reply) =>
    reply.header('Cache-Control', 'no-store').send(await governanceTemplates(pool, session(request))));
  app.get('/governance/handover/:id', async (request, reply) =>
    reply.header('Cache-Control', 'no-store').type(html).send(
      handoverDossierPage(language(request.query), recette, await handoverDossier(pool, session(request), param(request)))));
  app.get('/api/v1/governance/handover/:id', async (request, reply) =>
    reply.header('Cache-Control', 'no-store').send(await handoverDossier(pool, session(request), param(request))));
  app.post('/governance/obligations/:id/remind', submit, async (request, reply) => {
    let suffix = '';
    try {
      await remindObligation(pool, config, session(request), param(request));
    } catch (error) {
      if (!(error instanceof RequestError) || error.status === 401 || error.status === 403) throw error;
      suffix = '&error=' + error.code;
    }
    return reply.redirect('/governance?lang=' + language(request.query) + suffix, 303);
  });
  app.post('/api/v1/governance/obligations/:id/remind', submit, async (request) =>
    remindObligation(pool, config, session(request), param(request)));
}
