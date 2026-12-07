'use strict';

const assert = require('node:assert/strict');
const url = process.env.NER_SMOKE_URL || 'http://ner-service:8000';

async function run() {
  assert.equal((await fetch(url + '/health', { signal: AbortSignal.timeout(3000) })).status, 200);
  const post = (data, contentType = 'application/json') => fetch(url + '/detect', {
    method: 'POST',
    headers: { 'Content-Type': contentType },
    body: data,
    signal: AbortSignal.timeout(5000),
  });
  const marker = 'NER_PILOT_SYNTHETIC_LOG_CHECK';
  const text = '🚀 Иван Петров приехал в Москву. ООО «Ромашка» работает в Москве. Иван Петров подписал письмо. ' + marker;
  const res = await post(JSON.stringify({ text }));
  assert.equal(res.status, 200);
  const result = await res.json();
  assert.equal(result.offsetUnit, 'unicode-code-point');
  const cp = Array.from(text);
  const matches = result.findings.map(hit => {
    assert.deepEqual(Object.keys(hit).sort(), ['end', 'source', 'start', 'type']);
    assert.ok(Number.isInteger(hit.start) && Number.isInteger(hit.end) &&
      hit.start >= 0 && hit.end <= cp.length && hit.start < hit.end);
    return { ...hit, value: cp.slice(hit.start, hit.end).join('') };
  });
  assert.equal(matches.filter(h => h.type === 'PER' && h.value === 'Иван Петров').length, 2);
  assert.ok(matches.some(h => h.type === 'PER' && h.start === 2));
  assert.ok(matches.some(h => h.type === 'ORG' && h.value.includes('Ромашка')));
  assert.ok(matches.some(h => h.type === 'LOC' && h.value === 'Москву'));
  assert.equal((await post('{"text":"  "}')).status, 400);
  assert.equal((await post('{')).status, 400);
  const addr = '🚀 г. Ветроплеск, пр-т Фонарный, д. 6.';
  const addressRes = await post(JSON.stringify({ text: addr }));
  const address = (await addressRes.json()).findings.find(hit => hit.type === 'ADDRESS');
  assert.equal(address.source, 'yargy');
  assert.equal(Array.from(addr).slice(address.start, address.end).join(''), addr.slice(3, -1));
  assert.equal((await post(JSON.stringify({ text: '\ud800' }))).status, 400);
  assert.equal((await post(JSON.stringify({ text: 'x'.repeat(10001) }))).status, 413);
  assert.equal((await post(JSON.stringify({ text: 'я'.repeat(33000) }))).status, 413);
  assert.equal((await post(marker, 'text/plain')).status, 415);
  console.log('NER smoke passed');
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
