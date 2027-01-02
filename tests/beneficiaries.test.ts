// Décret 26-163: order of the criteria, versioned register and deadlines.
import assert from 'node:assert/strict';
import test from 'node:test';
import { activeEntries, confirmationDue, plusDays, requireCriterion } from '../apps/nassij/src/governance/beneficiaries.ts';
import type { Entry } from '../apps/nassij/src/governance/beneficiaries.ts';

const entry = (sequence: number, personId: string, kind: Entry['kind'], criterion: Entry['criterion']) =>
  ({ sequence, personId, kind, criterion }) as Entry;

test('les critères s’appliquent dans l’ordre de l’article 15', () => {
  assert.throws(() => requireCriterion([], { criterion: 'holding', sharePercent: 19.99 }), /BENEFICIARY_SHARE_REQUIRED/);
  requireCriterion([], { criterion: 'holding', sharePercent: 20 });
  requireCriterion([], { criterion: 'representative' });
  requireCriterion([entry(1, 'a', 'identified', 'control')], { criterion: 'holding', sharePercent: 30 });
  assert.throws(() => requireCriterion([entry(1, 'a', 'identified', 'control')], { criterion: 'representative' }),
    /BENEFICIARY_CRITERION_ORDER/);
  assert.throws(() => requireCriterion([entry(1, 'a', 'identified', 'representative')], { criterion: 'control' }),
    /BENEFICIARY_CRITERION_ORDER/);
});

test('le registre en vigueur se lit à toute version, les fins exclues', () => {
  const entries = [entry(1, 'a', 'identified', 'control'), entry(2, 'b', 'identified', 'control'),
    entry(3, 'a', 'ceased', 'control')];
  assert.deepEqual(activeEntries(entries).map((item) => item.personId), ['b']);
  assert.deepEqual(activeEntries(entries, 2).map((item) => item.personId), ['a', 'b']);
});

test('délais : trente jours, et confirmation avant le 31 décembre', () => {
  assert.equal(plusDays('2026-12-15', 30), '2027-01-14');
  assert.equal(confirmationDue(2027), '2027-12-30');
});
