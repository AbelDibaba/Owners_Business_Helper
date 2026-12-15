// Row-level security tests. Data is created as the database owner, then each check runs as the
// app_api role with app.user_id set to one person, exactly as the API will do per request.
// Everything runs inside a transaction that is rolled back.
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import pg from 'pg';

const DATABASE_URL =
  process.env.DATABASE_URL ?? 'postgres://obh:obh_dev_password@127.0.0.1:54320/obh_dev?sslmode=disable';
const pool = new pg.Pool({ connectionString: DATABASE_URL });
let client: pg.PoolClient;
let w: World;

type World = Awaited<ReturnType<typeof buildWorld>>;

async function one<T = Record<string, any>>(sql: string, params: unknown[] = []): Promise<T> {
  return (await client.query(sql, params)).rows[0] as T;
}
const id = async (sql: string, params: unknown[] = []) => (await one<{ id: string }>(sql, params)).id;

/** Owner with two businesses; a manager in the EV business without money access; the clearing
 *  agent as an outside party with a grant on shipment SH-001 only. */
async function buildWorld() {
  const owner = await id(`with u as (insert into auth."user" (id, name, email) values (gen_random_uuid(), 'Owner', '251917990001@users.invalid') returning id) insert into profile (id, full_name, phone) select id, 'Owner', '+251917990001' from u returning id`);
  const manager = await id(`with u as (insert into auth."user" (id, name, email) values (gen_random_uuid(), 'Manager', '251917990002@users.invalid') returning id) insert into profile (id, full_name, phone) select id, 'Manager', '+251917990002' from u returning id`);
  const agent = await id(`with u as (insert into auth."user" (id, name, email) values (gen_random_uuid(), 'Clearing agent', '251917990003@users.invalid') returning id) insert into profile (id, full_name, phone) select id, 'Clearing agent', '+251917990003' from u returning id`);
  const stranger = await id(`with u as (insert into auth."user" (id, name, email) values (gen_random_uuid(), 'Stranger', '251917990004@users.invalid') returning id) insert into profile (id, full_name, phone) select id, 'Stranger', '+251917990004' from u returning id`);
  const account = await id(`insert into account (name, owner_user_id) values ('Group', $1) returning id`, [owner]);
  const ev = await id(`insert into business (account_id, name) values ($1, 'EV') returning id`, [account]);
  const drinks = await id(`insert into business (account_id, name) values ($1, 'Soft drinks') returning id`, [account]);

  const managerRole = await id(`insert into role (account_id, name) values ($1, 'Manager') returning id`, [account]);
  await client.query(
    `insert into role_permission (role_id, module, action)
     select $1, m, a from unnest(array['escalations','tasks','pipelines','money']) m, unnest(array['view','create','edit']) a`,
    [managerRole]);
  const agentRole = await id(`insert into role (account_id, name) values ($1, 'Agent') returning id`, [account]);
  const agentContact = await id(
    `insert into contact (account_id, business_id, name) values ($1, $2, 'Modjo Clearing') returning id`, [account, ev]);

  await client.query(`insert into membership (user_id, business_id, role_id, can_see_money) values ($1, $2, $3, false)`,
    [manager, ev, managerRole]);
  const agentMembership = await id(
    `insert into membership (user_id, business_id, role_id, contact_id) values ($1, $2, $3, $4) returning id`,
    [agent, ev, agentRole, agentContact]);

  const def = await id(`insert into pipeline_def (business_id, name) values ($1, 'EV shipment') returning id`, [ev]);
  const stage = await id(`insert into pipeline_stage (pipeline_def_id, name) values ($1, 'At Modjo') returning id`, [def]);
  const granted = await id(
    `insert into pipeline_record (business_id, pipeline_def_id, code) values ($1, $2, 'SH-001') returning id`, [ev, def]);
  const notGranted = await id(
    `insert into pipeline_record (business_id, pipeline_def_id, code) values ($1, $2, 'SH-002') returning id`, [ev, def]);
  await client.query(
    `insert into access_grant (membership_id, record_type, record_id, actions) values ($1, 'pipeline_record', $2, '{view,edit}')`,
    [agentMembership, granted]);

  const evEscalation = await id(
    `insert into escalation (business_id, title, amount, currency) values ($1, 'Approve duty payment', 250000, 'ETB') returning id`, [ev]);
  const drinksEscalation = await id(
    `insert into escalation (business_id, title) values ($1, 'Truck broke down') returning id`, [drinks]);
  await client.query(`insert into money_entry (business_id, direction, amount) values ($1, 'out', 250000)`, [ev]);
  const generalTask = await id(`insert into task (account_id, title) values ($1, 'Call the bank') returning id`, [account]);
  const assignedGeneralTask = await id(
    `insert into task (account_id, title, assignee_user_id) values ($1, 'Collect permit', $2) returning id`, [account, manager]);

  return { owner, manager, agent, stranger, account, ev, drinks, managerRole, stage, granted, notGranted,
           evEscalation, drinksEscalation, generalTask, assignedGeneralTask };
}

/** Switch to the API's role, acting as one person (null = nobody signed in). */
async function actAs(userId: string | null) {
  await client.query(`reset role`);
  await client.query(`select set_config('app.user_id', $1, true)`, [userId ?? '']);
  await client.query(`set local role app_api`);
}

async function visible(table: string, where = 'true', params: unknown[] = []) {
  return (await client.query(`select id from ${table} where ${where}`, params)).rows.map((r) => r.id as string);
}

