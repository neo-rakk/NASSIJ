import multipart from '@fastify/multipart';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'mysql2/promise';
import { z } from 'zod';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { language } from '../view.ts';
import { readParts } from './http.ts';
import { maxFileBytes } from './limits.ts';
import { attestationDesk, issueAttestation, myAttestations, readAttestation, withdrawAttestation } from './attestations.ts';
import { attestationDeskPage, myAttestationPage } from './attestation-view.ts';

export async function registerAttestations(app: FastifyInstance, pool: Pool, config: AssociationConfig,
  session: (request: FastifyRequest) => string | undefined, origin: (request: FastifyRequest) => Promise<void>) {
  const html = 'text/html; charset=utf-8';
  const submission = { preHandler: origin, config: { rateLimit: { max: 30, timeWindow: '1 minute' } } };
  const id = (request: FastifyRequest) => {
    const parsed = z.object({ id: z.uuid() }).safeParse(request.params);
    if (!parsed.success) throw new RequestError(404, 'NOT_FOUND');
    return parsed.data.id;
  };
  const suffix = (error: unknown) => {
    if (!(error instanceof RequestError) || error.status === 401 || error.status === 403) throw error;
    return '&error=' + error.code;
  };
  app.get('/activities/attestations/mine', async (request, reply) => reply.header('Cache-Control', 'no-store').type(html)
    .send(myAttestationPage(language(request.query), config.mode === 'recette', await myAttestations(pool, config, session(request)))));
  app.get('/api/v1/activities/attestations/mine', async (request, reply) => reply.header('Cache-Control', 'no-store')
    .send(await myAttestations(pool, config, session(request))));
  app.get('/activities/attestations/:id', async (request, reply) => {
    const error = z.object({ error: z.string().max(50).optional() }).safeParse(request.query);
    return reply.header('Cache-Control', 'no-store').type(html).send(attestationDeskPage(language(request.query),
      config.mode === 'recette', await attestationDesk(pool, config, session(request), id(request)),
      error.success ? error.data.error : undefined));
  });
  app.get('/activities/attestation-files/:id', async (request, reply) => {
    const attestation = id(request);
    return reply.header('Cache-Control', 'no-store').type('application/pdf')
      .header('Content-Disposition', `attachment; filename="attestation-${attestation}.pdf"`)
      .send(await readAttestation(pool, config, session(request), attestation));
  });
  await app.register(async scope => {
    await scope.register(multipart, { limits: { fileSize: maxFileBytes, files: 1, fields: 5, fieldSize: 4096, parts: 6 } });
    const upload = async (request: FastifyRequest) => {
      const { fields, uploads } = await readParts(request);
      if (uploads.length !== 1 || uploads[0]!.code !== 'attestation') throw new RequestError(422, 'DOCUMENT_MISSING');
      return issueAttestation(pool, config, session(request), id(request), fields, uploads[0]!.data);
    };
    scope.post('/api/v1/activities/attestations/:id', submission, async (request, reply) =>
      reply.header('Cache-Control', 'no-store').send(await upload(request)));
    scope.post('/activities/attestations/:id', submission, async (request, reply) => {
      let error = '';
      try { await upload(request); } catch (failure) { error = suffix(failure); }
      return reply.redirect('/activities/attestations/' + id(request) + '?lang=' + language(request.query) + error, 303);
    });
  });
  const withdraw = (request: FastifyRequest) => {
    const parsed = z.strictObject({ attestationId: z.uuid(), reference: z.string() }).safeParse(request.body);
    if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
    return withdrawAttestation(pool, config, session(request), id(request), parsed.data.attestationId, { reference: parsed.data.reference });
  };
  app.post('/api/v1/activities/attestations/:id/withdraw', submission, async (request, reply) =>
    reply.header('Cache-Control', 'no-store').send(await withdraw(request)));
  app.post('/activities/attestations/:id/withdraw', submission, async (request, reply) => {
    let error = '';
    try { await withdraw(request); } catch (failure) { error = suffix(failure); }
    return reply.redirect('/activities/attestations/' + id(request) + '?lang=' + language(request.query) + error, 303);
  });
}
