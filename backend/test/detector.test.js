'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const cases = require('./fixtures/detector-cases.json');

for (const { id, source, expected } of cases) {
  test('детектор: ' + id, async () => {
    const { detectCandidates } = await import('../public/detector.mjs');
    let cursor = 0;
    const ranges = expected.map(([type, value]) => {
      const start = source.indexOf(value, cursor);
      assert.notEqual(start, -1);
      cursor = start + value.length;
      return { type, start, end: cursor, expected: value };
    });
    assert.deepEqual(detectCandidates(source), ranges);
    assert.deepEqual(detectCandidates(source), ranges);
  });
}

test('найденные диапазоны сами по себе не меняют копию и не сбрасывают решение при повторном поиске', async () => {
  const { detectCandidates } = await import('../public/detector.mjs');
  const { createReview } = await import('../public/review-state.mjs');
  const source = '🚀 Почта: qa+lab@demo.test. ИНН: 0012345673.';
  const review = createReview();
  review.reset(source);

  const addCandidates = () => detectCandidates(source).filter(({ start, end }) => !review.hasRange(start, end))
    .map(({ start, end }) => review.add(start, end, '[СКРЫТО]'));
  assert.deepEqual(addCandidates(), [0, 1]);
  assert.equal(review.preview().output, null);
  assert.equal(review.approve(source), false);
  assert.equal(review.exportText(source), null);

  review.setDecision(0, 'accepted');
  assert.equal(review.approve(source), false);
  review.setDecision(1, 'rejected');
  assert.equal(review.approve(source), true);
  const expected = '🚀 Почта: [СКРЫТО]. ИНН: 0012345673.';
  assert.equal(review.exportText(source), expected);
  assert.deepEqual(addCandidates(), []);
  assert.equal(review.exportText(source), expected);

  review.reset(source + ' Вымышленное примечание.');
  assert.equal(review.hasRange(0, source.length), false);
  assert.deepEqual(addCandidates(), [0, 1]);
  assert.equal(review.exportText(source), null);
});
