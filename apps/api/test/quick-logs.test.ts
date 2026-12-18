// Quick log through the real API: write, amounts by money visibility, list, change and archive
// rights, photos, and converting into a task, money entry or escalation (one step, files move,
// rights of the new record apply), plus the General space (PRD principle 9; API_Documentation.md
// §6 "Quick log"). Test users use +2519180… to +2519183….
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import pg from 'pg';
import { convertQuickLogResponseSchema, quickLogSchema, type QuickLog } from '@obh/shared';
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
  owner: { fullName: 'QuickLog Owner', phone: `+2519183${suffix}`, password: 'owner-test-pass' },
  manager: { fullName: 'QuickLog Manager', phone: `+2519182${suffix}`, password: 'manager-test-pass' },
  abebe: { fullName: 'Abebe QuickLog', phone: `+2519181${suffix}`, password: 'abebe-test-pass' },
  kebede: { fullName: 'Kebede QuickLog', phone: `+2519180${suffix}`, password: 'kebede-test-pass' },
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
  };
};
const logs = (path = '', space = businessId) => `/businesses/${space}/quick-logs${path}`;
async function write(who: Who, body: object, space = businessId) {
  const res = await api(who).post(logs('', space), body);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return quickLogSchema.parse(res.body);
}
const get = async (who: Who, id: string, space = businessId) => quickLogSchema.parse((await api(who).get(logs(`/${id}`, space))).body);
const texts = (res: request.Response) => (res.body.data as QuickLog[]).map((l) => l.text);

async function attachPhoto(who: Who, quickLogId: string) {
  const up = await api(who).post(`/businesses/${businessId}/documents/upload-url`, {
    recordType: 'quick_log', recordId: quickLogId, fileName: 'receipt.jpg', mimeType: 'image/jpeg', sizeBytes: 5,
  });
  expect(up.status, JSON.stringify(up.body)).toBe(200);
  await fetch(up.body.uploadUrl, { method: 'PUT', body: 'hello', headers: { 'content-type': 'image/jpeg' } });
  const done = await api(who).post(`/businesses/${businessId}/documents/${up.body.documentId}/complete`, { uploadToken: up.body.uploadToken });
  expect(done.status, JSON.stringify(done.body)).toBe(201);
  return up.body.documentId as string;
}

beforeAll(async () => {
  await app.ready();
  for (const [key, p] of Object.entries(people)) {
    ids[key as Who] = await createUserWithProfile(auth, workerPool, { ...p, mustChangePassword: false });
  }
  const one = async (sql: string, params: unknown[]) => (await workerPool.query(sql, params)).rows[0].id as string;
  accountId = await one(`insert into account (name, owner_user_id) values ('QuickLog Test Group', $1) returning id`, [ids.owner]);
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
      'escalations.view', 'escalations.create', 'money.view', 'money.create']),
    staff: await role('Staff', ['notes.view', 'notes.create', 'money.view', 'money.create']),
    viewer: await role('Viewer', ['notes.view']),
  };
  for (const [key, p] of Object.entries(people)) {
    const res = await request(app.server).post('/api/v1/auth/sign-in/phone-number').send({ phoneNumber: p.phone, password: p.password });
    tokens[key as Who] = res.headers['set-auth-token'] as string;
  }
  await storage.ensureBucket('http://localhost:5173');
  const created = await api('owner').post('/businesses', { name: 'QuickLog Drinks', templateId: '01930000-0000-7000-8000-000000000002' });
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

