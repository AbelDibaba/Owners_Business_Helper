// Documents through the real API and the local file store (SeaweedFS from docker-compose.yml):
// upload link, the file going straight to storage, complete, download link, expiry list, and who
// may see, attach, change and archive (API_Documentation.md §6 "Documents (file upload)", §13
// "Attachments"; PRD DOC-1, ESC-1). Test users use +2519145… to +2519149….
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import pg from 'pg';
import { documentSchema, uploadUrlResponseSchema, type DocumentInfo } from '@obh/shared';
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
  owner: { fullName: 'Docs Owner', phone: `+2519149${suffix}`, password: 'owner-test-pass' },
  accountant: { fullName: 'Docs Accountant', phone: `+2519148${suffix}`, password: 'accountant-test-pass' },
  abebe: { fullName: 'Abebe Docs', phone: `+2519147${suffix}`, password: 'abebe-test-pass' },
  kebede: { fullName: 'Kebede Docs', phone: `+2519146${suffix}`, password: 'kebede-test-pass' },
  board: { fullName: 'Docs Board', phone: `+2519145${suffix}`, password: 'board-test-pass' },
};
type Who = keyof typeof people;
const ids = { owner: '', accountant: '', abebe: '', kebede: '', board: '' };
const tokens = { owner: '', accountant: '', abebe: '', kebede: '', board: '' };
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
const docs = (path = '') => `/businesses/${businessId}/documents${path}`;

/** A tiny but real JPEG-like payload; the store does not look inside. */
const photo = (text: string) => Buffer.from(`\xff\xd8\xff\xe0 receipt ${text} ${'x'.repeat(200)}`, 'latin1');

async function askUpload(who: Who, recordType: string, recordId: string, bytes: Buffer, fileName = 'receipt.jpg') {
  return api(who).post(docs('/upload-url'), {
    recordType, recordId, fileName, mimeType: 'image/jpeg', sizeBytes: bytes.length,
  });
}

/** The whole flow: upload link, PUT to storage, complete. */
async function attach(who: Who, recordType: string, recordId: string, details: object = {}, text = 'one') {
  const bytes = photo(text);
  const res = await askUpload(who, recordType, recordId, bytes);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  const up = uploadUrlResponseSchema.parse(res.body);
  const put = await fetch(up.uploadUrl, { method: 'PUT', body: bytes, headers: { 'content-type': 'image/jpeg' } });
  expect(put.status, await put.text()).toBe(200);
  const done = await api(who).post(docs(`/${up.documentId}/complete`), { uploadToken: up.uploadToken, ...details });
  expect(done.status, JSON.stringify(done.body)).toBe(201);
  return { doc: documentSchema.parse(done.body), up, bytes };
}

async function moneyEntry(who: Who, amount: string) {
  const res = await api(who).post(`/businesses/${businessId}/money-entries`, { direction: 'in', amount, confirmDuplicate: true });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.id as string;
}
const listFor = async (who: Who, recordType: string, recordId: string) =>
  ((await api(who).get(docs(`?recordType=${recordType}&recordId=${recordId}`))).body.data as DocumentInfo[] | undefined) ?? [];

beforeAll(async () => {
  await storage.ensureBucket('http://localhost:5173');
  await app.ready();
  for (const [key, p] of Object.entries(people)) {
    ids[key as Who] = await createUserWithProfile(auth, workerPool, { ...p, mustChangePassword: false });
  }
  const one = async (sql: string, params: unknown[]) => (await workerPool.query(sql, params)).rows[0].id as string;
  accountId = await one(`insert into account (name, owner_user_id) values ('Docs Test Group', $1) returning id`, [ids.owner]);
  const role = async (name: string, perms: string[]) => {
    const id = await one(`insert into role (account_id, name) values ($1, $2) returning id`, [accountId, name]);
    for (const p of perms) {
      const [module, action] = p.split('.');
      await workerPool.query(`insert into role_permission (role_id, module, action) values ($1, $2, $3)`, [id, module, action]);
    }
    return id;
  };
  // As the standard roles: neither Staff nor Accountant has documents.create.
  const roles = {
    accountant: await role('Accountant', ['money.view', 'money.create', 'money.edit', 'documents.view']),
    staff: await role('Staff', ['money.view', 'money.create', 'escalations.view', 'escalations.create']),
    board: await role('Board member', ['documents.view']),
  };
  for (const [key, p] of Object.entries(people)) {
    const res = await request(app.server).post('/api/v1/auth/sign-in/phone-number').send({ phoneNumber: p.phone, password: p.password });
    tokens[key as Who] = res.headers['set-auth-token'] as string;
  }
  const created = await api('owner').post('/businesses', { name: 'Docs Drinks', templateId: '01930000-0000-7000-8000-000000000002' });
  expect(created.status).toBe(201);
  businessId = created.body.id;
  const member = (who: Who, roleId: string, seesMoney: boolean) =>
    workerPool.query(`insert into membership (user_id, business_id, role_id, can_see_money) values ($1, $2, $3, $4)`,
      [ids[who], businessId, roleId, seesMoney]);
  await member('accountant', roles.accountant, true);
  await member('abebe', roles.staff, false);
  await member('kebede', roles.staff, false);
  await member('board', roles.board, false);
});

