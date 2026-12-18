// Outside-party access through the real API (Day 20): the owner gives the clearing agent access to one
// shipment by picking the contact; the agent signs in, sees only that shipment, records stages (marked
// "directly"), adds files, writes and reads no notes; the owner gets a notice (ACT-3); every history line
// says where the news came from (ACT-1); removing access ends it (PRD "Owner first", EV step 3;
// API_Documentation.md §7 records/{id}/access, §13). Test users use +2519197… and +2519198…; the agent's
// login is made from the contact's phone +2519199….
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import pg from 'pg';
import { activitySchema, giveAccessResponseSchema, meResponseSchema, shipmentSchema, type Activity, type Pipeline } from '@obh/shared';
import { buildApp } from '../src/app.ts';
import { createAuth } from '../src/auth.ts';
import { createUserWithProfile } from '../src/users.ts';
import { createStorage } from '../src/storage.ts';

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
  owner: { fullName: 'Access Owner', phone: `+2519197${suffix}`, password: 'owner-test-pass' },
  manager: { fullName: 'Access Manager', phone: `+2519198${suffix}`, password: 'manager-test-pass' },
};
const agentPhone = `+2519199${suffix}`;
type Who = keyof typeof people | 'agent';
const ids = { owner: '', manager: '', agent: '' };
const tokens = { owner: '', manager: '', agent: '' };
let accountId = '';
let businessId = '';
let shipmentId = '';
let otherShipmentId = '';
let grantId = '';
const contacts = { agent: '', nophone: '', staffPhone: '' };
let pipelines: Pipeline[] = [];

const api = (who: Who) => {
  const t = (r: request.Test) => r.set('authorization', `Bearer ${tokens[who]}`);
  return {
    get: (path: string) => t(request(app.server).get(`/api/v1${path}`)),
    post: (path: string, body: object = {}) => t(request(app.server).post(`/api/v1${path}`)).send(body),
    patch: (path: string, body: object) => t(request(app.server).patch(`/api/v1${path}`)).send(body),
    put: (path: string, body: object) => t(request(app.server).put(`/api/v1${path}`)).send(body),
    delete: (path: string) => t(request(app.server).delete(`/api/v1${path}`)),
  };
};
const at = (path: string) => `/businesses/${businessId}${path}`;
const stage = (name: string) => pipelines.find((p) => p.codePrefix === 'SH')!.stages.find((s) => s.name === name)!.id;

beforeAll(async () => {
  await app.ready();
  for (const [key, p] of Object.entries(people)) {
    ids[key as Who] = await createUserWithProfile(auth, workerPool, { ...p, mustChangePassword: false });
  }
  const one = async (sql: string, params: unknown[]) => (await workerPool.query(sql, params)).rows[0].id as string;
  accountId = await one(`insert into account (name, owner_user_id) values ('Access Test Group', $1) returning id`, [ids.owner]);
  const role = async (name: string, perms: string[]) => {
    const id = await one(`insert into role (account_id, name) values ($1, $2) returning id`, [accountId, name]);
    for (const p of perms) {
      const [module, action] = p.split('.');
      await workerPool.query(`insert into role_permission (role_id, module, action) values ($1, $2, $3)`, [id, module, action]);
    }
    return id;
  };
  const managerRole = await role('Manager', ['pipelines.view', 'pipelines.create', 'pipelines.edit', 'notes.create', 'notes.view']);
  for (const [key, p] of Object.entries(people)) {
    const res = await request(app.server).post('/api/v1/auth/sign-in/phone-number').send({ phoneNumber: p.phone, password: p.password });
    tokens[key as keyof typeof people] = res.headers['set-auth-token'] as string;
  }
  const created = await api('owner').post('/businesses', { name: 'Access EV', templateId: '01930000-0000-7000-8000-000000000001' });
  expect(created.status).toBe(201);
  businessId = created.body.id;
  await workerPool.query(`insert into membership (user_id, business_id, role_id, can_see_money) values ($1, $2, $3, false)`, [ids.manager, businessId, managerRole]);
  for (const [key, type, name, phone] of [
    ['agent', 'clearing_agent', 'Test Agent', agentPhone.replace('+251', '0')], ['nophone', 'clearing_agent', 'No Phone Agent', null],
    ['staffPhone', 'supplier', 'Manager As Contact', people.manager.phone],
  ] as const) {
    const c = await api('owner').post(at('/contacts'), { type, name, phone });
    expect(c.status).toBe(201);
    contacts[key] = c.body.id;
  }
  pipelines = (await api('owner').get(at('/pipelines'))).body.data;
  const sh = pipelines.find((p) => p.codePrefix === 'SH')!;
  shipmentId = (await api('owner').post(at('/records'), { pipelineId: sh.id, title: 'Agent batch' })).body.id;
  otherShipmentId = (await api('owner').post(at('/records'), { pipelineId: sh.id, title: 'Private batch' })).body.id;
});

