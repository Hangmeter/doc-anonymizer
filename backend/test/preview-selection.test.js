'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');

function setup(content) {
  const text = { nodeType: 3, length: content.length };
  return { text, preview: { firstChild: text, lastChild: text, hidden: false } };
}

function selected(startContainer, startOffset, endContainer, endOffset, collapsed = false) {
  const range = { startContainer, startOffset, endContainer, endOffset, collapsed };
  return { rangeCount: 1, getRangeAt: () => range };
}

test('границы второго совпадения и многострочного выделения не вычисляются поиском текста', async () => {
  const { getPreviewRange } = await import('../public/preview-selection.mjs');
  const content = '🚀 робот\nробот\n  конец';
  const { preview, text } = setup(content);
  const second = getPreviewRange(preview, selected(text, 9, text, 14));
  assert.deepEqual(second, { start: 9, end: 14 });
  assert.equal(content.slice(second.start, second.end), 'робот');
  const twoLines = getPreviewRange(preview, selected(text, 3, text, 14));
  assert.equal(content.slice(twoLines.start, twoLines.end), 'робот\nробот');
  assert.deepEqual(getPreviewRange(preview, selected(preview, 0, preview, 1)), { start: 0, end: content.length });
});

test('отклоняет пустое, внешнее, пересекающее границу, неполное и устаревшее выделение', async () => {
  const { getPreviewRange } = await import('../public/preview-selection.mjs');
  const { preview, text } = setup('робот');
  const outside = { nodeType: 3, length: 100 };
  for (const selection of [null, { rangeCount: 0 }, { rangeCount: 2 },
    selected(text, 0, text, 0, true), selected(outside, 0, outside, 3),
    selected(text, 0, outside, 3), selected(outside, 0, text, 3),
    selected(text, 0, text, 6), selected(preview, 2, text, 3)]) {
    assert.equal(getPreviewRange(preview, selection), null);
  }
  preview.hidden = true;
  assert.equal(getPreviewRange(preview, selected(text, 0, text, 3)), null);
  preview.hidden = false;
  preview.firstChild = preview.lastChild = { ...text };
  assert.equal(getPreviewRange(preview, selected(text, 0, text, 3)), null);
});
