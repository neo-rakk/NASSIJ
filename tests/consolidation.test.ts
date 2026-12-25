import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { exportSPKI, generateKeyPair, SignJWT } from 'jose';
import { assessLicence, licenceTrust } from '../apps/nassij/src/licensing.ts';
import { associationConfig } from '../apps/nassij/src/config.ts';
import { regulatoryPublication } from '../apps/nassij/src/regulatory.ts';
import { featureClasses, profileFeature } from '../packages/contracts/src/features.ts';
import { activationRequestV2, signLicenceV2, verifyPublisherDocument } from '../packages/contracts/src/licence-v2.ts';

test('N0-09 — chaîne éditeur, rotation, états datés, revocation et séparation recette', async () => {
  const issuer = await generateKeyPair('EdDSA', { extractable: true });
  const next = await generateKeyPair('EdDSA', { extractable: true });
  const root = await generateKeyPair('EdDSA');
  const foreign = await generateKeyPair('EdDSA');
  const issued = Math.floor(Date.now() / 1000) - 120;
  const claims = {
    version: 2, environment: 'production', iss: 'urn:nassij:licences:production',
    aud: 'nassij-installation', installationId: randomUUID(), options: [],
    jti: randomUUID(), iat: issued, nbf: issued, warnAt: issued + 20, exp: issued + 40, graceUntil: issued + 60,
  } as const;
  const input = { ...claims, options: [], sub: claims.installationId };
  const former = 'production-former';
  const current = 'production-current';
  const purpose = 'nassij-licence-trust-v1';
  const payload = {
    version: 1, sequence: 2, iss: 'urn:nassij:editeur', aud: purpose, iat: issued,
    keys: [
      { id: former, spki: await exportSPKI(issuer.publicKey), firstIssue: issued - 100, lastIssue: issued },
      { id: current, spki: await exportSPKI(next.publicKey), firstIssue: issued + 1 },
    ],
    revokedKeys: [], revokedLicences: [], transferredLicences: [],
  };
  const signed = (key: CryptoKey, aud = purpose) => new SignJWT({ ...payload, aud })
    .setProtectedHeader({ alg: 'EdDSA', typ: aud + '+jwt', kid: 'edition' }).sign(key);
  const anchors = new Map([['edition', root.publicKey]]);
  const trusted = await verifyPublisherDocument(await signed(root.privateKey), purpose, anchors);
  await assert.rejects(verifyPublisherDocument(await signed(foreign.privateKey), purpose, anchors));
  const regulatoryPurpose = 'nassij-regulatory-v1';
  const differentPurpose = await signed(root.privateKey, regulatoryPurpose);
  await assert.rejects(verifyPublisherDocument(differentPurpose, purpose, anchors));
  const trust = await licenceTrust(trusted);
  const config = { mode: 'production' as const, installationId: input.installationId,
    keys: new Map([[former, foreign.publicKey]]), trust };
  const token = await signLicenceV2(input, issuer.privateKey, former);
  const at = (offset: number) => new Date((issued + offset) * 1000);
  assert.equal((await assessLicence(undefined, config, at(0))).state, 'unactivated');
  for (const [offset, state] of [[-1, 'unactivated'], [0, 'valid'], [20, 'expiring'], [40, 'grace'], [60, 'expired']] as const) {
    assert.equal((await assessLicence(token, config, at(offset))).state, state);
  }
  const withoutGrace = await signLicenceV2({ ...input, graceUntil: undefined }, issuer.privateKey, former);
  assert.equal((await assessLicence(withoutGrace, config, at(40))).state, 'expired');
  const forged = await signLicenceV2(input, foreign.privateKey, former);
  assert.equal((await assessLicence(forged, config, at(0))).state, 'invalid');
  assert.equal((await assessLicence(forged, { ...config, trust: undefined }, at(0))).state, 'invalid');
  const issuedTooLate = await signLicenceV2({ ...input, iat: issued + 1, nbf: issued + 1 }, issuer.privateKey, former);
  assert.equal((await assessLicence(issuedTooLate, config, at(5))).state, 'invalid');
  const rotated = await signLicenceV2({ ...input, iat: issued + 1, nbf: issued + 1 }, next.privateKey, current);
  assert.equal((await assessLicence(rotated, config, at(5))).state, 'valid');
  const revoked = await licenceTrust({ ...payload, revokedKeys: [former] });
  assert.equal((await assessLicence(token, { ...config, trust: revoked }, at(0))).state, 'revoked');
  const moved = await licenceTrust({ ...payload, transferredLicences: [input.jti] });
  assert.equal((await assessLicence(token, { ...config, trust: moved }, at(0))).state, 'transferred');
  const fixture = await signLicenceV2({
    ...input, environment: 'recette', iss: 'urn:nassij:licences:recette',
  }, issuer.privateKey, 'recette-fixture');
  assert.equal((await assessLicence(fixture, config, at(0))).state, 'invalid');
  assert.equal(activationRequestV2.safeParse({ version: 2, installationId: input.installationId,
    options: ['fiscal-periods'] }).success, false);

  const settings = { NASSIJ_MODE: 'production', NASSIJ_PUBLIC_ORIGIN: 'https://nassij.example.invalid',
    NASSIJ_INSTALLATION_ID: input.installationId, NASSIJ_SETUP_SECRET: 'f'.repeat(40), NASSIJ_PRIVATE_STORAGE: '/private' };
  await assert.rejects(associationConfig({ ...settings, NASSIJ_LICENCE_PUBLIC_KEYS: '{}'}), /LOCAL_LICENCE_KEYS_FORBIDDEN/);
  await assert.rejects(associationConfig({ ...settings, NASSIJ_TRUST_FILE: '/etc/unknown' }), /NO_EDITOR_TRUST_ANCHOR/);
});

