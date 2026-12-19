// Tasks through the real API: create, assign, due dates, status, complete, archive, role scope,
// General space, activity and notifications (API_Documentation.md §6 "Tasks", §13; PRD TSK-1).
// Test users use +2519160… to +2519166….
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import pg from 'pg';
import { taskSchema, type Task } from '@obh/shared';
import { uuidv7 } from '@obh/shared/server';
import { buildApp } from '../src/app.ts';
import { createAuth } from '../src/auth.ts';
import { withUser } from '../src/db.ts';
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
  owner: { fullName: 'Task Owner', phone: `+2519166${suffix}`, password: 'owner-test-pass' },
  manager: { fullName: 'Task Manager', phone: `+2519165${suffix}`, password: 'manager-test-pass' },
  staff: { fullName: 'Task Staff', phone: `+2519164${suffix}`, password: 'staff-test-pass' },
  staff2: { fullName: 'Task Staff Two', phone: `+2519163${suffix}`, password: 'staff2-test-pass' },
  board: { fullName: 'Task Board', phone: `+2519162${suffix}`, password: 'board-test-pass' },
  assistant: { fullName: 'Task Assistant', phone: `+2519161${suffix}`, password: 'assistant-test-pass' },
  stranger: { fullName: 'Task Stranger', phone: `+2519160${suffix}`, password: 'stranger-test-pass' },
};
type Who = keyof typeof people;
const ids = { owner: '', manager: '', staff: '', staff2: '', board: '', assistant: '', stranger: '' };
const tokens = { owner: '', manager: '', staff: '', staff2: '', board: '', assistant: '', stranger: '' };
let accountId = '';
let businessId = '';
let otherBusinessId = '';
let today = '';
let yesterday = '';

const api = (who: Who) => {
  const t = (r: request.Test) => r.set('authorization', `Bearer ${tokens[who]}`);
  return {
    get: (path: string) => t(request(app.server).get(`/api/v1${path}`)),
    post: (path: string, body: object = {}) => t(request(app.server).post(`/api/v1${path}`)).send(body),
    patch: (path: string, body: object) => t(request(app.server).patch(`/api/v1${path}`)).send(body),
    put: (path: string, body: object) => t(request(app.server).put(`/api/v1${path}`)).send(body),
    del: (path: string) => t(request(app.server).delete(`/api/v1${path}`)),
  };
};
const tasks = (path = '', space = businessId) => `/businesses/${space}/tasks${path}`;
async function create(who: Who, body: object, space = businessId) {
  const res = await api(who).post(tasks('', space), body);
  expect(res.status).toBe(201);
  return taskSchema.parse(res.body);
}
const titles = (res: request.Response) => (res.body.data as Task[]).map((t) => t.title);

beforeAll(async () => {
  await app.ready();
  for (const [key, p] of Object.entries(people)) {
    ids[key as Who] = await createUserWithProfile(auth, workerPool, { ...p, mustChangePassword: false });
  }
  const one = async (sql: string, params: unknown[]) => (await workerPool.query(sql, params)).rows[0].id as string;
  accountId = await one(`insert into account (name, owner_user_id) values ('Task Test Group', $1) returning id`, [ids.owner]);
  businessId = await one(`insert into business (account_id, name) values ($1, 'Task Drinks') returning id`, [accountId]);
  otherBusinessId = await one(`insert into business (account_id, name) values ($1, 'Task Other') returning id`, [accountId]);
  const role = async (name: string, perms: string[]) => {
    const id = await one(`insert into role (account_id, name) values ($1, $2) returning id`, [accountId, name]);
    for (const p of perms) {
      const [module, action, scope = 'all'] = p.split('.');
      await workerPool.query(`insert into role_permission (role_id, module, action, scope) values ($1, $2, $3, $4)`,
        [id, module, action, scope]);
    }
    return id;
  };
  const roles = {
    manager: await role('Manager', ['tasks.view', 'tasks.create', 'tasks.edit']),
    staff: await role('Staff', ['tasks.view.assigned', 'tasks.edit.assigned']),
    board: await role('Board member', ['reports.view']),
    assistant: await role('Assistant', ['tasks.view.own', 'tasks.create.own', 'tasks.edit.own']),
  };
  const member = (who: Who, role: string, biz = businessId) =>
    workerPool.query(`insert into membership (user_id, business_id, role_id) values ($1, $2, $3)`, [ids[who], biz, role]);
  await member('manager', roles.manager);
  await member('staff', roles.staff);
  await member('staff2', roles.staff);
  await member('board', roles.board);
  await member('assistant', roles.assistant);
  await member('stranger', roles.staff, otherBusinessId); // in the account, but not in this business
  for (const [key, p] of Object.entries(people)) {
    const res = await request(app.server).post('/api/v1/auth/sign-in/phone-number').send({ phoneNumber: p.phone, password: p.password });
    tokens[key as Who] = res.headers['set-auth-token'] as string;
  }
  const d = await ownerDb.query(
    `select (now() at time zone 'Africa/Addis_Ababa')::date::text as today, ((now() at time zone 'Africa/Addis_Ababa')::date - 1)::text as yesterday`);
  ({ today, yesterday } = d.rows[0]);
});

