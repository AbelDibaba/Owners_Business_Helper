// The owner's Today screen through the real API (Day 21): Waiting for me (open escalations where the
// person decides, urgent first), Due and overdue (tasks due today or earlier: the owner sees every
// business's, others their own; shipments past or within 2 days of a stage's day limit; documents
// expiring within 30 days), Money today in ETB per business and channel (own entries only without money
// visibility), and "Where I am" narrowing by location (PRD "Today screen"; API_Documentation.md §3).
// Test users use +2519200… to +2519202….
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import pg from 'pg';
import {
  businessCardsResponseSchema, etDate, moneyTodayResponseSchema, todayResponseSchema, type BusinessCardsResponse, type DueItem, type TodayResponse,
} from '@obh/shared';
import { buildApp } from '../src/app.ts';
import { createAuth } from '../src/auth.ts';
import { createUserWithProfile } from '../src/users.ts';
import { uuidv7 } from '@obh/shared/server';

const url = (user: string, pass: string) => `postgres://${user}:${pass}@127.0.0.1:54320/obh_dev?sslmode=disable`;
const ownerDb = new pg.Pool({ connectionString: process.env.DATABASE_URL ?? url('obh', 'obh_dev_password') });
const apiPool = new pg.Pool({ connectionString: process.env.API_DATABASE_URL ?? url('obh_api', 'obh_api_dev') });
const authPool = new pg.Pool({ connectionString: process.env.AUTH_DATABASE_URL ?? url('obh_auth', 'obh_auth_dev') });
const workerPool = new pg.Pool({ connectionString: process.env.WORKER_DATABASE_URL ?? url('obh_worker', 'obh_worker_dev') });
const secret = 'test-secret-test-secret-test-secret-123';
const auth = createAuth({ authPool, apiPool, secret, baseURL: 'http://localhost:3000', webOrigin: 'http://localhost:5173' });
const app = buildApp({ healthPool: apiPool, apiPool, workerPool, auth, secret });

const suffix = String(Math.floor(Math.random() * 1e5)).padStart(5, '0');
const people = {
  owner: { fullName: 'Dash Owner', phone: `+2519200${suffix}`, password: 'owner-test-pass' },
  manager: { fullName: 'Dash Manager', phone: `+2519201${suffix}`, password: 'manager-test-pass' },
  clerk: { fullName: 'Dash Clerk', phone: `+2519202${suffix}`, password: 'clerk-test-pass' },
};
type Who = keyof typeof people;
const ids = { owner: '', manager: '', clerk: '' };
const tokens = { owner: '', manager: '', clerk: '' };
let accountId = '';
let evId = '';
let drinksId = '';
let warehouse = '';
let depot = '';
let today = '';

const api = (who: Who) => {
  const t = (r: request.Test) => r.set('authorization', `Bearer ${tokens[who]}`);
  return {
    get: (path: string) => t(request(app.server).get(`/api/v1${path}`)),
    post: (path: string, body: object = {}) => t(request(app.server).post(`/api/v1${path}`)).send(body),
  };
};
const ev = (path: string) => `/businesses/${evId}${path}`;
const dayOffset = async (n: number) =>
  (await ownerDb.query(`select ((now() at time zone 'Africa/Addis_Ababa')::date + $1::int)::text as d`, [n])).rows[0].d as string;
const todayOf = async (who: Who, query = '') => {
  const res = await api(who).get(`/dashboard/today${query}`);
  expect(res.status).toBe(200);
  return todayResponseSchema.parse(res.body) as TodayResponse;
};
const titles = (items: DueItem[], type: DueItem['type']) => items.filter((i) => i.type === type).map((i) => i.title);

