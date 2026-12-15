import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import pg from 'pg';
import { healthResponseSchema } from '@obh/shared';
import { buildApp } from '../src/app.ts';

const DATABASE_URL =
  process.env.DATABASE_URL ?? 'postgres://obh:obh_dev_password@127.0.0.1:54320/obh_dev?sslmode=disable';

describe('GET /api/v1/health', () => {
  describe('with the local database running', () => {
    const pool = new pg.Pool({ connectionString: DATABASE_URL });
    const app = buildApp({ healthPool: pool });
    beforeAll(() => app.ready());
    afterAll(async () => {
      await app.close();
      await pool.end();
    });

    it('returns 200 with db ok', async () => {
      const res = await request(app.server).get('/api/v1/health');
      expect(res.status).toBe(200);
      expect(healthResponseSchema.parse(res.body)).toEqual({ status: 'ok', db: 'ok', version: '0.1.0' });
    });
  });

  describe('when the database cannot be reached', () => {
    const pool = new pg.Pool({
      connectionString: 'postgres://nobody:nothing@127.0.0.1:1/none',
      connectionTimeoutMillis: 500,
    });
    const app = buildApp({ healthPool: pool });
    beforeAll(() => app.ready());
    afterAll(async () => {
      await app.close();
      await pool.end();
    });

    it('returns 503 with db down', async () => {
      const res = await request(app.server).get('/api/v1/health');
      expect(res.status).toBe(503);
      expect(res.body).toMatchObject({ status: 'degraded', db: 'down' });
    });
  });
});
