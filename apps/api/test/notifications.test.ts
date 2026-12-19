// In-app notifications and following records through the real API (Day 23): the owner follows every
// record by default, the creator and a task's assignee automatically; an entry notifies the record's
// followers (never the person who made it); "outside only" and "none" levels; reading one or all;
// a new notification is pushed live over the WebSocket (PRD ACT-3, the per-record part of ACT-4;
// API_Documentation.md §10). Test users use +2519203… to +2519205….
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import pg from 'pg';
import { followStatusSchema, notificationListSchema, type NotificationList } from '@obh/shared';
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
  owner: { fullName: 'Bell Owner', phone: `+2519203${suffix}`, password: 'owner-test-pass' },
  manager: { fullName: 'Bell Manager', phone: `+2519204${suffix}`, password: 'manager-test-pass' },
  clerk: { fullName: 'Bell Clerk', phone: `+2519205${suffix}`, password: 'clerk-test-pass' },
};
type Who = keyof typeof people;
const ids = { owner: '', manager: '', clerk: '' };
const tokens = { owner: '', manager: '', clerk: '' };
let accountId = '';
let businessId = '';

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
const inbox = async (who: Who, query = '') => {
  const res = await api(who).get(`/notifications${query}`);
  expect(res.status).toBe(200);
  return notificationListSchema.parse(res.body) as NotificationList;
};
/** Notifications about one record. */
const about = async (who: Who, recordId: string) =>
  (await inbox(who, '?limit=100')).data.filter((n) => n.activity?.recordId === recordId);

beforeAll(async () => {
  await app.ready();
  for (const [key, p] of Object.entries(people)) {
    ids[key as Who] = await createUserWithProfile(auth, workerPool, { ...p, mustChangePassword: false });
  }
  const one = async (sql: string, params: unknown[]) => (await workerPool.query(sql, params)).rows[0].id as string;
  accountId = await one(`insert into account (name, owner_user_id) values ('Bell Test Group', $1) returning id`, [ids.owner]);
  const role = async (name: string, perms: string[]) => {
    const id = await one(`insert into role (account_id, name) values ($1, $2) returning id`, [accountId, name]);
    for (const p of perms) {
      const [module, action] = p.split('.');
      await workerPool.query(`insert into role_permission (role_id, module, action) values ($1, $2, $3)`, [id, module, action]);
    }
    return id;
  };
  const managerRole = await role('Manager', ['escalations.view', 'escalations.create', 'tasks.view', 'tasks.create', 'tasks.edit',
    'pipelines.view', 'pipelines.create', 'pipelines.edit', 'contacts.view', 'contacts.create', 'notes.view', 'notes.create']);
  const clerkRole = await role('Clerk', ['escalations.view', 'escalations.create', 'tasks.view', 'pipelines.view']);
  for (const [key, p] of Object.entries(people)) {
    const res = await request(app.server).post('/api/v1/auth/sign-in/phone-number').send({ phoneNumber: p.phone, password: p.password });
    tokens[key as Who] = res.headers['set-auth-token'] as string;
  }
  businessId = (await api('owner').post('/businesses', { name: 'Bell EV', templateId: '01930000-0000-7000-8000-000000000001' })).body.id;
  await workerPool.query(`insert into membership (user_id, business_id, role_id, can_see_money) values ($1, $2, $3, false)`, [ids.manager, businessId, managerRole]);
  await workerPool.query(`insert into membership (user_id, business_id, role_id, can_see_money) values ($1, $2, $3, false)`, [ids.clerk, businessId, clerkRole]);
});

