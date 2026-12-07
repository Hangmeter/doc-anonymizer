export function getPreviewRange(preview, selection) {
  if (preview.hidden || !selection || selection.rangeCount !== 1) return null;

  // DOM Range считает смещения в UTF-16 для текста и в дочерних узлах для элементов.
  function offsetInPreview(node, offset) {
    if (!preview.contains(node) || !Number.isInteger(offset) || offset < 0) return null;
    let length = offset;
    if (node.nodeType === 3) {
      if (offset > node.length) return null;
    } else {
      if (node.nodeType !== 1 || offset > node.childNodes.length) return null;
      length = 0;
      for (let i = 0; i < offset; i++) length += node.childNodes[i].textContent.length;
    }

    // Поднимаемся через подсветку и считаем текст предшествующих узлов, а не совпадения строк.
    while (node !== preview) {
      for (let sibling = node.previousSibling; sibling; sibling = sibling.previousSibling) {
        length += sibling.textContent.length;
      }
      node = node.parentNode;
    }
    return length;
  }

  const range = selection.getRangeAt(0); // Границы упорядочены и при обратном выделении.
  if (range.collapsed) return null;
  const start = offsetInPreview(range.startContainer, range.startOffset);
  const end = offsetInPreview(range.endContainer, range.endOffset);
  return start !== null && end !== null && end > start ? { start, end } : null;
}
