'use strict';

async function localize() {
  try {
    const response = await fetch('/locales/ru.json');
    if (!response.ok) return;
    const messages = await response.json();
    const template = document.getElementById('replacement-rule-template');
    const elements = [...document.querySelectorAll('[data-i18n]'),
      ...(template?.content.querySelectorAll('[data-i18n]') ?? [])];
    for (const element of elements) {
      const message = messages[element.dataset.i18n];
      if (typeof message === 'string') element.textContent = message;
    }
  } catch {
    // При недоступности словаря остаются тексты из HTML.
  }
}

async function checkAvailability() {
  let status = 'unavailable';
  try {
    const response = await fetch('/api/health', { cache: 'no-store' });
    if (response.ok && (await response.json()).status === 'ok') status = 'ok';
  } catch {
    // Ошибка сети отображается так же, как недоступность сервиса.
  }
  document.getElementById('checking').hidden = true;
  document.getElementById(status).hidden = false;
}

function initDocumentPreview() {
  const preview = document.getElementById('document-preview');
  const empty = document.getElementById('preview-empty');
  const clear = document.getElementById('document-clear');

  function render() {
    const text = preview.textContent;
    const hasContent = text.trim().length > 0;
    preview.hidden = !hasContent;
    empty.hidden = hasContent;
    clear.disabled = text.length === 0;
  }

  function reset() {
    preview.textContent = '';
    preview.dispatchEvent(new Event('document-change'));
  }

  preview.addEventListener('document-change', render);
  clear.addEventListener('click', () => {
    reset();
    document.getElementById('paste-open').focus();
  });
  // Не восстанавливаем исходник при возвращении к странице из истории браузера.
  window.addEventListener('pageshow', reset);
  reset();
}

initDocumentPreview();
void localize();
void checkAvailability();
