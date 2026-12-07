'use strict';

const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { normalizeFindings } = require('../ner-pilot');
const fixtures = require('./ner-org-fixtures.json');
const holdout = require('./ner-org-holdout.json');

const metrics = () => ({
  exact: 0, missed: 0, clipped: 0, overextended: 0, shifted: 0,
  extra: 0, ambiguous: 0, manualProposed: 0, manualWithProposal: 0,
});
const overlap = (a, b) => Math.max(0, Math.min(a.end, b.end) - Math.max(a.start, b.start));
const equal = (a, b) => a.start === b.start && a.end === b.end;
const encloses = (a, b) => a.start <= b.start && a.end >= b.end;

function validateFixtures(entries) {
  const ids = new Set();
  for (const { id, source, annotations } of entries) {
    if (!id || ids.has(id) || typeof source !== 'string' || !source.trim() || !Array.isArray(annotations)) {
      throw new Error('Неверный фрагмент корпуса ORG');
    }
    ids.add(id);
    const boundaries = new Set([0]);
    let offset = 0;
    for (const char of source) {
      offset += char.length;
      boundaries.add(offset);
    }
    const valid = range => range && boundaries.has(range.start) && boundaries.has(range.end) &&
      range.start < range.end && source.slice(range.start, range.end) === range.text;
    for (const { mention, replacement, manualReason } of annotations) {
      if (!valid(mention) || (replacement
        ? !valid(replacement) || !encloses(mention, replacement) || manualReason !== undefined
        : typeof manualReason !== 'string' || !manualReason.trim())) {
        throw new Error('Неверная разметка UTF-16: ' + id);
      }
    }
    const ranges = annotations.map(a => a.mention).sort((a, b) => a.start - b.start);
    if (ranges.some((range, index) => index > 0 && ranges[index - 1].end > range.start)) {
      throw new Error('Неоднозначная разметка упоминаний: ' + id);
    }
  }
}

function compareRange(hit, target) {
  if (equal(hit, target)) return 'exact';
  if (encloses(hit, target)) return 'overextended';
  if (encloses(target, hit)) return 'clipped';
  return 'shifted';
}

function score(annotations, findings, targetField) {
  const count = metrics();
  const hits = annotations.map(() => []);
  const manualSeen = new Set();

  // Привязка по позиции: одинаковые строки в разных местах не взаимозаменяемы.
  for (const finding of findings) {
    const relevant = annotations.map((a, i) => overlap(a.mention, finding) > 0 ? i : -1)
      .filter(index => index !== -1);
    const manual = relevant.filter(index => !annotations[index].replacement);
    if (manual.length) {
      count.manualProposed++;
      for (const index of manual) manualSeen.add(index);
    } else if (relevant.length > 1) count.ambiguous++;
    else if (relevant.length === 0) count.extra++;
    else hits[relevant[0]].push(finding);
  }

  count.manualWithProposal = manualSeen.size;
  for (const [index, annotation] of annotations.entries()) {
    if (!annotation.replacement) continue;
    const target = annotation[targetField];
    const candidates = hits[index];
    if (!candidates.length) {
      count.missed++;
      continue;
    }
    candidates.sort((a, b) => Number(equal(b, target)) - Number(equal(a, target)) ||
      overlap(b, target) - overlap(a, target) || (a.end - a.start) - (b.end - b.start));
    count[compareRange(candidates[0], target)]++;
    count.extra += candidates.length - 1;
  }
  return count;
}

function projectQuoted(source, { start, end, ...metadata }) {
  // Это не поиск по документу: не идём дальше одного смежного символа от ответа Natasha.
  const hit = source.slice(start, end);
  const prefix = hit.match(/^(?:ООО|АО|ПАО|НКО|АНО)[ \t]+«/u)?.[0];
  if (!prefix) return null;
  const includesClose = hit.endsWith('»');
  if (!includesClose && source[end] !== '»') return null;
  const nameStart = start + prefix.length;
  const nameEnd = includesClose ? end - 1 : end;
  const name = source.slice(nameStart, nameEnd);
  // Допускаем сбалансированные „…“ внутри «…», но не ищем их конец в соседней фразе.
  if (!name || name !== name.trim() || !/^(?:[^«»„“\r\n]|„[^«»„“\r\n]+“)+$/u.test(name)) return null;
  return { ...metadata, start: nameStart, end: nameEnd };
}

function compare(entries, byId) {
  validateFixtures(entries);
  const totals = { rawMention: metrics(), rawReplacement: metrics(), quotedOnly: metrics() };
  const cases = entries.map(({ id, source, annotations }) => {
    const findings = normalizeFindings(source, { offsetUnit: 'unicode-code-point', findings: byId[id] },
      new Set(['ORG']));
    const quoted = findings.map(hit => projectQuoted(source, hit)).filter(Boolean);
    const stages = {
      rawMention: score(annotations, findings, 'mention'),
      rawReplacement: score(annotations, findings, 'replacement'),
      quotedOnly: score(annotations, quoted, 'replacement'),
    };
    for (const [stage, counts] of Object.entries(stages)) {
      for (const [metric, value] of Object.entries(counts)) totals[stage][metric] += value;
    }
    return { id, ...stages, rawFindings: findings, quotedFindings: quoted };
  });
  const annotations = entries.flatMap(item => item.annotations);
  return {
    fixtures: entries.length,
    targets: annotations.filter(a => a.replacement).length,
    manual: annotations.filter(a => !a.replacement).length,
    totals,
    cases,
  };
}

function gateFor({ exact, clipped, overextended, shifted, extra, ambiguous, manualProposed }) {
  const accepted = exact > 0 && [clipped, overextended, shifted, extra, ambiguous, manualProposed]
    .every(count => count === 0);
  return { accepted, decision: accepted ? 'admit' : 'keep-disabled' };
}

function run() {
  const args = process.argv.slice(2);
  const control = args.length === 1 && args[0] === '--holdout';
  if (args.length && !control) throw new Error('Разрешён только параметр --holdout.');
  const worker = spawnSync(process.env.PYTHON || 'python3',
    [path.resolve(__dirname, '../../ner-service/org_eval.py'), ...args], {
      encoding: 'utf8', timeout: 120_000, env: { ...process.env, OPENBLAS_NUM_THREADS: '1' },
    });
  if (worker.status !== 0) throw new Error('Не удалось запустить Natasha. Проверь Python и зависимости.');
  const report = compare(control ? holdout : fixtures, JSON.parse(worker.stdout));
  if (!control) return report;
  return { ...report, gate: gateFor(report.totals.quotedOnly) };
}

if (require.main === module) {
  try {
    const report = run();
    console.log(JSON.stringify(report, null, 2));
    if (report.gate && !report.gate.accepted) process.exitCode = 1;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { validateFixtures, score, projectQuoted, compare, gateFor };
