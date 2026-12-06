import { createTxtImporter } from './txt-import.mjs';

const byId = (id) => document.getElementById(id);
const source = byId('document-source');
const picker = byId('txt-picker');
const messages = byId('txt-status').querySelectorAll('[data-txt-status]');

const importer = createTxtImporter({
  getSource: () => source.value,
  confirmReplace: () => window.confirm(byId('txt-confirm').textContent),
  replaceSource(text) {
    source.value = text;
    // Общий обработчик ввода обновляет исходный предпросмотр и сбрасывает правила.
    source.dispatchEvent(new Event('input', { bubbles: true }));
    source.focus();
  },
  showStatus(code) {
    for (const message of messages) message.hidden = message.dataset.txtStatus !== code;
  },
});

byId('txt-open').addEventListener('click', () => {
  importer.invalidate();
  picker.click();
});
picker.addEventListener('change', () => {
  const files = Array.from(picker.files);
  picker.value = '';
  void importer.importFiles(files);
});
picker.addEventListener('cancel', importer.invalidate);
source.addEventListener('input', importer.invalidate);
byId('document-clear').addEventListener('click', importer.invalidate);
window.addEventListener('pageshow', importer.invalidate);