async function expectDenied(sql: string, params: unknown[] = []) {
  await client.query('savepoint s');
  await expect(client.query(sql, params)).rejects.toMatchObject({ code: '42501' }); // insufficient_privilege / RLS
  await client.query('rollback to savepoint s');
}

beforeEach(async () => {
  client = await pool.connect();
  await client.query('begin');
  w = await buildWorld();
});
afterEach(async () => {
  await client.query('rollback');
  client.release();
});
afterAll(() => pool.end());

describe('row-level security: who sees what', () => {
  it('nobody signed in sees nothing', async () => {
    await actAs(null);
    expect(await visible('business')).toEqual([]);
    expect(await visible('escalation')).toEqual([]);
  });

  it('a stranger with no membership sees nothing', async () => {
    await actAs(w.stranger);
    expect(await visible('business')).toEqual([]);
    expect(await visible('pipeline_record')).toEqual([]);
  });

  it('the owner sees every business and its records', async () => {
    await actAs(w.owner);
    expect((await visible('business')).sort()).toEqual([w.ev, w.drinks].sort());
    expect((await visible('escalation')).sort()).toEqual([w.evEscalation, w.drinksEscalation].sort());
    expect(await visible('money_entry')).toHaveLength(1);
  });

  it('a manager sees only their own business', async () => {
    await actAs(w.manager);
    expect(await visible('business')).toEqual([w.ev]);
    expect(await visible('escalation')).toEqual([w.evEscalation]);
    expect((await visible('pipeline_record')).sort()).toEqual([w.granted, w.notGranted].sort());
  });

  it('the clearing agent sees only the granted shipment', async () => {
    await actAs(w.agent);
    expect(await visible('pipeline_record')).toEqual([w.granted]);
    expect(await visible('escalation')).toEqual([]);
    expect(await visible('task')).toEqual([]);
  });

  it('General-space tasks are the owner\'s, plus the assignee\'s own', async () => {
    await actAs(w.owner);
    expect((await visible('task')).sort()).toEqual([w.generalTask, w.assignedGeneralTask].sort());
    await actAs(w.manager);
    expect(await visible('task')).toEqual([w.assignedGeneralTask]);
  });
});

describe('row-level security: money visibility (USR-2)', () => {
  it('hides money entries and money columns from a manager without money access', async () => {
    await actAs(w.manager);
    expect(await visible('money_entry')).toEqual([]);
    const row = await one(`select title, amount, currency from escalation_v where id = $1`, [w.evEscalation]);
    expect(row).toEqual({ title: 'Approve duty payment', amount: null, currency: null });
  });

  it('shows them to the owner', async () => {
    await actAs(w.owner);
    const row = await one(`select amount, currency from escalation_v where id = $1`, [w.evEscalation]);
    expect(row).toEqual({ amount: '250000.00', currency: 'ETB' });
  });

  it('shows them once the owner turns money access on', async () => {
    await client.query(`update membership set can_see_money = true where user_id = $1`, [w.manager]);
    await actAs(w.manager);
    expect(await visible('money_entry')).toHaveLength(1);
  });
});

describe('row-level security: who may change what', () => {
  it('a manager adds escalations in their business, but not in another', async () => {
    await actAs(w.manager);
    await client.query(`insert into escalation (business_id, title) values ($1, 'Need approval')`, [w.ev]);
    await expectDenied(`insert into escalation (business_id, title) values ($1, 'Sneaky')`, [w.drinks]);
  });

  it('a member without the role permission cannot add records', async () => {
    await client.query(`delete from role_permission where role_id = $1 and module = 'escalations' and action = 'create'`,
      [w.managerRole]);
    await actAs(w.manager);
    await expectDenied(`insert into escalation (business_id, title) values ($1, 'No right')`, [w.ev]);
  });

  it('only the owner changes business settings and memberships', async () => {
    await actAs(w.manager);
    const res = await client.query(`update business set name = 'Renamed' where id = $1`, [w.ev]);
    expect(res.rowCount).toBe(0); // the row is not updatable for the manager
    await expectDenied(`insert into location (business_id, name) values ($1, 'Showroom')`, [w.ev]);
    await actAs(w.owner);
    expect((await client.query(`update business set name = 'EV Sanpolo' where id = $1`, [w.ev])).rowCount).toBe(1);
  });

  it('the clearing agent records a stage on the granted shipment only', async () => {
    await actAs(w.agent);
    await client.query(
      `insert into stage_event (pipeline_record_id, stage_id, source_type) values ($1, $2, 'outside_direct')`,
      [w.granted, w.stage]);
    await expectDenied(`insert into stage_event (pipeline_record_id, stage_id) values ($1, $2)`, [w.notGranted, w.stage]);
  });

  it('nobody deletes records through the API, not even the owner', async () => {
    await actAs(w.owner);
    await expectDenied(`delete from escalation where id = $1`, [w.evEscalation]);
  });

  it('the owner may delete a role permission', async () => {
    await actAs(w.owner);
    const res = await client.query(`delete from role_permission where role_id = $1 and module = 'money'`, [w.managerRole]);
    expect(res.rowCount).toBe(3);
  });

  it('the worker role sees and changes everything', async () => {
    await client.query(`set local role app_worker`);
    expect((await visible('business')).length).toBeGreaterThanOrEqual(2);
    expect((await client.query(`update escalation set status = 'closed' where id = $1`, [w.drinksEscalation])).rowCount).toBe(1);
  });
});
