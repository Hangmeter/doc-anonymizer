'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');
const fixtures = require('./fixtures/documents.json');

const script = readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
const locale = require('../public/locales/ru.json');

function loadPage(restoredText = '') {
  const els = Object.fromEntries([
    'document-preview', 'preview-empty', 'document-clear',
    'checking', 'ok', 'unavailable', 'paste-open',
  ].map((id) => [id, {
    textContent: '',
    handlers: new Map(),
    addEventListener(name, handler) { this.handlers.set(name, handler); },
    focus() { this.focused = true; },
    emit(name) { this.handlers.get(name)(); },
    dispatchEvent(event) { this.emit(event.type); },
  }]));
  els['document-preview'].textContent = restoredText;

  const events = new Map();
  const requests = [];
  const readStorage = () => { throw new Error('Браузерное хранилище недоступно'); };
  runInNewContext(script, {
    Event,
    document: {
      getElementById: (id) => els[id],
      querySelectorAll: () => [],
    },
    window: {
      addEventListener: (name, handler) => events.set(name, handler),
      get localStorage() { return readStorage(); },
      get sessionStorage() { return readStorage(); },
      get indexedDB() { return readStorage(); },
    },
    get localStorage() { return readStorage(); },
    get sessionStorage() { return readStorage(); },
    get indexedDB() { return readStorage(); },
    fetch: async (url, options) => {
      requests.push({ url, method: options?.method ?? 'GET', body: options?.body });
      return { ok: true, json: async () => url === '/locales/ru.json' ? locale : { status: 'ok' } };
    },
  });

  return {
    source: els['document-preview'],
    preview: els['document-preview'],
    empty: els['preview-empty'],
    clear: els['document-clear'],
    pasteOpen: els['paste-open'],
    requests,
    pageshow: () => events.get('pageshow')(),
  };
}

test('предпросмотр дословно показывает синтетические тексты, включая Unicode и разметку, без запроса с текстом', () => {
  const page = loadPage();
  for (const { source } of fixtures) {
    page.source.textContent = source;
    page.source.emit('document-change');
    assert.equal(page.preview.textContent, source);
    assert.equal(page.preview.hidden, false);
    assert.equal(page.empty.hidden, true);
  }
  assert.deepEqual(page.requests, [
    { url: '/locales/ru.json', method: 'GET', body: undefined },
    { url: '/api/health', method: 'GET', body: undefined },
  ]);
});

test('пустой ввод показывает подсказку, очистка сбрасывает исходник и предпросмотр', () => {
  const page = loadPage();
  assert.equal(page.empty.hidden, false);
  assert.equal(page.clear.disabled, true);
  page.source.textContent = '  \t\n';
  page.source.emit('document-change');
  assert.equal(page.preview.hidden, true);
  assert.equal(page.clear.disabled, false);
  page.source.textContent = 'Вымышленный текст';
  page.source.emit('document-change');
  page.clear.emit('click');
  assert.equal(page.source.textContent, '');
  assert.equal(page.preview.textContent, '');
  assert.equal(page.preview.hidden, true);
  assert.equal(page.empty.hidden, false);
  assert.equal(page.pasteOpen.focused, true);
});

test('инициализация и pageshow отбрасывают восстановленное браузером значение', () => {
  const page = loadPage('Старый черновик');
  assert.equal(page.source.textContent, '');
  page.source.textContent = 'Значение из истории';
  page.source.emit('document-change');
  page.pageshow();
  assert.equal(page.source.textContent, '');
  assert.equal(page.preview.textContent, '');
  assert.equal(page.empty.hidden, false);
});
