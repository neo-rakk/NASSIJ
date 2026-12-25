import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkPassword, hashPassword, readSession, sessionCookie } from '../apps/nassij/src/session.ts';
import { readOrigin, secretMatches } from '../packages/shared/src/runtime.ts';

test('T20 — mots de passe salés, vérification et cookies de session', async () => {
  const password = 'phrase de test suffisamment longue';
  const encoded = await hashPassword(password);
  assert.notEqual(encoded, await hashPassword(password));
  assert.equal(await checkPassword(password, encoded), true);
  assert.equal(await checkPassword('mauvaise valeur', encoded), false);
  assert.equal(await checkPassword(password, undefined), false);
  const token = 'a'.repeat(43);
  assert.match(sessionCookie(true, token), /^__Host-nassij=.*Path=\/; HttpOnly; SameSite=Strict; Max-Age=28800; Secure$/);
  assert.equal(readSession('__Host-nassij=' + token, true), token);
  assert.equal(readSession('__Host-nassij=' + token + '; __Host-nassij=' + token, true), undefined);
  assert.equal(readSession('__Host-nassij=' + token + '=extra', true), undefined);
});

test('T20 — TLS obligatoire hors boucle locale de recette', () => {
  assert.equal(readOrigin('https://nassij.example.invalid', 'production'), 'https://nassij.example.invalid');
  assert.equal(readOrigin('http://127.0.0.1:3000', 'recette'), 'http://127.0.0.1:3000');
  assert.throws(() => readOrigin('http://127.0.0.1:3000', 'production'));
  assert.throws(() => readOrigin('http://nassij.example.invalid', 'recette'));
  assert.throws(() => readOrigin('https://nassij.example.invalid/setup', 'recette'));
  assert.equal(secretMatches('value', 'value'), true);
  assert.equal(secretMatches(undefined, 'value'), false);
});
