// Bajaj models, purchase orders, shipments and stage entries through the real API (Day 17): models
// follow the Units rights; an order starts a shipment in the pipeline picked; stages may be skipped or
// come out of order (warning only); the furthest stage is the current one and the final stage marks it
// done; a stage recorded twice answers 409 STAGE_ALREADY_RECORDED (PRD EV steps 1 and 3, PIP-1, CNF-1,
// CNF-2; API_Documentation.md §7, §8). Day 18: confirm, correct and cancel entries, moving a record to another
// pipeline, and the live connection (CNF-2, CNF-4, ACT-2; §10 live). Test users use +2519190…, +2519191… and +2519192….
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import pg from 'pg';
import { purchaseOrderSchema, recordStageResponseSchema, shipmentSchema, type Pipeline, type Shipment } from '@obh/shared';
import { buildApp } from '../src/app.ts';
import { createAuth } from '../src/auth.ts';
import { createUserWithProfile } from '../src/users.ts';
import { createStorage } from '../src/storage.ts';
import { createLiveHub } from '../src/live.ts';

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
const hub = createLiveHub();
const app = buildApp({ healthPool: apiPool, apiPool, workerPool, auth, storage, secret, liveHub: hub });

const suffix = String(Math.floor(Math.random() * 1e5)).padStart(5, '0');
const people = {
  owner: { fullName: 'Shipments Owner', phone: `+2519190${suffix}`, password: 'owner-test-pass' },
  manager: { fullName: 'Shipments Manager', phone: `+2519191${suffix}`, password: 'manager-test-pass' },
  viewer: { fullName: 'Shipments Viewer', phone: `+2519192${suffix}`, password: 'viewer-test-pass' },
};
type Who = keyof typeof people;
const ids = { owner: '', manager: '', viewer: '' };
const tokens = { owner: '', manager: '', viewer: '' };
let accountId = '';
let businessId = '';
let drinksId = '';

const api = (who: Who) => {
  const t = (r: request.Test) => r.set('authorization', `Bearer ${tokens[who]}`);
  return {
    get: (path: string) => t(request(app.server).get(`/api/v1${path}`)),
    post: (path: string, body: object = {}) => t(request(app.server).post(`/api/v1${path}`)).send(body),
    patch: (path: string, body: object) => t(request(app.server).patch(`/api/v1${path}`)).send(body),
    put: (path: string) => t(request(app.server).put(`/api/v1${path}`)),
  };
};
const at = (path: string, b = businessId) => `/businesses/${b}${path}`;
const pipelineByPrefix: Record<string, Pipeline> = {};
const models: Record<string, string> = {};
const contacts: Record<string, string> = {};
const pl = (prefix: string) => pipelineByPrefix[prefix]!;
const stageId = (prefix: string, name: string) => pl(prefix).stages.find((s) => s.name === name)!.id;
const loadShipment = async (id: string) => shipmentSchema.parse((await api('owner').get(at(`/records/${id}`))).body) as Shipment;

