'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const fixtures = require('./fixtures/documents.json');

function ruleAt(start, expected, replacement) {
  return { start, end: start + expected.length, expected, replacement };
}

test('несколько замен: порядок правил неважен, исходник и правила не меняются', async () => {
  const { applyReplacements } = await import('../public/replacements.mjs');
  const source = 'Аня и Ян';
  const first = Object.freeze(ruleAt(0, 'Аня', '[А]'));
  const second = Object.freeze(ruleAt(6, 'Ян', '[Б]'));
  const rules = Object.freeze([second, first]);
  assert.equal(applyReplacements(source, rules), '[А] и [Б]');
  assert.equal(applyReplacements(source, [first, second]), '[А] и [Б]');
  assert.deepEqual(rules, [second, first]);
  assert.equal(source, 'Аня и Ян');
});

test('заменяется только указанный диапазон, а не совпадение внутри другого слова', async () => {
  const { applyReplacements } = await import('../public/replacements.mjs');
  assert.equal(applyReplacements('Мир: мир, мирный, мир.', [
    ruleAt(5, 'мир', 'X'),
    ruleAt(18, 'мир', 'Y'),
  ]), 'Мир: X, мирный, Y.');
});

test('смежные диапазоны разрешены; замены буквальны, повторного поиска нет', async () => {
  const { applyReplacements } = await import('../public/replacements.mjs');
  assert.equal(applyReplacements('АБВ', [
    ruleAt(0, 'А', 'Б'),
    ruleAt(1, 'Б', '$&'),
    ruleAt(2, 'В', ''),
  ]), 'Б$&');
});

test('UTF-16: целый эмодзи и диапазон после него допустимы, половина суррогатной пары — нет', async () => {
  const { applyReplacements, ReplacementError } = await import('../public/replacements.mjs');
  const source = '🚀Ира';
  assert.equal(applyReplacements(source, [
    ruleAt(0, '🚀', '*'), ruleAt(2, 'Ира', '[ИМЯ]'),
  ]), '*[ИМЯ]');
  assert.throws(() => applyReplacements(source, [
    ruleAt(0, source.slice(0, 1), 'X'),
  ]), { name: ReplacementError.name, code: 'INVALID_RANGE', ruleIndex: 0 });
  assert.throws(() => applyReplacements(source, [
    ruleAt(1, source.slice(1, 2), 'X'),
  ]), { name: ReplacementError.name, code: 'INVALID_RANGE', ruleIndex: 0 });
});

test('недействительные данные: типы, дробные, пустые и выходящие за строку диапазоны', async () => {
  const { applyReplacements } = await import('../public/replacements.mjs');
  assert.throws(() => applyReplacements(null, []), { code: 'INVALID_SOURCE' });
  assert.throws(() => applyReplacements('АБВ', {}), { code: 'INVALID_RULES' });
  assert.throws(() => applyReplacements('АБВ', [null]), { code: 'INVALID_RULE', ruleIndex: 0 });
  assert.throws(() => applyReplacements('АБВ', [ruleAt(0, 'А', null)]),
    { code: 'INVALID_RULE', ruleIndex: 0 });
  assert.throws(() => applyReplacements('АБВ', Array(1)),
    { code: 'INVALID_RULE', ruleIndex: 0 });
  for (const [start, end] of [[-1, 1], [0.5, 2], [1, 1], [2, 1], [0, 4], [0, Infinity]]) {
    assert.throws(() => applyReplacements('АБВ', [{ start, end, expected: 'А', replacement: 'X' }]),
      { code: 'INVALID_RANGE', ruleIndex: 0 });
  }
});

test('устаревший текст, пересечения и дубли отклоняются без раскрытия исходника', async () => {
  const { applyReplacements } = await import('../public/replacements.mjs');
  const source = 'АБВГ';
  const stale = ruleAt(1, 'Не', '1');
  assert.throws(() => applyReplacements(source, [ruleAt(0, 'А', 'X'), stale]),
    { code: 'STALE_RANGE', ruleIndex: 1, message: 'STALE_RANGE' });
  assert.throws(() => applyReplacements(source, [ruleAt(1, 'БВ', 'X'), ruleAt(0, 'АБ', 'Y')]),
    { code: 'OVERLAP', ruleIndex: 0 });
  for (const second of [ruleAt(0, 'АБВ', 'Y'), ruleAt(1, 'Б', 'Y')]) {
    assert.throws(() => applyReplacements(source, [ruleAt(0, 'АБВ', 'X'), second]),
      { code: 'OVERLAP', ruleIndex: 1 });
  }
});

test('синтетические примеры дают ожидаемые копии, включая повтор одного значения и пустой набор', async () => {
  const { applyReplacements } = await import('../public/replacements.mjs');
  for (const { id, source, expectedFindings, expectedOutput } of fixtures) {
    const rules = expectedFindings.flatMap(({ value, replacement, count }) => {
      const found = [];
      // Преобразуем ручную разметку фикстур в диапазоны только в тесте.
      for (let at = source.indexOf(value); at !== -1; at = source.indexOf(value, at + value.length)) {
        found.push(ruleAt(at, value, replacement));
      }
      assert.equal(found.length, count, id);
      return found;
    });
    assert.equal(applyReplacements(source, rules), expectedOutput, id);
  }
  assert.equal(applyReplacements('', []), '');
});
