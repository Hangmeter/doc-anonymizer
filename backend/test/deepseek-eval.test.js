'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { execFileSync, spawnSync } = require('node:child_process');
const path = require('node:path');
const { run, compileFixtures } = require('../tools/deepseek-eval');

const cli = path.join(__dirname, '../tools/deepseek-eval.js');
const noNetwork = async () => assert.fail('Сетевой вызов не разрешён в этом тесте');

function reply(findings, finish_reason = 'stop') {
  return {
    ok: true,
    json: async () => ({
      choices: [{ finish_reason, message: { content: JSON.stringify({ findings }) } }],
    }),
  };
}

test('CLI перечисляет фиксированные ID и сравнивает локально без ключа и сети', async () => {
  const list = await run(['--list'], { fetchImpl: noNetwork });
  assert.deepEqual(list.fixtures.slice(0, 3), ['mixed', 'repeat', 'negative']);
  assert.equal(list.fixtures.length, 18);
  assert.equal(new Set(list.fixtures).size, 18);
  assert.equal(list.groups.contract.length, 15);
  assert.deepEqual(list.groups.probe, [
    'probe-email-unicode', 'probe-phone-typographic-dash', 'probe-inn-context',
  ]);
  const report = await run(['--local', 'mixed'], { fetchImpl: noNetwork, env: {} });
  assert.equal(report.group, 'contract');
  assert.equal(report.expected, 3);
  assert.equal(report.local.truePositive, 3);
  assert.equal(report.local.falsePositive, 0);
  assert.equal(report.local.falseNegative, 0);
  const output = execFileSync(process.execPath, [cli, '--local', 'negative'], {
    input: 'Текст из stdin игнорируется',
    encoding: 'utf8',
  });
  assert.equal(JSON.parse(output).expected, 0);
});

test('произвольный текст, пути, неизвестные режимы, лишние аргументы и отсутствие ключа не вызывают сеть', async () => {
  let calls = 0;
  const options = { fetchImpl: async () => { calls++; }, env: {} };
  for (const args of [[], ['mixed'], ['--live', '../../etc/file'], ['--live', 'my private text'],
    ['--live', 'mixed', '/tmp/source.txt'], ['--stdin', 'mixed'], ['--live', '-'], ['--live-contract'], ['--local-contract', 'mixed']]) {
    await assert.rejects(run(args, options), /Использование|Неизвестный ID/);
  }
  await assert.rejects(run(['--live', 'mixed'], options), /DEEPSEEK_API_KEY/);
  assert.equal(calls, 0);
  const rejected = spawnSync(process.execPath, [cli, '--live', 'PRIVATE_INPUT'], { encoding: 'utf8' });
  assert.equal(rejected.status, 1);
  assert.doesNotMatch(rejected.stderr, /PRIVATE_INPUT/);
});

test('live: ровно один запрос только с выбранной фикстурой; счёт включает пропуск, ошибку категории и дубли', async () => {
  let calls = 0;
  const report = await run(['--live', 'mixed'], {
    env: { DEEPSEEK_API_KEY: 'synthetic-test-token' },
    fetchImpl: async (url, request) => {
      calls++;
      assert.equal(url, 'https://api.deepseek.com/chat/completions');
      assert.equal(request.method, 'POST');
      assert.equal(request.redirect, 'error');
      assert.equal(request.headers.authorization, 'Bearer synthetic-test-token');
      const payload = JSON.parse(request.body);
      assert.equal(payload.model, 'deepseek-flash');
      assert.deepEqual(payload.thinking, { type: 'disabled' });
      assert.equal(payload.messages[1].content, '🚀 Почта: qa+lab@demo.test; телефон: +7 (900) 000-00-00; ИНН: 0012345673.');
      assert.equal(payload.tools, undefined);
      assert.doesNotMatch(request.body, /synthetic-test-token|"expected"/);
      return reply([
        { type: 'email', text: 'qa+lab@demo.test', occurrence: 1 },
        { type: 'inn', text: 'qa+lab@demo.test', occurrence: 1 }, // неверная категория
        { type: 'email', text: 'qa+lab@demo.test', occurrence: 1 }, // дубль
        { type: 'email', text: 'not-in-input@example.test', occurrence: 1 },
      ]);
    },
  });
  assert.equal(calls, 1);
  const { byType, unclassified, ...total } = report.deepseek;
  assert.deepEqual(total, {
    model: 'deepseek-flash', truePositive: 1, falsePositive: 3, falseNegative: 2, invalid: 2,
  });
  assert.equal(unclassified, 0);
  assert.deepEqual(byType.email, { truePositive: 1, falsePositive: 2, falseNegative: 0, invalid: 2 });
  assert.deepEqual(byType.phone, { truePositive: 0, falsePositive: 0, falseNegative: 1, invalid: 0 });
  assert.deepEqual(byType.inn, { truePositive: 0, falsePositive: 1, falseNegative: 1, invalid: 0 });
  assert.equal(report.local.truePositive, 3);
  assert.doesNotMatch(JSON.stringify(report), /qa\+lab|synthetic-test-token|not-in-input/);
});

