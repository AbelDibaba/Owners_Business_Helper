// Money log through the real API: record, list, foreign currency, duplicate check, money
// visibility (a staff member records without seeing others' entries), corrections, archive,
// module off, and category lists (API_Documentation.md §6, §13; PRD MNY-1, USR-2, CNF-6, BUS-2).
// Test users use +2519150… to +2519154….
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import pg from 'pg';
import { listOptionSchema, moneyEntrySchema, type ListOption, type MoneyEntry } from '@obh/shared';
import { uuidv7 } from '@obh/shared/server';
import { buildApp } from '../src/app.ts';
import { createAuth } from '../src/auth.ts';
import { createUserWithProfile } from '../src/users.ts';
import { withUser } from '../src/db.ts';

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
const people = {
  owner: { fullName: 'Money Owner', phone: `+2519154${suffix}`, password: 'owner-test-pass' },
  accountant: { fullName: 'Money Accountant', phone: `+2519153${suffix}`, password: 'accountant-test-pass' },
  abebe: { fullName: 'Abebe Staff', phone: `+2519152${suffix}`, password: 'abebe-test-pass' },
  kebede: { fullName: 'Kebede Staff', phone: `+2519151${suffix}`, password: 'kebede-test-pass' },
  board: { fullName: 'Money Board', phone: `+2519150${suffix}`, password: 'board-test-pass' },
};
type Who = keyof typeof people;
const ids = { owner: '', accountant: '', abebe: '', kebede: '', board: '' };
const tokens = { owner: '', accountant: '', abebe: '', kebede: '', board: '' };
let accountId = '';
let businessId = '';
let locationId = '';
let today = '';

const api = (who: Who) => {
  const t = (r: request.Test) => r.set('authorization', `Bearer ${tokens[who]}`);
  return {
    get: (path: string) => t(request(app.server).get(`/api/v1${path}`)),
    post: (path: string, body: object = {}) => t(request(app.server).post(`/api/v1${path}`)).send(body),
    patch: (path: string, body: object) => t(request(app.server).patch(`/api/v1${path}`)).send(body),
    del: (path: string) => t(request(app.server).delete(`/api/v1${path}`)),
  };
};
const money = (path = '') => `/businesses/${businessId}/money-entries${path}`;
async function record(who: Who, body: object) {
  const res = await api(who).post(money(), body);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return moneyEntrySchema.parse(res.body);
}
const amounts = (res: request.Response) => (res.body.data as MoneyEntry[]).map((e) => e.amount.amount);
let categories: { in: ListOption[]; out: ListOption[] };

beforeAll(async () => {
  await app.ready();
  for (const [key, p] of Object.entries(people)) {
    ids[key as Who] = await createUserWithProfile(auth, workerPool, { ...p, mustChangePassword: false });
  }
  const one = async (sql: string, params: unknown[]) => (await workerPool.query(sql, params)).rows[0].id as string;
  accountId = await one(`insert into account (name, owner_user_id) values ('Money Test Group', $1) returning id`, [ids.owner]);
  const role = async (name: string, perms: string[]) => {
    const id = await one(`insert into role (account_id, name) values ($1, $2) returning id`, [accountId, name]);
    for (const p of perms) {
      const [module, action] = p.split('.');
      await workerPool.query(`insert into role_permission (role_id, module, action) values ($1, $2, $3)`, [id, module, action]);
    }
    return id;
  };
  const roles = {
    accountant: await role('Accountant', ['money.view', 'money.create', 'money.edit']),
    staff: await role('Staff', ['money.view', 'money.create']),
    board: await role('Board member', ['reports.view']),
  };
  for (const [key, p] of Object.entries(people)) {
    const res = await request(app.server).post('/api/v1/auth/sign-in/phone-number').send({ phoneNumber: p.phone, password: p.password });
    tokens[key as Who] = res.headers['set-auth-token'] as string;
  }
  // The owner creates the business from the Distribution template, so it gets that template's categories.
  const created = await api('owner').post('/businesses', {
    name: 'Money Drinks', templateId: '01930000-0000-7000-8000-000000000002', locations: [{ name: 'Hawassa store' }],
  });
  expect(created.status).toBe(201);
  businessId = created.body.id;
  locationId = (await api('owner').get(`/businesses/${businessId}/locations`)).body.data[0].id;
  const member = (who: Who, roleId: string, seesMoney: boolean) =>
    workerPool.query(`insert into membership (user_id, business_id, role_id, can_see_money) values ($1, $2, $3, $4)`,
      [ids[who], businessId, roleId, seesMoney]);
  await member('accountant', roles.accountant, true);
  await member('abebe', roles.staff, false);
  await member('kebede', roles.staff, false);
  await member('board', roles.board, true);
  const list = async (dir: 'in' | 'out') => (await api('owner').get(`/businesses/${businessId}/lists/money_category_${dir}`)).body.data;
  categories = { in: await list('in'), out: await list('out') };
  today = (await ownerDb.query(`select (now() at time zone 'Africa/Addis_Ababa')::date::text as d`)).rows[0].d;
});

