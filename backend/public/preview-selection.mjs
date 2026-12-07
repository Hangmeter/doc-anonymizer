export function getPreviewRange(preview, selection) {
  const text = preview.firstChild;
  if (preview.hidden || !text || text !== preview.lastChild || text.nodeType !== 3 ||
      !selection || selection.rangeCount !== 1) return null;

  // Предпросмотр заполняется через textContent: все индексы уже в UTF-16.
  function offsetInPreview(node, offset) {
    if (node === text) return offset;
    if (node === preview && offset === 0) return 0;
    if (node === preview && offset === 1) return text.length;
    return null;
  }

  const range = selection.getRangeAt(0); // DOM Range упорядочен и при обратном выделении.
  if (range.collapsed) return null;
  const start = offsetInPreview(range.startContainer, range.startOffset);
  const end = offsetInPreview(range.endContainer, range.endOffset);
  if (!Number.isInteger(start) || !Number.isInteger(end) ||
      start < 0 || end <= start || end > text.length) return null;
  return { start, end };
}
