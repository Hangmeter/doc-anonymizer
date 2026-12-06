'use strict';

async function localize() {
  try {
    const response = await fetch('/locales/ru.json');
    if (!response.ok) return;
    const messages = await response.json();
    for (const element of document.querySelectorAll('[data-i18n]')) {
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

void localize();
void checkAvailability();
