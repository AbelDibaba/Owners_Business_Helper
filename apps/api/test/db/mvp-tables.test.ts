// Checks the Day 3 migrations: shared tables, pipelines and units, activity, notifications, audit.
// Every test runs inside a transaction that is rolled back, so no data is left behind.
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import pg from 'pg';

const DATABASE_URL =
  process.env.DATABASE_URL ?? 'postgres://obh:obh_dev_password@127.0.0.1:54320/obh_dev?sslmode=disable';
const pool = new pg.Pool({ connectionString: DATABASE_URL });
let client: pg.PoolClient;

beforeEach(async () => {
  client = await pool.connect();
  await client.query('begin');
});
afterEach(async () => {
  await client.query('rollback');
  client.release();
});
afterAll(() => pool.end());

const NEW_PUBLIC_TABLES = [
  'list_option', 'contact', 'escalation', 'task', 'money_entry', 'document', 'note',
  'pipeline_def', 'pipeline_stage', 'pipeline_record', 'stage_event', 'unit', 'activity', 'notification',
];

async function expectError(sql: string, params: unknown[], code: string) {
  await client.query('savepoint s');
  await expect(client.query(sql, params)).rejects.toMatchObject({ code });
  await client.query('rollback to savepoint s');
}

async function one<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T> {
  const res = await client.query(sql, params);
  return res.rows[0] as T;
}

async function seed() {
  const { id: userId } = await one<{ id: string }>(
    `with u as (insert into auth."user" (id, name, email) values (gen_random_uuid(), 'Owner', '251917990001@users.invalid') returning id) insert into profile (id, full_name, phone) select id, 'Owner', '+251917990001' from u returning id`);
  const { id: accountId } = await one<{ id: string }>(
    `insert into account (name, owner_user_id) values ('Group', $1) returning id`, [userId]);
  const { id: businessId } = await one<{ id: string }>(
    `insert into business (account_id, name) values ($1, 'EV') returning id`, [accountId]);
  return { userId, accountId, businessId };
}

describe('Day 3 tables', () => {
  it('exist with row-level security on, and the API role cannot delete or read private tables', async () => {
    for (const t of NEW_PUBLIC_TABLES) {
      const row = await one(
        `select c.relrowsecurity as rls,
                has_table_privilege('app_api', c.oid, 'delete') as api_delete,
                has_table_privilege('app_api', c.oid, 'insert') as api_insert
         from pg_class c where c.oid = $1::regclass`, [`public.${t}`]);
      expect(row, t).toEqual({ rls: true, api_delete: false, api_insert: true });
    }
    for (const t of ['private.audit_log', 'private.sequence_counter']) {
      const row = await one(`select has_table_privilege('app_api', $1, 'select') as api_select`, [t]);
      expect(row.api_select, t).toBe(false);
    }
  });

  it('keep General-space tasks and quick log notes without a business', async () => {
    const { accountId } = await seed();
    await client.query(`insert into task (account_id, title) values ($1, 'Call the bank')`, [accountId]);
    await client.query(
      `insert into note (account_id, body, is_quick_log, amount, currency) values ($1, 'Paid fuel', true, 1500, 'ETB')`,
      [accountId]);
    const { n } = await one<{ n: string }>(`select count(*) as n from task where business_id is null`);
    expect(Number(n)).toBeGreaterThan(0);
  });

  it('link a membership only to a contact that exists', async () => {
    const { userId, accountId, businessId } = await seed();
    const { id: roleId } = await one<{ id: string }>(
      `insert into role (account_id, name) values ($1, 'Agent') returning id`, [accountId]);
    await expectError(
      `insert into membership (user_id, business_id, role_id, contact_id) values ($1, $2, $3, gen_random_uuid())`,
      [userId, businessId, roleId], '23503'); // foreign_key_violation
  });
});

describe('readable codes', () => {
  it('count up per business and prefix, and widen past 999', async () => {
    const { businessId } = await seed();
    const code = async (prefix: string) =>
      (await one<{ c: string }>(`select private.next_code($1, $2) as c`, [businessId, prefix])).c;
    expect(await code('SH')).toBe('SH-001');
    expect(await code('SH')).toBe('SH-002');
    expect(await code('ES')).toBe('ES-001');
    await client.query(`update private.sequence_counter set next_value = 1000 where business_id = $1 and prefix = 'SH'`, [businessId]);
    expect(await code('SH')).toBe('SH-1000');
  });
});

