'use strict';

const fixtures = require('./tools/ner-pilot-fixtures.json');
const catalog = new Map(fixtures.map(({ id, source }) => [id, source]));
const types = new Map([['PER', 'natasha'], ['ORG', 'natasha'], ['LOC', 'natasha'], ['ADDRESS', 'yargy']]);
const NER_URL = 'http://ner-service:8000/detect';

function normalizeFindings(text, data, allowedTypes) {
  if (data?.offsetUnit !== 'unicode-code-point' || !Array.isArray(data.findings) || data.findings.length > 200) {
    throw new Error('INVALID_NER_RESPONSE');
  }
  // Python считает кодовые точки; JS хранит позиции в единицах UTF-16.
  const offsets = [0];
  for (const char of text) offsets.push(offsets[offsets.length - 1] + char.length);
  const seen = new Set();
  const findings = [];
  for (const hit of data.findings) {
    if (!hit || !types.has(hit.type) || (allowedTypes && !allowedTypes.has(hit.type)) || types.get(hit.type) !== hit.source ||
        !Number.isSafeInteger(hit.start) || !Number.isSafeInteger(hit.end) ||
        hit.start < 0 || hit.end <= hit.start || hit.end >= offsets.length) {
      throw new Error('INVALID_NER_RESPONSE');
    }
    const start = offsets[hit.start];
    const end = offsets[hit.end];
    const key = hit.type + ':' + start + ':' + end;
    if (seen.has(key)) continue;
    seen.add(key);
    findings.push({ type: hit.type, start, end, source: hit.source });
  }
  return findings;
}

function createNerDetector(fetchImpl = globalThis.fetch, namesOnly = false) {
  return async function detect(text) {
    const response = await fetchImpl(namesOnly ? NER_URL + '-names' : NER_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
      redirect: 'error',
      signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) throw new Error('NER_UNAVAILABLE');
    return response.json();
  };
}

async function registerNerPilot(app, { detect }) {
  app.addHook('onRequest', (_request, reply, done) => {
    reply.header('Cache-Control', 'no-store');
    done();
  });
  app.setErrorHandler((error, _request, reply) => {
    const code = error.statusCode === 413 ? 413 : error.statusCode === 415 ? 415 : 400;
    reply.code(code).send({ error: 'invalid_request' });
  });
  app.get('/api/ner-pilot/fixtures', async () => ({
    fixtures: Array.from(catalog, ([id, text]) => ({ id, text })),
  }));

  app.post('/api/ner-pilot/detect', { bodyLimit: 512 }, async (request, reply) => {
    const body = request.body;
    if (request.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') return reply.code(415).send({ error: 'invalid_request' });
    if (!body || typeof body !== 'object' || Object.keys(body).length !== 1 ||
        typeof body.fixtureId !== 'string' || !catalog.has(body.fixtureId) ||
        Object.keys(request.query).length) {
      return reply.code(400).send({ error: 'invalid_fixture' });
    }
    try {
      const text = catalog.get(body.fixtureId);
      const findings = normalizeFindings(text, await detect(text));
      return { offsetUnit: 'utf-16', findings };
    } catch {
      return reply.code(503).send({ error: 'ner_unavailable' });
    }
  });
}

module.exports = { createNerDetector, normalizeFindings, registerNerPilot };
