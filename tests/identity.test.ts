import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Secret } from 'otpauth';
import { authenticator, encryptFactor, readFactor, totpStep } from '../apps/nassij/src/identity/factor.ts';
import { transitionRequest } from '../apps/nassij/src/identity/workflow.ts';

test('T02/T03 — TOTP temporel, anti-rejeu et chiffrement lié au compte', () => {
  const seed = new Secret({ size: 20 });
  const time = 1_800_000_000_000;
  const totp = authenticator(seed, 'fictif');
  const first = totp.generate({ timestamp: time });
  const step = totpStep(seed, first, null, time);
  assert.equal(step, Math.floor(time / 30000));
  assert.equal(totpStep(seed, first, step, time), null);
  assert.equal(totpStep(seed, first, null, time + 90000), null);
  assert.equal(totpStep(seed, 'code invalide', null, time), null);
  const key = randomBytes(32);
  const id = randomUUID();
  const ciphertext = encryptFactor(seed, key, id);
  assert.equal(readFactor(ciphertext, key, id).base32, seed.base32);
  assert.throws(() => readFactor(ciphertext, key, randomUUID()));
  assert.throws(() => readFactor(ciphertext, randomBytes(32), id));
});

test('T06 — workflow v1, décision obligatoire et exécution unique', () => {
  assert.throws(() => transitionRequest(1, 'submitted', 'apply'), /REQUEST_STATE_CONFLICT/);
  assert.equal(transitionRequest(1, 'submitted', 'request-info'), 'needs-info');
  assert.equal(transitionRequest(1, 'needs-info', 'resubmit'), 'submitted');
  assert.equal(transitionRequest(1, 'submitted', 'approve'), 'approved');
  assert.equal(transitionRequest(1, 'approved', 'apply'), 'applied');
  assert.throws(() => transitionRequest(1, 'applied', 'apply'), /REQUEST_STATE_CONFLICT/);
  assert.throws(() => transitionRequest(1, 'rejected', 'approve'), /REQUEST_STATE_CONFLICT/);
  assert.throws(() => transitionRequest(2, 'submitted', 'approve'), /REQUEST_STATE_CONFLICT/);
});
