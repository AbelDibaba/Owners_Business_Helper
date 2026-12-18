// Login and /me through the real API, Better Auth and the restricted database users.
// Users are created with unique test phone numbers and removed afterwards.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import pg from 'pg';
import { meResponseSchema } from '@obh/shared';
import { buildApp } from '../src/app.ts';
import { createAuth } from '../src/auth.ts';
import { createUserWithProfile } from '../src/users.ts';

const url = (user: string, pass: string) => `postgres://${user}:${pass}@127.0.0.1:54320/obh_dev?sslmode=disable`;
const ownerDb = new pg.Pool({ connectionString: process.env.DATABASE_URL ?? url('obh', 'obh_dev_password') });
const apiPool = new pg.Pool({ connectionString: process.env.API_DATABASE_URL ?? url('obh_api', 'obh_api_dev') });
const authPool = new pg.Pool({ connectionString: process.env.AUTH_DATABASE_URL ?? url('obh_auth', 'obh_auth_dev') });
const workerPool = new pg.Pool({ connectionString: process.env.WORKER_DATABASE_URL ?? url('obh_worker', 'obh_worker_dev') });

const auth = createAuth({
  authPool, apiPool, secret: 'test-secret-test-secret-test-secret-123', baseURL: 'http://localhost:3000',
  webOrigin: 'http://localhost:5173',
});
const app = buildApp({ healthPool: apiPool, apiPool, auth });

// Random test numbers in +2519178xxxxx, away from the dev seed and the database tests.
const suffix = String(Math.floor(Math.random() * 1e5)).padStart(5, '0');
const OWNER = { fullName: 'Test Owner', phone: `+2519178${suffix}`, password: 'owner-test-pass' };
const MANAGER = { fullName: 'Test Manager', phone: `+2519179${suffix}`, password: 'temp-pass-123' };
let ownerId = '';
let managerId = '';
let accountId = '';

async function signIn(phoneNumber: string, password: string) {
  return request(app.server).post('/api/v1/auth/sign-in/phone-number').send({ phoneNumber, password });
}
async function tokenFor(phoneNumber: string, password: string) {
  const res = await signIn(phoneNumber, password);
  expect(res.status).toBe(200);
  return res.headers['set-auth-token'] as string;
}
const me = (token?: string) => {
  const r = request(app.server).get('/api/v1/me');
  return token ? r.set('authorization', `Bearer ${token}`) : r;
};

beforeAll(async () => {
  await app.ready();
  ownerId = await createUserWithProfile(auth, workerPool, { ...OWNER, mustChangePassword: false });
  managerId = await createUserWithProfile(auth, workerPool, { ...MANAGER, mustChangePassword: true, createdBy: ownerId });
  const one = async (sql: string, params: unknown[]) => (await workerPool.query(sql, params)).rows[0].id as string;
  accountId = await one(`insert into account (name, owner_user_id) values ('Test Group', $1) returning id`, [ownerId]);
  const managerRole = await one(`insert into role (account_id, name) values ($1, 'Manager') returning id`, [accountId]);
  await workerPool.query(`insert into role_permission (role_id, module, action) values ($1, 'tasks', 'view')`, [managerRole]);
  const ev = await one(`insert into business (account_id, name) values ($1, 'Test EV') returning id`, [accountId]);
  await one(`insert into business (account_id, name) values ($1, 'Test Drinks') returning id`, [accountId]);
  await workerPool.query(`insert into membership (user_id, business_id, role_id) values ($1, $2, $3)`,
    [managerId, ev, managerRole]);
});

afterAll(async () => {
  await app.close();
  const ids = [ownerId, managerId].filter(Boolean);
  await ownerDb.query(`delete from membership where user_id = any($1)`, [ids]);
  await ownerDb.query(`delete from role_permission where role_id in (select id from role where account_id = $1)`, [accountId]);
  await ownerDb.query(`delete from role where account_id = $1`, [accountId]);
  await ownerDb.query(`delete from business where account_id = $1`, [accountId]);
  await ownerDb.query(`delete from account where id = $1`, [accountId]);
  await ownerDb.query(`delete from profile where id = any($1)`, [ids]);
  await ownerDb.query(`delete from auth."user" where id = any($1)`, [ids]);
  await Promise.all([ownerDb.end(), apiPool.end(), authPool.end(), workerPool.end()]);
});

