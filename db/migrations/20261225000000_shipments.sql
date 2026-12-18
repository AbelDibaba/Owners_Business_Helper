-- migrate:up
-- Day 17: bajaj models (products), purchase orders and shipments (pipeline records) with their stage
-- entries (PRD EV steps 1 and 3, PIP-1, CNF-1, CNF-2; API_Documentation.md §7, §8 and §13 notes paragraph;
-- Database_Design.md `product`, `purchase_order`, `purchase_order_line`). Agreed on Day 17:
--   * models follow the Units module's rights, purchase orders and shipments the Pipelines module's;
--   * a purchase order may start one shipment in a pipeline the person picks (or none);
--   * order status: open, received, cancelled; sourcing type from an editable list (`sourcing_type`);
--   * notes and files may be put on shipments and purchase orders, following the record's rights.
-- pipeline_record and stage_event exist since Day 1, with the rule that one stage has one active entry.

-- ---------------------------------------------------------------- products (bajaj models, parts, drinks)
create table public.product (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.business (id),
  name text not null,
  sku text,
  tracking text not null default 'unit' check (tracking in ('unit', 'quantity')),
  uom text not null default 'piece' check (uom in ('piece', 'case', 'crate')),
  size text,
  is_returnable boolean not null default false,
  deposit_amount numeric(18,2) check (deposit_amount >= 0),
  reorder_level numeric(14,3) check (reorder_level >= 0),
  default_price numeric(18,2) check (default_price >= 0),
  custom jsonb not null default '{}',
  created_at timestamptz not null default now(),
  created_by uuid references public.profile (id),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profile (id),
  version integer not null default 1,
  archived_at timestamptz
);
-- One active model per name in a business.
create unique index product_name_idx on public.product (business_id, lower(name)) where archived_at is null;

-- ---------------------------------------------------------------- purchase orders
create table public.purchase_order (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.business (id),
  code text,                                          -- PO-001
  supplier_contact_id uuid references public.contact (id),
  sourcing_type text,                                 -- value of the business's `sourcing_type` list
  pipeline_record_id uuid references public.pipeline_record (id),
  order_date date,
  currency text not null default 'ETB' check (currency in ('ETB', 'USD', 'CNY')),
  total numeric(18,2) not null default 0 check (total >= 0),
  payment_method text check (payment_method in ('LC', 'bank_permit', 'prepaid', 'credit', 'other')),
  status text not null default 'open' check (status in ('open', 'received', 'cancelled')),
  custom jsonb not null default '{}',
  created_at timestamptz not null default now(),
  created_by uuid references public.profile (id),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profile (id),
  version integer not null default 1,
  archived_at timestamptz,
  unique (business_id, code)
);
create index purchase_order_list_idx on public.purchase_order (business_id, order_date desc, created_at desc);
create index purchase_order_supplier_idx on public.purchase_order (supplier_contact_id) where supplier_contact_id is not null;

-- Lines are replaced as a whole when an order is edited: old lines are archived, never deleted.
create table public.purchase_order_line (
  id uuid primary key default gen_random_uuid(),
  purchase_order_id uuid not null references public.purchase_order (id),
  product_id uuid not null references public.product (id),
  quantity numeric(14,3) not null check (quantity > 0),
  unit_price numeric(18,2) not null default 0 check (unit_price >= 0),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  created_by uuid references public.profile (id),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profile (id),
  version integer not null default 1,
  archived_at timestamptz
);
create index purchase_order_line_order_idx on public.purchase_order_line (purchase_order_id, sort_order);

-- The links that waited for these tables (Day 1 migration notes). The shipment's link to its order is
-- checked at the end of the transaction, so an order and the shipment it starts are saved together
-- (shipment first, then the order pointing back) without a later update.
alter table public.pipeline_record
  add constraint pipeline_record_purchase_order_fk foreign key (purchase_order_id) references public.purchase_order (id)
  deferrable initially deferred;
alter table public.unit
  add constraint unit_product_fk foreign key (product_id) references public.product (id);
create index pipeline_record_pipeline_idx on public.pipeline_record (pipeline_def_id, current_stage_id);

