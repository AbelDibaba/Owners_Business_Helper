// Escalations through the real API: raise, inbox, edit, withdraw, decisions, activity, notifications
// (API_Documentation.md §6, §10; PRD ESC-1, ESC-2, ACT-1, USR-2). Test users use +2519167…/+2519168…/+2519169….
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import pg from 'pg';
import { decisionResponseSchema, escalationSchema, type Escalation } from '@obh/shared';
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
const people = {
  owner: { fullName: 'Esc Owner', phone: `+2519169${suffix}`, password: 'owner-test-pass' },
  manager: { fullName: 'Esc Manager', phone: `+2519168${suffix}`, password: 'manager-test-pass' },
  staff: { fullName: 'Esc Staff', phone: `+2519167${suffix}`, password: 'staff-test-pass' },
};
const ids = { owner: '', manager: '', staff: '' };
const tokens = { owner: '', manager: '', staff: '' };
let accountId = '';
let businessId = '';
let otherBusinessId = '';

const api = (who: keyof typeof people) => {
  const t = (r: request.Test) => r.set('authorization', `Bearer ${tokens[who]}`);
  return {
    get: (path: string) => t(request(app.server).get(`/api/v1${path}`)),
    post: (path: string, body: object = {}) => t(request(app.server).post(`/api/v1${path}`)).send(body),
    patch: (path: string, body: object) => t(request(app.server).patch(`/api/v1${path}`)).send(body),
    put: (path: string, body: object) => t(request(app.server).put(`/api/v1${path}`)).send(body),
    del: (path: string) => t(request(app.server).delete(`/api/v1${path}`)),
  };
};
const esc = (path = '') => `/businesses/${businessId}/escalations${path}`;
async function raise(who: keyof typeof people, body: object) {
  const res = await api(who).post(esc(), body);
  expect(res.status).toBe(201);
  return escalationSchema.parse(res.body);
}

beforeAll(async () => {
  await app.ready();
  for (const [key, p] of Object.entries(people)) {
    ids[key as keyof typeof ids] = await createUserWithProfile(auth, workerPool, { ...p, mustChangePassword: false });
  }
  const one = async (sql: string, params: unknown[]) => (await workerPool.query(sql, params)).rows[0].id as string;
  accountId = await one(`insert into account (name, owner_user_id) values ('Esc Test Group', $1) returning id`, [ids.owner]);
  businessId = await one(`insert into business (account_id, name) values ($1, 'Esc SACCO') returning id`, [accountId]);
  otherBusinessId = await one(`insert into business (account_id, name) values ($1, 'Esc Other') returning id`, [accountId]);
  const role = async (name: string, perms: string[]) => {
    const id = await one(`insert into role (account_id, name) values ($1, $2) returning id`, [accountId, name]);
    for (const p of perms) {
      const [module, action] = p.split('.');
      await workerPool.query(`insert into role_permission (role_id, module, action) values ($1, $2, $3)`, [id, module, action]);
    }
    return id;
  };
  const managerRole = await role('Manager', ['escalations.view', 'escalations.create', 'escalations.edit', 'tasks.view']);
  const staffRole = await role('Staff', ['escalations.view', 'escalations.create']);
  await workerPool.query(
    `insert into membership (user_id, business_id, role_id, can_see_money) values ($1, $3, $4, true), ($2, $3, $5, false)`,
    [ids.manager, ids.staff, businessId, managerRole, staffRole]);
  for (const [key, p] of Object.entries(people)) {
    const res = await request(app.server).post('/api/v1/auth/sign-in/phone-number').send({ phoneNumber: p.phone, password: p.password });
    tokens[key as keyof typeof tokens] = res.headers['set-auth-token'] as string;
  }
});

afterAll(async () => {
  await app.close();
  const biz = [businessId, otherBusinessId];
  const users = Object.values(ids);
  await ownerDb.query(`delete from notification where business_id = any($1)`, [biz]);
  await ownerDb.query(`delete from activity where business_id = any($1)`, [biz]);
  await ownerDb.query(`delete from task where business_id = any($1)`, [biz]);
  await ownerDb.query(`delete from escalation where business_id = any($1)`, [biz]);
  await ownerDb.query(`delete from private.sequence_counter where business_id = any($1)`, [biz]);
  await ownerDb.query(`delete from business_module where business_id = any($1)`, [biz]);
  await ownerDb.query(`delete from membership where business_id = any($1)`, [biz]);
  await ownerDb.query(`delete from business where account_id = $1`, [accountId]);
  await ownerDb.query(`delete from role_permission where role_id in (select id from role where account_id = $1)`, [accountId]);
  await ownerDb.query(`delete from role where account_id = $1`, [accountId]);
  await ownerDb.query(`delete from account where id = $1`, [accountId]);
  await ownerDb.query(`delete from profile where id = any($1)`, [users]);
  await ownerDb.query(`delete from auth."user" where id = any($1)`, [users]);
  await Promise.all([ownerDb.end(), apiPool.end(), authPool.end(), workerPool.end()]);
});