afterAll(async () => {
  await app.close();
  const biz = [businessId];
  const users = [ids.owner, ids.manager];
  ids.agent = (await ownerDb.query(`select id from profile where phone = $1`, [agentPhone])).rows[0]?.id ?? ids.owner;
  users.push(ids.agent);
  await ownerDb.query(`delete from notification where user_id = any($1) or business_id = any($2)`, [users, biz]);
  await ownerDb.query(`delete from activity where account_id = $1 or business_id = any($2)`, [accountId, biz]);
  await ownerDb.query(`delete from document where business_id = any($1)`, [biz]);
  await ownerDb.query(`delete from note where business_id = any($1)`, [biz]);
  await ownerDb.query(`update purchase_order set pipeline_record_id = null where business_id = any($1)`, [biz]);
  await ownerDb.query(`delete from stage_event where pipeline_record_id in (select id from pipeline_record where business_id = any($1))`, [biz]);
  await ownerDb.query(`delete from pipeline_record where business_id = any($1)`, [biz]);
  await ownerDb.query(`delete from purchase_order_line where purchase_order_id in (select id from purchase_order where business_id = any($1))`, [biz]);
  await ownerDb.query(`delete from purchase_order where business_id = any($1)`, [biz]);
  await ownerDb.query(`delete from product where business_id = any($1)`, [biz]);
  await ownerDb.query(`delete from access_grant where membership_id in (select id from membership where business_id = any($1))`, [biz]);
  await ownerDb.query(`delete from membership where business_id = any($1)`, [biz]);
  await ownerDb.query(`delete from contact where business_id = any($1)`, [biz]);
  await ownerDb.query(`delete from pipeline_stage where pipeline_def_id in (select id from pipeline_def where business_id = any($1))`, [biz]);
  await ownerDb.query(`delete from pipeline_def where business_id = any($1)`, [biz]);
  await ownerDb.query(`delete from list_option where account_id = $1`, [accountId]);
  await ownerDb.query(`delete from location where business_id = any($1)`, [biz]);
  await ownerDb.query(`delete from setup_checklist_item where business_id = any($1)`, [biz]);
  await ownerDb.query(`delete from business_module where business_id = any($1)`, [biz]);
  await ownerDb.query(`delete from access_grant where membership_id in (select id from membership where business_id = any($1))`, [biz]);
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

describe('giving access', () => {
  it('only the owner gives access; the contact needs a phone', async () => {
    expect((await api('manager').post(at(`/records/${shipmentId}/access`), { contactId: contacts.agent })).status).toBe(403);
    expect((await api('manager').get(at(`/records/${shipmentId}/access`))).status).toBe(403);
    const none = await api('owner').post(at(`/records/${shipmentId}/access`), { contactId: contacts.nophone });
    expect(none.status).toBe(400);
    expect(none.body.error.details.fields[0].message).toMatch(/mobile number/);
  });

  it('a full member of the business is refused (they see it already)', async () => {
    const res = await api('owner').post(at(`/records/${shipmentId}/access`), { contactId: contacts.staffPhone });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('ALREADY_MEMBER');
  });

  it('gives the clearing agent access with a temporary password, once', async () => {
    const res = await api('owner').post(at(`/records/${shipmentId}/access`), { contactId: contacts.agent });
    expect(res.status).toBe(201);
    const body = giveAccessResponseSchema.parse(res.body);
    expect(body.temporaryPassword).toEqual(expect.any(String));
    expect(body.access).toMatchObject({ contact: { name: 'Test Agent' }, person: { phone: agentPhone }, actions: ['view', 'record_stage', 'add_files'] });
    grantId = body.access.grantId;
    const again = await api('owner').post(at(`/records/${shipmentId}/access`), { contactId: contacts.agent });
    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({ temporaryPassword: null, access: { grantId } });
    const list = await api('owner').get(at(`/records/${shipmentId}/access`));
    expect(list.body.data).toHaveLength(1);

    const signIn = await request(app.server).post('/api/v1/auth/sign-in/phone-number').send({ phoneNumber: agentPhone, password: body.temporaryPassword });
    expect(signIn.status).toBe(200);
    tokens.agent = signIn.headers['set-auth-token'] as string;
    const me = meResponseSchema.parse((await api('agent').get('/me')).body);
    expect(me.mustChangePassword).toBe(true);
    expect(me.memberships).toEqual([expect.objectContaining({ businessId, role: 'Outside party', permissions: [], contactId: contacts.agent })]);
  });
});

describe('what the agent can do', () => {
  it('sees only the granted shipment, and nothing else of the business', async () => {
    const list = await api('agent').get(at('/records?status=active'));
    expect(list.body.data.map((r: { id: string }) => r.id)).toEqual([shipmentId]);
    expect((await api('agent').get(at(`/records/${otherShipmentId}`))).status).toBe(404);
    expect((await api('agent').get(at('/purchase-orders'))).body.data).toEqual([]);
    expect((await api('agent').get(at('/contacts'))).body.data ?? []).toEqual([]);
    expect((await api('agent').get(at(`/records/${shipmentId}/access`))).status).toBe(403);
  });

  it('records a stage, marked "outside party, directly"; the owner gets a notice', async () => {
    const res = await api('agent').post(at(`/records/${shipmentId}/stage-events`), { stageId: stage('At Modjo') });
    expect(res.status).toBe(201);
    expect(res.body.source.type).toBe('outside_direct');
    const s = shipmentSchema.parse((await api('owner').get(at(`/records/${shipmentId}`))).body);
    expect(s.events[0]).toMatchObject({ stageName: 'At Modjo', source: { type: 'outside_direct', contact: { name: 'Test Agent' } } });
    const notices = await ownerDb.query(`select title from notification where user_id = $1 and business_id = $2`, [ids.owner, businessId]);
    expect(notices.rows.map((r) => r.title)).toContain('Test Agent recorded At Modjo on ' + s.code);
  });

  it('a staff entry also leaves a notice; the owner\'s own does not', async () => {
    await api('manager').post(at(`/records/${shipmentId}/stage-events`), { stageId: stage('In production') });
    await api('owner').post(at(`/records/${shipmentId}/stage-events`), { stageId: stage('Shipped from China') });
    const notices = await ownerDb.query(`select title from notification where user_id = $1 and business_id = $2 order by created_at`, [ids.owner, businessId]);
    expect(notices.rows.map((r) => r.title)).toEqual([expect.stringMatching(/^Test Agent recorded/), expect.stringMatching(/^Access Manager recorded In production/)]);
  });

  it('every history line says where the news came from; actorType=outside keeps the agent\'s', async () => {
    const feed = (await api('owner').get(at(`/activity?recordType=pipeline_record&recordId=${shipmentId}`))).body.data as Activity[];
    feed.forEach((a) => activitySchema.parse(a));
    const byAction = (who: string) => feed.find((a) => a.action === 'stage_recorded' && a.actor?.name === who)!;
    expect(byAction('Test Agent').source).toMatchObject({ type: 'outside_direct', contact: { id: contacts.agent, name: 'Test Agent' } });
    expect(byAction('Access Manager').source).toEqual({ type: 'staff', contact: null });
    expect(byAction('Access Owner').source).toEqual({ type: 'owner', contact: null });
    expect(feed.find((a) => a.action === 'access_given')).toMatchObject({ summary: 'Test Agent', source: { type: 'owner' } });
    const outside = (await api('owner').get(at(`/activity?recordId=${shipmentId}&actorType=outside`))).body.data as Activity[];
    expect(outside.map((a) => a.action)).toEqual(['stage_recorded']);
  });

  it('may add files, but not change the shipment, and writes and reads no notes', async () => {
    const upload = await api('agent').post(at('/documents/upload-url'), {
      recordType: 'pipeline_record', recordId: shipmentId, fileName: 'declaration.pdf', mimeType: 'application/pdf', sizeBytes: 1000,
    });
    expect(upload.status).toBe(200);
    const s = (await api('agent').get(at(`/records/${shipmentId}`))).body;
    expect((await api('agent').patch(at(`/records/${shipmentId}`), { version: s.version, title: 'Mine now' })).status).toBe(403);
    await api('owner').post(at('/notes'), { body: 'Agent fee is too high', recordType: 'pipeline_record', recordId: shipmentId });
    expect((await api('agent').post(at('/notes'), { body: 'Hi', recordType: 'pipeline_record', recordId: shipmentId })).status).toBe(403);
    const notes = await api('agent').get(at(`/notes?recordType=pipeline_record&recordId=${shipmentId}`));
    expect(notes.body.data ?? []).toEqual([]);
  });
});

describe('removing access', () => {
  it('the owner removes it; the agent no longer sees the shipment; history keeps it', async () => {
    expect((await api('manager').delete(at(`/records/${shipmentId}/access/${grantId}`))).status).toBe(403);
    const res = await api('owner').delete(at(`/records/${shipmentId}/access/${grantId}`));
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
    expect((await api('agent').get(at(`/records/${shipmentId}`))).status).toBe(404);
    expect((await api('agent').post(at(`/records/${shipmentId}/stage-events`), { stageId: stage('At Djibouti') })).status).toBe(404);
    const feed = (await api('owner').get(at(`/activity?recordId=${shipmentId}`))).body.data as Activity[];
    expect(feed[0]).toMatchObject({ action: 'access_removed', summary: 'Test Agent' });
    // Given again later: the same login, no new password.
    const again = await api('owner').post(at(`/records/${shipmentId}/access`), { contactId: contacts.agent });
    expect(again.status).toBe(201);
    expect(again.body.temporaryPassword).toBeNull();
  });
});
