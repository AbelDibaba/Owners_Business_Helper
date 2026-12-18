// Businesses from templates, modules, locations and the setup checklist, through the real API
// (API_Documentation.md §4; PRD BUS-1, BUS-2, BUS-3, CHK-1). Test users use +2519176… / +2519177….
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import pg from 'pg';
import { businessSchema, checklistItemSchema, locationSchema, templateSchema, type Business } from '@obh/shared';
import { uuidv7 } from '@obh/shared/server';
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

const suffix = String(Math.floor(Math.random() * 1e5)).padStart(5, '0');
const OWNER = { fullName: 'Biz Owner', phone: `+2519177${suffix}`, password: 'owner-test-pass' };
const MANAGER = { fullName: 'Biz Manager', phone: `+2519176${suffix}`, password: 'manager-test-pass' };
const IMPORT_AND_SALES = '01930000-0000-7000-8000-000000000001';
const BLANK = '01930000-0000-7000-8000-000000000004';

let ownerId = '';
let managerId = '';
let accountId = '';
let managerRole = '';
let owner = '';
let manager = '';

const api = (token: string) => ({
  get: (path: string) => request(app.server).get(`/api/v1${path}`).set('authorization', `Bearer ${token}`),
  post: (path: string, body: object) => request(app.server).post(`/api/v1${path}`).set('authorization', `Bearer ${token}`).send(body),
  patch: (path: string, body: object) => request(app.server).patch(`/api/v1${path}`).set('authorization', `Bearer ${token}`).send(body),
  put: (path: string, body: object) => request(app.server).put(`/api/v1${path}`).set('authorization', `Bearer ${token}`).send(body),
  del: (path: string) => request(app.server).delete(`/api/v1${path}`).set('authorization', `Bearer ${token}`),
});
async function tokenFor(phoneNumber: string, password: string) {
  const res = await request(app.server).post('/api/v1/auth/sign-in/phone-number').send({ phoneNumber, password });
  expect(res.status).toBe(200);
  return res.headers['set-auth-token'] as string;
}
async function createBusiness(body: object) {
  const res = await api(owner).post('/businesses', body);
  expect(res.status).toBe(201);
  return businessSchema.parse(res.body);
}

beforeAll(async () => {
  await app.ready();
  ownerId = await createUserWithProfile(auth, workerPool, { ...OWNER, mustChangePassword: false });
  managerId = await createUserWithProfile(auth, workerPool, { ...MANAGER, mustChangePassword: false, createdBy: ownerId });
  const one = async (sql: string, params: unknown[]) => (await workerPool.query(sql, params)).rows[0].id as string;
  accountId = await one(`insert into account (name, owner_user_id) values ('Biz Test Group', $1) returning id`, [ownerId]);
  managerRole = await one(`insert into role (account_id, name) values ($1, 'Manager') returning id`, [accountId]);
  owner = await tokenFor(OWNER.phone, OWNER.password);
  manager = await tokenFor(MANAGER.phone, MANAGER.password);
});

afterAll(async () => {
  await app.close();
  const ids = [ownerId, managerId].filter(Boolean);
  const biz = `(select id from business where account_id = $1)`;
  await ownerDb.query(`delete from setup_checklist_item where business_id in ${biz}`, [accountId]);
  await ownerDb.query(`delete from business_module where business_id in ${biz}`, [accountId]);
  await ownerDb.query(`delete from pipeline_stage where pipeline_def_id in (select id from pipeline_def where business_id in ${biz})`, [accountId]);
  await ownerDb.query(`delete from pipeline_def where business_id in ${biz}`, [accountId]);
  await ownerDb.query(`delete from list_option where business_id in ${biz}`, [accountId]);
  await ownerDb.query(`delete from location where business_id in ${biz}`, [accountId]);
  await ownerDb.query(`delete from membership where business_id in ${biz}`, [accountId]);
  await ownerDb.query(`delete from business where account_id = $1`, [accountId]);
  await ownerDb.query(`delete from role where account_id = $1`, [accountId]);
  await ownerDb.query(`delete from account where id = $1`, [accountId]);
  await ownerDb.query(`delete from profile where id = any($1)`, [ids]);
  await ownerDb.query(`delete from auth."user" where id = any($1)`, [ids]);
  await Promise.all([ownerDb.end(), apiPool.end(), authPool.end(), workerPool.end()]);
});

