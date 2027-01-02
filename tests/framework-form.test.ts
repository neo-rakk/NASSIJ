import assert from 'node:assert/strict';
import { test } from 'node:test';
import { frameworkFormPage, frameworkFromForm } from '../apps/nassij/src/operator/framework-form.ts';

const typed = (): Record<string, string> => {
  const values: Record<string, string> = {
    nature: 'association', statutes: 'Statuts fictifs saisis', law: 'Loi 12-06', bureau_fn1_fr: 'Président',
    bureau_fn1_ar: 'الرئيس', bureau_fn1_way: 'election', bureau_fn1_seats: '1', bureau_fn1_term: '48',
    'bureau_fn1_governance-manage': 'yes', section_fn1_fr: '',
    duty1_fr: 'Déclarer le changement', duty1_ar: 'التصريح بالتغيير', duty1_trigger: 'office.changed',
    duty1_organ: 'bureau', duty1_delay: '30', duty1_who: 'bureau:1', duty1_evidence: 'Accusé de réception',
    duty1_article: '18',
  };
  for (const key of ['ag', 'bureau']) {
    Object.assign(values, { [key + '_fr']: key, [key + '_ar']: 'جهاز', [key + '_article']: '9', [key + '_ordinary']: '15',
      [key + '_extraordinary']: '8', [key + '_num']: '1', [key + '_den']: '2', [key + '_majority']: 'votes-cast',
      [key + '_proxies']: '0' });
  }
  return values;
};

test('référentiel saisi : codes tirés des intitulés, droits cochés seulement, textes non qualifiés', () => {
  const rules = frameworkFromForm(typed())!;
  assert.deepEqual(rules.organs.map((organ) => organ.code), ['ag', 'bureau']);
  const president = rules.organs[1]!.functions[0]!;
  assert.equal(president.code, 'president');
  assert.deepEqual(president.permissions, [{ permission: 'governance.manage', scope: 'organisation' }]);
  assert.deepEqual(rules.organs[0]!.meetings.chair, { organ: 'bureau', function: 'president' });
  assert.deepEqual(rules.obligations[0]!.responsible, { organ: 'bureau', function: 'president' });
  assert.equal(rules.organs[0]!.meetings.secondCall, undefined);
  assert.ok(rules.sources.every((source) => source.verification === 'unqualified'));
});

test('référentiel saisi : une valeur manquante n’est jamais complétée', () => {
  for (const name of ['bureau_num', 'bureau_fn1_term', 'bureau_article', 'statutes']) {
    assert.equal(frameworkFromForm({ ...typed(), [name]: '' }), undefined, name);
  }
});

test('référentiel saisi : le formulaire vide ne propose aucune valeur et sort en arabe de droite à gauche', () => {
  const blank = frameworkFormPage('ar', true, []);
  assert.match(blank, /dir="rtl"/);
  assert.doesNotMatch(blank, /type="(number|text)"[^>]*value="[^"]+"|checked|selected|type="file"/);
});
