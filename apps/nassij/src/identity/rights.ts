// A person asks about their own data from their own session; a person responsible for the files answers. Recording an
// answer changes nothing else: any correction or erasure is done with the ordinary, controlled commands.
import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { esc, field, language, notice, page, t } from '../view.ts';
import type { Language, Text } from '../view.ts';
import { individualActor, liveGrants } from './access.ts';
import { journalIdentity, requireSecurityContext } from './context.ts';
import { action, button, dateLine, hidden } from './view.ts';

const kinds = { access: ['Accès à mes données', 'الاطلاع على بياناتي'], rectification: ['Rectification', 'التصحيح'],
  objection: ['Opposition', 'الاعتراض'], erasure: ['Effacement', 'المحو'] } as const satisfies Record<string, Text>;
const outcomes = { accepted: ['Acceptée', 'مقبول'], partial: ['Acceptée en partie', 'مقبول جزئيا'],
  refused: ['Refusée', 'مرفوض'] } as const satisfies Record<string, Text>;
const text = z.string().trim().min(3).max(2000);
const submission = z.strictObject({ kind: z.enum(['access', 'rectification', 'objection', 'erasure']), details: text });
const reply = z.strictObject({ requestId: z.uuid(), outcome: z.enum(['accepted', 'partial', 'refused']), answer: text });

type Row = RowDataPacket & { id: string; name: string; kind: keyof typeof kinds; details: string; submitted_at: string;
  outcome: keyof typeof outcomes | null; answer: string | null; answered_at: string | null };

async function responsible(db: PoolConnection, session: string | undefined) {
  const actor = await individualActor(db, session);
  const grants = await liveGrants(db, actor.personId);
  if (!grants.some((grant) => grant.permission === 'people.manage' && grant.family_id === null && grant.organ_id === null)) {
    throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
  }
  return actor;
}

const select = `SELECT r.id,p.name,r.kind,r.details,r.submitted_at,r.outcome,r.answer,r.answered_at FROM data_request r
  JOIN identity_person p ON p.id=r.person_id WHERE r.organisation_id=?`;

// Rights stay usable whatever the commercial licence.
async function read(pool: Pool, config: AssociationConfig, session: string | undefined, queue: boolean) {
  return transaction(pool, async (db) => {
    const actor = queue ? await responsible(db, session) : await individualActor(db, session);
    const context = await requireSecurityContext(db, config);
    const [rows] = await db.execute<Row[]>(
      select + (queue ? ' ORDER BY r.answered_at IS NOT NULL,r.submitted_at LIMIT 300' : ' AND r.person_id=? ORDER BY r.submitted_at DESC'),
      queue ? [context.organisationId] : [context.organisationId, actor.personId]);
    return rows;
  });
}

async function submit(pool: Pool, config: AssociationConfig, session: string | undefined, input: unknown) {
  const parsed = submission.safeParse(input);
  if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
  await transaction(pool, async (db) => {
    const actor = await individualActor(db, session);
    const context = await requireSecurityContext(db, config);
    const [open] = await db.execute<RowDataPacket[]>(
      'SELECT id FROM data_request WHERE person_id=? AND kind=? AND answered_at IS NULL FOR UPDATE',
      [actor.personId, parsed.data.kind]);
    if (open.length) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
    const id = randomUUID();
    await db.execute(`INSERT INTO data_request (id,organisation_id,person_id,kind,details,submitted_at)
      VALUES (?,?,?,?,?,UTC_TIMESTAMP(3))`, [id, context.organisationId, actor.personId, parsed.data.kind, parsed.data.details]);
    await journalIdentity(db, context, { actor: actor.accountId, action: 'identity.data-request', subject: id });
  });
}

async function answer(pool: Pool, config: AssociationConfig, session: string | undefined, input: unknown) {
  const parsed = reply.safeParse(input);
  if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
  await transaction(pool, async (db) => {
    const actor = await responsible(db, session);
    const context = await requireSecurityContext(db, config);
    const [result] = await db.execute<ResultSetHeader>(`UPDATE data_request SET outcome=?,answer=?,answered_at=UTC_TIMESTAMP(3),
      answered_by=? WHERE id=? AND organisation_id=? AND answered_at IS NULL`,
    [parsed.data.outcome, parsed.data.answer, actor.accountId, parsed.data.requestId, context.organisationId]);
    if (!result.affectedRows) throw new RequestError(404, 'NOT_FOUND');
    await journalIdentity(db, context, { actor: actor.accountId, action: 'identity.data-answer', subject: parsed.data.requestId });
  });
}

