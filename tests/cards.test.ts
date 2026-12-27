import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import test from 'node:test';
import { decodeCard, encodeCard } from '../apps/nassij/src/cards/token.ts';

test('QR : jeton opaque, propre au domaine de clef de l’installation', () => {
  const id = randomUUID();
  const installation = randomUUID();
  const key = randomBytes(32);
  const code = encodeCard(key, installation, id);
  assert.equal(decodeCard(key, installation, code), id);
  assert.equal(decodeCard(key, randomUUID(), code), undefined);
  assert.equal(decodeCard(randomBytes(32), installation, code), undefined);
  assert.equal(decodeCard(key, installation, code.replace(id,randomUUID())), undefined);
  assert.equal(decodeCard(key, installation, code.slice(0,-1)), undefined);
  assert.equal(decodeCard(undefined, installation, code), undefined);
});