afterAll(async () => {
  await app.close();
  const users = Object.values(ids);
  await ownerDb.query(`delete from notification where business_id = $1`, [businessId]);
  await ownerDb.query(`delete from activity where business_id = $1`, [businessId]);
  await ownerDb.query(`delete from document where business_id = $1`, [businessId]);
  await ownerDb.query(`delete from money_entry where business_id = $1`, [businessId]);
  await ownerDb.query(`delete from escalation where business_id = $1`, [businessId]);
  await ownerDb.query(`delete from task where business_id = $1`, [businessId]);
  await ownerDb.query(`delete from list_option where business_id = $1`, [businessId]);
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

describe('upload flow (DOC-1)', () => {
  it('the owner uploads a license with dates; it is stored, listed and downloadable', async () => {
    const { doc, bytes } = await attach('owner', 'business', businessId,
      { docType: 'license', title: 'Trade license', issueDate: '2026-01-10', expiryDate: '2027-01-09' });
    expect(doc).toMatchObject({
      record: { recordType: 'business', recordId: businessId }, docType: 'license', title: 'Trade license',
      fileName: 'receipt.jpg', mimeType: 'image/jpeg', sizeBytes: bytes.length, issueDate: '2026-01-10', expiryDate: '2027-01-09',
      uploadedBy: { id: ids.owner, name: 'Docs Owner' },
    });
    const row = (await ownerDb.query(`select file_key from document where id = $1`, [doc.id])).rows[0];
    expect(row.file_key).toBe(`${accountId}/${businessId}/business/${businessId}/${doc.id}-receipt.jpg`);

    const link = await api('owner').get(docs(`/${doc.id}/download-url?inline=true`));
    expect(link.status).toBe(200);
    const file = await fetch(link.body.url);
    expect(file.status).toBe(200);
    expect(Buffer.from(await file.arrayBuffer()).equals(bytes)).toBe(true);
    expect(new Date(link.body.expiresAt).getTime() - Date.now()).toBeLessThanOrEqual(5 * 60 * 1000);
  });

  it('two files with the same name on one record both keep their own file', async () => {
    const entry = await moneyEntry('owner', '101.00');
    const a = await attach('owner', 'money_entry', entry, {}, 'first');
    const b = await attach('owner', 'money_entry', entry, {}, 'second');
    expect(a.doc.fileName).toBe(b.doc.fileName);
    const got = async (id: string) =>
      Buffer.from(await (await fetch((await api('owner').get(docs(`/${id}/download-url`))).body.url)).arrayBuffer());
    expect((await got(a.doc.id)).equals(a.bytes)).toBe(true);
    expect((await got(b.doc.id)).equals(b.bytes)).toBe(true);
  });

  it('completing again returns the same document; no row exists before complete', async () => {
    const entry = await moneyEntry('owner', '102.00');
    const bytes = photo('again');
    const up = uploadUrlResponseSchema.parse((await askUpload('owner', 'money_entry', entry, bytes)).body);
    expect((await ownerDb.query(`select 1 from document where id = $1`, [up.documentId])).rowCount).toBe(0);

    const early = await api('owner').post(docs(`/${up.documentId}/complete`), { uploadToken: up.uploadToken });
    expect(early.status).toBe(422);
    expect(early.body.error.details.rule).toBe('upload_missing');

    await fetch(up.uploadUrl, { method: 'PUT', body: bytes, headers: { 'content-type': 'image/jpeg' } });
    const first = await api('owner').post(docs(`/${up.documentId}/complete`), { uploadToken: up.uploadToken });
    const again = await api('owner').post(docs(`/${up.documentId}/complete`), { uploadToken: up.uploadToken });
    expect([first.status, again.status]).toEqual([201, 200]);
    expect(again.body.id).toBe(first.body.id);
  });

  it('refuses a changed ticket, another person\'s ticket, wrong types and big files', async () => {
    const entry = await moneyEntry('owner', '103.00');
    const up = uploadUrlResponseSchema.parse((await askUpload('owner', 'money_entry', entry, photo('t'))).body);
    const [body, sig] = up.uploadToken.split('.');
    const changed = Buffer.from(Buffer.from(body!, 'base64url').toString().replace('receipt.jpg', 'other.jpg')).toString('base64url');
    const bad = await api('owner').post(docs(`/${up.documentId}/complete`), { uploadToken: `${changed}.${sig}` });
    expect(bad.status).toBe(400);
    expect(bad.body.error.details.fields[0].path).toBe('uploadToken');
    const stolen = await api('accountant').post(docs(`/${up.documentId}/complete`), { uploadToken: up.uploadToken });
    expect(stolen.status).toBe(400);

    const exe = await api('owner').post(docs('/upload-url'), {
      recordType: 'money_entry', recordId: entry, fileName: 'x.exe', mimeType: 'application/x-msdownload', sizeBytes: 10,
    });
    expect(exe.status).toBe(400);
    const big = await api('owner').post(docs('/upload-url'), {
      recordType: 'money_entry', recordId: entry, fileName: 'big.pdf', mimeType: 'application/pdf', sizeBytes: 21 * 1024 * 1024,
    });
    expect(big.status).toBe(400);
  });

  it('a file bigger than announced is refused and removed', async () => {
    const entry = await moneyEntry('owner', '104.00');
    const up = uploadUrlResponseSchema.parse((await askUpload('owner', 'money_entry', entry, photo('small'))).body);
    // The signed link fixes the length, so the store itself refuses a different size.
    const put = await fetch(up.uploadUrl, { method: 'PUT', body: Buffer.concat([photo('small'), photo('more')]), headers: { 'content-type': 'image/jpeg' } });
    if (put.ok) {
      const done = await api('owner').post(docs(`/${up.documentId}/complete`), { uploadToken: up.uploadToken });
      expect(done.status).toBe(422);
      expect(done.body.error.details.rule).toBe('upload_mismatch');
    } else {
      expect(put.status).toBeGreaterThanOrEqual(400);
    }
  });
});

describe('who sees and attaches (§13 Attachments)', () => {
  let abebeEntry = '';
  let receipt: DocumentInfo;

  it('Abebe (staff, no money visibility, no documents right) adds a receipt to his own sale', async () => {
    abebeEntry = await moneyEntry('abebe', '2500.00');
    receipt = (await attach('abebe', 'money_entry', abebeEntry, { docType: 'receipt' })).doc;
    expect(await listFor('abebe', 'money_entry', abebeEntry)).toHaveLength(1);
    const feed = await ownerDb.query(`select action, summary from activity where record_type = 'money_entry' and record_id = $1 order by created_at`, [abebeEntry]);
    expect(feed.rows.map((r) => r.action)).toEqual(['created', 'document_added']);
  });

  it('Kebede (staff) cannot see Abebe\'s receipt; the accountant and the owner can', async () => {
    expect(await listFor('kebede', 'money_entry', abebeEntry)).toHaveLength(0);
    expect((await api('kebede').get(docs(`/${receipt.id}`))).status).toBe(404);
    expect((await api('kebede').get(docs(`/${receipt.id}/download-url`))).status).toBe(404);
    expect((await api('kebede').get(docs())).body.data.map((d: DocumentInfo) => d.id)).not.toContain(receipt.id);
    expect(await listFor('accountant', 'money_entry', abebeEntry)).toHaveLength(1);
    expect(await listFor('owner', 'money_entry', abebeEntry)).toHaveLength(1);
  });

  it('Kebede cannot attach to Abebe\'s entry (404); the board member cannot attach to money (no money.create)', async () => {
    expect((await askUpload('kebede', 'money_entry', abebeEntry, photo('k'))).status).toBe(404);
    const ownerEntry = await moneyEntry('owner', '105.00');
    expect((await askUpload('board', 'money_entry', ownerEntry, photo('b'))).status).toBe(404);
  });

  it('business files need documents.create: Abebe gets 403, the owner may', async () => {
    expect((await askUpload('abebe', 'business', businessId, photo('a'))).status).toBe(403);
    expect((await askUpload('accountant', 'business', businessId, photo('a'))).status).toBe(403);
    expect((await askUpload('owner', 'business', businessId, photo('a'))).status).toBe(200);
    // A business record id must be the business itself.
    expect((await askUpload('owner', 'business', ids.owner, photo('a'))).status).toBe(404);
  });

  it('only the uploader or documents.edit changes and archives; the accountant (view only) cannot', async () => {
    const renamed = await api('abebe').patch(docs(`/${receipt.id}`), { version: receipt.version, title: 'Shop receipt' });
    expect(renamed.status).toBe(200);
    expect(renamed.body.title).toBe('Shop receipt');
    expect((await api('accountant').del(docs(`/${receipt.id}`))).status).toBe(403);
    const archived = await api('owner').del(docs(`/${receipt.id}`));
    expect(archived.status).toBe(200);
    expect(archived.body.archivedAt).not.toBeNull();
    expect(await listFor('abebe', 'money_entry', abebeEntry)).toHaveLength(0);
    expect((await api('owner').get(docs(`/${receipt.id}/download-url`))).status).toBe(404);
  });

  it('escalation attachments: Abebe attaches to the escalation he raised (ESC-1); members see it', async () => {
    const raised = await api('abebe').post(`/businesses/${businessId}/escalations`, { type: 'problem', title: 'Broken fridge' });
    expect(raised.status).toBe(201);
    await attach('abebe', 'escalation', raised.body.id, { docType: 'photo' });
    expect(await listFor('kebede', 'escalation', raised.body.id)).toHaveLength(1);
  });

  it('task attachments follow the task: the assignee sees them, other staff do not', async () => {
    const task = await api('owner').post(`/businesses/${businessId}/tasks`, { title: 'Renew license', assigneeUserId: ids.abebe });
    expect(task.status).toBe(201);
    await attach('owner', 'task', task.body.id, { docType: 'license' });
    expect(await listFor('abebe', 'task', task.body.id)).toHaveLength(1);
    expect(await listFor('kebede', 'task', task.body.id)).toHaveLength(0);
    // Abebe sees the task but has no tasks.create or documents.create.
    expect((await askUpload('abebe', 'task', task.body.id, photo('t'))).status).toBe(403);
  });

  it('module off: no new attachments to money entries', async () => {
    const entry = await moneyEntry('owner', '106.00');
    await ownerDb.query(`update business_module set enabled = false where business_id = $1 and module = 'money'`, [businessId]);
    try {
      const res = await askUpload('owner', 'money_entry', entry, photo('m'));
      expect(res.status).toBe(422);
      expect(res.body.error.details.rule).toBe('module_off');
    } finally {
      await ownerDb.query(`update business_module set enabled = true where business_id = $1 and module = 'money'`, [businessId]);
    }
  });
});

describe('expiry dates', () => {
  it('expiringWithinDays lists documents expiring soon (and expired ones), soonest first', async () => {
    const today = (await ownerDb.query(`select (now() at time zone 'Africa/Addis_Ababa')::date as d`)).rows[0].d as Date;
    const day = (n: number) => {
      const d = new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate() + n));
      return d.toISOString().slice(0, 10);
    };
    const soon = (await attach('owner', 'business', businessId, { title: 'Import permit', expiryDate: day(10) }, 'p')).doc;
    const expired = (await attach('owner', 'business', businessId, { title: 'Old permit', expiryDate: day(-3) }, 'o')).doc;
    const later = (await attach('owner', 'business', businessId, { title: 'Lease', expiryDate: day(200) }, 'l')).doc;
    const res = await api('owner').get(docs('?expiringWithinDays=30'));
    const got = (res.body.data as DocumentInfo[]).map((d) => d.id);
    expect(got.indexOf(expired.id)).toBeLessThan(got.indexOf(soon.id));
    expect(got).not.toContain(later.id);
    // The board member (documents view) sees business documents too.
    expect((await api('board').get(docs('?expiringWithinDays=30'))).body.data.length).toBe(got.length);
  });
});
