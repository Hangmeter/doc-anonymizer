'use strict';

const { spawnSync } = require('node:child_process');
const path = require('node:path');
const fixtures = require('./ner-pilot-fixtures.json');
const { scoreCorpus } = require('./ner-pilot-eval');
const { normalizeFindings } = require('../ner-pilot');

async function run() {
  const child = spawnSync(process.env.PYTHON || 'python3',
    [path.resolve(__dirname, '../../ner-service/benchmark.py')], {
      encoding: 'utf8', timeout: 120_000, env: { ...process.env, OPENBLAS_NUM_THREADS: '1' },
    });
  if (child.status !== 0) throw new Error('BENCHMARK_FAILED');
  const { byId, ...performance } = JSON.parse(child.stdout);
  const { detectCandidates } = await import('../public/detector.mjs');
  const ids = new Map(fixtures.map(({ id, source }) => [source, id]));
  const stages = (source, includeAddress) => [
    ...detectCandidates(source),
    ...normalizeFindings(source, { offsetUnit: 'unicode-code-point', findings: byId[ids.get(source)] })
      .filter(hit => includeAddress || hit.source === 'natasha'),
  ];
  const summarize = ({ cases: _cases, ...counts }) => counts;
  return {
    regex: summarize(scoreCorpus(fixtures, detectCandidates)),
    regexNatasha: summarize(scoreCorpus(fixtures, source => stages(source, false))),
    regexNatashaYargy: summarize(scoreCorpus(fixtures, source => stages(source, true))),
    performance,
  };
}

if (process.argv.length !== 2) {
  console.error('Использование: node backend/tools/ner-pilot-compare.js');
  process.exitCode = 1;
} else {
  run().then(report => console.log(JSON.stringify(report, null, 2))).catch(() => {
    console.error('Не удалось выполнить прогон. Проверь Python и зависимости ner-service.');
    process.exitCode = 1;
  });
}
