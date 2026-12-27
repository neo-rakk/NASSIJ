import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AssociationConfig } from '../apps/nassij/src/config.ts';
import { cappedDelay, knownConstraints, qualifiedConstraints, violations } from '../apps/nassij/src/governance/constraints.ts';
import { exercisable, running } from '../apps/nassij/src/governance/eligibility.ts';
import { frameworkRules } from '../apps/nassij/src/governance/framework.ts';
import { formCommand } from '../apps/nassij/src/governance/form.ts';
import { addMonths, canonical, electedCandidates, quorumMet, voteOutcome } from '../apps/nassij/src/governance/rules.ts';
import { regulatoryPublication } from '../apps/nassij/src/regulatory.ts';
import type { GovernanceConstraint } from '../apps/nassij/src/regulatory.ts';
import { recetteFramework } from '../scripts/recette-governance.ts';

test('T04 — quorum entier, seconde convocation et majorités', () => {
  const twoThirds = { num: 2, den: 3 };
  assert.equal(quorumMet(2, 3, twoThirds, false), true);
  assert.equal(quorumMet(66, 100, twoThirds, false), false);
  assert.equal(quorumMet(67, 100, twoThirds, false), true);
  assert.equal(quorumMet(1, 100, twoThirds, true), true);
  assert.equal(quorumMet(0, 100, twoThirds, true), false);
  assert.equal(quorumMet(0, 0, twoThirds, true), false);
  assert.equal(voteOutcome({ for: 2, against: 2 }, 5, 9, 'votes-cast'), 'rejected');
  assert.equal(voteOutcome({ for: 2, against: 2, casting: 'for' }, 5, 9, 'votes-cast'), 'adopted');
  assert.equal(voteOutcome({ for: 3, against: 0 }, 6, 9, 'members-present'), 'rejected');
  assert.equal(voteOutcome({ for: 4, against: 0 }, 6, 9, 'members-present'), 'adopted');
  assert.equal(voteOutcome({ for: 4, against: 0 }, 6, 9, 'members'), 'rejected');
});

test('T04 — une égalité au dernier siège n’est jamais départagée par le logiciel', () => {
  const tallies = [{ personId: 'a', votes: 5 }, { personId: 'b', votes: 3 }, { personId: 'c', votes: 3 }];
  assert.deepEqual(electedCandidates(tallies, 1), ['a']);
  assert.equal(electedCandidates(tallies, 2), undefined);
  assert.deepEqual(electedCandidates(tallies, 3), ['a', 'b', 'c']);
  assert.equal(electedCandidates([{ personId: 'a', votes: 0 }], 1), undefined);
});

test('T03 — terme calendaire et saisies en heure d’Alger', () => {
  assert.equal(addMonths(new Date('2028-02-29T00:00:00Z'), 48).toISOString(), '2032-02-29T00:00:00.000Z');
  assert.equal(addMonths(new Date('2026-01-31T00:00:00Z'), 1).toISOString(), '2026-02-28T00:00:00.000Z');
  assert.equal(formCommand({ action: 'meeting.create', scheduledAt: '2027-01-10T14:00' }).scheduledAt,
    '2027-01-10T13:00:00.000Z');
});

test('D-085 — les indicateurs agrégés ne se donnent que pour toute l’organisation', () => {
  const granting = (permission: string, scope: string) => {
    const rules = JSON.parse(JSON.stringify(recetteFramework('association')));
    rules.organs.find((organ: { functions: unknown[] }) => organ.functions.length).functions[0].permissions = [{ permission, scope }];
    return frameworkRules.safeParse(rules).success;
  };
  for (const permission of ['members.stats', 'finance.stats', 'activities.stats']) {
    assert.equal(granting(permission, 'organisation'), true, permission);
    assert.equal(granting(permission, 'organ'), false, permission);
  }
  // Only a section bureau has a perimeter for activities, and records open no wider than that.
  const over = (kind: string, permission: string, scope: string) => {
    const rules = JSON.parse(JSON.stringify(recetteFramework('association')));
    rules.organs.find((organ: { kind: string }) => organ.kind === kind).functions[0].permissions = [{ permission, scope }];
    return frameworkRules.safeParse(rules).success;
  };
  assert.equal(over('section-bureau', 'activities.stats', 'organ'), true);
  assert.equal(over('section-bureau', 'activities.read', 'organ'), true);
  assert.equal(over('section-bureau', 'finance.stats', 'organ'), false);
  assert.equal(over('commission', 'activities.read', 'organ'), false);
  assert.equal(granting('activities.read', 'organisation'), false);
  // Records and management stay out of what a statutory function can open.
  for (const permission of ['finance.read', 'membership.manage', 'activities.manage']) {
    assert.equal(granting(permission, 'organisation'), false, permission);
  }
});

test('T16 — un référentiel incomplet, non sourcé ou incohérent est refusé', () => {
  for (const nature of ['association', 'csa-unisport'] as const) {
    assert.equal(frameworkRules.safeParse(recetteFramework(nature)).success, true);
  }
  const broken = (change: (rules: ReturnType<typeof recetteFramework>) => void) => {
    const rules = recetteFramework('association');
    change(rules);
    return frameworkRules.safeParse(rules).success;
  };
  assert.equal(broken((rules) => { rules.organs = rules.organs.filter((organ) => organ.kind !== 'executive'); }), false);
  assert.equal(broken((rules) => { rules.organs[0]!.source.code = 'inconnue'; }), false);
  assert.equal(broken((rules) => { rules.organs[0]!.meetings.quorum = { num: 3, den: 2 }; }), false);
  assert.equal(broken((rules) => { rules.organs[0]!.meetings.chair.function = 'absent'; }), false);
  assert.equal(broken((rules) => { rules.organs[1]!.functions[0]!.electedBy = 'inconnu'; }), false);
});