describe('money entries', () => {
  const insert = `insert into money_entry (business_id, direction, amount, currency, fx_rate, amount_etb)
                  values ($1, 'out', $2, $3, $4, $5) returning amount_etb`;

  it('fill amount_etb for Birr and accept a matching foreign amount', async () => {
    const { businessId } = await seed();
    expect((await one(insert, [businessId, '1250.50', 'ETB', null, null])).amount_etb).toBe('1250.50');
    expect((await one(insert, [businessId, '100.00', 'USD', '125.5', '12550.00'])).amount_etb).toBe('12550.00');
  });

  it('reject a wrong amount_etb, a Birr fx rate, and negative amounts', async () => {
    const { businessId } = await seed();
    await expectError(insert, [businessId, '100.00', 'USD', '125.5', '12000.00'], '23514');
    await expectError(insert, [businessId, '100.00', 'ETB', '30', null], '23514');
    await expectError(insert, [businessId, '-5.00', 'ETB', null, null], '23514');
  });
});

describe('pipelines and units', () => {
  it('allow only one active event per record and stage, but allow re-recording after a correction', async () => {
    const { businessId } = await seed();
    const { id: defId } = await one<{ id: string }>(
      `insert into pipeline_def (business_id, name) values ($1, 'EV shipment') returning id`, [businessId]);
    const { id: stageId } = await one<{ id: string }>(
      `insert into pipeline_stage (pipeline_def_id, name, sort_order) values ($1, 'At Modjo', 5) returning id`, [defId]);
    const { id: recordId } = await one<{ id: string }>(
      `insert into pipeline_record (business_id, pipeline_def_id, code) values ($1, $2, 'SH-012') returning id`,
      [businessId, defId]);
    const ins = `insert into stage_event (pipeline_record_id, stage_id, occurred_on) values ($1, $2, current_date) returning id`;
    const { id: firstId } = await one<{ id: string }>(ins, [recordId, stageId]);
    await expectError(ins, [recordId, stageId], '23505');
    await client.query(`update stage_event set status = 'corrected' where id = $1`, [firstId]);
    await client.query(
      `insert into stage_event (pipeline_record_id, stage_id, corrects_event_id) values ($1, $2, $3)`,
      [recordId, stageId, firstId]);
  });

  it('keep serial numbers unique within a business only', async () => {
    const { accountId, businessId } = await seed();
    const { id: other } = await one<{ id: string }>(
      `insert into business (account_id, name) values ($1, 'Second') returning id`, [accountId]);
    const ins = `insert into unit (business_id, serial_no) values ($1, 'LSPC123456')`;
    await client.query(ins, [businessId]);
    await expectError(ins, [businessId], '23505');
    await client.query(ins, [other]);
  });
});

describe('audit log', () => {
  it('records insert, update and archive with the user and source the API set', async () => {
    const { accountId } = await seed();
    const actor = '01934b8e-0000-7000-8000-000000000001';
    await client.query(`select set_config('app.user_id', $1, true), set_config('app.source_type', 'staff', true)`, [actor]);
    const { id } = await one<{ id: string }>(
      `insert into business (account_id, name) values ($1, 'Soft drinks') returning id`, [accountId]);
    await client.query(`update business set name = 'Soft drinks Hawassa' where id = $1`, [id]);
    await client.query(`update business set archived_at = now() where id = $1`, [id]);

    const res = await client.query(
      `select operation, changed_by, source_type, old_data ->> 'name' as old_name, new_data ->> 'name' as new_name,
              tableoid::regclass::text as partition
       from private.audit_log where table_name = 'business' and record_id = $1 order by changed_at, operation`, [id]);
    expect(res.rows.map((r) => r.operation).sort()).toEqual(['archive', 'insert', 'update']);
    for (const r of res.rows) {
      expect(r.changed_by).toBe(actor);
      expect(r.source_type).toBe('staff');
      expect(r.partition).not.toBe('private.audit_log_default'); // landed in this month's partition
    }
    expect(res.rows.find((r) => r.operation === 'update')).toMatchObject({
      old_name: 'Soft drinks', new_name: 'Soft drinks Hawassa' });
  });

  it('records deletes of role permissions', async () => {
    const { accountId } = await seed();
    const { id: roleId } = await one<{ id: string }>(
      `insert into role (account_id, name) values ($1, 'Staff') returning id`, [accountId]);
    await client.query(`insert into role_permission (role_id, module, action) values ($1, 'money', 'view')`, [roleId]);
    await client.query(`delete from role_permission where role_id = $1`, [roleId]);
    const { n } = await one<{ n: string }>(
      `select count(*) as n from private.audit_log
       where table_name = 'role_permission' and operation = 'delete' and old_data ->> 'role_id' = $1`, [roleId]);
    expect(Number(n)).toBe(1);
  });
});