describe('raising escalations (ESC-1)', () => {
  let loan: Escalation;

  it('any member with the permission raises one; it gets a code and the owner is notified', async () => {
    loan = await raise('staff', { type: 'approval', title: 'Loan request for member 1042', amount: '250000', priority: 'high' });
    expect(loan).toMatchObject({ code: 'ES-001', status: 'open', priority: 'high', raisedBy: { id: ids.staff, name: 'Esc Staff' } });
    expect(loan.amount).toBeNull(); // the staff member cannot see money (USR-2)
    const seen = escalationSchema.parse((await api('owner').get(esc(`/${loan.id}`))).body);
    expect(seen.amount).toEqual({ amount: '250000.00', currency: 'ETB' });

    const n = await ownerDb.query(`select title from notification where user_id = $1 and business_id = $2`, [ids.owner, businessId]);
    expect(n.rows.map((r) => r.title)).toContain('New escalation ES-001: Loan request for member 1042');
  });

  it('refuses bad input and people outside the business', async () => {
    const bad = await api('staff').post(esc(), { type: 'gossip', title: '', amount: '12,5' });
    expect(bad.status).toBe(400);
    expect(bad.body.error.details.fields.map((f: { path: string }) => f.path)).toEqual(expect.arrayContaining(['type', 'title', 'amount']));
    expect((await api('staff').post(`/businesses/${otherBusinessId}/escalations`, { type: 'info', title: 'x' })).status).toBe(404);
  });

  it('lists urgent first, then newest, with filters and pages', async () => {
    await raise('manager', { type: 'problem', title: 'Generator broke', priority: 'urgent' });
    await raise('manager', { type: 'info', title: 'Board meets Friday' });
    const all = (await api('owner').get(esc())).body.data as Escalation[];
    expect(all.map((e) => e.title)).toEqual(['Generator broke', 'Loan request for member 1042', 'Board meets Friday']);
    expect((await api('owner').get(esc('?type=info'))).body.data).toHaveLength(1);
    expect((await api('staff').get(esc('?raisedBy=me'))).body.data.map((e: Escalation) => e.code)).toEqual(['ES-001']);
    const first = (await api('owner').get(esc('?limit=2'))).body;
    expect(first.data).toHaveLength(2);
    const second = (await api('owner').get(esc(`?limit=2&cursor=${first.nextCursor}`))).body;
    expect(second).toMatchObject({ nextCursor: null });
    expect(second.data).toHaveLength(1);
  });

  it('the raiser edits it while open; others need the edit permission', async () => {
    const edited = await api('staff').patch(esc(`/${loan.id}`), { version: loan.version, title: 'Loan request for member 1042 (Abebe)' });
    expect(edited.status).toBe(200);
    loan = escalationSchema.parse(edited.body);
    const byManager = await api('manager').patch(esc(`/${loan.id}`), { version: loan.version, priority: 'urgent' });
    expect(byManager.status).toBe(200);
    loan = escalationSchema.parse(byManager.body);
    const urgent = await raise('manager', { type: 'info', title: 'Manager note' });
    expect((await api('staff').patch(esc(`/${urgent.id}`), { version: urgent.version, title: 'Mine now' })).status).toBe(403);
  });

  describe('decisions (ESC-2)', () => {
    it('only a decider approves; the raiser can comment without changing the status', async () => {
      expect((await api('staff').post(esc(`/${loan.id}/decision`), { version: loan.version, decision: 'approve' })).status).toBe(403);
      expect((await api('manager').post(esc(`/${loan.id}/decision`), { version: loan.version, decision: 'approve' })).status).toBe(403);
      const comment = await api('staff').post(esc(`/${loan.id}/decision`), { version: loan.version, decision: 'comment', note: 'Guarantors are ready' });
      expect(comment.status).toBe(200);
      expect(comment.body.escalation.status).toBe('open');
      expect((await api('owner').post(esc(`/${loan.id}/decision`), { version: loan.version, decision: 'comment' })).status).toBe(400);
    });

    it('the owner approves in one call; the raiser is notified; a second decision is refused', async () => {
      const stale = await api('owner').post(esc(`/${loan.id}/decision`), { version: loan.version - 1, decision: 'approve' });
      expect(stale.status).toBe(409);
      const res = await api('owner').post(esc(`/${loan.id}/decision`), { version: loan.version, decision: 'approve', note: 'Approved. Check the guarantors first.' });
      expect(res.status).toBe(200);
      const body = decisionResponseSchema.parse(res.body);
      expect(body.escalation).toMatchObject({
        status: 'approved', decisionNote: 'Approved. Check the guarantors first.', decidedBy: { id: ids.owner },
      });
      expect(body.task).toBeNull();
      const again = await api('owner').post(esc(`/${loan.id}/decision`), { version: body.escalation.version, decision: 'reject' });
      expect(again.status).toBe(422);
      expect(again.body.error.details.rule).toBe('escalation_not_open');

      const n = await ownerDb.query(`select title, body from notification where user_id = $1`, [ids.staff]);
      expect(n.rows).toContainEqual({ title: 'ES-001: Loan request for member 1042 (Abebe) was approved', body: 'Approved. Check the guarantors first.' });
    });

    it('keeps the whole history in the activity feed (ACT-1)', async () => {
      const res = await api('manager').get(`/businesses/${businessId}/activity?recordType=escalation&recordId=${loan.id}`);
      expect(res.status).toBe(200);
      expect(res.body.data.map((a: { action: string }) => a.action)).toEqual(['approved', 'commented', 'edited', 'edited', 'raised']);
      expect(res.body.data[1]).toMatchObject({ summary: 'Guarantors are ready', actor: { id: ids.staff, name: 'Esc Staff' } });
    });

    it('converts to a task for a member, or refuses an outsider as assignee', async () => {
      const broken = (await api('owner').get(esc('?type=problem'))).body.data[0] as Escalation;
      const outsider = await api('owner').post(esc(`/${broken.id}/decision`), {
        version: broken.version, decision: 'convert_to_task', createTask: { title: 'Fix it', assigneeUserId: '00000000-0000-7000-8000-000000000000' },
      });
      expect(outsider.status).toBe(400);
      const res = await api('owner').post(esc(`/${broken.id}/decision`), {
        version: broken.version, decision: 'convert_to_task',
        createTask: { title: 'Call the generator technician', assigneeUserId: ids.manager, dueDate: '2026-12-20' },
      });
      expect(res.status).toBe(200);
      const body = decisionResponseSchema.parse(res.body);
      expect(body.escalation.status).toBe('converted');
      expect(body.task).toMatchObject({ title: 'Call the generator technician', assigneeUserId: ids.manager, dueDate: '2026-12-20', priority: 'urgent', status: 'open' });
      const t = await ownerDb.query(`select source_escalation_id from task where id = $1`, [body.task!.id]);
      expect(t.rows[0].source_escalation_id).toBe(broken.id);
      // The task's own history starts with where it came from; the manager (the assignee) sees it.
      const feed = await api('manager').get(`/businesses/${businessId}/activity?recordType=task&recordId=${body.task!.id}`);
      expect(feed.body.data.map((a: { action: string; summary: string }) => [a.action, a.summary])).toEqual([['created', `From ${broken.code}`]]);
      const task = await api('manager').get(`/businesses/${businessId}/tasks/${body.task!.id}`);
      expect(task.body.sourceEscalation).toEqual({ id: broken.id, code: broken.code });
    });
  });

  it('the raiser withdraws an open escalation, but not a decided one', async () => {
    const mine = await raise('staff', { type: 'info', title: 'Sent by mistake' });
    const res = await api('staff').del(esc(`/${mine.id}`));
    expect(res.status).toBe(200);
    expect(res.body.archivedAt).toBeTruthy();
    expect((await api('owner').get(esc())).body.data.map((e: Escalation) => e.id)).not.toContain(mine.id);
    expect((await api('staff').del(esc(`/${loan.id}`))).status).toBe(422);
  });

  it('blocks new work while the module is switched off, but keeps history readable', async () => {
    const setModule = (module: string, enabled: boolean) =>
      api('owner').put(`/businesses/${businessId}/modules`, { modules: [{ module, enabled }] });
    const open = await raise('manager', { type: 'approval', title: 'Buy a new printer' });

    expect((await setModule('tasks', false)).status).toBe(200);
    const convert = await api('owner').post(esc(`/${open.id}/decision`), { version: open.version, decision: 'convert_to_task' });
    expect(convert.status).toBe(422);
    expect(convert.body.error.details).toEqual({ rule: 'module_off', module: 'tasks' });

    expect((await setModule('escalations', false)).status).toBe(200);
    const raised = await api('staff').post(esc(), { type: 'info', title: 'Blocked' });
    expect(raised.status).toBe(422);
    expect(raised.body.error.details).toEqual({ rule: 'module_off', module: 'escalations' });
    expect((await api('owner').post(esc(`/${open.id}/decision`), { version: open.version, decision: 'approve' })).status).toBe(422);
    expect((await api('manager').patch(esc(`/${open.id}`), { version: open.version, title: 'x' })).status).toBe(422);
    expect((await api('owner').get(esc())).status).toBe(200);
    expect((await api('owner').get(esc(`/${open.id}`))).status).toBe(200);

    await setModule('escalations', true);
    await setModule('tasks', true);
    expect((await api('owner').post(esc(`/${open.id}/decision`), { version: open.version, decision: 'approve' })).status).toBe(200);
  });
});
