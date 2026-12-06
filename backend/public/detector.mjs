const EMAIL_TOKEN = /[A-Za-z0-9!#$%&'*+\/=?^_\x60{|}~.@-]+/g;
const LOCAL = /^[A-Za-z0-9_%+-]+(?:\.[A-Za-z0-9_%+-]+)*$/;
const DOMAIN_LABEL = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;
const WORD = /[\p{L}\p{N}\p{M}_]/u;
const PHONE = /(?<![\p{L}\p{N}\p{M}_+])(?:\+7|8)[ \u00a0\u202f-]?(?:\([3489]\d{2}\)|[3489]\d{2})[ \u00a0\u202f-]?\d{3}[ \u00a0\u202f-]?\d{2}[ \u00a0\u202f-]?\d{2}(?![\p{L}\p{N}\p{M}_]|[ \u00a0\u202f-]\d)/gu;
const INN = /(?<![\p{L}\p{N}\p{M}_+])(?<!\d[.,-])(?:\d{12}|\d{10})(?![\p{L}\p{N}\p{M}_]|[.,-]\d)/gu;

const INN_ORG = [2, 4, 10, 3, 5, 9, 4, 6, 8];
const INN_PERSON_FIRST = [7, 2, 4, 10, 3, 5, 9, 4, 6, 8];
const INN_PERSON_SECOND = [3, 7, 2, 4, 10, 3, 5, 9, 4, 6, 8];

function isEmail(value) {
  if (value.length > 254) return false;
  const parts = value.split('@');
  if (parts.length !== 2) return false;
  const [local, domain] = parts;
  if (local.length > 64 || !LOCAL.test(local)) return false;
  const labels = domain.split('.');
  const tld = labels.at(-1);
  return labels.length >= 2 && (/^[A-Za-z]{2,63}$/.test(tld) || /^xn--/i.test(tld)) &&
    labels.every((label) => DOMAIN_LABEL.test(label));
}

function checksum(value, weights) {
  return weights.reduce((sum, weight, i) => sum + Number(value[i]) * weight, 0) % 11 % 10;
}

function isInn(value) {
  if (/^0+$/.test(value)) return false;
  if (value.length === 10) return checksum(value, INN_ORG) === Number(value[9]);
  return checksum(value, INN_PERSON_FIRST) === Number(value[10]) &&
    checksum(value, INN_PERSON_SECOND) === Number(value[11]);
}

export function detectCandidates(source) {
  const candidates = [];
  function add(type, start, expected) {
    candidates.push({ type, start, end: start + expected.length, expected });
  }

  // Проверяем целые токены, чтобы не предложить хвост некорректного адреса.
  for (const { 0: token, index } of source.matchAll(EMAIL_TOKEN)) {
    if (!token.includes('@')) continue;
    const before = Array.from(source.slice(Math.max(0, index - 2), index)).at(-1) ?? '';
    const after = String.fromCodePoint(source.codePointAt(index + token.length) ?? 0);
    if (WORD.test(before) || WORD.test(after)) continue;
    let end = token.length;
    while (end > 0 && '.!?'.includes(token[end - 1])) end--;
    if (end > 254) continue;
    const value = token.slice(0, end);
    if (isEmail(value)) add('email', index, value);
  }
  for (const { 0: value, index } of source.matchAll(PHONE)) add('phone', index, value);
  for (const { 0: value, index } of source.matchAll(INN)) {
    if (isInn(value)) add('inn', index, value);
  }

  // При пересечении сохраняем самый ранний диапазон, при равном начале — более длинный.
  candidates.sort((a, b) => a.start - b.start || b.end - a.end);
  let end = 0;
  return candidates.filter((candidate) => {
    if (candidate.start < end) return false;
    end = candidate.end;
    return true;
  });
}
