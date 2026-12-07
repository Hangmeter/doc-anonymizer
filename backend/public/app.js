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
  const source = document.getElementById('document-source');
  const preview = document.getElementById('document-preview');
  const selection = document.getElementById('document-selection');
  const empty = document.getElementById('preview-empty');
  const clear = document.getElementById('document-clear');

  function render() {
    const text = source.value;
    const hasContent = text.trim().length > 0;
    // Не интерпретируем исходник как HTML и не нормализуем его для предпросмотра.
    preview.textContent = hasContent ? text : '';
    preview.hidden = !hasContent;
    selection.hidden = !hasContent;
    empty.hidden = hasContent;
    clear.disabled = text.length === 0;
  }

  function reset() {
    source.value = '';
    render();
  }

  source.addEventListener('input', render);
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
