// Notes and decisions through the real API: business-level decisions with a contact, notes that
// follow their record (money entry, task), change and archive rights, contact filter, General,
// module off (PRD NOT-1; API_Documentation.md §6 "Notes", §13). Test users use +2519184… to +2519187….
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import pg from 'pg';
import { noteSchema, type Note } from '@obh/shared';
import { uuidv7 } from '@obh/shared/server';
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
  owner: { fullName: 'Notes Owner', phone: `+2519187${suffix}`, password: 'owner-test-pass' },
  manager: { fullName: 'Notes Manager', phone: `+2519186${suffix}`, password: 'manager-test-pass' },
  abebe: { fullName: 'Abebe Notes', phone: `+2519185${suffix}`, password: 'abebe-test-pass' },
  kebede: { fullName: 'Kebede Notes', phone: `+2519184${suffix}`, password: 'kebede-test-pass' },
};
type Who = keyof typeof people;
const ids = { owner: '', manager: '', abebe: '', kebede: '' };
const tokens = { owner: '', manager: '', abebe: '', kebede: '' };
let accountId = '';
let businessId = '';

const api = (who: Who) => {
  const t = (r: request.Test) => r.set('authorization', `Bearer ${tokens[who]}`);
  return {
    get: (path: string) => t(request(app.server).get(`/api/v1${path}`)),
    post: (path: string, body: object = {}) => t(request(app.server).post(`/api/v1${path}`)).send(body),
    patch: (path: string, body: object) => t(request(app.server).patch(`/api/v1${path}`)).send(body),
    del: (path: string) => t(request(app.server).delete(`/api/v1${path}`)),
  };
};
const notes = (path = '', space = businessId) => `/businesses/${space}/notes${path}`;
async function write(who: Who, body: object, space = businessId) {
  const res = await api(who).post(notes('', space), body);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return noteSchema.parse(res.body);
}
const bodies = (res: request.Response) => (res.body.data as Note[]).map((n) => n.body);
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Addis_Ababa' }).format(new Date());

beforeAll(async () => {
  await app.ready();
  for (const [key, p] of Object.entries(people)) {
    ids[key as Who] = await createUserWithProfile(auth, workerPool, { ...p, mustChangePassword: false });
  }
  const one = async (sql: string, params: unknown[]) => (await workerPool.query(sql, params)).rows[0].id as string;
  accountId = await one(`insert into account (name, owner_user_id) values ('Notes Test Group', $1) returning id`, [ids.owner]);
  const role = async (name: string, perms: string[]) => {
    const id = await one(`insert into role (account_id, name) values ($1, $2) returning id`, [accountId, name]);
    for (const p of perms) {
      const [module, action] = p.split('.');
      await workerPool.query(`insert into role_permission (role_id, module, action) values ($1, $2, $3)`, [id, module, action]);
    }
    return id;
  };
  // As the standard roles: the Manager may edit notes and create tasks and escalations; Staff may
  // write notes and record money; a viewer may only read notes.
  const roles = {
    manager: await role('Manager', ['notes.view', 'notes.create', 'notes.edit', 'tasks.view', 'tasks.create',
      'contacts.view', 'contacts.create', 'money.view', 'money.create']),
    staff: await role('Staff', ['notes.view', 'notes.create', 'money.view', 'money.create']),
    viewer: await role('Viewer', ['notes.view']),
  };
  for (const [key, p] of Object.entries(people)) {
    const res = await request(app.server).post('/api/v1/auth/sign-in/phone-number').send({ phoneNumber: p.phone, password: p.password });
    tokens[key as Who] = res.headers['set-auth-token'] as string;
  }
  const created = await api('owner').post('/businesses', { name: 'Notes Drinks', templateId: '01930000-0000-7000-8000-000000000002' });
  expect(created.status).toBe(201);
  businessId = created.body.id;
  const member = (who: Who, roleId: string) =>
    workerPool.query(`insert into membership (user_id, business_id, role_id, can_see_money) values ($1, $2, $3, false)`,
      [ids[who], businessId, roleId]);
  await member('manager', roles.manager);
  await member('abebe', roles.staff);
  await member('kebede', roles.viewer);
});

