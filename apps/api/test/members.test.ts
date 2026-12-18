// Roles, invites, member changes and temporary-password resets through the real API
// (API_Documentation.md §5; PRD USR-1, USR-2). Test users use +2519173…, +2519174…, +2519175….
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import pg from 'pg';
import { inviteMemberResponseSchema, memberSchema, roleSchema, type Member, type Role } from '@obh/shared';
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
const app = buildApp({ healthPool: apiPool, apiPool, workerPool, auth });

const suffix = String(Math.floor(Math.random() * 1e5)).padStart(5, '0');
const OWNER = { fullName: 'Members Owner', phone: `+2519175${suffix}`, password: 'owner-test-pass' };
const OTHER_OWNER = { fullName: 'Other Owner', phone: `+2519174${suffix}`, password: 'other-owner-pass' };
const NEWCOMER_PHONE = `09173${suffix}`; // typed the local way; stored as +2519173…
const NEWCOMER_E164 = `+2519173${suffix}`;

let ownerId = '';
let otherOwnerId = '';
const accountIds: string[] = [];
let businessId = '';
let otherBusinessId = '';
let locationId = '';
let owner = '';
const created: string[] = []; // users created by invites

const api = (token?: string) => {
  const auth = (r: request.Test) => (token ? r.set('authorization', `Bearer ${token}`) : r);
  return {
    get: (path: string) => auth(request(app.server).get(`/api/v1${path}`)),
    post: (path: string, body: object = {}) => auth(request(app.server).post(`/api/v1${path}`)).send(body),
    patch: (path: string, body: object) => auth(request(app.server).patch(`/api/v1${path}`)).send(body),
    del: (path: string) => auth(request(app.server).delete(`/api/v1${path}`)),
  };
};
async function signIn(phoneNumber: string, password: string) {
  return request(app.server).post('/api/v1/auth/sign-in/phone-number').send({ phoneNumber, password });
}
async function tokenFor(phoneNumber: string, password: string) {
  const res = await signIn(phoneNumber, password);
  expect(res.status).toBe(200);
  return res.headers['set-auth-token'] as string;
}

let roles: Role[] = [];
const roleId = (name: string) => roles.find((r) => r.name === name)!.id;

beforeAll(async () => {
  await app.ready();
  ownerId = await createUserWithProfile(auth, workerPool, { ...OWNER, mustChangePassword: false });
  otherOwnerId = await createUserWithProfile(auth, workerPool, { ...OTHER_OWNER, mustChangePassword: false });
  const one = async (sql: string, params: unknown[]) => (await workerPool.query(sql, params)).rows[0].id as string;
  accountIds.push(await one(`insert into account (name, owner_user_id) values ('Members Test Group', $1) returning id`, [ownerId]));
  accountIds.push(await one(`insert into account (name, owner_user_id) values ('Other Test Group', $1) returning id`, [otherOwnerId]));
  businessId = await one(`insert into business (account_id, name) values ($1, 'Members Test Biz') returning id`, [accountIds[0]]);
  otherBusinessId = await one(`insert into business (account_id, name) values ($1, 'Other Owner Biz') returning id`, [accountIds[1]]);
  locationId = await one(`insert into location (business_id, name) values ($1, 'Shop 1') returning id`, [businessId]);
  owner = await tokenFor(OWNER.phone, OWNER.password);
});

afterAll(async () => {
  await app.close();
  const users = [ownerId, otherOwnerId, ...created].filter(Boolean);
  await ownerDb.query(`delete from membership where business_id in (select id from business where account_id = any($1))`, [accountIds]);
  await ownerDb.query(`delete from location where business_id in (select id from business where account_id = any($1))`, [accountIds]);
  await ownerDb.query(`delete from business where account_id = any($1)`, [accountIds]);
  await ownerDb.query(`delete from role_permission where role_id in (select id from role where account_id = any($1))`, [accountIds]);
  await ownerDb.query(`delete from role where account_id = any($1)`, [accountIds]);
  await ownerDb.query(`delete from account where id = any($1)`, [accountIds]);
  await ownerDb.query(`delete from profile where id = any($1)`, [users]);
  await ownerDb.query(`delete from auth."user" where id = any($1)`, [users]);
  await Promise.all([ownerDb.end(), apiPool.end(), authPool.end(), workerPool.end()]);
});