beforeAll(async () => {
  await app.ready();
  for (const [key, p] of Object.entries(people)) {
    ids[key as Who] = await createUserWithProfile(auth, workerPool, { ...p, mustChangePassword: false });
  }
  const one = async (sql: string, params: unknown[]) => (await workerPool.query(sql, params)).rows[0].id as string;
  accountId = await one(`insert into account (name, owner_user_id) values ('Dash Test Group', $1) returning id`, [ids.owner]);
  const role = async (name: string, perms: string[]) => {
    const id = await one(`insert into role (account_id, name) values ($1, $2) returning id`, [accountId, name]);
    for (const p of perms) {
      const [module, action] = p.split('.');
      await workerPool.query(`insert into role_permission (role_id, module, action) values ($1, $2, $3)`, [id, module, action]);
    }
    return id;
  };
  const managerRole = await role('Manager', ['escalations.view', 'escalations.create', 'escalations.approve', 'tasks.view', 'money.view', 'money.create', 'pipelines.view']);
  const clerkRole = await role('Clerk', ['escalations.create', 'tasks.view', 'money.create']);
  for (const [key, p] of Object.entries(people)) {
    const res = await request(app.server).post('/api/v1/auth/sign-in/phone-number').send({ phoneNumber: p.phone, password: p.password });
    tokens[key as Who] = res.headers['set-auth-token'] as string;
  }
  evId = (await api('owner').post('/businesses', { name: 'Dash EV', templateId: '01930000-0000-7000-8000-000000000001' })).body.id;
  drinksId = (await api('owner').post('/businesses', { name: 'Dash Drinks', templateId: '01930000-0000-7000-8000-000000000002' })).body.id;
  for (const biz of [evId, drinksId]) {
    await workerPool.query(`insert into membership (user_id, business_id, role_id, can_see_money) values ($1, $2, $3, true)`, [ids.manager, biz, managerRole]);
    await workerPool.query(`insert into membership (user_id, business_id, role_id, can_see_money) values ($1, $2, $3, false)`, [ids.clerk, biz, clerkRole]);
  }
  warehouse = (await api('owner').post(ev('/locations'), { name: 'Modjo warehouse', type: 'warehouse' })).body.id;
  depot = (await api('owner').post(`/businesses/${drinksId}/locations`, { name: 'Hawassa depot', type: 'store' })).body.id;
  today = await dayOffset(0);
});

afterAll(async () => {
  await app.close();
  const users = Object.values(ids);
  const biz = [evId, drinksId];
  await ownerDb.query(`delete from notification where user_id = any($1)`, [users]);
  await ownerDb.query(`delete from activity where account_id = $1 or business_id = any($2)`, [accountId, biz]);
  await ownerDb.query(`delete from document where business_id = any($1)`, [biz]);
  await ownerDb.query(`delete from money_entry where business_id = any($1)`, [biz]);
  await ownerDb.query(`delete from task where account_id = $1`, [accountId]);
  await ownerDb.query(`delete from escalation where business_id = any($1)`, [biz]);
  await ownerDb.query(`delete from stage_event where pipeline_record_id in (select id from pipeline_record where business_id = any($1))`, [biz]);
  await ownerDb.query(`update purchase_order set pipeline_record_id = null where business_id = any($1)`, [biz]);
  await ownerDb.query(`delete from pipeline_record where business_id = any($1)`, [biz]);
  await ownerDb.query(`delete from purchase_order_line where purchase_order_id in (select id from purchase_order where business_id = any($1))`, [biz]);
  await ownerDb.query(`delete from purchase_order where business_id = any($1)`, [biz]);
  await ownerDb.query(`delete from unit_movement where unit_id in (select id from unit where business_id = any($1))`, [biz]);
  await ownerDb.query(`delete from unit where business_id = any($1)`, [biz]);
  await ownerDb.query(`delete from product where business_id = any($1)`, [biz]);
  await ownerDb.query(`delete from contact where business_id = any($1)`, [biz]);
  await ownerDb.query(`delete from pipeline_stage where pipeline_def_id in (select id from pipeline_def where business_id = any($1))`, [biz]);
  await ownerDb.query(`delete from pipeline_def where business_id = any($1)`, [biz]);
  await ownerDb.query(`delete from list_option where account_id = $1`, [accountId]);
  await ownerDb.query(`delete from location where business_id = any($1)`, [biz]);
  await ownerDb.query(`delete from setup_checklist_item where business_id = any($1)`, [biz]);
  await ownerDb.query(`delete from business_module where business_id = any($1)`, [biz]);
  await ownerDb.query(`delete from membership where business_id = any($1)`, [biz]);
  await ownerDb.query(`delete from private.sequence_counter where business_id = any($1)`, [biz]);
  await ownerDb.query(`delete from business where account_id = $1`, [accountId]);
  await ownerDb.query(`delete from role_permission where role_id in (select id from role where account_id = $1)`, [accountId]);
  await ownerDb.query(`delete from role where account_id = $1`, [accountId]);
  await ownerDb.query(`delete from account where id = $1`, [accountId]);
  await ownerDb.query(`delete from profile where id = any($1)`, [users]);
  await ownerDb.query(`delete from auth."user" where id = any($1)`, [users]);
  await Promise.all([ownerDb.end(), apiPool.end(), authPool.end(), workerPool.end()]);
});

