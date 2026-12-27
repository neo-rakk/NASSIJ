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

export async function createHttpApp(proxyPeers?: ReadonlySet<string>) {
  const app = Fastify({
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
    void reply.code(status).send({ error: code, request: request.id });
  });
  return app;
}
