// Tracked units (bajajs) and receiving an order into stock through the real API (Day 19): add one or
// many (chassis numbers unique in the business, numbers may wait), move between places, issue to a
// dealer, mark sold with the buyer and a price only money-seers are shown, receive an order in parts
// (the order becomes received and its shipment done), turn a quick log into a unit, notes on a unit
// (PRD EV step 5, UNT-1, principle 9; API_Documentation.md §8). Test users use +2519193… to +2519196….
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import pg from 'pg';
import { purchaseOrderSchema, unitSchema, type Pipeline, type Unit } from '@obh/shared';
import { buildApp } from '../src/app.ts';
import { createAuth } from '../src/auth.ts';
import { createUserWithProfile } from '../src/users.ts';
import { createStorage } from '../src/storage.ts';
import { uuidv7 } from '@obh/shared/server';

const url = (user: string, pass: string) => `postgres://${user}:${pass}@127.0.0.1:54320/obh_dev?sslmode=disable`;
const ownerDb = new pg.Pool({ connectionString: process.env.DATABASE_URL ?? url('obh', 'obh_dev_password') });
const apiPool = new pg.Pool({ connectionString: process.env.API_DATABASE_URL ?? url('obh_api', 'obh_api_dev') });
const authPool = new pg.Pool({ connectionString: process.env.AUTH_DATABASE_URL ?? url('obh_auth', 'obh_auth_dev') });
const workerPool = new pg.Pool({ connectionString: process.env.WORKER_DATABASE_URL ?? url('obh_worker', 'obh_worker_dev') });
const secret = 'test-secret-test-secret-test-secret-123';
const auth = createAuth({ authPool, apiPool, secret, baseURL: 'http://localhost:3000', webOrigin: 'http://localhost:5173' });
const storage = createStorage({
  endpoint: process.env.S3_ENDPOINT ?? 'http://127.0.0.1:8333',
  region: process.env.S3_REGION ?? 'auto',
  accessKeyId: process.env.S3_ACCESS_KEY_ID ?? 'obh_dev_access_key',
  secretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? 'obh_dev_secret_key_not_for_production',
  bucket: process.env.S3_BUCKET ?? 'obh-documents-dev',
});
const app = buildApp({ healthPool: apiPool, apiPool, workerPool, auth, storage, secret });

const suffix = String(Math.floor(Math.random() * 1e5)).padStart(5, '0');
const people = {
  owner: { fullName: 'Units Owner', phone: `+2519193${suffix}`, password: 'owner-test-pass' },
  manager: { fullName: 'Units Manager', phone: `+2519194${suffix}`, password: 'manager-test-pass' },
  clerk: { fullName: 'Units Clerk', phone: `+2519195${suffix}`, password: 'clerk-test-pass' },
  viewer: { fullName: 'Units Viewer', phone: `+2519196${suffix}`, password: 'viewer-test-pass' },
};
type Who = keyof typeof people;
const ids = { owner: '', manager: '', clerk: '', viewer: '' };
const tokens = { owner: '', manager: '', clerk: '', viewer: '' };
let accountId = '';
let businessId = '';
const loc = { warehouse: '', showroom: '' };
const models = { passenger: '', cargo: '' };
const contacts = { dealer: '', buyer: '', supplier: '' };
let pipelines: Pipeline[] = [];

const api = (who: Who) => {
  const t = (r: request.Test) => r.set('authorization', `Bearer ${tokens[who]}`);
  return {
    get: (path: string) => t(request(app.server).get(`/api/v1${path}`)),
    post: (path: string, body: object = {}) => t(request(app.server).post(`/api/v1${path}`)).send(body),
    patch: (path: string, body: object) => t(request(app.server).patch(`/api/v1${path}`)).send(body),
    put: (path: string, body: object) => t(request(app.server).put(`/api/v1${path}`)).send(body),
  };
};
const at = (path: string) => `/businesses/${businessId}${path}`;
const chassis = (n: string) => `CH${suffix}${n}`;
const loadUnit = async (id: string, who: Who = 'owner') => unitSchema.parse((await api(who).get(at(`/units/${id}`))).body) as Unit;

