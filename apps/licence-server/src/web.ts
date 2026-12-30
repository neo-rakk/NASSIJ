// What the two web areas share: language, session cookie, same-origin forms and refusals shown on the page.
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { RequestError } from '../../../packages/shared/src/runtime.ts';

export type Language = 'fr' | 'ar';
const informations = ['compte', 'liberation', 'renouvellement', 'examen', 'commande', 'assistance', 'operation', 'verification',
  'courriel', 'recuperation', 'motdepasse', 'sessions', 'paiement-confirme', 'paiement-attente', 'paiement-examen'] as const;
export type Notice = { erreur?: string; info?: typeof informations[number] };

const notices = z.object({ erreur: z.string().regex(/^[A-Z_]{1,40}$/).optional(),
  info: z.enum(informations).optional() }).catch({});

const deviceCookie = 'nassij_device';
const readCookie = (request: FastifyRequest, name: string) => (request.headers.cookie ?? '').split(';')
  .map((part) => part.trim()).find((part) => part.startsWith(name + '='))?.slice(name.length + 1);

export function web(site: { origin?: string; basePath?: string }, cookieName: string, path: string) {
  // Cookies stay inside the folder of the site.
  const cookiePath = (site.basePath ?? '') + path || '/';
  const language = (request: FastifyRequest): Language =>
    z.object({ lang: z.literal('ar') }).safeParse(request.query).success ? 'ar' : 'fr';
  const to = (reply: FastifyReply, request: FastifyRequest, path: string, query: Record<string, string> = {}) => {
    const search = new URLSearchParams({ ...query, ...(language(request) === 'ar' ? { lang: 'ar' } : {}) }).toString();
    return reply.redirect(path + (search ? '?' + search : ''), 303);
  };
  return {
    language,
    to,
    notice: (request: FastifyRequest): Notice => notices.parse(request.query),
    html: (reply: FastifyReply, body: string) => reply.type('text/html; charset=utf-8').send(body),
    cookie: (value: string, age: number) => cookieName + '=' + value + '; Path=' + cookiePath +
      '; HttpOnly; SameSite=Strict; Max-Age=' + age + (site.origin!.startsWith('https:') ? '; Secure' : ''),
    session: (request: FastifyRequest) => readCookie(request, cookieName),
    // Where a sign-in comes from: the address, and the mark left on this browser by an earlier one.
    source: (request: FastifyRequest) => ({ address: request.ip, device: readCookie(request, deviceCookie) }),
    remember: (token: string) => deviceCookie + '=' + token + '; Path=' + cookiePath +
      '; HttpOnly; SameSite=Strict; Max-Age=7776000' + (site.origin!.startsWith('https:') ? '; Secure' : ''),
    form: (request: FastifyRequest) => z.record(z.string(), z.string()).catch({}).parse(request.body),
    id: (request: FastifyRequest) => {
      const parsed = z.object({ id: z.uuid() }).safeParse(request.params);
      if (!parsed.success) throw new RequestError(404, 'NOT_FOUND');
      return parsed.data.id;
    },
    submit: {
      config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
      preHandler: async (request: FastifyRequest) => {
        if (request.headers.origin !== site.origin) throw new RequestError(403, 'ORIGIN_DENIED');
      },
    },
    // A refusal comes back to the form as a short code, translated there.
    attempt: async (request: FastifyRequest, reply: FastifyReply, back: string, work: () => Promise<unknown>) => {
      try {
        return await work();
      } catch (error) {
        if (!(error instanceof RequestError)) throw error;
        return to(reply, request, back, { erreur: error.code });
      }
    },
  };
}
