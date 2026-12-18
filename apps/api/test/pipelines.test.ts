// Pipelines and stages through the real API: ready-made pipelines from the template and from
// settings, the owner's own pipelines, replacing the stage list (archive, reorder, add, version),
// rename and archive, and who may change them (PRD PIP-1; API_Documentation.md §7). Test users use
// +2519188… and +2519189….
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import pg from 'pg';
import { pipelineSchema, type Pipeline } from '@obh/shared';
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
  owner: { fullName: 'Pipelines Owner', phone: `+2519189${suffix}`, password: 'owner-test-pass' },
  manager: { fullName: 'Pipelines Manager', phone: `+2519188${suffix}`, password: 'manager-test-pass' },
};
type Who = keyof typeof people;
const ids = { owner: '', manager: '' };
const tokens = { owner: '', manager: '' };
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
const pipelines = (path = '', b = businessId) => `/businesses/${b}/pipelines${path}`;
const list = async (who: Who, b = businessId, query = '') =>
  ((await api(who).get(pipelines(query, b))).body.data as Pipeline[]).map((p) => pipelineSchema.parse(p));
const stageNames = (p: Pipeline) => p.stages.map((s) => s.name);

beforeAll(async () => {
  await app.ready();
  for (const [key, p] of Object.entries(people)) {
    ids[key as Who] = await createUserWithProfile(auth, workerPool, { ...p, mustChangePassword: false });
  }
  const one = async (sql: string, params: unknown[]) => (await workerPool.query(sql, params)).rows[0].id as string;
  accountId = await one(`insert into account (name, owner_user_id) values ('Pipelines Test Group', $1) returning id`, [ids.owner]);
  const role = async (name: string, perms: string[]) => {
    const id = await one(`insert into role (account_id, name) values ($1, $2) returning id`, [accountId, name]);
    for (const p of perms) {
      const [module, action] = p.split('.');
      await workerPool.query(`insert into role_permission (role_id, module, action) values ($1, $2, $3)`, [id, module, action]);
    }
    return id;
  };
  const managerRole = await role('Manager', ['pipelines.view', 'pipelines.create', 'pipelines.edit']);
  for (const [key, p] of Object.entries(people)) {
    const res = await request(app.server).post('/api/v1/auth/sign-in/phone-number').send({ phoneNumber: p.phone, password: p.password });
    tokens[key as Who] = res.headers['set-auth-token'] as string;
  }
  const created = await api('owner').post('/businesses', { name: 'Pipelines EV', templateId: '01930000-0000-7000-8000-000000000001' });
  expect(created.status).toBe(201);
  businessId = created.body.id;
  const drinks = await api('owner').post('/businesses', { name: 'Pipelines Drinks', templateId: '01930000-0000-7000-8000-000000000002' });
  drinksId = drinks.body.id;
  await workerPool.query(`insert into membership (user_id, business_id, role_id, can_see_money) values ($1, $2, $3, false)`,
    [ids.manager, businessId, managerRole]);
});