afterAll(async () => {
  await app.close();
  const users = Object.values(ids);
  await ownerDb.query(`delete from notification where activity_id in (select id from activity where business_id = $1)`, [businessId]);
  await ownerDb.query(`delete from record_follower where business_id = $1`, [businessId]);
  await ownerDb.query(`delete from activity where business_id = $1`, [businessId]);
  await ownerDb.query(`delete from money_entry where business_id = $1`, [businessId]);
  await ownerDb.query(`delete from list_option where business_id = $1`, [businessId]);
  await ownerDb.query(`delete from location where business_id = $1`, [businessId]);
  await ownerDb.query(`delete from setup_checklist_item where business_id = $1`, [businessId]);
  await ownerDb.query(`delete from business_module where business_id = $1`, [businessId]);
  await ownerDb.query(`delete from membership where business_id = $1`, [businessId]);
  await ownerDb.query(`delete from business where account_id = $1`, [accountId]);
  await ownerDb.query(`delete from role_permission where role_id in (select id from role where account_id = $1)`, [accountId]);
  await ownerDb.query(`delete from role where account_id = $1`, [accountId]);
  await ownerDb.query(`delete from account where id = $1`, [accountId]);
  await ownerDb.query(`delete from profile where id = any($1)`, [users]);
  await ownerDb.query(`delete from auth."user" where id = any($1)`, [users]);
  await Promise.all([ownerDb.end(), apiPool.end(), authPool.end(), workerPool.end()]);
});

describe('categories (BUS-2)', () => {
  it('a new business gets its template\'s in and out categories', () => {
    expect(categories.in.map((c) => c.value)).toEqual(['shop_sales', 'credit_collected', 'empties_deposit', 'other_income']);
    expect(categories.out.map((c) => c.value)).toContain('plant_purchase');
    expect(categories.in[0]).toMatchObject({ labelEn: 'Shop sales', labelAm: 'ለሱቆች ሽያጭ', isActive: true });
  });

  it('the owner adds, renames and hides a category; hidden ones are left out unless asked for', async () => {
    const added = await api('owner').post(`/businesses/${businessId}/lists/money_category_out`, { labelEn: 'Phone cards' });
    expect(added.status).toBe(201);
    const opt = listOptionSchema.parse(added.body);
    expect(opt).toMatchObject({ value: 'phone_cards', labelEn: 'Phone cards', isActive: true });
    expect(opt.sortOrder).toBeGreaterThan(categories.out.at(-1)!.sortOrder);

    const renamed = await api('owner').patch(`/businesses/${businessId}/lists/money_category_out/${opt.id}`,
      { version: opt.version, labelEn: 'Airtime', labelAm: 'የአየር ሰዓት', isActive: false });
    expect(renamed.status).toBe(200);
    expect(renamed.body).toMatchObject({ labelEn: 'Airtime', isActive: false, value: 'phone_cards' });

    const visible = await api('owner').get(`/businesses/${businessId}/lists/money_category_out`);
    expect(visible.body.data.map((o: ListOption) => o.id)).not.toContain(opt.id);
    const all = await api('owner').get(`/businesses/${businessId}/lists/money_category_out?includeInactive=true`);
    expect(all.body.data.map((o: ListOption) => o.id)).toContain(opt.id);

    const again = await api('owner').post(`/businesses/${businessId}/lists/money_category_out`, { labelEn: 'Phone cards' });
    expect(again.status).toBe(409);
  });

  it('only the owner edits lists; members can read them', async () => {
    expect((await api('accountant').post(`/businesses/${businessId}/lists/money_category_in`, { labelEn: 'Tips' })).status).toBe(403);
    expect((await api('abebe').get(`/businesses/${businessId}/lists/money_category_in`)).status).toBe(200);
  });
});

