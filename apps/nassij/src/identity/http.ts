import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import type { AssociationConfig } from '../config.ts';
import { language } from '../view.ts';
import { individualActor, liveGrants } from './access.ts';
import { identityArchive } from './archive.ts';
import { personalIdentityExport } from './privacy.ts';
import { beginEnrolment, completeEnrolment } from './enrol.ts';
import { mutateFamily, personalView, reviewQueue } from './families.ts';
import { operatePeople } from './people.ts';
import { identityIndex } from './civil.ts';
import { identifierRegister, myIdentifiers, operateIdentifiers } from './nin.ts';
import { ninPurposes } from './processing.ts';
import { listDuplicateVerdicts, memberDossier, searchMembers } from './directory.ts';
import { enrolPage, identifiersPage, managementPage, memberDossierPage, memberPage, reviewPage } from './view.ts';
import type { RegisterLine } from './view.ts';

const form = z.record(z.string(), z.string());

async function suspectedDuplicates(pool: Pool) {
  const [organisations] = await pool.query<(RowDataPacket & { id: string })[]>('SELECT id FROM organisation');
  if (!organisations[0]) return [];
  return (await identityIndex(pool, organisations[0].id)).suspected.slice(0, 20);
}
function formBody(data: unknown) {
  const parsed = form.safeParse(data);
  if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
  return parsed.data;
}

