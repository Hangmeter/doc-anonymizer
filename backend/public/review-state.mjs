import { describeReplacements, ReplacementError, validateReplacement } from './replacements.mjs';

export function createReview() {
  let source = '';
  let rules = [];
  const ranges = new Set();
  let approved = null;

  function reset(text = '') {
    source = text;
    rules = [];
    ranges.clear();
    approved = null;
  }

  function rangeKey(start, end) {
    return start + ':' + end;
  }

  function hasRange(start, end) {
    return ranges.has(rangeKey(start, end));
  }

  function add(start, end, replacement = '') {
    const rule = { start, end, expected: source.slice(start, end), replacement, decision: 'pending' };
    validateReplacement(source, rule);
    ranges.add(rangeKey(start, end));
    approved = null;
    return rules.push(rule) - 1;
  }

  function setReplacement(index, replacement) {
    if (rules[index].replacement === replacement) return false;
    rules[index].replacement = replacement;
    rules[index].decision = 'pending';
    approved = null;
    return true;
  }

  function setDecision(index, decision) {
    if (!['pending', 'accepted', 'rejected'].includes(decision)) throw new TypeError('INVALID_DECISION');
    if (rules[index].decision === decision) return;
    rules[index].decision = decision;
    approved = null;
  }

  function preview() {
    const accepted = rules.filter((rule) => rule.decision === 'accepted');
    if (!accepted.length) return { output: null, highlights: [], error: null, canApprove: false };
    try {
      const { output, highlights } = describeReplacements(source, accepted);
      const canApprove = output !== source && rules.every((rule) => rule.decision !== 'pending');
      return { output, highlights, error: null, canApprove };
    } catch (error) {
      if (!(error instanceof ReplacementError)) throw error;
      return { output: null, highlights: [], error: error.code, canApprove: false };
    }
  }

  function approve(currentSource) {
    if (currentSource !== source) return false;
    const result = preview();
    if (!result.canApprove) return false;
    approved = result.output;
    return true;
  }

  function exportText(currentSource) {
    return currentSource === source ? approved : null;
  }

  return { reset, add, hasRange, setReplacement, setDecision, preview, approve, exportText };
}
