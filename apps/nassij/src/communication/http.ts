import { publicBranding } from '../site/http.ts';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'mysql2/promise';
import { z } from 'zod';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { menuPages, publishedSite, viewer } from '../site/queries.ts';
import { layout } from '../site/view.ts';
import { language, t } from '../view.ts';
import { operateCommunication, runCampaigns, writeContact } from './commands.ts';
import { dispatchNotices } from './dispatch.ts';
import { inbox, markRead, senderRegister } from './queries.ts';
import { contactForm, inboxPage, messagesPage } from './view.ts';

const record = z.record(z.string(), z.string());
const html = 'text/html; charset=utf-8';

// A form field holds "members", "section:<id>" or "group:<id>".
function formCommand(form: Record<string, string>) {
  const { recipients, ...fields } = form;
  const command: Record<string, unknown> = Object.fromEntries(Object.entries(fields)
    .map(([key, value]) => [key, value.replaceAll('\r\n', '\n').trim()]).filter(([, value]) => value));
  if (recipients) {
    const [audience, targetId] = recipients.split(':');
    Object.assign(command, { audience, ...targetId ? { targetId } : {} });
  }
  return command;
}

export function registerCommunication(
  app: FastifyInstance, pool: Pool, config: AssociationConfig, session: (request: FastifyRequest) => string | undefined,
  origin: (request: FastifyRequest) => Promise<void>, starting?: () => boolean,
) {
  const recette = config.mode === 'recette';
  const body = (request: FastifyRequest) => {
    const parsed = record.safeParse(request.body);
    if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
    return parsed.data;
  };
  const submit = { preHandler: origin, bodyLimit: 128 * 1024, config: { rateLimit: { max: 30, timeWindow: '1 minute' } } };

  // Notices leave shortly after sending, without a permanent worker; a failure waits for the next pass.
  let running: Promise<unknown> = Promise.resolve();
  const dispatch = () => {
    if (starting?.()) return;
    running = running.then(() => runCampaigns(pool, config)).then(() => dispatchNotices(pool, config))
      .catch(() => app.log.error({ code: 'MAIL_DISPATCH_FAILED' }));
  };
  const timer = setInterval(dispatch, 60_000).unref();
  app.addHook('onReady', async () => dispatch());
  app.addHook('onClose', async () => {
    clearInterval(timer);
    await running;
  });
  const operate = async (command: unknown, request: FastifyRequest) => {
    const result = await operateCommunication(pool, config, command, session(request));
    dispatch();
    return result;
  };

  app.get('/notifications', async (request, reply) =>
    reply.type(html).send(inboxPage(language(request.query), recette, await inbox(pool, session(request)))));
  app.post('/notifications/read', submit, async (request, reply) => {
    const parsed = z.object({ messageId: z.uuid() }).safeParse(request.body);
    if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
    await markRead(pool, session(request), parsed.data.messageId);
    return reply.redirect('/notifications?lang=' + language(request.query), 303);
  });

  app.get('/communication/messages', async (request, reply) => {
    const error = z.object({ error: z.string().max(50) }).safeParse(request.query).data?.error;
    return reply.type(html).send(messagesPage(language(request.query), recette,
      await senderRegister(pool, session(request)), Boolean(config.mail), error));
  });
  app.post('/communication/messages', submit, async (request, reply) => {
    let suffix = '';
    try {
      await operate(formCommand(body(request)), request);
    } catch (error) {
      if (!(error instanceof RequestError)) throw error;
      suffix = '&error=' + error.code;
    }
    return reply.redirect('/communication/messages?lang=' + language(request.query) + suffix, 303);
  });
  app.post('/api/v1/communication/commands', submit, async (request) => operate(request.body, request));

  const contactPage = async (request: FastifyRequest, state?: { sent?: boolean; error?: string }) => {
    const lang = language(request.query);
    const shell = { lang, recette, site: await publishedSite(pool), reader: await viewer(pool, session(request)),
      pages: await menuPages(pool), branding: await publicBranding(pool, config) };
    return layout(shell, '/site/contact', t(lang, ['Nous écrire', 'راسلونا']), contactForm(lang, state));
  };
  app.get('/site/contact', async (request, reply) => reply.type(html).send(await contactPage(request)));
  app.post('/site/contact', { preHandler: origin, config: { rateLimit: { max: 5, timeWindow: '1 minute' } } },
    async (request, reply) => {
      await publishedSite(pool);
      try {
        const form = body(request);
        // Hidden from people; automated form fillers complete it.
        if (form.website) throw new RequestError(422, 'INVALID_INPUT');
        await writeContact(pool, config, form);
        return reply.code(201).type(html).send(await contactPage(request, { sent: true }));
      } catch (error) {
        if (!(error instanceof RequestError)) throw error;
        return reply.code(error.status).type(html).send(await contactPage(request, { error: error.code }));
      }
    });
}