describe('templates', () => {
  it('lists the four built-in templates in order', async () => {
    const res = await api(owner).get('/templates');
    expect(res.status).toBe(200);
    const templates = res.body.data.map((t: unknown) => templateSchema.parse(t));
    expect(templates.filter((t: { builtIn: boolean }) => t.builtIn).map((t: { name: string }) => t.name)).toEqual([
      'Import and sales', 'Distribution', 'Structured organization', 'Blank',
    ]);
    expect(templates[0].modules).toContain('pipelines');
    expect(templates[0].checklist).toContain('Import permit');
  });

  it('needs a signed-in user', async () => {
    expect((await request(app.server).get('/api/v1/templates')).status).toBe(401);
  });
});

describe('creating a business (BUS-1, CHK-1)', () => {
  let ev: Business;

  it('creates it from a template with modules, checklist, locations and the owner as member', async () => {
    ev = await createBusiness({
      name: 'Biz EV', templateId: IMPORT_AND_SALES, runMode: 'managed', fiscalYearStart: '07-08',
      locations: [{ name: 'Bole showroom', type: 'showroom', town: 'Addis Ababa' }],
    });
    expect(ev).toMatchObject({ name: 'Biz EV', sector: 'Import and sales', templateId: IMPORT_AND_SALES, status: 'registering', runMode: 'managed', version: 1 });

    const modules = (await api(owner).get(`/businesses/${ev.id}/modules`)).body.data;
    expect(modules).toHaveLength(10);
    expect(modules.filter((m: { enabled: boolean }) => m.enabled).map((m: { module: string }) => m.module))
      .toEqual(['escalations', 'tasks', 'money', 'contacts', 'documents', 'notes', 'calendar', 'reports', 'pipelines', 'units']);

    const checklist = (await api(owner).get(`/businesses/${ev.id}/checklist`)).body.data;
    expect(checklist.map((i: { title: string }) => i.title)).toEqual([
      'Trade name and registration', 'TIN', 'Trade license', 'Import permit', 'Bank account',
      'Showroom or warehouse lease', 'Insurance', 'First staff hired',
    ]);

    const locations = (await api(owner).get(`/businesses/${ev.id}/locations`)).body.data;
    expect(locations).toMatchObject([{ name: 'Bole showroom', type: 'showroom', town: 'Addis Ababa', isActive: true }]);

    const me = (await api(owner).get('/me')).body;
    expect(me.memberships.find((m: { businessId: string }) => m.businessId === ev.id)).toMatchObject({ role: 'Owner', canSeeMoney: true });
  });

  it('starts as active when the business already operates', async () => {
    const drinks = await createBusiness({ name: 'Biz Drinks', templateId: BLANK, alreadyOperating: true });
    expect(drinks.status).toBe('active');
    const modules = (await api(owner).get(`/businesses/${drinks.id}/modules`)).body.data;
    expect(modules.filter((m: { enabled: boolean }) => m.enabled).map((m: { module: string }) => m.module)).toEqual(['escalations', 'tasks', 'notes']);
  });

  it('returns the same business when the same id is sent again (safe retry)', async () => {
    const id = uuidv7();
    const first = await createBusiness({ id, name: 'Biz Retry' });
    const again = await api(owner).post('/businesses', { id, name: 'Biz Retry' });
    expect(again.status).toBe(200);
    expect(again.body.id).toBe(first.id);
    expect((await api(owner).get('/businesses')).body.data.filter((b: Business) => b.name === 'Biz Retry')).toHaveLength(1);
  });

  it('refuses bad input with the field problems', async () => {
    const res = await api(owner).post('/businesses', { name: '', fiscalYearStart: '13-01' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details.fields.map((f: { path: string }) => f.path)).toEqual(expect.arrayContaining(['name', 'fiscalYearStart']));
  });

  it('refuses an unknown template', async () => {
    const res = await api(owner).post('/businesses', { name: 'Biz X', templateId: uuidv7() });
    expect(res.status).toBe(400);
    expect(res.body.error.details.fields[0].path).toBe('templateId');
  });

  it('only an account owner can create businesses', async () => {
    const res = await api(manager).post('/businesses', { name: 'Not mine' });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  describe('managing it', () => {
    beforeAll(async () => {
      await workerPool.query(`insert into membership (user_id, business_id, role_id) values ($1, $2, $3)`, [managerId, ev.id, managerRole]);
    });

    it('lets a manager read it but not change it', async () => {
      expect((await api(manager).get(`/businesses/${ev.id}`)).status).toBe(200);
      expect((await api(manager).get(`/businesses/${ev.id}/checklist`)).status).toBe(200);
      const res = await api(manager).patch(`/businesses/${ev.id}`, { version: 1, name: 'Hacked' });
      expect(res.status).toBe(403);
      expect((await api(manager).put(`/businesses/${ev.id}/modules`, { modules: [{ module: 'money', enabled: false }] })).status).toBe(403);
      expect((await api(manager).post(`/businesses/${ev.id}/locations`, { name: 'Mine' })).status).toBe(403);
    });

    it('hides businesses the user has no part in', async () => {
      const other = await createBusiness({ name: 'Biz Hidden' });
      expect((await api(manager).get(`/businesses/${other.id}`)).status).toBe(404);
      expect((await api(manager).get('/businesses')).body.data.map((b: Business) => b.id)).toEqual([ev.id]);
      expect((await api(owner).get('/businesses/not-a-uuid')).status).toBe(404);
    });

    it('updates details and status, with a version check (BUS-3)', async () => {
      const res = await api(owner).patch(`/businesses/${ev.id}`, { version: ev.version, status: 'active', tin: '0012345678' });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ status: 'active', tin: '0012345678', version: ev.version + 1 });

      const stale = await api(owner).patch(`/businesses/${ev.id}`, { version: ev.version, name: 'Old copy' });
      expect(stale.status).toBe(409);
      expect(stale.body.error.code).toBe('VERSION_CONFLICT');
      expect(stale.body.error.details.current).toMatchObject({ name: 'Biz EV', version: ev.version + 1 });
    });

    it('switches modules on and off (BUS-2)', async () => {
      const res = await api(owner).put(`/businesses/${ev.id}/modules`, {
        modules: [{ module: 'units', enabled: false }, { module: 'calendar', enabled: true }],
      });
      expect(res.status).toBe(200);
      const byName = Object.fromEntries(res.body.data.map((m: { module: string; enabled: boolean }) => [m.module, m.enabled]));
      expect(byName.units).toBe(false);
      expect(byName.calendar).toBe(true);
      expect((await api(owner).put(`/businesses/${ev.id}/modules`, { modules: [{ module: 'payroll', enabled: true }] })).status).toBe(400);
    });

    it('adds, edits and archives locations', async () => {
      const created = await api(owner).post(`/businesses/${ev.id}/locations`, { name: 'Modjo warehouse', type: 'warehouse' });
      expect(created.status).toBe(201);
      const loc = locationSchema.parse(created.body);
      const edited = await api(owner).patch(`/businesses/${ev.id}/locations/${loc.id}`, { version: loc.version, town: 'Modjo' });
      expect(edited.body).toMatchObject({ town: 'Modjo', version: loc.version + 1 });
      expect((await api(owner).del(`/businesses/${ev.id}/locations/${loc.id}`)).status).toBe(200);
      const names = (await api(owner).get(`/businesses/${ev.id}/locations`)).body.data.map((l: { name: string }) => l.name);
      expect(names).not.toContain('Modjo warehouse');
    });

    it('ticks and unticks checklist items, and adds new ones', async () => {
      const [first] = (await api(owner).get(`/businesses/${ev.id}/checklist`)).body.data.map((i: unknown) => checklistItemSchema.parse(i));
      const ticked = await api(owner).patch(`/businesses/${ev.id}/checklist/${first.id}`, { version: first.version, done: true });
      expect(ticked.status).toBe(200);
      expect(ticked.body.doneAt).toBeTruthy();
      expect(ticked.body.doneBy).toBe(ownerId);
      const unticked = await api(owner).patch(`/businesses/${ev.id}/checklist/${first.id}`, { version: ticked.body.version, done: false });
      expect(unticked.body).toMatchObject({ doneAt: null, doneBy: null });

      const added = await api(owner).post(`/businesses/${ev.id}/checklist`, { title: 'EEPA certificate', dueDate: '2027-01-15' });
      expect(added.status).toBe(201);
      expect(added.body).toMatchObject({ title: 'EEPA certificate', dueDate: '2027-01-15', doneAt: null });
      expect((await api(manager).patch(`/businesses/${ev.id}/checklist/${first.id}`, { version: unticked.body.version, done: true })).status).toBe(403);
    });

    it('archives the business; it leaves the list but stays readable', async () => {
      const victim = await createBusiness({ name: 'Biz Closing' });
      const res = await api(owner).del(`/businesses/${victim.id}`);
      expect(res.status).toBe(200);
      expect(res.body.archivedAt).toBeTruthy();
      const active = (await api(owner).get('/businesses')).body.data.map((b: Business) => b.id);
      expect(active).not.toContain(victim.id);
      const all = (await api(owner).get('/businesses?includeArchived=true')).body.data.map((b: Business) => b.id);
      expect(all).toContain(victim.id);
      expect((await api(owner).get(`/businesses/${victim.id}`)).status).toBe(200);
    });
  });
});

describe('colour, icon and hold-to-confirm amount (Database_Design.md `business`)', () => {
  it('uses slate, building and 500,000 ETB when nothing is chosen', async () => {
    const b = await createBusiness({ name: 'Plain Shop', templateId: BLANK });
    expect(b.color).toBe('slate');
    expect(b.icon).toBe('building');
    expect(b.settings.holdToConfirmAbove).toBe(500_000);
  });

  it('keeps the colour and icon the creator picks', async () => {
    const b = await createBusiness({ name: 'Blue Bajaj', templateId: IMPORT_AND_SALES, color: 'blue', icon: 'bajaj' });
    expect([b.color, b.icon]).toEqual(['blue', 'bajaj']);
    const list = await api(owner).get('/businesses');
    expect(list.body.data.find((x: Business) => x.id === b.id)).toMatchObject({ color: 'blue', icon: 'bajaj' });
  });

  it('refuses a colour or icon outside the lists', async () => {
    const res = await api(owner).post('/businesses', { name: 'Red Shop', color: 'red', icon: 'rocket' });
    expect(res.status).toBe(400);
    const paths = res.body.error.details.fields.map((f: { path: string }) => f.path);
    expect(paths).toEqual(expect.arrayContaining(['color', 'icon']));
  });

  it('the owner changes colour, icon and the hold amount; other settings are kept', async () => {
    const b = await createBusiness({ name: 'Changing Shop' });
    const raw = await ownerDb.query(
      `update business set settings = settings || '{"other": 1}' where id = $1 returning version`, [b.id]);
    const res = await api(owner).patch(`/businesses/${b.id}`, {
      version: raw.rows[0].version, color: 'violet', icon: 'store', settings: { holdToConfirmAbove: 250_000 },
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ color: 'violet', icon: 'store', settings: { holdToConfirmAbove: 250_000 } });
    const stored = await ownerDb.query(`select settings from business where id = $1`, [b.id]);
    expect(stored.rows[0].settings).toEqual({ other: 1, holdToConfirmAbove: 250_000 });

    const bad = await api(owner).patch(`/businesses/${b.id}`, { version: res.body.version, settings: { holdToConfirmAbove: -1 } });
    expect(bad.status).toBe(400);
  });

  it('the database itself refuses an unknown colour', async () => {
    const b = await createBusiness({ name: 'Check Shop' });
    await expect(ownerDb.query(`update business set color = 'red' where id = $1`, [b.id])).rejects.toThrow(/business_color_check/);
  });
});