afterAll(async () => {
  await app.close();
  const biz = [businessId, otherBusinessId];
  const users = Object.values(ids);
  await ownerDb.query(`delete from notification where user_id = any($1)`, [users]);
  await ownerDb.query(`delete from record_follower where user_id = any($1) or created_by = any($1)`, [users]);
  await ownerDb.query(`delete from activity where account_id = $1`, [accountId]);
  await ownerDb.query(`delete from task where account_id = $1`, [accountId]);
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

describe('creating and listing tasks (TSK-1)', () => {
  let count: Task;

  it('the owner creates and assigns a task; the assignee is notified', async () => {
    count = await create('owner', { title: 'Count crates', assigneeUserId: ids.staff, dueDate: today, priority: 'high' });
    expect(count).toMatchObject({
      businessId, status: 'open', priority: 'high', dueDate: today, overdue: false, completedAt: null,
      assignee: { id: ids.staff, name: 'Task Staff' }, createdBy: { id: ids.owner, name: 'Task Owner' }, sourceEscalation: null,
    });
    const n = await ownerDb.query(`select title from notification where user_id = $1`, [ids.staff]);
    expect(n.rows.map((r) => r.title)).toContain('New task: Count crates');
  });

  it('sending the same id again returns the task instead of a duplicate', async () => {
    const id = uuidv7();
    const first = await api('manager').post(tasks(), { id, title: 'Call the supplier' });
    expect(first.status).toBe(201);
    const again = await api('manager').post(tasks(), { id, title: 'Call the supplier' });
    expect(again.status).toBe(200);
    expect(again.body.id).toBe(id);
  });

  it('refuses bad input, outsiders, roles without create, and assignees outside the business', async () => {
    const bad = await api('owner').post(tasks(), { title: '', dueDate: '17/12/2026', priority: 'now' });
    expect(bad.status).toBe(400);
    expect(bad.body.error.details.fields.map((f: { path: string }) => f.path)).toEqual(expect.arrayContaining(['title', 'dueDate', 'priority']));
    expect((await api('staff').post(tasks(), { title: 'x' })).status).toBe(403);
    expect((await api('stranger').post(tasks(), { title: 'x' })).status).toBe(404);
    const outside = await api('owner').post(tasks(), { title: 'x', assigneeUserId: ids.stranger });
    expect(outside.status).toBe(400);
    expect(outside.body.error.details.fields[0].path).toBe('assigneeUserId');
  });

  it('lists overdue first, then by due date and priority; filters by assignee, status and due', async () => {
    await create('manager', { title: 'Fix the cooler', assigneeUserId: ids.staff, dueDate: yesterday });
    await create('manager', { title: 'Paint the store', assigneeUserId: ids.staff2 });
    const all = await api('owner').get(tasks());
    expect(titles(all).slice(0, 2)).toEqual(['Fix the cooler', 'Count crates']);
    expect((all.body.data as Task[])[0]).toMatchObject({ overdue: true });
    expect(titles(await api('owner').get(tasks('?due=overdue')))).toEqual(['Fix the cooler']);
    expect(titles(await api('owner').get(tasks('?due=today')))).toEqual(['Count crates']);
    expect(titles(await api('staff').get(tasks('?assignee=me')))).toEqual(['Fix the cooler', 'Count crates']);
    expect(titles(await api('owner').get(tasks(`?assignee=${ids.staff2}`)))).toEqual(['Paint the store']);
    expect((await api('owner').get(tasks('?status=open,in_progress'))).body.data.length).toBe(4);
    expect((await api('owner').get(tasks('?status=done'))).body.data).toHaveLength(0);
    expect((await api('owner').get(tasks('?status=open,finished'))).status).toBe(400);
  });

  it('role scope decides who sees what (API §13)', async () => {
    // Staff (assigned): only their own tasks. Board (no tasks permission): nothing.
    expect(titles(await api('staff').get(tasks())).sort()).toEqual(['Count crates', 'Fix the cooler']);
    expect(titles(await api('staff2').get(tasks()))).toEqual(['Paint the store']);
    expect((await api('board').get(tasks())).body.data).toHaveLength(0);
    expect((await api('staff2').get(tasks(`/${count.id}`))).status).toBe(404);
    // Assistant (own): tasks they created or were given.
    await create('assistant', { title: 'Book the hall' });
    await create('manager', { title: 'Check the invoice', assigneeUserId: ids.assistant });
    expect(titles(await api('assistant').get(tasks())).sort()).toEqual(['Book the hall', 'Check the invoice']);
    // The database enforces the same rule, not only the API.
    const seen = await withUser(apiPool, ids.staff2, (db) => db.query(`select title from task where business_id = $1`, [businessId]));
    expect(seen.rows.map((r) => r.title)).toEqual(['Paint the store']);
  });

  it('a task assigned to someone without the tasks permission is still theirs', async () => {
    const t = await create('owner', { title: 'Sign the minutes', assigneeUserId: ids.board });
    expect(titles(await api('board').get(tasks()))).toEqual(['Sign the minutes']);
    const done = await api('board').post(tasks(`/${t.id}/complete`), { version: t.version });
    expect(done.status).toBe(200);
  });
});

describe('changing and completing tasks', () => {
  let task: Task;

  it('the assignee changes the status, but nothing else; other people cannot touch it', async () => {
    task = await create('owner', { title: 'Deliver to Hawassa', assigneeUserId: ids.staff2 });
    const started = await api('staff2').patch(tasks(`/${task.id}`), { version: task.version, status: 'in_progress' });
    expect(started.status).toBe(200);
    task = taskSchema.parse(started.body);
    expect(task.status).toBe('in_progress');
    // Staff hold tasks.edit for assigned tasks, so they may edit their own task's details...
    const retitled = await api('staff2').patch(tasks(`/${task.id}`), { version: task.version, title: 'Deliver to Hawassa today' });
    expect(retitled.status).toBe(200);
    task = taskSchema.parse(retitled.body);
    // ...but cannot hand it to someone else (the database refuses).
    expect((await api('staff2').patch(tasks(`/${task.id}`), { version: task.version, assigneeUserId: ids.staff })).status).toBe(403);
    // The board member (no edit right) may change only the status of their own task.
    const t = await create('owner', { title: 'Read the report', assigneeUserId: ids.board });
    const edit = await api('board').patch(tasks(`/${t.id}`), { version: t.version, dueDate: today });
    expect(edit.status).toBe(403);
    expect(edit.body.error.message).toMatch(/only the status/);
    expect((await api('staff').patch(tasks(`/${task.id}`), { version: task.version, status: 'done' })).status).toBe(404);
  });

  it('gives 409 with the current task when someone saved first', async () => {
    const stale = await api('manager').patch(tasks(`/${task.id}`), { version: task.version - 1, priority: 'urgent' });
    expect(stale.status).toBe(409);
    expect(stale.body.error.details.current.id).toBe(task.id);
  });

  it('the manager reassigns it; the new assignee is notified', async () => {
    const moved = await api('manager').patch(tasks(`/${task.id}`), { version: task.version, assigneeUserId: ids.staff });
    expect(moved.status).toBe(200);
    task = taskSchema.parse(moved.body);
    expect(task.assignee?.id).toBe(ids.staff);
    const n = await ownerDb.query(`select title from notification where user_id = $1`, [ids.staff]);
    expect(n.rows.map((r) => r.title)).toContain('New task: Deliver to Hawassa today');
  });

  it('the assignee completes it with a note; the creator is notified; finishing twice is refused', async () => {
    const done = await api('staff').post(tasks(`/${task.id}/complete`), { version: task.version, note: 'Delivered 40 crates' });
    expect(done.status).toBe(200);
    task = taskSchema.parse(done.body);
    expect(task.status).toBe('done');
    expect(task.completedAt).not.toBeNull();
    const n = await ownerDb.query(`select title, body from notification where user_id = $1`, [ids.owner]);
    expect(n.rows).toContainEqual({ title: 'Task done: Deliver to Hawassa today', body: 'Delivered 40 crates' });
    const again = await api('staff').post(tasks(`/${task.id}/complete`), { version: task.version });
    expect(again.status).toBe(422);
    expect(again.body.error.details.rule).toBe('task_not_open');
  });

  it('reopening clears the completion time; the activity feed has every step', async () => {
    const reopened = await api('manager').patch(tasks(`/${task.id}`), { version: task.version, status: 'open' });
    expect(reopened.status).toBe(200);
    expect(reopened.body.completedAt).toBeNull();
    const feed = await api('owner').get(`/businesses/${businessId}/activity?recordType=task&recordId=${task.id}`);
    expect((feed.body.data as Array<{ action: string }>).map((a) => a.action).reverse())
      .toEqual(['created', 'started', 'edited', 'edited', 'completed', 'reopened']);
  });

  it('task activity is shown only to people who can see the task', async () => {
    const feed = await api('staff2').get(`/businesses/${businessId}/activity?recordType=task`);
    const recordIds = new Set((feed.body.data as Array<{ recordId: string }>).map((a) => a.recordId));
    const visible = new Set(((await api('staff2').get(tasks())).body.data as Task[]).map((t) => t.id));
    expect([...recordIds].every((id) => visible.has(id))).toBe(true);
    expect(recordIds.has(task.id)).toBe(false); // no longer theirs
  });

  it('archiving: the owner or the creator; the assignee cannot', async () => {
    const mine = await create('assistant', { title: 'Order paper', assigneeUserId: ids.staff });
    expect((await api('staff').del(tasks(`/${mine.id}`))).status).toBe(403);
    const archived = await api('assistant').del(tasks(`/${mine.id}`));
    expect(archived.status).toBe(200);
    expect(archived.body.archivedAt).not.toBeNull();
    expect(titles(await api('owner').get(tasks()))).not.toContain('Order paper');
    expect((await api('owner').patch(tasks(`/${mine.id}`), { version: archived.body.version, title: 'x' })).status).toBe(404);
  });

  it('a switched-off Tasks module blocks new work but keeps tasks readable', async () => {
    const setTasks = (enabled: boolean) => api('owner').put(`/businesses/${businessId}/modules`, { modules: [{ module: 'tasks', enabled }] });
    expect((await setTasks(false)).status).toBe(200);
    const blocked = await api('owner').post(tasks(), { title: 'Blocked' });
    expect(blocked.status).toBe(422);
    expect(blocked.body.error.details).toEqual({ rule: 'module_off', module: 'tasks' });
    expect((await api('manager').patch(tasks(`/${task.id}`), { version: task.version + 1, status: 'done' })).status).toBe(422);
    expect((await api('owner').get(tasks())).status).toBe(200);
    expect((await setTasks(true)).status).toBe(200);
  });
});

describe("the owner's General space", () => {
  it('only the owner creates General tasks; he may give one to anyone in his businesses', async () => {
    const own = await create('owner', { title: 'Renew my licence', dueDate: today }, 'general');
    expect(own.businessId).toBeNull();
    const given = await create('owner', { title: 'Collect the car', assigneeUserId: ids.stranger }, 'general');
    expect(given.assignee?.id).toBe(ids.stranger);
    expect((await api('manager').post(tasks('', 'general'), { title: 'x' })).status).toBe(403);
    const outside = await api('owner').post(tasks('', 'general'), { title: 'x', assigneeUserId: uuidv7() });
    expect(outside.status).toBe(400);
  });

  it('the assignee sees and completes only their General task; the owner sees its activity', async () => {
    expect(titles(await api('owner').get(tasks('', 'general'))).sort()).toEqual(['Collect the car', 'Renew my licence']);
    const theirs = await api('stranger').get(tasks('?assignee=me', 'general'));
    expect(titles(theirs)).toEqual(['Collect the car']);
    expect(titles(await api('manager').get(tasks('', 'general')))).toEqual([]);
    const t = (theirs.body.data as Task[])[0]!;
    expect((await api('stranger').patch(tasks(`/${t.id}`, 'general'), { version: t.version, title: 'x' })).status).toBe(403);
    const done = await api('stranger').post(tasks(`/${t.id}/complete`, 'general'), { version: t.version });
    expect(done.status).toBe(200);
    const feed = await api('owner').get(`/businesses/general/activity?recordId=${t.id}`);
    expect((feed.body.data as Array<{ action: string }>).map((a) => a.action)).toEqual(['completed', 'created']);
    const n = await ownerDb.query(`select title from notification where user_id = $1 and business_id is null`, [ids.owner]);
    expect(n.rows.map((r) => r.title)).toContain('Task done: Collect the car');
  });
});
