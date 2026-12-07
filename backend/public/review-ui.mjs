import { ReplacementError } from './replacements.mjs';
import { createReview } from './review-state.mjs';
import { detectCandidates } from './detector.mjs';
import { getPreviewRange } from './preview-selection.mjs';

const byId = (id) => document.getElementById(id);
const source = byId('document-preview');
const add = byId('replacement-add');
const find = byId('detection-find');
const found = byId('detection-found');
const noNew = byId('detection-no-new');
const limited = byId('detection-limited');
const DETECTION_LIMIT = 100;
const table = byId('replacement-table');
const list = byId('replacement-list');
const template = byId('replacement-rule-template');
const approve = byId('replacement-approve');
const download = byId('replacement-download');
const result = byId('replacement-result');
const selectionError = byId('replacement-selection-error');
const conflict = byId('replacement-conflict');
const waiting = byId('replacement-waiting');
const approved = byId('replacement-approved');
const edited = byId('replacement-edited');

const review = createReview();
let snapshot = '';
let sourceHighlightKey = '';

function showHighlights(panel, text, ranges) {
  if (!ranges.some(({ start, end }) => start !== end)) {
    panel.textContent = text;
    return;
  }

  const content = document.createDocumentFragment();
  let cursor = 0;
  for (const { start, end } of ranges) {
    if (start === end) continue;
    if (start > cursor) content.append(text.slice(cursor, start));
    const mark = document.createElement('mark');
    mark.className = 'replacement-highlight';
    mark.textContent = text.slice(start, end);
    content.append(mark);
    cursor = end;
  }
  if (cursor < text.length) content.append(text.slice(cursor));
  panel.replaceChildren(content);
}

function render() {
  const state = review.preview();
  const confirmed = review.exportText(source.textContent) !== null;
  const key = state.highlights.map(({ start, end }) => start + ':' + end).join(',');
  // Если диапазоны не изменились, оставляем DOM исходника и выделение на месте.
  if (sourceHighlightKey !== key) {
    showHighlights(source, snapshot, state.highlights);
    sourceHighlightKey = key;
  }
  // Даже скрытый предпросмотр не должен содержать устаревшую копию.
  showHighlights(result, state.output ?? '', state.highlights.map(({ outputStart, outputEnd }) => ({
    start: outputStart, end: outputEnd,
  })));
  table.hidden = list.childElementCount === 0;
  result.hidden = state.output === null;
  conflict.hidden = state.error === null;
  waiting.hidden = list.childElementCount === 0 || state.canApprove || state.error !== null;
  approve.disabled = !state.canApprove || confirmed;
  download.disabled = !confirmed;
  approved.hidden = !confirmed;
}

function reset() {
  snapshot = source.textContent;
  if (sourceHighlightKey) source.textContent = snapshot;
  sourceHighlightKey = '';
  review.reset(snapshot);
  edited.hidden = list.childElementCount === 0;
  list.replaceChildren();
  selectionError.hidden = true;
  add.disabled = find.disabled = snapshot.trim().length === 0;
  found.hidden = noNew.hidden = limited.hidden = true;
  render();
}

function requireCurrentSource() {
  if (source.textContent === snapshot) return true;
  reset();
  return false;
}

function appendRule(index, expected, value = '') {
  const row = template.content.firstElementChild.cloneNode(true);
  const replacement = row.querySelector('[data-replacement]');
  const decision = row.querySelector('[data-decision]');
  row.querySelector('[data-expected]').textContent = expected;
  replacement.value = value;
  replacement.addEventListener('input', () => {
    if (review.setReplacement(index, replacement.value)) decision.value = 'pending';
    render();
  });
  decision.addEventListener('change', () => {
    review.setDecision(index, decision.value);
    render();
  });
  list.append(row);
  return replacement;
}

add.addEventListener('pointerdown', (event) => {
  // Нажатие кнопки не должно снять выделение до click.
  if (event.button === 0 && getPreviewRange(source, document.getSelection())) event.preventDefault();
});

add.addEventListener('click', () => {
  if (!requireCurrentSource()) return;
  const selection = document.getSelection();
  const range = getPreviewRange(source, selection);
  if (!range) {
    selectionError.hidden = false;
    return;
  }
  const { start, end } = range;
  let index;
  try {
    index = review.add(start, end);
  } catch (error) {
    if (!(error instanceof ReplacementError)) throw error;
    selectionError.hidden = false;
    source.focus();
    return;
  }

  const replacement = appendRule(index, snapshot.slice(start, end));
  selectionError.hidden = true;
  edited.hidden = true;
  selection.removeAllRanges();
  render();
  replacement.focus();
});

find.addEventListener('click', () => {
  requireCurrentSource();
  const candidates = detectCandidates(snapshot);
  let added = 0;
  for (const { type, start, end, expected } of candidates.slice(0, DETECTION_LIMIT)) {
    if (review.hasRange(start, end)) continue;
    const value = byId('detection-mask-' + type).textContent;
    const index = review.add(start, end, value);
    appendRule(index, expected, value);
    added++;
  }
  found.hidden = added === 0;
  noNew.hidden = added !== 0;
  limited.hidden = candidates.length <= DETECTION_LIMIT;
  selectionError.hidden = true;
  edited.hidden = true;
  render();
});

source.addEventListener('ner-pilot-findings', ({ detail }) => {
  if (!requireCurrentSource() || !Array.isArray(detail)) return;
  for (const { type, start, end } of detail) {
    if (!['PER', 'ORG', 'LOC', 'ADDRESS'].includes(type) || review.hasRange(start, end)) continue;
    const value = byId('ner-mask-' + type).textContent;
    try {
      const index = review.add(start, end, value);
      appendRule(index, snapshot.slice(start, end), value);
    } catch (error) {
      if (!(error instanceof ReplacementError)) throw error;
    }
  }
  render();
});

approve.addEventListener('click', () => {
  if (requireCurrentSource()) review.approve(source.textContent);
  render();
});

download.addEventListener('click', () => {
  if (!requireCurrentSource()) return;
  const text = review.exportText(source.textContent);
  if (text === null) return;
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', 'doc-anonymizer.txt');
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

source.addEventListener('document-change', reset);
reset();