describe('waiting for me', () => {
  it('lists open escalations for people who decide, urgent first; amounts only for money-seers', async () => {
    expect((await api('clerk').post(ev('/escalations'), { type: 'approval', title: 'Pay the clearing agent', amount: '5000', priority: 'urgent' })).status).toBe(201);
    expect((await api('manager').post(`/businesses/${drinksId}/escalations`, { type: 'problem', title: 'Broken fridge' })).status).toBe(201);
    const closed = await api('manager').post(ev('/escalations'), { type: 'info', title: 'Already handled' });
    await workerPool.query(`update escalation set status = 'closed' where id = $1`, [closed.body.id]);

    const owner = await todayOf('owner');
    expect(owner.date).toBe(today);
    expect(owner.etDate).toBe(etDate(today));
    expect(owner.waitingForMe.map((w) => w.title)).toEqual(['Pay the clearing agent', 'Broken fridge']);
    expect(owner.waitingForMe[0]).toMatchObject({
      type: 'escalation', businessName: 'Dash EV', priority: 'urgent', amount: { amount: '5000.00', currency: 'ETB' },
      raisedBy: { name: 'Dash Clerk' },
    });
    expect((await todayOf('manager')).waitingForMe).toHaveLength(2);
    expect((await todayOf('clerk')).waitingForMe).toEqual([]); // the clerk doesn't decide
    expect((await todayOf('owner', `?businessId=${drinksId}`)).waitingForMe.map((w) => w.title)).toEqual(['Broken fridge']);
  });
});

