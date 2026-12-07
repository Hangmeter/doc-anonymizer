'use strict';

const fixtures = require('./ner-pilot-fixtures.json');
const { run: runLegacyEval } = require('./deepseek-eval.js');

const ENTITY_TYPES = ['PER', 'ORG', 'LOC', 'ADDRESS'];
const REGEX_TYPES = ['email', 'phone', 'inn'];
const GENRES = ['contract', 'letter', 'minutes'];
const keyOf = ({ type, start, end }) => type + ':' + start + ':' + end;
const emptyCounts = () => ({ tp: 0, fp: 0, fn: 0, invalid: 0 });

function atCodePointBoundary(text, offset) {
  const previous = text.charCodeAt(offset - 1);
  const next = text.charCodeAt(offset);
  return !(previous >= 0xd800 && previous <= 0xdbff && next >= 0xdc00 && next <= 0xdfff);
}

function validRange(source, item) {
  return item && Number.isSafeInteger(item.start) && Number.isSafeInteger(item.end) &&
    item.start >= 0 && item.start < item.end && item.end <= source.length &&
    atCodePointBoundary(source, item.start) && atCodePointBoundary(source, item.end);
}

function validateFixtures(entries) {
  const fail = () => { throw new Error('Ошибка в разметке корпуса пилота.'); };
  if (!Array.isArray(entries) || entries.length === 0) fail();
  const ids = new Set();
  for (const item of entries) {
    if (!item || typeof item.id !== 'string' || !/^[a-z][a-z0-9-]*$/.test(item.id) ||
        ids.has(item.id) || !GENRES.includes(item.genre) ||
        typeof item.source !== 'string' || !item.source.trim() || !Array.isArray(item.expected)) fail();
    ids.add(item.id);
    const seen = new Set();
    for (const annotation of item.expected) {
      if (!validRange(item.source, annotation) || !ENTITY_TYPES.includes(annotation.type) ||
          item.source.slice(annotation.start, annotation.end) !== annotation.text) fail();
      const key = keyOf(annotation);
      if (seen.has(key)) fail();
      seen.add(key);
    }
  }
}

function emptyScore() {
  return {
    ...emptyCounts(),
    unclassified: 0,
    byType: Object.fromEntries([...ENTITY_TYPES, ...REGEX_TYPES].map(type => [type, emptyCounts()])),
  };
}

function scoreFindings(source, expected, findings) {
  const reference = new Map(expected.map(item => [keyOf(item), item.type]));
  const seen = new Set();
  const score = emptyScore();

  function count(metric, type) {
    score[metric]++;
    if (Object.hasOwn(score.byType, type)) score.byType[type][metric]++;
  }

  // Каждый эталон засчитывается один раз и только при совпадении типа и обеих границ.
  for (const finding of findings) {
    const type = finding?.type;
    const known = typeof type === 'string' && Object.hasOwn(score.byType, type);
    const key = known && validRange(source, finding) ? keyOf(finding) : null;
    if (!key || seen.has(key)) {
      if (!known) score.unclassified++;
      count('invalid', known ? type : null);
      count('fp', known ? type : null);
      continue;
    }
    seen.add(key);
    if (reference.delete(key)) count('tp', type);
    else count('fp', type);
  }
  for (const type of reference.values()) count('fn', type);
  return score;
}

function scoreCorpus(entries, detect) {
  validateFixtures(entries);
  const total = emptyScore();
  const metrics = Object.keys(emptyCounts());
  const cases = entries.map(({ id, genre, source, expected }) => {
    const score = scoreFindings(source, expected, detect(source));
    for (const key of [...metrics, 'unclassified']) total[key] += score[key];
    for (const [type, counts] of Object.entries(score.byType)) {
      for (const key of metrics) total.byType[type][key] += counts[key];
    }
    return { id, genre, expected: expected.length, ...score };
  });
  return { fixtures: cases.length, expected: cases.reduce((sum, item) => sum + item.expected, 0),
    negativeFixtures: cases.filter(item => item.expected === 0).length, ...total, cases };
}

async function run() {
  const { detectCandidates } = await import('../public/detector.mjs');
  return {
    detector: 'regex',
    nerPilot: scoreCorpus(fixtures, detectCandidates),
    // Повторно используем существующий офлайн-прогон; live и пробы сюда не входят.
    regexRegression: await runLegacyEval(['--local-contract']),
  };
}

if (require.main === module) {
  if (process.argv.length !== 2) {
    console.error('Использование: node backend/tools/ner-pilot-eval.js');
    process.exitCode = 1;
  } else {
    run().then(report => console.log(JSON.stringify(report, null, 2))).catch(() => {
      console.error('Не удалось сформировать отчёт пилота. Проверь файлы корпуса.');
      process.exitCode = 1;
    });
  }
}

module.exports = { run, validateFixtures, scoreFindings, scoreCorpus };
