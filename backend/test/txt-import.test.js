'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');

const encoder = new TextEncoder();

function file(name, content, type = 'application/octet-stream') {
  const bytes = typeof content === 'string' ? encoder.encode(content) : Uint8Array.from(content);
  return { name, type, size: bytes.byteLength, arrayBuffer: async () => bytes.buffer };
}

function delayed(name, content) {
  const sample = file(name, content);
  let finish;
  const buffer = new Promise((resolve) => { finish = () => resolve(sample.arrayBuffer()); });
  return { file: { ...sample, arrayBuffer: () => buffer }, finish };
}

function setup(createTxtImporter, initial) {
  let source = initial;
  let allow = false;
  let reviews = 0;
  const writes = [];
  const statuses = [];
  const importer = createTxtImporter({
    getSource: () => source,
    replaceSource(text) { source = text; writes.push(text); },
    confirmReplace() { reviews++; return allow; },
    showStatus: (status) => statuses.push(status),
  });
  return {
    importer, writes, statuses,
    allowReplace() { allow = true; },
    source: () => source,
    confirms: () => reviews,
    edit(text) { source = text; importer.invalidate(); },
  };
}

test('чтение TXT: игнорируется MIME, UTF-8 BOM исчезает, остальной текст сохраняется', async () => {
  const { readTxtFile, MAX_TXT_BYTES } = await import('../public/txt-import.mjs');
  assert.equal(await readTxtFile(file('Синтетический.TXT', '\uFEFF  🚀 Имена\r\n\tТекст \n')),
    '  🚀 Имена\r\n\tТекст \n');
  assert.equal((await readTxtFile(file('limit.txt', 'x'.repeat(MAX_TXT_BYTES)))).length, MAX_TXT_BYTES);
});

test('отклоняет неверное расширение, размер, UTF-8, NUL, пустой текст и ошибку чтения', async () => {
  const { readTxtFile, MAX_TXT_BYTES } = await import('../public/txt-import.mjs');
  for (const name of ['test.pdf', 'test.txt.exe', 'test.txt\n']) {
    await assert.rejects(readTxtFile(file(name, 'пример', 'text/plain')), { message: 'format' });
  }
  let reads = 0;
  await assert.rejects(readTxtFile({
    name: 'big.txt', size: MAX_TXT_BYTES + 1,
    async arrayBuffer() { reads++; },
  }), { message: 'too-large' });
  assert.equal(reads, 0);
  await assert.rejects(readTxtFile(file('bad.txt', [0xc3, 0x28])), { message: 'encoding' });
  await assert.rejects(readTxtFile(file('binary.txt', [65, 0, 66])), { message: 'encoding' });
  for (const input of ['', ' \r\n\t', '\uFEFF']) {
    await assert.rejects(readTxtFile(file('empty.txt', input)), { message: 'empty' });
  }
  await assert.rejects(readTxtFile({
    name: 'broken.txt', size: 3, async arrayBuffer() { throw Error('Не выводить внутренние детали'); },
  }), { message: 'read' });
});

test('ошибка, отмена и выбор нескольких файлов не меняют источник и не запускают замену', async () => {
  const { createTxtImporter } = await import('../public/txt-import.mjs');
  const page = setup(createTxtImporter, 'Текущий вымышленный исходник');
  await page.importer.importFiles([file('bad.txt', [0xc3, 0x28])]);
  assert.equal(page.statuses.at(-1), 'encoding');
  assert.equal(page.confirms(), 0);
  await page.importer.importFiles([file('one.txt', 'Новый'), file('two.txt', 'Другой')]);
  assert.equal(page.statuses.at(-1), 'multiple');
  assert.equal(page.confirms(), 0);
  await page.importer.importFiles([file('one.txt', 'Новый')]);
  assert.equal(page.confirms(), 1);
  assert.equal(page.source(), 'Текущий вымышленный исходник');
  assert.deepEqual(page.writes, []);
  page.allowReplace();
  await page.importer.importFiles([file('one.txt', 'Новый')]);
  assert.equal(page.statuses.at(-1), 'done');
  assert.deepEqual(page.writes, ['Новый']);
});

test('позднее чтение и поздняя ошибка не затирают свежий ввод, очистку или второй файл', async () => {
  const { createTxtImporter } = await import('../public/txt-import.mjs');
  const page = setup(createTxtImporter, '');
  const first = delayed('first.txt', 'Старый файл');
  const pending = page.importer.importFiles([first.file]);
  page.edit('Новый ручной текст');
  first.finish();
  await pending;
  assert.equal(page.source(), 'Новый ручной текст');
  assert.equal(page.confirms(), 0);
  assert.deepEqual(page.writes, []);

  const emptyAfterClear = delayed('second.txt', 'Не восстановится');
  const beforeClear = page.importer.importFiles([emptyAfterClear.file]);
  page.edit('');
  emptyAfterClear.finish();
  await beforeClear;
  assert.equal(page.source(), '');

  const bad = delayed('bad.txt', [0xc3, 0x28]);
  const beforeNew = page.importer.importFiles([bad.file]);
  await page.importer.importFiles([file('new.txt', 'Последний файл')]);
  bad.finish();
  await beforeNew;
  assert.deepEqual(page.writes, ['Последний файл']);
  assert.equal(page.statuses.at(-1), 'done');
});

test('модальная вставка не затирает исходник до подтверждения, сохраняет пробелы и аннулирует старый импорт', async () => {
  const { createTxtImporter } = await import('../public/txt-import.mjs');
  const page = setup(createTxtImporter, 'Старый исходник');
  assert.equal(page.importer.importText(' \n\t'), 'empty');
  assert.equal(page.confirms(), 0);
  assert.equal(page.importer.importText('Новый'), 'cancelled');
  assert.equal(page.source(), 'Старый исходник');
  assert.equal(page.confirms(), 1);
  page.allowReplace();
  const fileRead = delayed('late.txt', 'Не применять');
  const pending = page.importer.importFiles([fileRead.file]);
  assert.equal(page.importer.importText('  🚀 Текст\n\tСохранить отступ '), 'applied');
  fileRead.finish();
  await pending;
  assert.deepEqual(page.writes, ['  🚀 Текст\n\tСохранить отступ ']);
  assert.equal(page.confirms(), 2);
});