afterAll(async () => {
  await app.close();
  const users = Object.values(ids);
  await ownerDb.query(`delete from notification where user_id = any($1)`, [users]);
  await ownerDb.query(`delete from activity where account_id = $1 or business_id = $2`, [accountId, businessId]);
  await ownerDb.query(`delete from document where business_id = $1`, [businessId]);
  await ownerDb.query(`delete from note where account_id = $1`, [accountId]);
  await ownerDb.query(`delete from money_entry where business_id = $1`, [businessId]);
  await ownerDb.query(`delete from task where account_id = $1`, [accountId]);
  await ownerDb.query(`delete from escalation where business_id = $1`, [businessId]);
  await ownerDb.query(`delete from contact where account_id = $1`, [accountId]);
  await ownerDb.query(`delete from list_option where account_id = $1`, [accountId]);
  await ownerDb.query(`delete from location where business_id = $1`, [businessId]);
  await ownerDb.query(`delete from setup_checklist_item where business_id = $1`, [businessId]);
  await ownerDb.query(`delete from business_module where business_id = $1`, [businessId]);
  await ownerDb.query(`delete from membership where business_id = $1`, [businessId]);
  await ownerDb.query(`delete from private.sequence_counter where business_id = $1`, [businessId]);
  await ownerDb.query(`delete from business where account_id = $1`, [accountId]);
  await ownerDb.query(`delete from role_permission where role_id in (select id from role where account_id = $1)`, [accountId]);
  await ownerDb.query(`delete from role where account_id = $1`, [accountId]);
  await ownerDb.query(`delete from account where id = $1`, [accountId]);
  await ownerDb.query(`delete from profile where id = any($1)`, [users]);
  await ownerDb.query(`delete from auth."user" where id = any($1)`, [users]);
  await Promise.all([ownerDb.end(), apiPool.end(), authPool.end(), workerPool.end()]);
});