describe('due and overdue', () => {
  it('tasks due today or earlier: the owner sees every business\'s, others the ones assigned to them', async () => {
    const add = async (businessId: string | null, title: string, dueIn: number, assignee: Who | null) =>
      api('owner').post(`/businesses/${businessId ?? 'general'}/tasks`, {
        title, dueDate: await dayOffset(dueIn), assigneeUserId: assignee ? ids[assignee] : null,
      });
    expect((await add(evId, 'Call the clearing agent', -2, 'clerk')).status).toBe(201);
    await add(drinksId, 'Count the empties', 0, 'manager');
    await add(evId, 'Next week job', 3, 'clerk');
    await add(null, 'Renew my licence', -1, null);
    const done = await add(evId, 'Done already', -5, 'clerk');
    await workerPool.query(`update task set status = 'done' where id = $1`, [done.body.id]);

    const owner = await todayOf('owner');
    expect(titles(owner.dueAndOverdue, 'task')).toEqual(['Call the clearing agent', 'Renew my licence', 'Count the empties']);
    const first = owner.dueAndOverdue.find((i) => i.title === 'Call the clearing agent')!;
    expect(first).toMatchObject({ overdue: true, businessName: 'Dash EV', assignee: { name: 'Dash Clerk' } });
    expect(owner.dueAndOverdue.find((i) => i.title === 'Renew my licence')).toMatchObject({ businessId: null, overdue: true });
    expect(owner.dueAndOverdue.find((i) => i.title === 'Count the empties')).toMatchObject({ overdue: false });

    expect(titles((await todayOf('clerk')).dueAndOverdue, 'task')).toEqual(['Call the clearing agent']);
    expect(titles((await todayOf('manager')).dueAndOverdue, 'task')).toEqual(['Count the empties']);
    // A business filter leaves out General tasks.
    expect(titles((await todayOf('owner', `?businessId=${evId}`)).dueAndOverdue, 'task')).toEqual(['Call the clearing agent']);
  });

  it('shipments past, or within 2 days of, their stage\'s day limit', async () => {
    const pipelines = (await api('owner').get(ev('/pipelines'))).body.data as { id: string; codePrefix: string; stages: { id: string; name: string }[] }[];
    const sh = pipelines.find((p) => p.codePrefix === 'SH')!;
    const modjo = sh.stages.find((s) => s.name === 'At Modjo')!;
    await workerPool.query(`update pipeline_stage set max_days = 5 where id = $1`, [modjo.id]);
    const ship = async (title: string, daysAgo: number) => {
      const r = await api('owner').post(ev('/records'), { pipelineId: sh.id, title });
      expect((await api('owner').post(ev(`/records/${r.body.id}/stage-events`), { stageId: modjo.id })).status).toBe(201);
      await workerPool.query(`update pipeline_record set current_stage_since = now() - make_interval(days => $2) where id = $1`, [r.body.id, daysAgo]);
      return r.body.id as string;
    };
    await ship('Stuck batch', 7); // limit 2 days ago
    await ship('Nearly due batch', 4); // limit tomorrow
    await ship('Fresh batch', 0); // limit in 5 days: not shown

    const items = (await todayOf('owner')).dueAndOverdue.filter((i) => i.type === 'stage_limit');
    expect(items.map((i) => i.title)).toEqual(['Stuck batch', 'Nearly due batch']);
    expect(items[0]).toMatchObject({ stage: 'At Modjo', overdue: true, limitDate: await dayOffset(-2) });
    expect(items[1]).toMatchObject({ overdue: false, limitDate: await dayOffset(1) });
    expect(items[0]!.type === 'stage_limit' && items[0]!.code).toMatch(/^SH-\d+/);
    // Shipments are read by every member of the business (the standing "members read" rule).
    expect(titles((await todayOf('manager')).dueAndOverdue, 'stage_limit')).toHaveLength(2);
    expect(titles((await todayOf('clerk', `?businessId=${drinksId}`)).dueAndOverdue, 'stage_limit')).toEqual([]);
  });

  it('documents expiring within 30 days, expired ones included; overdue items come first', async () => {
    const doc = async (title: string, expiresIn: number) =>
      workerPool.query(
        `insert into document (id, business_id, record_type, record_id, title, file_key, mime_type, size_bytes, expiry_date, uploaded_by, created_by, updated_by)
         values ($1, $2, 'business', $2, $3, $4, 'application/pdf', 1000, (now() at time zone 'Africa/Addis_Ababa')::date + $5::int, $6, $6, $6)`,
        [uuidv7(), drinksId, title, `test/${uuidv7()}`, expiresIn, ids.owner]);
    await doc('Trade licence', -3);
    await doc('Fire permit', 20);
    await doc('Lease', 60);

    const all = (await todayOf('owner')).dueAndOverdue;
    expect(titles(all, 'document')).toEqual(['Trade licence', 'Fire permit']);
    expect(all.find((i) => i.title === 'Trade licence')).toMatchObject({ overdue: true, recordType: 'business' });
    const firstUpcoming = all.findIndex((i) => !i.overdue);
    expect(all.slice(firstUpcoming).every((i) => !i.overdue)).toBe(true);
  });
});