describe('recording money (MNY-1)', () => {
  it('the owner records money in; date defaults to today in Addis Ababa', async () => {
    const e = await record('owner', {
      direction: 'in', amount: '12000', channel: 'cash', categoryId: categories.in[0]!.id, locationId, description: 'Shop sales',
    });
    expect(e).toMatchObject({
      businessId, direction: 'in', entryDate: today, amount: { amount: '12000.00', currency: 'ETB' }, amountEtb: '12000.00',
      fxRate: null, channel: 'cash', category: { value: 'shop_sales' }, location: { id: locationId, name: 'Hawassa store' },
      enteredBy: { id: ids.owner, name: 'Money Owner' }, sourceType: 'owner',
    });
  });

  it('sending the same id again returns the entry instead of a duplicate', async () => {
    const id = uuidv7();
    expect((await api('owner').post(money(), { id, direction: 'out', amount: '77', entryDate: '2026-01-02' })).status).toBe(201);
    const again = await api('owner').post(money(), { id, direction: 'out', amount: '77', entryDate: '2026-01-02' });
    expect(again.status).toBe(200);
    expect(again.body.id).toBe(id);
  });

  it('a foreign currency needs an ETB rate, and the ETB amount is worked out', async () => {
    const noRate = await api('owner').post(money(), { direction: 'out', amount: '1000', currency: 'USD', channel: 'bank' });
    expect(noRate.status).toBe(400);
    expect(noRate.body.error.details.fields[0].path).toBe('fxRate');
    const e = await record('owner', { direction: 'out', amount: '1000', currency: 'USD', fxRate: '131.5', channel: 'bank' });
    expect(e).toMatchObject({ amount: { amount: '1000.00', currency: 'USD' }, amountEtb: '131500.00' });
    expect(Number(e.fxRate)).toBe(131.5);
  });

  it('rejects bad amounts, a category of the other direction, and another business\'s location', async () => {
    expect((await api('owner').post(money(), { direction: 'in', amount: '0' })).status).toBe(400);
    expect((await api('owner').post(money(), { direction: 'in', amount: '-5' })).status).toBe(400);
    const wrongDir = await api('owner').post(money(), { direction: 'in', amount: '50', categoryId: categories.out[0]!.id });
    expect(wrongDir.status).toBe(400);
    expect(wrongDir.body.error.details.fields[0].path).toBe('categoryId');
    const wrongLoc = await api('owner').post(money(), { direction: 'in', amount: '50', locationId: uuidv7() });
    expect(wrongLoc.body.error.details.fields[0].path).toBe('locationId');
  });

  it('people without money.create cannot record', async () => {
    expect((await api('board').post(money(), { direction: 'in', amount: '10' })).status).toBe(403);
  });
});

describe('duplicate check (CNF-6)', () => {
  it('the same business, day, direction and amount needs "save anyway"', async () => {
    await record('owner', { direction: 'in', amount: '4500', channel: 'telebirr', entryDate: '2026-02-10' });
    const dup = await api('owner').post(money(), { direction: 'in', amount: '4500', channel: 'cash', entryDate: '2026-02-10' });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('DUPLICATE_SUSPECTED');
    expect(dup.body.error.details.hiddenMatches).toBe(0);
    expect(dup.body.error.details.matches[0]).toMatchObject({ amount: { amount: '4500.00' }, channel: 'telebirr' });

    // Another day, or the other direction, is not a duplicate.
    expect((await api('owner').post(money(), { direction: 'in', amount: '4500', entryDate: '2026-02-11' })).status).toBe(201);
    expect((await api('owner').post(money(), { direction: 'out', amount: '4500', entryDate: '2026-02-10' })).status).toBe(201);

    const saved = await api('owner').post(money(), { direction: 'in', amount: '4500', entryDate: '2026-02-10', confirmDuplicate: true });
    expect(saved.status).toBe(201);
  });

  it('with a related record, only entries for that record count', async () => {
    const rel = { recordType: 'pipeline_record', recordId: uuidv7() };
    await record('owner', { direction: 'out', amount: '45000', entryDate: '2026-02-12', related: rel });
    const other = await api('owner').post(money(), {
      direction: 'out', amount: '45000', entryDate: '2026-02-12', related: { recordType: 'pipeline_record', recordId: uuidv7() },
    });
    expect(other.status).toBe(201);
    expect((await api('owner').post(money(), { direction: 'out', amount: '45000', entryDate: '2026-02-12', related: rel })).status).toBe(409);
  });

  it('a staff member is warned about others\' entries without seeing them', async () => {
    await record('accountant', { direction: 'in', amount: '3300', entryDate: '2026-02-13', description: 'Secret detail' });
    const dup = await api('abebe').post(money(), { direction: 'in', amount: '3300', entryDate: '2026-02-13' });
    expect(dup.status).toBe(409);
    expect(dup.body.error.details).toEqual({ matches: [], hiddenMatches: 1 });
  });
});