describe('notes and decisions', () => {
  let tesfayeId = '';
  let decision: Note;

  it('the manager records a decision with a contact, dated today; staff see it; a viewer cannot write', async () => {
    const c = await api('manager').post(`/businesses/${businessId}/contacts`, { name: 'Tesfaye Transport', type: 'transporter' });
    expect(c.status, JSON.stringify(c.body)).toBe(201);
    tesfayeId = c.body.id;
    decision = await write('manager', { body: 'Tesfaye carries crates to Tabor for 900 a trip from January', isDecision: true, contactId: tesfayeId });
    expect(decision.isDecision).toBe(true);
    expect(decision.decidedOn).toBe(today());
    expect(decision.contact?.name).toBe('Tesfaye Transport');
    expect(decision.recordType).toBeNull();
    expect(bodies(await api('abebe').get(notes('?isDecision=true')))).toEqual([decision.body]);
    expect((await api('kebede').post(notes(), { body: 'x' })).status).toBe(403);
    // A retry with the same id returns it.
    const again = await api('manager').post(notes(), { id: decision.id, body: decision.body });
    expect(again.status).toBe(200);
  });

  it('a note follows its money entry: only people who can see the entry see the note', async () => {
    const entry = await api('abebe').post(`/businesses/${businessId}/money-entries`, { direction: 'out', amount: '700', channel: 'cash' });
    expect(entry.status, JSON.stringify(entry.body)).toBe(201);
    const onEntry = `?recordType=money_entry&recordId=${entry.body.id}`;
    const note = await write('abebe', { body: 'Paid for loading at the depot', recordType: 'money_entry', recordId: entry.body.id });
    expect(note.recordType).toBe('money_entry');
    expect(bodies(await api('owner').get(notes(onEntry)))).toEqual(['Paid for loading at the depot']);
    // The manager has no money visibility and did not record it: no entry, so no note.
    expect(bodies(await api('manager').get(notes(onEntry)))).toEqual([]);
    expect((await api('manager').get(notes(`/${note.id}`))).status).toBe(404);
    expect((await api('manager').post(notes(), { body: 'x', recordType: 'money_entry', recordId: entry.body.id })).status).toBe(404);
  });

  it('a note follows its task: staff without task rights do not see it', async () => {
    const task = await api('manager').post(`/businesses/${businessId}/tasks`, { title: 'Count empties' });
    expect(task.status).toBe(201);
    await write('manager', { body: 'Use the new sheet', recordType: 'task', recordId: task.body.id });
    const onTask = `?recordType=task&recordId=${task.body.id}`;
    expect(bodies(await api('owner').get(notes(onTask)))).toEqual(['Use the new sheet']);
    expect(bodies(await api('abebe').get(notes(onTask)))).toEqual([]);
  });

  it('records must exist here; recordType needs recordId', async () => {
    expect((await api('owner').post(notes(), { body: 'x', recordType: 'task', recordId: uuidv7() })).status).toBe(404);
    expect((await api('owner').post(notes(), { body: 'x', recordType: 'task' })).status).toBe(400);
  });

  it('the author or notes.edit may change it; a stale version conflicts; decisions get a date', async () => {
    const mine = await write('abebe', { body: 'Shop owner prefers mornings' });
    expect(mine.canChange).toBe(true);
    expect((await api('abebe').patch(notes(`/${decision.id}`), { version: decision.version, body: 'x' })).status).toBe(403);
    const asDecision = await api('manager').patch(notes(`/${mine.id}`), { version: mine.version, isDecision: true });
    expect(asDecision.status, JSON.stringify(asDecision.body)).toBe(200);
    expect(asDecision.body.decidedOn).toBe(today());
    expect((await api('abebe').patch(notes(`/${mine.id}`), { version: mine.version, body: 'y' })).status).toBe(409);
    const back = await api('abebe').patch(notes(`/${mine.id}`), { version: asDecision.body.version, isDecision: false });
    expect(back.body.decidedOn).toBeNull();
    const dated = await api('owner').patch(notes(`/${mine.id}`), { version: back.body.version, isDecision: true, decidedOn: '2026-11-30' });
    expect(dated.body.decidedOn).toBe('2026-11-30');
  });

  it('archive hides it; only the author or notes.edit may', async () => {
    const junk = await write('abebe', { body: 'typo note' });
    expect((await api('kebede').del(notes(`/${junk.id}`))).status).toBe(403);
    const gone = await api('abebe').del(notes(`/${junk.id}`));
    expect(gone.status).toBe(200);
    expect(bodies(await api('owner').get(notes()))).not.toContain('typo note');
  });

  it('a contact\'s notes: decisions with them and notes written on them', async () => {
    await write('manager', { body: 'Has a second truck now', recordType: 'contact', recordId: tesfayeId, contactId: tesfayeId });
    expect(bodies(await api('owner').get(notes(`?contactId=${tesfayeId}`)))).toEqual(
      expect.arrayContaining(['Has a second truck now', decision.body]));
  });

  it('quick logs are not listed as notes', async () => {
    const ql = await api('abebe').post(`/businesses/${businessId}/quick-logs`, { text: 'quick one' });
    expect(ql.status).toBe(201);
    expect(bodies(await api('owner').get(notes()))).not.toContain('quick one');
    expect((await api('owner').get(notes(`/${ql.body.id}`))).status).toBe(404);
  });

  it('General decisions are the owner\'s alone', async () => {
    const g = await write('owner', { body: 'Keep the SACCO loan below 2 million', isDecision: true }, 'general');
    expect(g.businessId).toBeNull();
    expect(bodies(await api('owner').get(notes('', 'general')))).toEqual([g.body]);
    expect((await api('manager').get(notes('', 'general'))).status).toBe(404);
  });

  it('module off: no new notes, even for the owner', async () => {
    await workerPool.query(`update business_module set enabled = false where business_id = $1 and module = 'notes'`, [businessId]);
    const res = await api('owner').post(notes(), { body: 'x' });
    expect(res.status).toBe(422);
    expect(res.body.error.details.rule).toBe('module_off');
    await workerPool.query(`update business_module set enabled = true where business_id = $1 and module = 'notes'`, [businessId]);
  });
});