describe('money today', () => {
  it('ETB totals per business and channel; without money visibility only one\'s own entries', async () => {
    const entry = (who: Who, biz: string, body: object) =>
      api(who).post(`/businesses/${biz}/money-entries`, { confirmDuplicate: true, ...body });
    expect((await entry('owner', evId, { direction: 'in', amount: '1000', channel: 'cash' })).status).toBe(201);
    await entry('owner', evId, { direction: 'out', amount: '200', channel: 'telebirr' });
    await entry('clerk', evId, { direction: 'in', amount: '300', channel: 'cash', locationId: warehouse });
    await entry('manager', evId, { direction: 'in', amount: '10', currency: 'USD', fxRate: '150', channel: 'bank' });
    await entry('manager', evId, { direction: 'in', amount: '999', channel: 'cash', entryDate: await dayOffset(-1) });
    await entry('clerk', drinksId, { direction: 'in', amount: '50', locationId: depot });

    const res = await api('owner').get('/dashboard/money');
    expect(res.status).toBe(200);
    const owner = moneyTodayResponseSchema.parse(res.body);
    expect(owner).toMatchObject({ date: today, currency: 'ETB' });
    const evTotals = owner.businesses.find((b) => b.businessId === evId)!;
    expect(evTotals).toMatchObject({ ownEntriesOnly: false, in: '2800.00', out: '200.00', balance: '2600.00' });
    expect(evTotals.channels).toEqual([
      { channel: 'cash', in: '1300.00', out: '0.00' },
      { channel: 'bank', in: '1500.00', out: '0.00' },
      { channel: 'telebirr', in: '0.00', out: '200.00' },
    ]);
    // No channel counts as "other".
    expect(owner.businesses.find((b) => b.businessId === drinksId)!.channels).toEqual([{ channel: 'other', in: '50.00', out: '0.00' }]);

    const clerk = moneyTodayResponseSchema.parse((await api('clerk').get('/dashboard/money')).body);
    expect(clerk.businesses.find((b) => b.businessId === evId)).toMatchObject({ ownEntriesOnly: true, in: '300.00', out: '0.00' });

    const yesterday = moneyTodayResponseSchema.parse((await api('owner').get(`/dashboard/money?date=${await dayOffset(-1)}`)).body);
    expect(yesterday.businesses.find((b) => b.businessId === evId)).toMatchObject({ in: '999.00', balance: '999.00' });
  });

  it('leaves out businesses with the money module off', async () => {
    await workerPool.query(`update business_module set enabled = false where business_id = $1 and module = 'money'`, [drinksId]);
    const owner = moneyTodayResponseSchema.parse((await api('owner').get('/dashboard/money')).body);
    expect(owner.businesses.map((b) => b.businessId)).not.toContain(drinksId);
    await workerPool.query(`update business_module set enabled = true where business_id = $1 and module = 'money'`, [drinksId]);
  });
});

describe('where I am', () => {
  it('a location narrows the lists to its business, and money and units to the location', async () => {
    const atDepot = await todayOf('owner', `?locationId=${depot}`);
    expect(atDepot.waitingForMe.map((w) => w.title)).toEqual(['Broken fridge']);
    expect(atDepot.dueAndOverdue.every((i) => i.businessId === drinksId)).toBe(true);
    expect(titles(atDepot.dueAndOverdue, 'task')).toEqual(['Count the empties']); // no General tasks

    const money = moneyTodayResponseSchema.parse((await api('owner').get(`/dashboard/money?locationId=${warehouse}`)).body);
    expect(money.businesses).toHaveLength(1);
    expect(money.businesses[0]).toMatchObject({ businessId: evId, in: '300.00', out: '0.00' });

    // A location and another business: nothing.
    expect((await todayOf('owner', `?locationId=${depot}&businessId=${evId}`)).waitingForMe).toEqual([]);
    expect((await api('owner').get(`/dashboard/today?locationId=${uuidv7()}`)).status).toBe(404);

    const units = await api('owner').get(ev(`/units/summary?locationId=${warehouse}`));
    expect(units.status).toBe(200);
    expect(units.body.total).toBe(0);
  });

  it('needs a signed-in user', async () => {
    expect((await request(app.server).get('/api/v1/dashboard/today')).status).toBe(401);
  });
});

