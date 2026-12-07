'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const fixtures = require('./fixtures/documents.json');

async function setup(source) {
  const { createReview } = await import('../public/review-state.mjs');
  const review = createReview();
  review.reset(source);
  return review;
}

function add(review, source, value, replacement, decision, from = 0) {
  const start = source.indexOf(value, from);
  const index = review.add(start, start + value.length);
  review.setReplacement(index, replacement);
  review.setDecision(index, decision);
  return index;
}

test('экспортирует только подтверждённую копию; отклонённое правило не применяется', async () => {
  const source = '🚀 Автор: Ника Выдумкина\nМетка: <strong>пример</strong>';
  const review = await setup(source);
  add(review, source, 'Ника Выдумкина', '[ИМЯ]', 'accepted');
  add(review, source, '<strong>пример</strong>', 'ЗАМЕНИТЬ', 'pending');
  const output = '🚀 Автор: [ИМЯ]\nМетка: <strong>пример</strong>';
  assert.equal(review.preview().output, output);
  assert.equal(review.approve(source), false);
  assert.equal(review.exportText(source), null);

  review.setDecision(1, 'rejected');
  assert.equal(review.approve(source), true);
  assert.equal(review.exportText(source), output);
  assert.equal(review.exportText('изменился исходник'), null);
});

test('правка текста замены, решения и добавление кандидата сбрасывают подтверждение', async () => {
  const source = 'Имя: Ника, метка: 🚀';
  const review = await setup(source);
  const index = add(review, source, 'Ника', '[ИМЯ]', 'accepted');
  assert.equal(review.approve(source), true);
  review.setReplacement(index, '[АВТОР]');
  assert.equal(review.exportText(source), null);
  assert.equal(review.approve(source), false);
  review.setDecision(index, 'accepted');
  assert.equal(review.approve(source), true);
  assert.equal(review.exportText(source), 'Имя: [АВТОР], метка: 🚀');
  review.setDecision(index, 'rejected');
  assert.equal(review.exportText(source), null);
  assert.equal(review.approve(source), false);
  review.setDecision(index, 'accepted');
  assert.equal(review.approve(source), true);
  review.add(source.indexOf('🚀'), source.length);
  assert.equal(review.exportText(source), null);
  assert.equal(review.preview().canApprove, false);
});

test('новый снимок сбрасывает правила и подтверждение, даже если фрагмент остался тем же', async () => {
  const review = await setup('Ника: 1');
  add(review, 'Ника: 1', 'Ника', '[ИМЯ]', 'accepted');
  assert.equal(review.approve('Ника: 1'), true);
  review.reset('Ника: 2');
  assert.equal(review.preview().output, null);
  assert.equal(review.approve('Ника: 2'), false);
  assert.equal(review.exportText('Ника: 1'), null);
  assert.equal(review.exportText('Ника: 2'), null);
});

test('неизменённая копия и пересечения не подтверждаются; осознанное полное удаление допускается', async () => {
  const source = '🚀Ника';
  const review = await setup(source);
  assert.throws(() => review.add(0, 1), { code: 'INVALID_RANGE' });
  const a = add(review, source, source, source, 'accepted');
  assert.equal(review.approve(source), false);
  const b = add(review, source, 'Ника', 'X', 'accepted');
  assert.equal(review.preview().error, 'OVERLAP');
  assert.equal(review.approve(source), false);
  review.setDecision(b, 'rejected');
  review.setReplacement(a, '');
  review.setDecision(a, 'accepted');
  assert.equal(review.approve(source), true);
  assert.equal(review.exportText(source), '');
});

test('экспорт совпадает с UTF-8 копией для синтетического текста с двумя вхождениями', async () => {
  const { source, expectedOutput, expectedFindings: [finding] } = fixtures[0];
  const review = await setup(source);
  const first = source.indexOf(finding.value);
  add(review, source, finding.value, finding.replacement, 'accepted');
  add(review, source, finding.value, finding.replacement, 'accepted', first + finding.value.length);
  assert.equal(review.preview().output, expectedOutput);
  assert.equal(review.approve(source), true);
  assert.deepEqual(Buffer.from(review.exportText(source), 'utf8'), Buffer.from(expectedOutput, 'utf8'));
});

test('подсветка связывает исходные и выходные диапазоны по UTF-16, в том числе при удалении', async () => {
  const source = '🚀 робот\nробот\nX tail';
  const review = await setup(source);
  add(review, source, 'X', '', 'accepted');
  add(review, source, 'робот', '<b>🚲</b>', 'accepted', 9);
  const pending = add(review, source, '🚀', 'Б', 'pending');
  const changed = review.preview();
  assert.equal(changed.output, '🚀 робот\n<b>🚲</b>\n tail');
  assert.equal(changed.canApprove, false);
  assert.deepEqual(changed.highlights, [
    { start: 9, end: 14, outputStart: 9, outputEnd: 18 },
    { start: 15, end: 16, outputStart: 19, outputEnd: 19 },
  ]);
  review.setDecision(pending, 'accepted');
  assert.deepEqual(review.preview().highlights.map((r) => r.outputStart), [0, 8, 18]);
  review.setReplacement(pending, 'новый');
  assert.deepEqual(review.preview().highlights, changed.highlights);
  review.reset(source);
  assert.deepEqual(review.preview().highlights, []);
});

test('при конфликте нет ни частичной копии, ни подсветки', async () => {
  const source = 'группа ABC';
  const review = await setup(source);
  add(review, source, 'ABC', 'X', 'accepted');
  const overlap = add(review, source, 'AB', 'Y', 'accepted');
  assert.deepEqual(review.preview(), { output: null, highlights: [], error: 'OVERLAP', canApprove: false });
  review.setDecision(overlap, 'rejected');
  assert.equal(review.preview().highlights.length, 1);
  assert.equal(review.preview().output, 'группа X');
});
