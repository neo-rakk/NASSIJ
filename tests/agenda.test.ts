import assert from 'node:assert/strict';
import test from 'node:test';
import { agendaItems } from '../apps/nassij/src/governance/agenda.ts';
import { frameworkChanges } from '../apps/nassij/src/governance/history.ts';
import { recetteFramework } from '../scripts/recette-governance.ts';

const empty = { today: '2026-06-15', lead: 30, patience: 14, proposals: [], obligations: [], offices: [], effects: [],
  minutes: [], dependencies: [], reviews: [], suspended: [] };
const obligation = (dueDay: string, state = 'pending') => ({ title: { fr: dueDay, ar: dueDay }, holder: null, state, dueDay });
const proposal = (state: string, effective: string, proposedDay = '2026-06-10') => ({
  organ: { fr: 'Assemblée', ar: 'الجمعية' }, parameter: 'proxies', state, effective_from: effective, proposedDay,
  decidedDay: state === 'submitted' ? null : proposedDay,
});
const states = (items: ReturnType<typeof agendaItems>) => items.map((item) => [item.kind, item.state, item.day]);

test('NC-01 — une échéance passée reste en retard quel que soit le délai de rappel', () => {
  const obligations = ['2026-06-14', '2026-06-15', '2026-07-15', '2026-07-16'].map((day) => obligation(day));
  obligations.push(obligation('2026-01-01', 'done'));
  assert.deepEqual(states(agendaItems({ ...empty, obligations }, 'fr')), [
    ['obligation', 'overdue', '2026-06-14'], ['obligation', 'soon', '2026-06-15'], ['obligation', 'soon', '2026-07-15'],
    ['obligation', 'planned', '2026-07-16'],
  ]);
  assert.deepEqual(states(agendaItems({ ...empty, lead: 1, obligations: [obligation('2026-06-14')] }, 'fr')),
    [['obligation', 'overdue', '2026-06-14']]);
});

test('NC-01 — règles programmées, décisions non traitées et approbations dépassées', () => {
  const proposals = [
    proposal('scheduled', '2026-06-15'), proposal('scheduled', '2026-06-01'), proposal('scheduled', '2027-01-01'),
    proposal('submitted', '2026-09-01', '2026-06-01'), proposal('submitted', '2026-09-01', '2026-06-02'),
    proposal('approved', '2026-06-14'), proposal('applied', '2026-01-01'), proposal('cancelled', '2026-01-01'),
  ];
  assert.deepEqual(states(agendaItems({ ...empty, proposals }, 'ar')), [
    ['rule-due', 'overdue', '2026-06-01'], ['proposal-undecided', 'overdue', '2026-06-01'],
    ['proposal-lapsed', 'overdue', '2026-06-14'], ['proposal-undecided', 'action', '2026-06-02'],
    ['rule-due', 'action', '2026-06-15'], ['rule-scheduled', 'planned', '2027-01-01'],
  ]);
});

test('NC-02 — l’historique nomme chaque paramètre changé entre deux versions', () => {
  const before = recetteFramework('association');
  const after = structuredClone(before);
  after.organs[0]!.meetings.ordinaryNoticeDays += 1;
  const changes = frameworkChanges(before, after);
  assert.equal(changes.length, 1);
  assert.equal(changes[0]!.parameter, 'notice-ordinary-days');
  assert.deepEqual(frameworkChanges(before, before), []);
});
