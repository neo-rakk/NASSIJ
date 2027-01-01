import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'mysql2/promise';
import { z } from 'zod';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { language } from '../view.ts';
import { assetRegister, operateAssets } from './commands.ts';
import { assetsPage } from './view.ts';
import { assetUseDesk, operateAssetUse } from './operations.ts';
import { assetOperationsPage } from './operations-view.ts';
import { assetUsage, usageCsv, usagePage } from './usage.ts';

const form = z.record(z.string(), z.string());

export function registerAssets(
  app: FastifyInstance, pool: Pool, config: AssociationConfig, session: (request: FastifyRequest) => string | undefined,
  origin: (request: FastifyRequest) => Promise<void>,
) {
  const submit = { preHandler: origin, config: { rateLimit: { max: 120, timeWindow: '1 minute' } } };

  const idOf = (request: FastifyRequest) => {
    const parsed = z.object({ id:z.uuid() }).safeParse(request.params);
    if (!parsed.success) throw new RequestError(404,'NOT_FOUND');
    return parsed.data.id;
  };
  app.get('/assets/usage', async (request, reply) => {
    const data = await assetUsage(pool, config, session(request));
    return reply.header('Cache-Control', 'no-store').type('text/html; charset=utf-8')
      .send(usagePage(language(request.query), config.mode === 'recette', data));
  });
  app.get('/assets/usage.csv', async (request, reply) => {
    const data = await assetUsage(pool, config, session(request));
    return reply.header('Cache-Control', 'no-store').header('Content-Disposition', 'attachment; filename="usage-materiel.csv"')
      .type('text/csv; charset=utf-8').send(usageCsv(language(request.query), data));
  });
  app.get('/assets/operations/:id', async (request,reply) => {
    const error=z.object({error:z.string().max(50).optional()}).safeParse(request.query).data?.error;
    const data=await assetUseDesk(pool,config,session(request),idOf(request),request.query);
    return reply.header('Cache-Control','no-store').type('text/html; charset=utf-8').send(assetOperationsPage(language(request.query),config.mode==='recette',data,error));
  });
  app.get('/api/v1/assets/:id/operations',async (request,reply)=> {
    const data=await assetUseDesk(pool,config,session(request),idOf(request),request.query);
    return reply.header('Cache-Control','no-store').send(data);
  });
  app.post('/assets/operations/:id',submit,async(request,reply)=> {
    const id=idOf(request);
    const parsed=form.safeParse(request.body);
    if (!parsed.success) throw new RequestError(422,'INVALID_INPUT');
    let suffix='';
    try {await operateAssetUse(pool,config,session(request),{...Object.fromEntries(Object.entries(parsed.data).filter(([,v])=>v!=='')),assetId:id});}
    catch(error) {if (!(error instanceof RequestError)) throw error; suffix='&error='+error.code;}
    return reply.redirect('/assets/operations/'+id+'?lang='+language(request.query)+suffix,303);
  });
  app.post('/api/v1/assets/operations',submit,async(request)=>operateAssetUse(pool,config,session(request),request.body));
  app.get('/assets', async (request, reply) => {
    const query = z.object({ error: z.string().max(50).optional() }).safeParse(request.query);
    return reply.type('text/html; charset=utf-8').send(assetsPage(language(request.query), config.mode === 'recette',
      await assetRegister(pool, config, session(request)), query.success ? query.data.error : undefined));
  });
  app.get('/api/v1/assets', async (request) => assetRegister(pool, config, session(request)));
  app.post('/assets/command', submit, async (request, reply) => {
    const parsed = form.safeParse(request.body);
    if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
    let suffix = '';
    try {
      // An empty field means the fact is not known.
      await operateAssets(pool, config, session(request),
        Object.fromEntries(Object.entries(parsed.data).filter(([, value]) => value !== '')));
    } catch (error) {
      if (!(error instanceof RequestError)) throw error;
      suffix = '&error=' + error.code;
    }
    return reply.redirect('/assets?lang=' + language(request.query) + suffix, 303);
  });
  app.post('/api/v1/assets/commands', submit, async (request) =>
    operateAssets(pool, config, session(request), request.body));
}