describe('roles (USR-1)', () => {
  it('gives the account its six standard roles, without the Owner role', async () => {
    const res = await api(owner).get('/roles');
    expect(res.status).toBe(200);
    roles = res.body.data.map((r: unknown) => roleSchema.parse(r));
    expect(roles.map((r) => r.name).sort()).toEqual(['Accountant', 'Assistant', 'Board member', 'Manager', 'Outside party', 'Staff']);
    // Day 20: outside parties reach only the records granted to them.
    expect(roles.find((r) => r.name === 'Outside party')!.permissions).toEqual([]);
    const staff = roles.find((r) => r.name === 'Staff')!;
    expect(staff.permissions).toContainEqual({ module: 'tasks', action: 'edit', scope: 'assigned' });
    // Asking again does not add duplicates.
    expect((await api(owner).get('/roles')).body.data).toHaveLength(6);
  });

  it('creates a custom role and replaces its permissions', async () => {
    const res = await api(owner).post('/roles', { name: 'Storekeeper', permissions: [{ module: 'units', action: 'view' }] });
    expect(res.status).toBe(201);
    const role = roleSchema.parse(res.body);
    expect(role).toMatchObject({ isSystem: false, permissions: [{ module: 'units', action: 'view', scope: 'all' }] });

    expect((await api(owner).post('/roles', { name: 'storekeeper', permissions: [] })).status).toBe(409);

    const changed = await api(owner).patch(`/roles/${role.id}`, {
      version: role.version, name: 'Store keeper',
      permissions: [{ module: 'units', action: 'view' }, { module: 'units', action: 'edit' }],
    });
    expect(changed.status).toBe(200);
    expect(changed.body.name).toBe('Store keeper');
    expect(changed.body.permissions.map((x: { action: string }) => x.action)).toEqual(['edit', 'view']);
    expect((await api(owner).patch(`/roles/${role.id}`, { version: role.version, name: 'Old' })).status).toBe(409);
  });

  it('keeps standard role names and never changes the Owner role', async () => {
    const manager = roles.find((r) => r.name === 'Manager')!;
    expect((await api(owner).patch(`/roles/${manager.id}`, { version: manager.version, name: 'Boss' })).status).toBe(400);
    const ownerRole = (await workerPool.query(`insert into role (account_id, name, is_system) values ($1, 'Owner', true) returning id`, [accountIds[0]])).rows[0].id;
    expect((await api(owner).patch(`/roles/${ownerRole}`, { version: 1, permissions: [] })).status).toBe(403);
  });

  it('refuses unknown modules', async () => {
    expect((await api(owner).post('/roles', { name: 'X', permissions: [{ module: 'payroll', action: 'view' }] })).status).toBe(400);
  });
});