test('повторяющееся значение считается по отдельным вхождениям', async () => {
  const report = await run(['--live', 'repeat'], {
    env: { DEEPSEEK_API_KEY: 'synthetic-test-token' },
    fetchImpl: async () => reply([{ type: 'email', text: 'robot@lab.test', occurrence: 2 }]),
  });
  assert.deepEqual(report.deepseek.byType.email, {
    truePositive: 1, falsePositive: 0, falseNegative: 1, invalid: 0,
  });
  assert.equal(report.local.truePositive, 2);
});

test('HTTP-сбои, ошибки транспорта, неполный и невалидный JSON не раскрывают ответ и не повторяются', async () => {
  const scenarios = [
    { response: async () => ({ ok: false, status: 429, json: async () => assert.fail() }), message: /HTTP 429/ },
    { response: async () => { throw new Error('FAKE_SECRET'); }, message: /истёк таймаут/ },
    { response: async () => reply([], 'length'), message: /неполный ответ/ },
    { response: async () => ({ ok: true, json: async () => ({
      choices: [{ finish_reason: 'stop', message: { content: 'FAKE_SECRET' } }],
    }) }), message: /формат JSON/ },
  ];
  for (const { response, message } of scenarios) {
    let calls = 0;
    await assert.rejects(run(['--live', 'mixed'], {
      env: { DEEPSEEK_API_KEY: 'FAKE_SECRET' },
      fetchImpl: async () => { calls++; return response(); },
    }), (error) => { assert.doesNotMatch(error.message, /FAKE_SECRET/); return message.test(error.message); });
    assert.equal(calls, 1);
  }
});

test('неверный диапазон даёт FP и FN; класс неизвестной находки не угадывается', async () => {
  const report = await run(['--live', 'email-utf16-repeat'], {
    env: { DEEPSEEK_API_KEY: 'synthetic-test-token' },
    fetchImpl: async () => reply([
      { type: 'email', text: 'robot@lab.test', occurrence: 2 },
      { type: 'email', text: '🚀 robot@lab.test', occurrence: 1 }, // неточные границы
      { type: 'email', text: '🚀'[0], occurrence: 1 }, // недопустимая граница UTF-16
      { type: 'unsupported', text: 'robot@lab.test', occurrence: 1 },
    ]),
  });
  assert.deepEqual(report.deepseek.byType.email, {
    truePositive: 1, falsePositive: 2, falseNegative: 1, invalid: 1,
  });
  assert.equal(report.deepseek.falsePositive, 3);
  assert.equal(report.deepseek.falseNegative, 1);
  assert.equal(report.deepseek.unclassified, 1);
});

test('итог только по контракту, а пограничные случаи сообщают совпадение целого фрагмента без оценки TP/FP/FN', async () => {
  const local = await run(['--local-contract'], { fetchImpl: noNetwork });
  assert.equal(local.group, 'contract');
  assert.equal(local.fixtures, 15);
  assert.equal(local.expected, 13);
  assert.equal(local.local.truePositive, 13);
  assert.equal(local.local.falsePositive, 0);
  assert.equal(local.local.falseNegative, 0);
  assert.deepEqual(Object.fromEntries(Object.entries(local.local.byType).map(([type, score]) => [type, score.truePositive])),
    { email: 6, phone: 4, inn: 3 });

  const unicode = await run(['--local', 'probe-email-unicode'], { fetchImpl: noNetwork });
  const dash = await run(['--local', 'probe-phone-typographic-dash'], { fetchImpl: noNetwork });
  const context = await run(['--local', 'probe-inn-context'], { fetchImpl: noNetwork });
  assert.equal(unicode.local.fullMatch, false);
  assert.equal(dash.local.fullMatch, false);
  assert.equal(context.group, 'probe');
  assert.equal(context.local.fullMatch, true);
  assert.ok([unicode, dash, context].every((report) => !Object.hasOwn(report.local, 'truePositive')));

  const live = await run(['--live', 'probe-email-unicode'], {
    env: { DEEPSEEK_API_KEY: 'synthetic-test-token' },
    fetchImpl: async () => reply([
      { type: 'email', text: 'почта@пример.рф', occurrence: 1 },
      { type: 'email', text: 'почта@пример.рф', occurrence: 1 },
    ]),
  });
  assert.deepEqual(live.deepseek, { model: 'deepseek-flash', fullMatch: true, otherFindings: 0, invalid: 1 });
  assert.doesNotMatch(JSON.stringify(live), /почта@пример/);
});

test('ошибки разметки отклоняются: дубли ID и диапазонов, отсутствующее вхождение, неверная группа', () => {
  const a = { type: 'email', text: 'robot@lab.test', occurrence: 1 };
  const base = { id: 'test', group: 'contract', source: '🚀 robot@lab.test', expected: [a] };
  assert.deepEqual(compileFixtures([base]).get('test').expected, [{ type: 'email', start: 3, end: 17 }]);
  for (const cases of [[base, base], [{ ...base, expected: [a, a] }],
    [{ ...base, expected: [{ ...a, occurrence: 2 }] }], [{ ...base, group: 'unknown' }],
    [{ ...base, expected: [{ ...a, text: '🚀'[0] }] }],
    [{ id: 'probe', group: 'probe', source: base.source, expected: [], target: a }]]) {
    assert.throws(() => compileFixtures(cases), /Повреждена разметка/);
  }
});