const lines = (value: string) => esc(value).replaceAll('\n', '<br>');
const options = (lang: Language, values: Record<string, Text>) =>
  Object.entries(values).map(([value, label]) => '<option value="' + value + '">' + t(lang, label) + '</option>').join('');
const item = (lang: Language, row: Row) => '<strong>' + t(lang, kinds[row.kind]) + '</strong> · ' + dateLine(row.submitted_at) +
  '<p dir="auto">' + lines(row.details) + '</p>' + (row.outcome
    ? '<p>' + t(lang, outcomes[row.outcome]) + ' · ' + dateLine(row.answered_at!) + '</p><p dir="auto">' + lines(row.answer!) + '</p>'
    : '<p>' + t(lang, ['En attente de réponse', 'في انتظار الرد']) + '</p>');

function ownPage(lang: Language, recette: boolean, rows: Row[], error?: string) {
  const form = action(lang, '/identity/privacy', '<label>' + t(lang, ['Demande', 'الطلب']) + '<select name="kind">' +
    options(lang, kinds) + '</select></label><label>' + t(lang, ['Précisions', 'توضيحات']) +
    '<textarea name="details" rows="5" required maxlength="2000"></textarea></label>' + button(lang, ['Envoyer', 'إرسال']));
  return page(lang, ['Mes données', 'بياناتي'], notice(lang, error) + '<p><a href="/api/v1/identity/me/export">' +
    t(lang, ['Télécharger les données qui me concernent', 'تنزيل البيانات المتعلقة بي']) + '</a></p>' + form +
    (rows.length ? '<ul>' + rows.map((row) => '<li class="panel">' + item(lang, row) + '</li>').join('') + '</ul>' : ''),
  recette, '/identity/privacy');
}

function queuePage(lang: Language, recette: boolean, rows: Row[], error?: string) {
  const items = rows.map((row) => '<li class="panel"><h2><bdi>' + esc(row.name) + '</bdi></h2>' + item(lang, row) +
    (row.outcome ? '' : action(lang, '/identity/privacy/requests', hidden('requestId', row.id) + '<label>' +
      t(lang, ['Décision', 'القرار']) + '<select name="outcome">' + options(lang, outcomes) + '</select></label>' +
      field(lang, 'answer', ['Réponse et motif', 'الرد والسبب'], 'required maxlength="2000" id="answer-' + row.id + '"') +
      button(lang, ['Répondre', 'رد']))) + '</li>').join('');
  return page(lang, ['Demandes sur les données', 'طلبات حول البيانات'], notice(lang, error) + '<p>' +
    t(lang, ['La réponse n’exécute rien : effectuez la correction ou l’effacement avec les commandes habituelles.',
      'الرد لا ينفذ أي شيء: قوموا بالتصحيح أو المحو بالأوامر المعتادة.']) + '</p>' +
    (items ? '<ul>' + items + '</ul>' : '<p>' + t(lang, ['Aucune demande.', 'لا توجد طلبات.']) + '</p>'),
  recette, '/identity/privacy/requests');
}

export function registerDataRights(
  app: FastifyInstance, pool: Pool, config: AssociationConfig, session: (request: FastifyRequest) => string | undefined,
  origin: (request: FastifyRequest) => Promise<void>,
) {
  const recette = config.mode === 'recette';
  const error = (request: FastifyRequest) => z.object({ error: z.string().max(50) }).safeParse(request.query).data?.error;
  const limited = { preHandler: origin, config: { rateLimit: { max: 10, timeWindow: '1 minute' } } };
  for (const [path, queue, render, run] of [
    ['/identity/privacy', false, ownPage, submit], ['/identity/privacy/requests', true, queuePage, answer],
  ] as const) {
    app.get(path, async (request, response) => response.type('text/html; charset=utf-8')
      .send(render(language(request.query), recette, await read(pool, config, session(request), queue), error(request))));
    app.post(path, limited, async (request, response) => {
      let suffix = '';
      try {
        await run(pool, config, session(request), request.body);
      } catch (failure) {
        if (!(failure instanceof RequestError)) throw failure;
        suffix = '&error=' + failure.code;
      }
      return response.redirect(path + '?lang=' + language(request.query) + suffix, 303);
    });
  }
}
