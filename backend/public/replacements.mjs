export class ReplacementError extends Error {
  constructor(code, ruleIndex) {
    super(code);
    this.name = 'ReplacementError';
    this.code = code;
    if (ruleIndex !== undefined) this.ruleIndex = ruleIndex;
  }
}

function splitsSurrogatePair(text, offset) {
  if (offset === 0 || offset === text.length) return false;
  const left = text.charCodeAt(offset - 1);
  const right = text.charCodeAt(offset);
  return left >= 0xd800 && left <= 0xdbff && right >= 0xdc00 && right <= 0xdfff;
}

export function validateReplacement(source, rule, ruleIndex) {
  if (!rule || typeof rule !== 'object' || Array.isArray(rule)) {
    throw new ReplacementError('INVALID_RULE', ruleIndex);
  }
  const { start, end, expected, replacement } = rule;
  if (typeof expected !== 'string' || typeof replacement !== 'string') {
    throw new ReplacementError('INVALID_RULE', ruleIndex);
  }
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) ||
      start < 0 || end <= start || end > source.length ||
      splitsSurrogatePair(source, start) || splitsSurrogatePair(source, end)) {
    throw new ReplacementError('INVALID_RANGE', ruleIndex);
  }
  if (source.slice(start, end) !== expected) {
    throw new ReplacementError('STALE_RANGE', ruleIndex);
  }
  return { start, end, replacement };
}

export function applyReplacements(source, rules) {
  return describeReplacements(source, rules).output;
}

export function describeReplacements(source, rules) {
  if (typeof source !== 'string') throw new ReplacementError('INVALID_SOURCE');
  if (!Array.isArray(rules)) throw new ReplacementError('INVALID_RULES');

  const ordered = [];
  for (const [ruleIndex, rule] of rules.entries()) {
    const { start, end, replacement } = validateReplacement(source, rule, ruleIndex);
    ordered.push({ start, end, replacement, ruleIndex });
  }

  // Сортируем копию правил, а границы всегда читаем из исходной строки.
  ordered.sort((a, b) => a.start - b.start);
  const parts = [];
  const highlights = [];
  let cursor = 0;
  let outputEnd = 0;
  for (const { start, end, replacement, ruleIndex } of ordered) {
    if (start < cursor) throw new ReplacementError('OVERLAP', ruleIndex);
    const outputStart = outputEnd + (start - cursor);
    outputEnd = outputStart + replacement.length;
    highlights.push({ start, end, outputStart, outputEnd });
    parts.push(source.slice(cursor, start), replacement);
    cursor = end;
  }
  parts.push(source.slice(cursor));
  return { output: parts.join(''), highlights };
}
