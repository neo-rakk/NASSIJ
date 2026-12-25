import assert from 'node:assert/strict';
import { test } from 'node:test';
import { civilToday, installationInput, validatePolicy } from '../apps/nassij/src/profile.ts';
import { baseInstallation } from './scenarios.ts';

const profile = {
  available: true, nature: 'csa-unisport', territory: null, version: 2, code: 'csa-unisport',
  policy: { capabilities: ['technical-audit', 'periods'], documents: ['approval'],
    purposes: ['sport'], minDisciplines: 1, maxDisciplines: 1 },
} as const;
const syntheticPolicy = {
  ...profile, policy: { ...profile.policy, capabilities: [...profile.policy.capabilities],
    documents: [...profile.policy.documents], purposes: [...profile.policy.purposes] },
};
const today = '2027-01-02';
const sports = installationInput.parse({
  ...baseInstallation, profile: 'csa-unisport', purpose: 'sport', approval: 'RECETTE-A', disciplines: ['Judo'],
});

test('T01 — profil, objet, documents, droits et configuration sont contrôlés séparément', () => {
  assert.doesNotThrow(() => validatePolicy(syntheticPolicy, sports, today));
  assert.throws(() => validatePolicy({ ...syntheticPolicy, available: false }, sports, today), /PROFILE_UNQUALIFIED/);
  assert.throws(() => validatePolicy(syntheticPolicy, { ...sports, purpose: 'culture' }, today), /PROFILE_INCONSISTENT/);
  assert.throws(() => validatePolicy(syntheticPolicy, { ...sports, approval: undefined }, today), /PROFILE_INCONSISTENT/);
  assert.throws(() => validatePolicy(syntheticPolicy, { ...sports, disciplines: ['Football', 'Judo'] }, today), /PROFILE_INCONSISTENT/);
  const source = { article: 'Fictif', source: 'fixture', proof: 'https://example.invalid' };
  const restrictive = { ...syntheticPolicy, rules: [
    { ...source, feature: 'seasons' as const, effect: 'forbidden' as const },
    { ...source, feature: 'fiscal-periods' as const, effect: 'required' as const },
  ] };
  assert.throws(() => validatePolicy(restrictive, sports, today), /PROFILE_FEATURE_FORBIDDEN/);
  assert.throws(() => validatePolicy(restrictive, { ...sports, season: undefined, fiscalYear: undefined }, today),
    /PROFILE_FEATURE_REQUIRED/);
  assert.doesNotThrow(() => validatePolicy(restrictive, { ...sports, season: undefined, capabilities: [] }, today));
});

test('T01 — dates civiles, périodes et doublons Unicode', () => {
  assert.equal(civilToday(new Date('2026-12-31T23:30:00Z')), '2027-01-01');
  assert.equal(installationInput.safeParse({ ...baseInstallation, statutesDate: '2026-02-30' }).success, false);
  assert.equal(installationInput.safeParse({ ...baseInstallation, disciplines: ['Équipe', 'E\u0301QUIPE'] }).success, false);
  assert.equal(installationInput.safeParse({ ...baseInstallation,
    season: { start: '2027-02-01', end: '2027-01-01' } }).success, false);
});
