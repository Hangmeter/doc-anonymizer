'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { buildApp } = require('../server');
const { createNerDetector, normalizeFindings } = require('../ner-pilot');

const hit = (type, start, end, source = 'natasha') => ({ type, start, end, source });
const upstream = findings => ({ offsetUnit: 'unicode-code-point', findings });

test('диапазоны конвертируются в UTF-16, дубли убираются, пересечения сохраняются', () => {
  const data = upstream([hit('LOC', 2, 4), hit('LOC', 2, 4), hit('ADDRESS', 2, 5, 'yargy')]);
  assert.deepEqual(normalizeFindings('🚀 абв', data), [hit('LOC', 3, 5), hit('ADDRESS', 3, 6, 'yargy')]);
  for (const bad of [hit('PER', -1, 4), hit('LOC', 2, 6), hit('ORG', 2, 2),
    hit('ADDRESS', 2, 4), hit('CUSTOM', 2, 4), hit('PER', 1.5, 4)]) {
    assert.throws(() => normalizeFindings('🚀 абв', upstream([bad])), /INVALID_NER_RESPONSE/);
  }
});

test('пилот по умолчанию не регистрирует маршруты и не публикует каталог как статику', async (t) => {
  const app = buildApp({ pool: {} });
  t.after(() => app.close());
  for (const url of ['/api/ner-pilot/fixtures', '/tools/ner-pilot-fixtures.json']) {
    assert.equal((await app.inject(url)).statusCode, 404);
  }
  assert.equal((await app.inject({ method: 'POST', url: '/api/ner-pilot/detect', payload: {} })).statusCode, 404);
});

test('включённый пилот принимает только ID, не отдаёт исходный фрагмент и не принимает произвольный ввод', async (t) => {
  const detectNer = t.mock.fn(async () => upstream([{ ...hit('PER', 6, 22), text: 'не включать' }]));
  const app = buildApp({ pool: {}, nerPilot: true, detectNer });
  t.after(() => app.close());
  const fixtures = await app.inject('/api/ner-pilot/fixtures');
  assert.equal(fixtures.statusCode, 200);
  assert.equal(fixtures.headers['cache-control'], 'no-store');
  const { text: expected } = fixtures.json().fixtures.find(x => x.id === 'letter-utf16-repeat');
  function post(payload, url = '/api/ner-pilot/detect', type = 'application/json') {
    return app.inject({ method: 'POST', url, headers: { 'content-type': type }, payload });
  }
  for (const bad of [{ fixtureId: 'missing' }, { fixtureId: 'letter-utf16-repeat', text: 'сырой текст' }, [],
    { text: 'сырой текст' }, { fixtureId: 1 }, { fixtureId: 'x'.repeat(600) }]) {
    const result = await post(bad);
    assert.ok([400, 413].includes(result.statusCode));
    assert.doesNotMatch(result.body, /сырой/);
  }
  const broken = await post('{"text":"PRIVATE_TEST",oops}');
  assert.equal(broken.statusCode, 400);
  assert.equal(broken.body.includes('PRIVATE_TEST'), false);
  assert.equal((await post('raw', '/api/ner-pilot/detect', 'text/plain')).statusCode, 415);
  assert.equal((await post({ fixtureId: 'letter-utf16-repeat' }, '/api/ner-pilot/detect?text=raw')).statusCode, 400);
  assert.equal(detectNer.mock.callCount(), 0);
  const res = await post({ fixtureId: 'letter-utf16-repeat' });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(detectNer.mock.calls[0].arguments, [expected]);
  assert.deepEqual(res.json(), { offsetUnit: 'utf-16', findings: [hit('PER', 7, 23)] });
});

test('сбой внутреннего сервиса или плохой ответ дают только безопасный статус', async (t) => {
  let bad = true;
  const detectNer = t.mock.fn(async () => {
    if (bad) throw new Error('private body');
    return upstream([hit('PER', 2000, 3000)]);
  });
  const app = buildApp({ pool: { query: async () => ({ rows: [] }) }, nerPilot: true, detectNer });
  t.after(() => app.close());
  for (const mode of [true, false]) {
    bad = mode;
    const res = await app.inject({ method: 'POST', url: '/api/ner-pilot/detect', payload: { fixtureId: 'contract-parties' } });
    assert.equal(res.statusCode, 503);
    assert.deepEqual(res.json(), { error: 'ner_unavailable' });
  }
  assert.equal((await app.inject('/api/health')).statusCode, 200);
});

test('клиент Natasha использует единственный внутренний маршрут, таймаут и запрет редиректа', async (t) => {
  const request = t.mock.fn(async () => ({ ok: true, json: async () => upstream([]) }));
  await createNerDetector(request)('синтетика');
  const [url, opts] = request.mock.calls[0].arguments;
  assert.equal(url, 'http://ner-service:8000/detect');
  assert.equal(opts.method, 'POST');
  assert.equal(opts.redirect, 'error');
  assert.ok(opts.signal instanceof AbortSignal);
  assert.deepEqual(JSON.parse(opts.body), { text: 'синтетика' });
  assert.equal(request.mock.callCount(), 1);
});