beforeAll(async () => {
  await app.ready();
  for (const [key, p] of Object.entries(people)) {
    ids[key as Who] = await createUserWithProfile(auth, workerPool, { ...p, mustChangePassword: false });
  }
  const one = async (sql: string, params: unknown[]) => (await workerPool.query(sql, params)).rows[0].id as string;
  accountId = await one(`insert into account (name, owner_user_id) values ('Units Test Group', $1) returning id`, [ids.owner]);
  const role = async (name: string, perms: string[]) => {
    const id = await one(`insert into role (account_id, name) values ($1, $2) returning id`, [accountId, name]);
    for (const p of perms) {
      const [module, action] = p.split('.');
      await workerPool.query(`insert into role_permission (role_id, module, action) values ($1, $2, $3)`, [id, module, action]);
    }
    return id;
  };
  const managerRole = await role('Manager', ['units.view', 'units.create', 'units.edit', 'pipelines.view', 'pipelines.create', 'pipelines.edit', 'notes.create', 'notes.view']);
  const clerkRole = await role('Clerk', ['units.view', 'units.create', 'pipelines.view']);
  const viewerRole = await role('Viewer', ['units.view', 'pipelines.view']);
  for (const [key, p] of Object.entries(people)) {
    const res = await request(app.server).post('/api/v1/auth/sign-in/phone-number').send({ phoneNumber: p.phone, password: p.password });
    tokens[key as Who] = res.headers['set-auth-token'] as string;
  }
  const created = await api('owner').post('/businesses', { name: 'Units EV', templateId: '01930000-0000-7000-8000-000000000001' });
  expect(created.status).toBe(201);
  businessId = created.body.id;
  for (const [who, r] of [['manager', managerRole], ['clerk', clerkRole], ['viewer', viewerRole]] as const) {
    await workerPool.query(`insert into membership (user_id, business_id, role_id, can_see_money) values ($1, $2, $3, false)`, [ids[who], businessId, r]);
  }
  for (const [key, name, type] of [['warehouse', 'Main warehouse', 'warehouse'], ['showroom', 'Hawassa showroom', 'showroom']] as const) {
    const l = await api('owner').post(at('/locations'), { name, type });
    expect(l.status).toBe(201);
    loc[key] = l.body.id;
  }
  for (const [key, name] of [['passenger', 'Passenger e-bajaj'], ['cargo', 'Cargo e-bajaj']] as const) {
    models[key] = (await api('owner').post(at('/products'), { name, defaultPrice: '450000' })).body.id;
  }
  for (const [key, type, name] of [['dealer', 'dealer', 'Test Dealer'], ['buyer', 'customer', 'Test Buyer'], ['supplier', 'supplier', 'Test Exporter']] as const) {
    const c = await api('owner').post(at('/contacts'), { type, name });
    expect(c.status).toBe(201);
    contacts[key] = c.body.id;
  }
  pipelines = (await api('owner').get(at('/pipelines'))).body.data;
});

