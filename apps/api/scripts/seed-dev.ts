// Local development sample data: an owner with three businesses, and a manager who must change
// a temporary password at first login. Safe to run more than once: later runs reset the
// manager to the temporary password.
// Usage: pnpm --filter @obh/api seed:dev   (needs migrations and pnpm db:dev-users first)
import { createAuth } from '../src/auth.ts';
import { loadConfig } from '../src/config.ts';
import { createPool } from '../src/db.ts';
import { createUserWithProfile } from '../src/users.ts';
import { MODULES } from '@obh/shared';

export const DEV_OWNER = { fullName: 'Owner (dev)', phone: '+251911000001', password: 'owner-dev-pass' };
export const DEV_MANAGER = { fullName: 'Manager (dev)', phone: '+251911000002', password: 'manager-temp-pass' };
const DEV_ACCOUNT = 'Owner Group (dev)';
// Built-in templates (Day 6 migration) for the three sample businesses.
const SEED_TEMPLATES: Record<string, string> = {
  'Sanpolo EV': '01930000-0000-7000-8000-000000000001',
  'Soft Drinks Distribution': '01930000-0000-7000-8000-000000000002',
  'Hawassa SACCO': '01930000-0000-7000-8000-000000000003',
};

const config = loadConfig();
const apiPool = createPool(config.apiDatabaseUrl);
const authPool = createPool(config.authDatabaseUrl);
const workerPool = createPool(config.workerDatabaseUrl);
const auth = createAuth({
  authPool, apiPool, secret: config.betterAuthSecret, baseURL: config.betterAuthUrl, webOrigin: config.webOrigin,
});

