'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { spawnSync } = require('node:child_process');
const fixtures = require('../tools/ner-pilot-fixtures.json');
const { validateFixtures, scoreFindings, scoreCorpus } = require('../tools/ner-pilot-eval.js');

test('разметка корпуса совпадает с текстом и различает повтор после эмодзи', () => {
  assert.doesNotThrow(() => validateFixtures(fixtures));
  const { expected } = fixtures.find(x => x.id === 'letter-utf16-repeat');
  assert.deepEqual(expected.map(({ start, end }) => [start, end]), [[7, 23], [25, 39], [65, 79]]);
  const ideal = scoreCorpus(fixtures, (source) => fixtures.find(x => x.source === source).expected);
  assert.equal(ideal.tp, 28);
  assert.equal(ideal.fp, 0);
  assert.equal(ideal.fn, 0);
  assert.equal(ideal.negativeFixtures, 3);
});

test('отклоняет неверные границы, текст эталона, типы и дубли в разметке', () => {
  const item = fixtures[4];
  const e = item.expected[0];
  for (const expected of [[{ ...e, start: 1 }], [{ ...e, text: 'не тот текст' }],
    [{ ...e, type: 'email' }], [{ ...e, end: item.source.length + 1 }], [e, e]]) {
    assert.throws(() => validateFixtures([{ ...item, expected }]), /разметке/);
  }
  assert.throws(() => validateFixtures([item, item]), /разметке/);
});

test('часть адреса не считается полным совпадением; LOC внутри адреса считается отдельно', () => {
  const { source, expected } = fixtures.find(x => x.id === 'contract-address');
  const [address, location] = expected;
  const r = scoreFindings(source, expected, [location, { ...address, end: address.end - 1 }]);
  assert.deepEqual(r.byType.LOC, { tp: 1, fp: 0, fn: 0, invalid: 0 });
  assert.deepEqual(r.byType.ADDRESS, { tp: 0, fp: 1, fn: 1, invalid: 0 });
});

test('неверный тип, дубль и разрезанный суррогат не увеличивают число совпадений', () => {
  const source = '🚀 имя';
  const person = { type: 'PER', start: 3, end: 6 };
  const r = scoreFindings(source, [person], [person, person, { ...person, type: 'ORG' },
    { type: 'PER', start: 1, end: 2 }, { ...person, type: 'toString' }]);
  assert.deepEqual(r.byType.PER, { tp: 1, fp: 2, fn: 0, invalid: 2 });
  assert.equal(r.byType.ORG.fp, 1);
  assert.deepEqual([r.tp, r.fp, r.fn, r.invalid, r.unclassified], [1, 4, 0, 3, 1]);
  assert.equal(scoreFindings(source, [], [person]).fp, 1);
});

test('CLI выдаёт две независимые сводки и не принимает произвольный текст', () => {
  const cli = require.resolve('../tools/ner-pilot-eval.js');
  const result = spawnSync(process.execPath, [cli], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  const data = JSON.parse(result.stdout);
  const { nerPilot, regexRegression } = data;
  assert.deepEqual([nerPilot.fixtures, nerPilot.tp, nerPilot.fp, nerPilot.fn], [12, 0, 0, 28]);
  assert.deepEqual([regexRegression.fixtures, regexRegression.expected,
    regexRegression.local.truePositive, regexRegression.local.falsePositive,
    regexRegression.local.falseNegative, regexRegression.local.invalid], [15, 13, 13, 0, 0, 0]);
  for (const entry of nerPilot.cases) {
    assert.equal(Object.hasOwn(entry, 'source'), false);
    if (!entry.expected) assert.equal(entry.fp, 0);
  }
  const rejected = spawnSync(process.execPath, [cli, '--live', 'текст'], { encoding: 'utf8' });
  assert.equal(rejected.status, 1);
  assert.equal(rejected.stdout, '');
});
