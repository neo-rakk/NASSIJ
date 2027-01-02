import { cashOutlook, cashPage } from './cash.ts';
import multipart from '@fastify/multipart';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'mysql2/promise';
import { z } from 'zod';
import { hasFeature, installedEdition } from '../identity/context.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { language } from '../view.ts';
import { maxFileBytes } from '../activities/limits.ts';
import { operateFinance } from './commands.ts';
import { importStatement } from './bank-statement.ts';
import { clubPage } from './club-view.ts';
import { clubFile, operateClub } from './club.ts';
import { attachDocument, readDocument } from './documents.ts';
import { annualPage, editionPage, editionsPage } from './reports-view.ts';
import { editionDetail, editionList, operateEdition } from './editions.ts';
import { annualReport } from './reports.ts';
import { financeCommand } from './form.ts';
import { dinars } from './money.ts';
import { financeWorkspace, myAccount, receipt, statements, recoveryPortfolio, recoveryKinds, recoveryAges } from './queries.ts';
import { financePage, myAccountPage, receiptPage, statementsPage, recoveryPage, projectionPage } from './view.ts';
import { financeProjection } from './projection.ts';

const record = z.record(z.string(), z.string());
const scenarioAmount = z.string().trim().regex(/^\d{1,10}(?:[.,]\d{1,2})?$/);
const scenario = z.strictObject({ additionalRevenue: scenarioAmount, additionalExpense: scenarioAmount });

// A text starting like a formula would be run by a spreadsheet: it is kept as text.
const cell = (value: unknown) => '"' + String(value).replace(/^(?=[=+\-@\t\r])/, "'").replaceAll('"', '""') + '"';
const decimal = (value: unknown) => dinars(Number(value)).replace(' DZD', '');
const csv = (rows: unknown[][]) => '\uFEFF' + rows.map((row) => row.map(cell).join(';')).join('\r\n') + '\r\n';
function ledgerCsv(lines: Awaited<ReturnType<typeof statements>>['lines']) {
  const head = ['compte', 'intitule', 'date', 'numero', 'journal', 'libelle', 'piece', 'debit', 'credit'];
  const body = lines.map((line) => [line.code, line.label, line.entry_date, line.number, line.journal, line.title,
    line.reference, decimal(line.debit), decimal(line.credit)]);
  return csv([head, ...body]);
}

