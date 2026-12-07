'use strict';

const path = require('node:path');
const Fastify = require('fastify');
const fastifyStatic = require('@fastify/static');
const { Pool } = require('pg');
const { createNerDetector, registerNerPilot } = require('./ner-pilot');

function buildApp({ pool, logger = false, nerPilot = false, detectNer = createNerDetector() } = {}) {
  const app = Fastify({ logger, logController: new Fastify.LogController({ disableRequestLogging: true }) });
  const db = pool ?? new Pool({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 5432),
    user: process.env.DB_USER,
    database: process.env.DB_NAME,
    password: process.env.DB_PASSWORD,
    connectionTimeoutMillis: 2_000,
    query_timeout: 2_000,
    statement_timeout: 2_000,
  });

  if (!pool) {
    db.on('error', () => app.log.warn('Соединение с PostgreSQL потеряно'));
    app.addHook('onClose', () => db.end());
  }

  app.get('/api/health', async (_request, reply) => {
    // Проверка готовности должна отражать доступность БД, а не только HTTP-сервера.
    reply.header('Cache-Control', 'no-store');
    try {
      await db.query('SELECT 1');
      return { status: 'ok' };
    } catch {
      return reply.code(503).send({ status: 'unavailable' });
    }
  });

  if (nerPilot) app.register(registerNerPilot, { detect: detectNer });
  app.register(fastifyStatic, { root: path.join(__dirname, 'public') });
  return app;
}

async function start() {
  const app = buildApp({ logger: true, nerPilot: process.env.NER_PILOT_ENABLED === '1' });
  const close = () => app.close().catch(() => {
    app.log.error('Не удалось штатно остановить приложение');
    process.exitCode = 1;
  });
  process.once('SIGINT', close);
  process.once('SIGTERM', close);
  try {
    await app.listen({
      host: process.env.HOST || '127.0.0.1',
      port: Number(process.env.PORT || 3000),
    });
  } catch (error) {
    app.log.error(error, 'Не удалось запустить HTTP-сервер');
    process.exitCode = 1;
    await close();
  }
}

if (require.main === module) start();

module.exports = { buildApp };