afterAll(async () => {
  await app.close();
  const users = Object.values(ids);
  const biz = [businessId];
  await ownerDb.query(`delete from notification where user_id = any($1)`, [users]);
  await ownerDb.query(`delete from activity where account_id = $1 or business_id = any($2)`, [accountId, biz]);
  await ownerDb.query(`delete from document where business_id = any($1)`, [biz]);
  await ownerDb.query(`delete from note where business_id = any($1)`, [biz]);
  await ownerDb.query(`delete from unit_movement where unit_id in (select id from unit where business_id = any($1))`, [biz]);
  await ownerDb.query(`delete from unit where business_id = any($1)`, [biz]);
  await ownerDb.query(`update purchase_order set pipeline_record_id = null where business_id = any($1)`, [biz]);
  await ownerDb.query(`delete from stage_event where pipeline_record_id in (select id from pipeline_record where business_id = any($1))`, [biz]);
  await ownerDb.query(`delete from pipeline_record where business_id = any($1)`, [biz]);
  await ownerDb.query(`delete from purchase_order_line where purchase_order_id in (select id from purchase_order where business_id = any($1))`, [biz]);
  await ownerDb.query(`delete from purchase_order where business_id = any($1)`, [biz]);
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

describe('adding units', () => {
  it('adds one bajaj in stock; numbers are upper-cased; a repeat with the same id returns it', async () => {
    const id = uuidv7();
    const add = await api('manager').post(at('/units'), {
      id, productId: models.passenger, serialNo: ` ${chassis('a1').toLowerCase()} `, motorNo: 'mt-1', locationId: loc.warehouse,
    });
    expect(add.status).toBe(201);
    expect(add.body).toMatchObject({
      status: 'in_stock', serialNo: chassis('A1'), motorNo: 'MT-1', batteryNo: null,
      product: { name: 'Passenger e-bajaj' }, location: { name: 'Main warehouse' }, purchaseOrder: null, shipment: null,
    });
    expect(add.body.movements).toHaveLength(1);
    expect(add.body.movements[0]).toMatchObject({ newStatus: 'in_stock', toLocation: { name: 'Main warehouse' }, enteredBy: { name: 'Units Manager' } });
    expect((await api('manager').post(at('/units'), { id, serialNo: chassis('a1') })).status).toBe(200);
  });

  it('nothing is required: a unit with no numbers, model or place can be saved (principle 9)', async () => {
    const add = await api('owner').post(at('/units'), {});
    expect(add.status).toBe(201);
    expect(add.body).toMatchObject({ status: 'in_stock', serialNo: null, product: null, location: null });
  });

  it('a chassis number already used answers 409 DUPLICATE; a viewer cannot add', async () => {
    const dup = await api('owner').post(at('/units'), { serialNo: chassis('A1') });
    expect(dup.status).toBe(409);
    expect(dup.body.error).toMatchObject({ code: 'DUPLICATE', details: { fields: [{ path: 'serialNo', message: 'Already used' }] } });
    expect((await api('viewer').post(at('/units'), { serialNo: chassis('V1') })).status).toBe(403);
  });

  it('bulk add: all or none, naming every repeated or used chassis number', async () => {
    const bad = await api('manager').post(at('/units/bulk'), {
      productId: models.cargo, locationId: loc.warehouse,
      units: [{ serialNo: chassis('b1') }, { serialNo: chassis('a1') }, { serialNo: chassis('b1') }],
    });
    expect(bad.status).toBe(409);
    expect(bad.body.error.details.fields).toEqual([
      { path: 'units.1.serialNo', message: 'Already used' },
      { path: 'units.2.serialNo', message: 'Same as line 1' },
    ]);
    const ok = await api('manager').post(at('/units/bulk'), {
      productId: models.cargo, locationId: loc.warehouse,
      units: [
        { serialNo: chassis('b1'), motorNo: 'M-B1', batteryNo: 'BT-B1' },
        { serialNo: chassis('b2'), motorNo: 'M-B2' },
        { serialNo: chassis('b3') },
      ],
    });
    expect(ok.status).toBe(201);
    expect(ok.body.count).toBe(3);
    expect(ok.body.data.map((u: Unit) => u.serialNo)).toEqual([chassis('B1'), chassis('B2'), chassis('B3')]);
    const found = await api('viewer').get(at('/units?q=bt-b1'));
    expect(found.body.data.map((u: Unit) => u.serialNo)).toEqual([chassis('B1')]);
    const cargo = await api('viewer').get(at(`/units?productId=${models.cargo}&locationId=${loc.warehouse}`));
    expect(cargo.body.data).toHaveLength(3);
  });

  it('changes numbers (units.edit), checks versions and archives', async () => {
    const [u] = (await api('owner').get(at(`/units?q=${chassis('B3')}`))).body.data as Unit[];
    expect((await api('clerk').patch(at(`/units/${u!.id}`), { version: u!.version, motorNo: 'X' })).status).toBe(403);
    const changed = await api('manager').patch(at(`/units/${u!.id}`), { version: u!.version, motorNo: 'm-b3', batteryNo: 'bt-b3' });
    expect(changed.status).toBe(200);
    expect(changed.body).toMatchObject({ motorNo: 'M-B3', batteryNo: 'BT-B3', serialNo: chassis('B3') });
    const stale = await api('manager').patch(at(`/units/${u!.id}`), { version: u!.version, motorNo: 'Y' });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('VERSION_CONFLICT');
    const taken = await api('manager').patch(at(`/units/${u!.id}`), { version: changed.body.version, serialNo: chassis('B1') });
    expect(taken.status).toBe(409);
    expect(taken.body.error.code).toBe('DUPLICATE');
  });
});

describe('moving and selling', () => {
  it('moves to the showroom, issues to a dealer and marks sold, keeping every move', async () => {
    const [u] = (await api('owner').get(at(`/units?q=${chassis('B1')}`))).body.data as Unit[];
    const moved = await api('manager').post(at(`/units/${u!.id}/move`), { version: u!.version, newStatus: 'in_stock', toLocationId: loc.showroom });
    expect(moved.status).toBe(200);
    expect(moved.body).toMatchObject({ status: 'in_stock', location: { name: 'Hawassa showroom' } });
    const dealer = await api('manager').post(at(`/units/${u!.id}/move`), { version: moved.body.version, newStatus: 'at_dealer', toContactId: contacts.dealer });
    expect(dealer.body).toMatchObject({ status: 'at_dealer', holder: { name: 'Test Dealer' }, location: null });
    const stale = await api('manager').post(at(`/units/${u!.id}/move`), { version: moved.body.version, newStatus: 'sold' });
    expect(stale.status).toBe(409);
    const sold = await api('owner').post(at(`/units/${u!.id}/move`), {
      version: dealer.body.version, newStatus: 'sold', toContactId: contacts.buyer, movedOn: '2026-12-15', price: '480000', note: 'Cash',
    });
    expect(sold.status).toBe(200);
    expect(sold.body).toMatchObject({ status: 'sold', holder: null, location: null });
    expect(sold.body.movements.map((m: Unit['movements'][number]) => m.newStatus)).toEqual(['sold', 'at_dealer', 'in_stock', 'in_stock']);
    expect(sold.body.movements[0]).toMatchObject({ toContact: { name: 'Test Buyer' }, movedOn: '2026-12-15', price: '480000.00', currency: 'ETB', note: 'Cash' });
  });

  it('the sale price is shown only to people who can see money, and to whoever recorded it', async () => {
    const [owners] = (await api('owner').get(at(`/units?q=${chassis('B1')}`))).body.data as Unit[];
    expect((await loadUnit(owners!.id, 'manager')).movements[0]).toMatchObject({ newStatus: 'sold', price: null, currency: null });
    const [u] = (await api('owner').get(at(`/units?q=${chassis('B2')}`))).body.data as Unit[];
    const sold = await api('manager').post(at(`/units/${u!.id}/move`), { version: u!.version, newStatus: 'sold', price: '500', currency: 'USD' });
    expect(sold.body.movements[0]).toMatchObject({ price: '500.00', currency: 'USD' });
    expect((await loadUnit(u!.id, 'viewer')).movements[0]!.price).toBeNull();
    expect((await loadUnit(u!.id, 'owner')).movements[0]!.price).toBe('500.00');
  });

  it('a price goes only with "sold"; moving needs units.edit', async () => {
    const [u] = (await api('owner').get(at(`/units?q=${chassis('B3')}`))).body.data as Unit[];
    expect((await api('manager').post(at(`/units/${u!.id}/move`), { version: u!.version, newStatus: 'in_stock', price: '1' })).status).toBe(400);
    expect((await api('clerk').post(at(`/units/${u!.id}/move`), { version: u!.version, newStatus: 'at_dealer' })).status).toBe(403);
  });

  it('counts units per status for the Today card', async () => {
    const res = await api('viewer').get(at('/units/summary'));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ businessId, total: 5, counts: { in_stock: 3, sold: 2, at_dealer: 0 } });
  });
});

