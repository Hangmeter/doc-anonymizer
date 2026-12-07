'use strict';

const { readFileSync } = require('node:fs');
const { normalizeFindings } = require('./ner-pilot');

const MAX_BYTES = 65_536;
const MAX_CODE_POINTS = 10_000;
const SIZE_ERROR = { error: 'input_too_large' };
const INVALID = { error: 'invalid_request' };
const NAMES = new Set(['PER', 'LOC']);

function loadTrustedTls(env) {
  return {
    key: readFileSync(env.NER_TLS_KEY),
    cert: readFileSync(env.NER_TLS_CERT),
    ca: readFileSync(env.NER_TLS_CLIENT_CA),
    minVersion: 'TLSv1.2',
    requestCert: true,
    rejectUnauthorized: true,
  };
}

async function registerTrustedNer(app, { detect }) {
  app.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const { socket } = request.raw;
    // Доверяем только TLS-сокету, не заголовкам прокси или адресам клиента.
    if (!socket.encrypted || socket.authorized !== true) {
      return reply.code(403).send({ error: 'forbidden' });
    }
    if (request.headers['sec-fetch-site'] === 'cross-site' ||
        request.headers['sec-fetch-site'] === 'same-site') {
      return reply.code(403).send({ error: 'forbidden' });
    }
  });
  app.setErrorHandler((error, _request, reply) => {
    if (error.statusCode === 413) return reply.code(413).send(SIZE_ERROR);
    const status = error.statusCode === 415 ? 415 : 400;
    return reply.code(status).send(INVALID);
  });
  app.get('/api/ner/config', async () => ({ maxCodePoints: MAX_CODE_POINTS, maxBytes: MAX_BYTES }));
  app.post('/api/ner/detect', { bodyLimit: MAX_BYTES }, async (request, reply) => {
    const bodyType = request.headers['content-type']?.split(';')[0].trim().toLowerCase();
    if (bodyType !== 'application/json') return reply.code(415).send(INVALID);
    const body = request.body;
    if (!body || typeof body !== 'object' || Object.keys(body).length !== 1 ||
        typeof body.text !== 'string' || !body.text.trim() || /[\u0000\uD800-\uDFFF]/u.test(body.text) ||
        Object.keys(request.query).length) {
      return reply.code(400).send(INVALID);
    }
    // Проверяем также заново сериализованное тело, которое получит Python.
    if ([...body.text].length > MAX_CODE_POINTS || Buffer.byteLength(JSON.stringify({ text: body.text })) > MAX_BYTES) {
      return reply.code(413).send(SIZE_ERROR);
    }
    try {
      const findings = normalizeFindings(body.text, await detect(body.text), NAMES);
      return { offsetUnit: 'utf-16', findings };
    } catch {
      return reply.code(503).send({ error: 'ner_unavailable' });
    }
  });
}

module.exports = { loadTrustedTls, registerTrustedNer };
