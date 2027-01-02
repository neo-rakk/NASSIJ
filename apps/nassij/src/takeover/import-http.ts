import multipart from '@fastify/multipart';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Pool } from 'mysql2/promise';
import { z } from 'zod';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { individualActor } from '../identity/access.ts';
import { language } from '../view.ts';
import type { Language } from '../view.ts';
import { domains } from './import-domains.ts';
import { importableDomains, previewImport } from './import-preview.ts';
import type { Preview } from './import-preview.ts';
import { recordImport } from './import-record.ts';
import { maxSheetBytes } from './import-sheet.ts';
import { mappingIndex, mappingWorkspace, operateMapping } from './import-mapping.ts';
import { donePage, importPage, mappingPage, messages, reportPage } from './import-view.ts';

const html = 'text/html; charset=utf-8';
// A text starting like a formula would be run by a spreadsheet: it is kept as text.
const cell = (value: unknown) => '"' + String(value).replace(/^(?=[=+\-@\t\r])/, "'").replaceAll('"', '""') + '"';
const csv = (rows: unknown[][]) => '\uFEFF' + rows.map((row) => row.map(cell).join(';')).join('\r\n') + '\r\n';

function reportCsv(lang: Language, report: Preview) {
  const of = (text: readonly [string, string]) => text[lang === 'ar' ? 1 : 0];
  return csv([
    [of(['Ligne', 'السطر']), of(['Colonne', 'العمود']), of(['Gravité', 'الدرجة']), of(['Motif', 'السبب'])],
    ...report.missing.map((column) => [1, of(column.label), of(['À corriger', 'للتصحيح']), of(messages.MISSING)]),
    ...report.issues.map((issue) => [issue.line, issue.column ? of(issue.column.label) : '',
      of(issue.severity === 'error' ? ['À corriger', 'للتصحيح'] : ['À vérifier', 'للتحقق']), of(messages[issue.code])]),
  ]);
}

export async function registerImports(
  app: FastifyInstance, pool: Pool, config: AssociationConfig, session: (request: FastifyRequest) => string | undefined,
  origin: (request: FastifyRequest) => Promise<void>,
) {
  const recette = config.mode === 'recette';
  const domainOf = (request: FastifyRequest) => {
    const parsed = z.object({ domain: z.string() }).safeParse(request.params);
    const domain = domains.find((entry) => entry.code === parsed.data?.domain);
    if (!domain) throw new RequestError(404, 'NOT_FOUND');
    return domain;
  };
  const allowed = async (request: FastifyRequest) => {
    const actor = await individualActor(pool, session(request));
    const list = await importableDomains(pool, actor.personId);
    if (!list.length) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    return list;
  };
  const showImports=async(request:FastifyRequest,reply:FastifyReply,error?:string)=>{
    const domains=await allowed(request);
    const index=await mappingIndex(pool,config,session(request),domains);
    return reply.type(html).send(importPage(language(request.query),recette,domains,error,index.maps,index.available));
  };
  app.get('/takeover/import',showImports);
  app.get('/takeover/import/:domain/mappings',async(request,reply)=>{
    const domain=domainOf(request);
    const error=z.object({error:z.string().max(50).optional()}).safeParse(request.query).data?.error;
    const page=z.object({page:z.coerce.number().int().min(1).max(1000).catch(1)}).parse(request.query).page;
    return reply.header('Cache-Control','no-store').type(html).send(mappingPage(language(request.query),recette,domain,
      await mappingWorkspace(pool,config,session(request),domain,page),error));
  });
  app.post('/takeover/import/:domain/mappings',{preHandler:origin,config:{rateLimit:{max:40,timeWindow:'1 minute'}}},async(request,reply)=>{
    const domain=domainOf(request),parsed=z.record(z.string(),z.string()).safeParse(request.body);
    if(!parsed.success)throw new RequestError(422,'INVALID_INPUT');
    const body=parsed.data;
    let suffix='';
    try{
      await operateMapping(pool,config,session(request),domain,body.action==='mapping.create'?
        {action:body.action,label:body.label,reference:body.reference,columns:Object.fromEntries(Object.entries(body)
          .filter(([key,v])=>key.startsWith('source.')&&v.trim()).map(([key,v])=>[key.slice(7),v]))}:
        {action:body.action,mappingId:body.mappingId,reference:body.reference});
    }catch(error){if(!(error instanceof RequestError)||error.status===401||error.status===403)throw error;suffix='&error='+error.code;}
    return reply.redirect('/takeover/import/'+domain.code+'/mappings?lang='+language(request.query)+suffix,303);
  });
  app.get('/takeover/import/:domain/template.csv', async (request, reply) => {
    await individualActor(pool, session(request));
    const domain = domainOf(request);
    const side = language(request.query) === 'ar' ? 1 : 0;
    // The header only: an example row left in the file would be read as a real record.
    return reply.type('text/csv; charset=utf-8')
      .header('content-disposition', `attachment; filename="nassij-${domain.code}.csv"`)
      .send(csv([domain.columns.map((column) => column.label[side])]));
  });
  await app.register(async (scope) => {
    await scope.register(multipart, { limits: { fileSize: maxSheetBytes, files: 1, fields: 6, fieldSize: 70, parts: 7 } });
    const submit = { preHandler: origin, config: { rateLimit: { max: 20, timeWindow: '1 minute' } } };
    const upload = async (request: FastifyRequest) => {
      let file: Buffer | undefined;
      const fields: Record<string, string> = {};
      for await (const part of request.parts()) {
        if (part.type === 'file') file = await part.toBuffer().catch(() => {
          throw new RequestError(413, 'IMPORT_TOO_LARGE');
        });
        else fields[part.fieldname] = String(part.value);
      }
      if (!file?.length) throw new RequestError(422, 'IMPORT_EMPTY');
      return { file, fields };
    };
    type Run = (request: FastifyRequest, reply: FastifyReply, domain: string, lang: Language) => Promise<unknown>;
    const route = (path: string, run: Run) => scope.post(path, submit, async (request, reply) => {
      const lang = language(request.query);
      const domain = domainOf(request);
      // Nothing is read from someone who has no import to run.
      await allowed(request);
      try {
        return await run(request, reply, domain.code, lang);
      } catch (error) {
        if (!(error instanceof RequestError) || error.status === 401) throw error;
        return showImports(request,reply.code(error.status),error.code);
      }
    });
    route('/takeover/import/:domain', async (request, reply, domain, lang) => {
      const { file, fields } = await upload(request);
      const report = await previewImport(pool, config, session(request), domain, file,fields.mappingId||undefined);
      if (fields.output !== 'csv') return reply.type(html).send(reportPage(lang, recette, report));
      return reply.type('text/csv; charset=utf-8')
        .header('content-disposition', `attachment; filename="nassij-${domain}-rapport.csv"`)
        .send(reportCsv(lang, report));
    });
    route('/takeover/import/:domain/record', async (request, reply, domain, lang) => {
      const { file, fields } = await upload(request);
      const { recorded } = await recordImport(pool, config, session(request), domain, file, fields.mappingId===''?Object.fromEntries(Object.entries(fields).filter(([k])=>k!=='mappingId')):fields);
      return reply.type(html).send(donePage(lang, recette, recorded));
    });
  });
}