beforeAll(async () => {
  await app.ready();
  for (const [key, p] of Object.entries(people)) {
    ids[key as Who] = await createUserWithProfile(auth, workerPool, { ...p, mustChangePassword: false });
  }
  const one = async (sql: string, params: unknown[]) => (await workerPool.query(sql, params)).rows[0].id as string;
  accountId = await one(`insert into account (name, owner_user_id) values ('Shipments Test Group', $1) returning id`, [ids.owner]);
  const role = async (name: string, perms: string[]) => {
    const id = await one(`insert into role (account_id, name) values ($1, $2) returning id`, [accountId, name]);
    for (const p of perms) {
      const [module, action] = p.split('.');
      await workerPool.query(`insert into role_permission (role_id, module, action) values ($1, $2, $3)`, [id, module, action]);
    }
    return id;
  };
  const managerRole = await role('Manager', ['pipelines.view', 'pipelines.create', 'pipelines.edit', 'notes.create', 'notes.view']);
  const viewerRole = await role('Viewer', ['pipelines.view', 'units.view']);
  for (const [key, p] of Object.entries(people)) {
    const res = await request(app.server).post('/api/v1/auth/sign-in/phone-number').send({ phoneNumber: p.phone, password: p.password });
    tokens[key as Who] = res.headers['set-auth-token'] as string;
  }
  const created = await api('owner').post('/businesses', { name: 'Shipments EV', templateId: '01930000-0000-7000-8000-000000000001' });
  expect(created.status).toBe(201);
  businessId = created.body.id;
  const drinks = await api('owner').post('/businesses', { name: 'Shipments Drinks', templateId: '01930000-0000-7000-8000-000000000002' });
  drinksId = drinks.body.id;
  for (const [who, r] of [['manager', managerRole], ['viewer', viewerRole]] as const) {
    await workerPool.query(`insert into membership (user_id, business_id, role_id, can_see_money) values ($1, $2, $3, false)`, [ids[who], businessId, r]);
  }
  for (const p of (await api('owner').get(at('/pipelines'))).body.data as Pipeline[]) pipelineByPrefix[p.codePrefix ?? ''] = p;
  for (const [key, type, name] of [['exporter', 'supplier', 'Test Exporter'], ['assembler', 'assembler', 'Test Assembler'], ['agent', 'clearing_agent', 'Test Agent']] as const) {
    const c = await api('owner').post(at('/contacts'), { type, name });
    expect(c.status).toBe(201);
    contacts[key] = c.body.id;
  }
});