do $$
declare t text;
begin
  foreach t in array array['product', 'purchase_order', 'purchase_order_line']
  loop
    execute format('create trigger touch_row before update on public.%I
                    for each row execute function private.touch_row()', t);
    execute format('create trigger audit_row after insert or update or delete on public.%I
                    for each row execute function private.audit_row()', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy worker_all on public.%I to app_worker using (true) with check (true)', t);
  end loop;
end
$$;

-- Models: members read; the Units module's rights add and change them.
create policy api_select on public.product for select to app_api
  using (private.is_member(business_id));
create policy api_insert on public.product for insert to app_api
  with check (private.can(business_id, 'units', 'create'));
create policy api_update on public.product for update to app_api
  using (private.is_member(business_id))
  with check (private.can(business_id, 'units', 'edit'));

-- Orders: members (and outside parties granted the order) read; the Pipelines module's rights write.
create policy api_select on public.purchase_order for select to app_api
  using (private.is_member(business_id) or private.has_grant('purchase_order', id));
create policy api_insert on public.purchase_order for insert to app_api
  with check (private.can(business_id, 'pipelines', 'create'));
create policy api_update on public.purchase_order for update to app_api
  using (private.is_member(business_id) or private.has_grant('purchase_order', id))
  with check (private.can(business_id, 'pipelines', 'edit'));

create policy api_select on public.purchase_order_line for select to app_api
  using (exists (select 1 from public.purchase_order o where o.id = purchase_order_id));   -- visible order
create policy api_insert on public.purchase_order_line for insert to app_api
  with check (exists (select 1 from public.purchase_order o where o.id = purchase_order_id
                      and (private.can(o.business_id, 'pipelines', 'create') or private.can(o.business_id, 'pipelines', 'edit'))));
create policy api_update on public.purchase_order_line for update to app_api
  using (exists (select 1 from public.purchase_order o where o.id = purchase_order_id))
  with check (exists (select 1 from public.purchase_order o where o.id = purchase_order_id
                      and private.can(o.business_id, 'pipelines', 'edit')));

-- ---------------------------------------------------------------- sourcing types (an editable list)
-- Each item is [value, English label, Amharic label], like money categories and contact types.
update public.template set config = config || '{"sourcingTypes": [
  ["import", "Import", "ከውጭ ማስመጣት"], ["local_purchase", "Local purchase", "የአገር ውስጥ ግዢ"], ["other", "Other", "ሌላ"]
]}'::jsonb where id = '01930000-0000-7000-8000-000000000004';

insert into public.list_option (account_id, business_id, list_key, value, label_en, label_am, sort_order, created_by, updated_by)
select b.account_id, b.id, 'sourcing_type', c.item ->> 0, c.item ->> 1, c.item ->> 2, c.ord::int, b.created_by, b.created_by
from public.business b
cross join public.template blank
cross join lateral jsonb_array_elements(blank.config -> 'sourcingTypes') with ordinality c (item, ord)
where blank.id = '01930000-0000-7000-8000-000000000004'
on conflict do nothing;

-- ---------------------------------------------------------------- notes and files on shipments and orders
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
                   or (record_type = 'quick_log' and private.can(business_id, 'notes', 'create'))));

create or replace function private.document_record_visible(p_business_id uuid, p_record_type text, p_record_id uuid)
returns boolean
language sql stable set search_path = pg_catalog, public, private as $$
  select case p_record_type
    when 'money_entry' then exists (select 1 from public.money_entry m where m.id = p_record_id and m.business_id = p_business_id)
    when 'task' then exists (select 1 from public.task t where t.id = p_record_id and t.business_id = p_business_id)
    when 'escalation' then exists (select 1 from public.escalation e where e.id = p_record_id and e.business_id = p_business_id)
    when 'contact' then exists (select 1 from public.contact c where c.id = p_record_id and c.business_id = p_business_id)
    when 'quick_log' then exists (select 1 from public.note n where n.id = p_record_id and n.business_id = p_business_id
                                                               and n.is_quick_log and n.converted_record_id is null)
    when 'business' then p_record_id = p_business_id and private.is_member(p_business_id)
    else private.is_member(p_business_id) or private.has_grant(p_record_type, p_record_id)
  end
$$;

-- Notes and files on shipments and orders lose their record type's own rules but stay.
delete from public.list_option where list_key = 'sourcing_type';
update public.template set config = config - 'sourcingTypes' where id = '01930000-0000-7000-8000-000000000004';

alter table public.unit drop constraint unit_product_fk;
update public.unit set product_id = null where product_id is not null;
alter table public.pipeline_record drop constraint pipeline_record_purchase_order_fk;
update public.pipeline_record set purchase_order_id = null where purchase_order_id is not null;
drop index public.pipeline_record_pipeline_idx;
drop table public.purchase_order_line;
drop table public.purchase_order;
drop table public.product;