describe('receiving an order into stock', () => {
  const importPipeline = () => pipelines.find((p) => p.codePrefix === 'SH')!;
  let orderId = '';
  let shipmentId = '';

  it('receives an order in parts; numbers may wait; over the ordered amount answers 422', async () => {
    const order = await api('manager').post(at('/purchase-orders'), {
      supplierId: contacts.supplier, sourcingType: 'import', currency: 'USD', pipelineId: importPipeline().id,
      lines: [{ productId: models.passenger, quantity: '3', unitPrice: '2000' }, { productId: models.cargo, quantity: '2', unitPrice: '2500' }],
    });
    expect(order.status).toBe(201);
    orderId = order.body.id;
    shipmentId = order.body.shipment.id;
    expect(order.body.lines.map((l: { received: number }) => l.received)).toEqual([0, 0]);

    expect((await api('clerk').post(at(`/purchase-orders/${orderId}/receive`), { lines: [{ productId: models.passenger, quantity: '1' }] })).status).toBe(403);
    const first = await api('manager').post(at(`/purchase-orders/${orderId}/receive`), {
      locationId: loc.warehouse, receivedOn: '2026-12-16',
      lines: [{ productId: models.passenger, quantity: '2', units: [{ serialNo: chassis('r1'), motorNo: 'M-R1' }] }],
    });
    expect(first.status).toBe(201);
    const received = purchaseOrderSchema.parse(first.body.order);
    expect(received.status).toBe('open');
    expect(received.lines.map((l) => l.received)).toEqual([2, 0]);
    expect(first.body.units).toHaveLength(2);
    expect(first.body.units[0]).toMatchObject({
      serialNo: chassis('R1'), motorNo: 'M-R1', status: 'in_stock', location: { name: 'Main warehouse' },
      purchaseOrder: { id: orderId }, shipment: { id: shipmentId },
    });
    expect(first.body.units[1].serialNo).toBeNull();
    expect((await loadUnit(first.body.units[0].id)).movements[0]!.movedOn).toBe('2026-12-16');

    const over = await api('manager').post(at(`/purchase-orders/${orderId}/receive`), { lines: [{ productId: models.passenger, quantity: '2' }] });
    expect(over.status).toBe(422);
    expect(over.body.error.details).toMatchObject({ rule: 'over_received', ordered: 3, received: 2, receiving: 2 });
    const notOnOrder = await api('owner').post(at('/products'), { name: 'Spare battery', tracking: 'quantity' });
    const wrong = await api('manager').post(at(`/purchase-orders/${orderId}/receive`), { lines: [{ productId: notOnOrder.body.id, quantity: '1' }] });
    expect(wrong.status).toBe(400);
    const dup = await api('manager').post(at(`/purchase-orders/${orderId}/receive`), {
      lines: [{ productId: models.cargo, quantity: '1', units: [{ serialNo: chassis('R1') }] }],
    });
    expect(dup.status).toBe(409);
  });

  it('the last part marks the order received and its shipment done; it cannot be received again', async () => {
    const rest = await api('manager').post(at(`/purchase-orders/${orderId}/receive`), {
      locationId: loc.showroom, lines: [{ productId: models.passenger, quantity: '1' }, { productId: models.cargo, quantity: '2' }],
    });
    expect(rest.status).toBe(201);
    expect(rest.body.order).toMatchObject({ status: 'received', shipment: { status: 'done' } });
    expect(rest.body.order.lines.map((l: { received: number }) => l.received)).toEqual([3, 2]);
    const again = await api('manager').post(at(`/purchase-orders/${orderId}/receive`), { lines: [{ productId: models.cargo, quantity: '1' }] });
    expect(again.status).toBe(422);
    expect(again.body.error.details.rule).toBe('order_received');
    const units = await api('viewer').get(at(`/units?recordId=${shipmentId}`));
    expect(units.body.data).toHaveLength(5);
    // A late stage entry keeps the received shipment done.
    const stage = importPipeline().stages.find((s) => s.name === 'At Modjo dry port') ?? importPipeline().stages[2]!;
    await api('manager').post(at(`/records/${shipmentId}/stage-events`), { stageId: stage.id });
    expect((await api('owner').get(at(`/records/${shipmentId}`))).body.status).toBe('done');
    const activity = await ownerDb.query(`select action, summary from activity where record_id = $1 order by created_at`, [orderId]);
    expect(activity.rows.map((r) => r.action)).toEqual(['created', 'partly_received', 'received']);
  });

  it('a local purchase with no shipment goes straight to stock (the second path)', async () => {
    const order = await api('manager').post(at('/purchase-orders'), {
      sourcingType: 'local_purchase', lines: [{ productId: models.passenger, quantity: '2' }],
    });
    expect(order.body.shipment).toBeNull();
    const res = await api('manager').post(at(`/purchase-orders/${order.body.id}/receive`), {
      locationId: loc.warehouse, lines: [{ productId: models.passenger, quantity: '2', units: [{ serialNo: chassis('L1') }, { serialNo: chassis('L2') }] }],
    });
    expect(res.status).toBe(201);
    expect(res.body.order.status).toBe('received');
    expect(res.body.units.map((u: Unit) => [u.serialNo, u.shipment])).toEqual([[chassis('L1'), null], [chassis('L2'), null]]);
  });

  it('a cancelled order cannot be received', async () => {
    const order = await api('manager').post(at('/purchase-orders'), { lines: [{ productId: models.cargo, quantity: '1' }] });
    await api('manager').patch(at(`/purchase-orders/${order.body.id}`), { version: order.body.version, status: 'cancelled' });
    const res = await api('manager').post(at(`/purchase-orders/${order.body.id}/receive`), { lines: [{ productId: models.cargo, quantity: '1' }] });
    expect(res.status).toBe(422);
    expect(res.body.error.details.rule).toBe('order_cancelled');
  });
});

