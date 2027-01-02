import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activityCommand } from '../apps/nassij/src/activities/form.ts';

test('campagne : questions et pièces saisies ligne par ligne, codes internes tirés du rang', () => {
  const command = activityCommand({ action: 'offer.create', question_fr_2: 'École', question_ar_2: 'المدرسة',
    question_type_2: 'text', question_required_2: 'yes', question_fr_1: '', question_ar_1: '', question_type_1: 'date',
    piece_fr_1: 'Certificat', piece_ar_1: 'شهادة', piece_category_1: 'medical' });
  assert.deepEqual(command.fields, [{ code: 'question-2', fr: 'École', ar: 'المدرسة', type: 'text', required: true }]);
  assert.deepEqual(command.documents, [{ code: 'piece-1', fr: 'Certificat', ar: 'شهادة', category: 'medical', required: false }]);
  assert.deepEqual(Object.keys(activityCommand({ action: 'offer.create', question_type_1: 'text' })), ['action']);
});