describe('business cards', () => {
  const cardsOf = async (who: Who, query = '') => {
    const res = await api(who).get(`/dashboard/businesses${query}`);
    expect(res.status).toBe(200);
    return businessCardsResponseSchema.parse(res.body) as BusinessCardsResponse;
  };

  it('one card per business with the common figures, and the EV figures where pipelines and units are on', async () => {
    // An import order in USD that starts a shipment: its total is money tied up in an open shipment.
    const pipelines = (await api('owner').get(ev('/pipelines'))).body.data as { id: string; codePrefix: string }[];
    const supplier = (await api('owner').post(ev('/contacts'), { type: 'supplier', name: 'Dash Exporter' })).body.id;
    const model = (await api('owner').post(ev('/products'), { name: 'Passenger e-bajaj', defaultPrice: '1000' })).body.id;
    const order = await api('owner').post(ev('/purchase-orders'), {
      supplierId: supplier, sourcingType: 'import', currency: 'USD', pipelineId: pipelines.find((p) => p.codePrefix === 'SH')!.id,
      lines: [{ productId: model, quantity: '2', unitPrice: '1000' }],
    });
    expect(order.status).toBe(201);
    await api('owner').post(ev('/units'), { productId: model, locationId: warehouse });

    const cards = await cardsOf('owner');
    expect(cards).toMatchObject({ date: today, etDate: etDate(today) });
    expect(cards.businesses.map((b) => b.businessName)).toEqual(['Dash EV', 'Dash Drinks']);
    const [evCard, drinks] = cards.businesses;
    expect(evCard).toMatchObject({ openEscalations: 1, overdueTasks: 1, documentsExpiring: 0 });
    expect(drinks).toMatchObject({ openEscalations: 1, overdueTasks: 0, documentsExpiring: 2, shipments: null, units: null });
    expect(evCard!.checklist.done).toBeLessThanOrEqual(evCard!.checklist.total);

    // Money this week (Monday to today, in ETB): yesterday's 999 counts only when it was this week.
    const week = evCard!.moneyThisWeek!;
    const withYesterday = week.from <= (await dayOffset(-1));
    expect(week).toMatchObject({ ownEntriesOnly: false, out: '200.00', in: withYesterday ? '3799.00' : '2800.00' });

    expect(evCard!.shipments).toEqual({
      active: 4,
      byStage: [
        { pipelineName: 'Import from China', stage: null, count: 1 },
        { pipelineName: 'Import from China', stage: 'At Modjo', count: 3 },
      ],
      tiedUp: [{ amount: '2000.00', currency: 'USD' }],
    });
    expect(evCard!.units).toMatchObject({ in_stock: 1, sold: 0 });
  });

  it('people who can\'t see money get their own week and no order totals', async () => {
    const [evCard] = (await cardsOf('clerk')).businesses;
    expect(evCard!.moneyThisWeek).toMatchObject({ ownEntriesOnly: true, in: '300.00' });
    expect(evCard!.shipments!.tiedUp).toBeNull();
    expect(evCard!.overdueTasks).toBe(1); // their own task
    expect((await cardsOf('manager')).businesses[0]!.overdueTasks).toBe(0);
  });

  it('a location narrows the cards to its business, and money and units to the location', async () => {
    const atDepot = await cardsOf('owner', `?locationId=${depot}`);
    expect(atDepot.businesses.map((b) => b.businessName)).toEqual(['Dash Drinks']);
    expect(atDepot.businesses[0]!.moneyThisWeek).toMatchObject({ in: '50.00' });
    const elsewhere = await cardsOf('owner', `?businessId=${evId}`);
    expect(elsewhere.businesses).toHaveLength(1);
    const otherLoc = (await api('owner').post(ev('/locations'), { name: 'Hawassa showroom', type: 'showroom' })).body.id;
    expect((await cardsOf('owner', `?locationId=${otherLoc}`)).businesses[0]!.units).toMatchObject({ in_stock: 0 });
  });
});
