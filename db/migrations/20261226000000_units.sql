-- migrate:up
-- Day 19: tracked units (bajajs) with their movement history, and receiving an order into stock
-- (PRD EV step 5, UNT-1, principle 9; API_Documentation.md §8 units and purchase-orders receive;
-- Database_Design.md `unit`, `unit_movement`; doc changes approved on Day 19). Agreed on Day 19:
--   * an order may be received in parts; each bajaj becomes one unit, in stock at the location, and
--     its chassis, motor and battery numbers may be filled in later;
--   * a unit remembers the order it came from (`purchase_order_id`), so partial receipts can be counted;
--   * marking a unit sold keeps the buyer (`to_contact_id`) and an optional sale price in its history;
--     the price is shown only to people who can see money (and to whoever recorded it);
--   * notes and files may be put on units, following the unit's rights.

alter table public.unit add column purchase_order_id uuid references public.purchase_order (id);
create index unit_order_idx on public.unit (purchase_order_id, product_id) where purchase_order_id is not null;
create index unit_record_idx on public.unit (pipeline_record_id) where pipeline_record_id is not null;

-- ---------------------------------------------------------------- unit movements (history, never edited)
create table public.unit_movement (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.unit (id),
  from_location_id uuid references public.location (id),
  to_location_id uuid references public.location (id),
  to_contact_id uuid references public.contact (id),   -- dealer, or buyer when sold
  new_status text not null
    check (new_status in ('ordered', 'in_transit', 'in_stock', 'at_dealer', 'sold', 'returned', 'written_off')),
  moved_on date not null,
  price numeric(18,2) check (price >= 0),              -- sale price when sold
  currency text check (currency in ('ETB', 'USD', 'CNY')),
  note text,
  entered_by uuid references public.profile (id),
  created_at timestamptz not null default now(),
  created_by uuid references public.profile (id),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profile (id),
  version integer not null default 1,
  archived_at timestamptz,
  check (price is null or currency is not null)
);
create index unit_movement_unit_idx on public.unit_movement (unit_id, created_at);

create trigger touch_row before update on public.unit_movement
  for each row execute function private.touch_row();
create trigger audit_row after insert or update or delete on public.unit_movement
  for each row execute function private.audit_row();
alter table public.unit_movement enable row level security;
create policy worker_all on public.unit_movement to app_worker using (true) with check (true);

-- Visible with its unit; added by whoever may add or change units (or holds a grant on the unit).
-- History is never changed, so there is no update policy.
create policy api_select on public.unit_movement for select to app_api
  using (exists (select 1 from public.unit u where u.id = unit_id));
create policy api_insert on public.unit_movement for insert to app_api
  with check (entered_by = private.current_user_id()
              and exists (select 1 from public.unit u where u.id = unit_id
                          and (private.can(u.business_id, 'units', 'create') or private.can(u.business_id, 'units', 'edit')
                               or private.has_grant('unit', u.id))));

-- The sale price, only for people who can see money (or who recorded it).
create view public.unit_movement_v with (security_invoker = true) as
  select m.id, m.unit_id, u.business_id, m.from_location_id, m.to_location_id, m.to_contact_id, m.new_status,
         m.moved_on,
         case when private.can_see_money(u.business_id) or m.entered_by = private.current_user_id() then m.price end as price,
         case when private.can_see_money(u.business_id) or m.entered_by = private.current_user_id() then m.currency end as currency,
         m.note, m.entered_by, m.created_at
  from public.unit_movement m
  join public.unit u on u.id = m.unit_id;
grant select on public.unit_movement_v to app_api, app_worker;

-- unit_v gains the order link.
drop view public.unit_v;
create view public.unit_v with (security_invoker = true) as
  select id, business_id, product_id, serial_no, identifiers, location_id, holder_contact_id, status,
         pipeline_record_id, purchase_order_id,
         case when private.can_see_money(business_id) then landed_cost_etb end as landed_cost_etb,
         sale_id, warranty_until, custom,
         created_at, created_by, updated_at, updated_by, version, archived_at
  from public.unit;
grant select on public.unit_v to app_api, app_worker;

-- ---------------------------------------------------------------- notes and files on units
create or replace function private.document_record_visible(p_business_id uuid, p_record_type text, p_record_id uuid)
returns boolean
language sql stable set search_path = pg_catalog, public, private as $$
  select case p_record_type
    when 'money_entry' then exists (select 1 from public.money_entry m where m.id = p_record_id and m.business_id = p_business_id)
    when 'task' then exists (select 1 from public.task t where t.id = p_record_id and t.business_id = p_business_id)
    when 'escalation' then exists (select 1 from public.escalation e where e.id = p_record_id and e.business_id = p_business_id)
    when 'contact' then exists (select 1 from public.contact c where c.id = p_record_id and c.business_id = p_business_id)
    when 'pipeline_record' then exists (select 1 from public.pipeline_record r where r.id = p_record_id and r.business_id = p_business_id)
    when 'purchase_order' then exists (select 1 from public.purchase_order o where o.id = p_record_id and o.business_id = p_business_id)
    when 'unit' then exists (select 1 from public.unit u where u.id = p_record_id and u.business_id = p_business_id)
    -- No new files once converted: its files have moved to the new record.
    when 'quick_log' then exists (select 1 from public.note n where n.id = p_record_id and n.business_id = p_business_id
                                                               and n.is_quick_log and n.converted_record_id is null)
    when 'business' then p_record_id = p_business_id and private.is_member(p_business_id)
    else private.is_member(p_business_id) or private.has_grant(p_record_type, p_record_id)
  end
$$;

