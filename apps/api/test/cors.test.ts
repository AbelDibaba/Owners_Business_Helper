// CORS for staging: only the web app's origin may call the API from a browser, and it can read
// the sign-in token header (Architecture §9 "strict CORS", §10 staging; agreed on Day 10).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import pg from 'pg';
import { buildApp } from '../src/app.ts';

const DATABASE_URL =
  process.env.DATABASE_URL ?? 'postgres://obh:obh_dev_password@127.0.0.1:54320/obh_dev?sslmode=disable';
const WEB = 'https://owners-business-helper.example.workers.dev';

describe('CORS', () => {
  const pool = new pg.Pool({ connectionString: DATABASE_URL });
  const app = buildApp({ healthPool: pool, corsOrigin: WEB });
  beforeAll(() => app.ready());
  afterAll(async () => {
    await app.close();
    await pool.end();
  });

  it('answers the browser preflight for the web app', async () => {
    const res = await request(app.server)
      .options('/api/v1/health')
      .set('origin', WEB)
      .set('access-control-request-method', 'PATCH')
      .set('access-control-request-headers', 'authorization,content-type');
    expect(res.status).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe(WEB);
    expect(res.headers['access-control-allow-methods']).toContain('PATCH');
    expect(res.headers['access-control-allow-headers']).toContain('authorization');
  });

  it('lets the web app read the sign-in token header', async () => {
    const res = await request(app.server).get('/api/v1/health').set('origin', WEB);
    expect(res.headers['access-control-allow-origin']).toBe(WEB);
    expect(res.headers['access-control-expose-headers']).toBe('set-auth-token');
  });

  it('gives other websites no access', async () => {
    const res = await request(app.server).get('/api/v1/health').set('origin', 'https://evil.example');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
});