describe('members (USR-1, USR-2)', () => {
  let newcomer: Member;
  let temporaryPassword = '';

  it('invites a new person: creates the login and returns a temporary password once', async () => {
    const res = await api(owner).post(`/businesses/${businessId}/members`, {
      phone: NEWCOMER_PHONE, fullName: 'New Manager', roleId: roleId('Manager'), canSeeMoney: false, locationIds: [locationId],
    });
    expect(res.status).toBe(201);
    const body = inviteMemberResponseSchema.parse(res.body);
    newcomer = body.member;
    created.push(newcomer.userId);
    temporaryPassword = body.temporaryPassword!;
    expect(temporaryPassword).toMatch(/^[a-hjkmnp-z2-9]{4}-[a-hjkmnp-z2-9]{4}-[a-hjkmnp-z2-9]{4}$/);
    expect(newcomer).toMatchObject({
      phone: NEWCOMER_E164, fullName: 'New Manager', roleName: 'Manager', canSeeMoney: false,
      locationIds: [locationId], mustChangePassword: true, isOwner: false, status: 'active',
    });

    // The person signs in with it and sees the business.
    const token = await tokenFor(NEWCOMER_E164, temporaryPassword);
    const me = (await api(token).get('/me')).body;
    expect(me.mustChangePassword).toBe(true);
    expect(me.memberships).toMatchObject([{ businessId, role: 'Manager', canSeeMoney: false }]);
  });

  it('lists the owner and the members', async () => {
    await workerPool.query(
      `insert into membership (user_id, business_id, role_id, can_see_money)
       values ($1, $2, (select id from role where account_id = $3 and name = 'Owner'), true)`, [ownerId, businessId, accountIds[0]]);
    const res = await api(owner).get(`/businesses/${businessId}/members`);
    expect(res.status).toBe(200);
    const members = res.body.data.map((m: unknown) => memberSchema.parse(m));
    expect(members.map((m: Member) => [m.roleName, m.isOwner])).toEqual([['Owner', true], ['Manager', false]]);
  });

  it('refuses a second invite, a bad phone, the Owner role and unknown locations', async () => {
    const invite = (body: object) => api(owner).post(`/businesses/${businessId}/members`, { fullName: 'X', roleId: roleId('Staff'), ...body });
    expect((await invite({ phone: NEWCOMER_E164 })).status).toBe(409);
    const badPhone = await invite({ phone: '12345' });
    expect(badPhone.status).toBe(400);
    expect(badPhone.body.error.details.fields[0].path).toBe('phone');
    const ownerRole = (await workerPool.query(`select id from role where account_id = $1 and name = 'Owner'`, [accountIds[0]])).rows[0].id;
    expect((await invite({ phone: '0917000000', roleId: ownerRole })).body.error.details.fields[0].path).toBe('roleId');
    expect((await invite({ phone: '0917000000', locationIds: [otherBusinessId] })).body.error.details.fields[0].path).toBe('locationIds');
  });

  it('only the owner invites, changes or resets members', async () => {
    const token = await tokenFor(NEWCOMER_E164, temporaryPassword);
    expect((await api(token).post(`/businesses/${businessId}/members`, { phone: '0917000001', fullName: 'X', roleId: roleId('Staff') })).status).toBe(403);
    expect((await api(token).patch(`/businesses/${businessId}/members/${newcomer.membershipId}`, { version: newcomer.version, canSeeMoney: true })).status).toBe(403);
    expect((await api(token).post(`/businesses/${businessId}/members/${newcomer.userId}/reset-password`)).status).toBe(403);
    expect((await api(token).post('/roles', { name: 'Mine', permissions: [] })).status).toBe(403);
  });

  it('changes money visibility and role, with a version check (USR-2)', async () => {
    const res = await api(owner).patch(`/businesses/${businessId}/members/${newcomer.membershipId}`, {
      version: newcomer.version, canSeeMoney: true, roleId: roleId('Accountant'), locationIds: null,
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ canSeeMoney: true, roleName: 'Accountant', locationIds: null, version: newcomer.version + 1 });
    const stale = await api(owner).patch(`/businesses/${businessId}/members/${newcomer.membershipId}`, { version: newcomer.version, canSeeMoney: false });
    expect(stale.status).toBe(409);
    newcomer = memberSchema.parse(res.body);

    const token = await tokenFor(NEWCOMER_E164, temporaryPassword);
    expect((await api(token).get('/me')).body.memberships[0]).toMatchObject({ role: 'Accountant', canSeeMoney: true });
  });

  it('resets the password: a new temporary one, and every old session ends', async () => {
    const oldToken = await tokenFor(NEWCOMER_E164, temporaryPassword);
    const res = await api(owner).post(`/businesses/${businessId}/members/${newcomer.userId}/reset-password`);
    expect(res.status).toBe(200);
    const fresh = res.body.temporaryPassword as string;
    expect(fresh).not.toBe(temporaryPassword);
    expect((await api(oldToken).get('/me')).status).toBe(401);
    expect((await signIn(NEWCOMER_E164, temporaryPassword)).status).toBe(401);
    const token = await tokenFor(NEWCOMER_E164, fresh);
    expect((await api(token).get('/me')).body.mustChangePassword).toBe(true);
    temporaryPassword = fresh;
  });

  it("will not reset the owner's password or that of someone who also works for another owner", async () => {
    expect((await api(owner).post(`/businesses/${businessId}/members/${ownerId}/reset-password`)).status).toBe(403);

    // The other owner invites the newcomer too: now he is not fully inside this owner's account.
    const otherToken = await tokenFor(OTHER_OWNER.phone, OTHER_OWNER.password);
    const otherRoles = (await api(otherToken).get('/roles')).body.data as Role[];
    const invite = await api(otherToken).post(`/businesses/${otherBusinessId}/members`, {
      phone: NEWCOMER_E164, fullName: 'Ignored', roleId: otherRoles.find((r) => r.name === 'Staff')!.id,
    });
    expect(invite.status).toBe(201);
    expect(invite.body.temporaryPassword).toBeNull(); // he already had a login
    const res = await api(owner).post(`/businesses/${businessId}/members/${newcomer.userId}/reset-password`);
    expect(res.status).toBe(403);
    await workerPool.query(`update membership set archived_at = now() where user_id = $1 and business_id = $2`, [newcomer.userId, otherBusinessId]);
  });

  it('removes a member (history kept) and can add them back', async () => {
    const res = await api(owner).del(`/businesses/${businessId}/members/${newcomer.membershipId}`);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('removed');
    const list = (await api(owner).get(`/businesses/${businessId}/members`)).body.data as Member[];
    expect(list.map((m) => m.userId)).not.toContain(newcomer.userId);
    const token = await tokenFor(NEWCOMER_E164, temporaryPassword);
    expect((await api(token).get('/me')).body.memberships).toEqual([]);

    const back = await api(owner).post(`/businesses/${businessId}/members`, { phone: NEWCOMER_E164, fullName: 'New Manager', roleId: roleId('Staff') });
    expect(back.status).toBe(201);
    expect(back.body.temporaryPassword).toBeNull();
    expect(back.body.member).toMatchObject({ membershipId: newcomer.membershipId, roleName: 'Staff', status: 'active' });
    expect((await api(owner).del(`/businesses/${businessId}/members/${(await api(owner).get(`/businesses/${businessId}/members`)).body.data[0].membershipId}`)).status).toBe(403);
  });
});
