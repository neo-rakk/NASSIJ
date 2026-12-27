// Serves the stylesheet, the script, the fonts and the official logos from the application itself.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { uiScript } from './script.ts';
import { stylesheet } from './styles.ts';

const folder = new URL('../assets/', import.meta.url);
const types: Record<string, string> = {
  woff2: 'font/woff2', svg: 'image/svg+xml', png: 'image/png', webp: 'image/webp',
};
function files(name: 'fonts' | 'brand') {
  return new Map(readdirSync(new URL(name + '/', folder)).flatMap((file) => {
    const type = types[file.split('.').pop()!];
    return type ? [[file, { type, content: readFileSync(new URL(name + '/' + file, folder)) }] as const] : [];
  }));
}
const brand = files('brand');
const version = createHash('sha256').update(stylesheet('fonts/') + uiScript).digest('hex').slice(0, 12);

export const uiAddresses = { css: 'ui/ui.css?v=' + version, script: 'ui/shell.js?v=' + version };

// The official logo for a language and a background, once its file has been dropped in the brand folder.
export function brandFile(name: string) {
  const found = ['svg', 'webp', 'png'].map((extension) => name + '.' + extension).find((file) => brand.has(file));
  return found ? 'ui/brand/' + found : undefined;
}

export function registerUiAssets(app: FastifyInstance) {
  const send = (reply: FastifyReply, type: string, content: string | Buffer) =>
    reply.header('cache-control', 'public, max-age=86400').type(type).send(content);
  app.get('/ui/ui.css', async (_request, reply) => send(reply, 'text/css; charset=utf-8', stylesheet('fonts/')));
  app.get('/ui/shell.js', async (_request, reply) => send(reply, 'text/javascript; charset=utf-8', uiScript));
  for (const [kind, list] of [['fonts', files('fonts')], ['brand', brand]] as const) {
    app.get<{ Params: { file: string } }>('/ui/' + kind + '/:file', async (request, reply) => {
      const found = list.get(request.params.file);
      return found ? send(reply, found.type, found.content) : reply.code(404).send({ error: 'NOT_FOUND' });
    });
  }
}