describe('money visibility (USR-2, agreed on Day 11)', () => {
  let abebes: MoneyEntry;

  it('Abebe records sales without money visibility', async () => {
    abebes = await record('abebe', { direction: 'in', amount: '1500', channel: 'cash', entryDate: '2026-03-01' });
    await record('abebe', { direction: 'in', amount: '2500', channel: 'telebirr', entryDate: '2026-03-01' });
    await record('kebede', { direction: 'in', amount: '9000', channel: 'cash', entryDate: '2026-03-01' });
    expect(abebes).toMatchObject({ sourceType: 'staff', enteredBy: { id: ids.abebe }, amount: { amount: '1500.00' } });
  });

  it('he sees only his own entries (so his totals are his own); the owner and accountant see all', async () => {
    const day = '?from=2026-03-01&to=2026-03-01';
    expect(amounts(await api('abebe').get(money(day))).sort()).toEqual(['1500.00', '2500.00']);
    expect(amounts(await api('kebede').get(money(day)))).toEqual(['9000.00']);
    expect(amounts(await api('owner').get(money(day))).sort()).toEqual(['1500.00', '2500.00', '9000.00']);
    expect(amounts(await api('accountant').get(money(day)))).toHaveLength(3);
    expect((await api('kebede').get(money(`/${abebes.id}`))).status).toBe(404);
  });

  it('he cannot correct or archive entries, even his own; the accountant can', async () => {
    expect((await api('abebe').patch(money(`/${abebes.id}`), { version: abebes.version, amount: '1600' })).status).toBe(403);
    expect((await api('abebe').del(money(`/${abebes.id}`))).status).toBe(403);
    const fixed = await api('accountant').patch(money(`/${abebes.id}`), { version: abebes.version, amount: '1600', channel: 'bank' });
    expect(fixed.status).toBe(200);
    expect(fixed.body).toMatchObject({ amount: { amount: '1600.00' }, amountEtb: '1600.00', channel: 'bank', version: abebes.version + 1 });
    const stale = await api('owner').patch(money(`/${abebes.id}`), { version: abebes.version, amount: '1700' });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('VERSION_CONFLICT');
  });

  it('activity on an entry is visible only to people who can see the entry', async () => {
    const seen = (who: Who) => withUser(apiPool, ids[who], async (db) =>
      (await db.query(`select count(*)::int as n from activity where record_id = $1`, [abebes.id])).rows[0].n as number);
    expect(await seen('abebe')).toBeGreaterThan(0);
    expect(await seen('kebede')).toBe(0);
  });
});

describe('filters, correction, archive and module off', () => {
  it('filters by direction and channel', async () => {
    const day = 'from=2026-02-10&to=2026-02-10';
    const outs = await api('owner').get(money(`?${day}&direction=out`));
    expect((outs.body.data as MoneyEntry[]).every((e) => e.direction === 'out')).toBe(true);
    const tele = await api('owner').get(money(`?${day}&channel=telebirr`));
    expect(amounts(tele)).toEqual(['4500.00']);
  });

  it('changing the direction checks the category against the new direction', async () => {
    const e = await record('owner', { direction: 'in', amount: '800', entryDate: '2026-04-01', categoryId: categories.in[0]!.id });
    const res = await api('owner').patch(money(`/${e.id}`), { version: e.version, direction: 'out' });
    expect(res.status).toBe(400);
    const ok = await api('owner').patch(money(`/${e.id}`), { version: e.version, direction: 'out', categoryId: categories.out[0]!.id });
    expect(ok.status).toBe(200);
  });

  it('archiving hides the entry from the list', async () => {
    const e = await record('owner', { direction: 'out', amount: '650', entryDate: '2026-04-02' });
    const res = await api('owner').del(money(`/${e.id}`));
    expect(res.status).toBe(200);
    expect(res.body.archivedAt).not.toBeNull();
    expect(amounts(await api('owner').get(money('?from=2026-04-02&to=2026-04-02')))).toEqual([]);
  });

  it('with the Money module off nobody records, but entries stay readable', async () => {
    await ownerDb.query(`update business_module set enabled = false where business_id = $1 and module = 'money'`, [businessId]);
    const res = await api('owner').post(money(), { direction: 'in', amount: '10', entryDate: '2026-04-03' });
    expect(res.status).toBe(422);
    expect(res.body.error.details.rule).toBe('module_off');
    expect((await api('owner').get(money())).status).toBe(200);
    await ownerDb.query(`update business_module set enabled = true where business_id = $1 and module = 'money'`, [businessId]);
  });
});
