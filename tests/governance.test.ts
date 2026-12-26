import assert from 'node:assert/strict';
import { test } from 'node:test';
import { frameworkRules } from '../apps/nassij/src/governance/framework.ts';
import { formCommand } from '../apps/nassij/src/governance/form.ts';
import { addMonths, electedCandidates, quorumMet, voteOutcome } from '../apps/nassij/src/governance/rules.ts';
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