try {
  const existing = await workerPool.query(`select id from profile where phone = $1`, [DEV_OWNER.phone]);
  if (existing.rowCount) {
    // Already seeded: put the manager back on the temporary password, so the first-login
    // password change can be tried (and tested end to end) again.
    const manager = await workerPool.query(`select id from profile where phone = $1`, [DEV_MANAGER.phone]);
    const managerId = manager.rows[0]!.id as string;
    const ctx = await auth.$context;
    await ctx.internalAdapter.updatePassword(managerId, await ctx.password.hash(DEV_MANAGER.password));
    await ctx.internalAdapter.deleteUserSessions(managerId);
    await workerPool.query(`update profile set must_change_password = true where id = $1`, [managerId]);
    console.log('Sample data already there; manager reset to the temporary password.');
  } else {
    const ownerId = await createUserWithProfile(auth, workerPool, { ...DEV_OWNER, mustChangePassword: false });
    const managerId = await createUserWithProfile(auth, workerPool, {
      ...DEV_MANAGER, mustChangePassword: true, createdBy: ownerId,
    });
    const q = async (sql: string, params: unknown[]) => (await workerPool.query(sql, params)).rows[0]!.id as string;

    const accountId = await q(
      `insert into account (name, owner_user_id, created_by) values ($2, $1, $1) returning id`, [ownerId, DEV_ACCOUNT]);
    const ownerRole = await q(
      `insert into role (account_id, name, is_system, created_by) values ($1, 'Owner', true, $2) returning id`,
      [accountId, ownerId]);
    const managerRole = await q(
      `insert into role (account_id, name, is_system, created_by) values ($1, 'Manager', true, $2) returning id`,
      [accountId, ownerId]);
    await workerPool.query(
      `insert into role_permission (role_id, module, action, created_by)
       select $1, m, a, $2
       from unnest(array['escalations','tasks','contacts','notes','documents','pipelines','units']) m,
            unnest(array['view','create','edit']) a`,
      [managerRole, ownerId]);

    // The three businesses already operate, so they start active and without a setup checklist.
    for (const [name, templateId] of Object.entries(SEED_TEMPLATES)) {
      const businessId = await q(
        `insert into business (account_id, name, sector, template_id, status, run_mode, created_by)
         select $1, $2, t.config->>'sector', t.id, 'active', 'managed', $4 from template t where t.id = $3
         returning id`,
        [accountId, name, templateId, ownerId]);
      await workerPool.query(
        `insert into membership (user_id, business_id, role_id, can_see_money, created_by) values ($1, $2, $3, true, $1)`,
        [ownerId, businessId, ownerRole]);
      if (name === 'Sanpolo EV') {
        await workerPool.query(
          `insert into membership (user_id, business_id, role_id, can_see_money, created_by) values ($1, $2, $3, false, $4)`,
          [managerId, businessId, managerRole, ownerId]);
      }
    }
    console.log('Sample data created.');
    console.log('  Owner  ', DEV_OWNER.phone, DEV_OWNER.password);
    console.log('  Manager', DEV_MANAGER.phone, DEV_MANAGER.password, '(must change it at first login)');
  }
  // Modules for sample businesses that have none yet (also fills in data seeded before Day 6).
  for (const [name, templateId] of Object.entries(SEED_TEMPLATES)) {
    await workerPool.query(
      `update business set template_id = $2, sector = (select config->>'sector' from template where id = $2)
       where name = $1 and template_id is null and account_id in (select id from account where name = $3)`,
      [name, templateId, DEV_ACCOUNT]);
  }
  await workerPool.query(
    `insert into business_module (business_id, module, enabled)
     select b.id, m.module, coalesce(t.config->'modules' ? m.module, m.module in ('escalations', 'tasks', 'notes'))
     from business b
     left join template t on t.id = b.template_id
     cross join unnest($1::text[]) as m(module)
     where b.archived_at is null and b.account_id in (select id from account where name = $2)
       and not exists (select 1 from business_module bm where bm.business_id = b.id)`,
    [[...MODULES], DEV_ACCOUNT]);
  // Money categories from each business's template (Day 11), for businesses that have none yet.
  await workerPool.query(
    `insert into list_option (account_id, business_id, list_key, value, label_en, label_am, sort_order)
     select b.account_id, b.id, 'money_category_' || d.dir, c.item ->> 0, c.item ->> 1, c.item ->> 2, c.ord::int
     from business b
     left join template t on t.id = b.template_id
     cross join template blank
     cross join (values ('in'), ('out')) d (dir)
     cross join lateral jsonb_array_elements(
       coalesce(t.config -> 'moneyCategories', blank.config -> 'moneyCategories') -> d.dir) with ordinality c (item, ord)
     where blank.id = '01930000-0000-7000-8000-000000000004' and b.archived_at is null
       and b.account_id in (select id from account where name = $1)
       and not exists (select 1 from list_option l where l.business_id = b.id and l.list_key like 'money_category_%')`,
    [DEV_ACCOUNT]);
  // Starter contact types (Day 13) for each sample business and the General space, when missing.
  await workerPool.query(
    `insert into list_option (account_id, business_id, list_key, value, label_en, label_am, sort_order)
     select s.account_id, s.business_id, 'contact_type', c.item ->> 0, c.item ->> 1, c.item ->> 2, c.ord::int
     from (select b.account_id, b.id as business_id from business b where b.archived_at is null
           union all select a.id, null from account a) s
     cross join template blank
     cross join lateral jsonb_array_elements(blank.config -> 'contactTypes') with ordinality c (item, ord)
     where blank.id = '01930000-0000-7000-8000-000000000004'
       and s.account_id in (select id from account where name = $1)
     on conflict do nothing`,
    [DEV_ACCOUNT]);
  // Starter sourcing types (Day 17) for each sample business, when missing.
  await workerPool.query(
    `insert into list_option (account_id, business_id, list_key, value, label_en, label_am, sort_order)
     select b.account_id, b.id, 'sourcing_type', c.item ->> 0, c.item ->> 1, c.item ->> 2, c.ord::int
     from business b
     cross join template blank
     cross join lateral jsonb_array_elements(blank.config -> 'sourcingTypes') with ordinality c (item, ord)
     where blank.id = '01930000-0000-7000-8000-000000000004' and b.archived_at is null
       and b.account_id in (select id from account where name = $1)
     on conflict do nothing`,
    [DEV_ACCOUNT]);
  // Ready-made pipelines (Day 16) for sample businesses whose template lists them, when they have none.
  await workerPool.query(
    `select private.add_ready_made_pipeline(b.id, k.key, a.owner_user_id)
     from business b
     join account a on a.id = b.account_id
     join template t on t.id = b.template_id
     cross join lateral jsonb_array_elements_text(t.config -> 'pipelines') with ordinality k (key, ord)
     where b.archived_at is null and a.name = $1
       and not exists (select 1 from pipeline_def d where d.business_id = b.id)
     order by b.id, k.ord`,
    [DEV_ACCOUNT]);
  // Sample contacts for the soft-drink business, once.
  await workerPool.query(
    `insert into contact (account_id, business_id, type, name, company, phone, town)
     select b.account_id, b.id, v.type, v.name, v.company, v.phone, v.town
     from business b
     cross join (values ('transporter', 'Tesfaye Truck', 'Tesfaye Transport', '+251916000101', 'Hawassa'),
                        ('shop', 'Meseret Shop', null, '+251916000102', 'Shashemene'),
                        ('supplier', 'MOHA Hawassa plant', 'MOHA Soft Drinks', '+251462000103', 'Hawassa')) v (type, name, company, phone, town)
     where b.name = 'Soft Drinks Distribution' and b.account_id in (select id from account where name = $1)
       and not exists (select 1 from contact c where c.business_id = b.id)`,
    [DEV_ACCOUNT]);
  // Sample contacts and bajaj models for the EV business (Day 17), once.
  await workerPool.query(
    `insert into contact (account_id, business_id, type, name, company, phone, town)
     select b.account_id, b.id, v.type, v.name, v.company, v.phone, v.town
     from business b
     cross join (values ('supplier', 'Sample China Exporter', 'Sample EV Export Co.', null, 'China'),
                        ('assembler', 'Sample Local Assembler', 'Sample Assembly PLC', '+251116000201', 'Addis Ababa'),
                        ('clearing_agent', 'Kidus Clearing', null, '+251916000202', 'Modjo')) v (type, name, company, phone, town)
     where b.name = 'Sanpolo EV' and b.account_id in (select id from account where name = $1)
       and not exists (select 1 from contact c where c.business_id = b.id)`,
    [DEV_ACCOUNT]);
  await workerPool.query(
    `insert into product (business_id, name, sku, tracking, uom, default_price, created_by, updated_by)
     select b.id, v.name, v.sku, 'unit', 'piece', v.price, a.owner_user_id, a.owner_user_id
     from business b
     join account a on a.id = b.account_id
     cross join (values ('Passenger e-bajaj', 'EVP-3', 450000), ('Cargo e-bajaj', 'EVC-1', 520000)) v (name, sku, price)
     where b.name = 'Sanpolo EV' and a.name = $1
       and not exists (select 1 from product p where p.business_id = b.id)`,
    [DEV_ACCOUNT]);
  // Colours and icons for the sample businesses (only while still on the defaults).
  const looks: Record<string, [string, string]> = {
    'Sanpolo EV': ['blue', 'bajaj'], 'Soft Drinks Distribution': ['magenta', 'bottle'], 'Hawassa SACCO': ['teal', 'bank'],
  };
  for (const [name, [color, icon]] of Object.entries(looks)) {
    await workerPool.query(
      `update business set color = $2, icon = $3
       where name = $1 and color = 'slate' and icon = 'building' and account_id in (select id from account where name = $4)`,
      [name, color, icon, DEV_ACCOUNT]);
  }
} finally {
  await Promise.all([apiPool.end(), authPool.end(), workerPool.end()]);
}
