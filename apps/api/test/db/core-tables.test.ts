// Checks the core access tables migration against the local database.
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

const CORE_TABLES = [
  'profile', 'account', 'template', 'business', 'location',
  'role', 'role_permission', 'membership', 'access_grant',
];

/** Runs a statement that should fail, inside a savepoint so the test transaction survives. */
async function expectError(sql: string, params: unknown[], code: string) {
  await client.query('savepoint s');
  await expect(client.query(sql, params)).rejects.toMatchObject({ code });
  await client.query('rollback to savepoint s');
}

async function seed() {
  const owner = await client.query(`with u as (insert into auth."user" (id, name, email) values (gen_random_uuid(), 'Owner', '251917990001@users.invalid') returning id) insert into profile (id, full_name, phone) select id, 'Owner', '+251917990001' from u returning id`);
  const ownerId = owner.rows[0].id as string;
  const account = await client.query(`insert into account (name, owner_user_id) values ('Group', $1) returning id`, [ownerId]);
  const accountId = account.rows[0].id as string;
  const business = await client.query(`insert into business (account_id, name, sector) values ($1, 'EV', 'ev') returning id`, [accountId]);
  const role = await client.query(`insert into role (account_id, name, is_system) values ($1, 'Owner', true) returning id`, [accountId]);
  return { ownerId, accountId, businessId: business.rows[0].id as string, roleId: role.rows[0].id as string };
}

describe('core access tables', () => {
  it('exist with row-level security switched on', async () => {
    const res = await client.query(
      `select relname, relrowsecurity from pg_class
       where relnamespace = 'public'::regnamespace and relkind = 'r' and relname = any($1)`,
      [CORE_TABLES],
    );
    expect(res.rows).toHaveLength(CORE_TABLES.length);
    for (const row of res.rows) expect(row.relrowsecurity, row.relname).toBe(true);
  });

  it('raises version and updated_at on every update', async () => {
    const { businessId } = await seed();
    const before = await client.query(`select version, updated_at from business where id = $1`, [businessId]);
    await client.query(`select pg_sleep(0.01)`);
    await client.query(`update business set name = 'EV Sanpolo' where id = $1`, [businessId]);
    const after = await client.query(`select version, updated_at from business where id = $1`, [businessId]);
    expect(after.rows[0].version).toBe(before.rows[0].version + 1);
    expect(after.rows[0].updated_at.getTime()).toBeGreaterThanOrEqual(before.rows[0].updated_at.getTime());
  });

  it('allows one membership per user per business', async () => {
    const { ownerId, businessId, roleId } = await seed();
    const sql = `insert into membership (user_id, business_id, role_id) values ($1, $2, $3)`;
    await client.query(sql, [ownerId, businessId, roleId]);
    await expectError(sql, [ownerId, businessId, roleId], '23505'); // unique_violation
  });

  it('rejects values outside the documented fixed lists', async () => {
    const { accountId, businessId } = await seed();
    await expectError(`insert into business (account_id, name, run_mode) values ($1, 'X', 'franchise')`, [accountId], '23514');
    await expectError(`update business set status = 'deleted' where id = $1`, [businessId], '23514');
    await expectError(`insert into profile (phone) values ('0911000002')`, [], '23514'); // not E.164
    await expectError(`insert into profile (phone) values ('+251917990001')`, [], '23505'); // phone taken
  });

  it('accepts the settings permission action', async () => {
    const { roleId } = await seed();
    await client.query(`insert into role_permission (role_id, module, action) values ($1, 'businesses', 'settings')`, [roleId]);
    await expectError(`insert into role_permission (role_id, module, action) values ($1, 'businesses', 'export')`, [roleId], '23514');
  });

  it('keeps one role name per account, and one built-in role per name', async () => {
    const { accountId } = await seed();
    await expectError(`insert into role (account_id, name) values ($1, 'Owner')`, [accountId], '23505');
    await client.query(`insert into role (account_id, name) values (null, 'Partner')`);
    await expectError(`insert into role (account_id, name) values (null, 'Partner')`, [], '23505');
  });

  it('gives the API role no DELETE except on role_permission, and the worker role full access', async () => {
    for (const t of CORE_TABLES) {
      const res = await client.query(
        `select has_table_privilege('app_api', $1, 'select') as api_select,
                has_table_privilege('app_api', $1, 'update') as api_update,
                has_table_privilege('app_api', $1, 'delete') as api_delete,
                has_table_privilege('app_worker', $1, 'delete') as worker_delete`,
        [`public.${t}`],
      );
      expect(res.rows[0], t).toEqual({
        api_select: true,
        api_update: true,
        api_delete: t === 'role_permission',
        worker_delete: true,
      });
    }
  });
});