afterAll(async () => {
  await app.close();
  const users = Object.values(ids);
  await ownerDb.query(`delete from notification where user_id = any($1)`, [users]);
  const biz = [businessId, drinksId];
  await ownerDb.query(`delete from activity where account_id = $1 or business_id = any($2)`, [accountId, biz]);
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

describe('pipelines and stages', () => {
  it('a business from the Import and sales template starts with both ready-made pipelines; members read them', async () => {
    const all = await list('manager');
    expect(all.map((p) => [p.name, p.codePrefix, p.recordLabel])).toEqual([
      ['Import from China', 'SH', 'Shipment'], ['Local assembler', 'LA', 'Order'],
    ]);
    expect(stageNames(all[0]!)).toEqual(['In production', 'Shipped from China', 'At Djibouti', 'In transit', 'At Modjo',
      'Customs declared', 'Duties paid', 'Released', 'Delivered to warehouse']);
    expect(all[0]!.stages.filter((s) => s.isFinal).map((s) => s.name)).toEqual(['Delivered to warehouse']);
    expect(stageNames(all[1]!)).toEqual(['Ordered', 'Ready at assembler', 'Delivered']);
    // A Distribution business has none.
    expect(await list('owner', drinksId)).toEqual([]);
  });

  it('only the owner adds pipelines; a ready-made one added twice is returned, not doubled', async () => {
    expect((await api('manager').post(pipelines(), { readyMade: 'local_assembler' })).status).toBe(403);
    const first = await api('owner').post(pipelines('', drinksId), { readyMade: 'local_assembler' });
    expect(first.status).toBe(201);
    const again = await api('owner').post(pipelines('', drinksId), { readyMade: 'local_assembler' });
    expect(again.status).toBe(200);
    expect(again.body.id).toBe(first.body.id);
    expect((await list('owner', drinksId)).map((p) => p.name)).toEqual(['Local assembler']);
  });

  it('the owner\'s own pipeline: the last stage is final unless one is marked; names and prefix are checked', async () => {
    const res = await api('owner').post(pipelines(), {
      name: 'Dealer onboarding', recordLabel: 'Dealer', codePrefix: 'do',
      stages: [{ name: 'Contacted' }, { name: 'Agreement signed', maxDays: 14 }, { name: 'First units issued' }],
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const p = pipelineSchema.parse(res.body);
    expect(p.codePrefix).toBe('DO');
    expect(p.stages.map((s) => [s.name, s.maxDays, s.isFinal])).toEqual([
      ['Contacted', null, false], ['Agreement signed', 14, false], ['First units issued', null, true]]);
    const twice = await api('owner').post(pipelines(), { name: 'X', codePrefix: 'X', stages: [{ name: 'A' }, { name: ' a ' }] });
    expect(twice.status).toBe(400);
    const badPrefix = await api('owner').post(pipelines(), { name: 'X', codePrefix: 'SH-1', stages: [{ name: 'A' }] });
    expect(badPrefix.status).toBe(400);
  });

  it('replacing the stage list renames, reorders, adds and archives (history keeps archived stages)', async () => {
    const [china] = await list('owner');
    const s = china!.stages;
    const byName = (n: string) => s.find((x) => x.name === n)!;
    const res = await api('owner').put(pipelines(`/${china!.id}/stages`)).send({
      version: china!.version,
      stages: [
        { id: byName('In production').id, name: 'In production' },
        { id: byName('Shipped from China').id, name: 'Shipped from China' },
        { id: byName('At Djibouti').id, name: 'At Djibouti port', maxDays: 5 },
        { name: 'On the train', isOptional: true },
        { id: byName('At Modjo').id, name: 'At Modjo', maxDays: 7 },
        { id: byName('Released').id, name: 'Released' },
        { id: byName('Customs declared').id, name: 'Customs declared' },
        { id: byName('Delivered to warehouse').id, name: 'Delivered to warehouse', isFinal: true },
      ],
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const after = pipelineSchema.parse(res.body);
    expect(stageNames(after)).toEqual(['In production', 'Shipped from China', 'At Djibouti port', 'On the train', 'At Modjo',
      'Released', 'Customs declared', 'Delivered to warehouse']);
    expect(after.stages.find((x) => x.name === 'On the train')?.isOptional).toBe(true);
    expect(after.stages.find((x) => x.name === 'At Djibouti port')?.id).toBe(byName('At Djibouti').id);
    // "In transit" and "Duties paid" are archived, not deleted.
    const { rows } = await ownerDb.query(
      `select name from pipeline_stage where pipeline_def_id = $1 and archived_at is not null order by name`, [china!.id]);
    expect(rows.map((r) => r.name)).toEqual(['Duties paid', 'In transit']);
    // The old version is stale now; a stage of another pipeline is refused.
    const stale = await api('owner').put(pipelines(`/${china!.id}/stages`)).send({ version: china!.version, stages: [{ name: 'A' }] });
    expect(stale.status).toBe(409);
    const [, local] = await list('owner');
    const foreign = await api('owner').put(pipelines(`/${china!.id}/stages`))
      .send({ version: after.version, stages: [{ id: local!.stages[0]!.id, name: 'Ordered' }] });
    expect(foreign.status).toBe(400);
    expect((await api('manager').put(pipelines(`/${china!.id}/stages`)).send({ version: after.version, stages: [{ name: 'A' }] })).status).toBe(403);
  });

  it('rename, new prefix and archive; archived pipelines are listed only when asked', async () => {
    const dealer = (await list('owner')).find((p) => p.name === 'Dealer onboarding')!;
    const renamed = await api('owner').patch(pipelines(`/${dealer.id}`), { version: dealer.version, name: 'Dealer setup', codePrefix: 'DS' });
    expect(renamed.status).toBe(200);
    expect([renamed.body.name, renamed.body.codePrefix]).toEqual(['Dealer setup', 'DS']);
    const archived = await api('owner').patch(pipelines(`/${dealer.id}`), { version: renamed.body.version, archived: true });
    expect(archived.body.archivedAt).not.toBeNull();
    expect((await list('owner')).map((p) => p.name)).not.toContain('Dealer setup');
    expect((await list('owner', businessId, '?includeArchived=true')).map((p) => p.name)).toContain('Dealer setup');
  });
});