const cited = { source: 'fiction-droit', article: 'Test', proof: 'https://example.invalid/recette' };
const production = (publication?: ReturnType<typeof regulatoryPublication>) =>
  ({ mode: 'production', publication, recetteConstraints: [] }) as unknown as AssociationConfig;
const published = (governance?: unknown) => ({
  version: 1, iat: 0, iss: 'urn:nassij:editeur', sequence: 1, aud: 'nassij-regulatory-v1',
  sources: [{ code: 'fiction-droit', citation: 'Référence fictive de recette', url: cited.proof }],
  profiles: [{
    code: 'association-commune', version: 7, from: '2020-01-01', until: null, nature: 'association', territory: 'commune',
    evidence: cited.proof, documents: ['statutes'], purposes: ['culture'], minDisciplines: 0, maxDisciplines: 0,
    rules: [{ feature: 'seasons', effect: 'optional', ...cited }], ...(governance ? { governance } : {}),
  }],
});
const profile = { profile: 'association-commune', version: 7 };
const minimum = { ...cited, code: 'preavis', parameter: 'notice-ordinary-days', organ: 'assembly', min: 15 };

test('N2-06 — en production, seule la publication authentifiée qualifie la gouvernance', () => {
  const local = { ...production(), recetteConstraints: [minimum] } as unknown as AssociationConfig;
  for (const config of [local, production(regulatoryPublication(published()))]) {
    assert.throws(() => qualifiedConstraints(config, profile), /GOVERNANCE_QUALIFICATION_REQUIRED/);
    assert.deepEqual(knownConstraints(config, profile), []);
  }
  const qualified = production(regulatoryPublication(published({ constraints: [minimum] })));
  assert.equal(qualifiedConstraints(qualified, profile)[0]!.code, 'preavis');
  // An obsolete profile version carries no qualification over to another one.
  assert.throws(() => qualifiedConstraints(qualified, { ...profile, version: 8 }), /GOVERNANCE_QUALIFICATION_REQUIRED/);
});

test('N2-06 — une publication sans source ou sans preuve qualifiée est refusée', () => {
  for (const constraint of [
    { ...minimum, source: 'inconnue' },
    { ...minimum, proof: 'http://example.invalid' },
    { ...minimum, article: '' },
    { ...minimum, verification: 'verified' },
  ]) assert.throws(() => regulatoryPublication(published({ constraints: [constraint] })));
});

test('N2-06 — minima, maxima et interdictions sont transversaux', () => {
  const rules = frameworkRules.parse(recetteFramework('association'));
  const check = (constraint: Record<string, unknown>) =>
    violations(rules, [{ ...cited, code: 'essai', ...constraint } as GovernanceConstraint]).length;
  assert.equal(check({ parameter: 'notice-ordinary-days', organ: 'assembly', min: 15 }), 0);
  assert.equal(check({ parameter: 'notice-ordinary-days', organ: 'assembly', min: 16 }), 1);
  assert.equal(check({ parameter: 'quorum', organ: 'assembly', min: { num: 2, den: 3 } }), 1);
  assert.equal(check({ parameter: 'proxies', organ: 'assembly', max: 0 }), 1);
  assert.equal(check({ parameter: 'casting-vote', organ: 'assembly', forbidden: true }), 1);
  assert.equal(check({ parameter: 'second-call-quorum-waiver', organ: 'assembly', forbidden: true }), 1);
  assert.equal(check({ parameter: 'term-months', organ: 'executive', function: 'president', max: 12 }), 1);
  assert.equal(check({ parameter: 'function', organ: 'executive', function: 'censeur', required: true }), 1);
  assert.equal(check({ parameter: 'attribution', organ: 'executive', function: 'president', required: 'designation' }), 1);
  assert.equal(cappedDelay([{ ...cited, code: 'delai', parameter: 'obligation', organ: 'commission',
    obligation: 'compte-rendu', maxDelayDays: 5 }], 'commission', 'compte-rendu', 30), 5);
});

test('N2-09 — la représentation canonique ne dépend pas de l’ordre des propriétés', () => {
  assert.equal(canonical({ b: [{ d: 1, c: 2 }], a: null }), canonical({ a: null, b: [{ c: 2, d: 1 }] }));
  assert.notEqual(canonical({ a: [1, 2] }), canonical({ a: [2, 1] }));
});

test('N2-13 — un mandat dont la prise d’effet n’est pas vérifiée ne compte nulle part comme exercé', () => {
  const office = { starts_at: '2000-01-01 00:00:00.000', ends_at: '2999-01-01 00:00:00.000', ended_at: null,
    access_suspended_at: null, effect_pending: 0 };
  assert.ok(running(office) && exercisable(office));
  assert.ok(running({ ...office }));
  assert.ok(!exercisable({ ...office, access_suspended_at: office.starts_at as never }));
  assert.ok(!running({ ...office, effect_pending: 1 }) && !exercisable({ ...office, effect_pending: 1 }));
});