afterAll(async () => {
  await app.close();
  const users = Object.values(ids);
  const biz = [businessId];
  await ownerDb.query(`delete from notification where user_id = any($1) or business_id = any($2)`, [users, biz]);
  await ownerDb.query(`delete from record_follower where business_id = any($1) or user_id = any($2)`, [biz, users]);
  await ownerDb.query(`delete from activity where account_id = $1 or business_id = any($2)`, [accountId, biz]);
  await ownerDb.query(`delete from note where business_id = any($1)`, [biz]);
  await ownerDb.query(`delete from task where account_id = $1`, [accountId]);
  await ownerDb.query(`delete from escalation where business_id = any($1)`, [biz]);
  await ownerDb.query(`delete from stage_event where pipeline_record_id in (select id from pipeline_record where business_id = any($1))`, [biz]);
  await ownerDb.query(`delete from pipeline_record where business_id = any($1)`, [biz]);
  await ownerDb.query(`delete from pipeline_stage where pipeline_def_id in (select id from pipeline_def where business_id = any($1))`, [biz]);
  await ownerDb.query(`delete from pipeline_def where business_id = any($1)`, [biz]);
  await ownerDb.query(`delete from contact where business_id = any($1)`, [biz]);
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

describe('who is notified', () => {
  let escalationId = '';

  it('the owner follows every record by default; the person who acted is never notified', async () => {
    const raised = await api('manager').post(at('/escalations'), { type: 'problem', title: 'Cooler broken' });
    expect(raised.status).toBe(201);
    escalationId = raised.body.id;
    const owner = await about('owner', escalationId);
    expect(owner).toHaveLength(1);
    expect(owner[0]!.activity).toMatchObject({ recordType: 'escalation', actor: { name: 'Bell Manager' } });
    expect(owner[0]).toMatchObject({ businessName: 'Bell EV', readAt: null });
    expect(await about('manager', escalationId)).toEqual([]);
    expect(await about('clerk', escalationId)).toEqual([]); // not following

    expect((await api('owner').get(`/followers/escalation/${escalationId}`)).body).toEqual({
      recordType: 'escalation', recordId: escalationId, level: 'all', automatic: true,
    });
    // The creator follows automatically; others don't until they choose.
    expect((await api('manager').get(`/followers/escalation/${escalationId}`)).body).toMatchObject({ level: 'all', automatic: true });
    expect((await api('clerk').get(`/followers/escalation/${escalationId}`)).body).toMatchObject({ level: 'none', automatic: false });
  });

  it('the creator and the assignee follow a task; a specific message replaces the general one', async () => {
    const task = (await api('manager').post(at('/tasks'), { title: 'Count the bajajs', assigneeUserId: ids.clerk })).body;
    const clerk = await about('clerk', task.id);
    expect(clerk).toHaveLength(1);
    expect(clerk[0]!.title).toBe('New task: Count the bajajs');
    expect(followStatusSchema.parse((await api('clerk').get(`/followers/task/${task.id}`)).body)).toMatchObject({ level: 'all', automatic: true });

    // The clerk starts it: the manager (creator) and the owner hear about it, the clerk doesn't.
    expect((await api('clerk').patch(at(`/tasks/${task.id}`), { version: task.version, status: 'in_progress' })).status).toBe(200);
    expect(await about('manager', task.id)).toHaveLength(1);
    expect(await about('owner', task.id)).toHaveLength(2); // created + started
    expect(await about('clerk', task.id)).toHaveLength(1);
  });

  it('following by choice: all, then none', async () => {
    expect((await api('clerk').put(`/followers/escalation/${escalationId}`, { level: 'all' })).body).toEqual({
      recordType: 'escalation', recordId: escalationId, level: 'all', automatic: false,
    });
    await api('manager').post(at('/notes'), { recordType: 'escalation', recordId: escalationId, body: 'Technician comes tomorrow' });
    expect(await about('clerk', escalationId)).toHaveLength(1);

    await api('clerk').put(`/followers/escalation/${escalationId}`, { level: 'none' });
    await api('manager').post(at('/notes'), { recordType: 'escalation', recordId: escalationId, body: 'Fixed' });
    expect(await about('clerk', escalationId)).toHaveLength(1);
    // The owner can stop following too.
    await api('owner').put(`/followers/escalation/${escalationId}`, { level: 'none' });
    const before = (await about('owner', escalationId)).length;
    await api('manager').post(at('/notes'), { recordType: 'escalation', recordId: escalationId, body: 'Really fixed' });
    expect(await about('owner', escalationId)).toHaveLength(before);
  });

  it('"outside parties only": staff entries are quiet, news from the clearing agent notifies', async () => {
    const pipelines = (await api('owner').get(at('/pipelines'))).body.data as { id: string; codePrefix: string; stages: { id: string; name: string }[] }[];
    const sh = pipelines.find((p) => p.codePrefix === 'SH')!;
    const stage = (name: string) => sh.stages.find((s) => s.name === name)!.id;
    const contact = await api('manager').post(at('/contacts'), { type: 'supplier', name: 'Bell Clearing' });
    expect(contact.status).toBe(201);
    const agent = contact.body.id as string;
    const ship = (await api('manager').post(at('/records'), { pipelineId: sh.id, title: 'Bell batch' })).body.id;
    await api('owner').put(`/followers/pipeline_record/${ship}`, { level: 'outside_only' });

    await api('manager').post(at(`/records/${ship}/stage-events`), { stageId: stage('In production') });
    expect(await about('owner', ship)).toHaveLength(1); // only "created", from before the choice
    await api('manager').post(at(`/records/${ship}/stage-events`), {
      stageId: stage('At Djibouti'), source: { type: 'outside_by_phone', contactId: agent },
    });
    const news = await about('owner', ship);
    expect(news).toHaveLength(2);
    expect(news[0]!.activity!.source).toMatchObject({ type: 'outside_by_phone', contact: { name: 'Bell Clearing' } });
  });

  it('only records the person can see; unknown types are not found', async () => {
    expect((await api('clerk').get(`/followers/escalation/${uuidv7()}`)).status).toBe(404);
    expect((await api('clerk').get(`/followers/business/${businessId}`)).status).toBe(404);
  });
});

describe('reading', () => {
  it('unread count, unread filter, read one, read all; someone else\'s is not found', async () => {
    const all = await inbox('owner');
    expect(all.unreadCount).toBeGreaterThan(0);
    expect(all.data.map((n) => n.createdAt)).toEqual([...all.data.map((n) => n.createdAt)].sort().reverse());
    const first = all.data[0]!;
    const read = await api('owner').post(`/notifications/${first.id}/read`);
    expect(read.status).toBe(200);
    expect(read.body.readAt).not.toBeNull();
    expect((await inbox('owner')).unreadCount).toBe(all.unreadCount - 1);
    expect((await inbox('owner', '?unread=true')).data.map((n) => n.id)).not.toContain(first.id);

    expect((await api('clerk').post(`/notifications/${first.id}/read`)).status).toBe(404);
    const done = await api('owner').post('/notifications/read-all');
    expect(done.body).toMatchObject({ unreadCount: 0 });
    expect((await inbox('owner')).unreadCount).toBe(0);
  });
});

describe('live', () => {
  it('a new notification is pushed to the person\'s open app', async () => {
    const address = await app.listen({ port: 0, host: '127.0.0.1' });
    const ws = new WebSocket(`${address.replace('http', 'ws')}/api/v1/live`);
    const messages: any[] = [];
    ws.addEventListener('message', (e) => messages.push(JSON.parse(String(e.data))));
    await new Promise((r) => ws.addEventListener('open', r));
    ws.send(JSON.stringify({ type: 'auth', token: tokens.clerk }));
    const waitFor = async (pred: (m: any) => boolean) => {
      for (let i = 0; i < 40; i++) {
        const m = messages.find(pred);
        if (m) return m;
        await new Promise((r) => setTimeout(r, 100));
      }
      throw new Error('no message');
    };
    await waitFor((m) => m.type === 'ready');

    const task = (await api('owner').post(at('/tasks'), { title: 'Live one', assigneeUserId: ids.clerk })).body;
    const pushed = await waitFor((m) => m.type === 'notification');
    const mine = await about('clerk', task.id);
    expect(pushed.id).toBe(mine[0]!.id);
    ws.close();
  });
});
