'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');

function textNode(content) {
  return { nodeType: 3, textContent: content, length: content.length };
}

function element(...childNodes) {
  const node = {
    nodeType: 1, childNodes, hidden: false,
    get textContent() { return this.childNodes.map((child) => child.textContent).join(''); },
    contains(child) { return child === this || this.childNodes.some((n) => n === child || n.contains?.(child)); },
  };
  childNodes.forEach((child, i) => {
    child.parentNode = node;
    child.previousSibling = childNodes[i - 1] ?? null;
  });
  return node;
}

function setup(content) {
  const text = textNode(content);
  return { text, preview: element(text) };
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
  preview.childNodes = [textNode('новый текст')];
  assert.equal(getPreviewRange(preview, selected(text, 0, text, 3)), null);
});

test('считает границы внутри подсветки и через неё, включая границы между DOM-узлами', async () => {
  const { getPreviewRange } = await import('../public/preview-selection.mjs');
  const before = textNode('🚀 робот\n');
  const marked = textNode('робот');
  const mark = element(marked);
  const after = textNode('\n  конец');
  const preview = element(before, mark, after);
  assert.deepEqual(getPreviewRange(preview, selected(marked, 0, marked, 5)), { start: 9, end: 14 });
  assert.deepEqual(getPreviewRange(preview, selected(before, 3, after, 1)), { start: 3, end: 15 });
  assert.deepEqual(getPreviewRange(preview, selected(preview, 1, preview, 2)), { start: 9, end: 14 });
  assert.deepEqual(getPreviewRange(preview, selected(mark, 0, mark, 1)), { start: 9, end: 14 });
  assert.equal(getPreviewRange(preview, selected(marked, 5, after, 0)), null);
});
