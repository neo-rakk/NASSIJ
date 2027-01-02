import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { resolve, sep } from 'node:path';
import { open, realpath, stat, unlink } from 'node:fs/promises';
import Fastify from 'fastify';
import formbody from '@fastify/formbody';
import rateLimit from '@fastify/rate-limit';
import { z } from 'zod';

const modeSchema = z.enum(['recette', 'production']);
type Mode = z.infer<typeof modeSchema>;

export function readMode(value: string | undefined) {
  const mode = modeSchema.parse(value);
  if (process.env.NODE_ENV === 'production' && mode === 'recette') {
    throw new Error('RECETTE_FORBIDDEN_IN_PRODUCTION');
  }
  return mode;
}

export function readOrigin(value: string | undefined, mode: Mode) {
  if (!value) throw new Error('PUBLIC_ORIGIN_REQUIRED');
  const url = new URL(value);
  const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if (url.origin !== value || (url.protocol !== 'https:' &&
    !(mode === 'recette' && loopback && url.protocol === 'http:'))) {
    throw new Error('INVALID_PUBLIC_ORIGIN');
  }
  return url.origin;
}

// A site may be served from a sub-directory (https://host/folder): the origin is what browsers send, the folder
// prefixes every address the application gives out.
export function readPublicUrl(value: string | undefined, mode: Mode) {
  if (!value) throw new Error('PUBLIC_ORIGIN_REQUIRED');
  const url = new URL(value);
  const basePath = url.pathname.replace(/\/$/, '');
  if (!/^(\/[A-Za-z0-9_-]+)*$/.test(basePath) || (value !== url.origin + basePath && value !== url.origin + basePath + '/')) {
    throw new Error('INVALID_PUBLIC_ORIGIN');
  }
  return { origin: readOrigin(url.origin, mode), basePath };
}

// Accepts requests with or without the folder, since some front servers strip it and others forward it.
function withoutBasePath(url: string, basePath: string) {
  if (!basePath || !url.startsWith(basePath)) return url;
  const rest = url.slice(basePath.length);
  return rest === '' || rest.startsWith('?') ? '/' + rest : rest.startsWith('/') ? rest : url;
}

// Root addresses written by the pages and redirects get the folder. User text cannot match: its quotes are escaped.
const withBasePath = (html: string, basePath: string) =>
  html.replace(/(\s(?:href|action|src|srcset)=")\/(?!\/)/g, '$1' + basePath + '/');

export async function verifyPrivateStorage(location: string, appRoot: string) {
  const directory = await realpath(location);
  const root = await realpath(appRoot);
  if (directory === root || directory.startsWith(root + sep)) {
    throw new Error('STORAGE_MUST_BE_OUTSIDE_APP');
  }
  const info = await stat(directory);
  if (!info.isDirectory() || (info.mode & 0o077) !== 0 ||
    (process.getuid && info.uid !== process.getuid())) {
    throw new Error('STORAGE_MUST_BE_PRIVATE');
  }
  const probe = resolve(directory, '.preflight-' + randomBytes(12).toString('hex'));
  const handle = await open(probe, 'wx', 0o600);
  try {
    await handle.close();
  } finally {
    await unlink(probe);
  }
}

export function secretMatches(presented: string | undefined, expected: string) {
  const digest = (value: string) => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(presented ?? ''), digest(expected));
}

export class RequestError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

// A person following a link gets a readable page for a refusal; programs keep the JSON answer.
export async function createHttpApp(
  proxyPeers?: ReadonlySet<string>, basePath = '', errorPage?: (url: string, code: string) => string,
) {
  const app = Fastify({
    rewriteUrl: (request) => withoutBasePath(request.url ?? '/', basePath),
    bodyLimit: 24 * 1024, requestTimeout: 15_000,
    trustProxy: (address, hop) => hop === 0 && Boolean(proxyPeers?.has(address) || proxyPeers?.has(address.replace(/^::ffff:/, ''))),
  });
  await app.register(formbody);
  await app.register(rateLimit, { global: false, skipOnError: false });
  app.addHook('onRequest', async (_request, reply) => {
    reply.headers({
      'cache-control': 'no-store',
      'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
      'referrer-policy': 'same-origin',
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'DENY',
    });
  });
  if (basePath) app.addHook('onSend', async (_request, reply, payload) => {
    const location = reply.getHeader('location');
    if (typeof location === 'string' && /^\/(?!\/)/.test(location)) reply.header('location', basePath + location);
    return typeof payload === 'string' && String(reply.getHeader('content-type')).startsWith('text/html')
      ? withBasePath(payload, basePath) : payload;
  });
  app.setErrorHandler((error, request, reply) => {
    const statusCode = (error as { statusCode?: unknown } | null)?.statusCode;
    // Every database connection is taken and the waiting line is full: the visitor can simply try again.
    const busy = error instanceof Error && error.message === 'Queue limit reached.';
    if (busy) reply.header('retry-after', '2');
    const status = busy ? 503 : error instanceof RequestError ? error.status
      : typeof statusCode === 'number' && statusCode >= 400 && statusCode <= 599 ? statusCode : 500;
    const code = busy ? 'SERVER_BUSY' : error instanceof RequestError ? error.code
      : status === 429 ? 'RATE_LIMITED'
      : status >= 500 ? 'INTERNAL_ERROR' : 'INVALID_REQUEST';
    if (status >= 500) console.error(JSON.stringify({ request: request.id, code }));
    if (errorPage && request.method === 'GET' && !request.url.startsWith('/api/') &&
      request.headers.accept?.includes('text/html')) {
      void reply.code(status).type('text/html; charset=utf-8').send(errorPage(request.url, code));
      return;
    }
    void reply.code(status).send({ error: code, request: request.id });
  });
  return app;
}
