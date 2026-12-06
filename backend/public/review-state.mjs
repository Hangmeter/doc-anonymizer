import { applyReplacements, ReplacementError } from './replacements.mjs';

export function createReview() {
  let source = '';
  let rules = [];
  let approved = null;

  function reset(text = '') {
    source = text;
    rules = [];
    approved = null;
  }

  function add(start, end) {
    const rule = { start, end, expected: source.slice(start, end), replacement: '', decision: 'pending' };
    applyReplacements(source, [rule]);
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
    if (!accepted.length) return { output: null, error: null, canApprove: false };
    try {
      const output = applyReplacements(source, accepted);
      const canApprove = output !== source && rules.every((rule) => rule.decision !== 'pending');
      return { output, error: null, canApprove };
    } catch (error) {
      if (!(error instanceof ReplacementError)) throw error;
      return { output: null, error: error.code, canApprove: false };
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

  return { reset, add, setReplacement, setDecision, preview, approve, exportText };
}