export function registerIdentity(
  app: FastifyInstance, pool: Pool, config: AssociationConfig, session: (request: FastifyRequest) => string | undefined,
  origin: (request: FastifyRequest) => Promise<void>,
) {
  const recette = config.mode === 'recette';
  const enrolment = { kind: 'application', config } as const;
  const submit = { preHandler: origin, config: { rateLimit: { max: 12, timeWindow: '1 minute' } } };
  const getKey = () => {
    if (!config.identityKey) throw new RequestError(409, 'IDENTITY_KEY_REQUIRED');
    return config.identityKey;
  };
  const redirectPath = (route: string, request: FastifyRequest, error?: unknown) => {
    if (error !== undefined && !(error instanceof RequestError)) throw error;
    return route + '?lang=' + language(request.query) + (error instanceof RequestError ? '&error=' + error.code : '');
  };
  const err = (request: FastifyRequest) => z.object({ error: z.string().max(50) }).safeParse(request.query).data?.error;
  const permissions = async (request: FastifyRequest) => {
    const actor = await individualActor(pool, session(request));
    const grants = await liveGrants(pool, actor.personId);
    const allowed = (permission: string) => grants.some((grant) => grant.permission === permission && grant.family_id === null);
    return {
      review: grants.some((grant) => grant.permission === 'family.decide'),
      manage: allowed('people.manage') || allowed('membership.manage') || allowed('family.manage'),
      register: grants.some((grant) => ['members.read', 'membership.manage', 'people.manage'].includes(grant.permission)
        && grant.family_id === null && grant.organ_id === null),
      archive: allowed('archives.read'),
      finance: allowed('finance.read') || allowed('finance.record') || allowed('finance.approve'),
      activities: allowed('activities.manage') || allowed('registration.decide'),
      site: allowed('site.edit') || allowed('site.publish'),
      messages: allowed('communication.send'),
      globalPeople: grants.some((grant) => grant.permission === 'people.manage' && grant.family_id === null && grant.organ_id === null),
      people: allowed('people.manage'), membership: allowed('membership.manage'), family: allowed('family.manage'),
    };
  };
  const management = async (request: FastifyRequest, invite?: string) => {
    const access = await permissions(request);
    if (!access.manage && !access.register) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    // The register of memberships is read, never changed, from here: no number, contact or family.
    const directory = access.register ? await searchMembers(pool, session(request), request.query) : undefined;
    const [register] = access.register && !directory ? await pool.query<(RowDataPacket & RegisterLine)[]>(
      `SELECT p.name,m.effective_from,m.ended_at,COUNT(*) OVER() AS total FROM identity_membership m
       JOIN identity_person p ON p.id=m.person_id ORDER BY m.ended_at IS NOT NULL,p.name,m.effective_from LIMIT 200`) : [[]];
    const [people] = access.people || access.membership
      ? await pool.query<(RowDataPacket & { id: string; name: string })[]>(
        'SELECT id,name FROM identity_person ORDER BY name,id LIMIT 100',
      ) : [[]];
    const suspected = access.people ? await suspectedDuplicates(pool) : [];
    const [orgs] = access.globalPeople ? await pool.query<(RowDataPacket & { id: string })[]>('SELECT id FROM organisation LIMIT 1') : [[]];
    const verdicts = access.globalPeople && orgs[0] ? await listDuplicateVerdicts(pool, orgs[0].id) : [];
    return managementPage(language(request.query), recette, people, access, suspected, err(request), invite,
      access.register ? register : undefined, directory, verdicts);
  };

  app.get('/identity/enrol', async (request, reply) =>
    reply.type('text/html; charset=utf-8').send(enrolPage(language(request.query), recette, err(request))));
  app.post('/identity/enrol/start', submit, async (request, reply) => {
    const lang = language(request.query);
    try {
      const data = formBody(request.body);
      const factor = await beginEnrolment(pool, getKey(), data, enrolment);
      return reply.type('text/html; charset=utf-8').send(
        enrolPage(lang, recette, undefined, { invitation: data.invitation!, setupKey: factor.setupKey }),
      );
    } catch (error) {
      if (!(error instanceof RequestError)) throw error;
      return reply.code(error.status).type('text/html; charset=utf-8').send(enrolPage(lang, recette, error.code));
    }
  });
  app.post('/identity/enrol/complete', submit, async (request, reply) => {
    try {
      await completeEnrolment(pool, getKey(), request.body, enrolment);
      return reply.redirect(redirectPath('/', request), 303);
    } catch (error) {
      return reply.redirect(redirectPath('/identity/enrol', request, error), 303);
    }
  });

  app.get('/identity', async (request, reply) => {
    try {
      return reply.type('text/html; charset=utf-8').send(memberPage(language(request.query), recette,
        await personalView(pool, session(request)), await permissions(request), err(request)));
    } catch (error) {
      if (!(error instanceof RequestError) || error.status !== 401) throw error;
      return reply.redirect(redirectPath('/', request), 303);
    }
  });
  app.post('/identity/family', submit, async (request, reply) => {
    try {
      const data = formBody(request.body);
      await mutateFamily(pool, config, session(request), { ...data, ...('targetFamilyId' in data && !data.targetFamilyId
        ? { targetFamilyId: undefined } : {}) });
      return reply.redirect(redirectPath('/identity', request), 303);
    } catch (error) {
      return reply.redirect(redirectPath('/identity', request, error), 303);
    }
  });

  app.get('/identity/review', async (request, reply) =>
    reply.type('text/html; charset=utf-8').send(reviewPage(language(request.query), recette,
      await reviewQueue(pool, session(request)), err(request))));
  app.post('/identity/review', submit, async (request, reply) => {
    try {
      const data = formBody(request.body);
      const action = data['decision-' + data.requestId];
      const input = { action, requestId: data.requestId, reference: data.reference };
      await mutateFamily(pool, config, session(request), action === 'approve'
        ? { ...input, effectiveAt: data.effectiveAt ? data.effectiveAt + (data.effectiveAt.length === 16 ? ':00Z' : 'Z') : undefined } : input);
      return reply.redirect(redirectPath('/identity/review', request), 303);
    } catch (error) {
      return reply.redirect(redirectPath('/identity/review', request, error), 303);
    }
  });

  app.get('/identity/management', async (request, reply) =>
    reply.type('text/html; charset=utf-8').send(await management(request)));
  app.post('/identity/management', submit, async (request, reply) => {
    try {
      const { 'invite-personId': invited, 'membership-personId': member, ...fields } = formBody(request.body);
      // Optional proofs are sent empty when unused.
      if (!fields.distinctReference) delete fields.distinctReference;
      const result = await operatePeople(pool, config, invited || member ? { ...fields, personId: invited ?? member } : fields,
        { channel: 'http', session: session(request) });
      if ('invitation' in result) return reply.type('text/html; charset=utf-8').send(await management(request, result.invitation));
      return reply.redirect(redirectPath('/identity/management', request), 303);
    } catch (error) {
      return reply.redirect(redirectPath('/identity/management', request, error), 303);
    }
  });

  app.get('/identity/identifiers', async (request, reply) => {
    const access = await permissions(request);
    const register = access.people ? await identifierRegister(pool, config, session(request)) : undefined;
    return reply.type('text/html; charset=utf-8').send(identifiersPage(language(request.query), recette,
      await myIdentifiers(pool, config, session(request)), register, err(request)));
  });
  app.post('/identity/identifiers', submit, async (request, reply) => {
    try {
      const data = formBody(request.body);
      // One checkbox per purpose.
      const purposes = ninPurposes.filter((entry) => data['purpose_' + entry] === 'yes');
      const command = Object.fromEntries(Object.entries(data).filter(([key]) => !key.startsWith('purpose_')));
      await operateIdentifiers(pool, config, data.action === 'nin.policy' ? { ...command, purposes } : command,
        { channel: 'http', session: session(request) });
      return reply.redirect(redirectPath('/identity/identifiers', request), 303);
    } catch (error) {
      return reply.redirect(redirectPath('/identity/identifiers', request, error), 303);
    }
  });
  app.post('/api/v1/identity/identifiers', submit, async (request) =>
    operateIdentifiers(pool, config, request.body, { channel: 'http', session: session(request) }));

  app.post('/api/v1/identity/enrol/start', submit, async (request) =>
    beginEnrolment(pool, getKey(), request.body, enrolment));
  app.post('/api/v1/identity/enrol/complete', submit, async (request, reply) => {
    await completeEnrolment(pool, getKey(), request.body, enrolment);
    return reply.code(204).send();
  });
  app.get('/identity/member/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    return reply.header('Cache-Control', 'no-store').type('text/html; charset=utf-8').send(
      memberDossierPage(language(request.query), recette, await memberDossier(pool, config, session(request), id)),
    );
  });
  app.get('/api/v1/identity/members', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    return searchMembers(pool, session(request), request.query);
  });
  app.get('/api/v1/identity/members/:id', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const { id } = request.params as { id: string };
    return memberDossier(pool, config, session(request), id);
  });
  app.get('/api/v1/identity/me/export', { config: { rateLimit: { max: 6, timeWindow: '1 minute' } } }, async (request, reply) => {
    if (!z.strictObject({}).safeParse(request.query).success) throw new RequestError(422, 'INVALID_INPUT');
    const exported = await personalIdentityExport(pool, config, session(request));
    return reply.header('Cache-Control', 'no-store')
      .header('content-disposition', 'attachment; filename="nassij-identite-personnelle-v1.json"').send(exported);
  });
  app.get('/api/v1/identity/me', async (request, reply) =>
    reply.header('Cache-Control', 'no-store').send(await personalView(pool, session(request))));
  app.get('/api/v1/identity/review', async (request) => reviewQueue(pool, session(request)));
  app.post('/api/v1/identity/administration', submit, async (request) =>
    operatePeople(pool, config, request.body, { channel: 'http', session: session(request) }));
  app.post('/api/v1/identity/family', submit, async (request) => mutateFamily(pool, config, session(request), request.body));
  app.post('/api/v1/identity/archive', submit, async (request, reply) =>
    reply.header('Cache-Control','no-store').header('content-disposition', 'attachment; filename="nassij-identity-v1.json"').send(
      await identityArchive(pool, session(request)),
    ));
}