export async function registerFinance(
  app: FastifyInstance, pool: Pool, config: AssociationConfig, session: (request: FastifyRequest) => string | undefined,
  origin: (request: FastifyRequest) => Promise<void>,
) {
  const recette = config.mode === 'recette';
  const html = 'text/html; charset=utf-8';
  const submit = { preHandler: origin, config: { rateLimit: { max: 120, timeWindow: '1 minute' } } };
  app.get('/finance', async (request, reply) => {
    const error = z.object({ error: z.string().max(50) }).safeParse(request.query).data?.error;
    const workspace = await financeWorkspace(pool, session(request));
    const rights = (await installedEdition(pool, config)).rights;
    return reply.type(html).send(financePage(language(request.query), recette, workspace, error,
      hasFeature(rights, 'ED-053'), hasFeature(rights, 'ED-038')));
  });
  app.get('/finance/recovery', async (request, reply) => {
    const filter = z.object({ kind: z.enum(recoveryKinds).default('all'), age: z.enum(recoveryAges).default('all'),
      page: z.coerce.number().int().min(1).max(100000).default(1) }).safeParse(request.query);
    if (!filter.success) throw new RequestError(422, 'INVALID_INPUT');
    return reply.type(html).send(recoveryPage(language(request.query), recette,
      await recoveryPortfolio(pool, config, session(request), filter.data)));
  });
  app.get('/finance/mine', async (request, reply) =>
    reply.header('Cache-Control', 'no-store').type(html).send(myAccountPage(language(request.query), recette, await myAccount(pool, session(request)))));
  const identifier = (request: FastifyRequest) => {
    const parsed = z.object({ id: z.uuid() }).safeParse(request.params);
    if (!parsed.success) throw new RequestError(404, 'NOT_FOUND');
    return parsed.data.id;
  };
  app.get('/finance/receipt/:id', async (request, reply) => reply.header('Cache-Control', 'no-store').type(html)
    .send(receiptPage(language(request.query), recette, await receipt(pool, session(request), identifier(request)))));
  app.get('/finance/cash', async (request, reply) => {
    const data = await cashOutlook(pool, config, session(request), request.query);
    return reply.header('Cache-Control', 'no-store').type(html).send(cashPage(language(request.query), recette, data));
  });
  app.get('/finance/statements/:id', async (request, reply) => {
    const data = await statements(pool, session(request), identifier(request));
    const rights = (await installedEdition(pool, config)).rights;
    return reply.type(html).send(statementsPage(language(request.query), recette, data, hasFeature(rights, 'ED-039')));
  });
  app.get('/finance/statements/:id/projection', async (request, reply) => {
    const data = await financeProjection(pool, config, session(request), identifier(request),
      { additionalRevenue: '0', additionalExpense: '0' });
    return reply.type(html).send(projectionPage(language(request.query), recette, data));
  });
  app.post('/finance/statements/:id/projection', submit, async (request, reply) => {
    const parsed = scenario.safeParse(request.body);
    if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
    const data = await financeProjection(pool, config, session(request), identifier(request), parsed.data);
    return reply.type(html).send(projectionPage(language(request.query), recette, data));
  });
  app.get('/finance/accounts/:id', async (request, reply) => {
    const data = await annualReport(pool, session(request), identifier(request));
    return reply.header('Cache-Control', 'no-store').type(html).send(annualPage(language(request.query), recette, data));
  });
  const failure = (request: FastifyRequest) => z.object({ error: z.string().max(50) }).safeParse(request.query).data?.error;
  app.get('/finance/accounts/:id/editions', async (request, reply) => {
    const data = await editionList(pool, session(request), identifier(request));
    return reply.header('Cache-Control', 'no-store').type(html)
      .send(editionsPage(language(request.query), recette, data, failure(request)));
  });
  app.get('/finance/editions/:id', async (request, reply) => {
    const data = await editionDetail(pool, session(request), identifier(request));
    return reply.header('Cache-Control', 'no-store').type(html)
      .send(editionPage(language(request.query), recette, data, failure(request)));
  });
  app.post('/finance/editions/command', submit, async (request, reply) => {
    const parsed = record.safeParse(request.body);
    if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
    const { action, ...body } = parsed.data;
    const back = action === 'edition.prepare' ? '/finance/accounts/' + z.uuid().catch('').parse(body.exerciseId) + '/editions'
      : '/finance/editions/' + z.uuid().catch('').parse(body.editionId);
    let suffix = '';
    try {
      await operateEdition(pool, config, { action, ...body }, session(request));
    } catch (error) {
      if (!(error instanceof RequestError)) throw error;
      suffix = '&error=' + error.code;
    }
    return reply.redirect(back + '?lang=' + language(request.query) + suffix, 303);
  });
  app.post('/api/v1/finance/editions', submit, async (request) => operateEdition(pool, config, request.body, session(request)));
  app.get('/finance/club/:id', async (request, reply) => {
    const data = await clubFile(pool, session(request), identifier(request));
    return reply.header('Cache-Control', 'no-store').type(html)
      .send(clubPage(language(request.query), recette, data, failure(request)));
  });
  app.post('/finance/club/command', submit, async (request, reply) => {
    const parsed = record.safeParse(request.body);
    if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
    const body = Object.fromEntries(Object.entries(parsed.data).filter(([, value]) => value.trim()));
    let suffix = '';
    try {
      await operateClub(pool, config, body, session(request));
    } catch (error) {
      if (!(error instanceof RequestError)) throw error;
      suffix = '&error=' + error.code;
    }
    // A destination change comes from the same page: go back to the exercise being read.
    const referred = /\/finance\/club\/([0-9a-f-]{36})/.exec(String(request.headers.referer))?.[1];
    const back = body.exerciseId ?? referred;
    return reply.redirect((back && z.uuid().safeParse(back).success ? '/finance/club/' + back : '/finance') +
      '?lang=' + language(request.query) + suffix, 303);
  });
  app.post('/api/v1/finance/club', submit, async (request) => operateClub(pool, config, request.body, session(request)));
  app.get('/finance/accounts/:id/journal.csv', async (request, reply) => {
    const id = identifier(request);
    const { journal } = await annualReport(pool, session(request), id);
    const head = ['numero', 'date', 'journal', 'libelle', 'piece', 'compte', 'intitule', 'debit', 'credit'];
    return reply.type('text/csv; charset=utf-8').header('content-disposition', `attachment; filename="journal-${id}.csv"`)
      .send(csv([head, ...journal.map((line) => [line.number, line.date, line.journal, line.title, line.reference,
        line.code, line.label, decimal(line.debit), decimal(line.credit)])]));
  });
  app.get('/finance/statements/:id/ledger.csv', async (request, reply) => {
    const id = identifier(request);
    const { lines } = await statements(pool, session(request), id);
    return reply.type('text/csv; charset=utf-8').header('content-disposition', `attachment; filename="grand-livre-${id}.csv"`)
      .send(ledgerCsv(lines));
  });
  app.get('/finance/documents/:id', async (request, reply) => {
    const id = identifier(request);
    const file = await readDocument(pool, config, id, session(request));
    const extension = file.mime.split('/')[1];
    return reply.type(file.mime).header('content-disposition', `attachment; filename="${id}.${extension}"`).send(file.content);
  });
  await app.register(async (scope) => {
    await scope.register(multipart, { limits: { fileSize: maxFileBytes, files: 1, fields: 2, fieldSize: 100, parts: 3 } });
    scope.post('/finance/documents/:id', submit, async (request, reply) => {
      const subject = identifier(request);
      let suffix = '';
      try {
        const part = await request.file();
        if (!part) throw new RequestError(422, 'DOCUMENT_MISSING');
        const data = await part.toBuffer().catch(() => {
          throw new RequestError(413, 'DOCUMENT_TOO_LARGE');
        });
        await attachDocument(pool, config, subject, data, session(request));
      } catch (error) {
        if (!(error instanceof RequestError)) throw error;
        suffix = '&error=' + error.code;
      }
      return reply.redirect('/finance?lang=' + language(request.query) + suffix, 303);
    });
    scope.post('/finance/bank-statement', submit, async (request, reply) => {
      let suffix = '';
      try {
        const part = await request.file();
        if (!part) throw new RequestError(422, 'DOCUMENT_MISSING');
        const data = await part.toBuffer().catch(() => {
          throw new RequestError(413, 'DOCUMENT_TOO_LARGE');
        });
        const text = (name: string) => {
          const field = part.fields[name];
          return field && !Array.isArray(field) && field.type === 'field' ? String(field.value) : undefined;
        };
        await importStatement(pool, config, { bankAccountId: text('bankAccountId'), reference: text('reference') }, data,
          session(request));
      } catch (error) {
        if (!(error instanceof RequestError)) throw error;
        suffix = '&error=' + error.code;
      }
      return reply.redirect('/finance?lang=' + language(request.query) + suffix, 303);
    });
  });
  app.post('/finance/command', submit, async (request, reply) => {
    const parsed = record.safeParse(request.body);
    if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
    let suffix = '';
    try {
      await operateFinance(pool, config, financeCommand(parsed.data), session(request));
    } catch (error) {
      if (!(error instanceof RequestError)) throw error;
      suffix = '&error=' + error.code;
    }
    return reply.redirect('/finance?lang=' + language(request.query) + suffix, 303);
  });
  app.post('/api/v1/finance/commands', submit, async (request) => operateFinance(pool, config, request.body, session(request)));
}
