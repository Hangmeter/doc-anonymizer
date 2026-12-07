export const MAX_TXT_BYTES = 1024 * 1024;

class TxtImportError extends Error {}

export async function readTxtFile(file) {
  if (!file.name.toLowerCase().endsWith('.txt')) throw new TxtImportError('format');
  if (file.size > MAX_TXT_BYTES) throw new TxtImportError('too-large');

  let buffer;
  try {
    buffer = await file.arrayBuffer();
  } catch {
    throw new TxtImportError('read');
  }

  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    throw new TxtImportError('encoding');
  }
  if (text.includes('\0')) throw new TxtImportError('encoding');
  if (!text.trim()) throw new TxtImportError('empty');
  return text;
}

export function createTxtImporter({ getSource, replaceSource, confirmReplace, showStatus }) {
  let version = 0;

  function invalidate() {
    version++;
    showStatus(null);
  }

  function replaceIfCurrent(text, original, isCurrent) {
    if (!isCurrent()) return false;
    if (original.length > 0 && !confirmReplace()) return false;
    if (!isCurrent()) return false;
    replaceSource(text);
    return true;
  }

  function importText(text) {
    invalidate();
    if (!text.trim()) return 'empty';
    const original = getSource();
    const started = version;
    const isCurrent = () => started === version && original === getSource();
    return replaceIfCurrent(text, original, isCurrent) ? 'applied' : 'cancelled';
  }

  async function importFiles(files) {
    invalidate();
    if (files.length === 0) return;
    if (files.length !== 1) {
      showStatus('multiple');
      return;
    }
    const started = version;
    const original = getSource();
    const isCurrent = () => started === version && original === getSource();

    let text;
    try {
      text = await readTxtFile(files[0]);
    } catch (error) {
      if (isCurrent()) showStatus(error instanceof TxtImportError ? error.message : 'read');
      return;
    }

    // Поздний результат не может заменить более свежий ввод или выбор файла.
    if (replaceIfCurrent(text, original, isCurrent)) showStatus('done');
  }

  return { importFiles, importText, invalidate };
}
