'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { validateFixtures, gateFor, compare } = require('../tools/ner-org-eval');
const pilot = require('../tools/ner-org-fixtures.json');
const holdout = require('../tools/ner-org-holdout.json');

test('контрольный набор независим от корпуса, на котором выбрано правило', () => {
  assert.doesNotThrow(() => validateFixtures([...pilot, ...holdout]));
  assert.equal(new Set([...pilot, ...holdout].map(x => x.source)).size, pilot.length + holdout.length);
  assert.equal(holdout.length, 14);
  assert(holdout.some(x => x.annotations.some(a => a.manualReason)));
  assert(holdout.some(x => x.annotations.length === 0));
});

test('условие допуска запрещает любую неправильную предлагаемую замену', () => {
  const good = { exact: 3, missed: 1, clipped: 0, overextended: 0, shifted: 0, extra: 0, ambiguous: 0, manualProposed: 0 };
  assert.deepEqual(gateFor(good), { accepted: true, decision: 'admit' });
  assert.equal(gateFor({ ...good, exact: 0 }).accepted, false);
  for (const field of ['clipped', 'overextended', 'shifted', 'extra', 'ambiguous', 'manualProposed']) {
    assert.deepEqual(gateFor({ ...good, [field]: 1 }), { accepted: false, decision: 'keep-disabled' });
  }
});

test('контроль: даже формально подходящая цитата в шаблоне исключает допуск', () => {
  const example = holdout.find(x => x.id === 'holdout-negative-placeholder');
  const [{ mention }] = example.annotations;
  const annotation = { type: 'ORG', source: 'natasha', start: mention.start, end: mention.end };
  const report = compare([example], { [example.id]: [annotation] });
  assert.equal(report.totals.quotedOnly.manualProposed, 1);
  assert.equal(gateFor({ ...report.totals.quotedOnly, exact: 5 }).accepted, false);
});
