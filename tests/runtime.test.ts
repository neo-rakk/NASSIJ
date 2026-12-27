import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHttpApp, readPublicUrl } from '../packages/shared/src/runtime.ts';

test('une base saturée répond « réessayer », pas une erreur interne', async (t) => {
  const app = await createHttpApp();
  t.after(() => app.close());
  app.get('/charge', async () => {
    throw new Error('Queue limit reached.');
  });
  const response = await app.inject('/charge');
  assert.equal(response.statusCode, 503);
  assert.equal(response.json().error, 'SERVER_BUSY');
  assert.equal(response.headers['retry-after'], '2');
});

test('adresse publique avec sous-répertoire : origine et dossier séparés, formes douteuses refusées', () => {
  assert.deepEqual(readPublicUrl('https://exemple.dz', 'recette'), { origin: 'https://exemple.dz', basePath: '' });
  assert.deepEqual(readPublicUrl('https://exemple.dz/', 'recette'), { origin: 'https://exemple.dz', basePath: '' });
  assert.deepEqual(readPublicUrl('https://exemple.dz/nassij/', 'recette'),
    { origin: 'https://exemple.dz', basePath: '/nassij' });
  for (const value of ['https://exemple.dz/a/../b', 'https://exemple.dz//a', 'https://exemple.dz/a?x=1',
    'https://u@exemple.dz/a', 'http://exemple.dz/nassij']) {
    assert.throws(() => readPublicUrl(value, 'recette'), /INVALID_PUBLIC_ORIGIN/, value);
  }
});

test('sous-répertoire : requêtes avec ou sans le dossier, liens et redirections préfixés', async (t) => {
  const app = await createHttpApp(undefined, '/nassij');
  t.after(() => app.close());
  app.get('/', async (_request, reply) => reply.type('text/html').send(
    '<a href="/compte">a</a><form action="/x"></form><a href="https://ailleurs.example/">b</a><a href="//hote/">c</a>'));
  app.get('/aller', async (_request, reply) => reply.redirect('/compte?lang=ar', 303));
  for (const url of ['/nassij', '/nassij/', '/', '/nassij?lang=ar']) {
    assert.equal((await app.inject(url)).statusCode, 200, url);
  }
  const page = (await app.inject('/nassij/')).body;
  assert.equal(page, '<a href="/nassij/compte">a</a><form action="/nassij/x"></form>' +
    '<a href="https://ailleurs.example/">b</a><a href="//hote/">c</a>');
  assert.equal((await app.inject('/nassij/aller')).headers.location, '/nassij/compte?lang=ar');
  assert.equal((await app.inject('/nassijx')).statusCode, 404);
});
