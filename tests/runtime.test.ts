import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHttpApp } from '../packages/shared/src/runtime.ts';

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
