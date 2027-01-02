import multipart from '@fastify/multipart';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'mysql2/promise';
import { z } from 'zod';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import { maxFileBytes } from '../activities/limits.ts';
import type { AssociationConfig } from '../config.ts';
import { language } from '../view.ts';
import { beneficiariesPage, declarationDossierPage } from './beneficiaries-view.ts';
import { attachBeneficialPiece, beneficialRegister, operateBeneficiaries } from './beneficiaries.ts';

const route = '/governance/beneficiaries';
const form = z.record(z.string(), z.string());

export async function registerBeneficiaries(
  app: FastifyInstance, pool: Pool, config: AssociationConfig, session: (request: FastifyRequest) => string | undefined,
  origin: (request: FastifyRequest) => Promise<void>,
) {
  const submit = { preHandler: origin, config: { rateLimit: { max: 120, timeWindow: '1 minute' } } };
  const html = 'text/html; charset=utf-8';
  const back = (request: FastifyRequest, error?: string) =>
    route + '?lang=' + language(request.query) + (error ? '&error=' + error : '');
  // An expected refusal returns to the register; a missing session or right does not.
  const attempt = async (run: () => Promise<unknown>) => {
    try {
      await run();
    } catch (error) {
      if (!(error instanceof RequestError) || error.status === 401 || error.status === 403) throw error;
      return error.code;
    }
    return undefined;
  };

  app.get(route, async (request, reply) => {
    const error = z.object({ error: z.string().max(50) }).safeParse(request.query).data?.error;
    return reply.header('Cache-Control', 'no-store').type(html).send(beneficiariesPage(language(request.query),
      config.mode === 'recette', await beneficialRegister(pool, config, session(request)), error));
  });
  app.get(route + '/dossier', async (request, reply) => {
    const query = z.object({ declaration: z.uuid().optional() }).safeParse(request.query);
    if (!query.success) throw new RequestError(404, 'NOT_FOUND');
    const data = await beneficialRegister(pool, config, session(request));
    const declaration = data.declarations.find((item) => item.id === query.data.declaration);
    if (query.data.declaration && !declaration) throw new RequestError(404, 'NOT_FOUND');
    return reply.header('Cache-Control', 'no-store').type(html).send(declarationDossierPage(language(request.query),
      config.mode === 'recette', data, declaration));
  });
  app.get('/api/v1/governance/beneficiaries', async (request, reply) =>
    reply.header('Cache-Control', 'no-store').send(await beneficialRegister(pool, config, session(request))));
  app.post(route + '/command', submit, async (request, reply) => {
    const parsed = form.safeParse(request.body);
    if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
    // Empty optional fields are left out.
    const command = Object.fromEntries(Object.entries(parsed.data).filter(([, value]) => value !== ''));
    return reply.redirect(back(request, await attempt(() =>
      operateBeneficiaries(pool, config, session(request), command))), 303);
  });
  app.post('/api/v1/governance/beneficiaries/commands', submit, async (request) =>
    operateBeneficiaries(pool, config, session(request), request.body));
  await app.register(async (scope) => {
    await scope.register(multipart, { limits: { fileSize: maxFileBytes, files: 1, fields: 2, fieldSize: 400, parts: 3 } });
    scope.post(route + '/pieces/:id', submit, async (request, reply) => {
      const entry = z.object({ id: z.uuid() }).safeParse(request.params);
      if (!entry.success) throw new RequestError(404, 'NOT_FOUND');
      return reply.redirect(back(request, await attempt(async () => {
        const part = await request.file();
        if (!part) throw new RequestError(422, 'DOCUMENT_MISSING');
        const data = await part.toBuffer().catch(() => {
          throw new RequestError(413, 'DOCUMENT_TOO_LARGE');
        });
        const label = part.fields['label'];
        await attachBeneficialPiece(pool, config, session(request), entry.data.id,
          label && 'value' in label ? String(label.value) : '', data);
      })), 303);
    });
  });
}
