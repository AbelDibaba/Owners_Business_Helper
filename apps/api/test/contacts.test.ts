// Contacts through the real API: starter types (business and General), add, search, phone
// duplicate check, edit, archive, rights, the General space, the money summary and files on a
// contact (API_Documentation.md §6 "Contacts", §1 DUPLICATE_SUSPECTED; PRD CON-1).
// Test users use +2519140… to +2519143….
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import pg from 'pg';
import { contactSchema, contactSummarySchema, type Contact, type ListOption } from '@obh/shared';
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
  owner: { fullName: 'Contacts Owner', phone: `+2519143${suffix}`, password: 'owner-test-pass' },
  manager: { fullName: 'Contacts Manager', phone: `+2519142${suffix}`, password: 'manager-test-pass' },
  abebe: { fullName: 'Abebe Contacts', phone: `+2519141${suffix}`, password: 'abebe-test-pass' },
};
type Who = keyof typeof people;
const ids = { owner: '', manager: '', abebe: '' };
const tokens = { owner: '', manager: '', abebe: '' };
let accountId = '';
let businessId = '';
// Contact phones unique to this run: 09 + 8 digits.
const phoneOf = (n: number) => `09${String(Number(suffix) * 10 + n).padStart(8, '0')}`;
const e164 = (local: string) => `+251${local.slice(1)}`;

const api = (who: Who) => {
  const t = (r: request.Test) => r.set('authorization', `Bearer ${tokens[who]}`);
  return {
    get: (path: string) => t(request(app.server).get(`/api/v1${path}`)),
    post: (path: string, body: object = {}) => t(request(app.server).post(`/api/v1${path}`)).send(body),
    patch: (path: string, body: object) => t(request(app.server).patch(`/api/v1${path}`)).send(body),
    del: (path: string) => t(request(app.server).delete(`/api/v1${path}`)),
  };
};
const contacts = (path = '', space = businessId) => `/businesses/${space}/contacts${path}`;
async function add(who: Who, body: object, space = businessId) {
  const res = await api(who).post(contacts('', space), body);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return contactSchema.parse(res.body);
}
const names = (res: request.Response) => (res.body.data as Contact[]).map((c) => c.name);

beforeAll(async () => {
  await app.ready();
  for (const [key, p] of Object.entries(people)) {
    ids[key as Who] = await createUserWithProfile(auth, workerPool, { ...p, mustChangePassword: false });
  }
  const one = async (sql: string, params: unknown[]) => (await workerPool.query(sql, params)).rows[0].id as string;
  accountId = await one(`insert into account (name, owner_user_id) values ('Contacts Test Group', $1) returning id`, [ids.owner]);
  const role = async (name: string, perms: string[]) => {
    const id = await one(`insert into role (account_id, name) values ($1, $2) returning id`, [accountId, name]);
    for (const p of perms) {
      const [module, action] = p.split('.');
      await workerPool.query(`insert into role_permission (role_id, module, action) values ($1, $2, $3)`, [id, module, action]);
    }
    return id;
  };
  // As the standard roles: Manager may add and edit contacts; Staff may not (but records money).
  const roles = {
    manager: await role('Manager', ['contacts.view', 'contacts.create', 'contacts.edit', 'money.view', 'money.create']),
    staff: await role('Staff', ['money.view', 'money.create']),
  };
  for (const [key, p] of Object.entries(people)) {
    const res = await request(app.server).post('/api/v1/auth/sign-in/phone-number').send({ phoneNumber: p.phone, password: p.password });
    tokens[key as Who] = res.headers['set-auth-token'] as string;
  }
  await storage.ensureBucket('http://localhost:5173');
  const created = await api('owner').post('/businesses', { name: 'Contacts Drinks', templateId: '01930000-0000-7000-8000-000000000002' });
  expect(created.status).toBe(201);
  businessId = created.body.id;
  const member = (who: Who, roleId: string, seesMoney: boolean) =>
    workerPool.query(`insert into membership (user_id, business_id, role_id, can_see_money) values ($1, $2, $3, $4)`,
      [ids[who], businessId, roleId, seesMoney]);
  await member('manager', roles.manager, false);
  await member('abebe', roles.staff, false);
});