afterAll(async () => {
  await app.close();
  const users = Object.values(ids);
  await ownerDb.query(`delete from notification where user_id = any($1)`, [users]);
  const biz = [businessId, drinksId];
  await ownerDb.query(`delete from activity where account_id = $1 or business_id = any($2)`, [accountId, biz]);
  await ownerDb.query(`delete from document where business_id = any($1)`, [biz]);
  await ownerDb.query(`delete from note where business_id = any($1)`, [biz]);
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

describe('bajaj models', () => {
  it('units rights add and change models; one active model per name', async () => {
    const add = await api('owner').post(at('/products'), { name: 'Passenger e-bajaj', sku: 'EVP-3', defaultPrice: '450000' });
    expect(add.status).toBe(201);
    expect(add.body).toMatchObject({ name: 'Passenger e-bajaj', tracking: 'unit', uom: 'piece', defaultPrice: '450000.00' });
    models.passenger = add.body.id;
    const cargo = await api('owner').post(at('/products'), { name: 'Cargo e-bajaj', defaultPrice: '520000' });
    models.cargo = cargo.body.id;

    expect((await api('owner').post(at('/products'), { name: 'passenger E-bajaj' })).body.error.code).toBe('DUPLICATE');
    // The manager has pipelines rights but not units rights; the viewer only reads.
    expect((await api('manager').post(at('/products'), { name: 'Scooter' })).status).toBe(403);
    expect((await api('viewer').get(at('/products'))).body.data).toHaveLength(2);

    const changed = await api('owner').patch(at(`/products/${models.cargo}`), { version: cargo.body.version, defaultPrice: '530000' });
    expect(changed.body.defaultPrice).toBe('530000.00');
    expect((await api('owner').patch(at(`/products/${models.cargo}`), { version: cargo.body.version, sku: 'X' })).status).toBe(409);
  });
});

describe('purchase orders', () => {
  it('an import order starts a shipment in the pipeline picked; the total comes from the lines', async () => {
    const res = await api('manager').post(at('/purchase-orders'), {
      supplierId: contacts.exporter, sourcingType: 'import', paymentMethod: 'LC',
      pipelineId: pl('SH').id,
      lines: [{ productId: models.passenger, quantity: '20', unitPrice: '1200' }, { productId: models.cargo, quantity: '2' }],
    });
    expect(res.status).toBe(201);
    const order = purchaseOrderSchema.parse(res.body);
    expect(order.code).toBe('PO-001');
    expect(order.status).toBe('open');
    // 20 × 1,200 + 2 × 530,000 (the model's default price fills the missing one).
    expect(order.total).toBe('1084000.00');
    expect(order.lines.map((l) => [l.product.name, l.quantity, l.lineTotal])).toEqual([
      ['Passenger e-bajaj', '20', '24000.00'], ['Cargo e-bajaj', '2', '1060000.00']]);
    expect(order.shipment).toMatchObject({ code: 'SH-001', currentStage: null, status: 'active' });

    const shipment = await loadShipment(order.shipment!.id);
    expect(shipment.purchaseOrder).toEqual({ id: order.id, code: 'PO-001' });
    expect(shipment.stages).toHaveLength(9);
  });

  it('a local purchase can go through Local assembler, or have no pipeline; bad input is refused', async () => {
    const local = await api('owner').post(at('/purchase-orders'), {
      supplierId: contacts.assembler, sourcingType: 'local_purchase', pipelineId: pl('LA').id,
      lines: [{ productId: models.passenger, quantity: '5' }],
    });
    expect(local.body.shipment.code).toBe('LA-001');
    expect(local.body.currency).toBe('ETB');
    const none = await api('owner').post(at('/purchase-orders'), { sourcingType: 'other' });
    expect(none.status).toBe(201);
    expect(none.body).toMatchObject({ code: 'PO-003', shipment: null, total: '0.00', lines: [] });

    // A model's default price is in Birr: a dollar order without a price gets 0, not the Birr figure.
    const usd = await api('owner').post(at('/purchase-orders'), { currency: 'USD', lines: [{ productId: models.passenger, quantity: '1' }] });
    expect(usd.body.total).toBe('0.00');
    expect((await api('owner').post(at('/purchase-orders'), { sourcingType: 'barter' })).status).toBe(400);
    expect((await api('owner').post(at('/purchase-orders'), { lines: [{ productId: drinksId, quantity: '1' }] })).status).toBe(400);
    expect((await api('viewer').post(at('/purchase-orders'), {})).status).toBe(403);
    expect((await api('owner').get(at('/purchase-orders?sourcingType=import'))).body.data).toHaveLength(1);
  });

  it('editing replaces the lines and the total; a stale copy gets 409; cancel', async () => {
    const order = (await api('owner').get(at('/purchase-orders?sourcingType=local_purchase'))).body.data[0];
    const res = await api('manager').patch(at(`/purchase-orders/${order.id}`), {
      version: order.version, lines: [{ productId: models.cargo, quantity: '3', unitPrice: '500000' }],
    });
    expect(res.status).toBe(200);
    expect(res.body.total).toBe('1500000.00');
    expect(res.body.lines).toHaveLength(1);
    expect((await api('owner').patch(at(`/purchase-orders/${order.id}`), { version: order.version, status: 'cancelled' })).status).toBe(409);
    const cancelled = await api('owner').patch(at(`/purchase-orders/${order.id}`), { version: res.body.version, status: 'cancelled' });
    expect(cancelled.body.status).toBe('cancelled');
  });
});

describe('shipments and stages', () => {
  it('stages may be skipped or come late; the furthest one is current; skipped ones are a warning', async () => {
    const sh = (await api('owner').get(at('/records?q=SH-001'))).body.data[0];
    const record = (stage: string, body: object = {}, who: Who = 'owner') =>
      api(who).post(at(`/records/${sh.id}/stage-events`), { stageId: stageId('SH', stage), ...body });

    const first = await record('In production', { occurredOn: '2026-11-02' });
    expect(first.status).toBe(201);
    expect(recordStageResponseSchema.parse(first.body)).toMatchObject({
      stageName: 'In production', status: 'recorded', source: { type: 'owner' }, record: { code: 'SH-001', currentStage: 'In production' },
      skippedStages: [],
    });

    // At Modjo, told by the clearing agent by phone: three stages skipped, as a warning.
    const modjo = await record('At Modjo', { note: 'Container arrived', source: { type: 'outside_by_phone', contactId: contacts.agent } }, 'manager');
    expect(modjo.status).toBe(201);
    expect(modjo.body.skippedStages.map((s: { name: string }) => s.name)).toEqual(['Shipped from China', 'At Djibouti', 'In transit']);
    expect(modjo.body.source).toMatchObject({ type: 'outside_by_phone', contact: { name: 'Test Agent' } });

    // Filled in late: the shipment stays at Modjo.
    const late = await record('At Djibouti', { occurredOn: '2026-12-01' });
    expect(late.body.record.currentStage).toBe('At Modjo');

    // The same stage again: the first save wins (CNF-2).
    const again = await record('At Modjo', {}, 'owner');
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('STAGE_ALREADY_RECORDED');
    expect(again.body.error.message).toContain('Test Agent');
    expect(again.body.error.details).toMatchObject({ existing: { id: modjo.body.id, stageName: 'At Modjo' }, actions: ['confirm', 'correct', 'cancel'] });

    // Repeating a save with the same id is harmless.
    expect((await record('At Djibouti', { id: late.body.id })).status).toBe(200);

    const shipment = await loadShipment(sh.id);
    expect(shipment.currentStage?.name).toBe('At Modjo');
    expect(shipment.events.map((e) => e.stageName)).toEqual(['At Djibouti', 'At Modjo', 'In production']);
    expect((await api('owner').get(at(`/records?stageId=${stageId('SH', 'At Modjo')}`))).body.data).toHaveLength(1);
    const feed = (await api('owner').get(at(`/activity?recordType=pipeline_record&recordId=${sh.id}`))).body.data;
    expect(feed.filter((a: { action: string }) => a.action === 'stage_recorded')).toHaveLength(3);
  });

  it('reaching the final stage marks the shipment done', async () => {
    const sh = (await api('owner').get(at('/records?q=SH-001'))).body.data[0];
    const res = await api('owner').post(at(`/records/${sh.id}/stage-events`), { stageId: stageId('SH', 'Delivered to warehouse') });
    expect(res.body.record).toMatchObject({ currentStage: 'Delivered to warehouse', status: 'done' });
    expect(res.body.skippedStages.map((s: { name: string }) => s.name)).toEqual(['Shipped from China', 'In transit', 'Customs declared', 'Duties paid', 'Released']);
  });

  it('a shipment without an order; who may record; cancelled shipments take no stages; notes on shipments', async () => {
    const res = await api('manager').post(at('/records'), { pipelineId: pl('SH').id, title: 'Spare batch', contactId: contacts.agent });
    expect(res.status).toBe(201);
    const s = shipmentSchema.parse(res.body);
    expect(s).toMatchObject({ code: 'SH-002', title: 'Spare batch', purchaseOrder: null, contact: { name: 'Test Agent' }, currentStage: null });

    const stage = { stageId: stageId('SH', 'In production') };
    expect((await api('viewer').post(at(`/records/${s.id}/stage-events`), stage)).status).toBe(403);
    expect((await api('owner').post(at(`/records/${s.id}/stage-events`), { stageId: stageId('LA', 'Ordered') })).status).toBe(400);

    const note = await api('manager').post(at('/notes'), { body: 'Packing list promised for Friday', recordType: 'pipeline_record', recordId: s.id });
    expect(note.status).toBe(201);

    const cancelled = await api('owner').patch(at(`/records/${s.id}`), { version: s.version, status: 'cancelled' });
    expect(cancelled.body.status).toBe('cancelled');
    const refused = await api('owner').post(at(`/records/${s.id}/stage-events`), stage);
    expect(refused.status).toBe(422);
    expect(refused.body.error.details.rule).toBe('record_cancelled');
  });
});

describe('confirm, correct and cancel stage entries (Day 18)', () => {
  let rec = '';
  const entry = (s: Shipment, stage: string) => s.events.find((e) => e.stageName === stage && ['recorded', 'confirmed'].includes(e.status))!;
  const act = (who: Who, eventId: string, action: string, body: object = {}) =>
    api(who).post(at(`/records/${rec}/stage-events/${eventId}/${action}`), body);

  it('someone else confirms an entry; nobody confirms their own', async () => {
    rec = (await api('owner').post(at('/records'), { pipelineId: pl('SH').id, title: 'Conflict batch' })).body.id;
    const mine = await api('manager').post(at(`/records/${rec}/stage-events`), { stageId: stageId('SH', 'At Djibouti'), occurredOn: '2026-12-10' });
    expect((await act('manager', mine.body.id, 'confirm')).body.error.details.rule).toBe('own_entry');
    expect((await act('viewer', mine.body.id, 'confirm')).status).toBe(403);
    const confirmed = await act('owner', mine.body.id, 'confirm');
    expect(confirmed.status).toBe(200);
    expect(entry(shipmentSchema.parse(confirmed.body), 'At Djibouti')).toMatchObject({ status: 'confirmed', confirmedBy: { name: 'Shipments Owner' } });
    // Confirming again changes nothing.
    expect((await act('owner', mine.body.id, 'confirm')).status).toBe(200);
  });

  it('the author or the owner corrects: a new entry replaces the old one, which stays in history', async () => {
    const s = await loadShipment(rec);
    const old = entry(s, 'At Djibouti');
    const ownerEntry = await api('owner').post(at(`/records/${rec}/stage-events`), { stageId: stageId('SH', 'In production') });
    // The manager may not correct the owner's entry; the owner may correct the manager's.
    expect((await act('manager', ownerEntry.body.id, 'correct', { note: 'no' })).status).toBe(403);
    const res = await act('owner', old.id, 'correct', { occurredOn: '2026-12-09', note: 'Arrived a day earlier', source: { type: 'outside_by_phone', contactId: contacts.agent } });
    expect(res.status).toBe(201);
    const after = shipmentSchema.parse(res.body);
    const djibouti = after.events.filter((e) => e.stageName === 'At Djibouti');
    expect(djibouti.map((e) => [e.status, e.occurredOn])).toEqual([['recorded', '2026-12-09'], ['corrected', '2026-12-10']]);
    expect(djibouti[0]!.source.contact?.name).toBe('Test Agent');
    // A corrected entry cannot be acted on again; a stale action gets 422.
    expect((await act('owner', old.id, 'cancel')).body.error.details.rule).toBe('entry_not_active');
  });

  it('cancelling the final entry brings the record back to active, at the stage before', async () => {
    const final = await api('manager').post(at(`/records/${rec}/stage-events`), { stageId: stageId('SH', 'Delivered to warehouse') });
    expect(final.body.record.status).toBe('done');
    const res = await act('manager', final.body.id, 'cancel');
    expect(res.status).toBe(200);
    const s = shipmentSchema.parse(res.body);
    expect(s).toMatchObject({ status: 'active', currentStage: { name: 'At Djibouti' } });
    expect(s.events.find((e) => e.id === final.body.id)?.status).toBe('cancelled');
    // The stage is free again.
    expect((await api('manager').post(at(`/records/${rec}/stage-events`), { stageId: stageId('SH', 'Delivered to warehouse') })).status).toBe(201);
    const feed = (await api('owner').get(at(`/activity?recordType=pipeline_record&recordId=${rec}`))).body.data.map((a: { action: string }) => a.action);
    expect(feed).toEqual(expect.arrayContaining(['stage_confirmed', 'stage_corrected', 'stage_cancelled']));
  });

  it('a record moves to another pipeline, keeps its code and its earlier entries', async () => {
    const s = await loadShipment(rec);
    expect((await api('viewer').post(at(`/records/${rec}/change-pipeline`), { version: s.version, pipelineId: pl('LA').id })).status).toBe(403);
    const res = await api('manager').post(at(`/records/${rec}/change-pipeline`), { version: s.version, pipelineId: pl('LA').id });
    expect(res.status).toBe(200);
    const moved = shipmentSchema.parse(res.body);
    expect(moved).toMatchObject({ code: s.code, pipeline: { name: 'Local assembler' }, currentStage: null, status: 'active' });
    expect(moved.stages.map((x) => x.name)).toEqual(['Ordered', 'Ready at assembler', 'Delivered']);
    expect(moved.events.length).toBe(s.events.length);
    expect((await api('manager').post(at(`/records/${rec}/change-pipeline`), { version: s.version, pipelineId: pl('SH').id })).status).toBe(409);
    const next = await api('manager').post(at(`/records/${rec}/stage-events`), { stageId: stageId('LA', 'Ordered') });
    expect(next.body.record.currentStage).toBe('Ordered');
  });
});

describe('live connection (Day 18)', () => {
  let base = '';
  const open = async (token?: string) => {
    const ws = new WebSocket(`${base}/api/v1/live`);
    const inbox: any[] = [];
    let waiter: (() => void) | null = null;
    ws.addEventListener('message', (e) => { inbox.push(JSON.parse(String(e.data))); waiter?.(); });
    const closed = new Promise<number>((r) => ws.addEventListener('close', (e) => r(e.code)));
    await new Promise((r) => ws.addEventListener('open', r));
    /** The next message matching `pred` (waits up to 3 s). */
    const next = async (pred: (m: any) => boolean) => {
      const until = Date.now() + 3000;
      for (;;) {
        const i = inbox.findIndex(pred);
        if (i >= 0) return inbox.splice(i, 1)[0];
        if (Date.now() > until) throw new Error('no message');
        await new Promise<void>((r) => { waiter = r; setTimeout(r, 100); });
      }
    };
    if (token) { ws.send(JSON.stringify({ type: 'auth', token })); await next((m) => m.type === 'ready'); }
    return { ws, next, closed, send: (m: object) => ws.send(JSON.stringify(m)) };
  };

  beforeAll(async () => {
    const address = await app.listen({ port: 0, host: '127.0.0.1' });
    base = address.replace('http', 'ws');
  });

  it('a wrong token closes the connection', async () => {
    const c = await open();
    c.send({ type: 'auth', token: 'not-a-token' });
    expect(await c.closed).toBe(4401);
  });

  it('shows who is updating a record, and tells others to reload after a save', async () => {
    const rec = (await api('owner').get(at('/records?q=SH-001'))).body.data[0].id as string;
    const room = `pipeline_record:${rec}`;
    const owner = await open(tokens.owner);
    const manager = await open(tokens.manager);
    owner.send({ type: 'join', record: room });
    await owner.next((m) => m.type === 'presence' && m.editing.length === 0);
    manager.send({ type: 'join', record: room });
    manager.send({ type: 'editing', record: room, on: true });
    const seen = await owner.next((m) => m.type === 'presence' && m.editing.length === 1);
    expect(seen.editing).toEqual([{ userId: ids.manager, name: 'Shipments Manager' }]);

    await api('manager').post(at(`/records/${rec}/stage-events`), { stageId: stageId('SH', 'Released') });
    expect(await owner.next((m) => m.type === 'changed')).toEqual({ type: 'changed', record: room, by: { userId: ids.manager } });

    manager.ws.close();
    await owner.next((m) => m.type === 'presence' && m.editing.length === 0);
    owner.ws.close();
  });

  it('records the person cannot see are not joined', async () => {
    const c = await open(tokens.viewer);
    c.send({ type: 'join', record: `pipeline_record:${ids.owner}` });
    expect(await c.next((m) => m.type === 'error')).toMatchObject({ code: 'not_found' });
    c.ws.close();
  });

  it('"updating" ends after two idle minutes', () => {
    let t = 0;
    const fake = () => {
      const sent: any[] = [];
      return { sent, socket: { OPEN: 1, readyState: 1, send: (m: string) => sent.push(JSON.parse(m)) } as any };
    };
    const h = createLiveHub({ now: () => t });
    const a = fake();
    const b = fake();
    const ca = h.connect(a.socket);
    ca.userId = 'a'; ca.name = 'A';
    const cb = h.connect(b.socket);
    cb.userId = 'b';
    h.join(ca, 'pipeline_record:x');
    h.join(cb, 'pipeline_record:x');
    h.editing(ca, 'pipeline_record:x', true);
    expect(b.sent.at(-1).editing).toEqual([{ userId: 'a', name: 'A' }]);
    t = 60_000; h.sweep();
    expect(b.sent.at(-1).editing).toHaveLength(1);
    t = 121_000; h.sweep();
    expect(b.sent.at(-1).editing).toEqual([]);
    h.close();
  });
});
