// The OpenAPI reference (/api/docs, /api/docs/json) that Postman imports.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import pg from 'pg';
import { buildApp } from '../src/app.ts';
import { createAuth } from '../src/auth.ts';

const url = (user: string, pass: string) => `postgres://${user}:${pass}@127.0.0.1:54320/obh_dev?sslmode=disable`;
const apiPool = new pg.Pool({ connectionString: process.env.API_DATABASE_URL ?? url('obh_api', 'obh_api_dev') });
const authPool = new pg.Pool({ connectionString: process.env.AUTH_DATABASE_URL ?? url('obh_auth', 'obh_auth_dev') });
const workerPool = new pg.Pool({ connectionString: process.env.WORKER_DATABASE_URL ?? url('obh_worker', 'obh_worker_dev') });
const auth = createAuth({
  authPool, apiPool, secret: 'test-secret-test-secret-test-secret-123', baseURL: 'http://localhost:3000',
  webOrigin: 'http://localhost:5173',
});

const withDocs = buildApp({ healthPool: apiPool, apiPool, workerPool, auth, docsServerUrl: 'http://localhost:3000' });
const withoutDocs = buildApp({ healthPool: apiPool, apiPool, auth });

beforeAll(async () => {
  await Promise.all([withDocs.ready(), withoutDocs.ready()]);
});
afterAll(async () => {
  await Promise.all([withDocs.close(), withoutDocs.close()]);
  await Promise.all([apiPool.end(), authPool.end(), workerPool.end()]);
});

describe('OpenAPI reference', () => {
  it('serves an OpenAPI 3.1 file listing our routes and the auth endpoints', async () => {
    const res = await request(withDocs.server).get('/api/docs/json');
    expect(res.status).toBe(200);
    const spec = res.body;
    expect(spec.openapi).toBe('3.1.0');
    expect(spec.servers).toEqual([{ url: 'http://localhost:3000' }]);
    expect(Object.keys(spec.paths)).toEqual(
      expect.arrayContaining([
        '/api/v1/health',
        '/api/v1/me',
        '/api/v1/auth/sign-in/phone-number',
        '/api/v1/auth/change-password',
        '/api/v1/auth/sign-out',
        '/api/v1/auth/get-session',
        '/api/v1/templates',
        '/api/v1/businesses',
        '/api/v1/businesses/{businessId}',
        '/api/v1/businesses/{businessId}/modules',
        '/api/v1/businesses/{businessId}/locations/{locationId}',
        '/api/v1/businesses/{businessId}/checklist/{itemId}',
        '/api/v1/roles',
        '/api/v1/roles/{roleId}',
        '/api/v1/businesses/{businessId}/members',
        '/api/v1/businesses/{businessId}/members/{membershipId}',
        '/api/v1/businesses/{businessId}/members/{userId}/reset-password',
        '/api/v1/businesses/{businessId}/escalations',
        '/api/v1/businesses/{businessId}/escalations/{escalationId}',
        '/api/v1/businesses/{businessId}/escalations/{escalationId}/decision',
        '/api/v1/businesses/{businessId}/activity',
        '/api/v1/businesses/{businessId}/tasks',
        '/api/v1/businesses/{businessId}/tasks/{taskId}',
        '/api/v1/businesses/{businessId}/tasks/{taskId}/complete',
      ]),
    );
    // The Better Auth catch-all is hidden; the hand-written entries describe it instead.
    expect(Object.keys(spec.paths).some((p) => p.includes('*'))).toBe(false);
    expect(spec.components.securitySchemes.bearerAuth).toEqual({ type: 'http', scheme: 'bearer' });
    expect(spec.paths['/api/v1/auth/sign-in/phone-number'].post.security).toEqual([]);
    const meOk = spec.paths['/api/v1/me'].get.responses['200'].content['application/json'].schema;
    expect(meOk.required).toEqual(expect.arrayContaining(['mustChangePassword', 'memberships']));
    expect(spec.paths['/api/v1/me'].get.responses['401']).toBeDefined();
  });

  it('serves the Swagger UI page', async () => {
    const res = await request(withDocs.server).get('/api/docs/');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
  });

  it('is not served when docs are switched off (production)', async () => {
    expect((await request(withoutDocs.server).get('/api/docs/json')).status).toBe(404);
    expect((await request(withoutDocs.server).get('/api/docs')).status).toBe(404);
  });

  it('leaves responses unchanged: /me still returns the shared error shape', async () => {
    const res = await request(withDocs.server).get('/api/v1/me');
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: { code: 'UNAUTHENTICATED', message: 'Please sign in.', details: {} } });
  });
});