drop policy api_insert on public.document;
create policy api_insert on public.document for insert to app_api
  with check (uploaded_by = private.current_user_id()
              and created_by = private.current_user_id()
              and private.document_record_visible(business_id, record_type, record_id)
              and (private.can(business_id, 'documents', 'create')
                   or private.has_grant(record_type, record_id)
                   or (record_type = 'money_entry' and private.can(business_id, 'money', 'create'))
                   or (record_type = 'escalation' and private.can(business_id, 'escalations', 'create'))
                   or (record_type = 'task' and private.can(business_id, 'tasks', 'create'))
                   or (record_type = 'contact' and private.can(business_id, 'contacts', 'create'))
                   or (record_type in ('pipeline_record', 'purchase_order') and private.can(business_id, 'pipelines', 'create'))
                   or (record_type = 'unit' and private.can(business_id, 'units', 'create'))
                   or (record_type = 'quick_log' and private.can(business_id, 'notes', 'create'))));

create or replace function private.note_record_visible(p_business_id uuid, p_record_type text, p_record_id uuid)
returns boolean
language sql stable set search_path = pg_catalog, public, private as $$
  select case p_record_type
    when 'money_entry' then exists (select 1 from public.money_entry m where m.id = p_record_id and m.business_id = p_business_id)
    when 'task' then exists (select 1 from public.task t where t.id = p_record_id and t.business_id = p_business_id)
    when 'escalation' then exists (select 1 from public.escalation e where e.id = p_record_id and e.business_id = p_business_id)
    when 'contact' then exists (select 1 from public.contact c where c.id = p_record_id and c.business_id = p_business_id)
    when 'pipeline_record' then exists (select 1 from public.pipeline_record r where r.id = p_record_id and r.business_id = p_business_id)
    when 'purchase_order' then exists (select 1 from public.purchase_order o where o.id = p_record_id and o.business_id = p_business_id)
    when 'unit' then exists (select 1 from public.unit u where u.id = p_record_id and u.business_id = p_business_id)
    else private.is_member(p_business_id) or private.has_grant(p_record_type, p_record_id)
  end
$$;

-- migrate:down
create or replace function private.note_record_visible(p_business_id uuid, p_record_type text, p_record_id uuid)
returns boolean
language sql stable set search_path = pg_catalog, public, private as $$
  select case p_record_type
    when 'money_entry' then exists (select 1 from public.money_entry m where m.id = p_record_id and m.business_id = p_business_id)
    when 'task' then exists (select 1 from public.task t where t.id = p_record_id and t.business_id = p_business_id)
    when 'escalation' then exists (select 1 from public.escalation e where e.id = p_record_id and e.business_id = p_business_id)
    when 'contact' then exists (select 1 from public.contact c where c.id = p_record_id and c.business_id = p_business_id)
    when 'pipeline_record' then exists (select 1 from public.pipeline_record r where r.id = p_record_id and r.business_id = p_business_id)
    when 'purchase_order' then exists (select 1 from public.purchase_order o where o.id = p_record_id and o.business_id = p_business_id)
    else private.is_member(p_business_id) or private.has_grant(p_record_type, p_record_id)
  end
$$;

drop policy api_insert on public.document;
create policy api_insert on public.document for insert to app_api
  with check (uploaded_by = private.current_user_id()
              and created_by = private.current_user_id()
              and private.document_record_visible(business_id, record_type, record_id)
              and (private.can(business_id, 'documents', 'create')
                   or private.has_grant(record_type, record_id)
                   or (record_type = 'money_entry' and private.can(business_id, 'money', 'create'))
                   or (record_type = 'escalation' and private.can(business_id, 'escalations', 'create'))
                   or (record_type = 'task' and private.can(business_id, 'tasks', 'create'))
                   or (record_type = 'contact' and private.can(business_id, 'contacts', 'create'))
                   or (record_type in ('pipeline_record', 'purchase_order') and private.can(business_id, 'pipelines', 'create'))
                   or (record_type = 'quick_log' and private.can(business_id, 'notes', 'create'))));

create or replace function private.document_record_visible(p_business_id uuid, p_record_type text, p_record_id uuid)
returns boolean
language sql stable set search_path = pg_catalog, public, private as $$
  select case p_record_type
    when 'money_entry' then exists (select 1 from public.money_entry m where m.id = p_record_id and m.business_id = p_business_id)
    when 'task' then exists (select 1 from public.task t where t.id = p_record_id and t.business_id = p_business_id)
    when 'escalation' then exists (select 1 from public.escalation e where e.id = p_record_id and e.business_id = p_business_id)
    when 'contact' then exists (select 1 from public.contact c where c.id = p_record_id and c.business_id = p_business_id)
    when 'pipeline_record' then exists (select 1 from public.pipeline_record r where r.id = p_record_id and r.business_id = p_business_id)
    when 'purchase_order' then exists (select 1 from public.purchase_order o where o.id = p_record_id and o.business_id = p_business_id)
    when 'quick_log' then exists (select 1 from public.note n where n.id = p_record_id and n.business_id = p_business_id
                                                               and n.is_quick_log and n.converted_record_id is null)
    when 'business' then p_record_id = p_business_id and private.is_member(p_business_id)
    else private.is_member(p_business_id) or private.has_grant(p_record_type, p_record_id)
  end
$$;

drop view public.unit_v;
create view public.unit_v with (security_invoker = true) as
  select id, business_id, product_id, serial_no, identifiers, location_id, holder_contact_id, status,
         pipeline_record_id,
         case when private.can_see_money(business_id) then landed_cost_etb end as landed_cost_etb,
         sale_id, warranty_until, custom,
         created_at, created_by, updated_at, updated_by, version, archived_at
  from public.unit;
grant select on public.unit_v to app_api, app_worker;

drop view public.unit_movement_v;
drop table public.unit_movement;
drop index public.unit_record_idx;
drop index public.unit_order_idx;
alter table public.unit drop column purchase_order_id;
