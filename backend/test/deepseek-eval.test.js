'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { execFileSync, spawnSync } = require('node:child_process');
const path = require('node:path');
const { run } = require('../tools/deepseek-eval');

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
  assert.deepEqual(await run(['--list'], { fetchImpl: noNetwork }), { fixtures: ['mixed', 'repeat', 'negative'] });
  const report = await run(['--local', 'mixed'], { fetchImpl: noNetwork, env: {} });
  assert.deepEqual(report, { fixture: 'mixed', expected: 3,
    local: { truePositive: 3, falsePositive: 0, falseNegative: 0, invalid: 0 } });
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
    ['--live', 'mixed', '/tmp/source.txt'], ['--stdin', 'mixed'], ['--live', '-']]) {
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
  assert.deepEqual(report.deepseek, {
    model: 'deepseek-flash', truePositive: 1, falsePositive: 3, falseNegative: 2, invalid: 2,
  });
  assert.equal(report.local.truePositive, 3);
  assert.doesNotMatch(JSON.stringify(report), /qa\+lab|synthetic-test-token|not-in-input/);
});

test('повторяющееся значение считается по отдельным вхождениям', async () => {
  const report = await run(['--live', 'repeat'], {
    env: { DEEPSEEK_API_KEY: 'synthetic-test-token' },
    fetchImpl: async () => reply([{ type: 'email', text: 'robot@lab.test', occurrence: 2 }]),
  });
  assert.deepEqual(report.deepseek, {
    model: 'deepseek-flash', truePositive: 1, falsePositive: 0, falseNegative: 1, invalid: 0,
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
