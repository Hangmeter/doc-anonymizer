'use strict';

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { mkdtempSync, readFileSync, rmSync } = require('node:fs');
const https = require('node:https');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { createNerDetector } = require('../ner-pilot');
const { loadTrustedTls } = require('../ner-trusted');
const { buildApp } = require('../server');

const ok = { offsetUnit: 'unicode-code-point', findings: [
  { start: 2, end: 4, type: 'PER', source: 'natasha' },
  { start: 2, end: 4, type: 'PER', source: 'natasha' },
  { start: 3, end: 5, type: 'LOC', source: 'natasha' },
  { start: 6, end: 8, type: 'PER', source: 'natasha' },
] };
const pool = { query: async () => {} };

test('рабочий маршрут по умолчанию отсутствует даже с заголовками прокси', async (t) => {
  let forwarded = false;
  const app = buildApp({ pool, nerPilot: true, detectTrustedNer: async () => { forwarded = true; } });
  t.after(() => app.close());
  assert.equal((await app.inject({ url: '/api/ner/config' })).statusCode, 404);
  assert.equal((await app.inject({
    method: 'POST', url: '/api/ner/detect', payload: { text: 'Вымысел' },
    headers: { 'x-forwarded-proto': 'https', 'x-client-cert': 'verified' },
  })).statusCode, 404);
  assert.equal(forwarded, false);
  assert.throws(() => loadTrustedTls({}), TypeError);
});

test('адаптер обращается только к внутреннему маршруту Natasha и не следует редиректам', async () => {
  const detect = createNerDetector(async (url, options) => {
    assert.equal(url, 'http://ner-service:8000/detect-names');
    assert.equal(options.redirect, 'error');
    assert.equal(options.signal.aborted, false);
    assert.deepEqual(JSON.parse(options.body), { text: 'Вымысел' });
    return { ok: true, json: async () => ok };
  }, true);
  assert.equal(await detect('Вымысел'), ok);
});

test('mTLS допускает только клиентский сертификат, проверяет данные и не раскрывает исходник', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ner-test-certs-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  execFileSync('sh', [path.join(__dirname, 'support/ner-test-certs.sh'), dir], { stdio: 'ignore' });
  const file = (name) => path.join(dir, name);
  const read = (name) => readFileSync(file(name));
  const trustedTls = loadTrustedTls({
    NER_TLS_KEY: file('server.key'), NER_TLS_CERT: file('server.pem'), NER_TLS_CLIENT_CA: file('users-ca.pem'),
  });
  const input = '🚀 Иван Иван';
  const logs = [];
  let replies = 0;
  let data = ok;
  const app = buildApp({
    pool, trustedTls, nerPilot: true, logger: { stream: { write: (line) => logs.push(line) } },
    detectTrustedNer: async (text) => {
      replies++;
      assert.equal(text, input);
      if (data instanceof Error) throw data;
      return data;
    },
  });
  t.after(() => app.close());
  await app.listen({ host: '127.0.0.1', port: 0 });
  const port = app.server.address().port;
  const client = { cert: read('client.pem'), key: read('client.key') };

  function request(url, { auth = client, raw, headers } = {}) {
    return new Promise((resolve, reject) => {
      const req = https.request({
        host: '127.0.0.1', port, path: url, method: raw === undefined ? 'GET' : 'POST',
        ca: read('server-ca.pem'), agent: false, ...auth,
        headers: raw === undefined ? headers : {
          'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(raw), ...headers,
        },
      }, (res) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => { text += chunk; });
        res.on('end', () => resolve({ code: res.statusCode, headers: res.headers, text }));
      });
      req.on('error', reject);
      req.end(raw);
    });
  }

  const post = (body, opts) => request('/api/ner/detect', { raw: JSON.stringify(body), ...opts });
  await assert.rejects(post({ text: input }, { auth: {} }));
  await assert.rejects(post({ text: input }, { auth: { cert: read('server.pem'), key: read('server.key') } }));
  assert.equal((await post({ text: input }, { headers: { 'sec-fetch-site': 'cross-site' } })).code, 403);
  assert.deepEqual(JSON.parse((await request('/api/ner/config')).text), { maxCodePoints: 10000, maxBytes: 65536 });
  assert.equal((await post({ text: 'я'.repeat(10001) })).code, 413);
  assert.equal((await post({ text: '🚀'.repeat(20000) })).code, 413);
  assert.equal((await post({ text: 'x', fixtureId: 'test' })).code, 400);
  assert.equal((await post({ text: 'a\u0000b' })).code, 400);
  assert.equal((await post({ text: '\ud800' })).code, 400);
  assert.equal((await post({ text: input }, { headers: { 'Content-Type': 'text/plain' } })).code, 415);
  assert.equal((await request('/api/ner/detect', { raw: '{BROKEN_SYNTHETIC_TAG' })).code, 400);
  assert.equal((await request('/api/ner-pilot/detect', { raw: JSON.stringify({ text: input }) })).code, 400);
  assert.equal(replies, 0);

  const good = await post({ text: input });
  assert.equal(good.headers['cache-control'], 'no-store');
  assert.equal(good.code, 200);
  assert.deepEqual(JSON.parse(good.text), { offsetUnit: 'utf-16', findings: [
    { start: 3, end: 5, type: 'PER', source: 'natasha' },
    { start: 4, end: 6, type: 'LOC', source: 'natasha' },
    { start: 7, end: 9, type: 'PER', source: 'natasha' },
  ] });
  data = { ...ok, findings: [{ ...ok.findings[0], type: 'ORG', end: 120 }] };
  assert.equal((await post({ text: input })).code, 503);
  data = new Error('BROKEN_SYNTHETIC_TAG');
  const failed = await post({ text: input });
  assert.equal(failed.code, 503);
  assert.equal(failed.text, '{"error":"ner_unavailable"}');
  assert.deepEqual(logs, []);
});
