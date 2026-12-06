import { ReplacementError } from './replacements.mjs';
import { createReview } from './review-state.mjs';

const byId = (id) => document.getElementById(id);
const source = byId('document-source');
const add = byId('replacement-add');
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

function render() {
  const state = review.preview();
  const confirmed = review.exportText(source.value) !== null;
  // Даже скрытый предпросмотр не должен содержать устаревшую копию.
  result.textContent = state.output ?? '';
  result.hidden = state.output === null;
  conflict.hidden = state.error === null;
  waiting.hidden = list.childElementCount === 0 || state.canApprove || state.error !== null;
  approve.disabled = !state.canApprove || confirmed;
  download.disabled = !confirmed;
  approved.hidden = !confirmed;
}

function reset() {
  snapshot = source.value;
  review.reset(snapshot);
  edited.hidden = list.childElementCount === 0;
  list.replaceChildren();
  selectionError.hidden = true;
  add.disabled = snapshot.trim().length === 0;
  render();
}

function requireCurrentSource() {
  if (source.value === snapshot) return true;
  reset();
  return false;
}

add.addEventListener('click', () => {
  requireCurrentSource();
  const { selectionStart: start, selectionEnd: end } = source;
  let index;
  try {
    index = review.add(start, end);
  } catch (error) {
    if (!(error instanceof ReplacementError)) throw error;
    selectionError.hidden = false;
    source.focus();
    return;
  }

  const row = template.content.firstElementChild.cloneNode(true);
  const replacement = row.querySelector('[data-replacement]');
  const decision = row.querySelector('[data-decision]');
  row.querySelector('[data-expected]').textContent = snapshot.slice(start, end);
  replacement.addEventListener('input', () => {
    if (review.setReplacement(index, replacement.value)) decision.value = 'pending';
    render();
  });
  decision.addEventListener('change', () => {
    review.setDecision(index, decision.value);
    render();
  });
  selectionError.hidden = true;
  edited.hidden = true;
  list.append(row);
  render();
  replacement.focus();
});

approve.addEventListener('click', () => {
  if (requireCurrentSource()) review.approve(source.value);
  render();
});

download.addEventListener('click', () => {
  if (!requireCurrentSource()) return;
  const text = review.exportText(source.value);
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

source.addEventListener('input', reset);
byId('document-clear').addEventListener('click', reset);
window.addEventListener('pageshow', reset);
reset();
