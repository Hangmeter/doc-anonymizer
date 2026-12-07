import { createTxtImporter } from './txt-import.mjs';

const byId = (id) => document.getElementById(id);
const source = byId('document-source');
const picker = byId('txt-picker');
const previewTitle = byId('preview-title');
const pasteOpen = byId('paste-open');
const dialog = byId('paste-dialog');
const draft = byId('paste-text');
const pasteEmpty = byId('paste-empty');
const messages = byId('txt-status').querySelectorAll('[data-txt-status]');

const importer = createTxtImporter({
  getSource: () => source.value,
  confirmReplace: () => window.confirm(byId('txt-confirm').textContent),
  replaceSource(text) {
    source.value = text;
    // Общий обработчик ввода обновляет исходный предпросмотр и сбрасывает правила.
    source.dispatchEvent(new Event('input', { bubbles: true }));
    if (!dialog.open) previewTitle.focus();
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
window.addEventListener('pageshow', () => {
  importer.invalidate();
  if (dialog.open) dialog.close();
  draft.value = '';
  pasteEmpty.hidden = true;
});

pasteOpen.addEventListener('click', () => {
  importer.invalidate();
  draft.value = '';
  pasteEmpty.hidden = true;
  dialog.returnValue = '';
  dialog.showModal();
  draft.focus();
});
draft.addEventListener('input', () => { pasteEmpty.hidden = true; });
byId('paste-cancel').addEventListener('click', () => dialog.close());
byId('paste-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const outcome = importer.importText(draft.value);
  if (outcome === 'empty') {
    pasteEmpty.hidden = false;
    draft.focus();
  } else if (outcome === 'applied') {
    dialog.close('applied');
  }
});
dialog.addEventListener('close', () => {
  if (dialog.open) return;
  draft.value = '';
  pasteEmpty.hidden = true;
  if (dialog.returnValue === 'applied') previewTitle.focus();
  else pasteOpen.focus();
});