describe('sign-in with phone and password', () => {
  it('returns a session token in the set-auth-token header', async () => {
    const res = await signIn(OWNER.phone, OWNER.password);
    expect(res.status).toBe(200);
    expect(res.headers['set-auth-token']).toBeTruthy();
  });

  it('gives the same answer for a wrong password and an unknown phone', async () => {
    const wrongPassword = await signIn(OWNER.phone, 'not-the-password');
    const unknownPhone = await signIn('+251917899999', 'not-the-password');
    expect(wrongPassword.status).toBe(401);
    expect(unknownPhone.status).toBe(401);
    expect(wrongPassword.body.code).toBe(unknownPhone.body.code);
  });

  it('refuses phone numbers not in international form', async () => {
    expect((await signIn('0911000001', OWNER.password)).status).toBe(400);
  });

  it('does not let anyone sign themselves up', async () => {
    const res = await request(app.server).post('/api/v1/auth/sign-up/email')
      .send({ email: 'someone@example.com', password: 'whatever-123', name: 'Someone' });
    expect(res.status).not.toBe(200);
  });
});

describe('GET /api/v1/me', () => {
  it('needs a signed-in user', async () => {
    const res = await me();
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: { code: 'UNAUTHENTICATED', message: 'Please sign in.', details: {} } });
  });

  it('shows the owner every business with every permission', async () => {
    const res = await me(await tokenFor(OWNER.phone, OWNER.password));
    expect(res.status).toBe(200);
    const body = meResponseSchema.parse(res.body);
    expect(body).toMatchObject({ id: ownerId, fullName: 'Test Owner', mustChangePassword: false,
      account: { id: accountId, name: 'Test Group', isOwner: true } });
    expect(body.memberships.map((m) => m.businessName)).toEqual(['Test Drinks', 'Test EV']);
    for (const m of body.memberships) expect(m).toMatchObject({ role: 'Owner', canSeeMoney: true, permissions: ['*'] });
  });

  it('shows a manager only their business, their permissions and the temporary password flag', async () => {
    const res = await me(await tokenFor(MANAGER.phone, MANAGER.password));
    const body = meResponseSchema.parse(res.body);
    expect(body.mustChangePassword).toBe(true);
    expect(body.account).toEqual({ id: accountId, name: 'Test Group', isOwner: false });
    expect(body.memberships).toEqual([
      { businessId: expect.any(String), businessName: 'Test EV', role: 'Manager', canSeeMoney: false,
        permissions: ['tasks.view'], contactId: null },
    ]);
  });
});

describe('changing the temporary password and signing out', () => {
  it('clears mustChangePassword after the user changes their own password', async () => {
    const token = await tokenFor(MANAGER.phone, MANAGER.password);
    const res = await request(app.server).post('/api/v1/auth/change-password')
      .set('authorization', `Bearer ${token}`)
      .send({ currentPassword: MANAGER.password, newPassword: 'manager-own-pass', revokeOtherSessions: true });
    expect(res.status).toBe(200);
    const after = await me(await tokenFor(MANAGER.phone, 'manager-own-pass'));
    expect(after.body.mustChangePassword).toBe(false);
    expect((await signIn(MANAGER.phone, MANAGER.password)).status).toBe(401); // old password gone
  });

  it('ends the session on sign-out', async () => {
    const token = await tokenFor(OWNER.phone, OWNER.password);
    const out = await request(app.server).post('/api/v1/auth/sign-out').set('authorization', `Bearer ${token}`).send({});
    expect(out.status).toBe(200);
    expect((await me(token)).status).toBe(401);
  });
});