describe('quick log', () => {
  let diesel: QuickLog;

  it('staff write one with an amount; the amount shows to them and the owner, not to a manager without money visibility', async () => {
    const id = uuidv7();
    diesel = await write('abebe', { id, text: 'Paid 1,200 for diesel at Hawassa', amount: '1200' });
    expect(diesel.amount).toEqual({ amount: '1200.00', currency: 'ETB' });
    expect(diesel.author?.name).toBe('Abebe QuickLog');
    expect(diesel.canChange).toBe(true);
    // A retry with the same id returns the saved one.
    const again = await api('abebe').post(logs(), { id, text: 'Paid 1,200 for diesel at Hawassa', amount: '1200' });
    expect(again.status).toBe(200);
    expect((await get('owner', id)).amount?.amount).toBe('1200.00');
    const forManager = await get('manager', id);
    expect(forManager.text).toBe('Paid 1,200 for diesel at Hawassa');
    expect(forManager.amount).toBeNull();
    expect(forManager.canChange).toBe(true); // notes.edit
    expect((await get('kebede', id)).canChange).toBe(false);
  });

  it('only text is required; people without notes.create cannot write (403)', async () => {
    const bare = await api('abebe').post(logs(), { text: '  ' });
    expect(bare.status).toBe(400);
    const no = await api('kebede').post(logs(), { text: 'Truck tyre is flat' });
    expect(no.status).toBe(403);
  });

  it('lists newest first; "unconverted" and one business narrow it', async () => {
    await write('manager', { text: 'Shop in Tabor wants 20 crates on credit' });
    const all = await api('kebede').get(`/quick-logs?businessId=${businessId}`);
    expect(texts(all)).toEqual(['Shop in Tabor wants 20 crates on credit', 'Paid 1,200 for diesel at Hawassa']);
    const waiting = await api('owner').get('/quick-logs?unconverted=true');
    expect(texts(waiting)).toContain('Paid 1,200 for diesel at Hawassa');
  });

  it('the author or notes.edit may change it; others may not; a stale version conflicts', async () => {
    const managerLog = (await api('manager').get(`/quick-logs?businessId=${businessId}`)).body.data[0] as QuickLog;
    const abebeTry = await api('abebe').patch(logs(`/${managerLog.id}`), { version: managerLog.version, text: 'x' });
    expect(abebeTry.status).toBe(403);
    const edited = await api('abebe').patch(logs(`/${diesel.id}`), { version: diesel.version, text: 'Paid 1,250 for diesel', amount: '1250' });
    expect(edited.status, JSON.stringify(edited.body)).toBe(200);
    const stale = await api('abebe').patch(logs(`/${diesel.id}`), { version: diesel.version, text: 'again' });
    expect(stale.status).toBe(409);
    diesel = quickLogSchema.parse(edited.body);
    // The manager may fix the text, but not an amount they cannot see.
    const amountTry = await api('manager').patch(logs(`/${diesel.id}`), { version: diesel.version, amount: '1' });
    expect(amountTry.status).toBe(403);
    const fixed = await api('manager').patch(logs(`/${diesel.id}`), { version: diesel.version, text: 'Paid 1,250 for diesel (Hawassa)' });
    expect(fixed.status).toBe(200);
    diesel = await get('abebe', diesel.id);
    expect(diesel.amount?.amount).toBe('1250.00');
  });

  it('archive hides it from the list', async () => {
    const junk = await write('abebe', { text: 'typo entry' });
    const archived = await api('abebe').patch(logs(`/${junk.id}`), { version: junk.version, archived: true });
    expect(archived.status).toBe(200);
    expect(archived.body.archivedAt).not.toBeNull();
    expect(texts(await api('owner').get(`/quick-logs?businessId=${businessId}`))).not.toContain('typo entry');
  });

  it('staff may attach a photo; converting to a money entry moves it there and links the two', async () => {
    const docId = await attachPhoto('abebe', diesel.id);
    expect((await get('abebe', diesel.id)).fileCount).toBe(1);
    const entryId = uuidv7();
    const res = await api('owner').post(logs(`/${diesel.id}/convert`), {
      recordType: 'money_entry',
      data: { id: entryId, direction: 'out', amount: '1250', channel: 'cash', description: diesel.text },
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const out = convertQuickLogResponseSchema.parse(res.body);
    expect(out.record).toEqual({ recordType: 'money_entry', recordId: entryId, businessId });
    expect(out.movedFiles).toBe(1);
    expect(out.quickLog.convertedTo).toEqual({ recordType: 'money_entry', recordId: entryId, businessId });
    expect(out.quickLog.canChange).toBe(false);
    expect(out.quickLog.fileCount).toBe(0);
    const files = await api('owner').get(`/businesses/${businessId}/documents?recordType=money_entry&recordId=${entryId}`);
    expect(files.body.data.map((d: { id: string }) => d.id)).toEqual([docId]);
    // Abebe (no money visibility) cannot open the owner's entry, but sees where his quick log went.
    expect((await get('abebe', diesel.id)).convertedTo?.recordId).toBe(entryId);
    // Gone from the waiting list.
    expect(texts(await api('owner').get('/quick-logs?unconverted=true'))).not.toContain(diesel.text);
    // The same convert again (a lost answer) returns it; a new convert or a change is refused.
    const repeat = await api('owner').post(logs(`/${diesel.id}/convert`), {
      recordType: 'money_entry', data: { id: entryId, direction: 'out', amount: '1250' },
    });
    expect(repeat.status).toBe(200);
    const twice = await api('owner').post(logs(`/${diesel.id}/convert`), { recordType: 'task', data: { title: 'x' } });
    expect(twice.status).toBe(422);
    expect(twice.body.error.details.rule).toBe('quick_log_converted');
    const change = await api('owner').patch(logs(`/${diesel.id}`), { version: out.quickLog.version, text: 'x' });
    expect(change.status).toBe(422);
    // No new files on a converted quick log.
    const up = await api('abebe').post(`/businesses/${businessId}/documents/upload-url`, {
      recordType: 'quick_log', recordId: diesel.id, fileName: 'x.jpg', mimeType: 'image/jpeg', sizeBytes: 5,
    });
    expect(up.status).toBe(404);
  });

  it('a likely duplicate money entry asks first, as on the money form', async () => {
    const log = await write('abebe', { text: 'Diesel again?', amount: '1250' });
    const body = { recordType: 'money_entry', data: { direction: 'out', amount: '1250' } };
    const dup = await api('owner').post(logs(`/${log.id}/convert`), body);
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('DUPLICATE_SUSPECTED');
    expect((await get('owner', log.id)).convertedTo).toBeNull();
    const ok = await api('owner').post(logs(`/${log.id}/convert`), { ...body, data: { ...body.data, confirmDuplicate: true } });
    expect(ok.status).toBe(201);
  });

  it('the new record\'s own rights apply: staff cannot make an escalation; nothing changes', async () => {
    const log = await write('abebe', { text: 'Fridge at the depot is broken' });
    const no = await api('abebe').post(logs(`/${log.id}/convert`), {
      recordType: 'escalation', data: { type: 'problem', title: 'Fridge broken' },
    });
    expect(no.status).toBe(403);
    expect((await get('abebe', log.id)).convertedTo).toBeNull();
    // The manager (notes.edit, escalations.create) can.
    const yes = await api('manager').post(logs(`/${log.id}/convert`), {
      recordType: 'escalation', data: { type: 'problem', title: 'Fridge broken', description: log.text },
    });
    expect(yes.status, JSON.stringify(yes.body)).toBe(201);
    const esc = await api('owner').get(`/businesses/${businessId}/escalations/${yes.body.record.recordId}`);
    expect(esc.body.title).toBe('Fridge broken');
  });

  it('converts into a task; a business quick log stays in its business', async () => {
    const log = await write('manager', { text: 'Call the Tabor shop about crates' });
    const elsewhere = await api('manager').post(logs(`/${log.id}/convert`), {
      recordType: 'task', businessId: uuidv7(), data: { title: 'Call Tabor shop' },
    });
    expect(elsewhere.status).toBe(400);
    const res = await api('manager').post(logs(`/${log.id}/convert`), { recordType: 'task', data: { title: 'Call Tabor shop' } });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const task = await api('manager').get(`/businesses/${businessId}/tasks/${res.body.record.recordId}`);
    expect(task.body.title).toBe('Call Tabor shop');
  });

  it('General quick logs are the owner\'s; they become a General task or a record in a chosen business', async () => {
    const general = await write('owner', { text: 'Ask the bank about the SACCO loan', amount: '50000' }, 'general');
    expect(general.businessId).toBeNull();
    expect(general.amount?.amount).toBe('50000.00');
    expect((await api('manager').get(logs(`/${general.id}`, 'general'))).status).toBe(404);
    expect((await api('manager').post(logs('', 'general'), { text: 'x' })).status).toBe(404);
    const generalList = await api('owner').get('/quick-logs?businessId=general');
    expect(texts(generalList)).toEqual(['Ask the bank about the SACCO loan']);

    const needsBusiness = await api('owner').post(logs(`/${general.id}/convert`, 'general'), {
      recordType: 'money_entry', data: { direction: 'out', amount: '50000' },
    });
    expect(needsBusiness.status).toBe(400);
    const money = await api('owner').post(logs(`/${general.id}/convert`, 'general'), {
      recordType: 'money_entry', businessId, data: { direction: 'out', amount: '50000', confirmDuplicate: true },
    });
    expect(money.status, JSON.stringify(money.body)).toBe(201);
    expect(money.body.record.businessId).toBe(businessId);
    expect(money.body.quickLog.convertedTo.businessId).toBe(businessId);

    const todo = await write('owner', { text: 'Renew my driving licence' }, 'general');
    const task = await api('owner').post(logs(`/${todo.id}/convert`, 'general'), { recordType: 'task', data: { title: 'Renew licence' } });
    expect(task.status, JSON.stringify(task.body)).toBe(201);
    expect(task.body.record.businessId).toBeNull();
  });

  it('module off: no new quick logs, even for the owner', async () => {
    await workerPool.query(`update business_module set enabled = false where business_id = $1 and module = 'notes'`, [businessId]);
    const res = await api('owner').post(logs(), { text: 'x' });
    expect(res.status).toBe(422);
    expect(res.body.error.details.rule).toBe('module_off');
    await workerPool.query(`update business_module set enabled = true where business_id = $1 and module = 'notes'`, [businessId]);
  });
});
