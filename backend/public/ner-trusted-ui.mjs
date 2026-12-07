const byId = (id) => document.getElementById(id);
const source = byId('document-preview');
const find = byId('ner-trusted-find');
const states = ['busy', 'done', 'limit', 'unavailable'].map((key) => byId('ner-trusted-' + key));
let limits;
let pending;

function show(key) {
  for (const node of states) node.hidden = node.id !== 'ner-trusted-' + key;
}

function update() {
  find.disabled = !limits || !!pending || !source.textContent.trim();
}

source.addEventListener('document-change', () => {
  pending?.abort();
  pending = undefined;
  show();
  update();
});

find.addEventListener('click', async () => {
  const text = source.textContent;
  if (!limits || pending || !text.trim()) return;
  if (text.length > 2 * limits.maxCodePoints || [...text].length > limits.maxCodePoints) return show('limit');
  const body = JSON.stringify({ text });
  if (new TextEncoder().encode(body).length > limits.maxBytes) return show('limit');
  if (!window.confirm(byId('ner-trusted-help').textContent.trim())) return;

  const request = new AbortController();
  pending = request;
  update();
  show('busy');
  const timeout = setTimeout(() => request.abort(), 7000);
  const current = () => pending === request && source.textContent === text;
  try {
    const response = await fetch('/api/ner/detect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      redirect: 'error',
      signal: request.signal,
    });
    if (!current()) return;
    if (response.status === 413) return show('limit');
    if (!response.ok) throw new Error();
    const data = await response.json();
    if (data.offsetUnit !== 'utf-16' || !Array.isArray(data.findings) ||
        data.findings.some((hit) => !['PER', 'LOC'].includes(hit?.type))) throw new Error();
    if (!current()) return;
    source.dispatchEvent(new CustomEvent('ner-findings', { detail: data.findings }));
    show('done');
  } catch {
    if (current()) show('unavailable');
  } finally {
    clearTimeout(timeout);
    if (pending === request) {
      pending = undefined;
      update();
    }
  }
});

async function init() {
  if (window.location.protocol !== 'https:') return;
  try {
    const response = await fetch('/api/ner/config', { cache: 'no-store', redirect: 'error' });
    if (!response.ok) return;
    const { maxCodePoints, maxBytes } = await response.json();
    if (!Number.isSafeInteger(maxCodePoints) || maxCodePoints < 1 ||
        !Number.isSafeInteger(maxBytes) || maxBytes < 1) return;
    limits = { maxCodePoints, maxBytes };
    byId('ner-trusted').hidden = false;
    update();
  } catch {
    // Ручная работа не зависит от доступности режима.
  }
}

void init();
