-- migrate:up
-- Business setup (Day 6): modules switched on per business, the new-business setup checklist,
-- and the four built-in templates (Database_Design.md "Core and access tables";
-- PRD BUS-1, BUS-2, CHK-1 and principle 5 "Templates"; API_Documentation.md §4).

create table public.business_module (
  business_id uuid not null references public.business (id),
  module text not null,                               -- escalations, tasks, money, ... (checked by the API)
  enabled boolean not null default true,
  settings jsonb not null default '{}',
  created_at timestamptz not null default now(),
  created_by uuid references public.profile (id),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profile (id),
  version integer not null default 1,
  archived_at timestamptz,
  primary key (business_id, module)
);

create table public.setup_checklist_item (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.business (id),
  title text not null,
  due_date date,
  done_at timestamptz,
  done_by uuid references public.profile (id),
  document_id uuid references public.document (id),
  created_at timestamptz not null default now(),
  created_by uuid references public.profile (id),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profile (id),
  version integer not null default 1,
  archived_at timestamptz
);
create index setup_checklist_item_business_idx on public.setup_checklist_item (business_id, created_at);

do $$
declare t text;
begin
  foreach t in array array['business_module', 'setup_checklist_item']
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

-- Members see a business's modules and checklist; only the owner changes them (settings).
create policy api_select on public.business_module for select to app_api
  using (private.has_membership(business_id));
create policy api_insert on public.business_module for insert to app_api
  with check (private.is_business_owner(business_id));
create policy api_update on public.business_module for update to app_api
  using (private.is_business_owner(business_id)) with check (private.is_business_owner(business_id));

create policy api_select on public.setup_checklist_item for select to app_api
  using (private.is_member(business_id));
create policy api_insert on public.setup_checklist_item for insert to app_api
  with check (private.is_business_owner(business_id));
create policy api_update on public.setup_checklist_item for update to app_api
  using (private.is_business_owner(business_id)) with check (private.is_business_owner(business_id));

-- Built-in templates (account_id null). Names follow PRD principle 5; contents agreed on Day 6.
insert into public.template (id, account_id, name, config) values
  ('01930000-0000-7000-8000-000000000001', null, 'Import and sales', '{
    "description": "Importing and selling goods, e.g. EV bajaj",
    "sector": "Import and sales",
    "modules": ["escalations", "tasks", "money", "contacts", "documents", "notes", "calendar", "reports", "pipelines", "units"],
    "checklist": ["Trade name and registration", "TIN", "Trade license", "Import permit", "Bank account",
                  "Showroom or warehouse lease", "Insurance", "First staff hired"]
  }'),
  ('01930000-0000-7000-8000-000000000002', null, 'Distribution', '{
    "description": "Distributing products to shops, e.g. soft drinks",
    "sector": "Distribution",
    "modules": ["escalations", "tasks", "money", "contacts", "documents", "notes", "calendar", "reports"],
    "checklist": ["Registration", "TIN", "Trade license", "Distribution agreement with the plant", "Bank account",
                  "Warehouse lease", "Transport arranged", "First staff hired"]
  }'),
  ('01930000-0000-7000-8000-000000000003', null, 'Structured organization', '{
    "description": "Member organizations with a board, e.g. a SACCO",
    "sector": "Structured organization",
    "modules": ["escalations", "tasks", "money", "contacts", "documents", "notes", "calendar", "reports"],
    "checklist": ["Cooperative registration", "Bylaws approved", "Board elected", "TIN", "Bank account",
                  "Office lease", "First staff hired"]
  }'),
  ('01930000-0000-7000-8000-000000000004', null, 'Blank', '{
    "description": "Start with the basics and switch on what you need",
    "sector": null,
    "modules": ["escalations", "tasks", "notes"],
    "checklist": ["Registration", "TIN", "Trade license", "Bank account"]
  }');

-- migrate:down
update public.business set template_id = null where template_id in (
  '01930000-0000-7000-8000-000000000001', '01930000-0000-7000-8000-000000000002',
  '01930000-0000-7000-8000-000000000003', '01930000-0000-7000-8000-000000000004');
delete from public.template where account_id is null and id in (
  '01930000-0000-7000-8000-000000000001', '01930000-0000-7000-8000-000000000002',
  '01930000-0000-7000-8000-000000000003', '01930000-0000-7000-8000-000000000004');
drop table public.setup_checklist_item;
drop table public.business_module;