describe('quick logs, notes and the module switch', () => {
  it('turns a quick log into a unit', async () => {
    const ql = await api('owner').post(at('/quick-logs'), { text: `New bajaj arrived ${chassis('Q1')}` });
    expect(ql.status).toBe(201);
    const res = await api('owner').post(at(`/quick-logs/${ql.body.id}/convert`), {
      recordType: 'unit', data: { serialNo: chassis('q1'), productId: models.passenger, locationId: loc.showroom },
    });
    expect(res.status).toBe(201);
    expect(res.body.record).toMatchObject({ recordType: 'unit', businessId });
    expect(res.body.quickLog.convertedTo).toMatchObject({ recordType: 'unit', recordId: res.body.record.recordId });
    expect((await loadUnit(res.body.record.recordId)).serialNo).toBe(chassis('Q1'));
  });

  it('notes may be put on a unit', async () => {
    const [u] = (await api('owner').get(at(`/units?q=${chassis('A1')}`))).body.data as Unit[];
    const note = await api('manager').post(at('/notes'), { body: 'Scratch on the left door', recordType: 'unit', recordId: u!.id });
    expect(note.status).toBe(201);
    const list = await api('viewer').get(at(`/notes?recordType=unit&recordId=${u!.id}`));
    expect(list.status).toBe(200);
  });

  it('with the Units module off, nothing new is added (even by the owner), but units can be read', async () => {
    expect((await api('owner').put(at('/modules'), { modules: [{ module: 'units', enabled: false }] })).status).toBe(200);
    const res = await api('owner').post(at('/units'), { serialNo: chassis('OFF') });
    expect(res.status).toBe(422);
    expect(res.body.error.details.rule).toBe('module_off');
    expect((await api('viewer').get(at('/units'))).status).toBe(200);
    await api('owner').put(at('/modules'), { modules: [{ module: 'units', enabled: true }] });
  });
});