test('N0-10 — publication, périodes adjacentes, preuves et contradictions', () => {
  const profile = {
    code: 'association-commune', version: 10, from: '2026-01-01', until: '2027-01-01',
    nature: 'association', territory: 'commune', evidence: 'https://example.invalid/fixture',
    documents: ['statutes'], purposes: ['culture'], minDisciplines: 0, maxDisciplines: 3,
    rules: [{ feature: 'fiscal-periods', effect: 'required', source: 'fixture-source', article: 'exemple',
      proof: 'https://example.invalid/fixture' }],
  };
  const document = { version: 1, sequence: 1, iat: 100, iss: 'urn:nassij:editeur', aud: 'nassij-regulatory-v1',
    sources: [{ code: 'fixture-source', citation: 'Texte fictif', url: 'https://example.invalid/law' }],
    profiles: [profile, { ...profile, version: 11, from: '2027-01-01', until: null }] };
  assert.equal(regulatoryPublication(document).profiles.length, 2);
  assert.throws(() => regulatoryPublication({ ...document, profiles: [profile, { ...profile, version: 11 }] }),
    /AMBIGUOUS_OR_UNSOURCED_PROFILE/);
  assert.throws(() => regulatoryPublication({ ...document, sources: [] }), /AMBIGUOUS_OR_UNSOURCED_PROFILE/);
  assert.throws(() => regulatoryPublication({ ...document, profiles: [{
    ...profile, rules: [...profile.rules, { ...profile.rules[0], effect: 'forbidden' }],
  }] }), /CONTRADICTORY_PROFILE_RULES/);
});


test('N0-08 — les quatre catégories sont disjointes et les contrôles de socle sont non négociables', () => {
  const features = Object.values(featureClasses).flat();
  assert.equal(new Set(features).size, features.length);
  for (const category of [featureClasses.foundation, featureClasses.regulatory, featureClasses.business]) {
    for (const option of category) {
      assert.equal(activationRequestV2.safeParse({ version: 2, installationId: randomUUID(), options: [option] }).success, false);
    }
  }
  assert.equal(profileFeature.safeParse('technical-audit').success, false);
  assert.equal(profileFeature.safeParse('hosting').success, false);
});
