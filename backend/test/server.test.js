'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { buildApp } = require('../server');

test('GET / отдаёт стартовую страницу и локальный словарь без обращения к БД', async (t) => {
  const query = t.mock.fn();
  const app = buildApp({ pool: { query } });
  t.after(() => app.close());

  const page = await app.inject('/');
  assert.equal(page.statusCode, 200);
  assert.match(page.headers['content-type'], /^text\/html\b/);
  assert.match(page.body, /<h1[^>]*>doc-anonymizer<\/h1>/);
  const locale = await app.inject('/locales/ru.json');
  assert.equal(locale.statusCode, 200);
  for (const [, key] of page.body.matchAll(/data-i18n="([^"]+)"/g)) {
    assert.ok(locale.json()[key]);
  }
  assert.equal(query.mock.callCount(), 0);
});

test('GET /api/health возвращает 200 при доступной БД', async (t) => {
  const query = t.mock.fn(async () => ({ rows: [{ '?column?': 1 }] }));
  const app = buildApp({ pool: { query } });
  t.after(() => app.close());

  const response = await app.inject('/api/health');
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), { status: 'ok' });
  assert.equal(response.headers['cache-control'], 'no-store');
  assert.equal(query.mock.callCount(), 1);
  assert.deepEqual(query.mock.calls[0].arguments, ['SELECT 1']);
});

test('GET /api/health возвращает 503 и не раскрывает ошибку БД', async (t) => {
  const query = t.mock.fn(async () => { throw new Error('internal db details'); });
  const app = buildApp({ pool: { query } });
  t.after(() => app.close());

  const response = await app.inject('/api/health');
  assert.equal(response.statusCode, 503);
  assert.deepEqual(response.json(), { status: 'unavailable' });
  assert.equal(response.headers['cache-control'], 'no-store');
});

test('движок замен доступен как браузерный ES-модуль без обращения к БД', async (t) => {
  const query = t.mock.fn();
  const app = buildApp({ pool: { query } });
  t.after(() => app.close());

  const response = await app.inject('/replacements.mjs');
  assert.equal(response.statusCode, 200);
  assert.match(response.headers['content-type'], /^(text|application)\/javascript\b/);
  assert.match(response.body, /export function applyReplacements\(/);
  assert.equal(query.mock.callCount(), 0);
});

test('экран ручных замен и его модули раздаются без обращения к БД', async (t) => {
  const query = t.mock.fn();
  const app = buildApp({ pool: { query } });
  t.after(() => app.close());
  const page = await app.inject('/');
  assert.match(page.body, /<script type="module" src="\/review-ui\.mjs"><\/script>/);
  assert.match(page.body, /id="document-preview"[^\n]*><\/pre>\s*<button id="replacement-add"/);
  assert.doesNotMatch(page.body, /id="document-source"/);
  assert.match(page.body, /id="detection-find"[^>]+disabled/);
  assert.match(page.body, /id="replacement-download"[^>]+disabled/);
  assert.match(page.body, /<table[^>]*>[\s\S]*<tbody id="replacement-list"><\/tbody>/);
  assert.match(page.body, /<template id="replacement-rule-template">\s*<tr>/);
  for (const url of ['/review-ui.mjs', '/review-state.mjs', '/detector.mjs', '/preview-selection.mjs']) {
    const module = await app.inject(url);
    assert.equal(module.statusCode, 200);
    assert.match(module.headers['content-type'], /^(text|application)\/javascript\b/);
  }
  assert.equal(query.mock.callCount(), 0);
});

test('инструмент DeepSeek и его тестовые данные не доступны через веб-приложение', async (t) => {
  const app = buildApp({ pool: { query: t.mock.fn() } });
  t.after(() => app.close());

  for (const url of ['/tools/deepseek-eval.js', '/tools/deepseek-fixtures.json', '/api/deepseek']) {
    assert.equal((await app.inject(url)).statusCode, 404);
  }
  assert.equal((await app.inject({ method: 'POST', url: '/api/deepseek' })).statusCode, 404);
});

test('импорт TXT раздаёт клиентский модуль без маршрута загрузки', async (t) => {
  const query = t.mock.fn();
  const app = buildApp({ pool: { query } });
  t.after(() => app.close());
  const page = await app.inject('/');
  assert.match(page.body, /<button id="paste-open"[^>]*aria-haspopup="dialog"/);
  assert.match(page.body, /<form id="paste-form" method="dialog">/);
  assert.match(page.body, /<input id="txt-picker" type="file" accept="\.txt" hidden>/);
  for (const url of ['/txt-import.mjs', '/txt-import-ui.mjs']) {
    const response = await app.inject(url);
    assert.equal(response.statusCode, 200);
    assert.match(response.headers['content-type'], /^(text|application)\/javascript\b/);
  }
  assert.equal((await app.inject({ method: 'POST', url: '/api/import' })).statusCode, 404);
  assert.equal(query.mock.callCount(), 0);
});
