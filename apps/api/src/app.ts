import Fastify, { type FastifyInstance } from 'fastify';
import type pg from 'pg';
import type { HealthResponse } from '@obh/shared';

export const API_VERSION = '0.1.0';

export function buildApp(opts: { pool: pg.Pool; logger?: boolean }): FastifyInstance {
  const app = Fastify({ logger: opts.logger ?? false });

  app.register(
    async (v1) => {
      // GET /api/v1/health — used by the uptime monitor (API_Documentation.md, section 12)
      v1.get('/health', async (_req, reply) => {
        let db: HealthResponse['db'] = 'ok';
        try {
          await opts.pool.query('select 1');
        } catch {
          db = 'down';
        }
        const body: HealthResponse = { status: db === 'ok' ? 'ok' : 'degraded', db, version: API_VERSION };
        return reply.code(db === 'ok' ? 200 : 503).send(body);
      });
    },
    { prefix: '/api/v1' },
  );

  return app;
}
