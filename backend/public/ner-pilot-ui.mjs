const byId = (id) => document.getElementById(id);
const source = byId('document-preview');
const select = byId('ner-fixture');
const find = byId('ner-find');
const result = byId('ner-result');
const unavailable = byId('ner-unavailable');
const catalog = new Map();
let active = null;
let pending = null;

source.addEventListener('document-change', () => {
  // Проверяем снимок по запросу, даже если открыли заново такой же текст.
  pending?.abort();
  pending = active = null;
  find.disabled = true;
  result.hidden = unavailable.hidden = true;
});

byId('ner-open').addEventListener('click', () => {
  const id = select.value;
  const text = catalog.get(id);
  if (!text) return;
  if (source.textContent && !window.confirm(byId('txt-confirm').textContent)) return;
  source.textContent = text;
  source.dispatchEvent(new Event('document-change'));
  active = id;
  find.disabled = false;
  byId('preview-title').focus();
});

select.addEventListener('change', () => {
  find.disabled = !active || active !== select.value || pending !== null;
});

find.addEventListener('click', async () => {
  if (!active || active !== select.value || pending || source.textContent !== catalog.get(active)) return;
  const id = active;
  const request = new AbortController();
  pending = request;
  find.disabled = true;
  result.hidden = unavailable.hidden = true;
  const current = () => pending === request && active === id && source.textContent === catalog.get(id);
  try {
    const response = await fetch('/api/ner-pilot/detect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fixtureId: id }),
      signal: request.signal,
    });
    if (!response.ok) throw new Error();
    const data = await response.json();
    if (data.offsetUnit !== 'utf-16' || !Array.isArray(data.findings)) throw new Error();
    if (!current()) return;
    source.dispatchEvent(new CustomEvent('ner-pilot-findings', { detail: data.findings }));
    result.hidden = false;
  } catch {
    if (current()) unavailable.hidden = false;
  } finally {
    if (pending === request) {
      pending = null;
      find.disabled = active !== select.value || source.textContent !== catalog.get(active);
    }
  }
});

async function init() {
  try {
    const response = await fetch('/api/ner-pilot/fixtures', { cache: 'no-store' });
    if (!response.ok) return;
    const { fixtures } = await response.json();
    if (!Array.isArray(fixtures)) return;
    for (const { id, text } of fixtures) {
      if (typeof id !== 'string' || typeof text !== 'string') continue;
      catalog.set(id, text);
      const option = document.createElement('option');
      option.value = id;
      option.textContent = id;
      select.append(option);
    }
    byId('ner-pilot').hidden = catalog.size === 0;
  } catch {
    // Вне тестового контура основная форма работает независимо.
  }
}

void init();
