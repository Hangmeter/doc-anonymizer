'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fixtures = require('../tools/ner-org-fixtures.json');
const { validateFixtures, score, projectQuoted, compare } = require('../tools/ner-org-eval');

const fixture = id => fixtures.find(item => item.id === id);
const asCodePoints = (text, { start, end }) => ({
  start: [...text.slice(0, start)].length, end: [...text.slice(0, end)].length,
  type: 'ORG', source: 'natasha',
});

test('корпус ORG размечен до прогона, включая пробелы, UTF-16 и ручные случаи', () => {
  assert.equal(fixtures.length, 13);
  assert.doesNotThrow(() => validateFixtures(fixtures));
  const repeated = structuredClone(fixture('letter-repeat-utf16'));
  repeated.annotations[0].mention = { start: 1, end: 3, text: repeated.source.slice(1, 3) };
  assert.throws(() => validateFixtures([repeated]), /UTF-16/);
  const nested = structuredClone(fixture('contract-nested'));
  nested.annotations[0].manualReason = 'Не допускаются одновременно оба решения';
  assert.throws(() => validateFixtures([nested]), /UTF-16/);
});

test('счётчик различает пропуск второго вхождения и лишнее совпадение вне упоминания', () => {
  const { source, annotations } = fixture('letter-repeat-utf16');
  const [first] = annotations;
  const result = compare([{ id: 'repeat', source, annotations }], {
    repeat: [asCodePoints(source, first.replacement), asCodePoints(source, { start: source.length - 4, end: source.length - 1 })],
  });
  assert.equal(result.totals.rawReplacement.exact, 1);
  assert.equal(result.totals.rawReplacement.missed, 1);
  assert.equal(result.totals.rawReplacement.extra, 1);
  assert.equal(result.totals.rawMention.clipped, 1);
  assert.deepEqual(result.cases[0].rawFindings[0], {
    type: 'ORG', start: first.replacement.start, end: first.replacement.end, source: 'natasha',
  });
});

test('ошибки границ, неоднозначное пересечение и предложение ручной замены отмечаются отдельно', () => {
  const { annotations: [a] } = fixture('contract-basic');
  const { start, end } = a.replacement;
  assert.equal(score([a], [{ start, end: end - 1 }], 'replacement').clipped, 1);
  assert.equal(score([a], [a.mention], 'replacement').overextended, 1);
  assert.equal(score([a], [{ start: start - 1, end: end - 1 }], 'replacement').shifted, 1);
  const { annotations } = fixture('contract-basic');
  const broad = { start: annotations[0].mention.start, end: annotations[1].mention.end };
  const combined = score(annotations, [broad], 'replacement');
  assert.equal(combined.ambiguous, 1);
  assert.equal(combined.missed, 2);
  const manual = fixture('contract-unclosed').annotations[0];
  const counted = score([manual], [manual.mention], 'replacement');
  assert.equal(counted.manualProposed, 1);
  assert.equal(counted.manualWithProposal, 1);
  assert.equal(counted.exact + counted.missed + counted.extra, 0);
});

test('узкое правило сохраняет внешнюю пару, филиал и конкретное вхождение', () => {
  for (const id of ['contract-nested', 'minutes-branch', 'letter-repeat-utf16']) {
    const { source, annotations } = fixture(id);
    for (const { mention, replacement } of annotations) {
      const start = id === 'minutes-branch' ? source.indexOf('АО', mention.start) : mention.start;
      for (const end of [mention.end, mention.end - 1]) {
        const projected = projectQuoted(source, { start, end });
        assert.deepEqual(projected, { start: replacement.start, end: replacement.end });
        assert.equal(source.slice(0, projected.start) + '[ОРГ]' + source.slice(projected.end),
          source.slice(0, replacement.start) + '[ОРГ]' + source.slice(replacement.end));
      }
    }
  }
});

test('правило не угадывает незакрытую пару, не тянется к следующей реплике и не склеивает два имени', () => {
  for (const id of ['contract-unclosed', 'letter-broken-nesting', 'letter-unquoted', 'letter-straight-quotes']) {
    const { source, annotations: [a] } = fixture(id);
    assert.equal(projectQuoted(source, a.mention), null);
  }
  const { source, annotations: [a, b] } = fixture('contract-basic');
  assert.equal(projectQuoted(source, { start: a.mention.start, end: b.mention.end }), null);
  assert.equal(projectQuoted(source, { start: a.mention.start, end: a.mention.end - 2 }), null);
});