afterAll(async () => {
  await app.close();
  const users = Object.values(ids);
  await ownerDb.query(`delete from notification where business_id = $1`, [businessId]);
  await ownerDb.query(`delete from activity where account_id = $1`, [accountId]);
  await ownerDb.query(`delete from document where business_id = $1`, [businessId]);
  await ownerDb.query(`delete from money_entry where business_id = $1`, [businessId]);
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

describe('contact types', () => {
  it('a new business starts with the nine starter types, in English and Amharic', async () => {
    const res = await api('manager').get(`/businesses/${businessId}/lists/contact_type`);
    expect(res.status).toBe(200);
    const types = res.body.data as ListOption[];
    expect(types.map((t) => t.value)).toEqual(
      ['supplier', 'assembler', 'clearing_agent', 'transporter', 'dealer', 'shop', 'customer', 'official', 'other']);
    expect(types[2]).toMatchObject({ labelEn: 'Clearing agent', labelAm: 'የጉምሩክ አስተላላፊ' });
  });

  it('the General space gets them on first use (owner only); the owner can add one there', async () => {
    const res = await api('owner').get('/businesses/general/lists/contact_type');
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(9);
    const added = await api('owner').post('/businesses/general/lists/contact_type', { labelEn: 'Lawyer', labelAm: 'ጠበቃ' });
    expect(added.status).toBe(201);
    expect(added.body.value).toBe('lawyer');
    expect((await api('owner').get('/businesses/general/lists/contact_type')).body.data).toHaveLength(10);
    expect((await api('manager').get('/businesses/general/lists/contact_type')).status).toBe(404);
  });
});

describe('contacts (CON-1)', () => {
  let tesfaye: Contact;

  it('the manager adds a transporter; an Ethiopian phone is stored as +251…', async () => {
    tesfaye = await add('manager', {
      type: 'transporter', name: 'Tesfaye Truck', company: 'Tesfaye Transport', phone: phoneOf(1).replace(/(\d{4})(\d{3})/, '$1 $2 '),
      town: 'Hawassa', telegram: '@tesfaye_truck',
    });
    expect(tesfaye).toMatchObject({ businessId, type: 'transporter', phone: e164(phoneOf(1)), town: 'Hawassa' });
    const feed = await ownerDb.query(`select action from activity where record_type = 'contact' and record_id = $1`, [tesfaye.id]);
    expect(feed.rows.map((r) => r.action)).toEqual(['created']);
  });

  it('a foreign phone is kept as typed; a bad type is refused', async () => {
    const china = await add('owner', { type: 'supplier', name: 'Jinpeng Motors', phone: '+86 138 0000 0000' });
    expect(china.phone).toBe('+8613800000000');
    const bad = await api('owner').post(contacts(), { type: 'astronaut', name: 'Nobody' });
    expect(bad.status).toBe(400);
    expect(bad.body.error.details.fields[0].path).toBe('type');
  });

  it('the same phone again asks first (409 with the match); "save anyway" saves; a retry with the same id returns it', async () => {
    const again = await api('owner').post(contacts(), { type: 'shop', name: 'Tesfaye Shop', phone: e164(phoneOf(1)) });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('DUPLICATE_SUSPECTED');
    expect(again.body.error.details.matches.map((c: Contact) => c.name)).toEqual(['Tesfaye Truck']);
    // A match on the second phone counts too.
    const alt = await api('owner').post(contacts(), { name: 'Other', phone: phoneOf(9), altPhone: phoneOf(1) });
    expect(alt.status).toBe(409);

    const id = uuidv7();
    const saved = await api('owner').post(contacts(), { id, type: 'shop', name: 'Tesfaye Shop', phone: phoneOf(1), confirmDuplicate: true });
    expect(saved.status).toBe(201);
    const retry = await api('owner').post(contacts(), { id, type: 'shop', name: 'Tesfaye Shop', phone: phoneOf(1), confirmDuplicate: true });
    expect(retry.status).toBe(200);
    expect(retry.body.id).toBe(id);
  });

  it('lists A–Z, filters by type, searches name, town and phone (as typed locally)', async () => {
    await add('owner', { type: 'shop', name: 'Meseret Shop', phone: phoneOf(2), town: 'Shashemene' });
    expect(names(await api('abebe').get(contacts()))).toEqual(['Jinpeng Motors', 'Meseret Shop', 'Tesfaye Shop', 'Tesfaye Truck']);
    expect(names(await api('abebe').get(contacts('?type=shop')))).toEqual(['Meseret Shop', 'Tesfaye Shop']);
    expect(names(await api('abebe').get(contacts('?q=tesf')))).toEqual(['Tesfaye Shop', 'Tesfaye Truck']);
    expect(names(await api('abebe').get(contacts('?q=shashe')))).toEqual(['Meseret Shop']);
    expect(names(await api('abebe').get(contacts(`?q=${phoneOf(2)}`)))).toEqual(['Meseret Shop']);
  });

  it('staff without the contacts right cannot add (403); the manager edits with the version; a stale version conflicts', async () => {
    expect((await api('abebe').post(contacts(), { name: 'Not allowed' })).status).toBe(403);
    const edited = await api('manager').patch(contacts(`/${tesfaye.id}`), { version: tesfaye.version, town: 'Shashemene', notes: 'Rate 8 birr per case' });
    expect(edited.status).toBe(200);
    expect(edited.body).toMatchObject({ town: 'Shashemene', notes: 'Rate 8 birr per case', version: tesfaye.version + 1 });
    const stale = await api('owner').patch(contacts(`/${tesfaye.id}`), { version: tesfaye.version, town: 'Dilla' });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('VERSION_CONFLICT');
    expect((await api('abebe').patch(contacts(`/${tesfaye.id}`), { version: edited.body.version, town: 'Dilla' })).status).toBe(403);
    tesfaye = contactSchema.parse(edited.body);
  });

  it('changing to a phone another contact has asks first too', async () => {
    const res = await api('manager').patch(contacts(`/${tesfaye.id}`), { version: tesfaye.version, altPhone: phoneOf(2) });
    expect(res.status).toBe(409);
    expect(res.body.error.details.matches.map((c: Contact) => c.name)).toEqual(['Meseret Shop']);
    // Saving its own phone again is not a duplicate of itself.
    const same = await api('manager').patch(contacts(`/${tesfaye.id}`), { version: tesfaye.version, phone: tesfaye.phone, name: 'Tesfaye Trucks' });
    expect(same.status, JSON.stringify(same.body)).toBe(200);
    tesfaye = contactSchema.parse(same.body);
  });

  it('archive hides a contact from the list unless asked for', async () => {
    const temp = await add('manager', { name: 'Temporary Broker' });
    expect((await api('abebe').del(contacts(`/${temp.id}`))).status).toBe(403);
    const archived = await api('manager').del(contacts(`/${temp.id}`));
    expect(archived.status).toBe(200);
    expect(archived.body.archivedAt).not.toBeNull();
    expect(names(await api('owner').get(contacts()))).not.toContain('Temporary Broker');
    expect(names(await api('owner').get(contacts('?includeArchived=true')))).toContain('Temporary Broker');
  });

  it('module off: no new contacts, even for the owner', async () => {
    await ownerDb.query(`update business_module set enabled = false where business_id = $1 and module = 'contacts'`, [businessId]);
    try {
      const res = await api('owner').post(contacts(), { name: 'Blocked' });
      expect(res.status).toBe(422);
      expect(res.body.error.details.rule).toBe('module_off');
    } finally {
      await ownerDb.query(`update business_module set enabled = true where business_id = $1 and module = 'contacts'`, [businessId]);
    }
  });

  it('General contacts are the owner\'s alone and never mix with a business\'s', async () => {
    const lawyer = await add('owner', { type: 'lawyer', name: 'Ato Lawyer', phone: phoneOf(1) }, 'general');
    expect(lawyer.businessId).toBeNull();
    expect(names(await api('owner').get(contacts('', 'general')))).toEqual(['Ato Lawyer']);
    expect(names(await api('owner').get(contacts()))).not.toContain('Ato Lawyer');
    expect((await api('manager').get(contacts('', 'general'))).status).toBe(404);
    expect((await api('manager').get(contacts(`/${lawyer.id}`))).status).toBe(404);
  });

  it('the summary shows money with the contact that each person may see', async () => {
    const money = (who: Who, direction: string, amount: string) =>
      api(who).post(`/businesses/${businessId}/money-entries`, { direction, amount, contactId: tesfaye.id, confirmDuplicate: true });
    expect((await money('owner', 'out', '3000')).status).toBe(201);
    expect((await money('owner', 'in', '1000')).status).toBe(201);
    expect((await money('abebe', 'out', '250.50')).status).toBe(201);

    const all = contactSummarySchema.parse((await api('owner').get(contacts(`/${tesfaye.id}/summary`))).body);
    expect(all.money).toMatchObject({ totalInEtb: '1000.00', totalOutEtb: '3250.50', count: 3 });
    expect(all.money.recent).toHaveLength(3);
    // Abebe sees only the entry he recorded; the manager (no money visibility) none.
    const own = contactSummarySchema.parse((await api('abebe').get(contacts(`/${tesfaye.id}/summary`))).body);
    expect(own.money).toMatchObject({ totalInEtb: '0', totalOutEtb: '250.50', count: 1 });
    const none = contactSummarySchema.parse((await api('manager').get(contacts(`/${tesfaye.id}/summary`))).body);
    expect(none.money.count).toBe(0);
  });

  it('files can be attached to a contact by people who may add contacts', async () => {
    const up = await api('manager').post(`/businesses/${businessId}/documents/upload-url`, {
      recordType: 'contact', recordId: tesfaye.id, fileName: 'id-card.jpg', mimeType: 'image/jpeg', sizeBytes: 5,
    });
    expect(up.status, JSON.stringify(up.body)).toBe(200);
    await fetch(up.body.uploadUrl, { method: 'PUT', body: 'hello', headers: { 'content-type': 'image/jpeg' } });
    const done = await api('manager').post(`/businesses/${businessId}/documents/${up.body.documentId}/complete`, { uploadToken: up.body.uploadToken });
    expect(done.status, JSON.stringify(done.body)).toBe(201);
    const list = await api('abebe').get(`/businesses/${businessId}/documents?recordType=contact&recordId=${tesfaye.id}`);
    expect(list.body.data).toHaveLength(1);
    // Abebe has neither contacts.create nor documents.create.
    const no = await api('abebe').post(`/businesses/${businessId}/documents/upload-url`, {
      recordType: 'contact', recordId: tesfaye.id, fileName: 'x.jpg', mimeType: 'image/jpeg', sizeBytes: 5,
    });
    expect(no.status).toBe(403);
  });
});
